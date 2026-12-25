//! Installs and removes the Pi adapter for `setup`, `disable`, `uninstall` and doctor.
//!
//! Pi loads an extension from `<agent>/extensions/<name>/index.ts` and skills from
//! `<agent>/skills/`. `<agent>` is the Pi agent folder: `PI_CODING_AGENT_DIR`, or `.pi/agent` in
//! the home folder. The adapter owns the extension, its core pin and three skills there. The main
//! `adlc-next` skill goes to the shared agent skills folder, `~/.agents/skills`, which Pi also
//! reads. Every other file in the Pi agent folder belongs to the person and stays.

use std::ffi::OsString;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

/// The Pi extension: it forwards Pi's events to `adlc-next serve` (contract §8, "The Pi
/// adapter").
pub const EXTENSION: &str = include_str!("../../../adapters/pi/index.ts");
/// The variable that moves the Pi agent folder.
pub const AGENT_DIR_ENV: &str = "PI_CODING_AGENT_DIR";
/// The variable that moves the Pi session files. The files are then directly in that folder.
pub const SESSION_DIR_ENV: &str = "PI_CODING_AGENT_SESSION_DIR";
/// The extension file, relative to the Pi agent folder.
pub const EXTENSION_FILE: &str = "extensions/adlc-next/index.ts";
/// The absolute path of the core that the extension runs, relative to the Pi agent folder.
pub const PIN_FILE: &str = "extensions/adlc-next/binary.json";
const REPORT_SKILL_FILE: &str = "skills/adlc-next-report-issue/SKILL.md";
const SETTINGS_SKILL_FILE: &str = "skills/adlc-next-user-config/SKILL.md";
/// The files that the adapter owns, relative to the Pi agent folder.
const OWNED_FILES: [&str; 6] = [
    REPORT_SKILL_FILE,
    SETTINGS_SKILL_FILE,
    crate::doctor::PR_ARTIFACT_SKILL[0].0,
    crate::doctor::PR_ARTIFACT_SKILL[1].0,
    PIN_FILE,
    EXTENSION_FILE,
];
/// The adapter's own folders. Each parent comes before its children, so a link removal never
/// checks a path below the link target. `extensions` and `skills` belong to the person.
const OWNED_DIRS: [&str; 5] = [
    "extensions/adlc-next",
    "skills/adlc-next-report-issue",
    "skills/adlc-next-user-config",
    "skills/adlc-pr-artifact",
    "skills/adlc-pr-artifact/assets",
];
/// Where the report skill finds the pin, relative to its folder, under OpenCode and under Pi.
const OPENCODE_SKILL_PIN: &str = "../../plugins/adlc-next/binary.json";
const PI_SKILL_PIN: &str = "../../extensions/adlc-next/binary.json";

/// The Pi agent folder: `PI_CODING_AGENT_DIR` with a leading `~` read as the home folder, or
/// `.pi/agent` in the home folder. `None` when neither gives an absolute folder.
pub fn agent_dir(get: impl Fn(&str) -> Option<OsString>) -> Option<PathBuf> {
    let home = get("HOME")
        .filter(|home| !home.is_empty())
        .or_else(|| get("USERPROFILE").filter(|home| !home.is_empty()))
        .map(PathBuf::from);
    let dir = match get(AGENT_DIR_ENV).filter(|dir| !dir.is_empty()) {
        Some(dir) => {
            let text = dir.to_string_lossy();
            match text.strip_prefix('~') {
                Some(rest) if rest.is_empty() || rest.starts_with(['/', '\\']) => {
                    home?.join(rest.trim_start_matches(['/', '\\']))
                }
                _ => PathBuf::from(dir),
            }
        }
        None => home?.join(".pi").join("agent"),
    };
    crate::doctor::safe_config(&dir).then_some(dir)
}

/// The Pi agent folder of this process, or an error that names the fix.
pub fn target() -> io::Result<PathBuf> {
    agent_dir(|name| std::env::var_os(name)).ok_or_else(|| {
        io::Error::other(format!(
            "Cannot find the Pi agent folder: set HOME (or USERPROFILE on Windows), or set {AGENT_DIR_ENV} to an absolute folder without .. components"
        ))
    })
}

/// Whether the Pi extension is in `dir`.
pub fn installed(dir: &Path) -> bool {
    dir.join(EXTENSION_FILE).is_file()
}

/// The report skill with the pin path of the Pi agent folder.
fn report_skill() -> String {
    crate::doctor::REPORT_SKILL.replace(OPENCODE_SKILL_PIN, PI_SKILL_PIN)
}

/// Each owned file and its text, in write order: the skills, then the pin, then the
/// extension, so Pi never loads an extension whose pin or skills are missing.
fn files(pin: &Path) -> io::Result<Vec<(&'static str, String)>> {
    let mut files = vec![
        (REPORT_SKILL_FILE, report_skill()),
        (SETTINGS_SKILL_FILE, crate::doctor::settings_skill(pin)),
    ];
    files.extend(crate::doctor::PR_ARTIFACT_SKILL.map(|(name, text)| (name, text.to_string())));
    files.push((PIN_FILE, crate::doctor::encode_pin(pin)?));
    files.push((EXTENSION_FILE, EXTENSION.to_string()));
    Ok(files)
}

fn check_owned_paths(dir: &Path, links: crate::doctor::LinkAction) -> io::Result<()> {
    use crate::doctor::{ManagedKind, check_managed_path};
    for name in OWNED_DIRS {
        check_managed_path(&dir.join(name), ManagedKind::Dir, links)?;
    }
    for name in OWNED_FILES {
        check_managed_path(&dir.join(name), ManagedKind::File, links)?;
    }
    Ok(())
}

/// The checks that must pass before `setup`, `disable` or `uninstall` changes a file: no
/// owned path is a link or has the wrong kind.
pub(crate) fn preflight(dir: &Path) -> io::Result<()> {
    check_owned_paths(dir, crate::doctor::LinkAction::Refuse)
}

/// `setup pi`: writes the owned files that differ and the shared `adlc-next` skill. Returns
/// whether a file changed. `pin` is the core that the extension and the settings skill run.
pub fn enable(dir: &Path, pin: &Path, out: &mut impl Write) -> io::Result<bool> {
    enable_with(dir, pin, crate::doctor::LinkAction::Refuse, out)
}

/// Doctor's refresh: like `enable`, and it removes a link at an owned path before it writes.
pub(crate) fn refresh(dir: &Path, pin: &Path, out: &mut impl Write) -> io::Result<bool> {
    enable_with(dir, pin, crate::doctor::LinkAction::Remove, out)
}

fn enable_with(
    dir: &Path,
    pin: &Path,
    links: crate::doctor::LinkAction,
    out: &mut impl Write,
) -> io::Result<bool> {
    check_owned_paths(dir, links)?;
    let shared = crate::doctor::agents_skill_file()?;
    let mut changed = crate::doctor::install_skill_file(&shared, crate::doctor::NEXT_SKILL)?
        != crate::doctor::PluginState::UpToDate;
    for (name, text) in files(pin)? {
        let path = dir.join(name);
        changed |= crate::doctor::install_skill_file(&path, &text).map_err(|e| {
            io::Error::other(format!(
                "Cannot write {}: {e}. Check that its folder is writable",
                path.display()
            ))
        })? != crate::doctor::PluginState::UpToDate;
    }
    writeln!(
        out,
        "pi-adapter: {} ({})",
        if changed { "installed" } else { "up to date" },
        dir.join("extensions/adlc-next").display()
    )?;
    writeln!(out, "pi-binary: {} (pinned)", pin.display())?;
    Ok(changed)
}

/// `disable pi` and `uninstall`: removes the owned files and the adapter's own folders. With
/// `keep_shared_skill`, the shared `adlc-next` skill stays, because another harness that stays
/// set up reads it. Returns whether a file was removed.
pub fn remove(dir: &Path, keep_shared_skill: bool) -> io::Result<bool> {
    preflight(dir)?;
    let mut changed = false;
    // The extension goes first, so Pi never loads it without its pin.
    for name in OWNED_FILES.iter().rev() {
        let path = dir.join(name);
        changed |= path.exists();
        crate::doctor::remove_if_present(&path)?;
    }
    if !keep_shared_skill {
        let shared = crate::doctor::agents_skill_file()?;
        changed |= shared.exists();
        crate::doctor::remove_skill_file(&shared)?;
    }
    // Only the adapter's own folders go, and only when they are empty.
    for name in OWNED_DIRS.iter().rev() {
        let _ = std::fs::remove_dir(dir.join(name));
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_agent_folder_comes_from_the_variable_or_the_home_folder() {
        let home = if cfg!(windows) { r"C:\home" } else { "/home/p" };
        let moved = if cfg!(windows) { r"D:\pi" } else { "/opt/pi" };
        // (PI_CODING_AGENT_DIR, HOME, expected folder)
        for (variable, home, expected) in [
            (
                None,
                Some(home),
                Some(Path::new(home).join(".pi").join("agent")),
            ),
            (
                Some(""),
                Some(home),
                Some(Path::new(home).join(".pi").join("agent")),
            ),
            (Some(moved), Some(home), Some(PathBuf::from(moved))),
            (
                Some("~/pi-agent"),
                Some(home),
                Some(Path::new(home).join("pi-agent")),
            ),
            (Some("relative/pi"), Some(home), None),
            (Some("~/pi-agent"), None, None),
            (None, None, None),
        ] {
            let get = |name: &str| match name {
                AGENT_DIR_ENV => variable.map(OsString::from),
                "HOME" => home.map(OsString::from),
                _ => None,
            };
            assert_eq!(agent_dir(get), expected, "{variable:?} {home:?}");
        }
    }

    #[test]
    fn the_report_skill_names_the_pin_beside_the_extension() {
        let skill = report_skill();
        assert!(skill.contains(PI_SKILL_PIN), "{skill}");
        assert!(!skill.contains(OPENCODE_SKILL_PIN), "{skill}");
        // The relative path leads from the skill's folder to the pin.
        let pin = Path::new("/agent").join(PIN_FILE);
        let resolved = Path::new("/agent")
            .join("skills/adlc-next-report-issue")
            .join(PI_SKILL_PIN)
            .components()
            .fold(PathBuf::new(), |mut path, part| {
                match part {
                    std::path::Component::ParentDir => {
                        path.pop();
                    }
                    part => path.push(part),
                }
                path
            });
        assert_eq!(resolved, pin);
    }
}
