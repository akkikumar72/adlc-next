// Runs the Pi extension against a fake Pi API and a stand-in core. The stand-in core is Node itself: the extension
// runs `<ADLC_NEXT_BIN> serve`, and with ADLC_NEXT_BIN set to Node that runs the file `serve` in the session folder.
// No model, no Pi install and no real core.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const EVAL = ["ADLC", "NEXT", "EVAL"].join("_");
const SESSION = "0b9f1c2e-1d2a-4c55-9a77-6f3c2a1b0e9d";

// A stand-in core in CommonJS, so Node runs the file without an extension. It logs each request and answers by op.
const CORE = String.raw`
const { appendFileSync } = require("node:fs");
const lines = require("node:readline").createInterface({ input: process.stdin });
lines.on("line", line => {
  const r = JSON.parse(line);
  appendFileSync("requests.jsonl", line + "\n");
  const reply = { id: r.id, ok: true };
  if (r.op === "tool-before") Object.assign(reply, r.tool === "write"
    ? { decision: "deny", reason: "src/x.rs is protected in step plan.", next: "Call adlc_next with action next." }
    : { decision: "allow" });
  if (r.op === "command") Object.assign(reply, { text: r.arguments + "\n\nCall adlc_next with action start and the request above.", request: r.arguments });
  if (r.op === "start") Object.assign(reply, { run: "T-1", forward: "synthetic-nonce", sessionTitle: "[ADLC] Synthetic note" });
  if (r.op === "turn-ended" && !r.aborted) Object.assign(reply, { nudge: "Call adlc_next with action next.", sessionTitle: "[ADLC] Synthetic note" });
  if (r.op === "done") console.log(JSON.stringify({ id: r.id, replyTimeoutMs: 30000 }));
  console.log(JSON.stringify(reply));
});
`;

// A fresh extension, a fake Pi API and a session folder with the stand-in core.
async function load({ core = CORE, hasUI = true, select, input, env = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "adlc-pi-extension-"));
  copyFileSync(new URL("../index.ts", import.meta.url), join(dir, "index.mjs"));
  if (core) writeFileSync(join(dir, "serve"), core);
  const saved = { ADLC_NEXT_BIN: process.env.ADLC_NEXT_BIN, [EVAL]: process.env[EVAL] };
  process.env.ADLC_NEXT_BIN = core ? process.execPath : join(dir, "missing-adlc-next");
  delete process.env[EVAL];
  Object.assign(process.env, env);
  const handlers = new Map(), tools = new Map(), commands = new Map(), sent = [], messages = [];
  let name;
  const pi = {
    on: (event, handler) => handlers.set(event, [...(handlers.get(event) ?? []), handler]),
    registerTool: tool => tools.set(tool.name, tool),
    registerCommand: (command, options) => commands.set(command, options),
    sendMessage: (message, options) => messages.push({ message, options }),
    sendUserMessage: (text, options) => sent.push({ text, options }),
    getSessionName: () => name,
    setSessionName: value => { name = value; },
  };
  const notices = [];
  const ctx = {
    cwd: dir, hasUI, model: { provider: "synthetic", id: "model-1" },
    sessionManager: { getSessionId: () => SESSION }, isIdle: () => true,
    ui: { notify: (text, level) => notices.push({ text, level }), select: select ?? (async () => undefined), input: input ?? (async () => undefined) },
  };
  const { default: extension } = await import(pathToFileURL(join(dir, "index.mjs")).href);
  extension(pi);
  const emit = async (event, payload = {}) => {
    let result;
    for (const handler of handlers.get(event) ?? []) result = await handler(payload, ctx);
    return result;
  };
  await emit("session_start", { reason: "startup" });
  const requests = () => {
    try {
      return readFileSync(join(dir, "requests.jsonl"), "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
    } catch {
      return [];
    }
  };
  const call = (tool, params) => tools.get(tool).execute("call-1", params, undefined, undefined, ctx);
  const close = async () => {
    await emit("session_shutdown", { reason: "quit" });
    for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : (process.env[key] = value);
    rmSync(dir, { recursive: true, force: true });
  };
  return { emit, call, requests, commands, tools, sent, messages, notices, ctx, name: () => name, rename: value => { name = value; }, close };
}

const until = async check => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(check());
};

test("registers the adlc_next tool, the question tool and both commands", async () => {
  const pi = await load();
  try {
    assert.deepEqual([...pi.tools.keys()], ["adlc_next", "question"]);
    assert.deepEqual([...pi.commands.keys()], ["adlc-next", "adlc-next-update"]);
    assert.deepEqual(pi.tools.get("adlc_next").parameters.required, ["action"]);
  } finally {
    await pi.close();
  }
});

test("the guard asks the core before each tool call and blocks a denied call", async () => {
  const pi = await load();
  try {
    // (tool, input, blocked)
    for (const [tool, input, blocked] of [["read", { path: "README.md" }, false], ["write", { path: "src/x.rs", content: "x" }, true]]) {
      const result = await pi.emit("tool_call", { toolName: tool, toolCallId: "c1", input });
      if (blocked) assert.deepEqual(result, { block: true, reason: "src/x.rs is protected in step plan. Call adlc_next with action next." });
      else assert.equal(result, undefined);
    }
    const sent = pi.requests().filter(r => r.op === "tool-before");
    assert.deepEqual(sent.map(r => [r.session, r.tool, r.harness, r.args.path]), [[SESSION, "read", "pi", "README.md"], [SESSION, "write", "pi", "src/x.rs"]]);
  } finally {
    await pi.close();
  }
});

test("a command saves the request, and start sends it with the Pi report and capabilities", async () => {
  const pi = await load();
  try {
    await pi.commands.get("adlc-next").handler("Add a synthetic note", pi.ctx);
    assert.equal(pi.sent.length, 1);
    assert.match(pi.sent[0].text, /^Add a synthetic note\n\nCall adlc_next with action start/);
    const result = await pi.call("adlc_next", { action: "start", request: "changed by the agent", context: "Agreed in chat." });
    const reply = JSON.parse(result.content[0].text);
    assert.equal(reply.run, "T-1");
    assert.equal(reply.forward, undefined, "the agent never sees the forward nonce");
    assert.equal(pi.name(), "[ADLC] Synthetic note");
    const start = pi.requests().find(r => r.op === "start");
    assert.equal(start.request, "Add a synthetic note");
    assert.equal(start.context, "Agreed in chat.");
    assert.deepEqual(start.harness, { name: "pi", modelNaming: "provider-prefix", agents: [], modelProvider: "synthetic", sessionModel: "synthetic/model-1" });
    assert.equal(start.capabilities.toolHook, true);
    assert.equal(start.capabilities.subagents, false);
    assert.equal(start.capabilities.questions, true);
    assert.equal(start.capabilities.approvalPrompt, false);
    // The saved request is used once.
    await pi.call("adlc_next", { action: "start", request: "second" });
    assert.equal(pi.requests().filter(r => r.op === "start")[1].request, "second");
    const command = pi.requests().find(r => r.op === "command");
    assert.equal(command.arguments, "Add a synthetic note");
    assert.equal(command.name, undefined);
    await pi.commands.get("adlc-next-update").handler("main", pi.ctx);
    assert.equal(pi.requests().filter(r => r.op === "command")[1].name, "adlc-next-update");
  } finally {
    await pi.close();
  }
});

test("a turn end sends turn-ended, delivers the nudge and keeps a name that the person gave", async () => {
  // (name the person gave before the turn end, name after it)
  for (const [given, expected] of [[undefined, "[ADLC] Synthetic note"], ["My own name", "My own name"]]) {
    const pi = await load();
    try {
      if (given) pi.rename(given);
      await pi.emit("agent_settled", { aborted: false });
      await until(() => pi.messages.length === 1);
      assert.deepEqual(pi.messages[0], {
        message: { customType: "adlc-next", content: "Call adlc_next with action next.", display: true },
        options: { triggerTurn: true, deliverAs: "followUp" },
      });
      assert.equal(pi.name(), expected);
      const ended = pi.requests().find(r => r.op === "turn-ended");
      assert.equal(ended.harness, "pi");
      assert.equal(ended.wake, false);
      assert.equal(typeof ended.turnId, "string");
    } finally {
      await pi.close();
    }
  }
  // An aborted run reports the abort and gets no nudge.
  const pi = await load();
  try {
    await pi.emit("agent_settled", { aborted: true });
    await until(() => pi.requests().some(r => r.op === "turn-ended"));
    assert.equal(pi.requests().find(r => r.op === "turn-ended").aborted, true);
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(pi.messages.length, 0);
  } finally {
    await pi.close();
  }
});

test("a done keeps waiting under the core's reply budget", async () => {
  const pi = await load();
  try {
    const result = await pi.call("adlc_next", { action: "done", run: "T-1" });
    assert.equal(JSON.parse(result.content[0].text).ok, true);
  } finally {
    await pi.close();
  }
});

test("without a core every tool passes with one warning, except adlc_next and eval runs", async () => {
  // (environment, read blocked)
  for (const [env, evalRun] of [[{}, false], [{ [EVAL]: "1" }, true]]) {
    const pi = await load({ core: null, env });
    try {
      const read = await pi.emit("tool_call", { toolName: "read", toolCallId: "c1", input: { path: "a" } });
      const again = await pi.emit("tool_call", { toolName: "bash", toolCallId: "c2", input: { command: "ls" } });
      const tool = await pi.emit("tool_call", { toolName: "adlc_next", toolCallId: "c3", input: { action: "next" } });
      assert.match(tool.reason, /adlc-next is unavailable/);
      if (evalRun) {
        assert.equal(read.block, true);
        assert.equal(again.block, true);
        assert.equal(pi.notices.length, 0);
      } else {
        assert.equal(read, undefined);
        assert.equal(again, undefined);
        assert.equal(pi.notices.length, 1, "one warning only");
        assert.match(pi.notices[0].text, /guard cannot check them/);
      }
      await assert.rejects(pi.call("adlc_next", { action: "next" }), /adlc-next is unavailable/);
    } finally {
      await pi.close();
    }
  }
});

test("the question tool asks in Pi's dialogs and returns the answers by question id", async () => {
  const questions = [
    { question: "Which format?", header: "D1", options: [{ label: "CSV", description: "Option 1, recommended: small" }, { label: "JSON", description: "Option 2" }], multiple: false },
    { question: "Which name?", header: "D2", options: [{ label: "note", description: "Option 1" }] },
  ];
  // (select answers, typed answer, result text or null when the form closes)
  for (const [picks, typed, expected] of [
    [["CSV - Option 1, recommended: small", "note - Option 1"], undefined, "The owner answered:\nD1: CSV\nD2: note"],
    [["JSON - Option 2", "Type my own answer"], "memo", "The owner answered:\nD1: JSON\nD2: memo"],
    [[undefined], undefined, null],
  ]) {
    const queue = [...picks];
    const pi = await load({ select: async () => queue.shift(), input: async () => typed });
    try {
      const result = await pi.call("question", { questions });
      if (expected) assert.equal(result.content[0].text, expected);
      else assert.match(result.content[0].text, /closed the form without an answer/);
    } finally {
      await pi.close();
    }
  }
  const pi = await load({ hasUI: false });
  try {
    await assert.rejects(pi.call("question", { questions }), /No person can answer/);
  } finally {
    await pi.close();
  }
});
