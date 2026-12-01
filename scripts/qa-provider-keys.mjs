import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import {
  createStreamDeckActionHarness,
  delay,
  waitFor,
} from "./lib/streamdeck-action-harness.mjs";
const fixturePath =
  process.argv[process.argv.indexOf("--profile-fixtures") + 1];
const fixtures = process.argv.includes("--profile-fixtures")
  ? JSON.parse(readFileSync(fixturePath, "utf8"))
  : [];
const keys = [
  "codex-weekly",
  "codex-context",
  "claude-weekly",
  "claude-context",
];
const harness = await createStreamDeckActionHarness({
  plugin: resolve("com.todd.streamdeckcodex.sdPlugin/bin/plugin.js"),
  pluginContext: "qa-provider-keys",
});
const event = (kind, phase, name) => ({
  event: name,
  action: `com.todd.streamdeckcodex.${kind}`,
  context: `${phase}-${kind}`,
  device: "qa-stream-deck-plus",
  payload: {
    controller: "Keypad",
    coordinates: { column: keys.indexOf(kind), row: 0 },
    settings: fixtures.find((row) => row.kind === kind)?.settings ?? {},
    isInMultiAction: false,
  },
});
const svg = (kind, phase) => {
  const m = harness.outbound.findLast(
    (m) => m.context === `${phase}-${kind}` && m.event === "setImage",
  );
  return m
    ? Buffer.from(m.payload.image.split(",")[1], "base64").toString()
    : "";
};
try {
  if (fixtures.length) {
    for (const kind of keys)
      assert(
        fixtures.some((row) => row.kind === kind),
        `Missing installed ${kind}`,
      );
    console.log(
      JSON.stringify({
        savedProfileKeys: fixtures.filter((row) => keys.includes(row.kind))
          .length,
        settingsFromInstalledProfiles: true,
      }),
    );
  }
  for (const phase of ["Claude", "ChatGPT"]) {
    const activated = spawnSync(
      "osascript",
      ["-e", `tell application "${phase}" to activate`],
      { encoding: "utf8" },
    );
    assert.equal(activated.status, 0);
    await delay(1200);
    for (const kind of keys) harness.send(event(kind, phase, "willAppear"));
    await waitFor(
      () => keys.every((kind) => svg(kind, phase)),
      10000,
      "all four key images",
    );
    for (const [pass, weekly, context] of [
      [1, "CODEX RESETS", "CODEX TOKENS"],
      [2, "CODEX LEFT", "CODEX CONTEXT"],
      [3, "CODEX RESETS", "CODEX TOKENS"],
    ]) {
      for (const kind of keys) {
        harness.send(event(kind, phase, "keyDown"));
        harness.send(event(kind, phase, "keyUp"));
      }
      await waitFor(
        () =>
          svg("codex-weekly", phase).includes(weekly) &&
          svg("codex-context", phase).includes(context),
        10000,
        "Codex display toggles",
      );
      await delay(3000);
      assert(
        svg("claude-weekly", phase).includes(
          pass === 1
            ? "WEEKLY RESETS"
            : pass === 2
              ? "FABLE RESETS"
              : "CLAUDE LEFT",
        ),
      );
      if (process.argv.includes("--verify-reset-balances") && pass < 3) {
        assert(
          svg("claude-weekly", phase).includes(
            pass === 1 ? ">2</text>" : ">1</text>",
          ),
          "Reset count does not match the inspected Usage inventory",
        );
        if (phase === "ChatGPT")
          assert(svg("claude-weekly", phase).includes("CACHED"));
      }
      assert(svg("claude-context", phase).includes("CLAUDE CONTEXT"));
      assert(
        !harness.outbound.some((m) => m.event === "showAlert"),
        "A status key flashed a warning",
      );
      console.log(
        JSON.stringify({
          foreground: phase,
          press: pass,
          keys: 4,
          passed: true,
        }),
      );
    }
    for (const kind of keys) harness.send(event(kind, phase, "willDisappear"));
  }
} finally {
  await harness.close();
  spawnSync("osascript", ["-e", 'tell application "ChatGPT" to activate']);
}
