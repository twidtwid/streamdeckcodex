# Architecture

See [macOS runtime and controls](docs/macos-26.md) for the optional usage agent, Accessibility boundaries and current desktop targeting.

DeckMeter registers actions in TypeScript, renders their state as SVG and uses
a signed Swift helper for macOS Accessibility. The helper's filename and the
`com.todd.streamdeckcodex` UUID are shared across providers for compatibility.

| App and stripe                 | Usage and context                                                                                 | Permission changes                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Claude Code · peach `#FFB59E`  | Visible quota, reset credits and context. A matched local transcript can supply tokens used.      | Verify the foreground Code session and its picker or Remote Control submenu.                     |
| Codex · cyan `#33D9FF`         | Local app-server usage or optional snapshot. Chat-specific token records or a visible percentage. | Check the focused Codex chat and verify the resulting composer mode.                             |
| Antigravity · violet `#D08AFF` | Read-only quota and conversation metadata from its local language server.                         | Select and verify an offered composer preset through Accessibility, including in the background. |

DeckMeter has no cloud service or telemetry. It never writes directly to
Codex's database, rollouts or configuration. The app-server also supplies
model metadata and handles supported task-setting updates.

## Source layout

| Path                                                         | Responsibility                                                                                            |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `src/plugin.ts`                                              | Action registration, profile activation, serialized refresh lifecycle, cleanup                            |
| `src/types.ts`                                               | Shared snapshot and record types                                                                          |
| `src/actions/`                                               | Stream Deck key and dial event handlers, one file per action                                              |
| `src/lib/codex-store.ts`                                     | Read model for tasks, live composer state, context, model, reasoning, and usage                           |
| `src/lib/codex-ui-control.ts`                                | Typed bridge to the native Accessibility helper                                                           |
| `src/lib/automation.ts`                                      | Command dispatch, workflow launch, and the push-to-talk lifecycle                                         |
| `src/lib/input-release-guard.ts`                             | Idempotent held-input release ledger used by push-to-talk                                                 |
| `src/lib/app-server-rpc.ts`                                  | Bounded JSON-line transport to `codex app-server`                                                         |
| `src/lib/app-server.ts`                                      | Allowed app-server operations and Codex binary discovery                                                  |
| `src/lib/bounded-process.ts`                                 | Output caps and TERM/KILL/reap lifecycle shared by child processes                                        |
| `src/lib/desktop-active.ts`                                  | Focused-thread witness from the Codex desktop logs                                                        |
| `src/lib/rollout-status.ts`                                  | Rollout JSONL reduction into idle/running/unread/needs-input/error                                        |
| `src/lib/providers/claude.ts`, `native/Claude.swift`         | Claude Code controls, session matching, quota and context                                                 |
| `src/lib/antigravity.ts`, `native/Antigravity.swift`         | Google Antigravity quota and context over its local server; composer permission preset over Accessibility |
| `src/lib/context.ts`, `usage.ts`                             | Token-context and account-usage parsing and availability                                                  |
| `src/lib/model.ts`, `reasoning.ts`                           | Model catalog filtering and dial preview/apply state                                                      |
| `src/lib/availability.ts`                                    | `Availability<T>` and the reason-code vocabulary every surface shares                                     |
| `src/lib/health.ts`                                          | Health snapshot and transition logging                                                                    |
| `src/lib/commands.ts`, `workflows.ts`, `keycap-workflows.ts` | Static catalogs of commands, dial commands, and keycap workflows                                          |
| `src/lib/chat-label.ts`                                      | Compact session labels for keys and the touch strip                                                       |
| `src/lib/visuals.ts`                                         | SVG key renderers, dial feedback shapes, and the status palette                                           |
| `src/lib/render-cache.ts`                                    | Deduplicated, serialized key and dial transport                                                           |
| `src/lib/refresh-coordinator.ts`                             | Serial tick runner that collapses overlapping refreshes                                                   |
| `src/lib/bundled-profiles.ts`                                | Device-type to profile mapping and activation checks                                                      |
| `src/lib/build-info.ts`                                      | Build identity injected by the bundler                                                                    |
| `src/lib/lucide-paths.ts`, `wordmark-paths.ts`               | Generated icon and wordmark path data                                                                     |
| `native/Accessibility.swift`                                 | Accessibility traversal and element helpers                                                               |
| `native/Targeting.swift`                                     | Exact frontmost task/window witnesses and incremental continuity checks                                   |
| `native/ComposerControls.swift`                              | Picker, composer, mode, permission, PTT, and workflow operations                                          |
| `native/Models.swift`                                        | Native request, response, snapshot, and error types                                                       |
| `native/Fixtures.swift`                                      | Compiled native fixture entry points used by acceptance tests                                             |
| `native/main.swift`                                          | Native command allow-list and CLI dispatch                                                                |
| `profile-src/`                                               | `profile-contract.json` (the 50-key source of truth) and generated device profiles                        |
| `com.todd.streamdeckcodex.sdPlugin/`                         | Manifest, action artwork, property inspector, and the `ptt-guard.mjs` watchdog                            |
| `scripts/`                                                   | Generated assets/profiles, packaging, release validation, and connected QA                                |
| `marketplace/`, `assets/`                                    | Maker Console media and the fonts and photos the generators use                                           |
| `test/`                                                      | Unit, compiled-native, event-path, profile, visual, and safety regression tests                           |

## Codex refresh flow

The refresh coordinator runs every 1.25 seconds and collapses overlapping ticks
into one queued refresh. Cheap task/status data can update every tick. The more
expensive live-composer Accessibility observation is cached for 2.5 seconds.
Its first read captures a witness across the bounded local activity sources;
subsequent reads inspect only bytes appended since those saved cursors. A focus
or file-continuity change invalidates the witness and forces one full recapture.
A failed observation counts toward the same cadence as a successful one, so an
unreachable Codex never raises the spawn rate. On macOS with the default Codex home, a fresh account snapshot from the optional per-user LaunchAgent takes priority over the 30-second direct RPC cache. The agent runs once a minute outside Stream Deck. A missing, invalid or five-minute-old file returns control to the bounded RPC and rollout fallback. Keys render the last cached value while an RPC is in flight.

User actions do not rely on that background cache as proof of a mutation. Each
chat-targeted action captures or verifies the exact visible task/window, refuses
unsafe drafts where required, performs one bounded operation, and rereads the
visible UI before displaying success.

## Safety invariants

- Native commands are a fixed allow-list; action payloads cannot execute shell
  commands.
- Codex Model, Reasoning, Plan, FAST, Permissions, PTT, and workflow operations are
  scoped to the frontmost primary Codex chat. Claude controls require the
  foreground Code tab. Antigravity requires an unambiguous composer for preset changes.
- Dial rotation changes only local preview state. A press performs at most one
  apply transaction.
- Synthesized key or mouse input is not used for PTT. The out-of-process
  `ptt-guard.mjs` watchdog stops dictation if the plugin dies, the page
  changes, or the maximum hold elapses. Legacy key-up cleanup is release-only
  and idempotent.
- Child stdout and JSON-line responses have hard caps. stderr is retained only
  as a bounded tail. Timeout and shutdown paths close stdin, escalate from TERM
  to KILL, and confirm process exit.
- Expected unavailability is rendered as an explicit reason; it is never
  converted into a success state or borrowed from another chat.
- Runtime activity belongs under `.cache/` and is never committed.

## Build and verification

`npm run check` regenerates and verifies assets/profiles, compiles every Swift
source, checks formatting and types, runs the automated suite and visual atlas,
builds the plugin bundle, and invokes Elgato's validator. `npm run
release:verify` adds dependency audits, documentation checks, packaging, and a
read-only doctor report. Connected mutation QA is deliberately separate; see
[QA.md](QA.md).

## Desktop provider boundary

`ProviderAction` routes shared Claude Code and Codex events using per-action settings. `CodexProvider`
retains the established action/store/native stack and filters its refresh collection
to Codex-bound controls. `ClaudeProvider` uses the same bounded native invocation
transport with separate Claude selectors and identity checks. A shared queue prevents
menu transactions from overlapping; exact provider/window/session/environment identity
scopes previews and remembered Plan modes. Key release returns to the adapter that
received key down, even if the foreground app changes.

Automatic bindings have no fallback when another app is foreground. Default legacy
settings bind to Codex. Provider badges are composed by the existing render cache,
so unchanged transports remain deduplicated. The profile builder derives a second
opt-in set with distinct identities and automatic provider settings from the same
canonical profile sources. No second profile contract is maintained.

## Antigravity actions

`src/actions/antigravity.ts` registers three dedicated keys outside the shared
provider picker. Left advances a per-key cursor through the model groups and
their available weekly and five-hour buckets. Context requests a refresh.
The store caches quota for 30 seconds and conversation metadata for three.

The store finds a running daemon under `~/.gemini/antigravity/daemon/` and
sends its per-launch CSRF token only to the loopback port in the descriptor.
The three read operations are `RetrieveUserQuotaSummary`,
`GetAllCascadeTrajectories` and `GetCascadeTrajectoryGeneratorMetadata`.
Context uses the most recent view time, falling back to modification time,
and compares estimated usage with the reported window size. A missing daemon
clears the readings. Permissions uses a separate native read or cycle command.
A quota result never authorizes a menu change.
