import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import {
  __appServerTest,
  callReadOnlyAppServer,
  onAppServerCandidateFailure,
  resolveCodexBinary,
  type AppServerCandidateFailure,
} from "../src/lib/app-server.js";
import { fetchAccountUsage } from "../src/lib/usage.js";

const dir = mkdtempSync(join(tmpdir(), "codex-fallback-"));

function executable(name: string, body: string): string {
  const path = join(dir, name);
  writeFileSync(path, body);
  chmodSync(path, 0o755);
  return path;
}

// Exits before answering, as a bundled CLI that cannot start would.
const broken = executable(
  "broken-codex",
  "#!/bin/sh\necho 'private server output' >&2\nexit 3\n",
);
// A minimal JSON-RPC app server that answers initialize and the usage read.
const working = executable(
  "working-codex",
  `#!${process.execPath}
const rl = require("node:readline").createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  const result = message.method === "account/rateLimits/read"
    ? { rateLimits: { primary: { usedPercent: 37, windowDurationMins: 10080, resetsAt: 1900000000 } } }
    : {};
  process.stdout.write(JSON.stringify({ id: message.id, result }) + "\\n");
});
`,
);

afterEach(() => __appServerTest.reset());

it("falls back from a failing first candidate to the next and returns live usage", async () => {
  const failures: AppServerCandidateFailure[] = [];
  onAppServerCandidateFailure((failure) => failures.push(failure));
  __appServerTest.setCandidates([broken, working]);

  const usage = await fetchAccountUsage(5000);
  expect(usage).toMatchObject({ usedPercent: 37, windowMinutes: 10080 });
  expect(failures).toEqual([{ executable: broken, failureClass: "exit:3" }]);
  expect(JSON.stringify(failures)).not.toContain("private");

  // The working binary is preferred next time, so the broken one is skipped.
  expect(resolveCodexBinary()).toBe(working);
  await fetchAccountUsage(5000);
  expect(failures).toHaveLength(1);
});

it("reports a missing binary as a spawn error class and still falls back", async () => {
  const failures: AppServerCandidateFailure[] = [];
  onAppServerCandidateFailure((failure) => failures.push(failure));
  __appServerTest.setCandidates([join(dir, "missing-codex"), working]);
  await expect(fetchAccountUsage(5000)).resolves.toMatchObject({
    usedPercent: 37,
  });
  expect(failures.map((failure) => failure.failureClass)).toEqual([
    "spawn:ENOENT",
  ]);
});

it("rethrows the last failure when every candidate fails", async () => {
  __appServerTest.setCandidates([broken, broken + "-also-missing"]);
  await expect(
    callReadOnlyAppServer("account/rateLimits/read", {}, 5000),
  ).rejects.toMatchObject({ failureClass: "spawn:ENOENT" });
});

it("never sends a write method to any candidate", async () => {
  __appServerTest.setCandidates([working]);
  await expect(
    callReadOnlyAppServer("thread/settings/update", {}, 5000),
  ).rejects.toThrow(/Refusing non-read-only/);
});
