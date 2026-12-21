import { closeSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const CODEX_THREAD_ID =
  "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const DESKTOP_ROUTE = new RegExp(
  `^/(?:local/|c/(?:local-chatgpt%3A)?)(${CODEX_THREAD_ID})$`,
  "i",
);
const DESKTOP_LOG_SCAN_CHUNK_BYTES = 1024 * 1024;
const DESKTOP_LOG_SCAN_LIMIT_BYTES = 128 * 1024 * 1024;
const DESKTOP_LOG_LINE_OVERLAP_BYTES = 8 * 1024;

interface DesktopLogCursor {
  size: number;
  witness?: DesktopActivityWitness;
}

export interface DesktopActivityWitness {
  conversationId: string;
  rendererWindowId: string;
  /** Byte offset immediately after the activity event in its log fragment. */
  cursor: number;
  observedAt: number;
}

const desktopLogCursors = new Map<string, DesktopLogCursor>();
const OWNER_SYNC =
  "[electron-message-handler] IAB_LIFECYCLE received browser sidebar owner sync ";
const HOST_ACTIVITY =
  "[host-app-server-manager] thread_stream_view_activity_changed ";
const hostActivityCache = new Map<
  string,
  { signature: string; events: string }
>();

interface HostViewActivity {
  launchedAt: number;
  threadId?: string;
}

export function parseDesktopRoute(text: string): {
  observed: boolean;
  threadId?: string;
} {
  const owners = new Set<string>();
  let observed = false,
    malformed = false;
  let threadId: string | undefined;
  for (const line of text.split("\n")) {
    if (!line.includes(OWNER_SYNC)) continue;
    observed = true;
    threadId = undefined;
    const fields = new Map<string, string>();
    for (const field of line.split(" ")) {
      const split = field.indexOf("=");
      if (split < 0) continue;
      const key = field.slice(0, split);
      if (fields.has(key)) malformed = true;
      fields.set(key, field.slice(split + 1));
    }
    const window = fields.get("windowId"),
      renderer = fields.get("originWebContentsId");
    if (
      !window ||
      !renderer ||
      !/^[1-9][0-9]*$/.test(window) ||
      !/^[1-9][0-9]*$/.test(renderer)
    ) {
      malformed = true;
      continue;
    }
    owners.add(`${window}:${renderer}`);
    const id = fields
      .get("ownerRoutePath")
      ?.match(DESKTOP_ROUTE)?.[1]
      ?.toLowerCase();
    const conversation = fields.get("conversationId");
    if (
      id &&
      (conversation?.toLowerCase() === id ||
        new RegExp(`^client-new-thread:${CODEX_THREAD_ID}$`, "i").test(
          conversation ?? "",
        ))
    )
      threadId = id;
  }
  return {
    observed,
    ...(!malformed && owners.size === 1 && threadId ? { threadId } : {}),
  };
}

/** Discovery only. Native code separately proves the live process, one content
 * window, one composer, complete log provenance and unchanged view history. */
export function parseHostViewActivity(
  text: string,
): HostViewActivity | undefined {
  const lines = text.split("\n");
  const startup = lines
    .slice(0, 40)
    .find((line) => line.includes(" info Launching app "));
  if (!text.endsWith("\n")) return undefined;
  // A renderer route is self-contained after UTC rotation. A retained stream
  // needs the startup history to prove that it is the only active one.
  const first = startup ?? lines.find((line) => line.includes(OWNER_SYNC));
  if (!first) return undefined;
  const launchedAt = Date.parse(first.split(" ")[0]!);
  if (!Number.isFinite(launchedAt)) return undefined;
  const active = new Set<string>();
  let observed = false;
  for (const line of lines) {
    if (!line.includes(HOST_ACTIVITY) || line.includes("rendererWindow"))
      continue;
    observed = true;
    const id = line
      .match(
        new RegExp(`(?:^| )conversationId=(${CODEX_THREAD_ID})(?: |$)`, "i"),
      )?.[1]
      ?.toLowerCase();
    const state = line.match(/(?:^| )active=(true|false)(?: |$)/)?.[1];
    if (!id || !state) return { launchedAt };
    if (state === "true") active.add(id);
    else active.delete(id);
  }
  const route = parseDesktopRoute(text);
  if (route.observed)
    return {
      launchedAt,
      ...(route.threadId ? { threadId: route.threadId } : {}),
    };
  if (!observed) return undefined;
  const threadId = active.size === 1 ? [...active][0] : undefined;
  return { launchedAt, ...(threadId ? { threadId } : {}) };
}

// Keep only evidence, never multi-megabyte diagnostic text. Each daily
// fragment invalidates independently when appended, replaced or truncated.
function hostActivityInLog(
  path: string,
  signature: string,
  size: number,
): string | undefined {
  if (size === 0) return "";
  const cached = hostActivityCache.get(path);
  if (cached?.signature === signature) return cached.events;
  const text = readLogRange(path, 0, size);
  if (!text.endsWith("\n")) return undefined;
  const events = text
    .split("\n")
    .filter(
      (line, index) =>
        (index < 40 && line.includes(" info Launching app ")) ||
        line.includes(OWNER_SYNC) ||
        line.includes(HOST_ACTIVITY),
    )
    .map((line) => line + "\n")
    .join("");
  hostActivityCache.set(path, { signature, events });
  return events;
}

export function parseActiveDesktopThreadId(
  desktopLogTail: string,
): string | undefined {
  return parseActiveDesktopWitness(desktopLogTail)?.conversationId;
}

/**
 * Return only a primary, focused activity event.  `cursor` is intentionally
 * relative to the supplied fragment so callers can require a fresh event
 * after their own saved file cursor rather than accepting cached focus state.
 */
export function parseActiveDesktopWitness(
  desktopLogTail: string,
  observedAt = Date.now(),
): DesktopActivityWitness | undefined {
  const lines = desktopLogTail.split("\n");
  let cursor = desktopLogTail.length;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index] ?? "";
    if (
      !line.includes("thread_stream_view_activity_changed") ||
      !line.includes("active=true") ||
      !line.includes("rendererWindowAppearance=primary") ||
      !line.includes("rendererWindowFocused=true")
    ) {
      continue;
    }
    const conversation = line.match(
      new RegExp(`conversationId=(${CODEX_THREAD_ID})`, "i"),
    );
    const renderer = line.match(/rendererWindowId=([^\s]+)/i);
    if (conversation?.[1] && renderer?.[1]) {
      const timestamp = line.match(
        /(?:^|\s)(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)(?:\s|$)/,
      )?.[1];
      const parsedTimestamp = timestamp ? Date.parse(timestamp) : Number.NaN;
      return {
        conversationId: conversation[1],
        rendererWindowId: renderer[1],
        cursor,
        observedAt: Number.isFinite(parsedTimestamp)
          ? parsedTimestamp
          : observedAt,
      };
    }
    cursor -= line.length + 1;
  }
  return undefined;
}

function readLogRange(path: string, start: number, end: number): string {
  let file: number | undefined;
  try {
    file = openSync(path, "r");
    const length = Math.max(0, end - start);
    const buffer = Buffer.alloc(length);
    if (readSync(file, buffer, 0, length, start) !== length) return "";
    return buffer.toString("utf8");
  } catch {
    return "";
  } finally {
    if (file !== undefined) closeSync(file);
  }
}

/**
 * Resolve the last focused task without assuming it lives in the final few
 * megabytes of a busy desktop log. Codex can append many megabytes of unrelated
 * diagnostics after the last task switch, which made a fixed tail silently
 * fall back to a stale log from the prior day.
 *
 * The first read walks backwards in bounded chunks. Later reads examine only
 * newly appended bytes and retain the last verified task when no switch event
 * was emitted.
 */
function latestDesktopWitnessInLog(
  path: string,
): DesktopActivityWitness | undefined {
  let size: number;
  let modifiedAt: number;
  try {
    const stat = statSync(path);
    size = stat.size;
    modifiedAt = stat.mtimeMs;
  } catch {
    desktopLogCursors.delete(path);
    return undefined;
  }

  const cached = desktopLogCursors.get(path);
  if (cached && size >= cached.size) {
    if (size === cached.size) return cached.witness;
    const start = Math.max(0, cached.size - DESKTOP_LOG_LINE_OVERLAP_BYTES);
    const appended = readLogRange(path, start, size);
    const updated = parseActiveDesktopWitness(appended, modifiedAt);
    const cursor = {
      size,
      ...((updated ?? cached.witness)
        ? { witness: updated ?? cached.witness }
        : {}),
    };
    desktopLogCursors.set(path, cursor);
    return cursor.witness;
  }

  const minimumOffset = Math.max(0, size - DESKTOP_LOG_SCAN_LIMIT_BYTES);
  let end = size;
  while (end > minimumOffset) {
    const start = Math.max(minimumOffset, end - DESKTOP_LOG_SCAN_CHUNK_BYTES);
    const windowStart = Math.max(
      minimumOffset,
      start - DESKTOP_LOG_LINE_OVERLAP_BYTES,
    );
    const witness = parseActiveDesktopWitness(
      readLogRange(path, windowStart, end),
      modifiedAt,
    );
    if (witness) {
      desktopLogCursors.set(path, { size, witness });
      return witness;
    }
    end = start;
  }
  desktopLogCursors.set(path, { size });
  return undefined;
}

function utcLogDateParts(date: Date): string[] {
  return [
    String(date.getUTCFullYear()),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ];
}

export function activeDesktopThreadId(
  logRoot = join(homedir(), "Library", "Logs", "com.openai.codex"),
  now = new Date(),
): string | undefined {
  const dates = [now, new Date(now.getTime() - 24 * 60 * 60 * 1000)];
  const candidates = dates.flatMap((date) => {
    // Codex Desktop partitions logs by UTC date, not the Mac's local date.
    // Around local evening in western time zones, using local date parts skips
    // the current log directory and silently resolves a stale task.
    const directory = join(logRoot, ...utcLogDateParts(date));
    try {
      return readdirSync(directory)
        .filter((name) => name.endsWith(".log"))
        .map((name) => {
          const path = join(directory, name);
          const { size, mtimeMs, ctimeMs, ino } = statSync(path);
          return {
            path,
            size,
            modifiedAt: mtimeMs,
            signature: [ino, size, mtimeMs, ctimeMs].join(":"),
          };
        });
    } catch {
      return [];
    }
  });
  candidates.sort((left, right) => right.modifiedAt - left.modifiedAt);
  // A daily rollover keeps the process ID but creates a new log fragment.
  // Reduce retained fragments together, keeping sessions with reused PIDs separate.
  const groups = new Map<string, typeof candidates>();
  for (const candidate of candidates) {
    const key = candidate.path.match(
      /(codex-desktop-.+-[0-9]+-t0-i1)-[0-9]{6}-0\.log$/,
    )?.[1];
    if (!key) continue;
    const group = groups.get(key) ?? [];
    group.push(candidate);
    groups.set(key, group);
  }
  const currentPaths = new Set(candidates.map((candidate) => candidate.path));
  for (const path of hostActivityCache.keys())
    if (!currentPaths.has(path)) hostActivityCache.delete(path);
  const hostViews = [...groups.values()]
    .map((group) => {
      group.sort((a, b) => a.path.localeCompare(b.path));
      let bytes = 0;
      let events = "";
      for (const { path, signature, size } of group) {
        bytes += size;
        if (bytes > 16 * 1024 * 1024) return undefined;
        const fragment = hostActivityInLog(path, signature, size);
        if (fragment === undefined) return undefined;
        events += fragment;
      }
      return parseHostViewActivity(events);
    })
    .filter((state): state is HostViewActivity => !!state)
    .sort((a, b) => b.launchedAt - a.launchedAt);
  if (hostViews.length) return hostViews[0]!.threadId;
  const newest = candidates
    .slice(0, 8)
    .map((candidate) => ({
      ...candidate,
      witness: latestDesktopWitnessInLog(candidate.path),
    }))
    .filter(
      (
        candidate,
      ): candidate is typeof candidate & {
        witness: DesktopActivityWitness;
      } => candidate.witness !== undefined,
    )
    .sort(
      (left, right) =>
        right.witness.observedAt - left.witness.observedAt ||
        right.modifiedAt - left.modifiedAt,
    )[0];
  return newest?.witness.conversationId;
}
