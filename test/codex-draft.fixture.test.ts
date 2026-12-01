import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
const owner = "a".repeat(64);
function read(state: unknown) {
  const result = spawnSync(
    "com.todd.streamdeckcodex.sdPlugin/bin/codex-ui-control",
    [
      "--codex-draft-metadata-fixture",
      Buffer.from(JSON.stringify(state)).toString("base64"),
    ],
    { encoding: "utf8" },
  );
  return JSON.parse(result.stdout);
}
const valid = {
  "electron-persisted-atom-state": {
    "composer-prompt-drafts-v2": { "new-conversation": { prompt: "QA draft" } },
  },
  "electron-renderer-content-owner": owner,
  [`electron-owner-value:selected-project:${owner}`]: {
    type: "local",
    projectId: "project",
  },
  "local-projects": {
    project: { id: "project", name: "QA", rootPaths: ["/private/tmp/qa"] },
  },
};
describe("current desktop unsubmitted draft metadata", () => {
  it("correlates the selected owner and exact project roots", () => {
    expect(read(valid)).toMatchObject({
      ok: true,
      model: "QA",
      effort: "1",
      draftEmpty: false,
    });
  });
  it("does not take another account's project", () => {
    expect(
      read({ ...valid, "electron-renderer-content-owner": "b".repeat(64) }),
    ).toMatchObject({ ok: true, effort: "0" });
  });
  it("does not accept a remote project as a local path", () => {
    expect(
      read({
        ...valid,
        [`electron-owner-value:selected-project:${owner}`]: {
          type: "remote",
          projectId: "project",
        },
      }),
    ).toMatchObject({ ok: true, effort: "0" });
  });
  it("rejects malformed draft content instead of assuming empty", () => {
    expect(
      read({
        ...valid,
        "electron-persisted-atom-state": {
          "composer-prompt-drafts-v2": { "new-conversation": { prompt: 123 } },
        },
      }).ok,
    ).toBe(false);
  });
  it("reads structured text and treats unknown nodes as protected drafts", () => {
    const state = (content: unknown[]) => ({
      ...valid,
      "electron-persisted-atom-state": {
        "composer-prompt-drafts-v2": {
          "new-conversation": {
            prompt: { document: { type: "doc", content } },
          },
        },
      },
    });
    expect(
      read(
        state([
          { type: "paragraph", content: [{ type: "text", text: "QA draft" }] },
        ]),
      ),
    ).toMatchObject({ ok: true, draftEmpty: false });
    expect(read(state([{ type: "paragraph" }]))).toMatchObject({
      ok: true,
      draftEmpty: true,
    });
    expect(
      read(state([{ type: "paragraph", content: [{ type: "mention" }] }])).ok,
    ).toBe(false);
  });
  it("requires the app's metadata schema", () =>
    expect(read({}).ok).toBe(false));
});
