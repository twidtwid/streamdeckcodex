import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  appendFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
const helper = resolve(
  "com.todd.streamdeckcodex.sdPlugin/bin/codex-ui-control",
);
function fixture(input: Record<string, string>) {
  return JSON.parse(
    execFileSync(
      helper,
      [
        "fixture-claude-policy",
        Buffer.from(JSON.stringify(input)).toString("base64"),
      ],
      { encoding: "utf8", timeout: 5000 },
    ),
  );
}
const id = "11111111-2222-4333-a444-555555555555";
describe("Claude native selector policy", () => {
  it("preserves case-sensitive Cloud IDs only in exact Code routes", () => {
    const session = "session_" + "AbCd".repeat(6);
    expect(
      fixture({ url: `https://claude.ai/epitaxy/${session}` }).conversationId,
    ).toBe(session);
    for (const url of [
      `https://claude.ai/chat/${session}`,
      `https://example.com/epitaxy/${session}`,
      `https://claude.ai/epitaxy/${session}/extra`,
      "https://claude.ai/epitaxy/session_short",
    ]) {
      expect(fixture({ url }).conversationId).toBeUndefined();
    }
  });
  it.each([
    ["Default", "example/project", true],
    ["", "example/project", false],
    ["A\nB", "example/project", false],
    ["Default", "https://example.com/project", false],
    ["Default", "example/project other/repo", false],
  ])(
    "bounds Cloud workspace identity %s / %s",
    (environment, repository, valid) => {
      expect(
        !!fixture({
          kind: "cloud-workspace",
          environment: String(environment),
          repository: String(repository),
        }).model,
      ).toBe(valid);
    },
  );
  it.each([
    ["Model: Fable 5.2 High", "Fable 5.2", "High"],
    ["Model: Opus 5.5 Fast Extra", "Opus 5.5", "Extra"],
    ["Model: Sonnet 5.5 Medium", "Sonnet 5.5", "Medium"],
    ["Model: Haiku 5.5 Low", "Haiku 5.5", "Low"],
    ["Model: Opus 5.5 Max 3.5× or more usage", "Opus 5.5", "Max"],
    ["Model: Opus 5.5 Fast Extra 2× usage", "Opus 5.5", "Extra"],
    ["Model: Fable 5.2 Fast High · Ultracode", "Fable 5.2", "High"],
  ])("reads combined picker %s", (text, model, effort) => {
    expect(fixture({ kind: "model", text }).model).toBe(model);
    expect(fixture({ kind: "reasoning", text }).model).toBe(effort);
  });
  it.each([
    [321001, "ACCEPTED"],
    [4 * 1024 * 1024, "ACCEPTED"],
    [4 * 1024 * 1024 + 1, "REJECTED"],
  ])("bounds real metadata reads of %i bytes", (size, expected) => {
    expect(fixture({ kind: "metadata-size", text: String(size) }).model).toBe(
      expected,
    );
  });
  it.each([
    [{ console: "true", locked: "false" }, "READY"],
    [{ console: "true", locked: "true" }, "LOCKED"],
    [{ console: "false", locked: "false" }, "NO DESKTOP"],
    [{ missing: "true" }, "NO DESKTOP"],
  ])("rejects inactive desktop state %j", (state, expected) => {
    expect(fixture({ kind: "desktop", ...state }).model).toBe(expected);
  });
  it("reuses accessibility activation only for the same Claude process generation", () => {
    const generation = "123:456000";
    expect(
      fixture({
        kind: "accessibility-generation",
        pid: "123",
        launchMilliseconds: "456000",
        cached: generation,
      }).model,
    ).toBe(`${generation}|CACHED`);
    expect(
      fixture({
        kind: "accessibility-generation",
        pid: "123",
        launchMilliseconds: "456000",
        cached: "123:455000",
      }).model,
    ).toBe(`${generation}|INITIALIZE`);
  });
  it("recognizes observed Desktop local session IDs and prefixed picker labels", () => {
    expect(
      fixture({ url: `https://claude.ai/epitaxy/local_${id}` }).conversationId,
    ).toBe(`local_${id}`);
    expect(
      fixture({ url: `https://claude.ai/epitaxy/local_bad-id` }).conversationId,
    ).toBeUndefined();
    expect(fixture({ kind: "model", text: "Model: Fable 5.1" }).model).toBe(
      "Fable 5.1",
    );
    expect(fixture({ kind: "reasoning", text: "Effort: Extra" }).model).toBe(
      "Extra",
    );
  });
  it.each([
    [
      "Auto , teach auto mode about your environment Claude handles permission decisions",
      "Auto",
    ],
    ["Manual Always ask before making changes", "Manual"],
    ["Accept edits Automatically accept all file edits", "Accept edits"],
    ["Plan Create a plan before making changes", "Plan"],
    [
      "Bypass permissions Accepts all permissions Default",
      "Bypass permissions",
    ],
  ])("reads the semantic permission row %s", (text, expected) => {
    expect(fixture({ kind: "permission-row", text }).model).toBe(expected);
  });
  it("rejects unrelated permission-looking row text", () => {
    expect(
      fixture({ kind: "permission-row", text: "Plan something else" }).model,
    ).toBeUndefined();
  });
  it("reads context and the selected weekly bucket from the observed Usage control", () => {
    const state = fixture({
      kind: "usage",
      text: "Usage: Weekly · Fable: 31%, Resets Mon 2:00 PM, Context 161.3k / 1M (16%)",
    }).providerState;
    expect(state).toMatchObject({
      weeklyUsedPercent: 31,
      weeklyBucket: "Fable",
      contextUsedPercent: 16,
    });
    expect(
      fixture({
        kind: "usage",
        text: "Usage: Weekly · all models: 0%, Resets Mon 2:00 PM",
      }).providerState.weeklyUsedPercent,
    ).toBe(0);
  });
  it.each([
    "",
    "31%",
    "Usage: Weekly · Fable: 120%, Resets Monday",
    "Not Usage: Weekly · Fable: 31%, Resets Monday",
  ])("does not invent usage from %s", (text) => {
    expect(
      fixture({ kind: "usage", text }).providerState.weeklyUsedPercent,
    ).toBeUndefined();
  });
  it.each(["Session", "Daily", "Monthly", "Weekly"])(
    "keeps %s usage separate from weekly",
    (period) => {
      const state = fixture({
        kind: "usage",
        text: `Usage: ${period}: 12%, Resets Monday`,
      }).providerState;
      expect(state).toMatchObject({
        usageUsedPercent: 12,
        usagePeriod: period,
        usageAvailability: "ready",
      });
      expect(state.weeklyUsedPercent).toBe(
        period === "Weekly" ? 12 : undefined,
      );
    },
  );
  it.each([
    ["Model: Opus 5 Fast", "ON"],
    ["Model: Fable 5.2 Fast High", "ON"],
    ["Model: Fable 5.2 Fast High · Ultracode", "ON"],
    ["Model: Fable 5.2 High · Ultracode", "OFF"],
    ["Model: Sonnet 5.5 High", "OFF"],
  ])("reads Fast from %s", (text, expected) => {
    expect(fixture({ kind: "fast-label", text }).model).toBe(expected);
  });
  it.each([
    [
      "Auto Runs what it judges lower-risk, blocks the rest, rarely asks",
      "Auto",
    ],
    ["Manual Asks before edits and most commands", "Manual"],
    [
      "Accept edits Edits and deletes project files without asking",
      "Accept edits",
    ],
    ["Plan Explores and presents a plan before editing", "Plan"],
  ])("recognizes Remote Control permission row %s", (text, expected) => {
    expect(fixture({ kind: "permission-row", text }).model).toBe(expected);
    expect(
      fixture({
        kind: "permission-parent",
        text: "Permission mode " + expected,
      }).model,
    ).toBe(expected);
  });
  it("never treats arbitrary menu content as the selected permission", () => {
    expect(
      fixture({
        kind: "permission-parent",
        text: "Permission mode Auto (example)",
      }).model,
    ).toBeUndefined();
    expect(
      fixture({ kind: "permission-parent", text: "Auto" }).model,
    ).toBeUndefined();
  });
  it("reads the separate context popup and the Remote Control permission status", () => {
    expect(fixture({ kind: "toolbar" }).providerState).toMatchObject({
      contextUsedPercent: 25,
      permission: "Bypass permissions",
      capabilities: ["permission-cycle"],
    });
    expect(
      fixture({
        kind: "toolbar",
        current: "Auto",

        text: "Context 0 / 1M (0%)",
      }).providerState,
    ).toMatchObject({
      contextUsedPercent: 0,
      permission: "Auto",
      capabilities: ["permission-cycle"],
    });
  });
  it.each([
    { hidden: "true" },
    { outside: "true" },
    { duplicate: "true" },
    { text: "Context 22K / 400K (101%)" },
    { text: "Context 22K / 400K (5%) unrelated" },
    { role: "AXStaticText" },
  ])("refuses untrusted toolbar context %j", (input) => {
    expect(
      fixture({ kind: "toolbar", ...input }).providerState.contextUsedPercent,
    ).toBeUndefined();
  });
  it.each([
    { hidden: "true" },
    { outside: "true" },
    { duplicate: "true" },
    { environment: "Environment: SSH" },
    { environment: "Environment: Remote Control clone" },
  ])("does not authorize a non-unique Remote Control toolbar %j", (input) => {
    expect(
      fixture({ kind: "toolbar", ...input }).providerState.capabilities,
    ).not.toContain("permission-cycle");
  });
  it("keeps the exact weekly reset time for the key countdown", () => {
    expect(
      fixture({
        kind: "usage",
        text: "Usage: Weekly · all models: 25%, Resets Mon 1:00 PM",
      }).providerState.usageResetLabel,
    ).toBe("Mon 1:00 PM");
  });
  it("reads only the Context card total, never category percentages", () => {
    expect(fixture({ kind: "context-card" }).providerState).toMatchObject({
      contextUsedPercent: 18,
      contextAvailability: "ready",
    });
    expect(
      fixture({ kind: "context-card", text: "0% used" }).providerState
        .contextUsedPercent,
    ).toBe(0);
    expect(
      fixture({
        kind: "context-card",
        text: "Send a message to see context usage.",
      }).providerState.contextAvailability,
    ).toBe("empty");
  });
  it.each([
    { outside: "true" },
    { hidden: "true" },
    { duplicate: "true" },
    { text: "101% used" },
    { text: "Loading context breakdown…" },
    { text: "18%" },
  ])("rejects ambiguous or missing Context card readings %j", (input) => {
    expect(
      fixture({ kind: "context-card", ...input }).providerState
        .contextUsedPercent,
    ).toBeUndefined();
  });
  it("reports removed quota explicitly without fabricating zero", () => {
    expect(
      fixture({ kind: "usage", text: "Usage: No usage limits" }).providerState,
    ).toMatchObject({ usageAvailability: "unavailable" });
    expect(
      fixture({ kind: "usage", text: "Usage: No usage limits" }).providerState
        .usageUsedPercent,
    ).toBeUndefined();
  });
  it("preserves word boundaries in Claude control labels", () => {
    expect(
      fixture({ kind: "control-label", text: " Enable  fast mode " }).model,
    ).toBe("enable fast mode");
    expect(fixture({ kind: "control-label", text: "Hide sidebar" }).model).toBe(
      "hide sidebar",
    );
  });
  it("cycles all offered permission modes including Bypass", () => {
    const choices = "Auto|Manual|Accept edits|Plan|Bypass permissions";
    expect(
      fixture({ kind: "permission-next", choices, text: "Plan" }).model,
    ).toBe("Bypass permissions");
    expect(
      fixture({ kind: "permission-next", choices, text: "Bypass permissions" })
        .model,
    ).toBe("Auto");
    expect(
      fixture({ kind: "permission-next", choices, text: "Manual" }).model,
    ).toBe("Accept edits");
    expect(
      fixture({ kind: "permission-next", choices: "Plan", text: "Plan" }).model,
    ).toBeUndefined();
  });
  it("names every offered effort level including Ultracode", () => {
    const options = fixture({
      kind: "effort-options",
      selected: "2",
      text: "High",
    }).providerState.options;
    expect(options.map((o: any) => o.label)).toEqual([
      "Low",
      "Medium",
      "High",
      "Extra",
      "Max",
      "Ultracode",
    ]);
    expect(options.at(-1)).toEqual({ value: "slider:5", label: "Ultracode" });
    expect(
      fixture({ kind: "reasoning", text: "Effort: Ultracode" }).model,
    ).toBe("Ultracode");
  });
  it.each([
    { high: "6", selected: "2", text: "High" },
    { low: "1", selected: "2", text: "High" },
    { selected: "2", text: "Different" },
    { selected: "9", text: "High" },
  ])(
    "rejects changed effort semantics instead of guessing labels %j",
    (input) => {
      expect(
        fixture({ kind: "effort-options", ...input }).providerState.options,
      ).toBeUndefined();
    },
  );
  it.each([
    [{ previous: "Bypass permissions", default: "Auto" }, "Bypass permissions"],
    [{ default: "Bypass permissions" }, "Bypass permissions"],
    [{ default: "Auto" }, "Auto"],
    [{ previous: "Missing", default: "Auto" }, "Auto"],
    [{ previous: "Plan", default: "Plan" }, "Manual"],
    [{}, "Manual"],
  ])(
    "exits Plan using prior mode, app default, or Manual %j",
    (input, expected) => {
      expect(
        fixture({
          kind: "plan-exit",
          choices: "Auto|Manual|Accept edits|Plan|Bypass permissions",
          ...input,
        }).model,
      ).toBe(expected);
    },
  );
  it.each([
    [{ confirmed: "true", sameSession: "true", sameDraft: "true" }, "MATCHED"],
    [
      { confirmed: "false", sameSession: "true", sameDraft: "true" },
      "REJECTED",
    ],
    [
      { confirmed: "true", sameSession: "false", sameDraft: "true" },
      "REJECTED",
    ],
    [
      { confirmed: "true", sameSession: "true", sameDraft: "false" },
      "REJECTED",
    ],
  ])(
    "only accepts a composer remount after the matching Bypass confirmation %j",
    (input, expected) => {
      expect(fixture({ kind: "composer-continuity", ...input }).model).toBe(
        expected,
      );
    },
  );
  it.each([
    ["session-before", "MATCHED"],
    ["session-after", "REJECTED"],
    ["session-before|session-after", "REJECTED"],
  ])(
    "keeps confirmation pinned to the captured URL when the web area changes to %s",
    (current, expected) => {
      expect(
        fixture({
          kind: "confirmation-session",
          expected: "session-before",
          current,
        }).model,
      ).toBe(expected);
    },
  );
  it.each([
    [{}, "MATCHED"],
    [{ title: "Approve command?" }, "REJECTED"],
    [{ button: "Run command" }, "REJECTED"],
    [{ outside: "true" }, "REJECTED"],
    [{ duplicate: "true" }, "REJECTED"],
    [{ hidden: "true" }, "REJECTED"],
  ])("only matches the exact first-use Bypass dialog %j", (input, expected) => {
    expect(fixture({ kind: "bypass-dialog", ...input }).model).toBe(expected);
  });
  it.each(["code", "epitaxy", "claude-code-desktop"])(
    "recognizes the %s Code root with a full UUID",
    (path) => {
      expect(
        fixture({ url: `https://claude.ai/${path}/${id}` }).conversationId,
      ).toBe(id);
    },
  );
  it.each([
    `https://example.com/code/${id}`,
    `https://claude.ai/chat/${id}`,
    `https://claude.ai/cowork/${id}`,
    `https://claude.ai/code/${id}/other`,
    `https://claude.ai/code/not-a-session`,
    `file:///code/${id}`,
    `https://claude.ai.example.com/code/${id}`,
  ])("rejects unrelated or ambiguous identity %s", (url) => {
    expect(fixture({ url }).conversationId).toBeUndefined();
  });
  it.each(["Fable 5.1", "Opus 4.6", "Sonnet 4.6", "Claude Haiku 4.5"])(
    "recognizes offered model label %s without a Codex model list",
    (text) => {
      expect(fixture({ kind: "model", text }).model).toBe(text);
    },
  );
  it("rejects transcript-like strings and unrecognized permission semantics", () => {
    expect(
      fixture({ kind: "model", text: "Please pick Fable 5.1" }).model,
    ).toBeUndefined();
    expect(
      fixture({ kind: "permission", text: "Full access" }).model,
    ).toBeUndefined();
    expect(fixture({ kind: "permission", text: "Auto" }).model).toBe("Auto");
    expect(fixture({ kind: "reasoning", text: "High" }).model).toBe("High");
  });
});

describe("Claude reset balances", () => {
  it("accepts the empty message scoped to Limit resets", () => {
    const empty = {
      kind: "resets",
      Weekly: "",
      Fable: "",
      empty: "No resets right now",
    };
    expect(fixture(empty).providerState).toMatchObject({
      weeklyResetsAvailable: 0,
      fableResetsAvailable: 0,
    });
    for (const conflict of [
      { outside: "true" },
      { duplicate: "true" },
      { hidden: "true" },
      { owner: "Transcript" },
      { Weekly: "Weekly reset" },
      { empty: "Not available" },
    ]) {
      expect(
        fixture({ ...empty, ...conflict }).providerState.weeklyResetsAvailable,
      ).toBeUndefined();
    }
  });
  it("distinguishes weekly and Fable counts", () => {
    expect(fixture({ kind: "resets" }).providerState).toMatchObject({
      weeklyResetsAvailable: 2,
      fableResetsAvailable: 1,
    });
  });
  it("accepts explicit zero only with a complete empty inventory", () => {
    expect(
      fixture({ kind: "resets", Weekly: "", Fable: "", total: "0" })
        .providerState,
    ).toMatchObject({ weeklyResetsAvailable: 0, fableResetsAvailable: 0 });
  });
  it.each([
    { hidden: "true" },
    { owner: "Transcript" },
    { button: "missing" },
    { duplicate: "true" },
    { total: "4" },
    { Weekly: "Weekly reset · 99999999999999999999999", total: "2" },
  ])("rejects unproved reset readings %j", (input) => {
    const state = fixture({ kind: "resets", ...input }).providerState;
    expect(state.weeklyResetsAvailable).toBeUndefined();
    expect(state.fableResetsAvailable).toBeUndefined();
  });
});

describe("read-only Claude Project telemetry", () => {
  const url = "https://claude.ai/epitaxy/project/chan_0123456789AbCdEfGhIjKlMn";
  const text =
    "Usage: Weekly · all models: 53%, Resets Mon 1:00 PM, Compacts automatically";
  it("reports automatic compaction and quota without authorizing any command", () => {
    const state = fixture({ kind: "project-usage", url, text }).providerState;
    expect(state).toMatchObject({
      reason: "PROJECT VIEW",
      contextAvailability: "automatic",
      usageUsedPercent: 53,
      usagePeriod: "Weekly",
      capabilities: [],
    });
    expect(state.target).toBeUndefined();
    expect(state.contextUsedPercent).toBeUndefined();
  });
  it.each([
    "http://claude.ai/epitaxy/project/chan_0123456789AbCdEfGhIjKlMn",
    "https://other.example/epitaxy/project/chan_0123456789AbCdEfGhIjKlMn",
    "https://claude.ai/chat/chan_0123456789AbCdEfGhIjKlMn",
    "https://claude.ai/epitaxy/project/chan_short",
    "https://claude.ai/epitaxy/project/chan_0123456789AbCdEfGhIjKlMn/extra",
  ])("rejects wrong project identity %s", (bad) => {
    expect(
      fixture({ kind: "project-usage", url: bad, text }).providerState,
    ).toBeUndefined();
  });
  it("does not infer automatic compaction or quota from missing evidence", () => {
    expect(
      fixture({
        kind: "project-usage",
        url,
        text: "Usage: Weekly · all models: 53%, Resets Mon 1:00 PM",
      }).providerState.contextAvailability,
    ).toBe("unavailable");
    expect(
      fixture({ kind: "project-usage", url, text: "Compacts automatically" })
        .providerState,
    ).toBeUndefined();
  });
});

describe("current model-switch confirmation", () => {
  it("requires exact requested models and a unique confirmation pair", () => {
    expect(fixture({ kind: "model-dialog" }).model).toBe("MATCHED");
    for (const changed of [
      { from: "Other" },
      { to: "Other" },
      { title: "Transcript" },
      { cancel: "Missing" },
      { hidden: "true" },
      { outside: "true" },
      { duplicate: "true" },
    ])
      expect(fixture({ kind: "model-dialog", ...changed }).model).toBe(
        "REJECTED",
      );
  });
});

describe("collapsed current Context card", () => {
  it("reads the observed used percentage without opening the card", () => {
    expect(
      fixture({ kind: "context-card", title: "Context 24%", text: "" })
        .providerState.contextUsedPercent,
    ).toBe(24);
    expect(
      fixture({ kind: "context-card", title: "Context 0%", text: "" })
        .providerState.contextUsedPercent,
    ).toBe(0);
    for (const input of [
      { title: "Context 101%", text: "" },
      { title: "Context 24%", text: "18% used" },
      { title: "Transcript Context 24%", text: "" },
    ])
      expect(
        fixture({ kind: "context-card", ...input }).providerState
          .contextUsedPercent,
      ).toBeUndefined();
  });
});

describe("current Claude Desktop", () => {
  it("keeps Context readings when the reorder control goes away", () => {
    expect(
      fixture({ kind: "context-card", control: "" }).providerState
        .contextUsedPercent,
    ).toBe(18);
    expect(
      fixture({
        kind: "context-card",
        title: "Context 24%",
        text: "",
        control: "Other",
      }).providerState.contextUsedPercent,
    ).toBe(24);
  });
  it("accepts trailing status after a Usage context percentage", () => {
    const text =
      "Usage: Weekly: 21%, Resets Monday, Context 50k / 200k (25%), Compacts automatically";
    expect(
      fixture({ kind: "usage", text }).providerState.contextUsedPercent,
    ).toBe(25);
  });
  it("unifies Auto mode on the trigger and Auto on menu rows", () => {
    const current = fixture({
      kind: "permission",
      text: "Permissions: Auto mode",
    }).model;
    expect(current).toBe("Auto");
    expect(fixture({ kind: "permission-row", text: "Auto mode" }).model).toBe(
      current,
    );
    expect(
      fixture({
        kind: "permission-next",
        text: current,
        choices: "Auto|Manual|Plan",
      }).model,
    ).toBe("Manual");
  });
  it("caches the local transcript result until its path, inode, size or mtime changes", () => {
    const home = mkdtempSync(join(tmpdir(), "claude-context-cache-"));
    const cli = "33333333-2222-4333-a444-555555555555";
    const sessions = join(
      home,
      "Library/Application Support/Claude/claude-code-sessions/account/project",
    );
    const project = join(home, ".claude/projects/example");
    mkdirSync(project, { recursive: true });
    mkdirSync(sessions, { recursive: true });
    writeFileSync(
      join(sessions, id + ".json"),
      JSON.stringify({ sessionId: id, cliSessionId: cli, cwd: "/example" }),
    );
    const row = (input: number) =>
      JSON.stringify({
        type: "assistant",
        sessionId: cli,
        message: { usage: { input_tokens: input, output_tokens: 0 } },
      }) + "\n";
    const read = () => {
      const reply = fixture({ kind: "local-context", home, session: id });
      return [reply.providerState?.contextUsedTokens, reply.effort];
    };
    const path = join(project, cli + ".jsonl");
    writeFileSync(path, row(1200));
    expect(read()).toEqual([1200, "read"]);
    expect(read()).toEqual([1200, "cache"]);
    expect(read()).toEqual([1200, "cache"]);
    appendFileSync(path, row(1500));
    expect(read()).toEqual([1500, "read"]);
    expect(read()).toEqual([1500, "cache"]);
    // Same size, new mtime: the cache must not answer.
    writeFileSync(path, row(1700));
    utimesSync(path, new Date(), new Date(Date.now() + 5000));
    expect(read()).toEqual([1700, "read"]);
    // A symlink swapped in at the cached path is never trusted.
    const real = join(home, "elsewhere.jsonl");
    writeFileSync(real, row(9999));
    rmSync(path);
    symlinkSync(real, path);
    expect(read()[0]).toBeUndefined();
    expect(read()[1]).not.toBe("cache");
  });
  it("selects only the exact local CLI transcript and latest complete assistant usage", () => {
    const home = mkdtempSync(join(tmpdir(), "claude-context-"));
    const cli = "22222222-2222-4333-a444-555555555555";
    const sessions = join(
      home,
      "Library/Application Support/Claude/claude-code-sessions/account/project",
    );
    const project = join(home, ".claude/projects/example");
    mkdirSync(project, { recursive: true });
    mkdirSync(sessions, { recursive: true });
    const metadata = (extra = {}) =>
      writeFileSync(
        join(sessions, id + ".json"),
        JSON.stringify({
          sessionId: id,
          cliSessionId: cli,
          cwd: "/example",
          ...extra,
        }),
      );
    const row = (input: number, extra = {}) =>
      JSON.stringify({
        type: "assistant",
        sessionId: cli,
        message: {
          usage: {
            input_tokens: input,
            cache_creation_input_tokens: 1000,
            cache_read_input_tokens: 2000,
            output_tokens: 400,
          },
        },
        ...extra,
      }) + "\n";
    metadata();
    const read = () =>
      fixture({ kind: "local-context", home, session: id }).providerState
        ?.contextUsedTokens;
    writeFileSync(join(project, id + ".jsonl"), row(9999));
    expect(read()).toBeUndefined();
    const path = join(project, cli + ".jsonl");
    writeFileSync(
      path,
      row(99) +
        row(16600) +
        row(100, { isSidechain: true }) +
        row(10, { sessionId: id }) +
        '{"type":',
    );
    expect(read()).toBe(20000);
    appendFileSync(path, "\n" + row(100));
    expect(read()).toBe(3500);
    appendFileSync(
      path,
      JSON.stringify({
        type: "assistant",
        sessionId: cli,
        message: { usage: { input_tokens: 0, output_tokens: 0 } },
      }) + "\n",
    );
    expect(read()).toBe(3500);
    metadata({ sshConfig: {} });
    expect(read()).toBeUndefined();
    metadata({ isArchived: true });
    expect(read()).toBeUndefined();
    metadata({ isRemote: true });
    expect(read()).toBeUndefined();
  });
});
