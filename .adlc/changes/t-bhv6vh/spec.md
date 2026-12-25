# Open the dashboard in the browser

## Intent

People want a richer, friendlier view of their runs than the terminal gives. `adlc-next dashboard` now opens a local web page with the same runs and actions as the terminal view. The page also has a theme switch, rotating request hints and a choice of installed harnesses. This run checks the three commits on the branch and adds the missing tests. Issue: mentimeter/adlc-next#2750.

## Done when

1. In a terminal, `adlc-next dashboard` starts the web view and opens a one-time link. `--web` does the same, `--cli` keeps the terminal view, and `--once` and `--json` still print. `--port N` and `--no-open` work.
2. The server listens on the loopback address only. It refuses a request with another host name, a `POST` from another origin, and an API call without the session token. Each link works once.
3. The page gets a snapshot of the runs, with state, phase, progress, times and the actions that apply, and a new snapshot each time the runs change.
4. Stop, delete, message, resume and open work from the page, as in the terminal view. A delete result names no run numbers. A resume from the page is logged with the source `dashboard`.
5. The conversation side view shows the run's chat in pages of 20, from OpenCode or from a Claude Code transcript, with a one-line summary of edits and tests.
6. The dashboard knows when OpenChamber has used a session, so the page links that session to OpenChamber. It waits longer for a page of chat than for the run list.
7. `dashboard.logo` in `.adlc/config.json` picks the Mentimeter logo, no logo, or an image in the repository. A bad image shows the default logo and a warning.
8. A new request starts only in an installed harness: OpenChamber, OpenCode or Claude Code. Before it starts, a clean main checkout on origin's default branch is fast-forwarded to origin. A dirty main, or main on another branch, stays as it is.
9. The personal repository list leaves out repositories in temporary folders, for registration and for the list that the dashboard reads. The current repository always shows.
10. The page has an Auto, Light and Dark theme, remembered in the browser. Its request field shows two hints a day, in an order that repeats only after 60 days.

## Behavior choices

- The command opens the web view only when both input and output are a terminal and `TERM` is not `dumb`. Scripts and pipes keep the table.
- Page-only behavior in outcome 10 has no automated test: the repository runs only Rust tests for these files. The pull request records it with screenshots.

## Out of scope

- Access from other computers, such as the local network or Tailscale.
- Opening a terminal from the page on Windows. The page shows the command to run instead.
- Changes to the terminal view, other than the shared actions and the fast-forward of main.

## Known gaps

None.

## Quality repairs

- A new test file starts the web view and checks it over HTTP: flags, security, snapshot, actions, chat, logo and new requests.
- New rows in the dashboard tests cover the OpenChamber marker, the chat page wait and the temporary-folder rule.
- The contract's dashboard section gains the web view, its flags, its security rules and the new default, so the contract matches the code in this pull request.

## Changed tests

- `crates/adlc-next/tests/it/dashboard.rs`: rows for the OpenChamber marker, chat pages and slow replies, and the temporary-folder rule of the personal list.
- `crates/adlc-next/tests/it/main.rs`: lists the new `dashboard_web` module.

## Outside states

- OpenCode server — not running: the chat says it is not available, and a message or an OpenCode request says no server answers. Test: `crates/adlc-next/tests/it/dashboard_web.rs`
- OpenCode server — slow, or a reply over 32 MiB: the chat page says it is not available. Test: `crates/adlc-next/tests/it/dashboard.rs`
- OpenCode server — session marked by OpenChamber: the session links to OpenChamber. Test: `crates/adlc-next/tests/it/dashboard.rs`
- Browser opener — fails or is not asked: the terminal prints the link. Test: `crates/adlc-next/tests/it/dashboard_web.rs`
- Claude Code — not on the PATH: the page does not offer it, and a request for it is refused. Test: `crates/adlc-next/tests/it/dashboard_web.rs`
- Terminal app — cannot start: the result shows the open command to run. Test: `crates/adlc-next/tests/it/dashboard_web.rs`
- Git origin — fetch fails, or main is dirty or on another branch: the request starts in main as it is. Test: `crates/adlc-next/tests/it/dashboard_web.rs`
- Mentimeter font server — unreachable: the page still loads, because all its own files come from the local server. Test: `crates/adlc-next/tests/it/dashboard_web.rs`

---

## Appendix

### Links

- [`crates/adlc-next/src/cli.rs`](https://github.com/mentimeter/adlc-next/blob/f9e9039a62679321523c67e9c968d6d246711daf/crates/adlc-next/src/cli.rs#L682-L760): the dashboard flags and the choice between web, terminal and table views.
- [`crates/adlc-next/src/verbs.rs`](https://github.com/mentimeter/adlc-next/blob/f9e9039a62679321523c67e9c968d6d246711daf/crates/adlc-next/src/verbs.rs#L247-L260): the dashboard verb, flags and help.
- [`crates/adlc-core/src/dashboard/live.rs`](https://github.com/mentimeter/adlc-next/blob/f9e9039a62679321523c67e9c968d6d246711daf/crates/adlc-core/src/dashboard/live.rs#L315-L527): the terminal actions that moved to `actions.rs`.
- [`crates/adlc-core/src/dashboard/opencode.rs`](https://github.com/mentimeter/adlc-next/blob/f9e9039a62679321523c67e9c968d6d246711daf/crates/adlc-core/src/dashboard/opencode.rs#L60-L71): `Info`, which gains the OpenChamber marker.
- [`crates/adlc-core/src/dashboard/repos.rs`](https://github.com/mentimeter/adlc-next/blob/f9e9039a62679321523c67e9c968d6d246711daf/crates/adlc-core/src/dashboard/repos.rs#L68-L75): the repository list, which gains the temporary-folder rule.
- [`crates/adlc-core/src/engine/start.rs`](https://github.com/mentimeter/adlc-next/blob/f9e9039a62679321523c67e9c968d6d246711daf/crates/adlc-core/src/engine/start.rs#L1730-L1745): registration after a start.
- [`crates/adlc-core/src/resume.rs`](https://github.com/mentimeter/adlc-next/blob/f9e9039a62679321523c67e9c968d6d246711daf/crates/adlc-core/src/resume.rs#L111-L160): resume sources.
- [`docs/contract.md`](https://github.com/mentimeter/adlc-next/blob/f9e9039a62679321523c67e9c968d6d246711daf/docs/contract.md?plain=1#L12833-L12868): the dashboard output modes and flags, which still say the bare command opens the terminal view.
- [`docs/contract.md`](https://github.com/mentimeter/adlc-next/blob/f9e9039a62679321523c67e9c968d6d246711daf/docs/contract.md?plain=1#L31897-L31917): the dashboard repository list.

### Changes

- `crates/adlc-core/src/dashboard/web.rs`: the loopback server, token exchange, Host and Origin checks, snapshot, event stream, actions, logo and new requests. Checks 1, 2, 3, 4, 7, 8.
- `crates/adlc-core/src/dashboard/web/index.html`, `crates/adlc-core/src/dashboard/web/app.js`, `crates/adlc-core/src/dashboard/web/app.css`: the page, built into the binary. Check 10.
- `crates/adlc-core/src/dashboard/web_chat.rs`: chat pages from OpenCode and Claude Code. Check 5.
- `crates/adlc-core/src/dashboard/actions.rs`: actions shared by both views, the resume from the page and the fresh main checkout. Checks 4, 8.
- `crates/adlc-core/src/dashboard/live.rs`: calls the shared actions. Check 4.
- `crates/adlc-core/src/dashboard/opencode.rs`: OpenChamber marker, message pages and a longer wait. Check 6.
- `crates/adlc-core/src/dashboard/render.rs`: shares the time and percentage cells. Check 3.
- `crates/adlc-core/src/dashboard/repos.rs`, `crates/adlc-core/src/dashboard/mod.rs`, `crates/adlc-core/src/engine/start.rs`: the temporary-folder rule. Check 9.
- `crates/adlc-core/src/resume.rs`: the `dashboard` resume source. Check 4.
- `crates/adlc-core/src/worktree.rs`: `update_main_branch` fast-forwards a clean main checkout. Check 8.
- `crates/adlc-next/src/cli.rs`, `crates/adlc-next/src/verbs.rs`: the new flags and the default view. Check 1.
- `docs/contract.md`: the fast-forward and temporary-folder rules are in the commits. The repair adds the web view to "Output modes" and "Flags", and a web view section with the security rules. No check: docs.

### Implementation choices

- The page is plain HTML, JavaScript and CSS, built into the binary. The server uses only the Rust standard library and `serde_json`.
- `ADLC_DASHBOARD_ASSETS` serves the page files from a folder, for work on the page itself.
- The page keeps the token in the browser, so a reload stays signed in. A restart makes a new token.

### Test plan

- Test: `crates/adlc-next/tests/it/dashboard_web.rs`. Each test starts `adlc-next dashboard --web --no-open --port 0` with an isolated home, state folder and repository list. It reads the link from the output and kills the process at the end.
  - `flags_choose_the_view`: `--web` prints the link; `--port` without a number is a usage error; `--once` and `--json` print the table or snapshot.
  - `server_admits_only_its_own_page`: a wrong `Host`, a `POST` with a wrong or no `Origin`, a missing or wrong token, and a second use of a code are refused.
  - `snapshot_and_events_follow_the_runs`: a synthetic run shows with its marker, phase, percent and actions; a new run arrives on the event stream.
  - `actions_act_like_the_terminal_view`: stop an open run, resume it with the `dashboard` source in the log, delete it with a result without numbers; message without a server; open with an empty `PATH`.
  - `chat_pages_read_the_session`: a synthetic Claude Code transcript gives pages of 20 and a summary line; an OpenCode run without a server gives the not-available reply.
  - `logo_follows_the_repository_config`: `mentimeter`, `none`, a good image, and a missing, too big or `..` path.
  - `new_requests_use_installed_harnesses`: with a fake `claude` on the `PATH`, the snapshot offers Claude Code and a request returns a `claude-cli://open` link; without it, the request is refused; an unknown repository is refused. Main is fast-forwarded when clean, and kept when dirty or on another branch.
  - Page files load from the local server with the page policy.
- `crates/adlc-next/tests/it/dashboard.rs`, module `opencode_data`, rows of `openchamber_sessions_and_message_pages`: `metadata.openchamber` marks the session; a message page returns the reply; a silent server gives no page.
- `crates/adlc-next/tests/it/dashboard.rs`, rows of `personal_list_skips_temporary_folders`: a temporary-folder entry of the personal list is skipped, another list keeps it, and the current repository shows.
- Unchanged: these files name `no-open` only as part of other words, such as a pull request state:
  - `crates/adlc-gate/tests/it/config_only.rs`
  - `crates/adlc-gate/tests/it/retroactive.rs`
  - `crates/adlc-next/tests/cli/doctor.rs`
  - `crates/adlc-next/tests/it/approval_signing.rs`
  - `crates/adlc-next/tests/it/planning.rs`
  - `crates/adlc-next/tests/it/remote_run.rs`
- Unchanged: the render cells only become visible to the web view; their output does not change:
  - `crates/adlc-gate/tests/it/gate_practices.rs`
  - `crates/adlc-next/tests/it/dashboard_live.rs`
  - `crates/adlc-next/tests/it/dashboard_render.rs`
  - `crates/adlc-packs/tests/it/reconcile_vectors.rs`
- Unchanged: the plan adds `update_main_branch` and changes no existing worktree behavior:
  - `crates/adlc-next/tests/cli/cli.rs`
  - `crates/adlc-next/tests/it/legacy_relation_budget.rs`
  - `crates/adlc-next/tests/it/merged_branch.rs`
  - `crates/adlc-next/tests/it/worktree.rs`

### Checks

Check 1: `cargo nextest run -p adlc-next dashboard_web::flags_choose_the_view`
Check 2: `cargo nextest run -p adlc-next dashboard_web::server_admits_only_its_own_page`
Check 3: `cargo nextest run -p adlc-next dashboard_web::snapshot_and_events_follow_the_runs`
Check 4: `cargo nextest run -p adlc-next dashboard_web::actions_act_like_the_terminal_view`
Check 5: `cargo nextest run -p adlc-next dashboard_web::chat_pages_read_the_session`
Check 6: `cargo nextest run -p adlc-next opencode_data::openchamber_sessions_and_message_pages`
Check 7: `cargo nextest run -p adlc-next dashboard_web::logo_follows_the_repository_config`
Check 8: `cargo nextest run -p adlc-next dashboard_web::new_requests_use_installed_harnesses`
Check 9: `cargo nextest run -p adlc-next personal_list_skips_temporary_folders`
Check 10: pull-request: screenshots of the Auto, Light and Dark themes and of the request hint on two dates
