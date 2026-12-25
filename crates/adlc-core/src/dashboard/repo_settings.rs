//! A read-only view of a repository's settings: every key of its `.adlc/config.json`, grouped,
//! with the default of each known key that the file leaves out. The web view's settings page
//! shows it. Changing a value is a pull request to the repository.
use serde_json::{Value, json};
use std::path::Path;

/// The groups of the view, in order: id and title.
const GROUPS: &[(&str, &str)] = &[
    ("tests", "🧪 Tests"),
    ("checks", "✅ Checks and packs"),
    ("pullRequests", "🚀 Pull requests and commits"),
    ("planning", "🗺️ Planning"),
    ("review", "🔧 Review and mutation"),
    ("rounds", "🔁 Rounds and setup"),
    ("models", "🧠 Models"),
    ("safety", "🛂 Gate, signing and human gates"),
    ("links", "🌐 Links and publishing"),
    ("other", "🗃️ Not used by adlc-next"),
];

/// A known repository key: its dotted path, group, title, meaning, the text of its default, and
/// hidden words that also find it.
struct Known {
    key: &'static str,
    group: &'static str,
    title: &'static str,
    meaning: &'static str,
    default: &'static str,
    tags: &'static [&'static str],
}

const fn known(
    key: &'static str,
    group: &'static str,
    title: &'static str,
    meaning: &'static str,
    default: &'static str,
    tags: &'static [&'static str],
) -> Known {
    Known {
        key,
        group,
        title,
        meaning,
        default,
        tags,
    }
}

/// The repository keys that the view names, in the order they show. The default texts follow the
/// configuration guide.
const KNOWN: &[Known] = &[
    known(
        "test.command",
        "tests",
        "🧪 Test command",
        "The command that runs the tests.",
        "None: init asks for one",
        &["test", "command", "run"],
    ),
    known(
        "test.scopes",
        "tests",
        "🗂️ Test scopes",
        "Commands for changed paths, so a run tests only what changed.",
        "None",
        &["test", "scope", "paths", "slow", "fast"],
    ),
    known(
        "test.selection",
        "tests",
        "🎯 Test selection",
        "How the core picks related tests.",
        "auto",
        &["test", "related", "selection"],
    ),
    known(
        "test.broadTests",
        "tests",
        "🌐 Broad tests",
        "Where the broad test run happens.",
        "local",
        &["test", "broad", "ci", "full"],
    ),
    known(
        "test.ciChecks",
        "tests",
        "🤖 CI checks",
        "The CI checks that stand for the broad tests.",
        "None",
        &["test", "ci", "checks", "github"],
    ),
    known(
        "test.dataFiles",
        "tests",
        "📁 Test data files",
        "Files that count as test data.",
        "None",
        &["test", "data", "fixtures"],
    ),
    known(
        "packs.use",
        "checks",
        "📦 Rule packs",
        "The rule packs that the run checks.",
        "None",
        &["packs", "lint", "rules"],
    ),
    known(
        "repositoryChecks",
        "checks",
        "✅ Repository checks",
        "Extra checks that each run passes.",
        "None",
        &["checks", "lint", "format"],
    ),
    known(
        "staticChecks",
        "checks",
        "🔍 Static checks",
        "Static checks that the run passes.",
        "None",
        &["static", "checks", "lint"],
    ),
    known(
        "signals",
        "checks",
        "📡 Signals",
        "Path and size signals that make a change heavier, with their limits.",
        "None",
        &["signals", "paths", "limits", "risk"],
    ),
    known(
        "pullRequest.artifacts",
        "pullRequests",
        "📦 Run report and tour",
        "How often a run publishes artifacts on the pull request.",
        "complex with a GitHub origin, else off",
        &["artifact", "report", "tour", "diagram"],
    ),
    known(
        "pullRequest.titlePattern",
        "pullRequests",
        "🔤 Title pattern",
        "A regular expression that each pull request title matches.",
        "None",
        &["pr", "title", "pattern", "regex"],
    ),
    known(
        "pullRequest.titleRule",
        "pullRequests",
        "✏️ Title rule",
        "The team's rule for pull request titles. It wins over a personal rule.",
        "None",
        &["pr", "title", "rule"],
    ),
    known(
        "pullRequest.earlyDraft",
        "pullRequests",
        "📝 Early draft",
        "Whether the run opens a draft pull request before review.",
        "true",
        &["pr", "draft"],
    ),
    known(
        "pullRequest.feedbackRounds",
        "pullRequests",
        "💬 Feedback rounds",
        "The most feedback rounds one run may take.",
        "10",
        &["pr", "feedback", "rounds"],
    ),
    known(
        "pullRequest.skipTokens",
        "pullRequests",
        "⏭️ Skip tokens",
        "CI-skip markers that a title or description must not hold.",
        "None",
        &["pr", "ci", "skip"],
    ),
    known(
        "commit.subjectPattern",
        "pullRequests",
        "🧷 Commit subject pattern",
        "A regular expression that each commit subject matches.",
        "None",
        &["commit", "subject", "pattern"],
    ),
    known(
        "screenshots.comment",
        "pullRequests",
        "📸 Screenshot comment",
        "The comment that starts the repository's screenshot tool.",
        "None",
        &["screenshot", "comment"],
    ),
    known(
        "planReview.team",
        "planning",
        "👥 Team review of the plan",
        "Whether each plan opens for team review before approval.",
        "false",
        &["team", "review", "plan"],
    ),
    known(
        "planReview.diagram",
        "planning",
        "🗺️ Plan diagram",
        "How often the planner draws a plan diagram.",
        "off",
        &["diagram", "plan", "visual"],
    ),
    known(
        "planReview.reviewers",
        "planning",
        "🧑‍🤝‍🧑 Plan reviewers",
        "The GitHub logins that review a plan when team review is on.",
        "None",
        &["team", "review", "plan", "reviewers"],
    ),
    known(
        "review.autofix",
        "review",
        "🔧 Review fixes",
        "The team's default level of the findings that the fixer fixes.",
        "medium",
        &["review", "autofix", "fix"],
    ),
    known(
        "review.rounds",
        "review",
        "🔂 Review rounds",
        "Still valid, but it changes no run.",
        "1",
        &["review", "rounds"],
    ),
    known(
        "review.reviewers",
        "review",
        "🧑‍⚖️ Reviewers",
        "Extra paths and limits for some reviewers.",
        "None",
        &["review", "reviewers", "paths"],
    ),
    known(
        "mutation.mode",
        "review",
        "🧬 Mutation testing",
        "Whether the mutation step runs mutants.",
        "off",
        &["mutation", "mutants"],
    ),
    known(
        "mutation.workers",
        "review",
        "👷 Mutation workers",
        "How many workers run mutants at the same time.",
        "1",
        &["mutation", "workers", "parallel"],
    ),
    known(
        "mutation.runawayMinutes",
        "review",
        "⏳ Mutation pause",
        "The estimated minutes above which a mutation run pauses for you.",
        "Two step budgets (about 50)",
        &["mutation", "pause", "slow"],
    ),
    known(
        "rounds.perCause",
        "rounds",
        "🔁 Rounds per cause",
        "Automatic agent rounds for one cause.",
        "2",
        &["rounds", "retry"],
    ),
    known(
        "rounds.perRun",
        "rounds",
        "🔁 Rounds per run",
        "Automatic agent rounds in one run.",
        "8",
        &["rounds", "retry", "limit"],
    ),
    known(
        "rounds.maxCostUsd",
        "rounds",
        "💵 Cost limit",
        "The run cost in US dollars at which automatic rounds stop.",
        "None",
        &["cost", "money", "limit", "budget"],
    ),
    known(
        "setup.command",
        "rounds",
        "⚙️ Setup command",
        "A command that runs once in each checkout, such as an install.",
        "None",
        &["setup", "install", "dependencies"],
    ),
    known(
        "worktree.mode",
        "rounds",
        "🌳 Where new runs work",
        "The team default for where a new run makes its changes.",
        "reuse",
        &["worktree", "checkout", "folder"],
    ),
    known(
        "models",
        "models",
        "🧠 Models",
        "The model for each strength and role, and the allowed families.",
        "The built-in models",
        &["models", "model", "llm", "planner", "builder"],
    ),
    known(
        "gate.mode",
        "safety",
        "🚦 Gate mode",
        "How the pull request gate acts: off, warn or enforce.",
        "warn",
        &["gate", "mode", "enforce"],
    ),
    known(
        "gate.allowExpress",
        "safety",
        "⚡ Express approvals",
        "Whether the gate accepts plans that express approval approved.",
        "false",
        &["gate", "express", "approval"],
    ),
    known(
        "gate.botAccounts",
        "safety",
        "🤖 Bot accounts",
        "Logins whose dependency-only pull requests pass without a run.",
        "None",
        &["gate", "bots", "dependabot"],
    ),
    known(
        "gate.exemptPaths",
        "safety",
        "🚪 Exempt paths",
        "Paths whose changes pass the gate without a run.",
        "None",
        &["gate", "exempt", "docs"],
    ),
    known(
        "signing",
        "safety",
        "🔏 Signing",
        "How the run's statements are signed.",
        "Signing on",
        &["signing", "keys", "evidence"],
    ),
    known(
        "humanGates",
        "safety",
        "🛂 Human gates",
        "Who decides each gate: a person, or a grant.",
        "strict",
        &["gates", "human", "grant", "approval"],
    ),
    known(
        "policy",
        "safety",
        "🏛️ Organisation policy",
        "The organisation policy file of this repository.",
        "None",
        &["policy", "organisation", "lock"],
    ),
    known(
        "links.allowedHosts",
        "links",
        "🔗 Allowed link hosts",
        "Hosts whose links in outside issues the planner reads without asking.",
        "None",
        &["links", "hosts", "allowed"],
    ),
    known(
        "links.publicHosts",
        "links",
        "🌍 Public link hosts",
        "Hosts whose links the run record may hold.",
        "Every link",
        &["links", "hosts", "public", "record"],
    ),
    known(
        "publication.branchMirror",
        "links",
        "🪞 Branch mirror",
        "Whether a run may publish to the branch mirror.",
        "true",
        &["publication", "mirror", "refs"],
    ),
    known(
        "publication.pushRunBranch",
        "links",
        "⬆️ Push the run branch",
        "When the core pushes the run branch after each done.",
        "cloud",
        &["publication", "push", "branch"],
    ),
    known(
        "harnessOwned",
        "links",
        "🧰 Harness files",
        "Paths that every step may write, such as agent notes.",
        "None",
        &["harness", "notes", "paths"],
    ),
    known(
        "learn.gate",
        "links",
        "🎓 Learn gate",
        "Whether the certificate asks for a learning for repeated findings.",
        "off",
        &["learn", "gate", "findings"],
    ),
];

/// The value at the dotted `path` of `config`.
fn at<'a>(config: &'a Value, path: &str) -> Option<&'a Value> {
    path.split('.')
        .try_fold(config, |value, part| value.get(part))
        .filter(|value| !value.is_null())
}

/// Every dotted path of `config` that holds a value which no known key covers.
fn unknown_paths(config: &Value, prefix: &str, out: &mut Vec<String>) {
    let Some(object) = config.as_object() else {
        return;
    };
    for (name, value) in object {
        let path = if prefix.is_empty() {
            name.clone()
        } else {
            format!("{prefix}.{name}")
        };
        let covered = KNOWN
            .iter()
            .any(|known| known.key == path || path.starts_with(&format!("{}.", known.key)));
        if covered {
            continue;
        }
        let parent = KNOWN
            .iter()
            .any(|known| known.key.starts_with(&format!("{path}.")));
        if parent && value.is_object() {
            unknown_paths(value, &path, out);
        } else {
            out.push(path);
        }
    }
}

/// The group of an unknown key: the group of known keys under the same top-level section, else
/// "other", the keys that adlc-next does not read.
fn group_of(path: &str) -> &'static str {
    let section = path.split('.').next().unwrap_or(path);
    KNOWN
        .iter()
        .find(|known| known.key.split('.').next() == Some(section))
        .map_or("other", |known| known.group)
}

/// The view of the repository whose main checkout is `top`.
pub fn view(top: &Path, name: &str) -> Value {
    let file = top.join(".adlc").join("config.json");
    let (config, problem) = match std::fs::read_to_string(&file) {
        Ok(text) => match serde_json::from_str::<Value>(&text) {
            Ok(value) if value.is_object() => (value, None),
            _ => (
                json!({}),
                Some(format!(
                    "{} is not a JSON object, so every value shows its default.",
                    file.display()
                )),
            ),
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => (
            json!({}),
            Some("The repository has no .adlc/config.json, so every value shows its default. Run adlc-next init to create one.".into()),
        ),
        Err(error) => (
            json!({}),
            Some(format!("Cannot read {}: {error}.", file.display())),
        ),
    };
    let mut settings: Vec<Value> = KNOWN
        .iter()
        .map(|known| {
            let value = at(&config, known.key).cloned();
            json!({
                "key": known.key,
                "group": known.group,
                "title": known.title,
                "meaning": known.meaning,
                "default": known.default,
                "value": value,
                "source": if value.is_some() { "repository" } else { "default" },
                "tags": known.tags,
                "experimental": known.key.starts_with("mutation."),
            })
        })
        .collect();
    let mut unknown = Vec::new();
    unknown_paths(&config, "", &mut unknown);
    for path in unknown {
        settings.push(json!({
            "key": path,
            "group": group_of(&path),
            "title": format!("· {path}"),
            "meaning": "adlc-next does not read this key, so it changes no run. Another tool may use it, or it is left over.",
            "default": null,
            "value": at(&config, &path),
            "source": "repository",
            "tags": [],
        }));
    }
    let groups: Vec<Value> = GROUPS
        .iter()
        .map(|(id, title)| json!({"id": id, "title": title}))
        .collect();
    json!({
        "ok": true,
        "name": name,
        "file": file.to_string_lossy(),
        "problem": problem,
        "groups": groups,
        "settings": settings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_come_from_the_file_and_defaults_fill_the_rest() {
        let config = json!({
            "test": {"command": "cargo test", "custom": true},
            "mutation": {"mode": "on"},
            "brandNew": {"flag": 1},
        });
        let mut unknown = Vec::new();
        unknown_paths(&config, "", &mut unknown);
        unknown.sort();
        // (path, group)
        for (path, group) in [("brandNew", "other"), ("test.custom", "tests")] {
            assert!(unknown.contains(&path.to_owned()), "{unknown:?}");
            assert_eq!(group_of(path), group, "{path}");
        }
        assert_eq!(unknown.len(), 2, "{unknown:?}");
        assert_eq!(at(&config, "mutation.mode"), Some(&json!("on")));
        assert_eq!(at(&config, "mutation.workers"), None);
    }
}
