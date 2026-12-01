import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export interface ClaudeResetHint {
  accountId: string;
  checkedAt: number;
  validUntil: number;
}
export interface ClaudeResetMetadata {
  accountId?: string;
  hint?: ClaudeResetHint;
}
const uuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const record = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};

// This is only evidence that SOME reset exists. It cannot identify its type,
// count, or redeemability. Never turn false/missing/expired into zero credits.
export function parseClaudeResetMetadata(
  desktop: unknown,
  cli: unknown,
  now = Date.now(),
): ClaudeResetMetadata {
  const account = record(desktop).lastKnownAccountUuid;
  if (!uuid(account)) return {};
  const accountId = account.toLowerCase();
  const result: ClaudeResetMetadata = { accountId };
  const config = record(cli);
  const owner = record(config.oauthAccount).accountUuid;
  const cache = record(config.unusedLimitResetStatusCache);
  const checkedAt = cache.checkedAt,
    validUntil = cache.validUntil;
  if (
    !uuid(owner) ||
    owner.toLowerCase() !== accountId ||
    !uuid(cache.accountUuid) ||
    cache.accountUuid.toLowerCase() !== accountId ||
    cache.holdsUnusedReset !== true ||
    typeof checkedAt !== "number" ||
    !Number.isFinite(checkedAt) ||
    typeof validUntil !== "number" ||
    !Number.isFinite(validUntil) ||
    checkedAt <= 0 ||
    checkedAt > now ||
    validUntil <= now ||
    validUntil <= checkedAt ||
    validUntil - checkedAt > 7 * 86400000
  )
    return result;
  result.hint = { accountId, checkedAt, validUntil };
  return result;
}

async function boundedJson(path: string): Promise<unknown> {
  const file = await open(path, "r");
  try {
    const max = 4 * 1024 * 1024;
    if ((await file.stat()).size > max) return undefined;
    const buffer = Buffer.alloc(max + 1);
    let size = 0;
    while (size <= max) {
      const { bytesRead } = await file.read(
        buffer,
        size,
        buffer.length - size,
        null,
      );
      if (!bytesRead) break;
      size += bytesRead;
    }
    return size > max
      ? undefined
      : JSON.parse(buffer.subarray(0, size).toString("utf8"));
  } finally {
    await file.close();
  }
}
export async function readClaudeResetMetadata(
  home = homedir(),
): Promise<ClaudeResetMetadata> {
  const desktopPath = join(
    home,
    "Library/Application Support/Claude/config.json",
  );
  const [desktop, cli] = await Promise.all([
    boundedJson(desktopPath).catch(() => undefined),
    boundedJson(join(home, ".claude.json")).catch(() => undefined),
  ]);
  const result = parseClaudeResetMetadata(desktop, cli);
  // Reject an account switch during the read. No credential fields are used.
  const after = parseClaudeResetMetadata(
    await boundedJson(desktopPath).catch(() => undefined),
    undefined,
  );
  return after.accountId === result.accountId ? result : {};
}
