import { afterEach, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { resolveCodexBinary } from "../src/lib/app-server.js";
vi.mock("node:fs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:fs")>()),
  existsSync: vi.fn(),
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
it.each(["ChatGPT", "Codex"])(
  "prefers %s's relocated CLI over both legacy bundles and Homebrew",
  (app) => {
    vi.stubEnv("STREAMDECK_CODEX_BIN", undefined);
    vi.mocked(existsSync).mockImplementation(
      (path) =>
        app === "ChatGPT" ||
        !String(path).includes("ChatGPT.app/Contents/Resources/codex-cli"),
    );
    expect(resolveCodexBinary()).toBe(
      "/Applications/" + app + ".app/Contents/Resources/codex-cli/bin/codex",
    );
    vi.stubEnv("STREAMDECK_CODEX_BIN", "/custom/codex");
    expect(resolveCodexBinary()).toBe("/custom/codex");
  },
);
