// The Pi extension of adlc-next. It holds no workflow logic: it forwards Pi's events to `adlc-next serve` over JSON
// Lines and does what the core answers. The only rule here is the outage rule of contract section 8.
// The file is plain JavaScript, so Pi (through jiti) and Node both load it without a TypeScript step.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const HARNESS = "pi";
const INSTALL = "adlc-next is unavailable: install adlc-next, put it on PATH, then run adlc-next doctor. It retries on a later call.";
const PASS = " Tools still work, but the guard cannot check them until adlc-next answers.";
const DEAD = "adlc-next did not answer after its time limit, so the extension stopped it. Run adlc-next doctor if this repeats.";
const BAD = "adlc-next sent a reply that is not JSON or breaks the protocol, so the extension stopped it. Run adlc-next doctor.";
// A new core can start slowly, so a request's own limit runs only after the core first answers.
const FIRST_ANSWER = 60000, LIMIT = 10000, STALL = 60000, RETRY = 5000;
// While the main process holds a request, these go to a second process, so a long done cannot hold up a tool check
// or the owner's stop.
const QUICK = new Set(["tool-before", "status", "cancel", "confirm", "rebase", "answer", "approve", "why"]);
// A request that may run long keeps its place after its limit; others fail and the agent checks with status or next.
const WAIT = new Set(["done", "approve", "confirm", "turn-ended"]);

// The capabilities that start reports (contract section 8, "Capabilities"). `questions` needs a person at a Pi
// dialog, so print and JSON modes report false.
export function capabilities(ctx) {
  return {
    toolHook: true, subagents: false, modelPerDispatch: false, turnEnded: true, questions: !!ctx.hasUI,
    notifications: false, commandExpansion: true, approvalPrompt: false, approvalPage: false, confirmPrompt: false,
    usage: false, judgeDispatch: false,
  };
}

// The `harness` report of start and next. `name` makes the run record the Pi harness. Pi runs one model per session.
export function harnessReport(ctx) {
  const report = { name: HARNESS, modelNaming: "provider-prefix", agents: [] };
  const provider = ctx.model?.provider, id = ctx.model?.id;
  if (typeof provider === "string" && /^[^\s/]+$/.test(provider)) report.modelProvider = provider;
  if (typeof id === "string" && /^\S+$/.test(id)) report.sessionModel = report.modelProvider ? `${provider}/${id}` : id;
  return report;
}

export default function adlcNext(pi) {
  const here = dirname(fileURLToPath(import.meta.url));
  let cwd = process.cwd(), lastTitle, wakeTimer, warned = false;
  const core = coreRouter(() => coreBinary(here), () => cwd);
  // The request of the last `/adlc-next` command, by session. The next start carries it word for word.
  const requests = new Map();
  const sid = ctx => ctx.sessionManager.getSessionId();
  const notify = (ctx, text, level = "warning") => { if (ctx.hasUI) ctx.ui.notify(text, level); };
  // The core's session title, unless the person renamed the session after the last title that this extension set.
  const applyTitle = title => {
    if (typeof title !== "string" || !title) return;
    const current = pi.getSessionName();
    if ((current && current !== lastTitle) || current === title) return;
    pi.setSessionName(title);
    lastTitle = title;
  };

  pi.on("session_start", (_event, ctx) => { cwd = ctx.cwd; });
  pi.on("session_shutdown", () => { clearTimeout(wakeTimer); core.stop(); });

  // Before every tool call: the core allows or denies it. While the core is down, every tool passes with one
  // warning, except the adlc_next tool and eval runs.
  pi.on("tool_call", async (event, ctx) => {
    try {
      const r = await core.ask(sid(ctx), "tool-before", { tool: event.toolName, args: event.input, harness: HARNESS });
      if (r.ok === true && r.decision === "allow") {
        if (typeof r.warning === "string" && r.warning) notify(ctx, r.warning);
        return undefined;
      }
      const reason = [r.reason ?? r.refusal?.message ?? "The core did not allow this call.", r.next ?? r.refusal?.next ?? "Call adlc_next with action next."];
      return { block: true, reason: reason.join(" ") };
    } catch (error) {
      const message = error?.message ?? String(error);
      if (error?.down !== true || process.env.ADLC_NEXT_EVAL || event.toolName === "adlc_next") return { block: true, reason: message };
      if (!warned) { warned = true; notify(ctx, message + PASS); }
      return undefined;
    }
  });

  // The end of the agent's work on a prompt: the core may send a nudge, a session title and a time to wake again.
  const turnEnded = async (session, args) => {
    clearTimeout(wakeTimer);
    try {
      const r = await core.ask(session, "turn-ended", { ...args, harness: HARNESS });
      const ms = r.wakeAfterMs;
      if (Number.isFinite(ms) && ms >= 0) {
        wakeTimer = setTimeout(() => void turnEnded(session, { wake: true, turnId: r.wakeId, wakeGeneration: r.wakeGeneration }), ms);
        wakeTimer.unref?.();
      }
      if (r.duplicate) return;
      applyTitle(r.sessionTitle);
      if (typeof r.nudge === "string" && r.nudge) {
        pi.sendMessage({ customType: "adlc-next", content: r.nudge, display: true }, { triggerTurn: true, deliverAs: "followUp" });
      }
    } catch {
      // A core that is down sends no nudge. The next tool call reports the outage.
    }
  };
  pi.on("agent_settled", (event, ctx) => {
    const session = sid(ctx);
    void turnEnded(session, event?.aborted ? { aborted: true } : { wake: false, turnId: randomUUID() });
  });

  pi.registerTool({
    name: "adlc_next",
    label: "adlc-next",
    description: TOOL_DESCRIPTION,
    parameters: TOOL_PARAMETERS,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const { action, ...args } = params ?? {};
      const session = sid(ctx), saved = action === "start" ? requests.get(session) : undefined;
      // The command's text replaces the request; the agent's context stays in args.
      if (saved) args.request = saved.text;
      if (action === "start" || action === "next") args.harness = harnessReport(ctx);
      args.capabilities = action === "start" ? capabilities(ctx) : { questions: !!ctx.hasUI, approvalPrompt: false };
      const asked = core.ask(session, action, args);
      const r = action === "done" ? await cancellable(asked, signal, () => cancelDone(core, session)) : await asked;
      if (action === "start" && (r.ok === true || r.refusal?.code === "run-open") && requests.get(session) === saved) requests.delete(session);
      // The forward nonce binds a form answer to a reply. This extension has no such form, so the agent never sees it.
      delete r.forward;
      if (action !== "why") applyTitle(r.sessionTitle);
      return { content: [{ type: "text", text: JSON.stringify(r) }], details: {} };
    },
  });

  // The core's question form (`questionPrompt`): Pi's own dialogs, which only the person at this session answers.
  pi.registerTool({
    name: "question",
    label: "Question",
    description: "Ask the owner the questions of an adlc_next questionPrompt in Pi's own dialogs, and wait for the answers. "
      + "Call it only with a questionPrompt's args, exactly as the packet gives them. Then submit each answer with adlc_next "
      + "action answer, for the question id in its header.",
    parameters: QUESTION_PARAMETERS,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      if (!ctx.hasUI) throw new Error("No person can answer a form in this Pi mode. Relay the questions in chat and end your turn.");
      const answers = [];
      for (const entry of params?.questions ?? []) {
        const answer = await askOwner(ctx, entry, signal);
        if (answer === undefined) {
          return { content: [{ type: "text", text: "The owner closed the form without an answer. Relay the open questions in chat and end your turn." }], details: {} };
        }
        answers.push({ question: entry.header, answer });
      }
      const text = ["The owner answered:", ...answers.map(a => `${a.question}: ${a.answer}`)].join("\n");
      return { content: [{ type: "text", text }], details: { answers } };
    },
  });

  // `/adlc-next <request>` and `/adlc-next-update [<target>]`: the core supplies the text, and the extension sends it
  // as the person's message.
  const command = (name, description) => pi.registerCommand(name, {
    description,
    handler: async (args, ctx) => {
      const session = sid(ctx);
      let r;
      try {
        r = await core.ask(session, "command", { ...(name === "adlc-next" ? {} : { name }), arguments: args ?? "" });
      } catch (error) {
        notify(ctx, error?.message ?? String(error), "error");
        return;
      }
      if (name === "adlc-next") {
        if (r.request != null) requests.set(session, { text: r.request });
        else requests.delete(session);
      }
      if (r.ok !== true) {
        notify(ctx, [r.refusal?.message, r.refusal?.next].filter(Boolean).join(" ") || "adlc-next refused the command.", "error");
        return;
      }
      if (ctx.isIdle()) pi.sendUserMessage(r.text);
      else pi.sendUserMessage(r.text, { deliverAs: "followUp" });
    },
  });
  command("adlc-next", "Start or resume a change with adlc-next.");
  command("adlc-next-update", "Install a new adlc-next core: a release, main, a branch, a pull request or a local clone.");
}

// One question of a questionPrompt in Pi's select dialog. Undefined when the person closes the dialog.
async function askOwner(ctx, entry, signal) {
  const OWN = "Type my own answer", DONE = "Done";
  const options = Array.isArray(entry.options) ? entry.options : [];
  const shown = options.map(o => (o.description ? `${o.label} - ${o.description}` : o.label));
  const title = `${entry.header}: ${entry.question}`;
  const picked = [];
  for (;;) {
    const choice = await ctx.ui.select(title, [...shown, ...(entry.multiple && picked.length ? [DONE] : []), OWN], { signal });
    if (choice === undefined) return picked.length ? picked.join(", ") : undefined;
    if (choice === DONE) return picked.join(", ");
    if (choice === OWN) {
      const typed = (await ctx.ui.input(title, "", { signal }))?.trim();
      if (typed) picked.push(typed);
      return picked.length ? picked.join(", ") : undefined;
    }
    const label = options[shown.indexOf(choice)]?.label ?? choice;
    if (!entry.multiple) return label;
    if (!picked.includes(label)) picked.push(label);
  }
}

// The reply of `asked`, unless `signal` aborts first: then `cancel` runs and the call fails with what it says.
async function cancellable(asked, signal, cancel) {
  if (!signal) return asked;
  let onAbort;
  const aborted = new Promise(resolve => {
    onAbort = resolve;
    if (signal.aborted) resolve();
    else signal.addEventListener("abort", resolve, { once: true });
  });
  try {
    const first = await Promise.race([asked.then(r => ({ r })), aborted.then(() => undefined)]);
    if (first) return first.r;
  } finally {
    signal.removeEventListener?.("abort", onAbort);
  }
  asked.catch(() => {});
  throw new Error(await cancel());
}

// A cancelled done: a second core process ends the process that runs done (contract section 8, "Cancel a running done").
async function cancelDone(core, session) {
  const text = "The call was cancelled. Call next to resume.";
  try {
    const r = await core.ask(session, "cancel");
    if (r?.cancelled === true) core.restart();
    if (r?.leftover) return `${text} ${r.leftover.message} ${r.leftover.next}`;
    if (r?.ok === false && r.refusal) return `${text} ${r.refusal.message} ${r.refusal.next}`;
  } catch {
    // A core that cannot cancel leaves done running; its reply comes to no one.
  }
  return text;
}

// The main serve process and, while it holds a request, a second one for quick requests. A failed process is
// started again on a later request, at least five seconds after the failure; a replaced core at once.
function coreRouter(bin, folder) {
  let main, quick;
  const fresh = c => !c || c.retired || (c.failure && (c.failure.replaced || Date.now() - c.failedAt >= RETRY));
  const pick = op => {
    if (QUICK.has(op) && main && !main.failure && main.pending.size) return fresh(quick) ? (quick = serve(bin, folder())) : quick;
    return fresh(main) ? (main = serve(bin, folder())) : main;
  };
  const ask = async (session, op, args = {}, retried = false) => {
    const c = pick(op);
    await c.ready;
    try {
      return await c.send({ ...args, session, op, replyBudget: true });
    } catch (error) {
      if (retried || !error?.replaced) throw error;
      return ask(session, op, args, true);
    }
  };
  return {
    ask,
    // A cancel ended the main process on purpose: the next request starts a new core at once.
    restart: () => { if (main) main.retired = true, main.stop(); },
    stop: () => { main?.stop(); quick?.stop(); },
  };
}

// One `adlc-next serve` process. The core answers in order, so only the oldest waiting request has a running limit.
function serve(bin, cwd) {
  const pending = new Map(), c = { pending, failure: null, failedAt: 0 };
  let serial = 0, answered = false, spawned = false, child, lines, timer, stall;
  const fail = (message, mark = {}) => {
    if (c.failure) return;
    c.failure = Object.assign(new Error(spawned ? message : INSTALL), { down: true }, mark);
    c.failedAt = Date.now();
    clearTimeout(timer), clearTimeout(stall);
    for (const p of pending.values()) p.reject(c.failure);
    pending.clear();
    lines?.close();
    child?.kill();
  };
  c.stop = () => fail("adlc-next stopped because the Pi session ended.");
  const hold = on => { for (const s of [child, child?.stdin, child?.stdout]) on ? s?.ref?.() : s?.unref?.(); };
  const arm = () => {
    clearTimeout(timer);
    const [id, p] = pending.entries().next().value ?? [];
    if (!p) return hold(false);
    timer = setTimeout(() => {
      stall ??= setTimeout(() => fail(DEAD), STALL);
      if (WAIT.has(p.op)) return;
      pending.delete(id);
      p.reject(new Error(`adlc-next missed the ${p.op} time limit. Call adlc_next with action status before you repeat a start, answer, done, approve or confirm.`));
      arm();
    }, answered ? p.limit : FIRST_ANSWER);
  };
  const path = bin();
  try {
    if (!path) throw new Error(INSTALL);
    child = spawn(path, ["serve"], { cwd, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  } catch {
    fail(INSTALL);
    c.ready = Promise.resolve();
    c.send = () => Promise.reject(c.failure);
    return c;
  }
  c.ready = new Promise(resolve => {
    child.once("spawn", () => { spawned = true; resolve(); });
    child.once("error", () => resolve());
  });
  child.on("error", () => fail(INSTALL));
  child.on("exit", (code, signal) => fail(`adlc-next exited${signal ? ` by signal ${signal}` : code != null ? ` with code ${code}` : ""}. Run adlc-next doctor if this repeats.`));
  child.stdin.on("error", () => fail("adlc-next closed its input. Run adlc-next doctor if this repeats."));
  lines = createInterface({ input: child.stdout });
  lines.on("line", line => {
    if (c.failure) return;
    let r;
    try { r = JSON.parse(line); } catch { return fail(BAD); }
    clearTimeout(stall), stall = undefined;
    if (r?.ok === false && r.refusal?.code === "core-replaced") return fail("adlc-next was replaced by a new install.", { replaced: true });
    if (r?.id == null) {
      const f = r?.refusal;
      return fail(f?.message ? `adlc-next refused to serve: ${[f.message, f.next].filter(Boolean).join(" ")}` : BAD);
    }
    const p = pending.get(r.id);
    // A reply to a request that already missed its limit has no one waiting.
    if (!p) return;
    answered = true;
    if ("replyTimeoutMs" in r || "phase" in r || "stage" in r) {
      if (!Number.isInteger(r.replyTimeoutMs) || r.replyTimeoutMs <= 0) return fail(BAD);
      p.limit = r.replyTimeoutMs;
      return arm();
    }
    pending.delete(r.id);
    p.resolve(r);
    arm();
  });
  c.send = request => new Promise((resolve, reject) => {
    if (c.failure) return reject(c.failure);
    const id = ++serial;
    pending.set(id, { op: request.op, resolve, reject, limit: LIMIT });
    hold(true);
    if (pending.size === 1) arm();
    child.stdin.write(`${JSON.stringify({ ...request, id })}\n`);
  });
  return c;
}

// The core: ADLC_NEXT_BIN, else the absolute path that setup pinned beside this file, else adlc-next in the first
// absolute PATH folder that holds it. A bare program name never runs: Windows would look in the working folder first.
export function coreBinary(folder, env = process.env) {
  return env.ADLC_NEXT_BIN || pinned(join(folder, "binary.json")) || onPath(env.PATH);
}

function pinned(file) {
  try {
    const pin = JSON.parse(readFileSync(file, "utf8"));
    return typeof pin === "string" && isAbsolute(pin) && statSync(pin).isFile() ? pin : "";
  } catch {
    return "";
  }
}

function onPath(path = "") {
  const name = process.platform === "win32" ? "adlc-next.exe" : "adlc-next";
  for (const folder of path.split(delimiter)) {
    if (!isAbsolute(folder)) continue;
    try {
      if (statSync(join(folder, name)).isFile()) return join(folder, name);
    } catch {
      // Not here.
    }
  }
  return "";
}

const text = description => (description ? { type: "string", description } : { type: "string" });
const choices = values => ({ type: "string", enum: values });

// The two rules after the first sentence are the core's OWNER_TEXT_RULE and PROGRESS_RULE, as in the OpenCode tool.
const TOOL_DESCRIPTION = "Use only for owner /adlc-next requests or runs already open in this session. "
  + "Every line you write in the chat reaches the owner. Write only what the packet asks you to tell them. "
  + "To tell the owner where the run is, name the packet's stepPhase.label, never a step count. When a packet has phaseIntro, first tell the owner that line, word for word, once. "
  + "Follow the core's step packet. Relay owner questions/refusals verbatim; fix agent ones privately. "
  + "After plan approval, ask the owner no question of your own; the core asks when it needs them. To stop a run, call confirm with kind stop; ask nothing first. "
  + "End a turn that waits on the owner with one concrete next step they can answer in a word.";

const TOOL_PARAMETERS = {
  type: "object",
  properties: {
    action: choices(["start", "next", "done", "answer", "approve", "status", "why", "rebase", "confirm"]),
    request: text(), run: text(), step: text(), question: text(), text: text(), reply: text(), promptRefused: text(),
    items: { type: "array", items: text() },
    params: { type: "object", description: "For confirm: the confirmation params." },
    answers: {
      type: "array",
      items: { type: "object", properties: { question: text(), text: text(), reply: text() }, required: ["question"], additionalProperties: false },
    },
    kind: text(),
    reason: text("For confirm: the reason for the confirmation. For done at plan or after planning: a short report of a blocker that needs the owner's decision or action. The core asks the owner."),
    artifacts: choices(["off", "complex", "most", "every"]),
    diagram: choices(["off", "complex", "most", "every"]),
    handoff: text(), longChat: choices(["fresh-session"]),
    overrides: {
      type: "array",
      items: { type: "object", properties: { key: text(), value: text(), quote: text() }, required: ["key", "value", "quote"], additionalProperties: false },
      description: "Only for start and next: each setting that the owner's own words ask to change for this run, as a list of {key, value, quote}, "
        + "with quote their exact words. Do not ask the owner to confirm; post the settingsChanged lines of the reply.",
    },
    models: {
      type: "object", additionalProperties: text(),
      description: "Only for start, and only when the owner names a model: the owner's words for the model, under planner, builder or fixer, "
        + "or under * when they name no role. Pass their words; do not pick or look up a model id yourself.",
    },
    context: text("Only for start: your own summary of what the chat agreed before this run, kept apart from the request. "
      + "Its first paragraph says what the work is for, in at most two sentences; decisions, constraints and links follow. "
      + "Under a Decisions: line, write each agreed choice as `- D1 <question> Owner: <answer>`. Pass it even with a request such as go. "
      + "Never change the request to hold it."),
  },
  required: ["action"],
  additionalProperties: false,
};

const QUESTION_PARAMETERS = {
  type: "object",
  properties: {
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          question: text(), header: text(), multiple: { type: "boolean" },
          options: { type: "array", items: { type: "object", properties: { label: text(), description: text() }, required: ["label"] } },
        },
        required: ["question", "header", "options"],
      },
    },
  },
  required: ["questions"],
};
