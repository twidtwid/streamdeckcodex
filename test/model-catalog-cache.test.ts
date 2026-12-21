import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { collectHealth } from "../src/lib/health.js";
import {
  CodexStore,
  supportedReasoningLevels,
} from "../src/lib/codex-store.js";

describe("model catalog cache", () => {
  it("keeps the exact focused model's levels when the picker groups two versions", () => {
    const catalog = {
      models: [
        {
          slug: "gpt-6.2-sol",
          supported_reasoning_levels: [{ effort: "ultra" }],
        },
        {
          slug: "gpt-6.1-sol",
          supported_reasoning_levels: [
            { effort: "max" },
            { effort: "high" },
            { effort: "low" },
          ],
        },
      ],
    };
    expect(supportedReasoningLevels(catalog, "gpt-6.1-sol")).toEqual([
      "low",
      "high",
    ]);
    expect(supportedReasoningLevels(catalog, "gpt-6.2-sol")).toEqual(["ultra"]);
    expect(supportedReasoningLevels(catalog, "gpt-6-sol")).toEqual([]);
  });

  it.each([
    { levels: [] },
    { levels: [{ effort: "future" }, { effort: "max" }] },
  ])(
    "distinguishes model default from corrupt data and no focus ($levels)",
    ({ levels }) => {
      const root = mkdtempSync(join(tmpdir(), "default-effort-"));
      const path = join(root, "models_cache.json");
      const store = new CodexStore({ codexHome: root });
      const focused = vi.spyOn(store, "focusedThread").mockReturnValue({
        id: "test",
        model: "gpt-6-sol",
        reasoningEffort: "high",
        rolloutPath: "",
        cwd: "",
        title: "",
        displayTitle: "",
        preview: "",
        recencyAtMs: 0,
        status: "idle",
        lastEventAt: 0,
      });
      try {
        writeFileSync(
          path,
          JSON.stringify({
            models: [{ slug: "gpt-6-sol", supported_reasoning_levels: levels }],
          }),
        );
        expect(store.reasoningSnapshot()).toMatchObject({
          levels: [],
          modelDefault: true,
        });
        expect(collectHealth(store).components.reasoning).toMatchObject({
          state: "ready",
          value: "MODEL DEFAULT",
        });
        writeFileSync(path, "{");
        expect(store.reasoningAvailability().state).toBe("unavailable");
        focused.mockReturnValue(undefined);
        expect(store.reasoningAvailability()).toMatchObject({
          state: "unavailable",
          reason: "no-focus",
        });
      } finally {
        store.close();
      }
    },
  );

  it("shares one file-version read between model and reasoning snapshots", () => {
    const root = mkdtempSync(join(tmpdir(), "streamdeck-model-cache-"));
    const databasePath = join(root, "state.sqlite");
    const catalogPath = join(root, "models_cache.json");
    const database = new DatabaseSync(databasePath);
    database.exec(
      `CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT, cwd TEXT, title TEXT, preview TEXT, recency_at_ms INTEGER, reasoning_effort TEXT, model TEXT, archived INTEGER); CREATE TABLE thread_spawn_edges (child_thread_id TEXT, status TEXT);`,
    );
    database
      .prepare(
        `INSERT INTO threads VALUES ('thread', '', '/tmp', 'Thread', 'preview', ?, 'high', 'gpt-5.6-sol', 0)`,
      )
      .run(Date.now());
    database.close();
    writeFileSync(
      catalogPath,
      JSON.stringify({
        models: [
          {
            slug: "gpt-5.6-sol",
            supported_reasoning_levels: [{ effort: "high" }],
          },
        ],
      }),
    );
    let reads = 0;
    const store = new CodexStore({
      codexHome: root,
      databasePath,
      activeThreadId: () => "thread",
      modelReader: (path) => {
        reads += 1;
        return readFileSync(path, "utf8");
      },
    });
    try {
      expect(store.modelSnapshot().options).toHaveLength(1);
      expect(store.reasoningSnapshot().levels).toContain("high");
      expect(reads).toBe(1);
      store.modelSnapshot();
      expect(reads).toBe(1);

      writeFileSync(catalogPath, "{");
      expect(store.modelSnapshot().options).toEqual([]);
      expect(reads).toBe(2);
      writeFileSync(
        catalogPath,
        JSON.stringify({
          models: [
            {
              slug: "gpt-5.6-terra",
              supported_reasoning_levels: [{ effort: "medium" }],
            },
          ],
        }),
      );
      expect(store.modelSnapshot().options[0]?.slug).toBe("gpt-5.6-terra");
      expect(reads).toBe(3);
    } finally {
      store.close();
    }
  });
});
