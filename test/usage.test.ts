import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CodexStore } from "../src/lib/codex-store.js";
import {
  parseLatestUsage,
  toggleUsageView,
  usageFromRateLimitsResult,
} from "../src/lib/usage.js";
import type { UsageSnapshot } from "../src/types.js";
import { usageKeySvg } from "../src/lib/visuals.js";

describe("usage refresh off the tick", () => {
  function storeWith(fetcher: () => Promise<UsageSnapshot>) {
    return new CodexStore({
      usageFetcher: fetcher,
      databasePath: join(
        mkdtempSync(join(tmpdir(), "usage-")),
        "missing.sqlite",
      ),
    });
  }

  it("preserves the RPC failure and distinguishes a stale rollout from live weekly capacity", async () => {
    const store = storeWith(async () => {
      throw new Error("request timed out");
    });
    const rolloutPath = join(
      mkdtempSync(join(tmpdir(), "usage-")),
      "sample.jsonl",
    );
    writeFileSync(
      rolloutPath,
      JSON.stringify({
        timestamp: new Date(Date.now() - 3600001).toISOString(),
        payload: {
          type: "token_count",
          rate_limits: { primary: { used_percent: 13 } },
        },
      }),
    );
    vi.spyOn(store, "recentThreads").mockReturnValue([
      { rolloutPath } as ReturnType<CodexStore["recentThreads"]>[number],
    ]);
    try {
      const snapshot = await store.usageSnapshot();
      expect(snapshot?.usedPercent).toBe(13);
      expect(store.usageAvailabilityCached()).toMatchObject({
        state: "unavailable",
        reason: "timeout",
      });
      expect(usageKeySvg(snapshot)).not.toContain("#35C759");
      expect(usageKeySvg(snapshot)).toContain(">STALE</text>");
      expect(usageKeySvg(snapshot, "resets")).toContain(">STALE</text>");
    } finally {
      store.close();
    }
  });

  it("keeps newer account usage over a stale rollout on RPC failure", async () => {
    let now = Date.now();
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const fetcher = vi
      .fn<() => Promise<UsageSnapshot>>()
      .mockResolvedValueOnce({ usedPercent: 43, observedAt: now })
      .mockRejectedValueOnce(new Error("timeout"));
    const store = storeWith(fetcher);
    const rolloutPath = join(
      mkdtempSync(join(tmpdir(), "usage-")),
      "sample.jsonl",
    );
    writeFileSync(
      rolloutPath,
      JSON.stringify({
        timestamp: new Date(now - 3600001).toISOString(),
        payload: {
          type: "token_count",
          rate_limits: { primary: { used_percent: 13 } },
        },
      }),
    );
    vi.spyOn(store, "recentThreads").mockReturnValue([
      { rolloutPath } as ReturnType<CodexStore["recentThreads"]>[number],
    ]);
    try {
      await store.usageSnapshot();
      now += 30001;
      expect(await store.usageSnapshot()).toMatchObject({
        usedPercent: 43,
        cached: true,
      });
    } finally {
      clock.mockRestore();
      store.close();
    }
  });
  it("warns once per failure reason, redacts details and resets after recovery", async () => {
    const warn = vi.fn();
    const clock = vi.spyOn(Date, "now");
    let now = Date.now();
    const fetcher = vi
      .fn<() => Promise<UsageSnapshot>>()
      .mockRejectedValueOnce(new Error("private data timed out"))
      .mockRejectedValueOnce(new Error("private data timed out"))
      .mockRejectedValueOnce(new Error("different error"))
      .mockResolvedValueOnce({ usedPercent: 43, observedAt: now })
      .mockRejectedValueOnce(new Error("private data timed out"));
    const store = storeWith(fetcher);
    try {
      for (const count of [1, 1, 2, 2, 3]) {
        clock.mockReturnValue((now += 30001));
        await store.usageSnapshot(warn);
        expect(warn).toHaveBeenCalledTimes(count);
      }
      expect(JSON.stringify(warn.mock.calls)).not.toContain("private data");
      expect(usageKeySvg(store.usageSnapshotCached())).toContain(
        ">CACHED</text>",
      );
    } finally {
      clock.mockRestore();
      store.close();
    }
  });
  it("warns once per failure reason even when the RPC text varies", async () => {
    const warn = vi.fn();
    const clock = vi.spyOn(Date, "now");
    let now = Date.now();
    const fetcher = vi.fn<() => Promise<UsageSnapshot>>();
    for (let i = 0; i < 20; i++)
      fetcher.mockRejectedValueOnce(
        new Error(
          `request ${i} timed out after ${1000 + i} ms (pid ${4000 + i})`,
        ),
      );
    const store = storeWith(fetcher);
    try {
      for (let i = 0; i < 20; i++) {
        clock.mockReturnValue((now += 30001));
        await store.usageSnapshot(warn);
      }
      expect(fetcher).toHaveBeenCalledTimes(20);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        "Codex account usage refresh failed (timeout)",
      );
    } finally {
      clock.mockRestore();
      store.close();
    }
  });
  it("serves the last snapshot synchronously while a refresh is in flight", async () => {
    let now = 100_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const pending: Array<(snapshot: UsageSnapshot) => void> = [];
    const fetcher = vi.fn(
      () => new Promise<UsageSnapshot>((resolve) => pending.push(resolve)),
    );
    const store = storeWith(fetcher);
    try {
      expect(store.usageSnapshotCached()).toBeUndefined();
      expect(store.usageAvailabilityCached()).toMatchObject({
        state: "unavailable",
        reason: "not-exposed",
      });

      const first = store.usageSnapshot();
      pending[0]!({ usedPercent: 20, observedAt: 1 });
      await expect(first).resolves.toMatchObject({ usedPercent: 20 });
      expect(store.usageSnapshotCached()).toMatchObject({ usedPercent: 20 });

      now += 30_001;
      const second = store.usageSnapshot();
      const third = store.usageSnapshot();
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(store.usageSnapshotCached()).toMatchObject({ usedPercent: 20 });
      pending[1]!({ usedPercent: 25, observedAt: 2 });
      await Promise.all([second, third]);
      expect(store.usageSnapshotCached()).toMatchObject({ usedPercent: 25 });
    } finally {
      clock.mockRestore();
      store.close();
    }
  });

  it("records a structured reason when the fetch and the rollout fallback both fail", async () => {
    const store = storeWith(async () => {
      throw new Error("Codex app server timed out during initialize");
    });
    try {
      await expect(store.usageSnapshot()).resolves.toBeUndefined();
      expect(store.usageSnapshotCached()).toBeUndefined();
      expect(store.usageAvailabilityCached()).toMatchObject({
        state: "unavailable",
        reason: "timeout",
      });
    } finally {
      store.close();
    }
  });

  it("retains the last known weekly value when a later refresh fails", async () => {
    let now = 100_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const fetcher = vi
      .fn<() => Promise<UsageSnapshot>>()
      .mockResolvedValueOnce({ usedPercent: 20, observedAt: 1 })
      .mockRejectedValueOnce(new Error("Codex app server timed out"));
    const store = storeWith(fetcher);
    try {
      await expect(store.usageSnapshot()).resolves.toMatchObject({
        usedPercent: 20,
      });
      now += 30_001;
      await expect(store.usageSnapshot()).resolves.toMatchObject({
        usedPercent: 20,
      });
      expect(store.usageSnapshotCached()).toMatchObject({ usedPercent: 20 });
      expect(store.usageAvailabilityCached()).toMatchObject({
        state: "unavailable",
        reason: "timeout",
      });
    } finally {
      clock.mockRestore();
      store.close();
    }
  });
});

describe("live Codex usage", () => {
  it("toggles between weekly capacity and banked resets", () => {
    expect(toggleUsageView("weekly")).toBe("resets");
    expect(toggleUsageView("resets")).toBe("weekly");
  });

  it("supports concise provider labels on dedicated weekly keys", () => {
    const svg = usageKeySvg({ usedPercent: 32, observedAt: 1 }, "weekly", 1, {
      heading: "CLAUDE LEFT",
      footer: "FABLE",
      accent: "#E7A589",
    });
    expect(svg).toContain("CLAUDE LEFT");
    expect(svg).toContain(">68%</text>");
    expect(svg).toContain(">FABLE</text>");
    expect(svg).toContain('<rect width="144" height="6" fill="#E7A589"/>');
  });

  it("selects the longest account window and authoritative reset count", () => {
    expect(
      usageFromRateLimitsResult(
        {
          rateLimits: {
            primary: {
              usedPercent: 80,
              windowDurationMins: 300,
              resetsAt: 100,
            },
            secondary: {
              usedPercent: 52,
              windowDurationMins: 10080,
              resetsAt: 200,
            },
          },
          rateLimitResetCredits: { availableCount: 2 },
        },
        50,
      ),
    ).toEqual({
      usedPercent: 52,
      observedAt: 50,
      windowMinutes: 10080,
      resetsAt: 200,
      resetsAvailable: 2,
    });
  });

  it("reads the newest rate-limit event", () => {
    const lines = [
      JSON.stringify({
        timestamp: "2026-07-25T16:00:00Z",
        payload: {
          type: "token_count",
          rate_limits: {
            primary: {
              used_percent: 41,
              window_minutes: 10080,
              resets_at: 1785259094,
            },
          },
        },
      }),
      JSON.stringify({
        timestamp: "2026-07-25T17:00:00Z",
        payload: {
          type: "token_count",
          rate_limits: {
            primary: {
              used_percent: 42,
              window_minutes: 10080,
              resets_at: 1785259094,
            },
          },
        },
      }),
    ].join("\n");

    expect(parseLatestUsage(lines)).toMatchObject({
      usedPercent: 42,
      windowMinutes: 10080,
      resetsAt: 1785259094,
    });
  });

  it("ignores malformed and incomplete events", () => {
    expect(
      parseLatestUsage('not json\n{"payload":{"type":"token_count"}}'),
    ).toBe(undefined);
  });

  it("renders percent and reset information without external requests", () => {
    const svg = usageKeySvg(
      {
        usedPercent: 42,
        observedAt: Date.parse("2026-07-25T17:00:00Z"),
        resetsAt: Date.parse("2026-07-28T17:00:00Z") / 1000,
      },
      "weekly",
      Date.parse("2026-07-25T17:00:00Z"),
    );

    expect(svg).toContain(">58%</text>");
    expect(svg).toContain(">RESET 3D</text>");
    expect(svg).toContain("#35C759");
  });

  it("uses plain hours near the natural weekly reset", () => {
    const now = Date.parse("2026-07-25T17:00:00Z");
    const svg = usageKeySvg(
      {
        usedPercent: 42,
        observedAt: now,
        resetsAt: (now + 5 * 60 * 60 * 1000) / 1000,
      },
      "weekly",
      now,
    );

    expect(svg).toContain(">RESET 5H</text>");
  });

  it("renders the authoritative banked reset count in the pressed view", () => {
    const svg = usageKeySvg(
      {
        usedPercent: 42,
        observedAt: Date.parse("2026-07-25T17:00:00Z"),
        resetsAvailable: 3,
      },
      "resets",
    );

    expect(svg).toContain(">CODEX RESETS</text>");
    expect(svg).toContain(">3</text>");
    expect(svg).toContain(">AVAILABLE</text>");
  });
});
