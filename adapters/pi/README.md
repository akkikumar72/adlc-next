# Pi adapter

This folder holds the extension that connects the [Pi](https://pi.dev) coding agent
([source](https://github.com/earendil-works/pi), npm package `@earendil-works/pi-coding-agent`) to the `adlc-next`
core. The extension holds no workflow logic. It forwards Pi's events to `adlc-next serve` and does what the core
answers.

The extension uses only the public Pi extension API. It was checked against Pi 1.12.0: its documentation, its
source, and a live session of the Pi 1.12.0 runtime with this extension, the release core and a scripted model.

## Install

`adlc-next setup pi` installs the extension and its skills, and records Pi as set up. A bare `adlc-next setup` finds
Pi when `pi` is on `PATH` or the Pi agent folder exists, and asks. `adlc-next doctor` then keeps the files current.
After a change, run `/reload` in Pi or start a new Pi session.

| File | Installed at |
|---|---|
| [`index.ts`](index.ts) | `<agent>/extensions/adlc-next/index.ts` |
| `binary.json`, the absolute path of the core | `<agent>/extensions/adlc-next/binary.json` |
| Report, personal settings and pull request artifact skills | `<agent>/skills/` |
| [Main skill](../opencode/skills/adlc-next/SKILL.md) | `~/.agents/skills/adlc-next/SKILL.md`, which Pi also reads |

`<agent>` is the Pi agent folder: `PI_CODING_AGENT_DIR`, or `~/.pi/agent`. Pi loads extensions from
`<agent>/extensions` in every project. The repository needs no Pi configuration, and no project trust.

`adlc-next disable pi` and `adlc-next uninstall` remove only these files. Your other extensions, skills, settings and
sessions stay. `disable pi` keeps the main skill while OpenCode stays set up, because OpenCode reads it too.

## Commands

| In Pi | What it does |
|---|---|
| `/adlc-next <request>` | Starts a run for the request. |
| `/adlc-next` | Continues the run on this branch. |
| `/adlc-next-update [<target>]` | Installs a new core, as in OpenCode. |

The agent talks to the core through the `adlc_next` tool, with the actions `start`, `next`, `done`, `answer`,
`approve`, `status`, `why`, `rebase` and `confirm`. Without the tool, the agent can run the same verbs in the shell.

## What the extension does

| Pi event or API | What the extension does |
|---|---|
| `tool_call`, before each tool call | Sends `tool-before` with `harness: "pi"`. When the core denies the call, it returns `{ block: true, reason }`, so the tool does not run. |
| `agent_settled`, when Pi stops work on a prompt | Sends `turn-ended`. A nudge from the core goes back with `pi.sendMessage(..., { triggerTurn: true })`. An aborted run sends `aborted: true` and gets no nudge. |
| `pi.registerTool("adlc_next")` | Forwards the action. At `start` and `next`, it adds the harness report with `name: "pi"`, so the run records `harness_name: "pi"`. |
| `pi.registerTool("question")` | Shows the questions of a `questionPrompt` in Pi's select dialog. Only the person at the session answers. The agent then submits each answer with `answer`, and the core records it only for an open question. |
| `pi.registerCommand("adlc-next")` | Asks the core for the command text and sends it as your message with `pi.sendUserMessage`. |
| `pi.setSessionName` | Sets the session title that the core supplies, until you rename the session. |
| `session_shutdown` | Stops the `serve` processes. |

The core finds the binary in this order: `ADLC_NEXT_BIN`, then `binary.json` beside the extension, then `adlc-next`
in the first absolute `PATH` folder. It never runs a bare program name.

### When the core is not available

- Every tool still works, and the session gets one warning that the guard cannot check calls.
- The `adlc_next` tool needs the core, so it fails.
- In eval mode, every tool call is blocked.
- The extension tries again on a later call, at least five seconds after the failure.

## Capabilities and limits

The extension reports these capabilities at `start`:

| Capability | Value | Why |
|---|---|---|
| `toolHook` | true | `tool_call` can block a call. |
| `turnEnded` | true | `agent_settled` reports the end of the agent's work. |
| `commandExpansion` | true | `/adlc-next` sends the core's text. |
| `questions` | true with a dialog UI | Print and JSON modes have no person to answer. |
| `subagents`, `judgeDispatch` | false | Pi has no built-in subagents. The agent acts as each role itself. The premortem and the signal triage subagent do not run. |
| `modelPerDispatch` | false | Pi runs one model for each session. The run records it as `sessionModel`. |
| `approvalPrompt`, `approvalPage`, `confirmPrompt` | false | Approve a plan with `adlc-next approve` in a terminal, or say it in chat so the agent relays it with `approve`. |
| `notifications`, `usage` | false | The core notifies. The run has no token report from Pi. |

Other limits:

- A worktree hand-off prints the OpenCode open command. Open Pi in the printed folder yourself.
- The dashboard does not send a message to a Pi session.
- The dashboard finds a session file in the default session folder, or in `PI_CODING_AGENT_SESSION_DIR`. It does not
  read Pi's `sessionDir` setting.
- Pi runs `tool_call` handlers in extension load order, and a handler can change the tool input. An extension that
  loads after this one can change a call after the core has checked it. Only load extensions that you trust.
- Pi's `ls` and `find` tools are off by default. When you turn them on, the guard reads them as reads.

## Dashboard

`adlc-next dashboard` shows a Pi run with `harness: "pi"`. It reads the session file of the run's session for the
title, the token total and the Chat section. It reads only the text of your messages and of the agent's messages,
never tool input or output. `open.command` is `pi --session <id>`, run in the run's worktree. The dashboard never asks
the OpenCode server about a Pi run.

## Tests

The tests use a fake Pi API and a stand-in core. They make no model calls and need no Pi install.

```sh
cargo nextest run -p adlc-next pi_adapter:: claude_code_setup:: dashboard::pi_runs
cargo nextest run -p adlc-core pi_install:: dashboard::pi::
node --test adapters/pi/test/extension.test.mjs
```

The exact adapter rules are in [contract §8](../../docs/contract.md#the-pi-adapter).
