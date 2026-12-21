import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { UsageSnapshot } from "../types.js";

export const USAGE_FILE = join(
  homedir(),
  ".cache",
  "streamdeckcodex",
  "codex-usage.json",
);
export const USAGE_SOURCE = "account/rateLimits/read";
const MAX_AGE = 5 * 60_000;

// A file is live only for the account read that produced it. Never forward
// arbitrary RPC fields, paths, error messages or a rollout's cached value.
export function liveUsage(
  value: unknown,
  now: number,
): UsageSnapshot | undefined {
  if (!value || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  const snapshot = record.snapshot as UsageSnapshot | undefined;
  if (
    record.source !== USAGE_SOURCE ||
    !snapshot ||
    snapshot.cached !== undefined ||
    record.fetchedAt !== snapshot.observedAt ||
    !Number.isSafeInteger(snapshot.observedAt) ||
    snapshot.observedAt > now ||
    now - snapshot.observedAt >= MAX_AGE ||
    !Number.isFinite(snapshot.usedPercent) ||
    snapshot.usedPercent < 0 ||
    snapshot.usedPercent > 100
  )
    return;
  const result: UsageSnapshot = {
    observedAt: snapshot.observedAt,
    usedPercent: snapshot.usedPercent,
  };
  for (const key of ["windowMinutes", "resetsAt", "resetsAvailable"] as const) {
    const n = snapshot[key];
    if (n !== undefined) {
      if (!Number.isSafeInteger(n) || n < 0) return;
      result[key] = n;
    }
  }
  return result;
}

export function readUsageFile(
  path: string,
  now: number,
): UsageSnapshot | undefined {
  try {
    const fd = openSync(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const stat = fstatSync(fd);
      if (
        !stat.isFile() ||
        stat.size > 4096 ||
        stat.mode & 0o022 ||
        stat.uid !== process.getuid?.()
      )
        return;
      return liveUsage(JSON.parse(readFileSync(fd, "utf8")), now);
    } finally {
      closeSync(fd);
    }
  } catch {
    // Missing, unreadable or incomplete files leave the direct path available.
    return;
  }
}
