import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { CodexStore } from "../src/lib/codex-store.js";

const now = 1800000000000;
const snapshot = { usedPercent: 48, observedAt: now, windowMinutes: 10080 };
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "usage-agent-"));
  const usageFile = join(root, "codex-usage.json");
  const usageFetcher = vi.fn(async () => ({
    usedPercent: 13,
    observedAt: Date.now(),
  }));
  const store = new CodexStore({
    usageFile,
    usageFetcher,
    databasePath: join(root, "missing.sqlite"),
  });
  const publish = (fields = {}) =>
    writeFileSync(
      usageFile,
      JSON.stringify({
        source: "account/rateLimits/read",
        binary: "cli",
        fetchedAt: now,
        snapshot,
        ...fields,
      }),
      { mode: 0o600 },
    );
  return { root, usageFile, usageFetcher, store, publish };
}
afterEach(() => vi.restoreAllMocks());

it("prefers fresh external usage, projects ready health and expires exactly at five minutes", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(now + 299999);
  const { store, usageFetcher, publish } = fixture();
  publish();
  expect(await store.usageSnapshot()).toEqual(snapshot);
  expect(store.usageAvailabilityCached()).toEqual({
    state: "ready",
    value: snapshot,
    observedAt: now,
  });
  expect(store.usageSnapshotCached()).toEqual(snapshot);
  expect(usageFetcher).not.toHaveBeenCalled();
  clock.mockReturnValue(now + 300000);
  expect((await store.usageSnapshot())?.usedPercent).toBe(13);
  expect(usageFetcher).toHaveBeenCalledOnce();
});

it("picks up a new file after an RPC failure without keeping stale health", async () => {
  vi.spyOn(Date, "now").mockReturnValue(now);
  const { store, usageFetcher, publish } = fixture();
  usageFetcher.mockRejectedValueOnce(new Error("offline"));
  await store.usageSnapshot();
  expect(store.usageAvailabilityCached().state).toBe("unavailable");
  publish();
  expect(await store.usageSnapshot()).toEqual(snapshot);
  expect(usageFetcher).toHaveBeenCalledOnce();
  expect(store.usageAvailabilityCached().state).toBe("ready");
});
it.each([
  { fetchedAt: now + 1000 },
  { source: "rollout" },
  { snapshot: { ...snapshot, usedPercent: 101 } },
  { snapshot: { ...snapshot, usedPercent: "48" } },
  { snapshot: { ...snapshot, cached: true } },
  { snapshot: { ...snapshot, observedAt: now - 600000 } },
  { snapshot: { ...snapshot, resetsAt: "bad" } },
])("falls back for invalid agent data %j", async (fields) => {
  vi.spyOn(Date, "now").mockReturnValue(now);
  const { store, publish, usageFetcher } = fixture();
  publish(fields);
  expect((await store.usageSnapshot())?.usedPercent).toBe(13);
  expect(usageFetcher).toHaveBeenCalledOnce();
});
it("still handles a partial file through the direct reader", async () => {
  const { store, usageFile, usageFetcher } = fixture();
  writeFileSync(usageFile, "{");
  await store.usageSnapshot();
  expect(usageFetcher).toHaveBeenCalledOnce();
});
it("runs the bundled job against a real child, waits for EOF cleanup, and preserves the last good file on failure", () => {
  const { root } = fixture();
  const cli = join(root, "job.mjs");
  execFileSync(
    "node_modules/.bin/esbuild",
    [
      "src/usage-helper.ts",
      "--bundle",
      "--platform=node",
      "--format=esm",
      "--outfile=" + cli,
    ],
    { stdio: "pipe" },
  );
  const fake = join(root, "codex");
  writeFileSync(
    fake,
    `#!${process.execPath}
 const rl=require("node:readline").createInterface({input:process.stdin});
 rl.on("line",line=>{
 const {id,method}=JSON.parse(line);
 if(id===undefined)return;
 const result=method==="initialize"?{}:method==="account/rateLimits/read"?{rateLimits:{primary:{usedPercent:48,windowDurationMins:10080}},extra:"private fixture data"}:null;
 console.log(JSON.stringify({id,result}));
 });
 rl.on("close",()=>setTimeout(()=>require("node:fs").writeFileSync("cleanup","done"),300));
 `,
    { mode: 0o700 },
  );
  const options = {
    cwd: root,
    env: { ...process.env, HOME: root, STREAMDECK_CODEX_BIN: fake },
    encoding: "utf8" as const,
    timeout: 9000,
  };
  const result = spawnSync(process.execPath, [cli], options);
  expect(result.status).toBe(0);
  expect(readFileSync(join(root, "cleanup"), "utf8")).toBe("done");
  const file = join(root, ".cache", "streamdeckcodex", "codex-usage.json");
  const raw = readFileSync(file, "utf8");
  expect(statSync(file).mode & 0o777).toBe(0o600);
  const usage = JSON.parse(raw);
  expect(usage).toEqual({
    fetchedAt: expect.any(Number),
    source: "account/rateLimits/read",
    binary: "cli",
    snapshot: {
      usedPercent: 48,
      observedAt: usage.fetchedAt,
      windowMinutes: 10080,
    },
  });
  expect(raw).not.toContain(dirname(fake));
  writeFileSync(fake, "#!/bin/sh\necho 'private fixture data' >&2\nexit 3\n");
  const fail = spawnSync(process.execPath, [cli], options);
  expect(fail.status).toBe(1);
  expect(fail.stderr).not.toContain("private fixture data");
  expect(readFileSync(file, "utf8")).toBe(raw);
});

it("generates a GUI job for the current build without inheriting secrets", () => {
  const result = spawnSync(process.execPath, ["scripts/usage-agent.mjs"], {
    env: { ...process.env, PRIVATE_FIXTURE: "do not inherit" },
    encoding: "utf8",
  });
  expect(result.status).toBe(0);
  const job = JSON.parse(result.stdout);
  expect(job).toEqual({
    Label: "com.todd.streamdeckcodex.usage-helper",
    ProgramArguments: [
      process.execPath,
      expect.stringMatching(/\.sdPlugin\/bin\/codex-usage-snapshot\.mjs$/),
    ],
    RunAtLoad: true,
    StartInterval: 60,
    ProcessType: "Background",
  });
});
