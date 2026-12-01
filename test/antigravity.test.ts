import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AntigravityStore,
  findAntigravityDaemon,
  latestAntigravityConversation,
  parseAntigravityContext,
  parseAntigravityQuota,
} from "../src/lib/antigravity.js";

describe("Antigravity local server readings", () => {
  it("uses only a daemon descriptor whose process is alive", () => {
    const directory = mkdtempSync(join(tmpdir(), "agy-daemon-"));
    writeFileSync(
      join(directory, "hub_1.json"),
      JSON.stringify({ pid: 2 ** 30, httpPort: 1, csrfToken: "dead" }),
    );
    expect(findAntigravityDaemon(directory)).toBeUndefined();
    writeFileSync(
      join(directory, "hub_2.json"),
      JSON.stringify({ pid: process.pid, httpPort: 2, csrfToken: "live" }),
    );
    expect(findAntigravityDaemon(directory)).toMatchObject({
      httpPort: 2,
      csrfToken: "live",
    });
    expect(findAntigravityDaemon(join(directory, "missing"))).toBeUndefined();
  });

  it("reads each group's weekly and five-hour buckets", () => {
    const buckets = parseAntigravityQuota(
      {
        response: {
          groups: [
            {
              displayName: "Gemini Models",
              buckets: [
                {
                  window: "weekly",
                  remainingFraction: 0.75,
                  resetTime: "2026-12-08T06:07:11Z",
                },
                { window: "5h", remainingFraction: 1 },
                { window: "5h", remainingFraction: 7 },
              ],
            },
            {
              displayName: "Claude and GPT models",
              buckets: [{ window: "weekly", remainingFraction: 0 }],
            },
          ],
        },
      },
      5,
    );
    expect(
      buckets.map((b) => [b.group, b.window, b.usage.usedPercent]),
    ).toEqual([
      ["GEMINI", "WEEK", 25],
      ["GEMINI", "5H", 0],
      ["CLAUDE", "WEEK", 100],
    ]);
    expect(buckets[0]!.usage.resetsAt).toBe(
      Date.parse("2026-12-08T06:07:11Z") / 1000,
    );
    expect(buckets[1]!.usage.resetsAt).toBeUndefined();
    expect(parseAntigravityQuota({})).toEqual([]);
  });

  it("picks the conversation viewed most recently and its latest context", () => {
    const id = latestAntigravityConversation({
      trajectorySummaries: {
        older: { annotations: { lastUserViewTime: "2026-12-01T06:00:00Z" } },
        newer: { lastModifiedTime: "2026-12-01T07:00:00Z" },
      },
    });
    expect(id).toBe("newer");
    expect(latestAntigravityConversation({})).toBeUndefined();
    const window = (used: number) => ({
      chatModel: {
        chatStartMetadata: {
          contextWindowMetadata: {
            estimatedTokensUsed: used,
            maxContextTokens: 512000,
          },
        },
      },
    });
    expect(
      parseAntigravityContext(
        { generatorMetadata: [window(1000), window(128000), {}] },
        "newer",
        9,
      ),
    ).toEqual({
      threadId: "newer",
      usedTokens: 128000,
      maxTokens: 512000,
      remainingPercent: 75,
      observedAt: 9,
    });
    expect(
      parseAntigravityContext({ generatorMetadata: [] }, "x"),
    ).toBeUndefined();
  });

  it("takes the conversation preset from the composer, never the server", async () => {
    const requests: string[] = [];
    const store = new AntigravityStore(
      () => undefined,
      async (request) => {
        requests.push(request);
        return {
          ok: true,
          action: "antigravity-permission",
          message: "",
          model: request === "cycle" ? "Turbo" : "Auto",
        } as never;
      },
    );
    await store.refreshPreset(10_000);
    expect(store.preset).toBe("Auto");
    await store.refreshPreset(10_001);
    expect(requests).toEqual(["read"]);
    expect(await store.cyclePreset()).toBe("Turbo");
    expect(store.preset).toBe("Turbo");
  });

  it("shows no preset when the composer cannot be read", async () => {
    const store = new AntigravityStore(
      () => undefined,
      async () => {
        throw new Error("Antigravity is not running.");
      },
    );
    await store.refreshPreset(10_000);
    expect(store.preset).toBeUndefined();
    await expect(store.cyclePreset()).rejects.toThrow("not running");
  });
});
