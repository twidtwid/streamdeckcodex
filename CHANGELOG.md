# Changelog

All notable changes to this project are documented here.

## 0.3.3 — 2026-12-21

- All 18 action tooltips identify the app, key or dial, and what happens when you press or turn it. Workflow Key is marked profile-only.
- Added [Stream Deck 8.0 AI / MCP setup](README.md#stream-deck-80-ai--mcp-setup) for the three-app layout. Choose each Approval Mode key’s app in the inspector. Existing profiles and settings are unchanged.

## 0.3.2 — 2026-12-20

- The Stream Deck + Reasoning dial now uses the exact Codex model version in the focused chat. If the model has no selectable effort levels, the dial shows **MODEL DEFAULT / N/A** and ignores turns and presses.
- Install the optional macOS 26 Codex usage helper from Terminal with one command. The bundled installer also checks status and removes the helper.

## 0.3.1 — 2026-12-20

- Publish DeckMeter for Claude Code, Codex and Antigravity as a stable download for macOS 13 and later. The installer includes a Developer ID-signed helper for Apple Silicon and Intel.
- Keep the controls, profile bindings and Accessibility helper identity unchanged. No profile migration is needed.

## 0.3.0-beta.5 — 2026-12-20

- Stream Deck Codex is now DeckMeter. Existing profiles, action IDs and the Accessibility helper keep their identifiers.
- Link to [deckmeter.dev](https://deckmeter.dev) for [support](https://deckmeter.dev/support.html) and [privacy](https://deckmeter.dev/privacy.html).
- Refresh the Marketplace gallery and social preview with the Claude, Codex and Antigravity key layouts.

## 0.3.0-beta.4 — 2026-12-20

- Build the native helper for Apple Silicon and Intel with the macOS 13 deployment target declared by the plugin.
- Refresh Lucide icons and dependencies and clarify which profiles fit each device (#74).
- Recognize ChatGPT Codex conversations on `/c/` routes. Recover usage, context and permission controls and try the next Codex binary if the first fails (#75, #76).
- Add an optional per-user LaunchAgent for Codex usage on macOS 26 and support stable signing of the Accessibility helper (#77). Release users never need to sign anything.
- Keep the Claude quota countdown visible on recent readings. Cycle through allowance, weekly credits and Fable credits, including zero balances. Read context and use the Remote Control permission submenu (#78).
- Match the three permission keys and add a consistent provider stripe across quota, context and permissions. Claude uses peach, Codex cyan and Antigravity violet (#79).

## 0.3.0-beta.3 — 2026-11-14

- Update to Stream Deck SDK 3.0.7, CLI 1.10.6, and current build and test
  dependencies; run CI and releases on the macos-15 runner.
- Add three Google Antigravity keys that read its local language server (no
  screen reading): Antigravity Left (each model group's weekly and five-hour
  quota), Antigravity Context, and Antigravity Permissions (steps the open
  conversation through the presets its composer offers: Request Review,
  Default, Auto, Turbo).
- Give Approval Mode the shared settings panel so a hand-placed key can be
  switched to Claude Code, and draw the Claude permission mode as the key's
  headline instead of a truncated caption.

- Build five new opt-in Codex + Claude Master profiles with on-key page navigation
  for every device, including Mini. Preserve the five Codex profile archives and
  all existing hand-built bindings; remove unavailable Claude approvals and
  session navigation from shared presets.
- Add verified Claude Local/SSH Send, Compact, Files, Side chat, Settings, Skills,
  new-session and unsent workflow controls. Guard PTT release against app switches,
  parent-process loss, and maximum hold time.
- Persist observed Claude weekly/Fable reset inventories in an account-scoped
  cache across plugin restart; label saved readings CACHED. Retain old Codex
  context only for its exact chat, with an explicit CACHED label.

- Audit every published control against actual Codex and Claude Code surfaces on
  the remote QA Mac; retain a per-control acceptance matrix and explicit gaps.
- Repair current Codex pane controls, folder sheets, unsaved-chat workflow drafts,
  composer-owned Send, Compact focus, session navigation and UTC log rollover.
- Handle the composer-replacing Allow once / Deny approval footer with exact
  visible ownership checks, preserving wrong-target protections.
- Handle Claude model-switch confirmations, Bypass dialog animation and collapsed
  Context cards; preserve named dial scales and saved Action-dial selections.
- Remove redundant native parsing and enable production compiler optimization
  to avoid successful app actions being reported as SDK timeouts.

- Restore press toggles on fixed Codex Left/Context keys, and refresh Claude
  Left/Context without unsupported/background alerts. Existing profile IDs and
  settings remain valid. Add live key-down/key-up coverage in both apps.

- Update to Stream Deck SDK 3.0.4, CLI 1.10.4, and current build/test dependencies;
  adapt typed settings and key/dial guards for SDK 3's expanded action types.
- Match Codex model versions exactly when the picker offers several Sol/Terra/Luna
  generations; ignore chat-title menus that happen to contain a model name.
- Recognize repeated accessibility labels for Codex Plan and Dictate controls,
  and the recording strip that replaces the editor during push-to-talk.
- Bind current Codex/ChatGPT host activity to the running process and one uniquely
  focused chat window; reject ambiguous multi-window/split views. Retain the older
  renderer-specific targeting path for earlier desktops.
- Support Claude's combined model/effort picker, nested named effort choices,
  usage-multiplier labels, and Fast labels on current models. Preserve the separate
  Ultracode toggle while changing effort; retain the legacy slider path.
- Read context from Claude's Session Details card as well as the older Usage ring.
- Add fixed Codex/Claude Left and Context actions with one heading and provider colors.
  Label the actual Claude quota period/bucket, mark background readings cached, and
  discard a cached quota when a verified active session no longer exposes it.
- Keep Claude model/effort position bars after selection and cancel effort previews
  when the model changes within the same session.
- Reuse Claude accessibility activation per process generation and regenerate
  bundled icon paths and license metadata for the dependency update.
- Preserve action UUIDs, Codex defaults, and all ten opt-in/bundled device layouts.

## 0.3.0-beta.2 — 2026-09-06

- Name Claude effort previews Low, Medium, High, Extra, Max and Ultracode; recognize
  and verify Ultracode selection instead of reporting an unavailable effort control.
- Include Bypass in permission cycling and handle its exact first-use workspace
  confirmation only after an explicit Bypass selection, with target checks.
- Restore Bypass from Plan. With no prior mode history, use Claude's marked default,
  falling back to Manual when no default is exposed.
- Keep Fast's verified Opus model restriction unchanged.

## 0.3.0-beta.1 — 2026-09-06

- Add per-action Codex / Claude Code / Follow active app bindings and app badges.
- Accept larger Desktop session metadata with bounded reads and reject locked desktops.
- Preserve existing Codex actions behind an adapter and isolate Claude targeting.
- Add verified Claude Local/SSH model, effort slider, permission cycle, Plan,
  context, weekly usage, sidebar and Changes controls; Local also supports Browser.
- Add Fast for verified Opus 5 menus, including the filled active lightning bolt.
- Exclude Bypass from cycling because it opens an additional app confirmation.
- Reject Chat/Cowork, ambiguous composers, changed targets and background actions.
- Keep Cloud, approvals, new/send/stop, compact, workflows, navigation and PTT
  unsupported in this preview. Physical Mini/Plus acceptance is pending.
- Add five opt-in shared profiles alongside the five unchanged Codex profiles.
- Stop automatically activating bundled profiles over a hand-built profile.
- Record upstream source/license research and environment-specific acceptance gates.

## 0.2.5 — 2026-10-08

### Fixed

- Agent Status and the native helper no longer show or try to resume Codex
  Guardian reviewer / subagent sub-sessions, which could fill recent-task
  slots and fail with "cannot resume a live Guardian reviewer" (reported by
  Paweł Lipkowski). Internal threads are excluded in SQL from structured
  metadata (`thread_source`, JSON `source.subagent`, `agent_path`, and
  spawn-edge children) before the 12-row limit. A user chat titled
  "Guardian" still appears. New Chat targeting uses the same user-facing
  filter.
- Map a missing, locked, or incompatible Codex SQLite database to the
  existing `UNSUPPORTED` availability state instead of throwing and blanking
  keys. Health and `npm run doctor` report the store when it is unreadable.

### Changed

- Derive Model dial families from `models_cache.json` with the existing
  slug and reasoning allow-list, falling back to Luna, Terra, Sol, and Astra
  when the cache is missing.
- Prefer `state_5.sqlite` and fall back to the highest-numbered
  `state_*.sqlite` when that default file is absent.
- Depend on `@elgato/streamdeck` 3.0.1. Pin `brace-expansion` to a patched
  override and update `fast-uri` so `npm run audit:full` and production High
  audits pass.
- Keep `test:fast` free of native helper spawns, including the Astra picker
  fixtures.

### Validation

- Added regression fixtures for Guardian sub-session exclusion, SQLite
  fail-closed reads, and cache-derived model families.
- Audited all five bundled device profiles; generated sources match their
  canonical layouts without changes.

## 0.2.4 — 2026-09-05

### Fixed

- Initialize Chromium accessibility for all composer controls, including
  background reads, permissions, and dictation. Hand-built profiles no longer
  require using a model dial first to expose the active composer.
- Refresh command, workflow, and agent-slot keys when their inspector settings
  change, preventing newly configured commands from retaining Accept artwork.
- Fill the Fast lightning bolt when its toggle confirms Fast is active; keep
  the outline when inactive or its state is unknown.
- Log distinct composer-read failures to help diagnose unavailable controls.

### Validation

- Audited all five bundled device profiles; generated sources match their
  canonical layouts without changes.
- Verified the loaded plugin reports focused-task and permission state as ready.

## 0.2.3 — 2026-09-04

### Fixed

- Add Astra to the Model dial; omit Max, which current pickers skip despite
  advertising it in the model cache.
- Read the Power control's actual segment count instead of assuming five,
  supporting both five- and six-segment ladders.
- Select the current model explicitly before changing effort, keeping Default
  Power from switching models. Existing five-segment pickers remain supported.
- Press the freshly reacquired model menu item and dismiss menus on failures.
- Initialize the Chromium or Electron accessibility tree on a picker press,
  allowing its activation delay to finish before locating the composer.
- Recognize the compact unfocused composer by its adjacent model selector,
  so changing model or effort does not require clicking into the text box.
- Toggle Fast through the visible checkbox or Speed menu and verify the state,
  preserving composer drafts instead of typing a slash command.

### Validation

- Added regression fixtures for Astra/Max payloads, six-segment readouts,
  malformed positions, stepping, and click geometry.
- All 539 tests pass. Physical-device testing confirmed model and effort
  changes without composer focus, permission cycling, Fast toggling, and PTT.

## 0.2.2 — 2026-09-02

Updated for the new Codex model navigation: Codex 26.818 replaced the
Model/Effort menus with a **Select model** submenu and a five-segment
**Power** control, and the model and reasoning dials, Ultra included, follow
it again. Also a simplification pass: smaller public tree, behavioral tests,
and no native spawns while Codex is unreachable.

### Fixed

- Model and reasoning dials work again with the current Codex picker: the
  live state is read from the picker title, models are chosen from **Select
  model**, and effort is stepped through the five-segment **Power** control
  one segment at a time with the readout verified after every click, so
  ladders that skip rungs (Sol ends at Ultra) still reach every level the
  catalog offers. Picker transactions get the same 12-second budget as the
  verified mode toggle.
- Permissions cycle only through the modes Codex offers, so Full Access cycles
  back to Ask when no Custom mode exists, and the one-time Full Access
  confirmation is optional.
- `qa:store` could not start on any Node version; it now runs through the
  same bundler as the doctor.
- The build-pipeline test skipped the keypad-profile generator check and
  overwrote the shipped bundle with a fixture commit.
- Manifest and property-inspector copy: the Reasoning dial previews on
  rotate, the Usage and Context action-list icons were swapped, and the
  navigator no longer claims touch-strip gestures.

### Changed

- A failed native composer observation now counts toward the same 2.5-second
  cadence as a successful one, so an unreachable or backgrounded Codex no
  longer spawns the helper on every tick.
- The account-usage fetch runs off the refresh tick's critical path; keys
  render the last cached value. After plugin start the Quota key shows
  `NO DATA` until the first app-server usage read completes (bounded by its
  five-second timeout) instead of delaying the first tick.
- Health collection summarizes cached state on the tick; `npm run doctor`
  still observes the composer and usage live before summarizing.
- The app server now receives the real plugin version in `clientInfo`.

### Removed

- Unreachable control paths (AppleScript menu shortcuts, unused picker and
  mode readers, the `deep-links` module), the `input-dump` native
  diagnostic, a duplicate QA harness and log parser, the internal progress
  dashboard, `PROGRESS.md`, the `marketplace/submission` copy, and the
  one-off app-icon extractor with its two dependencies.

## 0.2.1 — 2026-09-02

### Fixed

- Repair the bundled native helper's executable permission before spawning it;
  Elgato's plugin packer stores the helper as `0644` in fresh installs.
- Document the separate `trampoline_handler` Accessibility grant used by
  Stream Deck 7.5 to launch plugin processes.

## 0.2 — 2026-09-01

First public beta.

### Changed

- Generated model-specific profiles for Stream Deck, Mini, Neo, and XL from
  the same 50-key contract as Stream Deck +, with Live Controls first on
  button-only devices.
- Bounded every child process: app-server and native output caps, request
  timeouts, and TERM/KILL escalation with confirmed reaping.
- Split the native helper into targeting, Accessibility, composer-control,
  model, fixture, and dispatch modules.
- Cached live composer observations for 2.5 seconds with incremental
  desktop-log witness reads.
- Consolidated the connected dial and mode QA transport and moved runtime
  activity under the ignored `.cache/` directory.
- Reason-coded Permissions, Usage, and Context failures replaced the
  ambiguous `Unknown` state, and the doctor reports the same codes.

### Fixed

- The verified FAST transaction uses a 12-second bridge timeout.
- The mode-QA proxy uses Stream Deck's embedded Node runtime.

## 0.1.0-beta.1 — 2026-07-26

First friend-test beta.

### Included

- Generated model-specific profiles for Stream Deck, Mini, Neo, XL, and Stream
  Deck +, all sourced from the same 50-key contract
- Live Codex chat status, usage, context, and permission mode
- FAST, Plan, push-to-talk, Compact, New Chat, New Project, and YEET controls
- Agent, Action, Model, and Reasoning dials on Stream Deck +
- Automatic button-only layouts that place Live Controls first, Agents &
  Sessions second, and preserve every workflow key
- Local-only architecture with no separate credentials or telemetry

### Compatibility

- macOS 13 or newer
- Stream Deck 7.1 or newer
- Codex desktop
- Stream Deck + hardware-tested
- Button-only profiles pass automated and Elgato validation and await their
  first independent hardware test
