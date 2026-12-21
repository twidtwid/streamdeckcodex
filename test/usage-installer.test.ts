import { execFileSync, spawnSync } from "node:child_process";
import {
  realpathSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

function fixture() {
  const home = mkdtempSync(join(tmpdir(), "deckmeter test & "));
  const bin = join(home, "Plugin with spaces.sdPlugin/bin");
  const node = join(
    home,
    "Library/Application Support/com.elgato.StreamDeck/NodeJS/24.22.1",
  );
  mkdirSync(node, { recursive: true });
  symlinkSync(process.execPath, join(node, "node"));
  execFileSync(process.execPath, ["scripts/build-bundle.mjs"], {
    env: { ...process.env, STREAMDECK_BUNDLE_OUTFILE: join(bin, "plugin.js") },
    stdio: "pipe",
  });
  // No system launchctl on this PATH. Simulate only the GUI job lifecycle.
  writeFileSync(
    join(home, "launchctl"),
    `#!/bin/sh
echo "$1" >> "$HOME/calls"
case "$1" in
print) test -f "$HOME/loaded" || exit 113;;
bootstrap) test -f "$3" && test -z "$FAIL_BOOT" || exit 5; echo yes > "$HOME/loaded";;
bootout) test -z "$FAIL_STOP" || exit 5; /bin/mv "$HOME/loaded" "$HOME/stopped";;
*) exit 1;;
esac
`,
    { mode: 0o700 },
  );
  const run = (arg: string, extra = {}) =>
    spawnSync("/bin/zsh", [join(bin, "usage-agent.sh"), arg], {
      encoding: "utf8",
      timeout: 8000,
      env: { HOME: home, PATH: home, ...extra },
    });
  const plist = join(
    home,
    "Library/LaunchAgents/com.todd.streamdeckcodex.usage-helper.plist",
  );
  const cache = join(home, ".cache/streamdeckcodex");
  mkdirSync(cache, { recursive: true });
  const snapshot = join(cache, "codex-usage.json");
  return { bin, home, run, plist, snapshot };
}
it("installs the packaged agent once, checks freshness and uninstalls cleanly", () => {
  const { bin, home, run, plist, snapshot } = fixture();
  expect(run("--status").stdout).toContain("not installed");
  expect(run("--install").status).toBe(0);
  expect(statSync(plist).mode & 0o777).toBe(0o600);
  expect(
    JSON.parse(
      execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", plist], {
        encoding: "utf8",
      }),
    ),
  ).toEqual({
    Label: "com.todd.streamdeckcodex.usage-helper",
    ProgramArguments: [
      process.execPath,
      realpathSync(join(bin, "codex-usage-snapshot.mjs")),
    ],
    RunAtLoad: true,
    StartInterval: 60,
    ProcessType: "Background",
  });
  expect(run("--install").status).toBe(0);
  expect(run("--status").stdout).toContain("loaded");
  for (const age of [330000, 0]) {
    const fetchedAt = Date.now() - age;
    writeFileSync(
      snapshot,
      JSON.stringify({
        source: "account/rateLimits/read",
        fetchedAt,
        snapshot: { observedAt: fetchedAt, usedPercent: 39 },
      }),
    );
    const status = run("--status");
    expect(status.stdout).toContain(age ? "stale" : "fresh");
    expect(status.stdout).not.toContain("usedPercent");
  }
  expect(run("--uninstall").status).toBe(0);
  expect(existsSync(snapshot)).toBe(false);
  expect(existsSync(plist)).toBe(false);
  expect(run("--uninstall").status).toBe(0);
  expect(
    readFileSync(join(home, "calls"), "utf8").match(/bootstrap|bootout/g),
  ).toEqual(["bootstrap", "bootout"]);
}, 20000);
it("leaves no plist after failed bootstrap and retains the job on failed bootout", () => {
  const { run, plist } = fixture();
  expect(run("--install", { FAIL_BOOT: "1" }).status).toBe(1);
  expect(existsSync(plist)).toBe(false);
  expect(run("--install").status).toBe(0);
  expect(run("--uninstall", { FAIL_STOP: "1" }).status).toBe(1);
  expect(existsSync(plist)).toBe(true);
}, 20000);
it("refuses a conflicting LaunchAgent and invalid options", () => {
  const { home, run, plist } = fixture();
  mkdirSync(join(home, "Library/LaunchAgents"), { recursive: true });
  writeFileSync(plist, "unrelated");
  for (const arg of ["--other", "--install", "--uninstall"])
    expect(run(arg).status).toBe(1);
  expect(readFileSync(plist, "utf8")).toBe("unrelated");
}, 20000);
