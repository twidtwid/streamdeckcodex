import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseHostViewActivity } from "../src/lib/desktop-active.js";

const a = "11111111-2222-4333-a444-555555555555";
const b = "21111111-2222-4333-a444-555555555555";
const startup = "2026-11-14T17:00:00.000Z info Launching app packaged=true\n";
const event = (id: string, active: boolean) =>
  `2026-11-14T17:00:01.000Z info [host-app-server-manager] thread_stream_view_activity_changed active=${active} conversationId=${id} resumeState=resumed streamRole=owner\n`;
const native = (text: string) =>
  JSON.parse(
    execFileSync(
      resolve("com.todd.streamdeckcodex.sdPlugin/bin/codex-ui-control"),
      ["--activity-fixture", Buffer.from(text).toString("base64")],
      { encoding: "utf8" },
    ),
  );

describe("host view discovery is not last-event focus guessing", () => {
  it.each([
    [event(a, true), a],
    [event(a, true) + event(b, true), undefined],
    [event(a, true) + event(b, true) + event(a, false), b],
    [event(a, true) + event(a, false), undefined],
    [event(a, true) + event(b, false), a],
  ])("reduces all active/inactive events consistently", (events, expected) => {
    expect(parseHostViewActivity(startup + events)?.threadId).toBe(expected);
    expect(native(startup + events).model).toBe(expected);
  });
  it("requires complete startup and complete lines for discovery", () => {
    expect(parseHostViewActivity(event(a, true))).toBeUndefined();
    expect(
      parseHostViewActivity((startup + event(a, true)).trimEnd()),
    ).toBeUndefined();
    expect(
      parseHostViewActivity(startup + event(a, true) + event("bad", true))
        ?.threadId,
    ).toBeUndefined();
  });
  it("invalidates history even when a chat is left and returned to", () => {
    const initial = native(startup + event(a, true));
    const returned = native(
      startup +
        event(a, true) +
        event(a, false) +
        event(b, true) +
        event(b, false) +
        event(a, true),
    );
    expect(returned.model).toBe(a);
    expect(returned.effort).not.toBe(initial.effort);
  });
  it("invalidates temporary extra views even if the original remains active", () => {
    const initial = native(startup + event(a, true));
    const returned = native(
      startup + event(a, true) + event(b, true) + event(b, false),
    );
    expect(returned.model).toBe(a);
    expect(returned.effort).not.toBe(initial.effort);
  });
});

const route = (id: string, window = "1", conversation = id) =>
  `2026-11-14T17:00:02.000Z info [electron-message-handler] IAB_LIFECYCLE received browser sidebar owner sync browserTabId=null conversationId=${conversation} originWebContentsId=${window} ownerRoutePath=/local/${id} windowId=${window}\n`;
describe("renderer route ownership with retained chats", () => {
  it.each([
    [route(a) + event(a, true) + route(b) + event(b, true), b],
    [route(a) + route(b) + route(a), a],
    [route(a, "1", `client-new-thread:${b}`), a],
    [route(a) + route("new"), undefined],
    [route(a) + route(b, "2"), undefined],
    [route(a, "1", b), undefined],
    [route(a, "null"), undefined],
    [route(a).replace("windowId=1", "windowId=1 windowId=2"), undefined],
    [route(a) + route(b).replace(`/local/${b}`, `/cloud/${b}`), undefined],
    [
      route(a) + route(b).replace(`/local/${b}`, `/local/${b}/extra`),
      undefined,
    ],
  ])(
    "uses an exact supported route or refuses ambiguity",
    (events, expected) => {
      expect(parseHostViewActivity(startup + events)?.threadId).toBe(expected);
      expect(native(startup + events).model).toBe(expected);
    },
  );
  it("invalidates a return to a cached chat even without new stream activity", () => {
    expect(native(startup + route(a)).effort).not.toBe(
      native(startup + route(a) + route(b) + route(a)).effort,
    );
  });
});

describe("daily desktop log rotation", () => {
  it("continues the same process route across midnight instead of retaining yesterday's chat", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { activeDesktopThreadId } =
      await import("../src/lib/desktop-active.js");
    const root = mkdtempSync(join(tmpdir(), "streamdeck-route-rollover-"));
    const old = join(root, "2026/11/14"),
      current = join(root, "2026/11/15");
    mkdirSync(old, { recursive: true });
    mkdirSync(current, { recursive: true });
    writeFileSync(
      join(old, "codex-desktop-session-42-t0-i1-170000-0.log"),
      startup + event(a, true) + route(a),
    );
    const continuation = join(
      current,
      "codex-desktop-session-42-t0-i1-000001-0.log",
    );
    writeFileSync(continuation, route(b));
    expect(activeDesktopThreadId(root, new Date("2026-11-15T00:01:00Z"))).toBe(
      b,
    );
    writeFileSync(continuation, route(b) + route("new"));
    expect(
      activeDesktopThreadId(root, new Date("2026-11-15T00:01:00Z")),
    ).toBeUndefined();
  });
});

it("retains main-process startup and continuation despite newer worker logs", () => {
  expect(
    JSON.parse(
      execFileSync(
        resolve("com.todd.streamdeckcodex.sdPlugin/bin/codex-ui-control"),
        ["--log-selection-fixture"],
        { encoding: "utf8" },
      ),
    ).ok,
  ).toBe(true);
});
