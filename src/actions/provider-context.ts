import {
  action,
  type Action,
  type KeyDownEvent,
  SingletonAction,
  type WillAppearEvent,
} from "@elgato/streamdeck";
import { toggleContextView, type ContextView } from "../lib/context.js";
import { codexStore } from "../lib/codex-store.js";
import { renderKey } from "../lib/render-cache.js";
import { contextKeySvg, svgDataUrl } from "../lib/visuals.js";

@action({ UUID: "com.todd.streamdeckcodex.codex-context" })
export class CodexContextAction extends SingletonAction {
  readonly #mode = new Map<string, ContextView>();

  async onKeyDown(event: KeyDownEvent): Promise<void> {
    const current = this.#mode.get(event.action.id) ?? "remaining";
    this.#mode.set(event.action.id, toggleContextView(current));
    await this.draw(event.action);
  }
  async onWillAppear(event: WillAppearEvent): Promise<void> {
    this.#mode.set(event.action.id, "remaining");
    await this.draw(event.action);
  }

  async refreshAll(): Promise<void> {
    await Promise.all([...this.actions].map((visible) => this.draw(visible)));
  }

  private async draw(actionInstance: Action<{}>): Promise<void> {
    if (!actionInstance.isKey()) return;
    const mode = this.#mode.get(actionInstance.id) ?? "remaining";
    const snapshot = codexStore.contextSnapshot();
    await renderKey(
      actionInstance,
      svgDataUrl(
        contextKeySvg(snapshot, mode, {
          heading:
            mode === "exact" && snapshot?.maxTokens !== undefined
              ? "CODEX TOKENS"
              : "CODEX CONTEXT",
          accent: "#9CD5FE",
        }),
      ),
    );
  }
}

// ProviderAction renders Claude context so it can preserve and invalidate the
// session-bound last observation independently from Codex.
@action({ UUID: "com.todd.streamdeckcodex.claude-context" })
export class ClaudeContextAction extends SingletonAction {}
