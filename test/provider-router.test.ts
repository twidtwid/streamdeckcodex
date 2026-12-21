import { beforeEach, describe, expect, it, vi } from "vitest";
const fake = vi.hoisted(() => ({
  observation: {} as any,
  read: vi.fn(),
  perform: vi.fn(),
  focused: { id: "codex-1" },
  composer: { rendererWindowId: "window-1" },
  actions: [] as any[],
}));
vi.mock("../src/lib/providers/claude.js", () => ({
  claudeProvider: {
    read: () => fake.read(),
    perform: (...args: any[]) => fake.perform(...args),
  },
}));
vi.mock("../src/lib/codex-store.js", () => ({
  codexStore: {
    focusedThread: () => fake.focused,
    liveComposerState: () => fake.composer,
  },
}));
vi.mock("@elgato/streamdeck", () => ({
  SingletonAction: class {
    get actions() {
      return fake.actions;
    }
  },
  default: { logger: { warn: vi.fn() } },
}));
import { SingletonAction } from "@elgato/streamdeck";
import {
  ProviderAction,
  observeProviders,
  serializeProviders,
} from "../src/lib/providers/router.js";
import {
  FakeStreamDeckAction,
  keyEvent,
} from "./helpers/fake-streamdeck-action.js";

const target = {
  provider: "claude",
  windowId: "4:8",
  sessionId: "claude-1",
  environment: "local",
};
function action(
  kind: string,
  options: ConstructorParameters<typeof ProviderAction>[1] = {},
) {
  class Legacy extends SingletonAction<any> {
    override manifestId = `com.todd.streamdeckcodex.${kind}`;
    onKeyDown = vi.fn();
    onKeyUp = vi.fn();
    onDialUp = vi.fn();
    onDialRotate = vi.fn();
    onWillAppear = vi.fn();
    onDidReceiveSettings = vi.fn();
    onWillDisappear = vi.fn();
    refreshAll = vi.fn(async () => {
      for (const a of this.actions)
        if (a.isKey() || a.isDial()) await a.setTitle("codex");
    });
  }
  const legacy = new Legacy();
  return { legacy, router: new ProviderAction(legacy, options) };
}
beforeEach(() => {
  vi.clearAllMocks();
  fake.actions.splice(0);
  fake.observation = {
    foreground: "claude",
    target,
    model: "Fable 5.1",
    effort: "High",
    permission: "Auto",
    capabilities: ["send"],
    observedAt: Date.now(),
  };
  fake.read.mockImplementation(async () => ({
    ...fake.observation,
    observedAt: Date.now(),
  }));
  fake.perform.mockImplementation(async () => ({
    ...fake.observation,
    observedAt: Date.now(),
  }));
});
describe("shared action adapter", () => {
  it("shares one observation across a queued page of controls", async () => {
    const { router } = action("model");
    const dials = Array.from({ length: 12 }, (_, i) => {
      const dial = new FakeStreamDeckAction({ provider: "claude" }, "dial");
      Object.defineProperty(dial, "id", { value: `batch-${i}` });
      return dial;
    });
    await Promise.all(dials.map((dial) => router.onWillAppear(keyEvent(dial))));
    expect(fake.read).toHaveBeenCalledTimes(1);
    for (const dial of dials)
      expect(
        dial.calls.filter((c) => c.method === "setFeedback").at(-1)?.value,
      ).toMatchObject({ value: "Fable 5.1" });
    await router.onDialRotate({
      ...keyEvent(dials[0]!),
      payload: { ...keyEvent(dials[0]!).payload, ticks: 1 },
    });
    expect(fake.read.mock.calls.length).toBeGreaterThan(1);
  });
  it("discards an obsolete page before its queued appearance can read or render", async () => {
    let release!: () => void;
    const blocked = serializeProviders(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await Promise.resolve();
    const { router } = action("model");
    const dial = new FakeStreamDeckAction({ provider: "claude" }, "dial");
    const appeared = router.onWillAppear(keyEvent(dial));
    await router.onWillDisappear(keyEvent(dial));
    release();
    await Promise.all([blocked, appeared]);
    await router.refreshAll();
    expect(fake.read).not.toHaveBeenCalled();
    expect(dial.calls).toEqual([]);
  });
  it("does not revive a page that disappeared during its observation", async () => {
    let release!: (value: any) => void;
    fake.read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const { router } = action("model");
    const dial = new FakeStreamDeckAction({ provider: "claude" }, "dial");
    const appeared = router.onWillAppear(keyEvent(dial));
    await vi.waitFor(() => expect(fake.read).toHaveBeenCalledOnce());
    await router.onWillDisappear(keyEvent(dial));
    release({ ...fake.observation, observedAt: Date.now() });
    await appeared;
    await router.refreshAll();
    expect(dial.calls).toEqual([]);
  });
  it("resends unchanged dial feedback when the host restores a page", async () => {
    const { router } = action("model");
    const dial = new FakeStreamDeckAction({ provider: "claude" }, "dial");
    await router.onWillAppear(keyEvent(dial));
    await router.onWillDisappear(keyEvent(dial));
    await router.onWillAppear(keyEvent(dial));
    expect(dial.calls.filter((c) => c.method === "setFeedback")).toHaveLength(
      2,
    );
  });

  it("preserves legacy Codex events even when Claude is foreground", async () => {
    const { legacy, router } = action("command");
    const key = new FakeStreamDeckAction({ commandId: "send" });
    await router.onWillAppear(keyEvent(key));
    await router.onKeyDown(keyEvent(key));
    expect(legacy.onKeyDown).toHaveBeenCalledTimes(1);
    expect(fake.perform).not.toHaveBeenCalled();
  });
  it.each([
    "command",
    "keycap",
    "workflow",
    "approval-mode",
    "model",
    "reasoning",
    "agent-status",
    "agent-navigator",
    "usage",
    "context",
    "health",
  ])("never dispatches a Claude %s to Codex", async (kind) => {
    const { legacy, router } = action(kind);
    const key = new FakeStreamDeckAction({
      provider: "claude",
      commandId: "send",
      action: "command:send",
      workflowId: "debug",
    });
    await router.onWillAppear(keyEvent(key));
    await router.onKeyDown(keyEvent(key));
    expect(legacy.onKeyDown).not.toHaveBeenCalled();
    expect(legacy.onWillAppear).not.toHaveBeenCalled();
  });
  it("does not reuse an automatic binding after switching to another app", async () => {
    const { legacy, router } = action("command");
    const key = new FakeStreamDeckAction({
      provider: "auto",
      commandId: "send",
    });
    await router.onWillAppear(keyEvent(key));
    fake.observation = {};
    await router.onKeyDown(keyEvent(key));
    expect(legacy.onKeyDown).not.toHaveBeenCalled();
    expect(fake.perform).not.toHaveBeenCalled();
    expect(key.calls.some((c) => c.method === "showAlert")).toBe(true);
  });
  it("returns key release to Codex after switching provider", async () => {
    fake.observation.foreground = "codex";
    const { legacy, router } = action("command");
    const key = new FakeStreamDeckAction({
      provider: "auto",
      commandId: "dictate",
    });
    await router.onWillAppear(keyEvent(key));
    await router.onKeyDown(keyEvent(key));
    fake.observation.foreground = "claude";
    await router.onKeyUp(keyEvent(key));
    expect(legacy.onKeyUp).toHaveBeenCalledTimes(1);
  });
  it("cancels a model preview when the session changes before press", async () => {
    fake.perform.mockImplementation(async () => ({
      ...fake.observation,
      observedAt: Date.now(),
      options: [
        { value: "Fable 5.1", label: "Fable 5.1" },
        { value: "Sonnet 4.6", label: "Sonnet 4.6" },
      ],
    }));
    const { router } = action("model");
    const dial = new FakeStreamDeckAction({ provider: "auto" }, "dial");
    await router.onWillAppear(keyEvent(dial));
    await router.onDialRotate({
      ...keyEvent(dial),
      payload: { settings: { provider: "auto" }, ticks: 1 },
    });
    fake.observation.target = { ...target, sessionId: "other" };
    await router.onDialUp(keyEvent(dial));
    expect(fake.perform.mock.calls.map((c) => c[0].operation)).toEqual([
      "model-options",
    ]);
  });
  it("excludes Claude keys from legacy refresh and renders a provider badge", async () => {
    const { router } = action("command");
    const key = new FakeStreamDeckAction({
      provider: "claude",
      commandId: "send",
    });
    fake.actions.push(key);
    await router.onWillAppear(keyEvent(key));
    await observeProviders();
    await router.refreshAll();
    expect(
      key.calls.filter((c) => c.method === "setTitle" && c.value === "codex"),
    ).toHaveLength(0);
    const image = key.calls.find((c) => c.method === "setImage")!
      .value as string;
    expect(Buffer.from(image.split(",")[1]!, "base64").toString()).toContain(
      ">CLAUDE</text>",
    );
  });
  it.each(["claude-weekly", "claude-context", "usage", "context", "health"])(
    "pressing %s refreshes without commands or alerts across app/session changes",
    async (kind) => {
      const { router } = action(kind, { kind, provider: "claude" });
      const key = new FakeStreamDeckAction({});
      await router.onWillAppear(keyEvent(key));
      for (const state of [
        fake.observation,
        { ...fake.observation, target: { ...target, sessionId: "changed" } },
        { foreground: "codex" },
        { reason: "NO DATA" },
      ]) {
        fake.observation = state;
        const before = fake.read.mock.calls.length;
        await router.onKeyDown(keyEvent(key));
        await router.onKeyUp(keyEvent(key));
        expect(fake.read.mock.calls.length).toBeGreaterThan(before);
      }
      expect(fake.perform).not.toHaveBeenCalled();
      expect(key.calls.some((c) => c.method === "showAlert")).toBe(false);
    },
  );
  it("renders both zero balances and returns to the countdown on three quota presses", async () => {
    Object.assign(fake.observation, {
      usageAvailability: "ready",
      usagePeriod: "Weekly",
      usageUsedPercent: 25,
      usageResetLabel: "Sat 8:00 PM",
      weeklyResetsAvailable: 0,
      fableResetsAvailable: 0,
    });
    const { router } = action("claude-weekly", {
      kind: "claude-weekly",
      provider: "claude",
    });
    const key = new FakeStreamDeckAction({});
    await router.onWillAppear(keyEvent(key));
    for (const heading of ["WEEKLY RESETS", "FABLE RESETS", "CLAUDE LEFT"]) {
      await router.onKeyDown(keyEvent(key));
      await router.onKeyUp(keyEvent(key));
      const svg = Buffer.from(
        (
          key.calls.filter((c) => c.method === "setImage").at(-1)!
            .value as string
        ).split(",")[1]!,
        "base64",
      ).toString();
      expect(svg).toContain(heading);
      expect(svg).toContain(
        heading === "CLAUDE LEFT" ? ">75%</text>" : ">0</text>",
      );
      expect(svg).not.toContain("OPEN USAGE");
    }
  });
  it("cycles Claude allowance, weekly resets and Fable resets with cached counts after focus changes", async () => {
    Object.assign(fake.observation, {
      weeklyResetsAvailable: 2,
      fableResetsAvailable: 1,
    });
    const { router } = action("claude-weekly", {
      kind: "claude-weekly",
      provider: "claude",
    });
    const key = new FakeStreamDeckAction({});
    const image = () =>
      Buffer.from(
        (
          key.calls.filter((c) => c.method === "setImage").at(-1)!
            .value as string
        ).split(",")[1]!,
        "base64",
      ).toString();
    await router.onWillAppear(keyEvent(key));
    await router.onKeyDown(keyEvent(key));
    await router.onKeyUp(keyEvent(key));
    expect(image()).toContain("WEEKLY RESETS");
    expect(image()).toContain(">2</text>");
    fake.observation = { foreground: "codex" };
    await router.onKeyDown(keyEvent(key));
    await router.onKeyUp(keyEvent(key));
    expect(image()).toContain("FABLE RESETS");
    expect(image()).toContain(">1</text>");
    expect(image()).toContain("CACHED");
    await router.onKeyDown(keyEvent(key));
    expect(image()).toContain("CLAUDE LEFT");
    expect(fake.perform).not.toHaveBeenCalled();
    expect(key.calls.some((c) => c.method === "showAlert")).toBe(false);
  });
  it("uses a generic reset hint without inventing type or count and drops it on expiry/account switch", async () => {
    Object.assign(fake.observation, {
      claudeAccountId: "account-hint",
      resetAvailabilityHint: {
        accountId: "account-hint",
        checkedAt: Date.now() - 1000,
        validUntil: Date.now() + 60000,
      },
    });
    const { router } = action("claude-weekly", {
      kind: "claude-weekly",
      provider: "claude",
    });
    const key = new FakeStreamDeckAction({});
    const image = () =>
      Buffer.from(
        (
          key.calls.filter((c) => c.method === "setImage").at(-1)!
            .value as string
        ).split(",")[1]!,
        "base64",
      ).toString();
    await router.onWillAppear(keyEvent(key));
    await router.onKeyDown(keyEvent(key));
    await router.onKeyUp(keyEvent(key));
    expect(image()).toContain(">AVAILABLE</text>");
    expect(image()).toContain("CACHED STATUS");
    expect(image()).not.toContain("FABLE");
    expect(image()).not.toContain("WEEKLY");
    await router.onKeyDown(keyEvent(key));
    await router.onKeyUp(keyEvent(key));
    expect(image()).toContain("CLAUDE LEFT");
    fake.observation.resetAvailabilityHint.validUntil = Date.now() - 1;
    await router.onKeyDown(keyEvent(key));
    await router.onKeyUp(keyEvent(key));
    expect(image()).toContain("NO DATA");
    fake.observation.claudeAccountId = "other-account";
    fake.observation.resetAvailabilityHint.validUntil = Date.now() + 60000;
    await observeProviders();
    await router.refreshAll();
    expect(image()).not.toContain(">AVAILABLE</text>");
    expect(fake.perform).not.toHaveBeenCalled();
  });
  it("keeps exact reset counts ahead of the generic hint and clears them across accounts", async () => {
    Object.assign(fake.observation, {
      claudeAccountId: "exact-account",
      weeklyResetsAvailable: 2,
      fableResetsAvailable: 1,
      resetAvailabilityHint: {
        accountId: "exact-account",
        checkedAt: Date.now() - 1000,
        validUntil: Date.now() + 60000,
      },
    });
    const { router } = action("claude-weekly", {
      kind: "claude-weekly",
      provider: "claude",
    });
    const key = new FakeStreamDeckAction({});
    const image = () =>
      Buffer.from(
        (
          key.calls.filter((c) => c.method === "setImage").at(-1)!
            .value as string
        ).split(",")[1]!,
        "base64",
      ).toString();
    await router.onWillAppear(keyEvent(key));
    await router.onKeyDown(keyEvent(key));
    expect(image()).toContain(">2</text>");
    fake.observation = {
      claudeAccountId: "another-account",
      foreground: "claude",
    };
    await observeProviders();
    await router.refreshAll();
    expect(image()).toContain("NO DATA");
    expect(image()).not.toContain(">2</text>");
  });
  it.each(["model", "reasoning", "command", "workflow", "agent-navigator"])(
    "does not queue an unused %s dial-down before commit",
    async (kind) => {
      const { router } = action(kind);
      const dial = new FakeStreamDeckAction({ provider: "claude" }, "dial");
      await router.onWillAppear(keyEvent(dial));
      const before = fake.read.mock.calls.length;
      await router.onDialDown(keyEvent(dial));
      expect(fake.read.mock.calls.length).toBe(before);
      expect(fake.perform).not.toHaveBeenCalled();
    },
  );
  it("shows automatic Project context and fixed effort without attempting a change", async () => {
    Object.assign(fake.observation, {
      readOnlyScope: "chan_project",
      effort: "Fixed",
      contextAvailability: "automatic",
      usageUsedPercent: 53,
      usagePeriod: "Weekly",
      usageAvailability: "ready",
      capabilities: ["model", "model-options", "usage"],
    });
    const { router } = action("reasoning");
    const dial = new FakeStreamDeckAction({ provider: "claude" }, "dial");
    await router.onWillAppear(keyEvent(dial));
    await router.onDialRotate({
      ...keyEvent(dial),
      payload: { settings: { provider: "claude" }, ticks: 1 },
    });
    await router.onDialUp(keyEvent(dial));
    expect(
      dial.calls.filter((c) => c.method === "setFeedback").at(-1)?.value,
    ).toMatchObject({ value: "Fixed" });
    expect(dial.calls.some((c) => c.method === "showAlert")).toBe(false);
    expect(fake.perform).not.toHaveBeenCalled();
    const { router: context } = action("claude-context", {
      kind: "claude-context",
      provider: "claude",
    });
    const key = new FakeStreamDeckAction({});
    await context.onWillAppear(keyEvent(key));
    const image = Buffer.from(
      (
        key.calls.filter((c) => c.method === "setImage").at(-1)!.value as string
      ).split(",")[1]!,
      "base64",
    ).toString();
    expect(image).toContain(">AUTO</text>");
    expect(image).toContain("COMPACTION");
    expect(image).not.toContain("CACHED");
  });
  it("shows the real reset countdown across a quick app switch and retires it at reset", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 20, 20, 0));
      Object.assign(fake.observation, {
        usageAvailability: "ready",
        usageUsedPercent: 25,
        usagePeriod: "Weekly",
        usageResetLabel: "Mon 1:00 PM",
      });
      const { router } = action("claude-weekly", {
        kind: "claude-weekly",
        provider: "claude",
      });
      const key = new FakeStreamDeckAction({});
      const svg = () =>
        Buffer.from(
          (
            key.calls.filter((c) => c.method === "setImage").at(-1)!
              .value as string
          ).split(",")[1]!,
          "base64",
        ).toString();
      await router.onWillAppear(keyEvent(key));
      expect(svg()).toContain(">RESET 17H</text>");
      fake.observation = { foreground: "codex" };
      await observeProviders();
      await router.refreshAll();
      expect(svg()).toContain(">RESET 17H</text>");
      vi.setSystemTime(new Date(2026, 11, 20, 22, 0));
      await router.refreshAll();
      expect(svg()).toContain(">CACHED 15H</text>");
      vi.setSystemTime(new Date(2026, 11, 21, 13, 1));
      await router.refreshAll();
      expect(svg()).not.toContain(">75%</text>");
    } finally {
      vi.useRealTimers();
    }
  });
  it("keeps the last Claude weekly value visible after Claude moves to the background", async () => {
    fake.observation.weeklyUsedPercent = 32;
    fake.observation.weeklyBucket = "Fable";
    const { router } = action("claude-weekly", {
      kind: "claude-weekly",
      provider: "claude",
    });
    const key = new FakeStreamDeckAction({ provider: "codex" });
    await router.onWillAppear(keyEvent(key));

    fake.observation = {
      foreground: "codex",
      observedAt: Date.now(),
    };
    await observeProviders();
    await router.refreshAll();

    const image = key.calls.filter((call) => call.method === "setImage").at(-1)!
      .value as string;
    const svg = Buffer.from(image.split(",")[1]!, "base64").toString();
    expect(svg).toContain("CLAUDE LEFT");
    expect(svg).toContain(">68%</text>");
    expect(svg).toContain(">CACHED</text>");
    expect(svg).not.toContain("BACKGROUND");
    expect(svg.match(/CLAUDE/g)).toHaveLength(1);
  });
  it("keeps Claude context for one verified session and clears it on a session switch", async () => {
    fake.observation.contextUsedPercent = 18;
    const { router } = action("claude-context", {
      kind: "claude-context",
      provider: "claude",
    });
    const key = new FakeStreamDeckAction({});
    await router.onWillAppear(keyEvent(key));

    fake.observation = { foreground: "codex", observedAt: Date.now() };
    await observeProviders();
    await router.refreshAll();
    let image = key.calls.filter((call) => call.method === "setImage").at(-1)!
      .value as string;
    let svg = Buffer.from(image.split(",")[1]!, "base64").toString();
    expect(svg).toContain("CLAUDE CONTEXT");
    expect(svg).toContain(">82%</text>");
    expect(svg.match(/CLAUDE/g)).toHaveLength(1);

    fake.observation = {
      foreground: "claude",
      target: { ...target, sessionId: "claude-2" },
      observedAt: Date.now(),
    };
    await observeProviders();
    await router.refreshAll();
    image = key.calls.filter((call) => call.method === "setImage").at(-1)!
      .value as string;
    svg = Buffer.from(image.split(",")[1]!, "base64").toString();
    expect(svg).toContain("CLAUDE CONTEXT");
    expect(svg).toContain("NO DATA");
    expect(svg).not.toContain(">82%</text>");
  });
  it("clears a removed Claude quota instead of showing its cached weekly value", async () => {
    Object.assign(fake.observation, {
      usageUsedPercent: 32,
      usagePeriod: "Weekly",
      usageBucket: "Fable",
      usageAvailability: "ready",
    });
    const { router } = action("claude-weekly", {
      kind: "claude-weekly",
      provider: "claude",
    });
    const key = new FakeStreamDeckAction({});
    await router.onWillAppear(keyEvent(key));
    delete fake.observation.usageUsedPercent;
    fake.observation.usageAvailability = "unavailable";
    await observeProviders();
    await router.refreshAll();
    const svg = Buffer.from(
      (
        key.calls.filter((c) => c.method === "setImage").at(-1)!.value as string
      ).split(",")[1]!,
      "base64",
    ).toString();
    expect(svg).toContain("NO DATA");
    expect(svg).toContain("NOT EXPOSED");
    expect(svg).not.toContain(">68%</text>");
  });
  it("labels a nonweekly Claude quota with its actual period", async () => {
    Object.assign(fake.observation, {
      usageUsedPercent: 12,
      usagePeriod: "Session",
      usageAvailability: "ready",
    });
    const { router } = action("claude-weekly", {
      kind: "claude-weekly",
      provider: "claude",
    });
    const key = new FakeStreamDeckAction({});
    await router.onWillAppear(keyEvent(key));
    const svg = Buffer.from(
      (
        key.calls.filter((c) => c.method === "setImage").at(-1)!.value as string
      ).split(",")[1]!,
      "base64",
    ).toString();
    expect(svg).toContain(">88%</text>");
    expect(svg).toContain(">SESSION</text>");
    expect(svg).not.toContain("WEEKLY");
  });
  it.each(["command", "keycap"])(
    "renders active Fast consistently on %s keys",
    async (kind) => {
      fake.observation.fast = true;
      fake.observation.capabilities = ["fast"];
      const { router } = action(kind);
      const key = new FakeStreamDeckAction({
        provider: "claude",
        commandId: "fast",
        action: "command:fast",
        label: "FAST",
        icon: "fast",
      });
      await router.onWillAppear(keyEvent(key));
      const image = key.calls.filter((c) => c.method === "setImage").at(-1)!
        .value as string;
      const svg = Buffer.from(image.split(",")[1]!, "base64").toString();
      expect(svg).toContain(">ACTIVE</text>");
      expect(svg).toContain('fill="#F4B740" stroke="#F4B740"');
      expect(svg).not.toContain("UNSUPPORTED");
    },
  );
  it("honors legacy command dial indexes and preserves rotation across reappearance", async () => {
    fake.observation.capabilities = ["plan", "compact"];
    const { router } = action("command");
    const dial = new FakeStreamDeckAction<Record<string, unknown>>(
      { provider: "claude", commandIndex: 1 },
      "dial",
    );
    await router.onWillAppear(keyEvent(dial));
    await router.onDialUp(keyEvent(dial));
    expect(fake.perform).toHaveBeenLastCalledWith(
      expect.objectContaining({ operation: "plan" }),
    );
    await router.onDialRotate({
      ...keyEvent(dial),
      payload: { ...keyEvent(dial).payload, ticks: 1 },
    });
    expect(dial.currentSettings()).toMatchObject({
      commandId: "compact",
      commandIndex: 2,
    });
    await router.onWillDisappear(keyEvent(dial));
    await router.onWillAppear(keyEvent(dial));
    await router.onDialUp(keyEvent(dial));
    expect(fake.perform).toHaveBeenLastCalledWith(
      expect.objectContaining({ operation: "compact" }),
    );
  });
  it("shows the actual Fast mode state on a command dial", async () => {
    fake.observation.fast = true;
    fake.observation.capabilities = ["fast"];
    const { router } = action("command");
    const dial = new FakeStreamDeckAction(
      { provider: "claude", commandId: "fast" },
      "dial",
    );
    await router.onWillAppear(keyEvent(dial));
    expect(
      dial.calls.filter((c) => c.method === "setFeedback").at(-1)?.value,
    ).toMatchObject({ value: "ACTIVE" });
  });
  it("previews and selects Ultracode by name on the effort dial", async () => {
    fake.observation.effort = "Max";
    fake.perform.mockImplementation(async () => ({
      ...fake.observation,
      observedAt: Date.now(),
      options: [
        { value: "slider:4", label: "Max" },
        { value: "slider:5", label: "Ultracode" },
      ],
    }));
    const { router } = action("reasoning");
    const dial = new FakeStreamDeckAction({ provider: "claude" }, "dial");
    await router.onWillAppear(keyEvent(dial));
    await router.onDialRotate({
      ...keyEvent(dial),
      payload: { settings: { provider: "claude" }, ticks: 1 },
    });
    expect(
      dial.calls.filter((c) => c.method === "setFeedback").at(-1)?.value,
    ).toMatchObject({
      value: "Ultracode",
      indicator: { value: 100, bar_fill_c: "#F4B740" },
    });
    await router.onDialUp(keyEvent(dial));
    expect(fake.perform.mock.calls.at(-1)![0]).toMatchObject({
      operation: "reasoning",
      value: "slider:5",
    });
  });
  it("keeps the Claude model position bar after applying a preview", async () => {
    fake.perform.mockImplementation(async (request) => ({
      ...fake.observation,
      model: request.operation === "model" ? request.value : "Fable 5.1",
      observedAt: Date.now(),
      ...(request.operation === "model-options"
        ? {
            options: [
              { value: "Fable 5.1", label: "Fable 5.1" },
              { value: "Opus 5", label: "Opus 5" },
              { value: "Sonnet 5", label: "Sonnet 5" },
              { value: "Haiku 4.5", label: "Haiku 4.5" },
            ],
          }
        : {}),
    }));
    const { router } = action("model");
    const dial = new FakeStreamDeckAction({ provider: "claude" }, "dial");
    await router.onWillAppear(keyEvent(dial));
    await router.onDialRotate({
      ...keyEvent(dial),
      payload: { settings: { provider: "claude" }, ticks: 1 },
    });
    const preview = dial.calls.filter((c) => c.method === "setFeedback").at(-1)
      ?.value as any;
    expect(preview).toMatchObject({
      value: "Opus 5",
      indicator: { bar_fill_c: "#F4B740" },
    });
    expect(preview.indicator.value).toBeCloseTo(100 / 3);
    await router.onDialUp(keyEvent(dial));
    const applied = dial.calls.filter((c) => c.method === "setFeedback").at(-1)
      ?.value as any;
    expect(applied).toMatchObject({
      value: "Opus 5",
      indicator: { bar_fill_c: "#FFB59E" },
    });
    expect(applied.indicator.value).toBeCloseTo(100 / 3);
  });
  it("cancels effort previews and their bar when the model changes in the same session", async () => {
    fake.perform.mockImplementation(async () => ({
      ...fake.observation,
      options: [
        { value: "Low", label: "Low" },
        { value: "High", label: "High" },
      ],
      observedAt: Date.now(),
    }));
    const { router } = action("reasoning");
    const dial = new FakeStreamDeckAction({ provider: "claude" }, "dial");
    await router.onWillAppear(keyEvent(dial));
    await router.onDialRotate({
      ...keyEvent(dial),
      payload: { ...keyEvent(dial).payload, ticks: 1 },
    });
    fake.observation.model = "Sonnet 5.5";
    await observeProviders();
    await router.refreshAll();
    expect(
      dial.calls.filter((c) => c.method === "setFeedback").at(-1)?.value,
    ).toMatchObject({ value: "High", indicator: { value: 0 } });
    fake.perform.mockClear();
    await router.onDialUp(keyEvent(dial));
    expect(fake.perform).not.toHaveBeenCalled();
  });
  it.each(["command", "keycap", "dial"])(
    "restores Bypass through the %s Plan control",
    async (surface) => {
      fake.observation.target = {
        ...target,
        sessionId: `bypass-plan-${surface}`,
      };
      fake.observation.permission = "Bypass permissions";
      const { router } = action(surface === "keycap" ? "keycap" : "command");
      const key = new FakeStreamDeckAction(
        { provider: "claude", commandId: "plan", action: "command:plan" },
        surface === "dial" ? "dial" : "key",
      );
      await router.onWillAppear(keyEvent(key));
      fake.observation.permission = "Plan";
      if (surface === "dial") await router.onDialUp(keyEvent(key));
      else await router.onKeyDown(keyEvent(key));
      expect(fake.perform.mock.calls.at(-1)![0]).toMatchObject({
        operation: "plan",
        value: "Bypass permissions",
      });
    },
  );
  it("remembers a prior permission mode per exact session for Plan toggle", async () => {
    const { router } = action("command");
    const key = new FakeStreamDeckAction({
      provider: "claude",
      commandId: "plan",
    });
    await router.onWillAppear(keyEvent(key));
    await router.onKeyDown(keyEvent(key));
    fake.observation.permission = "Plan";
    await router.onKeyDown(keyEvent(key));
    expect(fake.perform.mock.calls.at(-1)![0].value).toBe("Auto");
    fake.observation.target = {
      ...target,
      sessionId: "plan-with-no-observed-prior-mode",
    };
    await router.onKeyDown(keyEvent(key));
    expect(fake.perform).toHaveBeenCalledTimes(2);
    // A second press after the new target is rendered cannot restore the old
    // session's permission mode.
    await router.onKeyDown(keyEvent(key));
    expect(fake.perform.mock.calls.at(-1)![0].value).toBeUndefined();
  });
  it("remembers an observed mode when Plan is entered through another control", async () => {
    fake.observation.target = {
      ...target,
      sessionId: "external-plan-transition",
    };
    fake.observation.permission = "Manual";
    const { router } = action("command");
    const key = new FakeStreamDeckAction({
      provider: "claude",
      commandId: "plan",
    });
    await router.onWillAppear(keyEvent(key));
    fake.observation.permission = "Plan";
    await router.onKeyDown(keyEvent(key));
    expect(fake.perform.mock.calls.at(-1)![0].value).toBe("Manual");
  });
  it("releases Codex PTT with its original settings while a provider read is pending", async () => {
    const { legacy, router } = action("command");
    const key = new FakeStreamDeckAction({
      provider: "codex",
      commandId: "dictate",
    });
    await router.onWillAppear(keyEvent(key));
    await router.onKeyDown(keyEvent(key));
    let release!: () => void;
    fake.read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({ ...fake.observation, observedAt: Date.now() });
        }),
    );
    const other = action("model");
    const dial = new FakeStreamDeckAction({ provider: "claude" }, "dial");
    const pending = other.router.onWillAppear(keyEvent(dial));
    await Promise.resolve();
    await Promise.resolve();
    await router.onKeyUp({
      action: key,
      payload: { settings: { provider: "claude", commandId: "send" } },
    });
    expect(legacy.onKeyUp).toHaveBeenCalledTimes(1);
    expect(
      (legacy.onKeyUp.mock.calls[0] as any)[0].payload.settings.commandId,
    ).toBe("dictate");
    release();
    await pending;
  });
  it("does not start automatic PTT after its key was released during target observation", async () => {
    fake.observation.foreground = "codex";
    const { legacy, router } = action("command");
    const key = new FakeStreamDeckAction({
      provider: "auto",
      commandId: "dictate",
    });
    await router.onWillAppear(keyEvent(key));
    let release!: () => void;
    fake.read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({ ...fake.observation, observedAt: Date.now() });
        }),
    );
    const down = router.onKeyDown(keyEvent(key));
    await Promise.resolve();
    await Promise.resolve();
    const up = router.onKeyUp(keyEvent(key));
    release();
    await down;
    await up;
    expect(legacy.onKeyDown).not.toHaveBeenCalled();
  });
});

describe("Claude controls after the live audit", () => {
  it("releases recording against its captured Claude target after an app switch", async () => {
    const { router, legacy } = action("command");
    const key = new FakeStreamDeckAction({
      provider: "auto",
      commandId: "dictate",
    });
    await router.onWillAppear(keyEvent(key));
    await router.onKeyDown(keyEvent(key));
    expect(fake.perform).toHaveBeenLastCalledWith({
      operation: "dictate",
      target,
    });
    fake.observation = { foreground: "codex", observedAt: Date.now() };
    await router.onKeyUp(keyEvent(key));
    expect(fake.perform).toHaveBeenLastCalledWith({
      operation: "dictation-stop",
      target,
    });
    expect(legacy.onKeyUp).not.toHaveBeenCalled();
  });
  it("stops recording when its key disappears", async () => {
    const { router } = action("command");
    const key = new FakeStreamDeckAction({
      provider: "claude",
      commandId: "dictate",
    });
    await router.onWillAppear(keyEvent(key));
    await router.onKeyDown(keyEvent(key));
    await router.onWillDisappear(keyEvent(key));
    expect(fake.perform).toHaveBeenLastCalledWith({
      operation: "dictation-stop",
      target,
    });
  });
  it("skips unavailable commands instead of offering dead dial positions", async () => {
    fake.observation.capabilities = ["files", "compact"];
    const { router } = action("command");
    const dial = new FakeStreamDeckAction(
      { provider: "claude", commandId: "fast" },
      "dial",
    );
    await router.onWillAppear(keyEvent(dial));
    await router.onDialRotate({
      ...keyEvent(dial),
      payload: { settings: dial.currentSettings(), ticks: 1 },
    } as any);
    expect(
      dial.calls.filter((c) => c.method === "setSettings").at(-1)?.value,
    ).toMatchObject({ commandId: "compact" });
  });
  it("does not silently ignore a Claude workflow's saved Codex folder override", async () => {
    const { router } = action("workflow");
    const key = new FakeStreamDeckAction({
      provider: "claude",
      workflowId: "debug",
      path: "/different-project",
    });
    await router.onWillAppear(keyEvent(key));
    await router.onKeyDown(keyEvent(key));
    expect(fake.perform).not.toHaveBeenCalled();
    expect(key.calls.some((c) => c.method === "showAlert")).toBe(true);
  });
});

it("shows a cached Claude permission only in the background and never acts on it", async () => {
  const { router } = action("approval-mode");
  const key = new FakeStreamDeckAction({ provider: "claude" });
  const image = () =>
    Buffer.from(
      (
        key.calls.filter((c) => c.method === "setImage").at(-1)!.value as string
      ).split(",")[1]!,
      "base64",
    ).toString();
  fake.observation.claudeAccountId = "account";
  await router.onWillAppear(keyEvent(key));
  expect(image().match(/>CLAUDE<\/text>/g)).toHaveLength(1);
  expect(image()).toContain('<rect width="144" height="6" fill="#FFB59E"/>');
  expect(image()).toContain(">Auto</text>");
  fake.observation = { foreground: "codex", claudeAccountId: "account" };
  await observeProviders();
  await router.refreshAll();
  expect(image()).toContain(">Auto</text>");
  expect(image()).toContain("CACHED");
  await router.onKeyDown(keyEvent(key));
  expect(fake.perform).not.toHaveBeenCalled();
  fake.observation = {
    foreground: "claude",
    target: { ...target, sessionId: "other" },
    claudeAccountId: "account",
  };
  await observeProviders();
  await router.refreshAll();
  fake.observation = { foreground: "codex", claudeAccountId: "account" };
  await observeProviders();
  await router.refreshAll();
  expect(image()).not.toContain(">Auto</text>");
});
it("shows local Claude tokens without inventing a context window", async () => {
  const { router } = action("claude-context", {
    kind: "claude-context",
    provider: "claude",
  });
  const key = new FakeStreamDeckAction({});
  fake.observation.contextUsedTokens = 20000;
  await router.onWillAppear(keyEvent(key));
  const image = () =>
    Buffer.from(
      (
        key.calls.filter((c) => c.method === "setImage").at(-1)!.value as string
      ).split(",")[1]!,
      "base64",
    ).toString();
  expect(image()).toContain(">20K</text>");
  expect(image()).not.toContain('fill="#2B313B"');
  expect(image()).toContain("TOKENS USED");
  fake.observation = { foreground: "codex" };
  await observeProviders();
  await router.refreshAll();
  expect(image()).toContain("CACHED");
  expect(image()).toContain(">20K</text>");
});
