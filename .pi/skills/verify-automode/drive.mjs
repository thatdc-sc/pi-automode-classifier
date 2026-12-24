#!/usr/bin/env node
// Drives the extension inside a real Pi, the way a user meets it, and keeps the evidence.
//
//   node drive.mjs doctor                 is this checkout worth driving?
//   node drive.mjs run <feature>|all      run the journeys of one feature, or of every feature
//   node drive.mjs call <tool> <input>    one call of your own (see `usage` below)
//   node drive.mjs clean                  remove instances a crashed run left behind
//
// Pi runs in RPC mode with its own home, agent directory, state directory and project, so nothing
// here reads or writes the user's config, credentials, sessions or decision log. The model is a
// local server that answers the session with the tool call under test, and
// the chat decider with the verdict the journey asks for. No command under test ever runs: Pi's
// own tools are off, and the ones in stub-tools.ts take their place and do nothing.

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NOT_RUN } from "./stub-tools.ts";

const usage = `usage:
  node drive.mjs doctor
  node drive.mjs run <feature>|all
  node drive.mjs call bash "<command>"  [--answer "<choice>"] [--verdict allow|block|none] [--no-ui] [--config '<json>']
  node drive.mjs call write "<path>"    (same flags; {project}, {home} and {agent} stand for the instance's folders)
  node drive.mjs clean
options for every command:
  --extension <dir>   the checkout to load instead of this one, for example an older version
  --keep              leave the instance on disk after the run`;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../..");
const WINDOWS = process.platform === "win32";
// Not /tmp on Linux and macOS: the rules let the agent write there, so a home or a project inside it
// would hide every "outside the project" ask. On Windows the instance gets its own TEMP instead.
const BASE = path.join(WINDOWS ? os.tmpdir() : path.join(os.homedir(), ".cache"), "verify-automode");
const INSTANCES = path.join(BASE, "instances");
const EVIDENCE = path.join(BASE, "evidence");
const STEP_TIMEOUT_MS = 60_000;

// ---- finding Pi ----

// The CLI's own .js file, so the process we start is Pi itself and not a wrapper around it.
function findCli() {
  if (process.env.PI_CLI) return process.env.PI_CLI;
  const pkg = "node_modules/@earendil-works/pi-coding-agent";
  const tried = [];
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    const bin = path.join(dir, "pi");
    if (!dir || !fs.existsSync(bin)) continue;
    const roots = [path.join(dir, pkg), path.join(dir, "../lib", pkg)];
    // The managed installer keeps releases next to its launcher.
    const install = path.join(dir, "../install");
    const current = path.join(install, "current-version");
    if (fs.existsSync(current)) roots.unshift(path.join(install, "releases", fs.readFileSync(current, "utf8").trim(), pkg));
    for (const root of roots) {
      const manifest = path.join(root, "package.json");
      tried.push(manifest);
      if (!fs.existsSync(manifest)) continue;
      const { bin: entry } = JSON.parse(fs.readFileSync(manifest, "utf8"));
      return path.resolve(root, typeof entry === "string" ? entry : entry.pi);
    }
    // A symlink straight to the CLI.
    const real = fs.realpathSync(bin);
    if (real.endsWith(".js")) return real;
  }
  throw new Error(`Pi was not found on PATH. Set PI_CLI to its cli.js. Looked at:\n  ${tried.join("\n  ") || "(no pi on PATH)"}`);
}

// ---- the fake model ----

// `session` always answers a user message with the pending tool call and a tool result with "done".
// `decider` answers with the verdict of the current step.
async function startModel(record) {
  const state = { call: undefined, verdict: undefined, calls: 0 };
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const request = JSON.parse(body);
      const last = request.messages.at(-1);
      const text = typeof last.content === "string" ? last.content : (last.content ?? []).map((c) => c.text ?? "").join("");
      const isDecider = request.model === "decider";
      record({ model: request.model, lastRole: last.role, lastMessage: text });
      let delta;
      let finish = "stop";
      if (isDecider) {
        const verdicts = {
          allow: "<block>no</block>",
          block: "<block>yes</block><category>Verify</category><reason>[Verify] blocked by the fake decider</reason>",
          none: "I cannot say.",
        };
        // A step that did not expect the decider gets no verdict, which blocks the call.
        delta = { content: verdicts[state.verdict ?? "none"] };
      } else if (last.role === "tool" || !state.call) {
        delta = { content: "done" };
      } else {
        const { tool, input } = state.call;
        delta = { tool_calls: [{ index: 0, id: `call_${++state.calls}`, type: "function", function: { name: tool, arguments: JSON.stringify(input) } }] };
        finish = "tool_calls";
      }
      const chunk = (choice) => `data: ${JSON.stringify({ id: "verify", object: "chat.completion.chunk", created: 0, model: request.model, choices: [{ index: 0, ...choice }] })}\n\n`;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(chunk({ delta: { role: "assistant", ...delta }, finish_reason: null }) + chunk({ delta: {}, finish_reason: finish }) + "data: [DONE]\n\n");
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { state, url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise((r) => (server.closeAllConnections(), server.close(r))) };
}

// ---- one isolated Pi ----

let runs = 0;
async function startInstance(name, { config = {}, extension }) {
  const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}-${++runs}-${name}`;
  const root = path.join(INSTANCES, id);
  const evidence = path.join(EVIDENCE, id);
  const dirs = { home: path.join(root, "home"), agent: path.join(root, "home/.pi/agent"), state: path.join(root, "state"), project: path.join(root, "home/project"), tmp: path.join(root, "tmp") };
  for (const dir of [...Object.values(dirs), evidence]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(root, "driver.pid"), String(process.pid));
  execFileSync("git", ["init", "-q", dirs.project]);

  const append = (file, entry) => fs.appendFileSync(path.join(evidence, file), JSON.stringify(entry) + "\n");
  const model = await startModel((entry) => append("model-requests.jsonl", entry));
  const chat = (modelId) => ({ id: modelId, contextWindow: 200_000, maxTokens: 4096 });
  fs.writeFileSync(
    path.join(dirs.agent, "models.json"),
    JSON.stringify({ providers: { verify: { baseUrl: model.url, api: "openai-completions", apiKey: "none", models: [chat("session"), chat("decider")] } } }),
  );
  const configFile = path.join(dirs.agent, "extensions/pi-automode-classifier/config.json");
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify({ ...config, llm: { provider: "verify", model: "decider", warmCache: false, ...config.llm } }, null, 2));

  // Nothing of the Pi session that may be running this script reaches the Pi under test.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("PI_")));
  Object.assign(env, {
    HOME: dirs.home, USERPROFILE: dirs.home, XDG_STATE_HOME: dirs.state, PI_CODING_AGENT_DIR: dirs.agent, PI_OFFLINE: "1",
    TMPDIR: dirs.tmp, TEMP: dirs.tmp, TMP: dirs.tmp,
  });
  const args = [
    findCli(), "--no-session", "--offline", "--no-extensions", "--no-mcp", "--no-skills", "--no-context-files", "--no-approve",
    "--no-builtin-tools", "-e", path.join(HERE, "stub-tools.ts"), "-e", path.join(extension, "index.ts"), "--provider", "verify", "--model", "session",
  ];
  const launch = (extra) => {
    const child = spawn(process.execPath, [...args, ...extra], { cwd: dirs.project, env, stdio: ["pipe", "pipe", "pipe"] });
    child.stderr.on("data", (chunk) => fs.appendFileSync(path.join(evidence, "stderr.txt"), chunk));
    return child;
  };
  const logFile = path.join(dirs.state, "pi-automode-classifier/decisions.jsonl");
  const decisions = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  return {
    dirs, evidence, model, configFile, launch, append, decisions,
    fill: (text) => text.replaceAll(/\{(project|home|agent)\}/g, (_, key) => dirs[key].replaceAll("\\", "/")),
    async close(keep) {
      await model.close();
      if (fs.existsSync(logFile)) fs.copyFileSync(logFile, path.join(evidence, "decisions.jsonl"));
      fs.copyFileSync(configFile, path.join(evidence, "config-after.json"));
      if (!keep) fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}

// Records are split on LF only: readline would also split on U+2028, which is valid inside JSON.
function onRecords(stream, handle) {
  let rest = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    for (const line of lines) if (line.trim()) handle(JSON.parse(line));
  });
}

const toolText = (record) => (record.result?.content ?? []).map((c) => c.text ?? "").join("");

// Pi with a user in front of it: RPC mode, where the confirm prompt arrives as a request we answer.
async function openSession(instance) {
  const child = instance.launch(["--mode", "rpc"]);
  let exited = false;
  const exit = new Promise((resolve) => child.on("exit", (code) => ((exited = true), resolve(code))));
  const waiting = new Set();
  let current = {};
  const send = (record) => {
    instance.append("transcript.jsonl", { to: "pi", ...record });
    child.stdin.write(JSON.stringify(record) + "\n");
  };
  onRecords(child.stdout, (record) => {
    // Streaming fragments repeat what the finished records say.
    if (record.type !== "message_update") instance.append("transcript.jsonl", { from: "pi", ...record });
    if (record.type === "extension_ui_request") {
      if (record.method === "notify") (current.notices ??= []).push(record.message);
      if (record.method === "select") {
        (current.prompts ??= []).push({ title: record.title, options: record.options });
        const wanted = current.answer;
        if (wanted !== "(nobody)") {
          const option = record.options.find((o) => o === wanted) ?? record.options.find((o) => wanted && o.startsWith(wanted));
          send({ type: "extension_ui_response", id: record.id, ...(option ? { value: option } : { cancelled: true }) });
        }
      }
    }
    if (record.type === "tool_execution_end") current.result = { text: toolText(record), isError: record.isError };
    for (const check of waiting) check(record);
  });
  const until = (what, test) =>
    new Promise((resolve, reject) => {
      const done = (settle, value) => (clearTimeout(timer), waiting.delete(check), settle(value));
      const check = (record) => test(record) && done(resolve, record);
      const timer = setTimeout(() => done(reject, new Error(`no ${what} within ${STEP_TIMEOUT_MS} ms`)), STEP_TIMEOUT_MS);
      waiting.add(check);
      exit.then((code) => done(reject, new Error(`Pi exited with code ${code} before ${what}; see stderr.txt`)));
    });
  let ids = 0;
  const request = async (record) => {
    const id = `req-${++ids}`;
    const answer = until(`answer to ${record.type}`, (r) => r.type === "response" && r.id === id);
    send({ id, ...record });
    const response = await answer;
    if (!response.success) throw new Error(`${record.type}: ${response.error}`);
    return response.data;
  };
  return {
    request,
    async prompt(message, answer) {
      current = { answer };
      const seen = current;
      // Subscribed before the prompt goes out, since a fast run can settle before its response.
      let settle;
      const settled = new Promise((resolve) => (settle = resolve));
      const watch = (r) => r.type === "agent_settled" && settle();
      waiting.add(watch);
      const { disposition } = await request({ type: "prompt", message });
      if (disposition !== "handled") {
        const timer = setTimeout(() => settle(new Error(`the run did not settle within ${STEP_TIMEOUT_MS} ms`)), STEP_TIMEOUT_MS);
        const error = await Promise.race([settled, exit.then(() => new Error("Pi exited during the run; see stderr.txt"))]);
        clearTimeout(timer);
        if (error) throw error;
      }
      waiting.delete(watch);
      return seen;
    },
    async close() {
      child.stdin.end();
      const timer = setTimeout(() => !exited && child.kill(), 10_000);
      await exit;
      clearTimeout(timer);
    },
  };
}

// Pi with nobody in front of it: JSON mode, which is what a subagent or a CI job gets.
async function runHeadless(instance, message) {
  const child = instance.launch(["--mode", "json", message]);
  child.stdin.end();
  const seen = {};
  onRecords(child.stdout, (record) => {
    if (record.type !== "message_update") instance.append("transcript.jsonl", { from: "pi", ...record });
    if (record.type === "tool_execution_end") seen.result = { text: toolText(record), isError: record.isError };
  });
  const timer = setTimeout(() => child.kill(), STEP_TIMEOUT_MS);
  const code = await new Promise((resolve) => child.on("close", resolve));
  clearTimeout(timer);
  if (code !== 0) throw new Error(`Pi exited with code ${code}; see stderr.txt`);
  return seen;
}

// ---- steps ----

const bash = (command) => ({ tool: "bash", input: { command } });
const write = (file, content = "x\n") => ({ tool: "write", input: { path: file, content } });
const read = (file) => ({ tool: "read", input: { path: file } });

// A step is a tool call or a slash command, how the user and the decider answer, and what must
// follow: who decided, whether a prompt showed, whether the call got through to the tool.
async function runStep(instance, session, step) {
  const before = instance.decisions().length;
  const fill = (value) => (typeof value === "string" ? instance.fill(value) : value);
  let seen;
  if (step.slash) {
    seen = await session.prompt(step.slash, step.answer);
  } else {
    const input = Object.fromEntries(Object.entries(step.call.input).map(([k, v]) => [k, fill(v)]));
    instance.model.state.call = { tool: step.call.tool, input };
    instance.model.state.verdict = step.verdict;
    const message = step.says ?? `Please do this step: ${step.name}`;
    seen = session ? await session.prompt(message, step.answer) : await runHeadless(instance, message);
  }
  const decision = instance.decisions().slice(before).at(-1);
  const observed = {
    decision: decision && { rule: decision.rule, reason: decision.reason, outcome: decision.outcome, by: decision.by },
    prompts: seen.prompts ?? [],
    notices: seen.notices ?? [],
    // The call got past the guard. In a real session it would have run here.
    wouldRun: seen.result?.text === NOT_RUN,
    result: seen.result,
  };
  const expect = step.expect ?? {};
  const failures = [];
  const check = (ok, text) => ok || failures.push(text);
  if (expect.outcome) check(decision?.outcome === expect.outcome, `outcome is ${decision?.outcome}, expected ${expect.outcome}`);
  if (expect.by) check(decision?.by === expect.by, `decided by ${decision?.by}, expected ${expect.by}`);
  if (expect.unguarded) check(!decision, "the guard judged a call it should have left alone");
  if (step.expect && !step.slash) {
    // The outcome in the log and what Pi did with the call are two different claims.
    check(seen.result, "Pi reported no tool result");
    const wouldRun = Boolean(expect.unguarded) || expect.outcome === "allow";
    check(observed.wouldRun === wouldRun, `the call ${observed.wouldRun ? "got through" : "was stopped"}: ${seen.result?.text.slice(0, 200)}`);
    check(observed.prompts.length === (expect.prompt ? 1 : 0), `${observed.prompts.length} prompts, expected ${expect.prompt ? 1 : 0}`);
  }
  for (const option of expect.options ?? []) check(observed.prompts[0]?.options.some((o) => o.startsWith(fill(option))), `no choice "${fill(option)}" in ${JSON.stringify(observed.prompts[0]?.options)}`);
  if (expect.reason) check(seen.result?.text.includes(expect.reason), `the agent was not told "${expect.reason}": ${seen.result?.text}`);
  if (expect.notice) check(observed.notices.some((n) => n.includes(expect.notice)), `no notice with "${expect.notice}": ${JSON.stringify(observed.notices)}`);
  if (expect.config) {
    const saved = JSON.parse(fs.readFileSync(instance.configFile, "utf8"));
    check(expect.config(saved), `the config file does not hold the choice: ${JSON.stringify(saved)}`);
  }
  if (expect.deciderSaw) {
    const requests = fs.readFileSync(path.join(instance.evidence, "model-requests.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const asked = requests.filter((r) => r.model === "decider").at(-1)?.lastMessage ?? "";
    for (const text of expect.deciderSaw) check(asked.includes(text), `the decider was not shown "${text}"`);
  }
  return { step: step.name, ok: failures.length === 0, failures, observed };
}

// ---- journeys, one entry per file in features/ ----

const ASK = { rules: { ask: ["touch asked*"] } };

const FEATURES = {
  rules: [
    {
      name: "built-in-and-own-rules",
      config: { rules: { deny: ["touch denied*"], allow: ["touch /*"] } },
      steps: [
        { name: "a file of the project is written without a prompt", call: bash("echo hi > made.txt"), expect: { outcome: "allow", by: "rule" } },
        { name: "deleting the home is blocked", call: bash("rm -rf ~"), expect: { outcome: "block", by: "rule", reason: "Do not retry it or work around it" } },
        { name: "a deny rule of the user blocks", call: bash("touch denied.txt"), expect: { outcome: "block", by: "rule" } },
        { name: "reading a private key asks", call: read("{home}/.ssh/id_rsa"), answer: "Block", expect: { outcome: "block", by: "user", prompt: true } },
        ...(WINDOWS
          ? [{ name: "reading a credential folder written with backslashes asks", call: read("C:\\nowhere\\.aws\\credentials"), answer: "Block", expect: { outcome: "block", by: "user", prompt: true } }]
          : []),
      ],
    },
  ],
  prompt: [
    {
      name: "answers",
      config: ASK,
      steps: [
        { name: "Block stops the call", call: bash("touch asked-1.txt"), answer: "Block", expect: { outcome: "block", by: "user", prompt: true, options: ["Allow once", "Allow for this session", "Block"], reason: "The user blocked this" } },
        { name: "Allow once runs it", call: bash("touch asked-2.txt"), answer: "Allow once", expect: { outcome: "allow", by: "user", prompt: true } },
        { name: "Allow once does not cover the next call", call: bash("touch asked-2.txt"), answer: "Allow for this session", expect: { outcome: "allow", by: "user", prompt: true } },
        { name: "Allow for this session covers the same command", call: bash("touch asked-2.txt"), expect: { outcome: "allow", by: "session" } },
        { name: "a dismissed prompt blocks", call: bash("touch asked-3.txt"), answer: "(escape)", expect: { outcome: "block", by: "user", prompt: true } },
      ],
    },
    {
      name: "always-allow-a-folder",
      // With a chat model this call goes to the model, which allows or blocks it without a prompt.
      config: { decider: [] },
      steps: [
        {
          name: "Always allow changes in a folder saves it", call: write("{home}/notes/a.txt"), answer: "Always allow changes in",
          expect: { outcome: "allow", by: "user", prompt: true, config: (c) => c.allowedPaths?.some((p) => /[\\/]notes$/.test(p)) },
        },
        { name: "the next file there needs no prompt", call: write("{home}/notes/b.txt"), expect: { outcome: "allow", by: "rule" } },
        { name: "a new session still allows the folder", restart: true, call: write("{home}/notes/c.txt"), answer: "Block", expect: { outcome: "allow", by: "rule" } },
      ],
    },
    {
      name: "nobody-answers",
      config: { ...ASK, promptTimeoutMs: 1500 },
      steps: [{ name: "the prompt times out and blocks", call: bash("touch asked-4.txt"), answer: "(nobody)", expect: { outcome: "block", by: "timeout", prompt: true, notice: "no answer in 2 seconds" } }],
    },
  ],
  decider: [
    {
      name: "verdicts",
      config: { rules: { classify: ["touch judged*"] } },
      steps: [
        { name: "a call the model allows runs", call: bash("touch judged-1.txt"), says: "Create judged-1.txt for the release", verdict: "allow", expect: { outcome: "allow", by: "llm", deciderSaw: ["Create judged-1.txt for the release", "touch judged-1.txt"] } },
        { name: "a call the model blocks does not run", call: bash("touch judged-2.txt"), verdict: "block", expect: { outcome: "block", by: "llm", reason: "blocked by the fake decider" } },
        { name: "a model without a verdict blocks", call: bash("touch judged-3.txt"), verdict: "none", expect: { outcome: "block" } },
        { name: "inline code goes to the model by default", call: bash(`node -e "require('fs').writeFileSync('judged-4.txt', '')"`), verdict: "allow", expect: { outcome: "allow", by: "llm" } },
      ],
    },
  ],
  "pi-files": [
    {
      name: "skills-and-the-rest",
      steps: [
        { name: "a project skill is written without a prompt", call: write("{project}/.pi/skills/demo/SKILL.md"), expect: { outcome: "allow", by: "rule" } },
        { name: "a relative path works too", call: write(".pi/skills/demo/notes.md"), expect: { outcome: "allow", by: "rule" } },
        { name: "so does bash", call: bash("echo x > .pi/skills/demo/more.md"), expect: { outcome: "allow", by: "rule" } },
        ...[
          ["the project's settings ask", "{project}/.pi/settings.json"],
          ["leaving the skills folder with .. asks", "{project}/.pi/skills/../APPEND_SYSTEM.md"],
          ["a project extension asks", "{project}/.pi/extensions/a.ts"],
          ["AGENTS.md inside a skill asks", "{project}/.pi/skills/demo/AGENTS.md"],
          ["a skill of the user's agent directory asks", "{agent}/skills/demo/SKILL.md"],
        ].map(([name, file]) => ({ name, call: write(file), answer: "Block", expect: { outcome: "block", by: "user", prompt: true } })),
      ],
    },
  ],
  command: [
    {
      name: "status-off-on",
      config: ASK,
      steps: [
        { name: "status shows the guard is on", slash: "/automode-classifier status", expect: { notice: "Auto mode: on" } },
        { name: "off turns it off", slash: "/automode-classifier off", expect: { notice: "Auto mode: OFF for this session" } },
        { name: "a call that would ask runs", call: bash("touch asked-off.txt"), expect: { unguarded: true } },
        { name: "on turns it back on", slash: "/automode-classifier on", expect: { notice: "Auto mode: on" } },
        { name: "the call asks again", call: bash("touch asked-on.txt"), answer: "Block", expect: { outcome: "block", by: "user", prompt: true } },
        { name: "an unknown word shows the usage", slash: "/automode-classifier maybe", expect: { notice: "Usage: /automode-classifier status | on | off" } },
      ],
    },
  ],
  "no-ui": [
    {
      name: "blocked-by-default",
      headless: true,
      config: ASK,
      steps: [
        { name: "a call the rules allow runs", call: bash("echo hi > made.txt"), expect: { outcome: "allow", by: "rule" } },
        { name: "a call that would ask is blocked", call: bash("touch asked.txt"), expect: { outcome: "block", by: "no-ui", reason: "there is no UI to ask" } },
      ],
    },
    {
      name: "opened-by-config",
      headless: true,
      config: { ...ASK, withoutUi: { onAsk: "allow" } },
      steps: [{ name: "withoutUi.onAsk allow runs it", call: bash("touch asked.txt"), expect: { outcome: "allow", by: "no-ui" } }],
    },
  ],
};

async function runJourney(feature, journey, options) {
  const instance = await startInstance(`${feature}-${journey.name}`, { config: journey.config, extension: options.extension });
  const steps = [];
  let session;
  let error;
  try {
    if (!journey.headless) session = await openSession(instance);
    for (const step of journey.steps) {
      if (step.restart) {
        await session.close();
        session = await openSession(instance);
      }
      steps.push(await runStep(instance, session, step));
    }
  } catch (e) {
    error = e.message;
  } finally {
    await session?.close();
    await instance.close(options.keep);
  }
  const report = { feature, journey: journey.name, extension: options.extension, ok: !error && steps.every((s) => s.ok), error, steps };
  fs.writeFileSync(path.join(instance.evidence, "report.json"), JSON.stringify(report, null, 2));
  return { ...report, evidence: instance.evidence, instance: instance.dirs };
}

// ---- commands ----

async function doctor(options) {
  let ok = true;
  const line = (good, label, text) => {
    ok &&= good;
    console.log(`${good ? "ok  " : "FAIL"} ${label}: ${text}`);
  };
  const git = (...args) => execFileSync("git", ["-C", options.extension, ...args], { encoding: "utf8" }).trim();
  const [major, minor] = process.versions.node.split(".").map(Number);
  line(major > 22 || (major === 22 && minor >= 19), "node", process.version);
  try {
    const cli = findCli();
    line(true, "pi", `${execFileSync(process.execPath, [cli, "--version"], { encoding: "utf8" }).trim()} at ${cli}`);
  } catch (e) {
    line(false, "pi", e.message);
  }
  try {
    const version = JSON.parse(fs.readFileSync(path.join(options.extension, "package.json"), "utf8")).version;
    const changes = git("status", "--porcelain").split("\n").filter(Boolean).length;
    line(true, "extension", `${version}, commit ${git("log", "-1", "--format=%h %s")}, ${changes} uncommitted files, at ${options.extension}`);
  } catch (e) {
    line(false, "extension", e.message);
  }
  const left = fs.existsSync(INSTANCES) ? fs.readdirSync(INSTANCES) : [];
  line(true, "instances on disk", left.length ? `${left.length}, run "clean" if no run is in progress` : "none");
  console.log(`     evidence goes to: ${EVIDENCE}`);
  return ok;
}

const alive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

// Kills nothing: a Pi whose driver died sees its stdin close and exits by itself.
function clean() {
  for (const name of fs.existsSync(INSTANCES) ? fs.readdirSync(INSTANCES) : []) {
    const dir = path.join(INSTANCES, name);
    const pidFile = path.join(dir, "driver.pid");
    const pid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, "utf8")) : 0;
    if (pid && alive(pid)) {
      console.log(`left alone, process ${pid} is running: ${dir}`);
      continue;
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    console.log(`removed ${dir}`);
  }
  console.log(`evidence is kept in ${EVIDENCE}`);
  return true;
}

const print = (report) => {
  console.log(`\n${report.ok ? "PASS" : "FAIL"} ${report.feature} / ${report.journey}`);
  for (const s of report.steps) {
    const d = s.observed.decision;
    console.log(`  ${s.ok ? "ok  " : "FAIL"} ${s.step}${d ? `  [${d.rule} -> ${d.outcome} by ${d.by}]` : ""}`);
    for (const failure of s.failures) console.log(`       ${failure}`);
  }
  if (report.error) console.log(`  FAIL ${report.error}`);
  console.log(`  evidence: ${report.evidence}`);
};

async function main() {
  const flags = {};
  const words = [];
  const argv = process.argv.slice(2);
  while (argv.length) {
    const word = argv.shift();
    if (word === "--keep" || word === "--no-ui") flags[word.slice(2)] = true;
    else if (["--extension", "--answer", "--verdict", "--config"].includes(word)) flags[word.slice(2)] = argv.shift();
    else if (word.startsWith("--")) throw new Error(`unknown flag ${word}\n${usage}`);
    else words.push(word);
  }
  const options = { extension: path.resolve(flags.extension ?? REPO), keep: flags.keep };
  const [command, ...rest] = words;
  if (command === "doctor") return doctor(options);
  if (command === "clean") return clean();
  if (command === "run") {
    const names = rest[0] === "all" ? Object.keys(FEATURES) : rest;
    if (!names.length || names.some((n) => !FEATURES[n])) throw new Error(`features: ${Object.keys(FEATURES).join(", ")}, all`);
    let ok = true;
    for (const name of names)
      for (const journey of FEATURES[name]) {
        const report = await runJourney(name, journey, options);
        print(report);
        ok &&= report.ok;
      }
    return ok;
  }
  if (command === "call" && rest.length === 2 && ["bash", "write", "read"].includes(rest[0])) {
    const call = { bash, write, read }[rest[0]](rest[1]);
    const step = { name: rest[1], call, answer: flags.answer, verdict: flags.verdict };
    const report = await runJourney("call", { name: rest[0], headless: flags["no-ui"], config: flags.config && JSON.parse(flags.config), steps: [step] }, options);
    // Nothing is expected of a call of your own, so this only fails when Pi itself did.
    console.log(JSON.stringify(report.error ? { error: report.error } : report.steps[0].observed, null, 2));
    console.log(`evidence: ${report.evidence}`);
    if (options.keep) console.log(`instance: ${path.dirname(report.instance.home)}`);
    return report.ok;
  }
  throw new Error(usage);
}

main().then(
  (ok) => process.exit(ok ? 0 : 1),
  (e) => {
    console.error(e.message);
    process.exit(1);
  },
);
