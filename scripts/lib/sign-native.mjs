import { execFileSync } from "node:child_process";

export function signNativeHelper(output, identity, run = execFileSync) {
  if (!identity?.trim()) return;
  run("/usr/bin/codesign", [
    "--force",
    "--sign",
    identity.trim(),
    "--identifier",
    "com.todd.streamdeckcodex.codex-ui-control",
    output,
  ]);
  run("/usr/bin/codesign", ["--verify", "--strict", output]);
}
