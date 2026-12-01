import type { ProviderObservation } from "./types.js";

export interface ClaudeUsage {
  usedPercent: number;
  period: string;
  bucket?: string;
  observedAt: number;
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
  return {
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
