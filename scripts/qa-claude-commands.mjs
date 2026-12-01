import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createStreamDeckActionHarness,
  delay,
  waitFor,
} from "./lib/streamdeck-action-harness.mjs";
const helper = resolve(
  "com.todd.streamdeckcodex.sdPlugin/bin/codex-ui-control",
);
const directory = resolve(".cache/control-audit");
mkdirSync(directory, { recursive: true });
const trace = resolve(directory, "claude-command-completion.jsonl");
writeFileSync(trace, "");
function native(op, request) {
  const r = spawnSync(
    helper,
    [
      op,
      ...(request
        ? [Buffer.from(JSON.stringify(request)).toString("base64")]
        : []),
    ],
    { encoding: "utf8", timeout: 20000 },
  );
  const result = JSON.parse(r.stdout || "{}");
  assert(result.ok, result.message);
  return result.providerState;
}
function ui(op, argument) {
  const r = spawnSync(
    "node",
    [
      "/private/tmp/audit-ui.cjs",
      "claude",
      op,
      ...(argument ? [argument] : []),
    ],
    { encoding: "utf8", timeout: 20000 },
  );
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(readFileSync("/private/tmp/audit-claude-ui.json", "utf8"))
    .data.ui_elements;
}
function setDraft(value) {
  const r = spawnSync(
    "/private/tmp/audit-set-composer",
    ["com.anthropic.claudefordesktop", value],
    { encoding: "utf8" },
  );
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), "0");
}
ui("activate");
const initial = native("provider-read");
assert(
  initial.sessions?.[0]?.title.toLowerCase().includes("audit"),
  "Open an isolated audit session first",
);
assert(
  initial.draftEmpty && !initial.recording,
  "QA needs an empty, idle composer",
);
const h = await createStreamDeckActionHarness({
  plugin: resolve("com.todd.streamdeckcodex.sdPlugin/bin/plugin.js"),
  pluginContext: "qa-claude-commands",
  env: {
    CODEX_UI_CONTROL: resolve("scripts/qa-native-completion.mjs"),
    QA_NATIVE_REAL: helper,
    QA_NATIVE_LOG: trace,
  },
});
let sequence = 0;
function completions() {
  return readFileSync(trace, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((s) => JSON.parse(s));
}
async function key(
  command,
  kind = "command",
  settings = {},
  controller = "Keypad",
) {
  const context = `claude-command-${sequence++}`;
  const payload = {
    controller,
    coordinates: { column: 0, row: 0 },
    isInMultiAction: false,
    settings: { provider: "claude", commandId: command, ...settings },
  };
  const send = (event) =>
    h.send({
      event,
      action: `com.todd.streamdeckcodex.${kind}`,
      context,
      device: "qa-stream-deck-plus",
      payload,
    });
  send("willAppear");
  await waitFor(
    () =>
      h.outbound.some(
        (m) =>
          m.context === context &&
          m.event === (controller === "Encoder" ? "setFeedback" : "setImage"),
      ),
    20000,
  );
  const before = completions().length;
  const events = h.outbound.length;
  send(controller === "Encoder" ? "dialUp" : "keyDown");
  if (command !== "dictate" && controller === "Keypad") send("keyUp");
  const result = await waitFor(
    () =>
      completions()
        .slice(before)
        .find(
          (x) =>
            x.operation ===
            (["workflow", "keycap"].includes(kind) ? "workflow" : command),
        ),
    command === "send" ? 35000 : 20000,
    command,
  );
  assert(result.result.ok, JSON.stringify(result.result));
  await delay(200);
  assert(
    !h.outbound
      .slice(events)
      .some((m) => m.context === context && m.event === "showAlert"),
    `${command} showed a warning`,
  );
  return { result: result.result.providerState, send, context };
}
try {
  const fixtureFlag = process.argv.indexOf("--workflows-file");
  if (fixtureFlag >= 0) {
    const cases = JSON.parse(
      readFileSync(process.argv[fixtureFlag + 1], "utf8"),
    );
    for (const test of cases) {
      const before = native("provider-read");
      assert(before.draftEmpty);
      const row = await key(
        "workflow",
        test.kind,
        test.settings,
        test.controller,
      );
      const elements = ui("read");
      const composer = elements.filter((e) => e.ax_role === "AXTextArea");
      assert.equal(composer.length, 1);
      assert.equal(composer[0].value.trim(), test.prompt.trim());
      assert.equal(row.result.target.environment, before.target.environment);
      assert(row.result.target.sessionId.startsWith("draft:"));
      assert(!h.outbound.some((m) => m.event === "showAlert"));
      setDraft("");
      ui("click", "Back");
      row.send("willDisappear");
      assert.deepEqual(native("provider-read").target, before.target);
      console.log(
        JSON.stringify({
          workflow: test.id,
          kind: test.kind,
          controller: test.controller,
          passed: true,
          exactDraft: true,
          submitted: false,
        }),
      );
    }
  }
  for (const spec of fixtureFlag >= 0 ? [] : process.argv.slice(2)) {
    const [requested, workflowId = "tests"] = spec.split(":");
    const command = requested.startsWith("ptt-")
      ? "dictate"
      : requested === "new-send"
        ? "new-chat"
        : requested;
    const before = native("provider-read");
    if (command === "send")
      setDraft("Reply only QA READY. Do not use tools or modify files.");
    const row = await key(
      command,
      command === "workflow" ? "workflow" : "command",
      command === "workflow" ? { workflowId } : {},
    );
    let elements = ui("read");
    if (command === "files") {
      assert(elements.some((e) => /Files|file tree/i.test(e.label)));
      await key("files");
    }
    if (command === "settings" || command === "skills") {
      assert(elements.some((e) => e.label === "Close"));
      ui("click", "Close");
    }
    if (command === "side-chat") {
      assert.equal(
        elements.filter((e) => e.ax_role === "AXTextArea").length,
        2,
      );
      ui("press", "cmd+backslash");
    }
    if (command === "workflow") {
      assert.equal(row.result.draftEmpty, false);
      assert(row.result.target.sessionId.startsWith("draft:"));
      setDraft("");
      ui("click", "Back");
    }
    if (command === "new-chat") {
      assert(row.result.target.sessionId.startsWith("draft:"));
      assert(row.result.draftEmpty);
      if (requested === "new-send") {
        const prompt =
          "Stream Deck draft audit. Reply only QA READY. Do not use tools, edit files, commit, or push.";
        setDraft(prompt);
        const sent = await key("send");
        assert(sent.result.draftEmpty);
        assert.equal(sent.result.target.environment, before.target.environment);
        assert(!sent.result.target.sessionId.startsWith("draft:"));
        assert(ui("read").some((e) => e.label === prompt));
        sent.send("willDisappear");
      }
      ui("click", "Back");
    }
    if (command === "send") {
      assert(row.result.draftEmpty);
      assert(
        elements.some(
          (e) =>
            e.label ===
            "Reply only QA READY. Do not use tools or modify files.",
        ),
      );
    }
    if (command === "dictate") {
      assert.equal(row.result.recording, true);
      spawnSync("osascript", [
        "-e",
        'tell application id "com.openai.codex" to activate',
      ]);
      const start = completions().length;
      if (requested === "ptt-interrupt") await h.close();
      else if (requested === "ptt-timeout") await delay(2500);
      else row.send("keyUp");
      const stopped = await waitFor(
        () =>
          completions()
            .slice(requested === "ptt-timeout" ? 0 : start)
            .find((x) => x.operation === "dictation-stop"),
        20000,
      );
      assert(stopped.result.ok, JSON.stringify(stopped));
      assert.equal(stopped.result.providerState.recording, false);
      ui("activate");
    }
    row.send("willDisappear");
    console.log(
      JSON.stringify({ command: requested, passed: true, independentUI: true }),
    );
    if (!["compact", "send"].includes(command))
      assert.deepEqual(native("provider-read").target, before.target);
  }
} catch (error) {
  writeFileSync(
    trace + ".sdk.json",
    JSON.stringify({ outbound: h.outbound, output: h.output() }, null, 2),
  );
  throw error;
} finally {
  await h.close();
  ui("activate");
  const current = native("provider-read");
  if (current.recording)
    native("claude", { operation: "dictation-stop", target: current.target });
}
