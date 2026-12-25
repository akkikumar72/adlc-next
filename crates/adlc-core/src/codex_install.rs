//! Installs and removes the Codex adapter for `setup`, `disable`, `uninstall` and doctor.
//!
//! The adapter is the `adlc-next`, `adlc-next-report-issue`, `adlc-next-user-config` and
//! `adlc-pr-artifact` skills in the `skills` folder of the Codex folder, and the pin of the core
//! that the skills run. Codex reads user skills from that folder. The files have the same names
//! and layout as in the Claude Code folder, so the skills are the same text.
//!
//! Codex has hooks and MCP servers, but the adapter adds neither: the tool guard, the turn ends
//! and the `adlc_next` tool are not built for Codex yet (contract §8, "The Codex adapter").

use crate::claude_install::{
    PIN_FILE, REPORT_SKILL_FILE, SETTINGS_SKILL_FILE, SKILL_FILES, report_skill, write_owned,
    write_pin,
};
use crate::doctor::{LinkAction, ManagedKind, check_managed_path};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

/// The folders that the adapter owns, relative to the Codex folder. `skills` itself is not
/// checked: a user can keep it as a link to their own folder. Each parent comes before its
/// children, so a link removal never checks a path below the link target.
const OWNED_DIRS: [&str; 6] = [
    "adlc-next",
    "skills/adlc-next",
    "skills/adlc-next-report-issue",
    "skills/adlc-next-user-config",
    "skills/adlc-pr-artifact",
    "skills/adlc-pr-artifact/assets",
];

/// The Codex folder of this computer.
pub fn target() -> io::Result<PathBuf> {
    crate::codex::home(&|name| std::env::var(name).ok()).map_err(io::Error::other)
}

/// Whether the adapter is installed in `dir`: setup wrote the pin there.
pub fn installed(dir: &Path) -> bool {
    dir.join(PIN_FILE).is_file()
}

/// Refuses before any change when a managed path has the wrong kind. With
/// `LinkAction::Remove`, it removes a link at a managed path and leaves its target.
pub(crate) fn check_owned_paths(dir: &Path, links: LinkAction) -> io::Result<()> {
    for name in OWNED_DIRS {
        check_managed_path(&dir.join(name), ManagedKind::Dir, links)?;
    }
    for name in std::iter::once(PIN_FILE).chain(SKILL_FILES) {
        check_managed_path(&dir.join(name), ManagedKind::File, links)?;
    }
    Ok(())
}

/// `adlc-next setup codex`: writes the skills and the pin of `pin` into `dir`. Returns
/// whether anything changed.
pub fn enable(dir: &Path, pin: &Path, out: &mut impl Write) -> io::Result<bool> {
    let changed = install(dir, pin, LinkAction::Refuse)?;
    writeln!(
        out,
        "codex-adapter: {} ({})",
        if changed { "installed" } else { "up to date" },
        dir.join("skills").display()
    )?;
    Ok(changed)
}

/// Doctor's refresh: like `enable`, and it removes a link at a managed path before it writes.
pub(crate) fn refresh(dir: &Path, pin: &Path) -> io::Result<bool> {
    install(dir, pin, LinkAction::Remove)
}

fn install(dir: &Path, pin: &Path, links: LinkAction) -> io::Result<bool> {
    check_owned_paths(dir, links)?;
    let mut files = vec![
        (
            crate::doctor::NEXT_SKILL_FILE,
            crate::doctor::NEXT_SKILL.to_string(),
        ),
        (REPORT_SKILL_FILE, report_skill()),
        (SETTINGS_SKILL_FILE, crate::doctor::settings_skill(pin)),
    ];
    files.extend(
        crate::doctor::PR_ARTIFACT_SKILL.map(|(name, content)| (name, content.to_string())),
    );
    let pin = crate::doctor::encode_pin(pin)?;
    // The pin marks the adapter as installed, so it comes first: `disable` then also finds
    // the skills of a setup that stopped half way.
    std::fs::create_dir_all(dir.join("adlc-next"))?;
    let mut changed = write_pin(&dir.join(PIN_FILE), &pin)?;
    for (name, content) in &files {
        changed |= write_owned(&dir.join(name), content)?;
    }
    Ok(changed)
}

/// `adlc-next disable codex` and `uninstall`: removes the adapter files and the folders that
/// hold only them. Other skills in `skills` stay. Returns whether anything changed.
pub fn remove_all(dir: &Path) -> io::Result<bool> {
    check_owned_paths(dir, LinkAction::Refuse)?;
    let mut changed = false;
    for name in std::iter::once(PIN_FILE).chain(SKILL_FILES) {
        let path = dir.join(name);
        match std::fs::remove_file(&path) {
            Ok(()) => changed = true,
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => {
                return Err(io::Error::other(format!(
                    "Cannot remove {}: {e}. Check its permissions, then retry",
                    path.display()
                )));
            }
        }
    }
    // Children before parents. A folder that holds other files stays.
    for name in OWNED_DIRS.iter().rev() {
        let _ = std::fs::remove_dir(dir.join(name));
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn setup_writes_the_skills_and_removal_keeps_other_skills() {
        let scratch = crate::testutil::temp_dir("codex-install");
        let dir = scratch.path.join("codex");
        let pin = scratch.path.join("bin/adlc-next");
        // A managed path of the wrong kind refuses before any change.
        std::fs::create_dir_all(dir.join("skills")).unwrap();
        std::fs::write(dir.join("skills/adlc-next"), "a file, not a folder").unwrap();
        assert!(enable(&dir, &pin, &mut Vec::new()).is_err());
        assert!(!installed(&dir));
        std::fs::remove_file(dir.join("skills/adlc-next")).unwrap();

        let own = dir.join("skills/own-skill/SKILL.md");
        std::fs::create_dir_all(own.parent().unwrap()).unwrap();
        std::fs::write(&own, "mine").unwrap();
        assert!(enable(&dir, &pin, &mut Vec::new()).unwrap());
        assert!(installed(&dir));
        for name in SKILL_FILES {
            assert!(dir.join(name).is_file(), "{name}");
        }
        assert_eq!(
            std::fs::read_to_string(dir.join(crate::doctor::NEXT_SKILL_FILE)).unwrap(),
            crate::doctor::NEXT_SKILL
        );
        // The report skill finds the pin beside the skills, as under Claude Code.
        let report = std::fs::read_to_string(dir.join(REPORT_SKILL_FILE)).unwrap();
        assert!(report.contains("../../adlc-next/binary.json"), "{report}");
        // A second run changes nothing; doctor writes a stale skill again.
        assert!(!enable(&dir, &pin, &mut Vec::new()).unwrap());
        std::fs::write(dir.join(crate::doctor::NEXT_SKILL_FILE), "old").unwrap();
        assert!(refresh(&dir, &pin).unwrap());
        assert!(!refresh(&dir, &pin).unwrap());

        assert!(remove_all(&dir).unwrap());
        assert!(!installed(&dir));
        assert!(!dir.join("skills/adlc-next").exists());
        assert!(!dir.join("adlc-next").exists());
        assert_eq!(std::fs::read_to_string(&own).unwrap(), "mine");
        assert!(!remove_all(&dir).unwrap());
    }
}
