# Codex adapter

This adapter connects [Codex](https://developers.openai.com/codex) to the `adlc-next` core. It is a set of skills. It
has no plugin, hook or MCP server. The agent runs the agent verbs in its shell, and the core decides. The exact rules
are in [the contract](../../docs/contract.md#the-codex-adapter).

## Install

Install the `adlc-next` binary first, and put it on `PATH`. Then run `adlc-next setup codex`. A bare
`adlc-next setup` finds Codex when `codex` is on `PATH` or the Codex folder exists, and asks.

The Codex folder is `CODEX_HOME`, or `~/.codex` when `CODEX_HOME` is not set.

| What `setup codex` installs | Where |
|---|---|
| The [`adlc-next`](../opencode/skills/adlc-next/SKILL.md) skill, to start or resume a run | `<Codex folder>/skills/adlc-next/SKILL.md` |
| The [`adlc-next-report-issue`](../opencode/skills/adlc-next-report-issue/SKILL.md) skill, to report a problem | `<Codex folder>/skills/adlc-next-report-issue/SKILL.md` |
| The `adlc-next-user-config` skill, to change your [personal settings](../../docs/configuration.md) | `<Codex folder>/skills/adlc-next-user-config/SKILL.md` |
| The [`adlc-pr-artifact`](../opencode/skills/adlc-pr-artifact/SKILL.md) skill and its starter page | `<Codex folder>/skills/adlc-pr-artifact/` |
| `binary.json`, the absolute path of the core that runs `setup` | `<Codex folder>/adlc-next/binary.json` |

- Setup records Codex as set up in your personal settings file. Doctor, and so `adlc-next update`, then keeps these
  files current with the core. Its `codex-adapter:` line says when it rewrote one.
- `adlc-next disable codex` and `adlc-next uninstall` remove only these files. Your own skills stay.
- Start a new Codex session after setup. Codex reads skills when a session starts.
- When OpenCode is also set up, Codex can also find the `adlc-next` skill in `~/.agents/skills`. Both copies come from
  the same core and have the same text.

## Use

1. Start Codex in the repository.
2. Type `$adlc-next <request>`, or ask for adlc-next in your own words.
3. The agent runs `adlc-next start '<request>'` in its shell, and then follows each reply of the core.

To resume a run, type `$adlc-next` with no request. The agent then runs `adlc-next next`.

### The Codex sandbox

The `workspace-write` sandbox of Codex keeps the `.git` folder read-only. The core keeps its run state in that
folder, and a run commits. In the sandbox, `start` then refuses with `state-io` and `Operation not permitted`.

- Give Codex write access to the Git folder of the repository when you start it:

  ```sh
  codex --add-dir "$(git rev-parse --path-format=absolute --git-common-dir)"
  ```

- Or approve the command when Codex asks to run it outside the sandbox.

Codex sets `CODEX_THREAD_ID` in the shell of each command. The core uses that thread id as the session, so you do not
pass `--session`. The run records Codex as its harness.

## The dashboard

`adlc-next dashboard` shows a Codex run with `(Codex)` after its session id.

- The `o` key, and `adlc-next dashboard --open <N>`, open the run with `codex resume <thread id>` in the run's worktree.
- The session name comes from `session_index.jsonl` in the Codex folder. The dashboard reads no thread messages, so a
  Codex run has no chat view, no token count and no export.
- The `m` key does not send messages to a Codex run.

## What is not built

Codex has hooks, MCP servers and subagents. This adapter does not use them yet.

| Capability | State under Codex |
|---|---|
| Tool guard (`toolHook`) | Off. No hook denies a write outside the paths of the open step. The core still checks each step at `done`. |
| Turn ends (`turnEnded`) | Off. The core sends no nudge when the agent ends a turn. |
| The `adlc_next` tool | Off. The agent uses the shell verbs. |
| Subagents (`subagents`, `judgeDispatch`) | Off. The run's certificate lists each missing capability. |

A full adapter needs the guard to read the Codex tool names first: `Bash`, `apply_patch` with a patch text,
`spawn_agent` and MCP tools named `mcp__<server>__<tool>`. Codex runs a new hook only after you trust it.

## Check the setup

Ask the agent to run `adlc-next doctor` in a new Codex session.

| Line | What it says |
|---|---|
| `codex-adapter:` | Whether the skills are current. `updated` means that doctor rewrote a file: start a new session. |
| `harness:` | The harness whose shell runs doctor. In Codex it is `codex (CODEX_THREAD_ID is set)`. |
