//! The Codex harness in the core (contract §8, "The Codex adapter"). Codex has no adapter
//! plugin: the agent runs the agent verbs in its shell, and the core reads the Codex thread
//! from that shell. `setup codex` installs the shared skills ([`crate::codex_install`]).
//!
//! Codex sets [`THREAD_ENV`] in the shell of every command that the agent runs. The command
//! line uses it as the session when `--session` is absent, and `start` records the run's
//! harness as [`HARNESS`]. The dashboard then opens the run with `codex resume <thread>`.

use std::path::{Component, PathBuf};

/// The harness name on the command line, in the harness record and on a run.
pub const HARNESS: &str = "codex";
/// The variable that holds the id of the Codex thread that runs a shell command.
pub const THREAD_ENV: &str = "CODEX_THREAD_ID";
/// The variable that names the Codex folder. Unset, the folder is `.codex` in the home folder.
pub const HOME_ENV: &str = "CODEX_HOME";
/// The program that opens a Codex thread again.
pub const PROGRAM: &str = "codex";
/// The subcommand of [`PROGRAM`] that opens a thread again by its id.
pub const RESUME: &str = "resume";

/// Whether `id` is a Codex thread id: a UUID in its hyphenated form. Only such an id is safe
/// as one argument of `codex resume`, which also takes a session name.
pub fn plain(id: &str) -> bool {
    let bytes = id.as_bytes();
    bytes.len() == 36
        && bytes.iter().enumerate().all(|(index, byte)| match index {
            8 | 13 | 18 | 23 => *byte == b'-',
            _ => byte.is_ascii_hexdigit(),
        })
}

/// The Codex thread that runs this shell. `None` outside Codex, and when the value is not a
/// thread id.
pub fn thread(get: &dyn Fn(&str) -> Option<String>) -> Option<String> {
    get(THREAD_ENV)
        .map(|value| value.trim().to_string())
        .filter(|value| plain(value))
}

/// The Codex folder: [`HOME_ENV`], else `.codex` in the home folder. `Err` says what to set.
pub fn home(get: &dyn Fn(&str) -> Option<String>) -> Result<PathBuf, String> {
    let set = |name: &str| get(name).filter(|value| !value.is_empty());
    let dir = match set(HOME_ENV) {
        Some(dir) => PathBuf::from(dir),
        None => set("HOME")
            .or_else(|| set("USERPROFILE"))
            .map(|home| PathBuf::from(home).join(".codex"))
            .ok_or("Cannot find the Codex folder: set HOME or CODEX_HOME")?,
    };
    if !dir.is_absolute() || dir.components().any(|part| part == Component::ParentDir) {
        return Err(format!(
            "The Codex folder {} is not an absolute path without `..` parts. Set CODEX_HOME to an absolute path without `..`",
            dir.display()
        ));
    }
    Ok(dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use adlc_conformance::test_paths::fixture_path;

    fn env<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |name| {
            pairs
                .iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| value.to_string())
        }
    }

    #[test]
    fn the_shell_names_the_thread_only_with_a_thread_id() {
        const ID: &str = "019b4e2a-7c1d-7a3e-9f00-1a2b3c4d5e6f";
        // (label, CODEX_THREAD_ID, thread)
        let table: [(&str, Option<&str>, Option<&str>); 6] = [
            ("unset", None, None),
            ("empty", Some(""), None),
            ("thread id", Some(ID), Some(ID)),
            (
                "spaces around",
                Some(" 019b4e2a-7c1d-7a3e-9f00-1a2b3c4d5e6f\n"),
                Some(ID),
            ),
            ("session name", Some("fix-the-build"), None),
            ("flag", Some("--019b4e2a-7c1d-7a3e-9f00-1a2b3c4d5e"), None),
        ];
        for (label, value, expected) in table {
            let pairs: Vec<(&str, &str)> = value.map(|v| (THREAD_ENV, v)).into_iter().collect();
            assert_eq!(thread(&env(&pairs)).as_deref(), expected, "{label}");
        }
    }

    #[test]
    fn the_codex_folder_follows_codex_home() {
        let (user, custom) = (fixture_path("/home/a"), fixture_path("/cfg/codex"));
        // (label, environment, folder)
        type Row<'a> = (&'a str, Vec<(&'a str, &'a str)>, Option<String>);
        let table: [Row; 5] = [
            (
                "home",
                vec![("HOME", user.as_str())],
                Some(fixture_path("/home/a/.codex")),
            ),
            (
                "codex home",
                vec![("HOME", user.as_str()), (HOME_ENV, custom.as_str())],
                Some(custom.clone()),
            ),
            ("relative", vec![(HOME_ENV, "rel/codex")], None),
            ("parent part", vec![(HOME_ENV, "/home/u/../codex")], None),
            ("nothing set", vec![], None),
        ];
        for (label, pairs, expected) in table {
            assert_eq!(
                home(&env(&pairs)).ok(),
                expected.map(PathBuf::from),
                "{label}"
            );
        }
    }
}
