import assert from "node:assert/strict";
import { resolve } from "node:path";
import {
  createStreamDeckActionHarness,
  waitFor,
  delay,
} from "./lib/streamdeck-action-harness.mjs";
const seed = process.argv.includes("--seed");
const h = await createStreamDeckActionHarness({
  plugin: resolve("com.todd.streamdeckcodex.sdPlugin/bin/plugin.js"),
  pluginContext: seed ? "qa-reset-seed" : "qa-reset-restart",
});
const event = (kind, name) =>
  h.send({
    event: name,
    context: kind,
    action: "com.todd.streamdeckcodex." + kind,
    device: "qa-stream-deck-plus",
    payload: {
      controller: "Keypad",
      coordinates: { column: 0, row: 0 },
      settings: {},
    },
  });
const svg = (kind) => {
  const m = h.outbound.findLast(
    (m) => m.context === kind && m.event === "setImage",
  );
  return m
    ? Buffer.from(m.payload.image.split(",")[1], "base64").toString()
    : "";
};
try {
  for (const kind of ["claude-weekly", "codex-context"])
    event(kind, "willAppear");
  await waitFor(() => svg("claude-weekly"), 15000);
  await delay(1500);
  for (const [heading, count] of [
    ["WEEKLY RESETS", 2],
    ["FABLE RESETS", 1],
  ]) {
    event("claude-weekly", "keyDown");
    event("claude-weekly", "keyUp");
    await waitFor(
      () =>
        svg("claude-weekly").includes(heading) &&
        svg("claude-weekly").includes(`>${count}</text>`),
      15000,
      heading,
    );
    if (!seed) assert(svg("claude-weekly").includes("CACHED"));
    console.log(
      JSON.stringify({
        heading,
        count,
        persistedAfterRestart: !seed,
        passed: true,
      }),
    );
  }
  if (!seed) {
    await waitFor(
      () => svg("codex-context").includes("CACHED"),
      15000,
      "old exact-chat context retained",
    );
    assert(!svg("codex-context").includes("NO DATA"));
    console.log(JSON.stringify({ codexContext: "CACHED", passed: true }));
  }
  assert(!h.outbound.some((m) => m.event === "showAlert"));
} finally {
  await h.close();
}
