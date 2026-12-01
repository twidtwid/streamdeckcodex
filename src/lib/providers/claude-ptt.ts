import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  sameTarget,
  type ProviderObservation,
  type TargetIdentity,
} from "./types.js";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
let lease:
  | {
      target: TargetIdentity;
      child: ChildProcessWithoutNullStreams;
      stopped: Promise<ProviderObservation>;
    }
  | undefined;
export async function startClaudePtt(
  target: TargetIdentity,
): Promise<ProviderObservation> {
  if (lease) await stopClaudePtt(lease.target);
  const child = spawn(
    process.execPath,
    [resolve(root, "scripts/ptt-guard.mjs")],
    {
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        STREAMDECK_PTT_TARGET_RUNNER:
          process.env.CODEX_UI_CONTROL ?? resolve(root, "bin/codex-ui-control"),
        STREAMDECK_PTT_CLAUDE_TARGET: JSON.stringify(target),
      },
    },
  );
  let ready!: (value: ProviderObservation) => void,
    failed!: (error: Error) => void;
  const started = new Promise<ProviderObservation>((yes, no) => {
    ready = yes;
    failed = no;
  });
  let result: ProviderObservation | undefined,
    buffer = "",
    errorText = "";
  const timer = setTimeout(() => {
    child.stdin.end();
    failed(new Error("Claude recording timed out"));
  }, 12000);
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (text: string) => {
    buffer += text;
    let end;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      try {
        if (line.startsWith("CLAUDE_READY ")) {
          clearTimeout(timer);
          ready(JSON.parse(line.slice(13)));
        }
        if (line.startsWith("CLAUDE_STOPPED "))
          result = JSON.parse(line.slice(15));
      } catch {
        child.stdin.end();
        failed(new Error("Invalid recording result"));
      }
    }
    if (buffer.length > 65536) {
      child.stdin.end();
      failed(new Error("Invalid recording output"));
    }
  });
  child.stderr.on("data", (text: string) => {
    errorText = (errorText + text).slice(-2000);
  });
  const stopped = new Promise<ProviderObservation>((yes, no) => {
    child.once("error", (error) => {
      clearTimeout(timer);
      failed(error);
      no(error);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code === 0 && result) yes(result);
      else no(new Error(errorText || "Claude recording stopped unexpectedly"));
      failed(new Error(errorText || "Claude recording ended before starting"));
    });
  });
  // A max-hold or parent-loss stop can precede the user's key-up.
  void stopped.catch(() => undefined);
  lease = { target, child, stopped };
  return started;
}
export async function stopClaudePtt(
  target: TargetIdentity,
): Promise<ProviderObservation> {
  const current = lease;
  if (!current || !sameTarget(current.target, target))
    throw new Error("No matching recording");
  current.child.stdin.end();
  try {
    return await current.stopped;
  } finally {
    if (lease === current) lease = undefined;
  }
}
