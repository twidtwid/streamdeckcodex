import { randomUUID } from "node:crypto";
import { mkdir, rename, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { resolveCodexBinary } from "./lib/app-server.js";
import { fetchAccountUsage } from "./lib/usage.js";
import { liveUsage, USAGE_FILE, USAGE_SOURCE } from "./lib/usage-file.js";

async function refresh(): Promise<void> {
  const usage = await fetchAccountUsage();
  const fetchedAt = usage.observedAt;
  const snapshot = liveUsage(
    { source: USAGE_SOURCE, fetchedAt, snapshot: usage },
    Date.now(),
  );
  if (!snapshot) throw new Error("Invalid account usage");
  const executable = resolveCodexBinary();
  const binary = executable.includes("/ChatGPT.app/")
    ? "chatgpt"
    : executable.includes("/Codex.app/")
      ? "codex-app"
      : "cli";
  const data = JSON.stringify({
    source: USAGE_SOURCE,
    binary,
    fetchedAt,
    snapshot,
  });
  await mkdir(dirname(USAGE_FILE), { recursive: true, mode: 0o700 });
  const temp = USAGE_FILE + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, data + "\n", {
      mode: 0o600,
      flag: "wx",
      flush: true,
    });
    await rename(temp, USAGE_FILE);
  } finally {
    await unlink(temp).catch(() => undefined);
  }
}

refresh().catch(() => {
  // RPC errors and local paths may contain private data.
  console.error("Codex usage refresh failed");
  process.exitCode = 1;
});
