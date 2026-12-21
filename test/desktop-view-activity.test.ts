import {
  readSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi } from "vitest";
import { activeDesktopThreadId } from "../src/lib/desktop-active.js";
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return { ...fs, readSync: vi.fn(fs.readSync) };
});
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

describe("current Desktop route sync", () => {
  const sync = (prefix: string, id = a) =>
    route(id, "1", "client-new-thread:" + b).replace("/local/", prefix);
  it.each(["/c/", "/c/local-chatgpt%3A"])(
    "discovers %s with only an owner sync",
    (prefix) => {
      expect(parseHostViewActivity(sync(prefix))?.threadId).toBe(a);
    },
  );
  it.each(["/c/", "/c/local-chatgpt%3A"])(
    "uses %s in the native single-window witness",
    (prefix) => {
      expect(native(sync(prefix)).model).toBe(a);
      expect(native(sync(prefix) + route("new")).model).toBeUndefined();
      expect(native(sync(prefix) + route(b, "2")).model).toBeUndefined();
    },
  );
  it("accepts a slow desktop startup with a later route but rejects a prior process", () => {
    const read = (launch: string) =>
      JSON.parse(
        execFileSync(
          resolve("com.todd.streamdeckcodex.sdPlugin/bin/codex-ui-control"),
          [
            "--activity-fixture",
            Buffer.from(startup + route(a)).toString("base64"),
            launch,
          ],
          { encoding: "utf8" },
        ),
      );
    expect(read("2026-11-14T16:59:42.000Z").model).toBe(a);
    expect(read("2026-11-14T17:01:42.000Z").model).toBeUndefined();
  });
  it("proves a native owner sync after rotation only within the current launch", () => {
    const read = (launched: string) =>
      JSON.parse(
        execFileSync(
          resolve("com.todd.streamdeckcodex.sdPlugin/bin/codex-ui-control"),
          [
            "--activity-fixture",
            Buffer.from(route(a)).toString("base64"),
            launched,
          ],
          { encoding: "utf8" },
        ),
      );
    expect(read("2026-11-12T12:00:00.000Z").model).toBe(a);
    expect(read("2026-11-15T12:00:00.000Z").model).toBeUndefined();
  });
  it("keeps PID and session separate after startup has aged out", () => {
    const root = mkdtempSync(join(tmpdir(), "desktop-"));
    const now = new Date("2026-11-16T00:05:00Z");
    const old = join(root, "2026/11/15"),
      today = join(root, "2026/11/16");
    mkdirSync(old, { recursive: true });
    mkdirSync(today, { recursive: true });
    writeFileSync(
      join(old, "codex-desktop-first-42-t0-i1-000001-0.log"),
      startup + route(b, "2"),
    );
    writeFileSync(
      join(old, "codex-desktop-second-42-t0-i1-000001-0.log"),
      route(b).replace("11-14", "11-15"),
    );
    writeFileSync(
      join(today, "codex-desktop-second-42-t0-i1-000002-0.log"),
      route(a).replace("11-14", "11-16"),
    );
    expect(activeDesktopThreadId(root, now)).toBe(a);
  });
  it("keeps the same process selection while the new daily fragment is still empty", () => {
    const root = mkdtempSync(join(tmpdir(), "desktop-"));
    const old = join(root, "2026/11/14"),
      today = join(root, "2026/11/15");
    mkdirSync(old, { recursive: true });
    mkdirSync(today, { recursive: true });
    writeFileSync(
      join(old, "codex-desktop-session-42-t0-i1-170000-0.log"),
      startup + route(a),
    );
    writeFileSync(
      join(today, "codex-desktop-session-42-t0-i1-000000-0.log"),
      "",
    );
    expect(activeDesktopThreadId(root, new Date("2026-11-15T00:00:01Z"))).toBe(
      a,
    );
  });
  it("reuses daily fragments and processes new records without rereading the previous day", () => {
    const root = mkdtempSync(join(tmpdir(), "desktop-"));
    const now = new Date("2026-11-15T01:00:00Z");
    const old = join(root, "2026/11/14"),
      today = join(root, "2026/11/15");
    mkdirSync(old, { recursive: true });
    mkdirSync(today, { recursive: true });
    const current = join(today, "codex-desktop-second-42-t0-i1-000002-0.log");
    writeFileSync(
      join(old, "codex-desktop-second-42-t0-i1-000001-0.log"),
      startup + route(b),
    );
    writeFileSync(current, route(a));
    expect(activeDesktopThreadId(root, now)).toBe(a);
    vi.mocked(readSync).mockClear();
    expect(activeDesktopThreadId(root, now)).toBe(a);
    expect(readSync).not.toHaveBeenCalled();
    appendFileSync(current, route(b));
    expect(activeDesktopThreadId(root, now)).toBe(b);
    expect(readSync).toHaveBeenCalledTimes(1);
  });
});
