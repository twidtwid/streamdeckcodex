import {
  ProviderAction,
  observeProviders,
  serializeProviders,
} from "./lib/providers/router.js";
import streamDeck from "@elgato/streamdeck";
import { AgentNavigatorAction } from "./actions/agent-navigator.js";
import { AgentStatusAction } from "./actions/agent-status.js";
import { ApprovalModeAction } from "./actions/approval-mode.js";
import { CommandAction } from "./actions/command.js";
import { ContextAction } from "./actions/context.js";
import { KeycapAction } from "./actions/keycap.js";
import { HealthAction } from "./actions/health.js";
import { ModelAction } from "./actions/model.js";
import { ReasoningAction } from "./actions/reasoning.js";
import { UsageAction } from "./actions/usage.js";
import {
  ClaudeWeeklyAction,
  CodexWeeklyAction,
} from "./actions/provider-weekly.js";
import {
  ClaudeContextAction,
  CodexContextAction,
} from "./actions/provider-context.js";
import {
  AntigravityContextAction,
  AntigravityPermissionsAction,
  AntigravityUsageAction,
} from "./actions/antigravity.js";
import { antigravityStore } from "./lib/antigravity.js";
import { WorkflowAction } from "./actions/workflow.js";
import { codexStore } from "./lib/codex-store.js";
import { releaseSynthesizedKeysSync } from "./lib/automation.js";
import { replayRender } from "./lib/render-cache.js";
import { onAppServerCandidateFailure } from "./lib/app-server.js";
import { createRefreshCoordinator } from "./lib/refresh-coordinator.js";
import { BUILD_INFO } from "./lib/build-info.js";
import { collectHealth, HealthTransitionLogger } from "./lib/health.js";

const agentStatus = new ProviderAction(new AgentStatusAction());
const agentNavigator = new ProviderAction(new AgentNavigatorAction());
const approvalMode = new ProviderAction(new ApprovalModeAction());
const command = new ProviderAction(new CommandAction());
const context = new ProviderAction(new ContextAction());
const keycap = new ProviderAction(new KeycapAction());
const health = new ProviderAction(new HealthAction());
const model = new ProviderAction(new ModelAction());
const workflow = new ProviderAction(new WorkflowAction());
const reasoning = new ProviderAction(new ReasoningAction());
const usage = new ProviderAction(new UsageAction());
const codexWeekly = new ProviderAction(new CodexWeeklyAction(), {
  kind: "codex-weekly",
  provider: "codex",
});
const claudeWeekly = new ProviderAction(new ClaudeWeeklyAction(), {
  kind: "claude-weekly",
  provider: "claude",
});
const codexContext = new ProviderAction(new CodexContextAction(), {
  kind: "codex-context",
  provider: "codex",
});
const claudeContext = new ProviderAction(new ClaudeContextAction(), {
  kind: "claude-context",
  provider: "claude",
});
const antigravityUsage = new AntigravityUsageAction();
const antigravityContext = new AntigravityContextAction();
const antigravityPermissions = new AntigravityPermissionsAction();

streamDeck.logger.setLevel("info");
streamDeck.logger.info(
  `Starting Codex Companion ${BUILD_INFO.pluginVersion} ${BUILD_INFO.commit} (${BUILD_INFO.treeState})`,
);
streamDeck.actions.registerAction(agentStatus);
streamDeck.actions.registerAction(agentNavigator);
streamDeck.actions.registerAction(approvalMode);
streamDeck.actions.registerAction(command);
streamDeck.actions.registerAction(context);
streamDeck.actions.registerAction(keycap);
streamDeck.actions.registerAction(health);
streamDeck.actions.registerAction(model);
streamDeck.actions.registerAction(workflow);
streamDeck.actions.registerAction(reasoning);
streamDeck.actions.registerAction(usage);
streamDeck.actions.registerAction(codexWeekly);
streamDeck.actions.registerAction(claudeWeekly);
streamDeck.actions.registerAction(codexContext);
streamDeck.actions.registerAction(claudeContext);
streamDeck.actions.registerAction(antigravityUsage);
streamDeck.actions.registerAction(antigravityContext);
streamDeck.actions.registerAction(antigravityPermissions);

export const refresh = async (): Promise<void> =>
  serializeProviders(async () => {
    await observeProviders();
    // The account-usage fetch spawns the app server at most once per window;
    // it runs off the critical path and keys render the last cached value.
    void codexStore.usageSnapshot(
      (message) => streamDeck.logger.warn(message),
      (message) => streamDeck.logger.info(message),
    );
    // Antigravity answers over localhost; its keys render the last reading.
    void antigravityStore.refresh();
    // One bounded composer observation per tick feeds every key that projects
    // live input; the store limits it to one native spawn per cache window and
    // keeps a structured reason when Codex is unreachable.
    await codexStore.refreshLiveComposer().catch((error) => {
      const signature =
        error instanceof Error
          ? `${error.name}: ${error.message}`
          : String(error);
      if (signature !== lastComposerFailure) {
        lastComposerFailure = signature;
        streamDeck.logger.warn(`Live composer refresh failed: ${signature}`);
      }
    });
    // Health summarizes what was observed and logs only transitions.
    // Rendering continues so every surface can show the same bounded reason.
    const healthSnapshot = collectHealth(codexStore);
    if (healthSnapshot.components.focus.state === "ready") {
      lastComposerFailure = undefined;
    }
    healthTransitions.observe(healthSnapshot, (message) =>
      streamDeck.logger.info(message),
    );
    await Promise.all([
      agentStatus.refreshAll(),
      agentNavigator.refreshAll(),
      approvalMode.refreshAll(),
      context.refreshAll(),
      health.refreshAll(),
      model.refreshAll(),
      reasoning.refreshAll(),
      usage.refreshAll(),
      codexWeekly.refreshAll(),
      claudeWeekly.refreshAll(),
      codexContext.refreshAll(),
      claudeContext.refreshAll(),
      antigravityUsage.refreshAll(),
      antigravityContext.refreshAll(),
      antigravityPermissions.refreshAll(),
      command.refreshAll(),
      keycap.refreshAll(),
      workflow.refreshAll(),
    ]);
  });

const healthTransitions = new HealthTransitionLogger();
let lastComposerFailure: string | undefined;

const refreshCoordinator = createRefreshCoordinator(refresh, 1250, (error) =>
  streamDeck.logger.error("Failed to refresh Codex companion state", error),
);
// Each Codex binary that fails is logged once per failure class, then the
// next installed binary answers. Only the path and the class are logged.
const loggedCandidateFailures = new Set<string>();
onAppServerCandidateFailure(({ executable, failureClass }) => {
  const key = executable + " " + failureClass;
  if (loggedCandidateFailures.has(key) || loggedCandidateFailures.size >= 32)
    return;
  loggedCandidateFailures.add(key);
  streamDeck.logger.warn(
    "Codex binary failed (" + failureClass + "): " + executable,
  );
});
// Reconnect can keep SDK actions alive without a new willAppear. Give the
// device time to wake, then replay the latest frames, including static keys.
streamDeck.devices.onDeviceDidConnect(({ device }) => {
  setTimeout(() => {
    for (const action of device.actions) {
      if (action.isKey() || action.isDial())
        void replayRender(action).catch(() =>
          streamDeck.logger.warn("Device redraw failed"),
        );
    }
  }, 750).unref();
});
refreshCoordinator.start();
process.on("uncaughtExceptionMonitor", () => {
  releaseSynthesizedKeysSync();
});
process.once("exit", () => {
  refreshCoordinator.stop();
  releaseSynthesizedKeysSync();
  codexStore.close();
});

await streamDeck.connect();
// Connect and register actions before attempting the defensive PTT cleanup.
// macOS may block an untrusted AppleScript on its Accessibility prompt; the
// cleanup is bounded and must never put Stream Deck into a plugin restart loop.
releaseSynthesizedKeysSync();
// Bundled profiles are opt-in. Never replace or switch a hand-built profile.
await refreshCoordinator.runNow();
