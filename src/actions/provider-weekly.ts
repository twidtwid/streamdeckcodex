import {
  action,
  type Action,
  type KeyDownEvent,
  SingletonAction,
  type WillAppearEvent,
} from "@elgato/streamdeck";
import { toggleUsageView, type UsageView } from "../lib/usage.js";
import { codexStore } from "../lib/codex-store.js";
import { renderKey } from "../lib/render-cache.js";
import { svgDataUrl, usageKeySvg } from "../lib/visuals.js";

@action({ UUID: "com.todd.streamdeckcodex.codex-weekly" })
export class CodexWeeklyAction extends SingletonAction {
  readonly #mode = new Map<string, UsageView>();

  async onKeyDown(event: KeyDownEvent): Promise<void> {
    const current = this.#mode.get(event.action.id) ?? "weekly";
    this.#mode.set(event.action.id, toggleUsageView(current));
    await this.draw(event.action);
  }
  async onWillAppear(event: WillAppearEvent): Promise<void> {
    this.#mode.set(event.action.id, "weekly");
    await this.draw(event.action);
  }

  async refreshAll(): Promise<void> {
    await Promise.all([...this.actions].map((visible) => this.draw(visible)));
  }

  private async draw(actionInstance: Action<{}>): Promise<void> {
    if (!actionInstance.isKey()) return;
    const mode = this.#mode.get(actionInstance.id) ?? "weekly";
    await renderKey(
      actionInstance,
      svgDataUrl(
        usageKeySvg(codexStore.usageSnapshotCached(), mode, Date.now(), {
          heading: mode === "resets" ? "CODEX RESETS" : "CODEX LEFT",
          accent: "#9CD5FE",
        }),
      ),
    );
  }
}

// Claude rendering is handled by ProviderAction so it can consume the last
// verified UI observation even after Claude moves to the background.
@action({ UUID: "com.todd.streamdeckcodex.claude-weekly" })
export class ClaudeWeeklyAction extends SingletonAction {}
