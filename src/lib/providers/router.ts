import streamDeck, { SingletonAction, type Action } from "@elgato/streamdeck";
import { claudeProvider } from "./claude.js";
import { CodexProvider } from "./codex.js";
import {
  freshObservation,
  resolveProvider,
  providerSetting,
  targetKey,
  type ProviderObservation,
  type ProviderOption,
  type ProviderId,
  type ProviderSetting,
  type TargetIdentity,
} from "./types.js";
import { setProviderBadge } from "./presentation.js";
import { renderFeedback, renderKey, resetRender } from "../render-cache.js";
import {
  keycapSvg,
  permissionKeySvg,
  PROVIDER_ACCENT,
  commandKeySvg,
  contextKeySvg,
  svgDataUrl,
  usageKeySvg,
  resetAvailabilityKeySvg,
} from "../visuals.js";
import { COMMANDS, DIAL_COMMANDS, dialCommandAt } from "../commands.js";
import { WORKFLOWS } from "../workflows.js";
import { keycapWorkflow } from "../keycap-workflows.js";
import {
  claudeUsage,
  claudeUsageLabel,
  type ClaudeUsage,
} from "./telemetry.js";

const priorModes = new Map<string, string>();
let observation: ProviderObservation = { observedAt: 0, reason: "NO DATA" };
let lastClaudeWeekly: ClaudeUsage | undefined;
let resetAccountId: string | undefined;
let lastClaudeResets:
  { weekly: number; fable: number; observedAt: number } | undefined;
let lastClaudePermission: { targetKey: string; mode: string } | undefined;
function claudeContext(value: ProviderObservation) {
  if (
    value.foreground !== "claude" ||
    !value.target ||
    !freshObservation(value) ||
    value.contextAvailability === "empty"
  )
    return undefined;
  if (
    value.contextUsedPercent === undefined &&
    value.contextUsedTokens === undefined
  )
    return undefined;
  return {
    usedPercent: value.contextUsedPercent,
    usedTokens: value.contextUsedTokens,
    observedAt: value.observedAt,
    targetKey: targetKey(value.target),
    sessionId: value.target.sessionId,
  };
}
let lastClaudeContext: ReturnType<typeof claudeContext>;
let observationRevision = 0;
let tail: Promise<unknown> = Promise.resolve();
/** All menu transactions and refreshes share one queue; no overlapping menus. */
export function serializeProviders<T>(work: () => Promise<T>): Promise<T> {
  const next = tail.then(work, work);
  tail = next.catch(() => undefined);
  return next;
}
// Display-only cache. Menu operations always require a fresh foreground target.
function rememberClaudePermission(): void {
  if (observation.foreground !== "claude") return;
  const key = targetKey(observation.target);
  if (!key || key !== lastClaudePermission?.targetKey)
    lastClaudePermission = undefined;
  if (
    key &&
    observation.permission &&
    freshObservation(observation) &&
    !observation.reason
  )
    lastClaudePermission = { targetKey: key, mode: observation.permission };
}
function rememberNonPlanMode(): void {
  if (
    observation.foreground === "claude" &&
    observation.target &&
    freshObservation(observation) &&
    observation.permission &&
    !["Plan", "Plan mode"].includes(observation.permission)
  ) {
    priorModes.set(targetKey(observation.target), observation.permission);
  }
}
export async function observeProviders(): Promise<void> {
  try {
    observation = await claudeProvider.read();
    if (observation.claudeAccountId !== resetAccountId) {
      lastClaudeResets = undefined;
      lastClaudeWeekly = undefined;
      lastClaudeContext = undefined;
      lastClaudePermission = undefined;
      resetAccountId = observation.claudeAccountId;
    }
    if (
      observation.cachedResets?.accountId === resetAccountId &&
      observation.cachedResets
    ) {
      lastClaudeResets = observation.cachedResets;
    }
    if (
      observation.foreground === "claude" &&
      freshObservation(observation) &&
      [
        observation.weeklyResetsAvailable,
        observation.fableResetsAvailable,
      ].every((n) => Number.isInteger(n) && n! >= 0 && n! <= 999)
    ) {
      lastClaudeResets = {
        weekly: observation.weeklyResetsAvailable!,
        fable: observation.fableResetsAvailable!,
        observedAt: observation.observedAt,
      };
    }
    if (
      observation.foreground === "claude" &&
      (observation.target || observation.readOnlyScope) &&
      freshObservation(observation)
    ) {
      lastClaudeWeekly = claudeUsage(observation);
    }
    if (observation.foreground === "claude" && observation.readOnlyScope)
      lastClaudeContext = undefined;
    if (observation.foreground === "claude" && observation.target) {
      const currentTargetKey = targetKey(observation.target);
      if (
        lastClaudeContext?.targetKey !== currentTargetKey ||
        observation.contextAvailability === "empty"
      ) {
        lastClaudeContext = undefined;
      }
      lastClaudeContext = claudeContext(observation) ?? lastClaudeContext;
    }
    rememberClaudePermission();
    rememberNonPlanMode();
  } catch {
    observation = { observedAt: Date.now(), reason: "NO DATA" };
  }
  observationRevision += 1;
}

type Settings = Record<string, any> & { provider?: ProviderSetting };
type Visible = {
  action: Action<any>;
  settings: Settings;
  provider?: ProviderId | undefined;
  identity?: string;
  model?: string | undefined;
  preview?: { identity: string; options: ProviderOption[]; index: number };
  optionScale?: { identity: string; options: ProviderOption[] };
  commandIndex?: number;
  usageView?: number;
  error?: string;
};

type ProviderActionOptions = {
  kind?: string;
  provider?: ProviderId;
};

export class ProviderAction extends SingletonAction<any> {
  override readonly manifestId: string;
  readonly #visible = new Map<string, Visible>();
  readonly #appearances = new Map<string, object>();
  readonly #codex: CodexProvider;
  readonly #kindOverride: string | undefined;
  readonly #providerOverride: ProviderId | undefined;
  // Key-up must return to the adapter that received key-down, even after focus changes.
  readonly #held = new Map<string, Settings>();
  readonly #claudeHeld = new Map<string, TargetIdentity>();
  readonly #pressed = new Set<string>();
  constructor(
    action: SingletonAction<any>,
    options: ProviderActionOptions = {},
  ) {
    super();
    this.manifestId = action.manifestId!;
    this.#kindOverride = options.kind;
    this.#providerOverride = options.provider;
    this.#codex = new CodexProvider(
      action,
      (id) => this.#visible.get(id)?.provider === "codex",
    );
  }
  onWillAppear = (ev: any) => this.route("onWillAppear", ev);
  onWillDisappear = (ev: any) => this.route("onWillDisappear", ev);
  onDidReceiveSettings = (ev: any) => this.route("onDidReceiveSettings", ev);
  onKeyDown = (ev: any) => this.route("onKeyDown", ev);
  onKeyUp = (ev: any) => this.route("onKeyUp", ev);
  onDialDown = (ev: any) => this.route("onDialDown", ev);
  onDialUp = (ev: any) => this.route("onDialUp", ev);
  onDialRotate = (ev: any) => this.route("onDialRotate", ev);
  onTouchTap = (ev: any) => this.route("onTouchTap", ev);

  private update(entry: Visible): boolean {
    const foreground = freshObservation(observation)
      ? observation.foreground
      : undefined;
    const provider =
      this.#providerOverride ??
      resolveProvider(entry.settings.provider, foreground);
    const identity =
      provider === "codex"
        ? this.#codex.identity()
        : targetKey(observation.target);
    const changed = entry.provider !== provider || entry.identity !== identity;
    if (
      changed ||
      (provider === "claude" &&
        this.kind() === "reasoning" &&
        entry.model !== observation.model)
    ) {
      delete entry.preview;
      delete entry.optionScale;
      delete entry.error;
    }
    entry.provider = provider;
    entry.identity = identity;
    entry.model = observation.model;
    setProviderBadge(
      entry.action.id,
      this.#providerOverride || this.kind() === "approval-mode"
        ? undefined
        : entry.settings.provider === undefined
          ? undefined
          : (provider ?? "auto"),
    );
    return changed;
  }

  private route(name: string, ev: any): Promise<void> {
    // Every encoder commits on release. Neither adapter uses press-down;
    // queueing a read here can expire the real release behind slow Accessibility.
    if (name === "onDialDown") return Promise.resolve();
    const receivedAt = Date.now();
    const receivedRevision = observationRevision;
    const appearance = name === "onWillAppear" ? {} : undefined;
    if (appearance) this.#appearances.set(ev.action.id, appearance);
    if (name === "onWillDisappear") this.#appearances.delete(ev.action.id);
    const obsolete = () =>
      appearance !== undefined &&
      this.#appearances.get(ev.action.id) !== appearance;
    const readingOnly = [
      "health",
      "usage",
      "context",
      "claude-weekly",
      "claude-context",
    ].includes(this.kind());
    const receivedIdentity = this.#visible.get(ev.action.id)?.identity;
    const settingsAtReceipt =
      ev.payload.settings ?? this.#visible.get(ev.action.id)?.settings ?? {};
    const pinnedCodex = this.#providerOverride
      ? this.#providerOverride === "codex"
      : providerSetting(settingsAtReceipt.provider) === "codex";
    if (name === "onKeyDown") this.#pressed.add(ev.action.id);
    if (name === "onKeyUp") {
      this.#pressed.delete(ev.action.id);
      const claudeTarget = this.#claudeHeld.get(ev.action.id);
      if (claudeTarget) {
        this.#claudeHeld.delete(ev.action.id);
        return serializeProviders(async () => {
          try {
            await claudeProvider.perform({
              operation: "dictation-stop",
              target: claudeTarget,
            });
          } catch (error) {
            streamDeck.logger.warn(`Claude PTT release: ${error}`);
            await ev.action.showAlert();
          }
        });
      }
      const heldSettings = this.#held.get(ev.action.id);
      if (heldSettings) {
        this.#held.delete(ev.action.id);
        return this.#codex.event(name, {
          ...ev,
          payload: { ...ev.payload, settings: heldSettings },
        });
      }
    }
    const work = async () => {
      if (obsolete()) return;
      if (
        !pinnedCodex &&
        !readingOnly &&
        !(
          this.kind() === "reasoning" &&
          observation.readOnlyScope &&
          observation.effort === "Fixed"
        ) &&
        ["onKeyDown", "onDialRotate", "onDialUp"].includes(name) &&
        Date.now() - receivedAt > 2000
      ) {
        await ev.action.showAlert();
        return;
      }
      let entry = this.#visible.get(ev.action.id);
      if (!entry || appearance) {
        entry = { action: ev.action, settings: ev.payload.settings ?? {} };
        this.#visible.set(ev.action.id, entry);
      }
      if (ev.payload.settings) entry.settings = ev.payload.settings;
      if (name === "onWillDisappear") {
        // Remove visibility before yielding so a later appearance cannot be
        // erased by this page's asynchronous PTT cleanup.
        this.#visible.delete(ev.action.id);
        setProviderBadge(ev.action.id);
        this.#held.delete(ev.action.id);
        this.#pressed.delete(ev.action.id);
        const held = this.#claudeHeld.get(ev.action.id);
        this.#claudeHeld.delete(ev.action.id);
        await this.#codex.event(name, ev);
        if (held) {
          await claudeProvider
            .perform({ operation: "dictation-stop", target: held })
            .catch((error) =>
              streamDeck.logger.warn(`Claude PTT cleanup: ${error}`),
            );
        }
        return;
      }
      // Read fresh foreground state at every input boundary. This also prevents a
      // cached automatic binding from opening Codex after switching to another app.
      if (
        !pinnedCodex &&
        !["onDidReceiveSettings", "onTouchTap"].includes(name) &&
        // A page's controls share the observation completed while they were
        // queued. Actual input events always revalidate their target.
        !(
          appearance &&
          observationRevision !== receivedRevision &&
          freshObservation(observation)
        )
      )
        await observeProviders();
      if (obsolete()) return;
      if (appearance) {
        await resetRender(ev.action);
        // Keep the full Extra High label readable on Plus.
        if (this.kind() === "reasoning" && ev.action.isDial())
          await ev.action.setFeedback({ value: { font: { size: 16 } } });
      }
      const changed = this.update(entry);
      if (name === "onDidReceiveSettings") {
        delete entry.preview;
        delete entry.commandIndex;
      }
      // Reading a status key never requires a mutation target. Refresh above,
      // then render the fresh/cached/unavailable reading even after app changes.
      if (
        readingOnly &&
        entry.provider !== "codex" &&
        ["onKeyDown", "onDialUp", "onDialRotate"].includes(name)
      ) {
        delete entry.error;
        if (this.kind() === "claude-weekly" && name === "onKeyDown")
          entry.usageView =
            ((entry.usageView ?? 0) + 1) %
            (lastClaudeResets || !observation.resetAvailabilityHint ? 3 : 2);
        await this.draw(entry);
        return;
      }
      if (
        !pinnedCodex &&
        receivedIdentity &&
        entry.identity !== receivedIdentity &&
        ["onKeyDown", "onDialRotate", "onDialUp"].includes(name)
      ) {
        await ev.action.showAlert();
        if (entry.provider !== "codex") await this.draw(entry);
        return;
      }
      if (entry.provider === "codex") {
        if (changed && name !== "onWillAppear") {
          const settings = { ...entry.settings };
          delete settings.selectedModel;
          delete settings.selectedLevel;
          delete settings.appliedModel;
          delete settings.appliedLevel;
          await this.#codex.event("onWillAppear", {
            ...ev,
            payload: { ...ev.payload, settings },
          });
          if (name === "onDialUp") {
            await ev.action.showAlert();
            return;
          }
        }
        if (name === "onKeyDown") {
          if (
            this.kind() === "command" &&
            this.command(entry)?.id === "dictate" &&
            !this.#pressed.has(ev.action.id)
          )
            return;
          this.#held.set(ev.action.id, { ...entry.settings });
        }
        await this.#codex.event(name, ev);
        return;
      }
      if (["onKeyUp", "onDialDown", "onTouchTap"].includes(name)) return;
      try {
        delete entry.error;
        if (["onKeyDown", "onDialUp", "onDialRotate"].includes(name)) {
          if (!entry.provider) throw new Error("NO APP");
          if (observation.foreground !== "claude")
            throw new Error("BACKGROUND");
          if (!observation.target)
            throw new Error(observation.reason ?? "NO CHAT");
          await this.claudeEvent(entry, name, ev.payload.ticks ?? 0);
        }
      } catch (error) {
        entry.error =
          error instanceof Error && error.message.length <= 24
            ? error.message
            : "UNAVAILABLE";
        streamDeck.logger.warn(
          `Claude ${this.manifestId.split(".").at(-1)}: ${error instanceof Error ? error.message : "unavailable"}`,
        );
        await ev.action.showAlert();
      }
      await this.draw(entry);
    };
    // Existing Codex-only profiles retain their original event latency. In
    // particular, PTT release must never wait behind a Claude menu observation.
    return pinnedCodex || name === "onWillDisappear"
      ? work()
      : serializeProviders(work);
  }

  async refreshAll(): Promise<void> {
    for (const entry of this.#visible.values()) {
      const changed = this.update(entry);
      if (entry.provider === "codex") {
        if (changed) {
          const settings = { ...entry.settings };
          delete settings.selectedModel;
          delete settings.selectedLevel;
          await this.#codex.event("onWillAppear", {
            action: entry.action,
            payload: { settings },
          });
        }
      } else await this.draw(entry);
    }
    await this.#codex.refresh();
  }

  private kind(): string {
    return this.#kindOverride ?? this.manifestId.split(".").at(-1)!;
  }
  private command(entry: Visible) {
    if (entry.action.isDial()) {
      const named = DIAL_COMMANDS.findIndex(
        (c) => c.id === entry.settings.commandId,
      );
      return dialCommandAt(
        entry.commandIndex ??
          (named >= 0 ? named : Number(entry.settings.commandIndex ?? 0)),
      );
    }
    const id =
      entry.settings.commandId ??
      COMMANDS[entry.settings.commandIndex ?? 0]?.id;
    return COMMANDS.find(
      (c) =>
        c.id ===
        (id === "approve" ? "accept" : id === "decline" ? "reject" : id),
    );
  }
  private async perform(operation: string, value?: string) {
    if (!observation.target) throw new Error("NO CHAT");
    const key = targetKey(observation.target);
    rememberNonPlanMode();
    if (
      operation === "plan" &&
      ["Plan", "Plan mode"].includes(observation.permission ?? "")
    ) {
      value = priorModes.get(key);
    }
    const reply = await claudeProvider.perform({
      operation,
      ...(value === undefined ? {} : { value }),
      target: observation.target,
    });
    observation = reply;
    rememberClaudePermission();
    return reply;
  }
  private async performCommand(
    entry: Visible,
    operation: string,
  ): Promise<void> {
    if (operation !== "dictate") {
      await this.perform(operation);
      return;
    }
    if (!this.#pressed.has(entry.action.id)) return;
    const target = observation.target!;
    await this.perform("dictate");
    if (this.#pressed.has(entry.action.id))
      this.#claudeHeld.set(entry.action.id, target);
    else await claudeProvider.perform({ operation: "dictation-stop", target });
  }
  private async claudeEvent(
    entry: Visible,
    name: string,
    ticks: number,
  ): Promise<void> {
    const kind = this.kind();
    if (
      kind === "reasoning" &&
      observation.readOnlyScope &&
      observation.effort === "Fixed"
    )
      return;
    if (kind === "model" || kind === "reasoning") {
      if (name === "onDialRotate") {
        if (!entry.preview) {
          const reply = await this.perform(`${kind}-options`);
          if (!reply.options?.length) throw new Error("UNSUPPORTED");
          const current = kind === "model" ? reply.model : reply.effort;
          entry.preview = {
            identity: targetKey(reply.target),
            options: reply.options,
            index: Math.max(
              0,
              reply.options.findIndex(
                (o) => o.value === current || o.label === current,
              ),
            ),
          };
          entry.optionScale = {
            identity: entry.preview.identity,
            options: reply.options,
          };
        }
        const p = entry.preview;
        p.index =
          (((p.index + Math.sign(ticks)) % p.options.length) +
            p.options.length) %
          p.options.length;
      } else if (name === "onDialUp") {
        const p = entry.preview;
        if (!p || p.identity !== targetKey(observation.target))
          throw new Error("SELECT AGAIN");
        await this.perform(kind, p.options[p.index]!.value);
        delete entry.preview;
      }
      return;
    }
    if (kind === "workflow" && name === "onDialRotate") {
      const index = Math.max(
        0,
        WORKFLOWS.findIndex((w) => w.id === entry.settings.workflowId),
      );
      const next =
        (index + Math.sign(ticks) + WORKFLOWS.length) % WORKFLOWS.length;
      entry.settings = {
        ...entry.settings,
        workflowId: WORKFLOWS[next]!.id,
        workflowIndex: next,
      };
      await entry.action.setSettings(entry.settings);
      return;
    }
    if (kind === "command" && name === "onDialRotate") {
      const available = DIAL_COMMANDS.filter((c) =>
        observation.capabilities?.includes(c.id),
      );
      if (!available.length) throw new Error("NO ACTIONS");
      const current = available.findIndex(
        (c) => c.id === this.command(entry)?.id,
      );
      const next =
        (current + Math.sign(ticks) + available.length) % available.length;
      entry.commandIndex = DIAL_COMMANDS.indexOf(available[next]!);
      entry.settings = {
        ...entry.settings,
        commandIndex: entry.commandIndex,
        commandId: DIAL_COMMANDS[entry.commandIndex]!.id,
      };
      await entry.action.setSettings(entry.settings);
      return;
    }
    if (name !== "onKeyDown" && name !== "onDialUp") return;
    if (["health", "usage", "context"].includes(kind)) {
      await observeProviders();
      return;
    }
    if (kind === "approval-mode") {
      await this.perform("permission-cycle");
      return;
    }
    if (kind === "command") {
      const command = this.command(entry);
      if (!command) throw new Error("UNSUPPORTED");
      await this.performCommand(entry, command.id);
      return;
    }
    if (kind === "workflow") {
      if (entry.settings.path) throw new Error("USE CURRENT FOLDER");
      const workflow =
        WORKFLOWS.find((w) => w.id === entry.settings.workflowId) ??
        WORKFLOWS[Number(entry.settings.workflowIndex ?? 0)];
      if (!workflow) throw new Error("UNSUPPORTED");
      await this.perform("workflow", workflow.prompt);
      return;
    }
    if (kind === "keycap") {
      const action = entry.settings.action ?? "info";
      if (action.startsWith("workflow:")) {
        const workflow = keycapWorkflow(action.slice(9));
        if (!workflow) throw new Error("UNSUPPORTED");
        await this.perform("workflow", workflow.prompt);
      } else await this.performCommand(entry, action.replace(/^command:/, ""));
      return;
    }
    throw new Error("UNSUPPORTED");
  }

  private async draw(entry: Visible): Promise<void> {
    const kind = this.kind();
    const active =
      entry.provider === "claude" &&
      observation.foreground === "claude" &&
      freshObservation(observation);
    const state = !freshObservation(observation)
      ? "STALE"
      : !entry.provider
        ? "NO APP"
        : !active
          ? "BACKGROUND"
          : observation.reason;
    let label = kind.replaceAll("-", " ");
    let detail = entry.error ?? state ?? "UNAVAILABLE";
    let icon = "command";
    if (kind === "claude-weekly") {
      if (entry.usageView) {
        const fable = entry.usageView === 2;
        const resets = lastClaudeResets;
        const hint = observation.resetAvailabilityHint;
        if (
          !resets &&
          hint &&
          hint.accountId === observation.claudeAccountId &&
          hint.checkedAt <= Date.now() &&
          hint.validUntil > Date.now()
        ) {
          if (entry.action.isKey())
            await renderKey(
              entry.action,
              svgDataUrl(resetAvailabilityKeySvg()),
            );
          return;
        }
        const current =
          observation.foreground === "claude" &&
          freshObservation(observation) &&
          observation.weeklyResetsAvailable !== undefined &&
          observation.fableResetsAvailable !== undefined;
        if (entry.action.isKey())
          await renderKey(
            entry.action,
            svgDataUrl(
              usageKeySvg(
                resets
                  ? {
                      usedPercent: 0,
                      observedAt: resets.observedAt,
                      resetsAvailable: fable ? resets.fable : resets.weekly,
                    }
                  : undefined,
                "resets",
                Date.now(),
                {
                  heading: fable ? "FABLE RESETS" : "WEEKLY RESETS",
                  accent: PROVIDER_ACCENT.claude,
                  footer: resets
                    ? current
                      ? "AVAILABLE"
                      : "CACHED"
                    : "OPEN USAGE",
                },
              ),
            ),
          );
        return;
      }
      const current = active ? claudeUsage(observation) : undefined;
      const reading = current ?? lastClaudeWeekly;
      const now = Date.now();
      const cached =
        reading?.resetsAt && reading.resetsAt * 1000 <= now
          ? undefined
          : reading;
      if (entry.action.isKey()) {
        await renderKey(
          entry.action,
          svgDataUrl(
            usageKeySvg(cached, "weekly", now, {
              heading: "CLAUDE LEFT",
              ...(!cached
                ? { footer: "NOT EXPOSED" }
                : cached.resetsAt
                  ? {
                      resetPrefix:
                        !current && now - cached.observedAt > 3_600_000
                          ? "CACHED"
                          : "RESET",
                    }
                  : {
                      footer: current
                        ? claudeUsageLabel(cached).toUpperCase()
                        : "CACHED",
                    }),
              accent: PROVIDER_ACCENT.claude,
            }),
          ),
        );
      }
      return;
    }
    if (kind === "claude-context") {
      const activeContext = claudeContext(observation);
      const cached = activeContext ?? lastClaudeContext;
      const tokens =
        cached?.usedPercent === undefined ? cached?.usedTokens : undefined;
      if (entry.action.isKey()) {
        await renderKey(
          entry.action,
          svgDataUrl(
            contextKeySvg(
              cached?.usedPercent !== undefined
                ? {
                    threadId: cached.sessionId,
                    remainingPercent: Math.round(100 - cached.usedPercent),
                    observedAt: cached.observedAt,
                  }
                : undefined,
              "remaining",
              {
                heading: "CLAUDE CONTEXT",
                accent: PROVIDER_ACCENT.claude,
                ...(tokens === undefined ? {} : { usedTokens: tokens }),
                unavailableValue:
                  active && observation.contextAvailability === "automatic"
                    ? "AUTO"
                    : "NO DATA",
                footer:
                  tokens !== undefined
                    ? activeContext && active
                      ? "TOKENS USED"
                      : "CACHED TOKENS"
                    : cached && (!activeContext || !active)
                      ? "CACHED"
                      : active &&
                          observation.contextAvailability === "automatic"
                        ? "COMPACTION"
                        : active && observation.contextAvailability === "empty"
                          ? "EMPTY CHAT"
                          : active &&
                              observation.contextAvailability === "unavailable"
                            ? "NOT EXPOSED"
                            : cached
                              ? "LEFT"
                              : "",
              },
            ),
          ),
        );
      }
      return;
    }
    if (kind === "model") {
      label = "Model";
      icon = "model";
      detail =
        entry.error ??
        state ??
        entry.preview?.options[entry.preview.index]?.label ??
        observation.model ??
        "NO DATA";
    }
    if (kind === "reasoning") {
      label = "Effort";
      icon = "brain-medium";
      detail =
        entry.error ??
        state ??
        entry.preview?.options[entry.preview.index]?.label ??
        observation.effort ??
        "NO DATA";
    }
    if (kind === "approval-mode") {
      label = "Permissions";
      if (
        entry.provider === "claude" &&
        state === "BACKGROUND" &&
        !observation.reason &&
        !entry.error &&
        lastClaudePermission
      ) {
        label = "CACHED";
        detail = lastClaudePermission.mode;
      } else
        detail =
          entry.error ??
          state ??
          observation.permission ??
          (observation.capabilities?.includes("permission-cycle")
            ? "Cycle"
            : "NO DATA");
    }
    if (kind === "usage") {
      const usage = claudeUsage(observation);
      label = usage ? claudeUsageLabel(usage) : "Usage left";
      icon = "usage";
      detail =
        entry.error ??
        state ??
        (usage === undefined
          ? "NO DATA"
          : `${Math.round(100 - usage.usedPercent)}% left`);
    }
    if (kind === "context") {
      label = "Context left";
      icon = "context";
      detail =
        entry.error ??
        state ??
        (observation.contextUsedPercent === undefined
          ? "NO DATA"
          : `${Math.round(100 - observation.contextUsedPercent)}%`);
    }
    if (kind === "health") {
      label = "Health";
      detail = entry.error ?? state ?? "LIMITED";
    }
    if (kind === "workflow") {
      label =
        (
          WORKFLOWS.find((w) => w.id === entry.settings.workflowId) ??
          WORKFLOWS[Number(entry.settings.workflowIndex ?? 0)]
        )?.label ?? "Workflow";
      detail =
        entry.error ??
        state ??
        (observation.capabilities?.includes("workflow")
          ? "READY"
          : "UNAVAILABLE");
      icon = "workflow";
    }
    if (kind === "keycap") {
      label = entry.settings.label ?? "Keycap";
      icon = entry.settings.icon ?? "command";
      const operation = String(entry.settings.action ?? "").startsWith(
        "workflow:",
      )
        ? "workflow"
        : String(entry.settings.action ?? "").replace(/^command:/, "");
      detail =
        entry.error ??
        state ??
        (observation.capabilities?.includes(operation)
          ? "READY"
          : "UNAVAILABLE");
    }
    const command =
      kind === "command"
        ? this.command(entry)
        : kind === "keycap" &&
            typeof entry.settings.action === "string" &&
            entry.settings.action.startsWith("command:")
          ? COMMANDS.find((c) => c.id === entry.settings.action.slice(8))
          : undefined;
    if (kind === "command") {
      label = command?.dialLabel ?? command?.label ?? "Command";
      icon = command?.icon ?? "command";
    }
    if (
      command &&
      !entry.error &&
      !state &&
      observation.capabilities?.includes(command.id)
    ) {
      const modeState =
        command.id === "dictate"
          ? observation.recording
            ? "ACTIVE"
            : "OFF"
          : command.id === "plan"
            ? ["Plan", "Plan mode"].includes(observation.permission ?? "")
              ? "ACTIVE"
              : "OFF"
            : command.id === "fast"
              ? observation.fast
                ? "ACTIVE"
                : "OFF"
              : undefined;
      detail = modeState ?? "READY";
      if (entry.action.isKey()) {
        await renderKey(
          entry.action,
          svgDataUrl(
            commandKeySvg(
              kind === "command" ? command.label : label,
              command.accent,
              icon,
              modeState,
            ),
          ),
        );
        return;
      }
    }
    if (
      command?.id === "send" &&
      active &&
      observation.draftEmpty &&
      !entry.error
    )
      detail = "EMPTY";
    if (entry.action.isDial()) {
      const current =
        kind === "model"
          ? observation.model
          : kind === "reasoning"
            ? observation.effort
            : undefined;
      const optionScale = entry.optionScale;
      let scaled = entry.preview;
      if (
        !scaled &&
        optionScale &&
        optionScale.identity === entry.identity &&
        current
      ) {
        scaled = {
          identity: optionScale.identity,
          options: optionScale.options,
          index: optionScale.options.findIndex(
            (option) => option.value === current || option.label === current,
          ),
        };
      }
      const indicator =
        scaled && scaled.index >= 0
          ? {
              value:
                scaled.options.length <= 1
                  ? 100
                  : (scaled.index / (scaled.options.length - 1)) * 100,
              bar_fill_c: entry.preview ? "#F4B740" : PROVIDER_ACCENT.claude,
            }
          : { value: 0, bar_fill_c: "#8B949E" };
      await renderFeedback(entry.action, {
        title: label.toUpperCase(),
        value: detail,
        indicator,
      });
    } else if (entry.action.isKey())
      await renderKey(
        entry.action,
        svgDataUrl(
          kind === "approval-mode"
            ? permissionKeySvg(entry.provider ?? "auto", detail, label)
            : keycapSvg(label, detail, icon),
        ),
      );
  }
}
