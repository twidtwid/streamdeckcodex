# Desktop compatibility refresh — 2026-11-14

> Historical test record. This work predates the Antigravity keys.
> For DeckMeter v0.3.1, see the [Claude Code, Codex and Antigravity layout](../README.md#build-a-33-layout)
> and [current desktop controls](macos-26.md#desktop-targeting).

Tested a local development build from the Claude integration worktree.
No repository rename, profile replacement, credential access, hooks, or model API
calls are part of this update.

## Versions and sources

Installed applications inspected: Claude 5.11492.5, Codex/ChatGPT 26.1111.21308,
Stream Deck 7.5.1 (22901); 7.6.1 was offered but not installed during QA. Dependency versions checked against the npm registry on
2026-11-14: Stream Deck SDK 3.0.4, Elgato CLI 1.10.4, Vitest 5.1.0, TypeScript
7.0.2, esbuild 0.28.2, Prettier 3.10.1, lucide-static 1.73.0, opentype.js 2.0.0,
ws 8.23.0, and @types/node 26.6.6. Runtime remains Node 24 and minimum Stream
Deck remains 7.1. Both production and full dependency audits report zero findings.

Reviewed sources, all on 2026-11-14:

- [Elgato SDK 3 migration](https://docs.elgato.com/streamdeck/sdk/upgrading/v3/):
  action settings types move to the action instance; the action union includes
  Neo; explicit settings reads no longer emit settings-change events. The plugin
  reads returned settings directly and guards key/dial-only operations.
- [Elgato getting started](https://docs.elgato.com/streamdeck/sdk/introduction/getting-started/)
  and [WebSocket changelog](https://docs.elgato.com/streamdeck/sdk/references/websocket/changelog/):
  runtime/minimum-version requirements and the newer Neo surface. No Infobar
  action is added; existing Neo key profiles remain supported.
- [Claude Desktop reference](https://code.claude.com/docs/en/desktop): dedicated
  menu shortcuts and Session Details Context card. Documented Cmd-Shift-E opens
  the nested effort menu; available options and results are then read from AX.
- [Ultra plan](https://support.claude.com/en/articles/17728952-what-is-the-ultra-plan)
  and [usage versus length limits](https://support.claude.com/en/articles/11647753-how-do-usage-and-length-limits-work):
  verified Ultra accounts have no five-hour limit; weekly and Fable allowances
  remain. A missing UI reading is not proof of unlimited usage.
- [Codex app commands](https://developers.openai.com/codex/app/commands), now
  redirected to [Commands](https://learn.chatgpt.com/docs/reference/commands):
  current app reference, checked alongside installed controls and model metadata.

## Observed changes and implementation

| Surface            | Observed mechanism                                                                                | Verification and behavior                                                                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude model       | Combined `Model: Fable 5.2 High` popup; Opus 5.5, Fable 5.2, Sonnet 5.5, Haiku 5.5 menu rows      | Parse anchored control labels, including Fast and numeric usage-multiplier suffixes. Verify the same target, draft and resulting model.                                                                             |
| Claude effort      | Nested Low, Medium, High, Extra, Max radio rows; separate Ultracode checkbox                      | Use the Desktop shortcut, sort offered rows in displayed order, select the named effort and verify it. Preserve independent Ultracode. Legacy six-position sliders still work.                                      |
| Claude Fast        | `Enable fast mode` menu toggle; `Model: Fable 5.2 Fast High` label                                | Require the offered control, then verify Fast changed and the model/draft did not. Never substitute a different model.                                                                                              |
| Claude permissions | Auto, Manual, Accept edits, Plan, Bypass; workspace confirmation on first use                     | Exact target check before menu selection and confirmation; Plan restores its recorded non-Plan mode. Nested menu/dialog traversal uses the current depth.                                                           |
| Claude quota       | Accessible Usage label still exposes Weekly/Fable on the tested account                           | Preserve period and bucket. Support bounded percentages for exposed Weekly, Session, Daily or Monthly labels. Clear removed quota after a valid active observation; background last readings explicitly say CACHED. |
| Claude context     | Unique Context card, Reorder Context control, total such as `18% used` or collapsed `Context 18%` | Read only the card total. Ignore category percentages, loading text and transcript text. Empty sessions remain NO DATA. Same-session cached readings are marked; session changes invalidate them.                   |
| Dial bars          | Remember offered option order after selection                                                     | Keep the applied position bar; invalidate previews and scales when app/session changes, or when the model changes under an effort preview.                                                                          |

Newer effort menus do not expose the independent Ultracode toggle as a dial
level. Change it in Claude; effort selection preserves its state. Current context
refresh requires the Session Details card to be exposed. The expanded Local, SSH, and Cloud results are recorded in the live audit below; capabilities are gated separately by environment.

## November Codex/ChatGPT targeting and controls

The running app is ChatGPT 26.1111.21308 (bundle `com.openai.codex`). An older
Codex.app is also installed but was not used for live acceptance. The app exposes
multiple versions of each model family; selections now bind the exact version to
its catalog slug. Chat-title menus containing “Astra” are excluded from picker
candidates. Duplicate title/description attributes are collapsed within each
control, so Plan and Dictate remain exact-label matches without merging controls.

Current host activity logs retain multiple streams and do not establish which chat
is visible. Current builds use renderer-owned route synchronization, correlated
with the running process and one supported foreground window. A composer or the
exact current approval footer is required. Complete startup and continuation
fragments establish provenance; route/activity cursors reject A → B → A changes.
Daily UTC rollover is supported. The older single-retained-view and renderer-specific
paths remain available for earlier desktop versions.

Multiple content windows and split composers remain unavailable. Missing, truncated,
oversized or otherwise incomplete process history fails closed. No clipboard or
private remote API is used. The full audit cycled permissions and tested
actual Allow once and Deny cards, all eight session keys, and the navigator dial.
See the [complete control audit](control-audit-2026-11-14.md) for current
results and distinctions between supported, unsupported and unqualified surfaces.

## Earlier validation record (superseded by full live audit)

Automated checks cover both legacy and current selectors, quota removal, period
labels, cache isolation, changed targets, setting compatibility and stale effort
previews. The five legacy Codex layouts retain their action positions and IDs. Five opt-in Master layouts have new, distinct identities and device-specific page navigation.
The fixed-provider action IDs retain `weekly` internally for compatibility; the
visible name remains Claude Left and its display follows the exposed quota.

- Full `npm run check`: 697 tests across 52 files, type checking, formatting,
  generated assets/contracts, 100 key rasters, profile design evaluation and
  Elgato validation passed. Design evaluation reports zero failures or warnings.
- Full and production dependency audits: zero vulnerabilities; dependency update
  check reports no outdated packages.
- Live Claude Local and SSH: model/effort round trips, Fast twice, Plan restoration,
  all five permission modes including Bypass, sidebar, Changes and Browser passed.
  Wrong provider/window/session/environment requests were rejected. Model, effort,
  permission, Fast and independent Ultracode states were restored.
- Local Claude context: exposed Context card read 18% used. The tested empty SSH
  session correctly had no context reading. Weekly/Fable quota remained exposed.
  A temporary draft survived an unfocused effort change and was then removed.
- Codex dial event harness: exact model and effort application, preview-before-press,
  applied position bars, Plan activation/restoration, PTT start/release and return
  to an empty composer passed. An earlier PTT run transcribed ambient speech;
  the harness now reports draft state instead of assuming a silent microphone.
- Codex Plan/Fast event harness: both modes toggled on and off through four
  exact-chat native dispatches, with both original off states restored.
- Duplicate-window live QA: two content windows were observed; composer targeting
  refused with NO_FOCUS. Only the QA-created window was closed, and the original
  window returned to a verified empty composer.
- Native regression fixtures reject ambiguous/hidden/off-owner recording controls;
  current PTT recognizes the recording strip even while the editor is absent.
  Composer observations measured roughly 1.5 seconds; their bounded timeout is
  now three seconds instead of 1.2 seconds.
- Packaged plugin version 0.3.0.3: archive integrity, 15 action registrations and
  all ten embedded profile archives validated. All ten archives are byte-for-byte
  identical to the preceding build. No installed profile was imported, replaced or switched.

This run left physical Mini and Plus acceptance open. The connected
release gate was incomplete because send/compact/workflow/new-chat actions need
isolated fixtures and proven cleanup before claiming a full hardware release.
Cloud and unsupported Claude commands were outside this initial test matrix.
Software event-harness results are not physical button testing.

## Local installation

Loaded through the existing Stream Deck development link on 2026-11-14. The
running plugin reports manifest version 0.3.0.3 on Stream Deck 7.5.1 (22901); 7.6.1 was offered but not installed during QA. Tested using
its bundled Node 24.22.1. Focus, permissions, context, model, effort, usage and
input all reached ready after startup. Switching to Claude selected its SSH Code
session and exposed Fable 5.2 / High / Weekly Fable usage; empty context stayed
empty. The prior installer was retained locally for rollback. No public
release or commit was made during this refresh.

Post-reload observation exceeded two minutes with the same plugin process and no
runtime errors. The one warning was the expected background-target rejection
while Claude was foreground; Codex focus and permissions returned to ready when
Codex was restored. No repeated timeout, crash or unexpected restart was observed.

## Follow-up: existing provider-key press behavior

The initial acceptance missed presses on the four fixed-provider keys. Claude
Left/Context fell through to the unsupported-command branch; Codex Left/Context
had rendering but no press handlers. Those were implementation defects, not a
profile migration requirement.

Codex Left now toggles weekly remaining/reset credits; Codex Context toggles
percentage/token counts. Claude Left/Context refresh read-only observations,
including cached/background and changed-session states, without attempting a
chat command or raising an unsupported warning. Missing data remains missing.

Follow-up validation: 704 tests in 53 files passed. The SDK event harness exercised
all four key-down/key-up handlers twice with Claude foreground and twice with
Codex foreground (16 presses), verified labels/toggle restoration and rejected any
alert. It also repeated that run using settings read from the eight existing
fixed-provider keys in saved profiles. These settings were empty and all action
UUIDs matched the current plugin. Profile content was read only; no profiles were
imported or replaced. Hardware button presses are still user acceptance, distinct
from these event tests.

Follow-up reload: 148 seconds of observation with no warnings or errors.
All 18 saved profile JSON files containing plugin actions remained byte-for-byte
unchanged across the reload.

## Separate Claude reset credits

Verified on 2026-11-14: Settings > Usage exposes a scoped Limit resets section
with 3 available, a Fable reset (1) and Weekly reset · 2. Code's usage popup shows
percentage and scheduled reset time, but not these balances. The helper reads
only the visible Settings/Your usage/Limit resets hierarchy, requires matching
redemption controls as structural evidence, and reconciles row counts against
the section total. It never presses a redemption control. Hidden, duplicate,
unscoped or inconsistent inventories remain unknown. Explicit empty inventory
can report zero. This account telemetry does not authorize Code-session commands.

Claude Left cycles allowance → weekly reset credits → Fable reset credits.
Counts refresh only while Usage settings is exposed and are marked CACHED after
it closes. OPEN USAGE means a reset inventory has not been observed in this plugin
run. The existing action UUID and installed profiles are unchanged.

Source reviewed 2026-11-14: [Anthropic limit resets](https://support.claude.com/en/articles/17007452-what-is-a-limit-reset).
The two credit types are kept distinct; scheduled reset times are not credit counts.

## Remote QA continuation — 2026-11-14

QA moved to the dedicated test Mac with both Mini and Plus attached. The copied
working tree passed 713 tests, design/visual checks, manifest validation and
packaging. The test build ran alongside a backup of the prior installation.
Post-reload logs remained free of warnings/errors for more than two minutes.

After unlock, the native helper read 2 weekly resets and 1 Fable reset from the
visible Usage page. The real SDK event harness passed 24 key-down/key-up cycles
across four provider keys, using settings from eight existing saved keys: three
presses with Claude foreground and three with ChatGPT foreground. It verified
weekly/Fable counts, cached counts after app switching, Codex view toggles and no
warning alerts. This is event-path QA, not proof of physical button presses.

The boolean fallback follow-up passed 727 tests in 54 files, type checking, build,
manifest validation and packaging. The 24-event live count/caching run passed
again with the fallback build. The rendered fallback was inspected at 144×144.
After installation, more than 191 seconds of logs contained no warnings/errors;
172 original saved-profile files were unchanged. Separately named copies of the
existing Plus and Mini layouts were added and activated for hardware acceptance.
The Plus preview shows the original fixed-provider keys and dial arrangement;
physical input acceptance was still pending during this test.

## Project surface gap discovered in hardware acceptance

The user's active Code Project was not a qualified Local/SSH session. Generic
UNSUPPORTED and NO DATA masked that distinction. Project model selection is now
separately targeted and verified; fixed coordinator effort shows Fixed, automatic
context shows AUTO / COMPACTION, and its visible plan quota is read. No other
Project command is enabled by this change.

The live SDK run caught an additional dial-down queue-delay bug that native helper
tests could not reveal. After correction, preview/press/release selection passed
for all four offered models and restored the original model. Wrong-project
rejection, scale rendering, fixed effort, automatic context and no-alert checks
passed in the same run.

Final Project build: 737 tests in 54 files passed, with type checking, manifest
validation and package creation. Installed on the dedicated test Mac. Actual
Stream Deck Plus preview showed Opus 5.5, Fixed effort, AUTO / COMPACTION context
and 46% weekly remaining; Mini preview independently showed AUTO / COMPACTION
and 46%. Reset inventory was refreshed and still reported 2 weekly / 1 Fable.
The user’s Project was restored with its original Opus selection. Post-reload
logs were observed for 156 seconds with no warnings/errors. Physical press
acceptance after this fix remains distinct from the successful SDK event replay.

## Final expanded audit

See the [November 14–15 control audit](control-audit-2026-11-14.md) for expanded Local/SSH/Cloud coverage, persistent reset inventory, stale context display, guarded Claude PTT, removed shared controls, and the five new Master profile archives. Historical counts above describe earlier intermediate builds.
