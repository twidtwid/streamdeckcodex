import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  FakeStreamDeckAction,
  keyEvent,
} from "./helpers/fake-streamdeck-action.js";
const data = vi.hoisted(() => ({
  usage: { usedPercent: 25, resetsAvailable: 4 },
  context: {
    usedTokens: 20000,
    maxTokens: 100000,
    remainingPercent: 80,
    observedAt: Date.now(),
    threadId: "qa",
  },
}));
vi.mock("../src/lib/codex-store.js", () => ({
  codexStore: {
    usageSnapshotCached: () => data.usage,
    contextSnapshot: () => data.context,
  },
}));
vi.mock("@elgato/streamdeck", () => ({
  action: () => () => undefined,
  SingletonAction: class {
    actions: any[] = [];
  },
}));
vi.mock("../src/lib/render-cache.js", () => ({
  renderKey: (a: FakeStreamDeckAction, image: string) => a.setImage(image),
}));
import { CodexWeeklyAction } from "../src/actions/provider-weekly.js";
import { ContextAction } from "../src/actions/context.js";
import { CodexContextAction } from "../src/actions/provider-context.js";
const svg = (key: FakeStreamDeckAction) =>
  Buffer.from(
    (
      key.calls.filter((c) => c.method === "setImage").at(-1)!.value as string
    ).split(",")[1]!,
    "base64",
  ).toString();
describe("fixed Codex key press behavior", () => {
  beforeEach(() => vi.clearAllMocks());
  it.each([
    [CodexWeeklyAction, "CODEX LEFT", "CODEX RESETS"],
    [ContextAction, "CODEX CONTEXT", "CODEX TOKENS"],
    [CodexContextAction, "CODEX CONTEXT", "CODEX TOKENS"],
  ] as const)(
    "toggles, retains state during refresh, and returns for %s",
    async (Type, initial, pressed) => {
      const action = new Type();
      const key = new FakeStreamDeckAction({});
      const event = keyEvent(key) as never;
      await action.onWillAppear(event);
      expect(svg(key)).toContain(initial);
      expect(svg(key)).toContain(
        '<rect width="144" height="6" fill="#33D9FF"/>',
      );
      await action.onKeyDown(event);
      expect(svg(key)).toContain(pressed);
      if (pressed === "CODEX RESETS") {
        expect(svg(key)).toContain(">4</text>");
        expect(svg(key)).toContain("AVAILABLE");
      }
      (action.actions as unknown as any[]).push(key);
      await action.refreshAll();
      expect(svg(key)).toContain(pressed);
      await action.onKeyDown(event);
      expect(svg(key)).toContain(initial);
      expect(svg(key)).toContain(
        '<rect width="144" height="6" fill="#33D9FF"/>',
      );
      expect(key.calls.some((c) => c.method === "showAlert")).toBe(false);
    },
  );
});
