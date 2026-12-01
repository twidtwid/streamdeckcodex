import { mkdir, open, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export interface ResetBalance {
  accountId: string;
  weekly: number;
  fable: number;
  observedAt: number;
}
export function validResetBalance(
  value: unknown,
  accountId: string,
  now = Date.now(),
): value is ResetBalance {
  const row = value as Partial<ResetBalance> | null;
  return (
    !!row &&
    typeof row === "object" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(accountId) &&
    row.accountId === accountId &&
    [row.weekly, row.fable].every(
      (n) => Number.isInteger(n) && n! >= 0 && n! <= 999,
    ) &&
    typeof row.observedAt === "number" &&
    Number.isFinite(row.observedAt) &&
    row.observedAt > 0 &&
    row.observedAt <= now
  );
}
// Our own cache, never Claude's database. A saved value is always presented as
// CACHED until the visible Usage surface supplies another account-matched read.
export class ResetCache {
  constructor(
    private readonly path = join(
      homedir(),
      "Library/Application Support/com.todd.streamdeckcodex/claude-resets.json",
    ),
  ) {}
  async read(accountId: string): Promise<ResetBalance | undefined> {
    try {
      const file = await open(this.path, "r");
      let value: unknown;
      try {
        if ((await file.stat()).size > 4096) return undefined;
        const buffer = Buffer.alloc(4097);
        const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
        if (bytesRead > 4096) return undefined;
        value = JSON.parse(buffer.subarray(0, bytesRead).toString("utf8"));
      } finally {
        await file.close();
      }
      return validResetBalance(value, accountId) ? value : undefined;
    } catch {
      return undefined;
    }
  }
  async write(value: ResetBalance): Promise<void> {
    if (!validResetBalance(value, value.accountId)) return;
    const previous = await this.read(value.accountId);
    if (previous && previous.observedAt > value.observedAt) return;
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
    const temporary = `${this.path}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
    await rename(temporary, this.path);
  }
}
