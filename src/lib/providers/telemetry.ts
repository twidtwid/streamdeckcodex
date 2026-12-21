import type { ProviderObservation } from "./types.js";

export interface ClaudeUsage {
  usedPercent: number;
  period: string;
  bucket?: string;
  observedAt: number;
  resetsAt?: number;
}

// Claude displays a weekday in the desktop's local time. Anchor it to the
// original observation so a background redraw cannot roll it forward a week.
export function weeklyReset(
  label: string | undefined,
  observedAt: number,
): number | undefined {
  const match =
    /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (0?[1-9]|1[0-2]):([0-5]\d) (AM|PM)$/.exec(
      label ?? "",
    );
  if (!match || !Number.isFinite(observedAt)) return undefined;
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
    match[1]!,
  );
  const reset = new Date(observedAt);
  reset.setDate(reset.getDate() + ((day - reset.getDay() + 7) % 7));
  reset.setHours(
    (Number(match[2]) % 12) + (match[4] === "PM" ? 12 : 0),
    Number(match[3]),
    0,
    0,
  );
  if (reset.getTime() <= observedAt) reset.setDate(reset.getDate() + 7);
  return reset.getTime() / 1000;
}

export function claudeUsage(
  observation: ProviderObservation,
): ClaudeUsage | undefined {
  if (
    observation.foreground !== "claude" ||
    (observation.target?.provider !== "claude" && !observation.readOnlyScope) ||
    (observation.reason &&
      !(observation.readOnlyScope && observation.reason === "PROJECT VIEW"))
  )
    return undefined;
  // Old helpers expose only the weekly fields. A modern unavailable observation
  // is authoritative: never resurrect the previously exposed weekly bucket.
  const modern = observation.usageAvailability !== undefined;
  if (modern && observation.usageAvailability !== "ready") return undefined;
  const usedPercent = modern
    ? observation.usageUsedPercent
    : observation.weeklyUsedPercent;
  const period = modern ? observation.usagePeriod : "Weekly";
  const bucket = modern ? observation.usageBucket : observation.weeklyBucket;
  if (
    typeof usedPercent !== "number" ||
    !Number.isFinite(usedPercent) ||
    usedPercent < 0 ||
    usedPercent > 100 ||
    !period
  )
    return undefined;
  const resetsAt =
    period === "Weekly"
      ? weeklyReset(observation.usageResetLabel, observation.observedAt)
      : undefined;
  return {
    ...(resetsAt ? { resetsAt } : {}),
    usedPercent,
    period,
    observedAt: observation.observedAt,
    ...(bucket ? { bucket } : {}),
  };
}

export function claudeUsageLabel(reading: ClaudeUsage): string {
  return [
    reading.period,
    reading.bucket === "all models" ? undefined : reading.bucket,
  ]
    .filter(Boolean)
    .join(" · ");
}
