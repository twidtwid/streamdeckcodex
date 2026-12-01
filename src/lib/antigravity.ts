import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ContextSnapshot, UsageSnapshot } from "../types.js";

/**
 * Google Antigravity runs a local language server that answers quota,
 * conversation and permission questions over Connect-RPC JSON on localhost.
 * It writes its port and a per-launch CSRF token to a daemon descriptor, so
 * nothing here reads the screen or needs Accessibility.
 */
const DAEMON_DIRECTORY = join(homedir(), ".gemini", "antigravity", "daemon");
const SERVICE = "exa.language_server_pb.LanguageServerService";
const REQUEST_TIMEOUT_MS = 2_500;
const QUOTA_CACHE_MS = 30_000;
const LIVE_CACHE_MS = 3_000;
const PRESET_PREFIX = "AGENT_PERMISSION_PRESET_";

/** The presets the server keeps distinct; every other value reads back as Default. */
export const ANTIGRAVITY_PRESETS = [
  "REQUEST_REVIEW",
  "DEFAULT",
  "TURBO",
] as const;
export type AntigravityPreset = (typeof ANTIGRAVITY_PRESETS)[number];
export const ANTIGRAVITY_PRESET_LABEL: Record<AntigravityPreset, string> = {
  REQUEST_REVIEW: "Review",
  DEFAULT: "Default",
  TURBO: "Turbo",
};

export interface AntigravityQuotaBucket {
  /** First word of the quota group, e.g. "GEMINI" or "CLAUDE". */
  group: string;
  window: string;
  usage: UsageSnapshot;
}

export type AntigravityReason = "NOT OPEN" | "UNAVAILABLE";

interface Daemon {
  httpPort: number;
  csrfToken: string;
}

function processAlive(pid: unknown): boolean {
  if (typeof pid !== "number") return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function findAntigravityDaemon(
  directory = DAEMON_DIRECTORY,
): Daemon | undefined {
  let names: string[];
  try {
    names = readdirSync(directory).filter((name) =>
      /^hub_\d+\.json$/.test(name),
    );
  } catch {
    return undefined;
  }
  return names
    .map((name) => {
      try {
        const path = join(directory, name);
        const parsed = JSON.parse(readFileSync(path, "utf8")) as Record<
          string,
          unknown
        >;
        if (
          !processAlive(parsed.pid) ||
          typeof parsed.httpPort !== "number" ||
          typeof parsed.csrfToken !== "string"
        )
          return undefined;
        return {
          httpPort: parsed.httpPort,
          csrfToken: parsed.csrfToken,
          modifiedAt: statSync(path).mtimeMs,
        };
      } catch {
        return undefined;
      }
    })
    .filter((daemon) => daemon !== undefined)
    .sort((left, right) => right.modifiedAt - left.modifiedAt)[0];
}

export function parseAntigravityQuota(
  response: unknown,
  observedAt = Date.now(),
): AntigravityQuotaBucket[] {
  const groups = (response as any)?.response?.groups;
  if (!Array.isArray(groups)) return [];
  return groups.flatMap((group: any) =>
    (Array.isArray(group?.buckets) ? group.buckets : []).flatMap(
      (bucket: any): AntigravityQuotaBucket[] => {
        const remaining = bucket?.remainingFraction;
        if (typeof remaining !== "number" || remaining < 0 || remaining > 1)
          return [];
        const resetsAt = Date.parse(bucket.resetTime ?? "");
        return [
          {
            group: String(group.displayName ?? "")
              .split(" ")[0]!
              .toUpperCase(),
            window:
              bucket.window === "weekly"
                ? "WEEK"
                : String(bucket.window ?? "").toUpperCase(),
            usage: {
              usedPercent: (1 - remaining) * 100,
              observedAt,
              ...(Number.isFinite(resetsAt)
                ? { resetsAt: resetsAt / 1000 }
                : {}),
            },
          },
        ];
      },
    ),
  );
}

/** The conversation the user looked at most recently. */
export function latestAntigravityConversation(
  response: unknown,
): string | undefined {
  const summaries = (response as any)?.trajectorySummaries;
  if (!summaries || typeof summaries !== "object") return undefined;
  const seen = (summary: any) =>
    Date.parse(
      summary?.annotations?.lastUserViewTime ?? summary?.lastModifiedTime ?? "",
    ) || 0;
  return Object.entries(summaries).sort(
    ([, left], [, right]) => seen(right) - seen(left),
  )[0]?.[0];
}

export function parseAntigravityContext(
  response: unknown,
  conversationId: string,
  observedAt = Date.now(),
): ContextSnapshot | undefined {
  const turns = (response as any)?.generatorMetadata;
  if (!Array.isArray(turns)) return undefined;
  for (let index = turns.length - 1; index >= 0; index--) {
    const window =
      turns[index]?.chatModel?.chatStartMetadata?.contextWindowMetadata;
    const used = Number(window?.estimatedTokensUsed);
    const max = Number(window?.maxContextTokens);
    if (!Number.isFinite(used) || !Number.isFinite(max) || max <= 0) continue;
    return {
      threadId: conversationId,
      usedTokens: used,
      maxTokens: max,
      remainingPercent: Math.max(
        0,
        Math.min(100, Math.round(100 - (used / max) * 100)),
      ),
      observedAt,
    };
  }
  return undefined;
}

export function parseAntigravityPreset(
  response: unknown,
): AntigravityPreset | undefined {
  const value = String((response as any)?.globalPreset ?? "").slice(
    PRESET_PREFIX.length,
  );
  return (ANTIGRAVITY_PRESETS as readonly string[]).includes(value)
    ? (value as AntigravityPreset)
    : undefined;
}

export function nextAntigravityPreset(
  current: AntigravityPreset,
): AntigravityPreset {
  return ANTIGRAVITY_PRESETS[
    (ANTIGRAVITY_PRESETS.indexOf(current) + 1) % ANTIGRAVITY_PRESETS.length
  ]!;
}

export class AntigravityStore {
  quota: AntigravityQuotaBucket[] = [];
  context: ContextSnapshot | undefined;
  preset: AntigravityPreset | undefined;
  reason: AntigravityReason | undefined = "NOT OPEN";
  #quotaAt = 0;
  #liveAt = 0;
  #refreshing: Promise<void> | undefined;
  readonly #daemon: () => Daemon | undefined;

  constructor(daemon: () => Daemon | undefined = findAntigravityDaemon) {
    this.#daemon = daemon;
  }

  async #call(method: string, body: unknown = {}): Promise<unknown> {
    const daemon = this.#daemon();
    if (!daemon) throw new Error("NOT OPEN");
    const response = await fetch(
      `http://127.0.0.1:${daemon.httpPort}/${SERVICE}/${method}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Connect-Protocol-Version": "1",
          "X-Codeium-Csrf-Token": daemon.csrfToken,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
    if (!response.ok) throw new Error(`${method} returned ${response.status}`);
    return response.json();
  }

  /** Stale-while-revalidate: callers render the cached fields and never wait. */
  refresh(force = false, now = Date.now()): Promise<void> {
    this.#refreshing ??= this.#read(force, now).finally(() => {
      this.#refreshing = undefined;
    });
    return this.#refreshing;
  }

  async #read(force: boolean, now: number): Promise<void> {
    if (!this.#daemon()) {
      this.quota = [];
      this.context = undefined;
      this.preset = undefined;
      this.reason = "NOT OPEN";
      this.#quotaAt = this.#liveAt = 0;
      return;
    }
    try {
      if (force || now - this.#liveAt >= LIVE_CACHE_MS) {
        this.#liveAt = now;
        this.preset = parseAntigravityPreset(
          await this.#call("GetPermissionSettings"),
        );
        const conversation = latestAntigravityConversation(
          await this.#call("GetAllCascadeTrajectories"),
        );
        this.context = conversation
          ? parseAntigravityContext(
              await this.#call("GetCascadeTrajectoryGeneratorMetadata", {
                cascadeId: conversation,
              }),
              conversation,
              now,
            )
          : undefined;
      }
      if (force || now - this.#quotaAt >= QUOTA_CACHE_MS) {
        this.#quotaAt = now;
        this.quota = parseAntigravityQuota(
          await this.#call("RetrieveUserQuotaSummary"),
          now,
        );
      }
      this.reason = undefined;
    } catch (error) {
      this.reason =
        error instanceof Error && error.message === "NOT OPEN"
          ? "NOT OPEN"
          : "UNAVAILABLE";
    }
  }

  /** Apply the next preset and return what the server then reports. */
  async cyclePreset(): Promise<AntigravityPreset> {
    const current = parseAntigravityPreset(
      await this.#call("GetPermissionSettings"),
    );
    if (!current) throw new Error("Antigravity reported no known preset.");
    const wanted = nextAntigravityPreset(current);
    await this.#call("UpdatePermissionSettings", {
      preset: PRESET_PREFIX + wanted,
    });
    const applied = parseAntigravityPreset(
      await this.#call("GetPermissionSettings"),
    );
    this.preset = applied;
    if (applied !== wanted)
      throw new Error(`Antigravity kept ${applied ?? "an unknown preset"}.`);
    return applied;
  }
}

export const antigravityStore = new AntigravityStore();
