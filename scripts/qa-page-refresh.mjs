import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createStreamDeckActionHarness,
  waitFor,
} from "./lib/streamdeck-action-harness.mjs";

const helper = resolve(
  "com.todd.streamdeckcodex.sdPlugin/bin/codex-ui-control",
);
const read = () =>
  JSON.parse(execFileSync(helper, ["provider-read"], { encoding: "utf8" }))
    .providerState;
const initial = read();
assert.equal(initial.foreground, "claude");
assert(initial.sessions?.[0]?.title.toLowerCase().includes("audit"));
assert(initial.draftEmpty);
const archive = resolve(
  "com.todd.streamdeckcodex.sdPlugin/streamdeckai-plus.streamDeckProfile",
);
const entries = execFileSync("unzip", ["-Z1", archive], { encoding: "utf8" })
  .trim()
  .split("\n");
const base = entries.find((e) => e.endsWith(".sdProfile/"));
assert(base);
const json = (path) =>
  JSON.parse(
    execFileSync("unzip", ["-p", archive, path], { encoding: "utf8" }),
  );
const root = json(base + "manifest.json");
const pages = root.Pages.Pages.map((id, index) => {
  const page = json(`${base}Profiles/${id}/manifest.json`);
  return page.Controllers.flatMap((controller) =>
    Object.entries(controller.Actions ?? {})
      .filter(([, action]) =>
        action.UUID.startsWith("com.todd.streamdeckcodex."),
      )
      .map(([coordinate, action]) => {
        const [column, row] = coordinate.split(",").map(Number);
        return {
          context: `qa-page-${index}-${controller.Type}-${coordinate}`,
          action: action.UUID,
          device: "qa-stream-deck-plus",
          payload: {
            controller: controller.Type,
            coordinates: { column, row },
            settings: action.Settings,
          },
        };
      }),
  );
});
const h = await createStreamDeckActionHarness({
  plugin: resolve("com.todd.streamdeckcodex.sdPlugin/bin/plugin.js"),
  pluginContext: "qa-page-refresh",
});
try {
  let visible = [];
  const started = performance.now();
  for (const page of [...pages, pages[0]]) {
    for (const entry of visible) h.send({ ...entry, event: "willDisappear" });
    for (const entry of page) h.send({ ...entry, event: "willAppear" });
    visible = page;
  }
  for (const [kind, expected] of [
    ["model", initial.model],
    ["reasoning", initial.effort],
  ]) {
    const entry = visible.find((e) => e.action.endsWith("." + kind));
    assert(entry);
    await waitFor(
      () =>
        h.outbound.some(
          (m) =>
            m.context === entry.context &&
            m.event === "setFeedback" &&
            m.payload?.value === expected &&
            m.payload?.title?.startsWith("CLAUDE"),
        ),
      8000,
      kind + " after rapid page navigation",
    );
  }
  const elapsedMs = Math.round(performance.now() - started);
  assert(!h.outbound.some((m) => m.event === "showAlert"));
  assert.deepEqual(read().target, initial.target);
  const result = {
    pages: pages.length,
    returnedHome: true,
    elapsedMs,
    model: initial.model,
    effort: initial.effort,
    passed: true,
  };
  mkdirSync(resolve(".cache/control-audit"), { recursive: true });
  writeFileSync(
    resolve(".cache/control-audit/page-refresh.json"),
    JSON.stringify(result, null, 2) + "\n",
  );
  console.log(JSON.stringify(result));
} finally {
  await h.close();
}
