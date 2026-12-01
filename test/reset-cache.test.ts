import { mkdtemp, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ResetCache,
  validResetBalance,
} from "../src/lib/providers/reset-cache.js";
const accountId = "11111111-1111-4111-8111-111111111111";
const balance = () => ({
  accountId,
  weekly: 2,
  fable: 1,
  observedAt: Date.now() - 1000,
});
describe("Claude reset cache", () => {
  it("survives a new instance, updates on a new observation, and isolates accounts", async () => {
    const path = join(
      await mkdtemp(join(tmpdir(), "deck-resets-")),
      "cache.json",
    );
    const saved = balance();
    await new ResetCache(path).write(saved);
    const restarted = new ResetCache(path);
    expect(await restarted.read(accountId)).toEqual(saved);
    expect(
      await restarted.read("22222222-2222-4222-8222-222222222222"),
    ).toBeUndefined();
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    const next = { ...saved, weekly: 1, observedAt: Date.now() };
    await restarted.write(next);
    await restarted.write(saved);
    expect(await restarted.read(accountId)).toEqual(next);
    await writeFile(path, "invalid");
    expect(await restarted.read(accountId)).toBeUndefined();
    await writeFile(path, " ".repeat(4097));
    expect(await restarted.read(accountId)).toBeUndefined();
  });
  it.each([
    { weekly: -1 },
    { fable: 1.5 },
    { weekly: 1000 },
    { observedAt: Infinity },
    { observedAt: Date.now() + 86400000 },
    { accountId: "wrong" },
  ])("rejects invalid saved values %j", (patch) => {
    expect(validResetBalance({ ...balance(), ...patch }, accountId)).toBe(
      false,
    );
  });
});
