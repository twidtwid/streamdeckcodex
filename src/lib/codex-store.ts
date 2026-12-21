import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type {
  AgentSnapshot,
  ContextSnapshot,
  ModelSnapshot,
  ReasoningSnapshot,
  ThreadRecord,
  UsageSnapshot,
} from "../types.js";
import type { SessionSnapshot } from "../types.js";
import { projectSessions } from "./chat-label.js";
import { supportedModelOptions, reasoningForModel } from "./model.js";
import {
  parseRolloutEvents,
  reduceRolloutEvents,
  type RolloutEvent,
} from "./rollout-status.js";
import { readUsageFile, USAGE_FILE } from "./usage-file.js";
import { fetchAccountUsage, parseLatestUsage } from "./usage.js";
import { activeDesktopThreadId } from "./desktop-active.js";
import {
  contextAvailabilityFromLines,
  contextDisplayFromLines,
} from "./context.js";
import {
  availabilityReasonFromError,
  ready,
  unavailable,
  type Availability,
  type AvailabilityReason,
} from "./availability.js";
import {
  cycleLiveApprovalMode,
  readLiveComposerState,
  type CodexApprovalMode,
  type LiveComposerState,
} from "./codex-ui-control.js";

/**
 * One native composer observation per window, whether it succeeded or
 * failed. A failed read that was not rate-limited used to spawn the helper on
 * every 1.25 s tick for as long as Codex stayed in the background.
 */
export const LIVE_COMPOSER_CACHE_MS = 2_500;
/** Cheap SQLite and desktop-log projections are reused within one tick. */
const STORE_CACHE_MS = 700;
/** One bounded `codex app-server` spawn per window for account limits. */
const USAGE_CACHE_MS = 30_000;

export {
  activeDesktopThreadId,
  parseActiveDesktopThreadId,
} from "./desktop-active.js";

interface ThreadRow {
  id: string;
  rollout_path: string;
  cwd: string;
  title: string;
  preview: string;
  recency_at_ms: number;
  reasoning_effort: string | null;
  model: string | null;
  spawn_status: string | null;
}

interface ThreadSchema {
  columns: Set<string>;
  spawnColumns: Set<string>;
}

interface SqliteNamedRow {
  name: string;
}

/** Root user chats use `/root` or leave this unset; nested paths are sub-sessions. */
const ROOT_AGENT_PATH = "/root";

function tableColumns(database: StoreDatabase, table: string): Set<string> {
  return new Set(
    (
      database
        .prepare(`PRAGMA table_info(${table})`)
        .all() as unknown as SqliteNamedRow[]
    )
      .map((column) => column.name)
      .filter(Boolean),
  );
}

function inspectThreadSchema(database: StoreDatabase): ThreadSchema {
  const columns = tableColumns(database, "threads");
  const spawnTable = database
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name = 'thread_spawn_edges'`,
    )
    .get() as SqliteNamedRow | undefined;
  return {
    columns,
    spawnColumns:
      spawnTable?.name === "thread_spawn_edges"
        ? tableColumns(database, "thread_spawn_edges")
        : new Set(),
  };
}

/**
 * Exclude Codex-internal sub-sessions using structured metadata only.
 * Titles are never consulted: a user chat named "Guardian" must remain visible.
 *
 * Signals, each optional and used only when present in this database:
 * - threads.archived = 1
 * - threads.thread_source = 'subagent'
 * - threads.source JSON with a `subagent` property
 * - threads.agent_path set to a non-root path
 * - a row in thread_spawn_edges whose child is this thread
 */
function userFacingThreadPredicate(schema: ThreadSchema): string {
  const clauses: string[] = [];
  if (schema.columns.has("archived")) {
    clauses.push(`t.archived = 0`);
  }
  if (schema.columns.has("thread_source")) {
    clauses.push(`t.thread_source IS NOT 'subagent'`);
  }
  if (schema.columns.has("source")) {
    clauses.push(
      `CASE
         WHEN json_valid(t.source)
         THEN json_extract(t.source, '$.subagent')
       END IS NULL`,
    );
  }
  if (schema.columns.has("agent_path")) {
    clauses.push(
      `(t.agent_path IS NULL OR t.agent_path = '' OR t.agent_path = '${ROOT_AGENT_PATH}')`,
    );
  }
  if (schema.spawnColumns.has("child_thread_id")) {
    clauses.push(
      `NOT EXISTS (
             SELECT 1 FROM thread_spawn_edges child
             WHERE child.child_thread_id = t.id
           )`,
    );
  }
  return clauses.length === 0 ? "" : `AND ${clauses.join("\n           AND ")}`;
}

function threadSelectSql(
  schema: ThreadSchema,
  kind: "recent" | "focused",
): string {
  const spawnStatus =
    schema.spawnColumns.has("status") &&
    schema.spawnColumns.has("child_thread_id")
      ? `(SELECT MAX(child.status) FROM thread_spawn_edges child
               WHERE child.child_thread_id = t.id) AS spawn_status`
      : "NULL AS spawn_status";
  const visibility = userFacingThreadPredicate(schema);
  const recencyFilter =
    kind === "recent"
      ? `AND t.preview <> ''
           AND t.recency_at_ms >= ?`
      : "AND t.id = ?";
  const orderLimit =
    kind === "recent"
      ? `ORDER BY t.recency_at_ms DESC
         LIMIT 12`
      : "LIMIT 1";
  return `SELECT DISTINCT
           t.id, t.rollout_path, t.cwd, t.title, t.preview, t.recency_at_ms,
           t.reasoning_effort, t.model, ${spawnStatus}
         FROM threads t
         WHERE 1 = 1
           ${recencyFilter}
           ${visibility}
         ${orderLimit}`;
}

function expandHome(path: string): string {
  return path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;
}

export function resolveCodexHome(): string {
  const configured = process.env["CODEX_HOME"];
  return resolve(expandHome(configured || join(homedir(), ".codex")));
}

const STATE_SQLITE_NAME = /^state_(\d+)\.sqlite$/;
const DEFAULT_STATE_SQLITE = "state_5.sqlite";

function resolveSqliteInDirectory(directory: string): string {
  const preferred = join(directory, DEFAULT_STATE_SQLITE);
  if (existsSync(preferred)) return preferred;
  try {
    let highest: { name: string; generation: number } | undefined;
    for (const name of readdirSync(directory)) {
      const match = STATE_SQLITE_NAME.exec(name);
      if (!match) continue;
      const generation = Number(match[1]);
      if (!highest || generation > highest.generation) {
        highest = { name, generation };
      }
    }
    if (highest) return join(directory, highest.name);
  } catch {
    // An unreadable directory still resolves to the default filename.
  }
  return preferred;
}

export function resolveStateDatabase(codexHome = resolveCodexHome()): string {
  const explicit = process.env["CODEX_SQLITE_HOME"];
  if (explicit) {
    const expanded = resolve(expandHome(explicit));
    return expanded.endsWith(".sqlite")
      ? expanded
      : resolveSqliteInDirectory(expanded);
  }

  try {
    const config = readFileSync(join(codexHome, "config.toml"), "utf8");
    const match = config.match(/^\s*sqlite_home\s*=\s*["']([^"']+)["']/m);
    if (match?.[1]) {
      return resolveSqliteInDirectory(resolve(expandHome(match[1])));
    }
  } catch {
    // The default location remains authoritative when no readable config exists.
  }
  return resolveSqliteInDirectory(codexHome);
}

export function readFileTail(path: string, maxBytes = 512 * 1024): string {
  let file: number | undefined;
  try {
    file = openSync(path, "r");
    const size = fstatSync(file).size;
    const start = Math.max(0, size - maxBytes);
    const buffer = Buffer.alloc(size - start);
    readSync(file, buffer, 0, buffer.length, start);
    const content = buffer.toString("utf8");
    if (start === 0) return content;
    const firstNewline = content.indexOf("\n");
    return firstNewline < 0 ? "" : content.slice(firstNewline + 1);
  } catch {
    return "";
  } finally {
    if (file !== undefined) closeSync(file);
  }
}

export function readableThreadTitle(
  thread: Pick<ThreadRecord, "title" | "preview">,
): string {
  const candidate = thread.title || thread.preview || "Untitled chat";
  const inputMatch = candidate.match(/<input>([\s\S]*?)<\/input>/i);
  const raw = inputMatch?.[1] ?? candidate;
  const cleaned = raw
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "Untitled chat";
}

export function applyFocusedLiveInput(
  snapshots: AgentSnapshot[],
  focusedThreadId: string | undefined,
  liveInput: LiveComposerState | undefined,
): AgentSnapshot[] {
  if (
    liveInput?.pendingInput !== true ||
    !focusedThreadId ||
    liveInput.conversationId !== focusedThreadId
  )
    return snapshots;
  return snapshots.map((snapshot) =>
    snapshot.id === focusedThreadId
      ? {
          ...snapshot,
          status: "needs-input",
          detail:
            liveInput.inputKind === "approval"
              ? "Approval required"
              : "Needs your input",
        }
      : snapshot,
  );
}

export function supportedReasoningLevels(
  parsed: unknown,
  model?: string,
): string[] {
  return reasoningForModel(parsed, model) ?? [];
}

export type FileIdentity = {
  dev?: number;
  ino?: number;
  size: number;
  mtimeMs: number;
};

export function observeFile(path: string): FileIdentity | undefined {
  try {
    const stat = statSync(path);
    return {
      ...(Number.isFinite(stat.dev) ? { dev: stat.dev } : {}),
      ...(Number.isFinite(stat.ino) ? { ino: stat.ino } : {}),
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    };
  } catch {
    return undefined;
  }
}

function sameFile(
  left: FileIdentity | undefined,
  right: FileIdentity | undefined,
): boolean {
  return (
    left !== undefined &&
    right !== undefined &&
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs &&
    left.dev === right.dev &&
    left.ino === right.ino
  );
}

interface StoreStatement {
  all: (...params: SQLInputValue[]) => unknown;
  get: (...params: SQLInputValue[]) => unknown;
}

interface StoreDatabase {
  prepare(sql: string): StoreStatement;
  exec(sql: string): void;
  close(): void;
}

const UNAVAILABLE_STORE_DATABASE: StoreDatabase = {
  prepare() {
    return { all: () => [], get: () => undefined };
  },
  exec() {},
  close() {},
};

const EMPTY_THREAD_SCHEMA: ThreadSchema = {
  columns: new Set(),
  spawnColumns: new Set(),
};

function guardedStoreDatabase(
  database: DatabaseSync,
  onFailure: (error: unknown) => void,
): StoreDatabase {
  const statement = (sql: string): StoreStatement => {
    try {
      const prepared = database.prepare(sql);
      return {
        all: (...params: SQLInputValue[]) => {
          try {
            return prepared.all(...params);
          } catch (error) {
            onFailure(error);
            return [];
          }
        },
        get: (...params: SQLInputValue[]) => {
          try {
            return prepared.get(...params);
          } catch (error) {
            onFailure(error);
            return undefined;
          }
        },
      };
    } catch (error) {
      onFailure(error);
      return { all: () => [], get: () => undefined };
    }
  };
  return {
    prepare: statement,
    exec(sql: string) {
      try {
        database.exec(sql);
      } catch (error) {
        onFailure(error);
      }
    },
    close() {
      database.close();
    },
  };
}

export class CodexStore {
  readonly codexHome: string;
  readonly databasePath: string;
  readonly #acknowledged = new Map<string, number>();
  #database: StoreDatabase | undefined;
  #databaseUnavailableReason: AvailabilityReason | undefined;
  #cache: { at: number; snapshots: AgentSnapshot[] } | undefined;
  #usageCache:
    | { at: number; snapshot?: UsageSnapshot; reason?: AvailabilityReason }
    | undefined;
  /** One warning per reason per outage. Bounded by the reason union. */
  readonly #usageFailures = new Set<AvailabilityReason>();
  #usagePromise: Promise<UsageSnapshot | undefined> | undefined;
  readonly #usageFile: string | undefined;
  #agentActive = false;
  readonly #usageFetcher: () => Promise<UsageSnapshot>;
  #contextCache:
    | {
        at: number;
        threadId?: string;
        availability: Availability<ContextSnapshot>;
      }
    | undefined;
  readonly #activeThreadId: () => string | undefined;
  readonly #liveComposerReader: (
    threadId: string,
  ) => Promise<LiveComposerState | undefined>;
  readonly #approvalCycler: (threadId: string) => Promise<LiveComposerState>;
  #liveComposerCache:
    | {
        at: number;
        state: LiveComposerState;
      }
    | undefined;
  #liveComposerPromise: Promise<void> | undefined;
  #liveComposerFollowup = false;
  /** The last completed observation, successful or not, and its thread. */
  #lastComposerRead: { at: number; threadId: string | undefined } | undefined;
  #liveComposerGeneration = 0;
  #liveComposerMutating = false;
  #liveComposerUnavailable = false;
  #liveComposerUnavailableReason: AvailabilityReason = "not-exposed";
  #activeDesktopCache: { at: number; threadId: string | undefined } | undefined;
  #focusedProjectionCache:
    { at: number; threadId: string; snapshot?: AgentSnapshot } | undefined;
  readonly #fileObserver: (path: string) => FileIdentity | undefined;
  readonly #rolloutReader: (path: string) => string;
  readonly #rolloutParser: (content: string) => RolloutEvent[];
  readonly #modelReader: ((path: string) => string) | undefined;
  #rolloutCache = new Map<
    string,
    { identity: FileIdentity; tail: string; events: RolloutEvent[] }
  >();
  #recentRolloutPaths = new Set<string>();
  #focusedRolloutPath: string | undefined;
  #modelCache: { identity: FileIdentity; parsed: unknown } | undefined;
  #threadSchema: ThreadSchema | undefined;

  constructor(
    options: {
      codexHome?: string;
      databasePath?: string;
      activeThreadId?: () => string | undefined;
      liveComposerReader?: (
        threadId: string,
      ) => Promise<LiveComposerState | undefined>;
      approvalCycler?: (threadId: string) => Promise<LiveComposerState>;
      fileObserver?: (path: string) => FileIdentity | undefined;
      rolloutReader?: (path: string) => string;
      rolloutParser?: (content: string) => RolloutEvent[];
      modelReader?: (path: string) => string;
      usageFile?: string;
      usageFetcher?: () => Promise<UsageSnapshot>;
    } = {},
  ) {
    this.#usageFile =
      options.usageFile ??
      (process.platform === "darwin" &&
      !options.usageFetcher &&
      !options.codexHome &&
      !process.env.CODEX_HOME
        ? USAGE_FILE
        : undefined);
    this.#usageFetcher = options.usageFetcher ?? fetchAccountUsage;
    this.codexHome = options.codexHome ?? resolveCodexHome();
    this.databasePath =
      options.databasePath ?? resolveStateDatabase(this.codexHome);
    this.#activeThreadId = options.activeThreadId ?? activeDesktopThreadId;
    this.#liveComposerReader =
      options.liveComposerReader ?? readLiveComposerState;
    this.#approvalCycler = options.approvalCycler ?? cycleLiveApprovalMode;
    this.#fileObserver = options.fileObserver ?? observeFile;
    this.#rolloutReader = options.rolloutReader ?? readFileTail;
    this.#rolloutParser = options.rolloutParser ?? parseRolloutEvents;
    this.#modelReader = options.modelReader;
  }

  close(): void {
    this.#database?.close();
    this.#database = undefined;
    this.#databaseUnavailableReason = undefined;
    this.#threadSchema = undefined;
  }

  /**
   * Cheap local SQLite readability. Failures are `unsupported-schema` so
   * Health and doctor can render the existing UNSUPPORTED label.
   */
  storeAvailability(): Availability<string> {
    this.#probeDatabase();
    return this.#databaseUnavailableReason
      ? unavailable(this.#databaseUnavailableReason)
      : ready("readable");
  }

  acknowledge(threadId: string, at = Date.now()): void {
    this.#acknowledged.set(threadId, at);
    this.#cache = undefined;
    this.#focusedProjectionCache = undefined;
  }

  #projectThreadRow(row: ThreadRow, now: number): AgentSnapshot {
    const record: ThreadRecord = {
      id: row.id,
      rolloutPath: row.rollout_path,
      cwd: row.cwd,
      title: row.title,
      preview: row.preview,
      recencyAtMs: row.recency_at_ms,
      ...(row.reasoning_effort
        ? { reasoningEffort: row.reasoning_effort }
        : {}),
      ...(row.model ? { model: row.model } : {}),
      ...(row.spawn_status ? { spawnStatus: row.spawn_status } : {}),
    };
    const acknowledgedAt = this.#acknowledged.get(record.id);
    const rollout = reduceRolloutEvents(
      this.#rolloutEvents(record.rolloutPath),
      {
        now,
        ...(acknowledgedAt === undefined ? {} : { acknowledgedAt }),
      },
    );
    if (
      record.spawnStatus === "running" &&
      (rollout.status === "idle" || rollout.status === "unread")
    ) {
      rollout.status = "running";
      rollout.detail = "Running";
    }
    if (record.spawnStatus === "errored") {
      rollout.status = "error";
      rollout.detail = "Error";
    }
    return { ...record, ...rollout, displayTitle: readableThreadTitle(record) };
  }

  /**
   * One bounded tail read per rollout file version. Status reduction and
   * context both consume it, so the focused rollout is read once per tick.
   */
  #rolloutEntry(path: string): { tail: string; events: RolloutEvent[] } {
    const canonicalPath = resolve(path);
    const identity = this.#fileObserver(canonicalPath);
    const cached = this.#rolloutCache.get(canonicalPath);
    if (cached && sameFile(cached.identity, identity)) return cached;
    const tail = this.#rolloutReader(canonicalPath);
    const events = this.#rolloutParser(tail);
    // The reader reports a failed read as an empty tail. Never pin that for a
    // file the stat says has content, or a transient error would stick until
    // the file changed.
    if (identity && (tail !== "" || identity.size === 0))
      this.#rolloutCache.set(canonicalPath, { identity, tail, events });
    else this.#rolloutCache.delete(canonicalPath);
    return { tail, events };
  }

  #rolloutEvents(path: string): RolloutEvent[] {
    return this.#rolloutEntry(path).events;
  }

  #rolloutTail(path: string): string {
    return this.#rolloutEntry(path).tail;
  }

  #retainRolloutCache(): void {
    const retained = new Set(this.#recentRolloutPaths);
    if (this.#focusedRolloutPath) retained.add(this.#focusedRolloutPath);
    for (const path of this.#rolloutCache.keys()) {
      if (!retained.has(path)) this.#rolloutCache.delete(path);
    }
  }

  recentThreads(
    limit = 8,
    maxAgeMs = 14 * 24 * 60 * 60 * 1000,
  ): AgentSnapshot[] {
    const now = Date.now();
    if (this.#cache && now - this.#cache.at < STORE_CACHE_MS) {
      return this.#cache.snapshots.slice(0, limit);
    }

    const database = this.#open();
    const cutoff = now - maxAgeMs;
    const rows = database
      .prepare(threadSelectSql(this.#schema(), "recent"))
      .all(cutoff) as unknown as ThreadRow[];

    const persistedSnapshots = rows.map((row) =>
      this.#projectThreadRow(row, now),
    );
    this.#recentRolloutPaths = new Set(
      rows.map((row) => resolve(row.rollout_path)),
    );
    this.#retainRolloutCache();

    const snapshots = applyFocusedLiveInput(
      persistedSnapshots,
      this.#focusedThreadId(now),
      this.#freshLiveComposer(now),
    );
    this.#cache = { at: now, snapshots };
    return snapshots.slice(0, Math.min(limit, 12));
  }

  latestThread(): AgentSnapshot | undefined {
    return this.recentThreads(1)[0];
  }

  /** Desktop routes can be live even without a local SQLite row. Only use
   * this ID for operations that independently verify the focused native UI. */
  desktopThreadId(): string | undefined {
    return this.#focusedThreadId(Date.now());
  }

  focusedThread(): AgentSnapshot | undefined {
    const now = Date.now();
    const activeId = this.#focusedThreadId(now);
    if (!activeId) return undefined;
    if (
      this.#focusedProjectionCache &&
      this.#focusedProjectionCache.threadId === activeId &&
      now - this.#focusedProjectionCache.at < STORE_CACHE_MS
    ) {
      return this.#focusedProjectionCache.snapshot;
    }
    const row = this.#open()
      .prepare(threadSelectSql(this.#schema(), "focused"))
      .get(activeId) as unknown as ThreadRow | undefined;
    const persisted = row ? this.#projectThreadRow(row, now) : undefined;
    const snapshot = persisted
      ? applyFocusedLiveInput(
          [persisted],
          activeId,
          this.#freshLiveComposer(now),
        )[0]
      : undefined;
    this.#focusedProjectionCache = {
      at: now,
      threadId: activeId,
      ...(snapshot ? { snapshot } : {}),
    };
    this.#focusedRolloutPath = row ? resolve(row.rollout_path) : undefined;
    this.#retainRolloutCache();
    return snapshot;
  }

  liveComposerState(): LiveComposerState | undefined {
    return this.#liveComposerUnavailable
      ? undefined
      : this.#liveComposerCache?.state;
  }

  #freshLiveComposer(now: number): LiveComposerState | undefined {
    return this.#liveComposerCache &&
      now - this.#liveComposerCache.at < LIVE_COMPOSER_CACHE_MS
      ? this.#liveComposerCache.state
      : undefined;
  }

  liveComposerAvailability(): Availability<LiveComposerState> {
    const now = Date.now();
    const id = this.#focusedThreadId(now);
    if (!id) return unavailable("no-focus", now);
    const state = this.liveComposerState();
    return state && state.conversationId === id
      ? ready(state, now)
      : unavailable(this.#liveComposerUnavailableReason, now);
  }

  permissionAvailability(): Availability<CodexApprovalMode | "cycle"> {
    const now = Date.now();
    const composer = this.liveComposerAvailability();
    if (composer.state === "unavailable") return composer;
    return composer.value.approvalMode
      ? ready(composer.value.approvalMode, now)
      : composer.value.approvalMenuOnly
        ? ready("cycle", now)
        : unavailable("not-exposed", now);
  }

  async refreshLiveComposer(force = false): Promise<void> {
    if (this.#liveComposerPromise) {
      if (force) this.#liveComposerFollowup = true;
      return this.#liveComposerPromise;
    }
    // The cheap projection decides whether an observation is due; a real
    // read below still resolves the focused thread fresh.
    const now = Date.now();
    const threadId = this.#focusedThreadId(now);
    if (!threadId) {
      this.#liveComposerUnavailable = true;
      this.#liveComposerUnavailableReason = "no-focus";
      return;
    }
    const last = this.#lastComposerRead;
    if (
      !force &&
      last &&
      now - last.at < LIVE_COMPOSER_CACHE_MS &&
      last.threadId === threadId
    )
      return;
    const readOnce = async (): Promise<void> => {
      const generation = this.#liveComposerGeneration;
      const requestedThreadId = this.#resolveFocusedThreadId();
      if (!requestedThreadId) {
        this.#liveComposerUnavailable = true;
        this.#liveComposerUnavailableReason = "no-focus";
        this.#lastComposerRead = { at: Date.now(), threadId: undefined };
        return;
      }
      let state: LiveComposerState | undefined;
      try {
        state = await this.#liveComposerReader(requestedThreadId);
      } catch (error) {
        this.#liveComposerUnavailable = true;
        this.#liveComposerUnavailableReason =
          availabilityReasonFromError(error);
        throw error;
      } finally {
        // A failed observation counts toward the cadence too; without this
        // the helper is respawned every tick while Codex is unreachable. An
        // observation a user press superseded is discarded and must not
        // re-arm the cadence that press just cleared.
        if (generation === this.#liveComposerGeneration) {
          this.#lastComposerRead = {
            at: Date.now(),
            threadId: requestedThreadId,
          };
        }
      }
      if (
        generation === this.#liveComposerGeneration &&
        !this.#liveComposerMutating
      ) {
        if (state && state.conversationId === requestedThreadId) {
          this.#setLiveComposer(state);
        } else {
          // Keep a confirmed snapshot for projection/race protection, but
          // expose this failed observation as Unknown to live controls.
          this.#liveComposerUnavailable = true;
          this.#liveComposerUnavailableReason = state
            ? "target-mismatch"
            : "not-exposed";
        }
      }
    };
    const promise = (async () => {
      do {
        this.#liveComposerFollowup = false;
        await readOnce();
      } while (this.#liveComposerFollowup);
    })().finally(() => {
      if (this.#liveComposerPromise === promise) {
        this.#liveComposerPromise = undefined;
      }
    });
    this.#liveComposerPromise = promise;
    return promise;
  }

  async cycleLiveComposerApprovalMode(): Promise<CodexApprovalMode> {
    const threadId = this.#resolveFocusedThreadId();
    if (!threadId) throw new Error("No focused Codex task is available.");
    const generation = ++this.#liveComposerGeneration;
    this.#liveComposerMutating = true;
    try {
      const cycle = await this.#approvalCycler(threadId);
      if (
        !cycle.approvalMode ||
        cycle.conversationId !== threadId ||
        !cycle.rendererWindowId
      ) {
        throw new Error(
          "The permission change did not confirm its focused task.",
        );
      }
      if (this.#resolveFocusedThreadId() !== threadId) {
        throw new Error(
          "The focused Codex task changed during the permission update.",
        );
      }
      const postRead = await this.#liveComposerReader(threadId);
      if (
        !postRead ||
        postRead.conversationId !== threadId ||
        postRead.conversationId !== cycle.conversationId ||
        postRead.rendererWindowId !== cycle.rendererWindowId ||
        // Compact mode was verified by re-opening the menu in the native
        // transaction. Passive reads expose only the button on that same task.
        (postRead.approvalMode !== cycle.approvalMode &&
          !(
            cycle.approvalMenuOnly &&
            postRead.approvalMenuOnly &&
            !postRead.approvalMode
          )) ||
        this.#resolveFocusedThreadId() !== threadId ||
        generation !== this.#liveComposerGeneration
      ) {
        throw new Error(
          "The permission update could not be verified in the focused composer.",
        );
      }
      this.#setLiveComposer(postRead);
      return cycle.approvalMode;
    } catch (error) {
      this.#liveComposerCache = undefined;
      // A failed user press must not be rate-limited: the next tick
      // re-observes immediately.
      this.#lastComposerRead = undefined;
      this.#liveComposerUnavailable = true;
      this.#liveComposerUnavailableReason = availabilityReasonFromError(error);
      this.#cache = undefined;
      this.#focusedProjectionCache = undefined;
      throw error;
    } finally {
      this.#liveComposerMutating = false;
    }
  }

  #setLiveComposer(state: LiveComposerState): void {
    const now = Date.now();
    this.#liveComposerCache = { at: now, state };
    this.#lastComposerRead = { at: now, threadId: state.conversationId };
    this.#liveComposerUnavailable = false;
    this.#liveComposerUnavailableReason = "not-exposed";
    this.#cache = undefined;
    this.#focusedProjectionCache = undefined;
  }

  #resolveFocusedThreadId(): string | undefined {
    const threadId = this.#activeThreadId();
    this.#activeDesktopCache = { at: Date.now(), threadId };
    return threadId;
  }

  #focusedThreadId(now: number): string | undefined {
    if (
      !this.#activeDesktopCache ||
      now - this.#activeDesktopCache.at >= STORE_CACHE_MS
    ) {
      this.#activeDesktopCache = {
        at: now,
        threadId: this.#activeThreadId(),
      };
    }
    const threadId = this.#activeDesktopCache.threadId;
    if (!threadId) {
      this.#focusedProjectionCache = undefined;
      this.#focusedRolloutPath = undefined;
      this.#retainRolloutCache();
    }
    return threadId;
  }

  sessions(limit = 8): SessionSnapshot[] {
    const threads = this.recentThreads(limit);
    const activeId = this.focusedThread()?.id;
    return projectSessions(threads, activeId);
  }

  contextAvailability(): Availability<ContextSnapshot> {
    const now = Date.now();
    const id = this.#focusedThreadId(now);
    if (!id) return unavailable("no-focus", now);
    const thread = this.focusedThread();
    if (
      thread?.id === id &&
      (this.#contextCache?.threadId !== id ||
        now - this.#contextCache.at >= 1_000)
    ) {
      this.#contextCache = {
        at: now,
        threadId: id,
        availability: contextAvailabilityFromLines(
          this.#rolloutTail(thread.rolloutPath),
          id,
          now,
        ),
      };
    }
    const rollout =
      thread?.id === id && this.#contextCache?.threadId === id
        ? this.#contextCache.availability
        : undefined;
    if (rollout?.state === "ready") return rollout;

    // A live percentage is preferable to stale or absent local token counts.
    const meter = this.#liveComposerCache;
    if (
      !this.#liveComposerUnavailable &&
      meter &&
      now - meter.at < LIVE_COMPOSER_CACHE_MS &&
      meter.state.conversationId === id &&
      meter.state.contextUsedPercent !== undefined
    ) {
      return ready(
        {
          threadId: id,
          remainingPercent: Math.round(100 - meter.state.contextUsedPercent),
          observedAt: meter.at,
        },
        meter.at,
      );
    }
    return rollout ?? unavailable("not-exposed", now);
  }

  contextSnapshot(): ContextSnapshot | undefined {
    const availability = this.contextAvailability();
    if (availability.state === "ready") return availability.value;
    if (availability.reason !== "stale") return undefined;
    const thread = this.focusedThread();
    return thread
      ? contextDisplayFromLines(
          this.#rolloutTail(thread.rolloutPath),
          thread.id,
        )
      : undefined;
  }

  reasoningSnapshot(): ReasoningSnapshot {
    // Picker state is displayed only for the task that is actually focused.
    // A selected/recent task is useful navigation context, never mutation
    // identity.
    const thread = this.focusedThread();
    const levels = reasoningForModel(this.#modelCatalog(), thread?.model);
    return {
      current: levels?.length ? thread?.reasoningEffort || "medium" : "",
      levels: levels ?? [],
      ...(levels?.length === 0 ? { modelDefault: true as const } : {}),
      ...(thread?.id ? { threadId: thread.id } : {}),
      ...(thread?.model ? { model: thread.model } : {}),
    };
  }

  reasoningAvailability(): Availability<ReasoningSnapshot> {
    const snapshot = this.reasoningSnapshot();
    if (!snapshot.threadId) return unavailable("no-focus");
    if (!snapshot.modelDefault && !snapshot.levels.length)
      return unavailable("not-exposed");
    return ready(snapshot);
  }

  modelSnapshot(): ModelSnapshot {
    const thread = this.focusedThread();
    const current = thread?.model ?? "";
    try {
      const options = supportedModelOptions(this.#modelCatalog());
      return {
        current,
        options,
        ...(thread?.id ? { threadId: thread.id } : {}),
      };
    } catch {
      // An empty selector is safer than dispatching a stale hard-coded index.
      return {
        current,
        options: [],
        ...(thread?.id ? { threadId: thread.id } : {}),
      };
    }
  }

  modelAvailability(): Availability<ModelSnapshot> {
    const snapshot = this.modelSnapshot();
    if (!snapshot.threadId) return unavailable("no-focus");
    if (snapshot.options.length === 0) return unavailable("unsupported-schema");
    return ready(snapshot);
  }

  #modelCatalog(): unknown {
    const path = join(this.codexHome, "models_cache.json");
    const identity = this.#fileObserver(path);
    if (this.#modelCache && sameFile(this.#modelCache.identity, identity)) {
      return this.#modelCache.parsed;
    }
    try {
      const content = this.#modelReader
        ? this.#modelReader(path)
        : readFileSync(join(this.codexHome, "models_cache.json"), "utf8");
      const parsed = JSON.parse(content) as unknown;
      if (identity) this.#modelCache = { identity, parsed };
      else this.#modelCache = undefined;
      return parsed;
    } catch {
      if (identity) this.#modelCache = { identity, parsed: undefined };
      else this.#modelCache = undefined;
      return undefined;
    }
  }

  invalidate(): void {
    this.#cache = undefined;
    this.#focusedProjectionCache = undefined;
  }

  /**
   * Refresh account usage at most once per window. Never rejects: a failed
   * fetch and a failed rollout fallback both record a structured reason so
   * the tick can kick this without awaiting it.
   */
  async usageSnapshot(
    warn?: (message: string) => void,
    info?: (message: string) => void,
  ): Promise<UsageSnapshot | undefined> {
    const now = Date.now();
    if (this.#usagePromise) return this.#usagePromise;
    const external = this.#usageFile && readUsageFile(this.#usageFile, now);
    if (external) {
      this.#usageFailures.clear();
      this.#usageCache = { at: now, snapshot: external };
      if (!this.#agentActive)
        info?.("Codex usage ready from LaunchAgent snapshot");
      this.#agentActive = true;
      return external;
    }
    if (
      !this.#agentActive &&
      this.#usageCache &&
      now - this.#usageCache.at < USAGE_CACHE_MS
    ) {
      return this.#usageCache.snapshot;
    }
    this.#agentActive = false;

    this.#usagePromise = (async () => {
      let snapshot: UsageSnapshot | undefined;
      let reason: AvailabilityReason | undefined;
      try {
        snapshot = await this.#usageFetcher();
        this.#usageFailures.clear();
      } catch (error) {
        reason = availabilityReasonFromError(error);
        // RPC messages can include private server output and vary per call
        // (timings, PIDs). Key on the category only, so an outage warns once.
        if (warn && !this.#usageFailures.has(reason)) {
          this.#usageFailures.add(reason);
          warn("Codex account usage refresh failed (" + reason + ")");
        }
        try {
          snapshot = this.recentThreads(12)
            .map((thread) =>
              parseLatestUsage(this.#rolloutTail(thread.rolloutPath)),
            )
            .filter((usage): usage is UsageSnapshot => usage !== undefined)
            .sort((left, right) => right.observedAt - left.observedAt)[0];
        } catch {
          // The fetch reason is the useful one; a fallback failure adds nothing.
        }
      }
      if (reason) {
        const previous = this.#usageCache?.snapshot;
        if (
          previous &&
          (!snapshot || previous.observedAt >= snapshot.observedAt)
        )
          snapshot = previous;
        if (snapshot) snapshot = { ...snapshot, cached: true };
      }
      this.#usageCache = {
        at: Date.now(),
        ...(snapshot ? { snapshot } : {}),
        ...(reason ? { reason } : {}),
      };
      return snapshot;
    })().finally(() => {
      this.#usagePromise = undefined;
    });
    return this.#usagePromise;
  }

  /**
   * The last successful fetch within the current window, served synchronously
   * while a refresh is in flight. A failed refresh retains the last known
   * account value for the dedicated capacity key; health still records the
   * structured failure reason.
   */
  usageSnapshotCached(): UsageSnapshot | undefined {
    return this.#usageCache?.snapshot;
  }

  usageAvailabilityCached(): Availability<UsageSnapshot> {
    const snapshot = this.#usageCache?.snapshot;
    return snapshot && !this.#usageCache?.reason
      ? ready(snapshot, snapshot.observedAt)
      : unavailable(
          this.#usageCache?.reason ?? "not-exposed",
          this.#usageCache?.at,
        );
  }

  #schema(): ThreadSchema {
    this.#open();
    return this.#threadSchema ?? EMPTY_THREAD_SCHEMA;
  }

  #markDatabaseUnavailable(): void {
    this.#databaseUnavailableReason = "unsupported-schema";
    this.#threadSchema = undefined;
    const database = this.#database;
    this.#database = undefined;
    try {
      database?.close();
    } catch {
      // Closing a failed handle must not hide the original unavailability.
    }
  }

  #probeDatabase(): void {
    const database = this.#open();
    if (this.#databaseUnavailableReason) return;
    database.prepare(threadSelectSql(this.#schema(), "recent")).all(0);
  }

  #open(): StoreDatabase {
    if (this.#database) return this.#database;
    if (!existsSync(this.databasePath)) {
      this.#markDatabaseUnavailable();
      return UNAVAILABLE_STORE_DATABASE;
    }
    try {
      const database = new DatabaseSync(this.databasePath, {
        readOnly: true,
        timeout: 1000,
      });
      try {
        database.exec("PRAGMA query_only = ON");
        const guarded = guardedStoreDatabase(database, () => {
          this.#markDatabaseUnavailable();
        });
        this.#database = guarded;
        this.#databaseUnavailableReason = undefined;
        const schema = inspectThreadSchema(guarded);
        if (this.#databaseUnavailableReason) {
          return UNAVAILABLE_STORE_DATABASE;
        }
        this.#threadSchema = schema;
        return guarded;
      } catch (error) {
        try {
          database.close();
        } catch {
          // Prefer the original open/exec failure.
        }
        throw error;
      }
    } catch {
      this.#markDatabaseUnavailable();
      return UNAVAILABLE_STORE_DATABASE;
    }
  }
}

export const codexStore = new CodexStore();
