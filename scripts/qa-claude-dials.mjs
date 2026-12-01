import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  createStreamDeckActionHarness,
  waitFor,
  delay,
} from "./lib/streamdeck-action-harness.mjs";
const helper = resolve(
  "com.todd.streamdeckcodex.sdPlugin/bin/codex-ui-control",
);
const trace = resolve(".cache/control-audit/claude-dial-completion.jsonl");
mkdirSync(resolve(".cache/control-audit"), { recursive: true });
writeFileSync(trace, "");
const read = () =>
  JSON.parse(spawnSync(helper, ["provider-read"], { encoding: "utf8" }).stdout)
    .providerState;
spawnSync("osascript", [
  "-e",
  'tell application id "com.anthropic.claudefordesktop" to activate',
]);
const initial = read();
assert(initial.sessions?.[0]?.title.toLowerCase().includes("audit"));
assert(initial.draftEmpty);
const h = await createStreamDeckActionHarness({
  plugin: resolve("com.todd.streamdeckcodex.sdPlugin/bin/plugin.js"),
  pluginContext: "qa-claude-dials",
  env: {
    CODEX_UI_CONTROL: resolve("scripts/qa-native-completion.mjs"),
    QA_NATIVE_REAL: helper,
    QA_NATIVE_LOG: trace,
  },
});
const completions = () =>
  readFileSync(trace, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((s) => JSON.parse(s));
try {
  for (const kind of ["model", "reasoning"]) {
    const context = "qa-claude-" + kind;
    const send = (event, extra = {}) =>
      h.send({
        event,
        context,
        action: "com.todd.streamdeckcodex." + kind,
        device: "qa-stream-deck-plus",
        payload: {
          controller: "Encoder",
          coordinates: { column: kind === "model" ? 2 : 3, row: 0 },
          settings: { provider: "auto" },
          ...extra,
        },
      });
    send("willAppear");
    await waitFor(
      () =>
        h.outbound.some(
          (m) => m.context === context && m.event === "setFeedback",
        ),
      15000,
    );
    for (const ticks of [1, -1]) {
      const marker = h.outbound.length;
      send("dialRotate", { ticks, pressed: false });
      await waitFor(
        () =>
          h.outbound
            .slice(marker)
            .some(
              (m) =>
                m.context === context &&
                m.event === "setFeedback" &&
                m.payload?.indicator?.bar_fill_c === "#F4B740",
            ),
        15000,
        "dial preview",
      );
      const count = completions().length;
      send("dialDown");
      send("dialUp");
      const applied = await waitFor(
        () =>
          completions()
            .slice(count)
            .find((r) => r.operation === kind),
        20000,
        "dial apply",
      );
      assert(applied.result.ok, JSON.stringify(applied));
      await delay(250);
      const actual = read();
      assert.deepEqual(actual.target, initial.target);
      assert.equal(
        actual[kind === "model" ? "model" : "effort"],
        applied.result.providerState[kind === "model" ? "model" : "effort"],
      );
      assert(!h.outbound.some((m) => m.event === "showAlert"));
    }
    assert.equal(
      read()[kind === "model" ? "model" : "effort"],
      initial[kind === "model" ? "model" : "effort"],
    );
    send("willDisappear");
    console.log(
      JSON.stringify({
        environment: initial.target.environment,
        kind,
        previewCommitRestore: true,
        passed: true,
      }),
    );
  }
} finally {
  await h.close();
}
