import streamDeck, {
  action,
  type Action,
  type KeyDownEvent,
  SingletonAction,
  type WillAppearEvent,
} from "@elgato/streamdeck";
import { antigravityStore } from "../lib/antigravity.js";
import { renderKey } from "../lib/render-cache.js";
import {
  contextKeySvg,
  permissionKeySvg,
  PROVIDER_ACCENT,
  svgDataUrl,
  usageKeySvg,
} from "../lib/visuals.js";

const ACCENT = PROVIDER_ACCENT.antigravity;

abstract class AntigravityKey extends SingletonAction {
  async onWillAppear(event: WillAppearEvent): Promise<void> {
    await this.draw(event.action);
    void antigravityStore.refresh().then(() => this.draw(event.action));
  }

  async refreshAll(): Promise<void> {
    await Promise.all([...this.actions].map((visible) => this.draw(visible)));
  }

  protected abstract svg(id: string): string;

  protected async draw(actionInstance: Action<{}>): Promise<void> {
    if (!actionInstance.isKey()) return;
    await renderKey(actionInstance, svgDataUrl(this.svg(actionInstance.id)));
  }
}

/** Press to step through each quota group's weekly and five-hour limits. */
@action({ UUID: "com.todd.streamdeckcodex.antigravity-usage" })
export class AntigravityUsageAction extends AntigravityKey {
  readonly #view = new Map<string, number>();

  async onKeyDown(event: KeyDownEvent): Promise<void> {
    this.#view.set(event.action.id, (this.#view.get(event.action.id) ?? 0) + 1);
    await this.draw(event.action);
  }

  protected svg(id: string): string {
    const buckets = antigravityStore.quota;
    const bucket = buckets[(this.#view.get(id) ?? 0) % (buckets.length || 1)];
    const now = Date.now();
    const reset = bucket?.usage.resetsAt
      ? bucket.usage.resetsAt * 1000 - now
      : undefined;
    const due =
      reset === undefined
        ? ""
        : reset >= 86_400_000
          ? ` · ${Math.ceil(reset / 86_400_000)}D`
          : ` · ${Math.max(1, Math.ceil(reset / 3_600_000))}H`;
    return usageKeySvg(bucket?.usage, "weekly", now, {
      heading: bucket ? `AGY ${bucket.group}` : "ANTIGRAVITY",
      footer: bucket
        ? `${bucket.window} LEFT${due}`
        : (antigravityStore.reason ?? ""),
      accent: ACCENT,
    });
  }
}

@action({ UUID: "com.todd.streamdeckcodex.antigravity-context" })
export class AntigravityContextAction extends AntigravityKey {
  async onKeyDown(event: KeyDownEvent): Promise<void> {
    await antigravityStore.refresh(true);
    await this.draw(event.action);
  }

  protected svg(): string {
    return contextKeySvg(antigravityStore.context, "remaining", {
      heading: "AGY CONTEXT",
      accent: ACCENT,
      unavailableValue: antigravityStore.reason ?? "NO CHAT",
    });
  }
}

/** Press to step the open conversation through the presets its composer offers. */
@action({ UUID: "com.todd.streamdeckcodex.antigravity-permissions" })
export class AntigravityPermissionsAction extends AntigravityKey {
  override async refreshAll(): Promise<void> {
    if ([...this.actions].length === 0) return;
    await antigravityStore.refreshPreset();
    await super.refreshAll();
  }

  async onKeyDown(event: KeyDownEvent): Promise<void> {
    try {
      await antigravityStore.cyclePreset();
      await this.draw(event.action);
      await event.action.showOk();
    } catch (error) {
      streamDeck.logger.warn(
        `Antigravity permissions: ${error instanceof Error ? error.message : "unavailable"}`,
      );
      await this.draw(event.action);
      await event.action.showAlert();
    }
  }

  protected svg(): string {
    return permissionKeySvg(
      "antigravity",
      antigravityStore.preset ??
        (antigravityStore.reason === "NOT OPEN" ? "NOT OPEN" : "NO CHAT"),
    );
  }
}
