//! Session name, token use and chat of Pi sessions, for the dashboard. Best effort: every
//! failure means "unknown" and never stops the dashboard. The dashboard never asks the
//! OpenCode server about a Pi run.
//!
//! Pi keeps each session in one JSON Lines file:
//! `<agent>/sessions/--<folder>--/<time>_<id>.jsonl`. `<agent>` is the Pi agent folder
//! ([`crate::pi_install::agent_dir`]). `<folder>` is the session's working folder without its
//! leading separator, with each `/`, `\` and `:` made `-`. With
//! [`crate::pi_install::SESSION_DIR_ENV`] set, the files are directly in that folder.
//!
//! - The first line is the header: `type` `session`, the session `id` and its `cwd`.
//! - A `session_info` line names the session. The last name counts; an empty name clears it.
//! - A `message` line holds one message. The dashboard reads only the text of `user` and
//!   `assistant` messages and the token counts of `assistant` messages. It never reads tool
//!   input or output, system prompts or extension data.
use super::chat::{self, Chat, Message, Speaker};
use serde_json::{Value, json};
use std::{
    ffi::OsString,
    path::{Path, PathBuf},
};

/// The name that a Pi run records as its harness.
pub const HARNESS: &str = "pi";
/// The program that opens a Pi session again.
pub const PROGRAM: &str = "pi";
/// The flag of [`PROGRAM`] that names the session to open again, in its own working folder.
pub const RESUME_FLAG: &str = "--session";
/// The largest session file that the dashboard reads.
pub const MAX_SESSION_BYTES: u64 = crate::claude_code::transcript::MAX_TRANSCRIPT_BYTES;

/// What the session file tells about one Pi session.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Info {
    /// The name that the person or the extension gave the session.
    pub title: Option<String>,
    /// Input, cache and output tokens of the session's assistant messages.
    pub tokens: Option<u64>,
    /// `Some(false)` when the session file is found. `None` when it is not: the session may
    /// keep its files in a folder that the dashboard does not know.
    pub gone: Option<bool>,
}

/// Whether `session` is safe to give to [`PROGRAM`] as one argument: Pi's own id letters.
pub fn plain(session: &str) -> bool {
    !session.is_empty()
        && session.len() <= 128
        && session.starts_with(|c: char| c.is_ascii_alphanumeric())
        && session
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
}

/// The name of the session folder of the working folder `cwd`, as Pi makes it.
pub fn folder_name(cwd: &Path) -> String {
    let text = cwd.to_string_lossy();
    let trimmed = text.strip_prefix(['/', '\\']).unwrap_or(&text);
    format!("--{}--", trimmed.replace(['/', '\\', ':'], "-"))
}

/// The folders that can hold the session files of a session that runs in `cwd`.
fn session_folders(get: &impl Fn(&str) -> Option<OsString>, cwd: &Path) -> Vec<PathBuf> {
    if let Some(dir) = get(crate::pi_install::SESSION_DIR_ENV).filter(|dir| !dir.is_empty()) {
        let dir = PathBuf::from(dir);
        return if dir.is_absolute() { vec![dir] } else { vec![] };
    }
    let Some(agent) = crate::pi_install::agent_dir(get) else {
        return vec![];
    };
    let mut folders = vec![agent.join("sessions").join(folder_name(cwd))];
    // Git may name the worktree by another spelling of the same folder, such as a link.
    if let Ok(real) = cwd.canonicalize() {
        let real = agent
            .join("sessions")
            .join(folder_name(&crate::git::plain_path(real)));
        if !folders.contains(&real) {
            folders.push(real);
        }
    }
    folders
}

/// The session file of `session` for a session that runs in `cwd`: a regular file whose name
/// ends in `_<session>.jsonl`. The newest name wins when there are several.
pub fn file(get: &impl Fn(&str) -> Option<OsString>, cwd: &Path, session: &str) -> Option<PathBuf> {
    if !plain(session) {
        return None;
    }
    let suffix = format!("_{session}.jsonl");
    session_folders(get, cwd)
        .into_iter()
        .filter_map(|folder| std::fs::read_dir(folder).ok())
        .flat_map(|entries| entries.flatten())
        .filter(|entry| {
            entry.file_name().to_string_lossy().ends_with(&suffix)
                && entry.file_type().is_ok_and(|kind| kind.is_file())
        })
        .map(|entry| entry.path())
        .max_by(|a, b| a.file_name().cmp(&b.file_name()))
}

/// The complete lines of `bytes` as JSON objects, when the first one is the header of
/// `session`. A line that is not JSON, and a last line without a line end, are skipped.
fn entries(bytes: &[u8], session: &str) -> Option<Vec<Value>> {
    let text = String::from_utf8_lossy(bytes);
    let complete = text.rfind('\n').map_or("", |end| &text[..end]);
    let mut lines = complete
        .split('\n')
        .filter_map(|line| serde_json::from_str::<Value>(line).ok());
    let header = lines.next()?;
    (header["type"] == "session" && header["id"] == session)
        .then(|| std::iter::once(header).chain(lines).collect())
}

/// What a session file's bytes tell about `session`. `None` when the file does not start with
/// the header of `session`.
pub fn summary_in(bytes: &[u8], session: &str) -> Option<Info> {
    let mut title = None;
    let mut tokens: Option<u64> = None;
    for entry in entries(bytes, session)? {
        match entry["type"].as_str() {
            Some("session_info") => {
                title = entry["name"]
                    .as_str()
                    .map(str::trim)
                    .filter(|name| !name.is_empty())
                    .map(str::to_string);
            }
            Some("message") if entry["message"]["role"] == "assistant" => {
                let usage = &entry["message"]["usage"];
                let counts: Vec<u64> = ["input", "output", "cacheRead", "cacheWrite"]
                    .iter()
                    .filter_map(|field| usage[field].as_u64())
                    .collect();
                if !counts.is_empty() {
                    *tokens.get_or_insert(0) += counts.iter().sum::<u64>();
                }
            }
            _ => {}
        }
    }
    Some(Info {
        title,
        tokens,
        gone: Some(false),
    })
}

/// The text of a message's `content`: a string, or the `text` parts of a list.
fn text_of(content: &Value) -> Option<String> {
    match content {
        Value::String(text) => Some(text.clone()),
        Value::Array(parts) => Some(
            parts
                .iter()
                .filter(|part| part["type"] == "text")
                .filter_map(|part| part["text"].as_str())
                .collect::<Vec<_>>()
                .join(" "),
        ),
        _ => None,
    }
}

/// The owner's and the agent's text messages of a session file, oldest first: each `user`
/// and `assistant` message with its text and time.
fn messages(entries: &[Value]) -> Vec<Message> {
    entries
        .iter()
        .filter(|entry| entry["type"] == "message")
        .filter_map(|entry| {
            let message = &entry["message"];
            let speaker = match message["role"].as_str()? {
                "user" => Speaker::You,
                "assistant" => Speaker::Agent,
                _ => return None,
            };
            let at = message["timestamp"].as_u64().unwrap_or_else(|| {
                entry["timestamp"]
                    .as_str()
                    .and_then(|time| time.parse::<jiff::Timestamp>().ok())
                    .and_then(|time| u64::try_from(time.as_millisecond()).ok())
                    .unwrap_or(0)
            });
            Some(Message {
                speaker,
                at,
                text: chat::clean(&text_of(&message["content"])?),
            })
        })
        .collect()
}

/// The chat of a session file's bytes, as the Chat section shows it.
pub fn chat_in(bytes: &[u8], session: &str, request: &str) -> Option<Chat> {
    Some(chat::finish(messages(&entries(bytes, session)?), request))
}

/// The bytes of the session file of `session`, when it is a regular file of a readable size.
fn read(get: &impl Fn(&str) -> Option<OsString>, cwd: &Path, session: &str) -> Option<Vec<u8>> {
    let path = file(get, cwd, session)?;
    let meta = std::fs::symlink_metadata(&path).ok()?;
    if !meta.file_type().is_file() || meta.len() > MAX_SESSION_BYTES {
        return None;
    }
    std::fs::read(path).ok()
}

/// What the session files under the environment `get` tell about `session`, which runs in
/// `cwd`.
pub fn load(get: &impl Fn(&str) -> Option<OsString>, cwd: &Path, session: &str) -> Info {
    read(get, cwd, session)
        .and_then(|bytes| summary_in(&bytes, session))
        .unwrap_or_default()
}

/// The chat of `session`, which runs in `cwd`. `None` when its file is unknown or unreadable.
pub fn chat(cwd: &Path, session: &str, request: &str) -> Option<Chat> {
    let bytes = read(&|name| std::env::var_os(name), cwd, session)?;
    chat_in(&bytes, session, request)
}

/// The export of `session`, which runs in `cwd`: the header's id, version, time and folder,
/// the session name, and the text of each owner and agent message. Tool calls, tool output,
/// system prompts and extension data stay out.
pub fn export(cwd: &Path, session: &str) -> Result<Value, String> {
    let bytes = read(&|name| std::env::var_os(name), cwd, session)
        .ok_or("No Pi session file of a readable size was found for this session.")?;
    export_in(&bytes, session)
}

/// The export of a session file's bytes: see [`export`].
pub fn export_in(bytes: &[u8], session: &str) -> Result<Value, String> {
    let entries = entries(bytes, session)
        .ok_or("The Pi session file does not start with the header of this session.")?;
    let header = &entries[0];
    let info = summary_in(bytes, session).unwrap_or_default();
    let messages: Vec<Value> = messages(&entries)
        .into_iter()
        .map(|message| {
            json!({
                "speaker": if message.speaker == Speaker::You { "owner" } else { "agent" },
                "at": message.at,
                "text": message.text,
            })
        })
        .collect();
    Ok(json!({
        "id": session,
        "version": header["version"],
        "timestamp": header["timestamp"],
        "cwd": header["cwd"],
        "name": info.title,
        "messages": messages,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "0b9f1c2e-1d2a-4c55-9a77-6f3c2a1b0e9d";

    fn header(id: &str) -> String {
        format!(
            r#"{{"type":"session","version":3,"id":"{id}","timestamp":"2026-01-01T00:00:00.000Z","cwd":"/work/repo"}}"#
        )
    }
    fn assistant(text: &str, input: u64, output: u64) -> String {
        format!(
            r#"{{"type":"message","id":"a1","parentId":null,"timestamp":"2026-01-01T00:00:02.000Z","message":{{"role":"assistant","content":[{{"type":"thinking","thinking":"hidden"}},{{"type":"text","text":"{text}"}},{{"type":"toolCall","id":"c1","name":"bash","arguments":{{"command":"env"}}}}],"usage":{{"input":{input},"output":{output},"cacheRead":0,"cacheWrite":0,"totalTokens":{}}},"stopReason":"stop","timestamp":1767225602000}}}}"#,
            input + output
        )
    }
    const USER: &str = r#"{"type":"message","id":"u1","parentId":null,"timestamp":"2026-01-01T00:00:01.000Z","message":{"role":"user","content":"Add a synthetic note","timestamp":1767225601000}}"#;
    const TOOL: &str = r#"{"type":"message","id":"t1","parentId":"a1","timestamp":"2026-01-01T00:00:03.000Z","message":{"role":"toolResult","toolCallId":"c1","toolName":"bash","content":[{"type":"text","text":"SECRET_VALUE=synthetic"}],"isError":false,"timestamp":1767225603000}}"#;

    #[test]
    fn the_session_file_gives_the_name_tokens_and_chat() {
        let named = |name: &str| {
            format!(
                r#"{{"type":"session_info","id":"i1","parentId":null,"timestamp":"2026-01-01T00:00:04.000Z","name":"{name}"}}"#
            )
        };
        // (lines after the header, title, tokens)
        type Row = (Vec<String>, Option<&'static str>, Option<u64>);
        let table: Vec<Row> = vec![
            (vec![], None, None),
            (vec![named("Synthetic task")], Some("Synthetic task"), None),
            // The last name counts; an empty one clears it.
            (vec![named("First"), named("Second")], Some("Second"), None),
            (vec![named("First"), named(" ")], None, None),
            (
                vec![
                    USER.into(),
                    assistant("Done", 1000, 234),
                    TOOL.into(),
                    assistant("More", 1, 2),
                ],
                None,
                Some(1237),
            ),
            (
                vec!["not json".into(), assistant("Done", 5, 5)],
                None,
                Some(10),
            ),
        ];
        for (lines, title, tokens) in table {
            let mut bytes = std::iter::once(header(ID))
                .chain(lines.clone())
                .collect::<Vec<_>>()
                .join("\n");
            bytes.push('\n');
            // A last line without a line end is still being written.
            bytes.push_str(&assistant("partial", 100, 100));
            let info = summary_in(bytes.as_bytes(), ID).unwrap();
            assert_eq!(info.title.as_deref(), title, "{lines:?}");
            assert_eq!(info.tokens, tokens, "{lines:?}");
            assert_eq!(info.gone, Some(false));
        }
        // Another session's file, or a file without a header, tells nothing.
        assert_eq!(
            summary_in(format!("{}\n", header("other")).as_bytes(), ID),
            None
        );
        assert_eq!(summary_in(format!("{USER}\n").as_bytes(), ID), None);
    }

    #[test]
    fn the_chat_and_the_export_hold_only_owner_and_agent_text() {
        let bytes = [
            header(ID),
            USER.into(),
            assistant("Done", 1, 1),
            TOOL.into(),
            "".into(),
        ]
        .join("\n");
        let chat = chat_in(bytes.as_bytes(), ID, "").unwrap();
        let shown: Vec<(Speaker, &str, u64)> = chat
            .messages
            .iter()
            .map(|m| (m.speaker, m.text.as_str(), m.at))
            .collect();
        assert_eq!(
            shown,
            [
                (Speaker::You, "Add a synthetic note", 1_767_225_601_000),
                (Speaker::Agent, "Done", 1_767_225_602_000)
            ]
        );
        // The request itself is not repeated in the chat.
        let chat = chat_in(bytes.as_bytes(), ID, "Add a synthetic note").unwrap();
        assert_eq!(chat.messages.len(), 1);
        let export = export_in(bytes.as_bytes(), ID).unwrap();
        assert_eq!(export["id"], ID);
        assert_eq!(export["cwd"], "/work/repo");
        assert_eq!(
            export["messages"],
            json!([
                {"speaker":"owner","at":1_767_225_601_000_u64,"text":"Add a synthetic note"},
                {"speaker":"agent","at":1_767_225_602_000_u64,"text":"Done"}
            ])
        );
        let text = export.to_string();
        for hidden in ["SECRET_VALUE", "hidden", "env", "toolCall"] {
            assert!(!text.contains(hidden), "{hidden}: {text}");
        }
        assert!(export_in(header("other").as_bytes(), ID).is_err());
    }

    #[test]
    fn the_session_folder_name_follows_pi() {
        for (cwd, name) in [
            ("/work/repo", "--work-repo--"),
            (
                "/work/repo/.worktrees/topic",
                "--work-repo-.worktrees-topic--",
            ),
            (r"C:\work\repo", "--C--work-repo--"),
        ] {
            assert_eq!(folder_name(Path::new(cwd)), name, "{cwd}");
        }
        for (id, ok) in [
            (ID, true),
            ("custom.id_1", true),
            ("-flag", false),
            (".hidden", false),
            ("a b", false),
            ("", false),
        ] {
            assert_eq!(plain(id), ok, "{id}");
        }
    }
}
