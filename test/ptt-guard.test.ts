import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
// readFileSync stays for the guard's own event log; no test here reads source.
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const guardScript = "com.todd.streamdeckcodex.sdPlugin/scripts/ptt-guard.mjs";

function fixture(): { directory: string; log: string; runner: string } {
  const directory = mkdtempSync(join(tmpdir(), "streamdeckcodex-ptt-"));
  const log = join(directory, "events.log");
  const runner = join(directory, "runner.sh");
  writeFileSync(
    runner,
    `#!/bin/sh
printf '%s\\n' "$*" >> "$STREAMDECK_PTT_TEST_LOG"
if [ "$STREAMDECK_PTT_FAIL_DOWN" = "1" ] && [ "$1" = "dictation-start" ]; then
  printf '%s\n' "mock dictation-start failure" >&2
  exit 7
fi
if [ "$STREAMDECK_PTT_FAIL_TARGET" = "1" ] && [ "$1" = "target-verify" ]; then
  printf '%s\n' "mock target failure" >&2
  exit 8
fi
exit 0
`,
  );
  chmodSync(runner, 0o700);
  return { directory, log, runner };
}

function runGuard(options: {
  closeAfterReady?: boolean;
  failDown?: boolean;
  failTarget?: boolean;
  maxHoldMs?: number;
  targetWitness?: boolean;
}): Promise<{
  code: number | null;
  lines: string[];
  ready: boolean;
  stderr: string;
}> {
  const { log, runner } = fixture();
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [guardScript], {
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        STREAMDECK_PTT_TARGET_RUNNER: runner,
        STREAMDECK_PTT_WITNESS_TOKEN: "opaque-witness-token",
        STREAMDECK_PTT_TEST_LOG: log,
        STREAMDECK_PTT_MAX_HOLD_MS: String(options.maxHoldMs ?? 2_000),
        ...(options.failDown ? { STREAMDECK_PTT_FAIL_DOWN: "1" } : {}),
        ...(options.failTarget ? { STREAMDECK_PTT_FAIL_TARGET: "1" } : {}),
      },
    });
    let ready = false;
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (!chunk.includes("READY")) return;
      ready = true;
      if (options.closeAfterReady) child.stdin.end();
    });
    child.once("error", reject);
    child.once("exit", (code) => {
      const lines = readFileSync(log, "utf8").trim().split("\n");
      if (code !== 0 && !options.failDown && !options.failTarget) {
        reject(new Error(stderr || `Guard exited with ${code}`));
        return;
      }
      resolve({ code, lines, ready, stderr });
    });
  });
}

describe("push-to-talk dictation lease", () => {
  it("stops native dictation when the parent closes its pipe", async () => {
    const result = await runGuard({ closeAfterReady: true });

    expect(result.ready).toBe(true);
    expect(result.code).toBe(0);
    expect(result.lines).toEqual([
      "target-verify opaque-witness-token",
      "dictation-start opaque-witness-token",
      "dictation-stop",
    ]);
  });

  it("releases after a partially failing key-down attempt", async () => {
    const result = await runGuard({ failDown: true });

    expect(result.ready).toBe(false);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("mock dictation-start failure");
    expect(result.lines).toEqual([
      "target-verify opaque-witness-token",
      "dictation-start opaque-witness-token",
      "dictation-stop",
    ]);
  });

  it("releases automatically at the maximum hold timeout", async () => {
    const result = await runGuard({ maxHoldMs: 100 });

    expect(result.ready).toBe(true);
    expect(result.code).toBe(0);
    expect(result.lines).toEqual([
      "target-verify opaque-witness-token",
      "dictation-start opaque-witness-token",
      "dictation-stop",
    ]);
  });

  it("checks the exact task/window witness before native dictation starts", async () => {
    const result = await runGuard({
      closeAfterReady: true,
      targetWitness: true,
    });

    expect(result.ready).toBe(true);
    expect(result.lines).toEqual([
      "target-verify opaque-witness-token",
      "dictation-start opaque-witness-token",
      "dictation-stop",
    ]);
  });

  it("refuses PTT key-down when the target witness is no longer valid", async () => {
    const result = await runGuard({ failTarget: true, targetWitness: true });

    expect(result.ready).toBe(false);
    expect(result.stderr).toContain("mock target failure");
    expect(result.lines).toEqual([
      "target-verify opaque-witness-token",
      "dictation-stop",
    ]);
  });

  it("keeps the legacy AppleScript compilable and limited to key-up cleanup", () => {
    const script =
      "com.todd.streamdeckcodex.sdPlugin/scripts/codex-control.applescript";
    const compiled = join(fixture().directory, "codex-control.scpt");
    // osacompile parses without executing, so this proves the script is
    // valid AppleScript without needing Accessibility access on CI.
    const compile = spawnSync("/usr/bin/osacompile", ["-o", compiled, script], {
      encoding: "utf8",
    });
    expect(compile.status, compile.stderr).toBe(0);

    // Any mode other than dictation-up must be rejected before the script
    // reaches System Events, so it cannot be repurposed to send input.
    const rejected = spawnSync("/usr/bin/osascript", [script, "shortcut"], {
      encoding: "utf8",
    });
    expect(rejected.status).not.toBe(0);
    expect(rejected.stderr).toContain("Unknown Codex control mode");
  });

  it("recognizes only the visible Codex composer dictation states", () => {
    const native = "com.todd.streamdeckcodex.sdPlugin/bin/codex-ui-control";
    for (const scenario of [
      "idle",
      "recording",
      "retry",
      "system-menu-rejected",
      "wrong-state-rejected",
    ]) {
      expect(spawnSync(native, ["--dictation-fixture", scenario]).status).toBe(
        0,
      );
    }
  });
});

describe("Claude push-to-talk guard", () => {
  it.each(["parent-close", "max-hold"])(
    "stops the captured Claude session after %s",
    async (reason) => {
      const { directory, log } = fixture();
      const runner = join(directory, "claude-runner.mjs");
      const target = {
        provider: "claude",
        windowId: "123:456",
        sessionId: "local_11111111-2222-4333-a444-555555555555",
        environment: "ssh",
      };
      writeFileSync(
        runner,
        `#!${process.execPath}\nimport { appendFileSync } from "node:fs";\nconst request = JSON.parse(Buffer.from(process.argv[3], "base64").toString());\nappendFileSync(process.env.STREAMDECK_PTT_TEST_LOG, JSON.stringify(request) + "\\n");\nconsole.log(JSON.stringify({ok:true,providerState:{target:request.target,recording:request.operation === "dictate"}}));\n`,
      );
      chmodSync(runner, 0o700);
      const child = spawn(process.execPath, [guardScript], {
        stdio: ["pipe", "pipe", "pipe"],
        env: {
          ...process.env,
          STREAMDECK_PTT_TARGET_RUNNER: runner,
          STREAMDECK_PTT_CLAUDE_TARGET: JSON.stringify(target),
          STREAMDECK_PTT_TEST_LOG: log,
          STREAMDECK_PTT_MAX_HOLD_MS: reason === "max-hold" ? "100" : "2000",
        },
      });
      let output = "",
        error = "";
      child.stdout.on("data", (chunk) => {
        output += chunk;
        if (reason === "parent-close" && output.includes("CLAUDE_READY"))
          child.stdin.end();
      });
      child.stderr.on("data", (chunk) => {
        error += chunk;
      });
      const code = await new Promise((resolve, reject) => {
        child.once("exit", resolve);
        child.once("error", reject);
      });
      expect(code, error).toBe(0);
      expect(output).toContain("CLAUDE_READY");
      expect(output).toContain('"recording":false');
      expect(
        readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line)),
      ).toEqual([
        { target, operation: "dictate" },
        { target, operation: "dictation-stop" },
      ]);
    },
  );
});
