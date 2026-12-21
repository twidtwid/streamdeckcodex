import { existsSync } from "node:fs";
import { BUILD_INFO } from "./build-info.js";
import {
  AppServerRpcClient,
  appServerFailureClass,
  type AppServerFailureClass,
  type AppServerRpcOptions,
} from "./app-server-rpc.js";

type JsonObject = Record<string, unknown>;

const CODEX_CANDIDATES = [
  "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex",
  "/Applications/Codex.app/Contents/Resources/codex-cli/bin/codex",
  "/Applications/ChatGPT.app/Contents/Resources/codex",
  "/Applications/Codex.app/Contents/Resources/codex",
  "/opt/homebrew/bin/codex",
];

export interface ThreadSettingsUpdate {
  model?: string;
  effort?: string;
}

/** Installed Codex binaries in preference order. An explicit override is the
 * only candidate. "codex" on PATH is the last resort. */
let candidateOverride: string[] | undefined;

export function codexBinaryCandidates(): string[] {
  if (candidateOverride) return [...candidateOverride];
  const configured = process.env["STREAMDECK_CODEX_BIN"];
  if (configured) return [configured];
  return [...CODEX_CANDIDATES.filter((path) => existsSync(path)), "codex"];
}

// The last binary that answered. A bundle can install but fail to start in
// the Stream Deck process context, so later calls start with the one that works.
let lastWorkingBinary: string | undefined;

export function resolveCodexBinary(): string {
  const candidates = codexBinaryCandidates();
  return lastWorkingBinary && candidates.includes(lastWorkingBinary)
    ? lastWorkingBinary
    : candidates[0]!;
}

export interface AppServerCandidateFailure {
  executable: string;
  failureClass: AppServerFailureClass;
}

let candidateFailureListener:
  ((failure: AppServerCandidateFailure) => void) | undefined;

/** Receives one safe record per failed candidate: path and failure class only. */
export function onAppServerCandidateFailure(
  listener: ((failure: AppServerCandidateFailure) => void) | undefined,
): void {
  candidateFailureListener = listener;
}

const READ_ONLY_METHODS = new Set(["account/rateLimits/read"]);

async function initializedClient(
  options: Partial<AppServerRpcOptions> = {},
): Promise<AppServerRpcClient> {
  const client = new AppServerRpcClient({
    ...options,
    executable: options.executable ?? resolveCodexBinary(),
  });
  try {
    await client.call("initialize", {
      clientInfo: {
        name: "streamdeck-codex-companion",
        version: BUILD_INFO.pluginVersion,
      },
      capabilities: { experimentalApi: true },
    });
    client.notify("initialized");
    return client;
  } catch (error) {
    await client.close().catch(() => undefined);
    throw error;
  }
}

export async function callReadOnlyAppServer(
  method: string,
  params: JsonObject = {},
  timeoutMs = 5_000,
): Promise<unknown> {
  if (!READ_ONLY_METHODS.has(method)) {
    throw new Error(
      `Refusing non-read-only Codex app-server method: ${method}`,
    );
  }
  const preferred = resolveCodexBinary();
  const candidates = codexBinaryCandidates();
  const ordered = [
    preferred,
    ...candidates.filter((path) => path !== preferred),
  ];
  let lastError: unknown;
  for (const executable of ordered) {
    try {
      const client = await initializedClient({
        executable,
        requestTimeoutMs: timeoutMs,
      });
      try {
        const result = await client.call(method, params, timeoutMs);
        lastWorkingBinary = executable;
        return result;
      } finally {
        // Give Codex time to finish background cleanup after stdin EOF.
        await client.close(2500).catch(() => undefined);
      }
    } catch (error) {
      lastError = error;
      if (lastWorkingBinary === executable) lastWorkingBinary = undefined;
      try {
        candidateFailureListener?.({
          executable,
          failureClass: appServerFailureClass(error),
        });
      } catch {
        // Logging must never change the fallback order.
      }
    }
  }
  throw lastError ?? new Error("No Codex binary is available");
}

export const __appServerTest = {
  reset(): void {
    lastWorkingBinary = undefined;
    candidateFailureListener = undefined;
    candidateOverride = undefined;
  },
  setCandidates(paths: string[] | undefined): void {
    candidateOverride = paths;
  },
};

export async function updateThreadSettings(
  threadId: string,
  settings: ThreadSettingsUpdate,
): Promise<void> {
  if (!threadId) throw new Error("Cannot update a Codex task without an id");
  if (!settings.model && !settings.effort) {
    throw new Error("No Codex task setting was supplied");
  }
  const client = await initializedClient();
  try {
    await client.call("thread/resume", { threadId, excludeTurns: true });
    await client.call("thread/settings/update", { threadId, ...settings });
  } finally {
    await client.close();
  }
}
