import { startClaudePtt, stopClaudePtt } from "./claude-ptt.js";
import { ResetCache, validResetBalance } from "./reset-cache.js";
import { readClaudeResetMetadata } from "./claude-reset-status.js";
import { encodeNativePayload, invoke } from "../codex-ui-control.js";
import {
  freshObservation,
  sameTarget,
  type DesktopProvider,
  type ProviderObservation,
  type ProviderReply,
  type ProviderRequest,
} from "./types.js";

export class ClaudeProvider implements DesktopProvider {
  readonly id = "claude" as const;
  constructor(
    private readonly call = invoke,
    private readonly readResetMetadata = readClaudeResetMetadata,
    private readonly resetCache = new ResetCache(),
  ) {}
  async read(): Promise<ProviderObservation> {
    const reply = await this.call("provider-read", undefined, 8000);
    if (!reply.providerState)
      throw new Error("Provider helper returned no observation");
    const metadata = await this.readResetMetadata();
    let cachedResets;
    if (metadata.accountId) {
      const balance = {
        accountId: metadata.accountId,
        weekly: reply.providerState.weeklyResetsAvailable,
        fable: reply.providerState.fableResetsAvailable,
        observedAt: reply.providerState.observedAt,
      };
      if (
        reply.providerState.foreground === "claude" &&
        freshObservation(reply.providerState) &&
        validResetBalance(balance, metadata.accountId)
      ) {
        await this.resetCache.write(balance).catch(() => undefined);
      }
      cachedResets = await this.resetCache.read(metadata.accountId);
    }
    return {
      ...reply.providerState,
      ...(cachedResets ? { cachedResets } : {}),
      ...(metadata.accountId ? { claudeAccountId: metadata.accountId } : {}),
      ...(metadata.hint ? { resetAvailabilityHint: metadata.hint } : {}),
    };
  }
  async perform(request: ProviderRequest): Promise<ProviderReply> {
    if (request.target.provider !== this.id)
      throw new Error("Wrong provider target");
    const before =
      request.operation === "dictation-stop" ? undefined : await this.read();
    if (
      request.operation !== "dictation-stop" &&
      (!before ||
        !freshObservation(before) ||
        before.foreground !== this.id ||
        !sameTarget(before.target, request.target))
    ) {
      throw new Error("Target changed; select again");
    }
    if (request.operation === "dictate") return startClaudePtt(request.target);
    if (request.operation === "dictation-stop")
      return stopClaudePtt(request.target);
    const reply = await this.call(
      "claude",
      encodeNativePayload(request),
      request.operation === "send" &&
        request.target.environment === "cloud" &&
        request.target.sessionId.startsWith("draft:")
        ? 30000
        : ["plan", "permission-cycle", "model"].includes(request.operation)
          ? 15000
          : 10000,
    );
    if (!reply.providerState)
      throw new Error("Claude returned no verified result");
    return reply.providerState as ProviderReply;
  }
}
export const claudeProvider = new ClaudeProvider();
