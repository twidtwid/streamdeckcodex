import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import {
  createStreamDeckActionHarness,
  delay,
  waitFor,
} from "./lib/streamdeck-action-harness.mjs";
const helper = resolve(
  "com.todd.streamdeckcodex.sdPlugin/bin/codex-ui-control",
);
function native(action, request) {
  const result = spawnSync(
    helper,
    [
      action,
      ...(request
        ? [Buffer.from(JSON.stringify(request)).toString("base64")]
        : []),
    ],
    { encoding: "utf8", timeout: 20000 },
  );
  const reply = JSON.parse(result.stdout);
  if (!reply.ok) throw Error(reply.message);
  return reply.providerState;
}
const original = native("provider-read");
assert(
  original.readOnlyScope && original.target && original.model,
  "Select the observed Claude Code Project first",
);
const options = native("claude", {
  operation: "model-options",
  target: original.target,
}).options;
assert(options.length >= 2);
const wrong = spawnSync(
  helper,
  [
    "claude",
    Buffer.from(
      JSON.stringify({
        operation: "model",
        target: {
          ...original.target,
          sessionId: "chan_000000000000000000000000",
        },
        value: options[1].value,
      }),
    ).toString("base64"),
  ],
  { encoding: "utf8", timeout: 20000 },
);
assert.equal(
  JSON.parse(wrong.stdout).ok,
  false,
  "Wrong project must be rejected",
);
const harness = await createStreamDeckActionHarness({
  plugin: resolve("com.todd.streamdeckcodex.sdPlugin/bin/plugin.js"),
  pluginContext: "qa-claude-project",
});
function event(kind, name, ticks = 0) {
  return {
    event: name,
    action: `com.todd.streamdeckcodex.${kind}`,
    context: `project-${kind}`,
    device: "qa-stream-deck-plus",
    payload: {
      controller: kind === "claude-context" ? "Keypad" : "Encoder",
      coordinates: { column: kind === "model" ? 2 : 3, row: 0 },
      settings: { provider: "claude" },
      isInMultiAction: false,
      ticks,
    },
  };
}
const feedback = (kind) =>
  harness.outbound.findLast(
    (m) => m.context === `project-${kind}` && m.event === "setFeedback",
  )?.payload;
try {
  for (const kind of ["model", "reasoning", "claude-context"])
    harness.send(event(kind, "willAppear"));
  await waitFor(
    () => feedback("reasoning")?.value === "Fixed",
    15000,
    "Fixed effort display",
  );
  await waitFor(
    () =>
      harness.outbound.some(
        (m) =>
          m.context === "project-claude-context" &&
          m.event === "setImage" &&
          Buffer.from(m.payload.image.split(",")[1], "base64")
            .toString()
            .includes(">AUTO</text>"),
      ),
    15000,
    "automatic compaction display",
  );
  harness.send(event("reasoning", "dialRotate", 1));
  harness.send(event("reasoning", "dialDown"));
  harness.send(event("reasoning", "dialUp"));
  await delay(2500);
  assert.equal(feedback("reasoning")?.value, "Fixed");
  const start = options.findIndex((o) => o.value === original.model);
  for (let i = 1; i <= options.length; i++) {
    const desired = options[(start + i) % options.length].value;
    harness.send(event("model", "dialRotate", 1));
    await waitFor(
      () => feedback("model")?.value === desired,
      20000,
      "model preview",
    );
    assert(feedback("model").indicator, "Missing model scale");
    harness.send(event("model", "dialDown"));
    harness.send(event("model", "dialUp"));
    await waitFor(
      () => native("provider-read").model === desired,
      20000,
      "model applied",
    );
    await delay(500);
    console.log(JSON.stringify({ model: desired, previewAndCommit: true }));
  }
  assert(
    !harness.outbound.some((m) => m.event === "showAlert"),
    "A dial flashed an alert",
  );
  assert.equal(native("provider-read").model, original.model);
  console.log(
    JSON.stringify({
      context: "AUTO",
      effort: "Fixed",
      wrongTargetRejected: true,
      noAlerts: true,
      restored: true,
    }),
  );
} catch (error) {
  console.error(
    JSON.stringify({
      feedback: harness.outbound
        .filter((m) => ["setFeedback", "showAlert"].includes(m.event))
        .slice(-15),
      output: harness.output(),
    }),
  );
  throw error;
} finally {
  await harness.close();
  const after = native("provider-read");
  assert.deepEqual(
    after.target,
    original.target,
    "Project changed; restoration refused",
  );
  if (after.model !== original.model)
    native("claude", {
      operation: "model",
      target: original.target,
      value: original.model,
    });
}
