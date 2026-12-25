//! The name of Codex threads, for the dashboard. Best effort: every failure means "unknown"
//! and never stops the dashboard.
//!
//! Codex appends a line `{"id":…,"thread_name":…,"updated_at":…}` to `session_index.jsonl` in
//! the Codex folder each time a thread gets a name. The last line of a thread wins. The
//! dashboard reads only that file: it holds names, not messages. A thread without a line has
//! no name yet, so a missing line does not mean that the thread is gone.
use serde_json::Value;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::Mutex,
    time::SystemTime,
};

/// The file of thread names in the Codex folder.
pub const INDEX_FILE: &str = "session_index.jsonl";
/// A larger index is not read: it is not one that Codex wrote for one person.
const MAX_INDEX_BYTES: u64 = 8 * 1024 * 1024;

/// The name of `thread` in the Codex folder `home`, when Codex named it.
pub fn title(home: &Path, thread: &str) -> Option<String> {
    let path = home.join(INDEX_FILE);
    let meta = std::fs::symlink_metadata(&path).ok()?;
    if !meta.file_type().is_file() || meta.len() > MAX_INDEX_BYTES {
        return None;
    }
    cached_names(&path, &meta)?.get(thread).cloned()
}

/// The name of `thread` in the Codex folder of this computer.
pub fn title_from_env(thread: &str) -> Option<String> {
    let home = crate::codex::home(&|name| std::env::var(name).ok()).ok()?;
    title(&home, thread)
}

type Key = (u64, Option<SystemTime>);
/// The names of one index file, by thread id.
type Names = HashMap<String, String>;

/// The dashboard collects every few seconds. An index that did not change is not read again.
fn cached_names(path: &Path, meta: &std::fs::Metadata) -> Option<Names> {
    static CACHE: Mutex<Option<HashMap<PathBuf, (Key, Names)>>> = Mutex::new(None);
    let key: Key = (meta.len(), meta.modified().ok());
    if let Ok(cache) = CACHE.lock()
        && let Some((known, names)) = cache.as_ref().and_then(|cache| cache.get(path))
        && *known == key
    {
        return Some(names.clone());
    }
    let bytes = std::fs::read(path).ok()?;
    let names = names_in(&bytes);
    if let Ok(mut cache) = CACHE.lock() {
        cache
            .get_or_insert_with(HashMap::new)
            .insert(path.to_path_buf(), (key, names.clone()));
    }
    Some(names)
}

/// The latest non-empty name of each thread in an index's bytes. A line that is not a JSON
/// object with a thread id and a name is skipped, and so is a last line without a line end.
pub fn names_in(bytes: &[u8]) -> Names {
    let text = String::from_utf8_lossy(bytes);
    let complete = text.rfind('\n').map_or("", |end| &text[..end]);
    let mut names = HashMap::new();
    for line in complete.lines() {
        let Ok(entry) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        let (Some(id), Some(name)) = (entry["id"].as_str(), entry["thread_name"].as_str()) else {
            continue;
        };
        let name = name.trim();
        if crate::codex::plain(id) && !name.is_empty() {
            names.insert(id.to_string(), name.to_string());
        }
    }
    names
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_index_gives_the_latest_name_of_each_thread() {
        const A: &str = "019b4e2a-7c1d-7a3e-9f00-1a2b3c4d5e6f";
        const B: &str = "019b4e2a-7c1d-7a3e-9f00-000000000002";
        let line = |id: &str, name: &str| {
            format!(r#"{{"id":"{id}","thread_name":"{name}","updated_at":"2026-01-01T00:00:00Z"}}"#)
        };
        // (label, index lines, name of A)
        let table: Vec<(&str, Vec<String>, Option<&str>)> = vec![
            ("empty", vec![], None),
            (
                "named",
                vec![line(A, "Fix the build")],
                Some("Fix the build"),
            ),
            (
                "renamed",
                vec![line(A, "First"), line(B, "Other"), line(A, "Second")],
                Some("Second"),
            ),
            // An empty name does not hide the earlier one.
            (
                "blank rename",
                vec![line(A, "Kept"), line(A, "  ")],
                Some("Kept"),
            ),
            ("other thread", vec![line(B, "Other")], None),
            (
                "not json",
                vec!["not json".into(), line(A, "After")],
                Some("After"),
            ),
            ("not a thread id", vec![line("my-name", "Name")], None),
        ];
        for (label, lines, expected) in table {
            let mut bytes = lines.join("\n");
            bytes.push('\n');
            // A last line without a line end is still being written.
            bytes.push_str(&line(A, "Partial"));
            assert_eq!(
                names_in(bytes.as_bytes()).get(A).map(String::as_str),
                expected,
                "{label}"
            );
        }
    }
}
