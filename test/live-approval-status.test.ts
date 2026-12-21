import { describe, expect, it, vi } from "vitest";
import {
  CodexStore,
  LIVE_COMPOSER_CACHE_MS,
  applyFocusedLiveInput,
} from "../src/lib/codex-store.js";
import type { AgentSnapshot } from "../src/types.js";

function snapshot(id: string, status: AgentSnapshot["status"]): AgentSnapshot {
  return {
    id,
    rolloutPath: `/tmp/${id}.jsonl`,
    cwd: "/tmp/streamdeckcodex",
    title: id,
    preview: id,
    displayTitle: id,
    recencyAtMs: 1,
    lastEventAt: 1,
    status,
    detail: status,
  };
}

describe("focused native approval status", () => {
  it("only accepts an icon-only post-read with matching menu verification", async () => {
    const state = {
      pendingInput: false,
      conversationId: "focused",
      rendererWindowId: "a",
      approvalMenuOnly: true,
    };
    for (const verified of [true, false]) {
      const store = new CodexStore({
        activeThreadId: () => "focused",
        liveComposerReader: async () => state,
        approvalCycler: async () => ({
          ...state,
          approvalMode: "ask",
          approvalMenuOnly: verified,
        }),
      });
      await store.refreshLiveComposer();
      expect(store.permissionAvailability()).toMatchObject({
        state: "ready",
        value: "cycle",
      });
      if (verified)
        await expect(store.cycleLiveComposerApprovalMode()).resolves.toBe(
          "ask",
        );
      else
        await expect(store.cycleLiveComposerApprovalMode()).rejects.toThrow();
    }
  });
  it("reuses one fresh snapshot across consumers, then reads on the next cadence", async () => {
    let now = 10_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const reader = vi.fn(async () => ({
      pendingInput: false,
      approvalMode: "ask" as const,
      conversationId: "focused",
      rendererWindowId: "renderer-focused",
    }));
    const store = new CodexStore({
      activeThreadId: () => "focused",
      liveComposerReader: reader,
    });
    try {
      await store.refreshLiveComposer();
      await Promise.all([
        store.refreshLiveComposer(),
        store.refreshLiveComposer(),
        store.refreshLiveComposer(),
      ]);
      expect(reader).toHaveBeenCalledTimes(1);

      now += LIVE_COMPOSER_CACHE_MS - 1;
      await store.refreshLiveComposer();
      expect(reader).toHaveBeenCalledTimes(1);

      now += 2;
      await store.refreshLiveComposer();
      expect(reader).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
    }
  });

  it("rate-limits failed native reads on the same observation cadence", async () => {
    let now = 10_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const reader = vi.fn(async () => {
      throw Object.assign(new Error("changed"), {
        reasonCode: "TARGET_MISMATCH",
      });
    });
    const store = new CodexStore({
      activeThreadId: () => "focused",
      liveComposerReader: reader,
    });
    try {
      await expect(store.refreshLiveComposer()).rejects.toThrow("changed");
      await store.refreshLiveComposer();
      now += LIVE_COMPOSER_CACHE_MS - 1;
      await store.refreshLiveComposer();
      expect(reader).toHaveBeenCalledTimes(1);
      expect(store.liveComposerState()).toBeUndefined();

      now += 2;
      await expect(store.refreshLiveComposer()).rejects.toThrow("changed");
      expect(reader).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
    }
  });

  it("a forced refresh bypasses the failure backoff", async () => {
    let now = 10_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const reader = vi.fn(async () => {
      throw Object.assign(new Error("gone"), { reasonCode: "NO_FOCUS" });
    });
    const store = new CodexStore({
      activeThreadId: () => "focused",
      liveComposerReader: reader,
    });
    try {
      await expect(store.refreshLiveComposer()).rejects.toThrow("gone");
      now += 1;
      await expect(store.refreshLiveComposer(true)).rejects.toThrow("gone");
      expect(reader).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
    }
  });

  it("a focus change bypasses the failure backoff", async () => {
    let now = 10_000;
    let focused = "a";
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const reader = vi.fn(async (threadId: string) => {
      throw Object.assign(new Error(`no ${threadId}`), {
        reasonCode: "TARGET_MISMATCH",
      });
    });
    const store = new CodexStore({
      activeThreadId: () => focused,
      liveComposerReader: reader,
    });
    try {
      await expect(store.refreshLiveComposer()).rejects.toThrow("no a");
      focused = "b";
      // Past the 700 ms focus cache but well inside the 2.5 s window, so only
      // the thread change can let the read through.
      now += 701;
      await expect(store.refreshLiveComposer()).rejects.toThrow("no b");
      expect(reader).toHaveBeenLastCalledWith("b");
    } finally {
      clock.mockRestore();
    }
  });

  it("a failed permission cycle invalidates the read cadence", async () => {
    let now = 10_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const reader = vi.fn(async () => ({
      pendingInput: false,
      approvalMode: "ask" as const,
      conversationId: "focused",
      rendererWindowId: "renderer-focused",
    }));
    const store = new CodexStore({
      activeThreadId: () => "focused",
      liveComposerReader: reader,
      approvalCycler: async () => {
        throw new Error("Codex is busy");
      },
    });
    try {
      await store.refreshLiveComposer();
      expect(reader).toHaveBeenCalledTimes(1);
      await expect(store.cycleLiveComposerApprovalMode()).rejects.toThrow(
        "busy",
      );
      now += 1;
      await store.refreshLiveComposer();
      expect(reader).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
    }
  });

  it("an observation superseded by a failed press does not re-arm the cadence", async () => {
    let now = 10_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const state = {
      pendingInput: false,
      approvalMode: "ask" as const,
      conversationId: "focused",
      rendererWindowId: "renderer-focused",
    };
    let releaseRead!: () => void;
    // Only the first observation stays in flight; later ones resolve at once.
    const reader = vi.fn(async () => {
      if (reader.mock.calls.length > 1) return state;
      await new Promise<void>((resolve) => (releaseRead = resolve));
      return state;
    });
    const store = new CodexStore({
      activeThreadId: () => "focused",
      liveComposerReader: reader,
      approvalCycler: async () => {
        throw new Error("Codex is busy");
      },
    });
    try {
      const inFlight = store.refreshLiveComposer();
      await expect(store.cycleLiveComposerApprovalMode()).rejects.toThrow(
        "busy",
      );
      now += 300;
      releaseRead();
      await inFlight;
      expect(reader).toHaveBeenCalledTimes(1);

      now += 1_250;
      await store.refreshLiveComposer();
      expect(reader).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
    }
  });

  it("a cache-hit refresh does not rescan the desktop log", async () => {
    let now = 10_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const activeThreadId = vi.fn(() => "focused");
    const store = new CodexStore({
      activeThreadId,
      liveComposerReader: async () => ({
        pendingInput: false,
        approvalMode: "ask" as const,
        conversationId: "focused",
        rendererWindowId: "renderer-focused",
      }),
    });
    try {
      await store.refreshLiveComposer();
      const scans = activeThreadId.mock.calls.length;
      now += 500;
      await store.refreshLiveComposer();
      expect(activeThreadId).toHaveBeenCalledTimes(scans);
    } finally {
      clock.mockRestore();
    }
  });

  it("serializes forced requests made during an active read", async () => {
    let release!: () => void;
    let calls = 0;
    const state = {
      pendingInput: false,
      approvalMode: "ask" as const,
      conversationId: "focused",
      rendererWindowId: "renderer-focused",
    };
    const store = new CodexStore({
      activeThreadId: () => "focused",
      liveComposerReader: async () => {
        calls += 1;
        if (calls === 1)
          await new Promise<void>((resolve) => (release = resolve));
        return state;
      },
    });
    const initial = store.refreshLiveComposer();
    void store.refreshLiveComposer(true);
    void store.refreshLiveComposer(true);
    release();
    await initial;
    expect(calls).toBe(2);
  });

  it("single-flights composer reads and keeps a pre-mutation read stale", async () => {
    let resolveStale!: (state: {
      pendingInput: boolean;
      approvalMode: "ask";
      conversationId: string;
      rendererWindowId: string;
    }) => void;
    let reads = 0;
    const store = new CodexStore({
      activeThreadId: () => "focused",
      liveComposerReader: async () => {
        reads += 1;
        if (reads === 1) {
          return new Promise((resolve) => (resolveStale = resolve));
        }
        return {
          pendingInput: false,
          approvalMode: "custom",
          conversationId: "focused",
          rendererWindowId: "renderer-focused",
        };
      },
      approvalCycler: async () => ({
        pendingInput: false,
        approvalMode: "custom",
        conversationId: "focused",
        rendererWindowId: "renderer-focused",
      }),
    });
    const stale = store.refreshLiveComposer();
    void store.refreshLiveComposer();
    expect(reads).toBe(1);

    await expect(store.cycleLiveComposerApprovalMode()).resolves.toBe("custom");
    resolveStale({
      pendingInput: false,
      approvalMode: "ask",
      conversationId: "focused",
      rendererWindowId: "renderer-focused",
    });
    await stale;
    expect(store.liveComposerState()?.approvalMode).toBe("custom");
  });

  it("overrides only the focused running task while approval is pending", () => {
    const result = applyFocusedLiveInput(
      [snapshot("focused", "running"), snapshot("background", "unread")],
      "focused",
      {
        pendingInput: true,
        inputKind: "approval",
        conversationId: "focused",
        rendererWindowId: "renderer-focused",
      },
    );

    expect(result).toMatchObject([
      {
        id: "focused",
        status: "needs-input",
        detail: "Approval required",
      },
      { id: "background", status: "unread", detail: "unread" },
    ]);
  });

  it("restores the rollout-derived state when the live prompt clears", () => {
    const persisted = [snapshot("focused", "running")];
    const pending = applyFocusedLiveInput(persisted, "focused", {
      pendingInput: true,
      inputKind: "approval",
      conversationId: "focused",
      rendererWindowId: "renderer-focused",
    });
    const cleared = applyFocusedLiveInput(persisted, "focused", {
      pendingInput: false,
      conversationId: "focused",
      rendererWindowId: "renderer-focused",
    });

    expect(pending[0]?.status).toBe("needs-input");
    expect(cleared[0]).toBe(persisted[0]);
    expect(cleared[0]?.status).toBe("running");
  });

  it("never reconstructs a pending approval onto a non-focused title", () => {
    const sessions = [
      { ...snapshot("newest", "running"), title: "Different focused chat" },
      {
        ...snapshot("approval-owner", "running"),
        title: "Make an interactive HTML page that labels chocolates",
      },
    ];

    const result = applyFocusedLiveInput(sessions, "newest", {
      pendingInput: true,
      inputKind: "approval",
      inputTitle: "Make an interactive HTML page that labels chocolates",
      conversationId: "newest",
      rendererWindowId: "renderer-newest",
    });

    expect(result[0]).toMatchObject({ id: "newest", status: "needs-input" });
    expect(result[1]?.status).toBe("running");
  });

  it("fails closed for unknown input state or an unrelated focused task", () => {
    const persisted = [snapshot("visible", "thinking")];

    expect(applyFocusedLiveInput(persisted, "visible", undefined)).toBe(
      persisted,
    );
    expect(
      applyFocusedLiveInput(persisted, "other", {
        pendingInput: true,
        inputKind: "approval",
        conversationId: "other",
        rendererWindowId: "renderer-other",
      }),
    ).toEqual(persisted);
  });
});

it("uses a matched live composer for permissions and context when no rollout exists", async () => {
  let threadId = "chat-a";
  const store = new CodexStore({
    databasePath: ":memory:",
    activeThreadId: () => threadId,
    liveComposerReader: async () => ({
      conversationId: "chat-a",
      rendererWindowId: "window",
      pendingInput: false,
      approvalMode: "approve",
      contextUsedPercent: 37,
    }),
  });
  try {
    await store.refreshLiveComposer();
    expect(store.focusedThread()).toBeUndefined();
    expect(store.permissionAvailability()).toMatchObject({
      state: "ready",
      value: "approve",
    });
    expect(store.contextAvailability()).toMatchObject({
      state: "ready",
      value: { remainingPercent: 63 },
    });
    const snapshot = store.contextSnapshot();
    expect(snapshot).toMatchObject({
      threadId: "chat-a",
      remainingPercent: 63,
    });
    const { contextKeySvg } = await import("../src/lib/visuals.js");
    expect(contextKeySvg(snapshot, "exact")).not.toContain(">MAX</tspan>");
    threadId = "chat-b";
    await store.refreshLiveComposer(true);
    expect(store.contextSnapshot()).toBeUndefined();
    expect(store.permissionAvailability().state).toBe("unavailable");
  } finally {
    store.close();
  }
});
