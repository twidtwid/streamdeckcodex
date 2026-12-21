# Stream Deck Codex Companion

[![CI](https://github.com/twidtwid/streamdeckcodex/actions/workflows/ci.yml/badge.svg)](https://github.com/twidtwid/streamdeckcodex/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Control Codex on macOS with Stream Deck keys for chat status, commands,
workflows, approvals, usage, and context. Stream Deck + adds four live dials.

[Download stable v0.2.5 for Codex](https://github.com/twidtwid/streamdeckcodex/releases/tag/v0.2.5) ·
[Install](#install-from-github) · [Find your device profile](#included-codex-profiles)

> **v0.3.0-beta.3 development preview** adds Claude Code Desktop support.
> This branch targets Claude Desktop 5.11492.5, Codex/ChatGPT 26.1111.21308,
> and Stream Deck SDK 3.0.7. Physical Mini and Plus testing is pending for this build.
> See the [research and capability matrix](docs/claude-integration-research.md).
> See the [November compatibility record](docs/desktop-compatibility-2026-11.md) and
> [complete sagan control audit](docs/sagan-control-audit-2026-11-14.md).
>
> Every action offers **Codex**, **Claude Code**, or **Follow active app**.
> Missing settings preserve Codex behavior. Opt-in `streamdeckai-*` profiles follow
> the foreground supported app and label each control; `streamdeckcodex-*` profiles
> retain their original bindings. Import shared profiles explicitly.
> The plugin never switches or replaces a hand-built profile automatically.
>
> Claude targets the **Code** tab only. Claude controls require that app in front,
> including pinned Claude controls. Unsupported features show **UNSUPPORTED**,
> missing readings show **NO DATA**, and old observations show **STALE**.
> No hooks, API keys, credential extraction, or companion daemon are required.
>
> On Codex/ChatGPT 26.1111, controls currently require one unambiguous chat window.
> Multiple windows/split views or missing startup activity history show unavailable.
> See the November QA record for the exact targeting limits.

| Claude capability                                    | Local       | SSH         | Cloud       |
| ---------------------------------------------------- | ----------- | ----------- | ----------- |
| Model / effort / permissions / Plan / Fast           | Verified    | Verified    | Verified    |
| Context / quota                                      | Exposed UI  | Exposed UI  | Exposed UI  |
| Sidebar / Changes / Browser / Files                  | Verified    | Verified    | Verified    |
| Send / Compact / Settings / Skills / Side chat / PTT | Verified    | Verified    | Verified    |
| New chat / workflow drafts in current workspace      | Verified    | Verified    | Verified    |
| Approval buttons / session navigation / New Project  | Unavailable | Unavailable | Unavailable |

Local, genuine SSH, and classic Cloud were qualified separately on sagan.
Cloud workflow creation requires its visible Environment card and a single
repository so the destination can be verified. The new draft uses the branch
selected in Claude’s new-session composer and remains unsent for review.

Claude Code **Projects** have separate support: the model dial selects the models
actually offered by the project picker; the coordinator's effort is **Fixed**.
Claude Context shows **AUTO / COMPACTION** when the project explicitly reports
that behavior, and Claude Left reads its visible plan quota. Other Project
controls remain unavailable. Project model changes
verify the same project/window and unchanged draft before and after selection.

Permission cycling includes every offered mode, including Bypass. Selecting Bypass
also confirms Claude's workspace-specific first-use dialog. Plan restores the last
observed non-Plan mode, including Bypass; without history it uses Claude's marked
Default, or Manual if no default is exposed. Current effort menus offer Low, Medium,
High, Extra and Max. Ultracode is now an independent toggle, preserved by effort
changes; older six-level sliders remain supported. Fast requires the actual offered
toggle and a verified state change; it never substitutes a different model.

Use **Codex Left**, **Claude Left**, **Codex Context**, and **Claude Context** for
fixed-provider keys. Codex Left toggles capacity/reset credits on press; Codex
Context toggles percentage/token counts. Claude Left cycles allowance, weekly reset credits, and Fable reset credits.
Reset counts refresh from Claude Settings → Usage while visible and stay marked
CACHED afterward, including after plugin restarts. The cache is scoped to the signed-in account. OPEN USAGE means no balance has been observed yet. Claude
Context refreshes its exposed reading on press. Each
uses one readable heading and a provider color. Claude
quota reads the actual period and bucket exposed by Code; it does not imply an
account-wide percentage. Last readings remain visible in the background with
**CACHED** on Claude keys. An observed removal of a quota clears its old value.
Codex retains the last known context for the exact chat and marks old readings CACHED.
If the account refresh fails, Codex Left shows **CACHED** for up to one hour
after the last reading and **STALE** afterward. Health reports the refresh error.
When local token counts are missing or stale, Codex Context can use the focused
composer's context indicator. That indicator supplies a percentage only.

Claude Context uses the visible usage control or Context card first. For a verified
local Code session, it can also show **TOKENS USED** from the last assistant turn.
The local usage record omits the window size. A Claude Permissions key marked
**CACHED** shows the last verified mode. Bring Claude to the foreground to change it.

Anthropic removed the five-hour limit for verified Ultra accounts; weekly and Fable
weekly limits remain. See [Ultra plan limits](https://support.claude.com/en/articles/17728952-what-is-the-ultra-plan).

This is an unofficial community project. It is not affiliated with or endorsed
by OpenAI, Anthropic, Work Louder, Elgato, or Corsair, and it includes no proprietary
OpenAI artwork or source.

![Stream Deck Codex Companion running on a Stream Deck +](assets/hardware/stream-deck-plus.jpg)

> **Hardware testing** covers earlier Stream Deck + builds. The Stream Deck,
> Mini, Neo, and XL profiles pass automated checks and Elgato validation.
> These button-only profiles remain in beta pending independent hardware tests.

## Install from GitHub

Requirements:

- macOS 13 or newer
- [Codex desktop](https://openai.com/codex/) installed and signed in, or Claude Desktop for the preview
- Stream Deck 7.1 or newer
- Stream Deck, Stream Deck Mini, Stream Deck Neo, Stream Deck XL, or Stream
  Deck +; dials require Stream Deck +

1. Choose a [release](https://github.com/twidtwid/streamdeckcodex/releases).
   Stable v0.2.5 includes Codex profiles. Claude Code requires a preview build.
2. Download `com.todd.streamdeckcodex.streamDeckPlugin` from that release.
3. Double-click the downloaded file and approve installation in Stream Deck.
4. Open Codex and select a chat, or select an existing Claude Code session and choose Claude Code in the action inspector.
5. In **System Settings → Privacy & Security → Accessibility**, grant
   access to **Elgato Stream Deck** and, when listed, its
   **trampoline_handler** helper. Stream Deck 7.5 launches plugin processes
   through that helper, so macOS may require both entries.

No API key, account token, background service, or separate Codex CLI
installation is required.

### Included Codex profiles

The editable profile for the connected model should install automatically.
Stream Deck + opens on Agents & Sessions, followed by Live Controls, then the
five workflow pages. The button-only layouts (Stream Deck, Mini, Neo, XL) open
on Live Controls, followed by Agents & Sessions, then the workflow pages. Mini
splits sections across additional pages (twelve in total) to fit its six keys
without dropping actions.

If no profile appears, open the asset for your exact model from the same release.

| Hardware         | Keys (columns × rows) | Dials | Manual profile asset                            |
| ---------------- | --------------------- | ----- | ----------------------------------------------- |
| Stream Deck      | 5 × 3                 | —     | `streamdeckcodex-stream-deck.streamDeckProfile` |
| Stream Deck Mini | 3 × 2                 | —     | `streamdeckcodex-mini.streamDeckProfile`        |
| Stream Deck Neo  | 4 × 2                 | —     | `streamdeckcodex-neo.streamDeckProfile`         |
| Stream Deck XL   | 8 × 4                 | —     | `streamdeckcodex-xl.streamDeckProfile`          |
| Stream Deck +    | 4 × 2                 | 4     | `streamdeckcodex-plus.streamDeckProfile`        |

**Neo and Plus** both have eight keys. The Neo profile uses only the keys
and leaves the Infobar unchanged. The Plus profile also maps the four dials.

**Corsair GALLEON 100 SD** has [12 keys and two dials](https://docs.elgato.com/streamdeck/sdk/guides/devices/#galleon-100-sd).
There is no bundled Galleon profile. If the Stream Deck app recognizes the
keyboard, try placing individual actions in a new profile for that device.
Galleon controls have not been verified on macOS.

### Shared profiles in the preview

For builds that include `streamdeckai-*` assets, replace `streamdeckcodex-`
with `streamdeckai-` in the filenames above. These are the **Codex + Claude Master** profiles,
with separate Live controls, Workspace, and Workflow pages. Every page reserves
its last two keys for Previous and Next, including Mini. Plus keeps Workflows,
Actions, Model, and Effort on its four dials. The four quota/context keys remain
pinned to their named provider; other controls follow the foreground app.

The masters omit Claude's unavailable approval buttons, session navigator, and
New Project. The Actions dial skips unavailable commands on the current surface.
Workflows insert a reviewable draft in the current folder or verified Cloud repository; they never submit it.
The five original Codex archives and existing hand-built profiles are preserved.
Master profiles have distinct identities and import separately; they never
replace or automatically switch an existing profile.

### Codex profile layout

Live Controls contains FAST, Permissions, PTT, Quota, YEET, New Project,
Compact, and Context. Agents & Sessions contains six live chat slots, New Chat,
and Plan; the Agent Status action supports up to eight slots if you add keys.
The remaining sections are Git & Delivery, Code Quality, Decisions, Workspace,
and Codex Panels.

Reinstalling a profile creates another copy instead of overwriting personal
changes. Remove an older test copy in Stream Deck's Profiles settings if you no
longer need it.

All 50 key actions are present on every button-only profile. Model, Reasoning
Effort, and Agent Navigator are dial-only; the key experience does not depend
on them. Hold PTT while speaking and release the key to stop.

Please include the exact Stream Deck model, macOS version, Stream Deck version,
Codex version, and the failing action when
[reporting a beta issue](https://github.com/twidtwid/streamdeckcodex/issues/new?template=bug_report.yml).

## What it does

- Shows up to eight recent Codex chats (six on the bundled pages) with live
  idle, running, unread, needs-input, error, and focused states.
- Opens the exact chat represented by a key or dial.
- Toggles FAST and Plan only after verifying the visible Codex result.
- Cycles the focused chat's real permission choices in the order Codex
  offers them (Ask, Approve, Full Access, and Custom when a chat has one).
  Entering Full Access handles Codex's one-time confirmation and verifies the
  result.
- Provides guarded push-to-talk, New Chat, New Project, Compact, Review,
  Browser, Files, Side chat, Settings, and other Codex commands.
- Launches named PR review, debugging, refactoring, testing, Git, and code
  workflows in the focused workspace.
- Displays weekly quota, banked resets, and focused-chat context from local
  Codex data.
- On Stream Deck +, previews and applies Model and Reasoning selections with
  live dial feedback. Available models and reasoning levels come from the
  signed-in Codex model catalog; Ultra appears only when the selected model
  advertises it.
- Provides an optional read-only Companion Health action and `npm run doctor`
  report. The Health action is not placed on any bundled page; add it from the
  action list, and press it to cycle through focus, permissions, context,
  model, reasoning, usage, and input.

### Google Antigravity keys

Three keys read [Google Antigravity](https://antigravity.google) and need no
settings. Find them in the action list as **Antigravity Left**, **Antigravity
Context**, and **Antigravity Permissions**.

| Key                     | Shows                                                         | Press                                   |
| ----------------------- | ------------------------------------------------------------- | --------------------------------------- |
| Antigravity Left        | One quota bucket: a model group's weekly or five-hour limit   | Step to the next bucket                 |
| Antigravity Context     | Context left in the conversation viewed most recently         | Refresh now                             |
| Antigravity Permissions | The open conversation's preset, as named in its composer menu | Request Review → Default → Auto → Turbo |

Usage and context come from Antigravity's own language server on `localhost`,
using the port and per-launch token it writes under
`~/.gemini/antigravity/daemon/`; nothing is read from the screen and no account
credential is touched. Permissions drive the preset menu in the conversation's
composer through macOS Accessibility, and report success only once that menu
shows the chosen preset. Antigravity does not need to be in front. The keys
show **NOT OPEN** while Antigravity is closed.

### Live status colors

| State                       | Color     |
| --------------------------- | --------- |
| Idle                        | `#FFFFFF` |
| Unread completion           | `#9BF396` |
| Thinking or running         | `#9CD5FE` |
| Approval or answer required | `#FFD0B8` |
| Error                       | `#FF7373` |
| Empty slot                  | Off       |

### Stream Deck + dials

| Dial      | Turn                                            | Press                          |
| --------- | ----------------------------------------------- | ------------------------------ |
| Agent     | Browse recent chats                             | Open selected chat             |
| Action    | Select a curated Codex action                   | Run the displayed action       |
| Model     | Preview available Luna/Terra/Sol/Astra families | Apply once to the focused chat |
| Reasoning | Preview a level supported by that model         | Apply once to the focused chat |

Touch-strip taps and holds are intentionally inert so a page swipe cannot run a
command accidentally.

## macOS Accessibility

Commands that operate Codex's visible UI need Accessibility permission for the
Stream Deck App and, on Stream Deck versions that use it to launch plugins, the
listed `trampoline_handler` helper. The native helper has a fixed allow-list;
it cannot execute an arbitrary shell command.

Plan, FAST, Model, Reasoning, and Permissions reread the visible Codex control
before reporting success. If Codex changes focus, contains a draft where that
would be unsafe, or does not expose the expected control, the action fails
closed and displays an alert.

Current Codex builds may expose the empty composer hint as its accessibility
value. The composer's Model/Effort picker shows the live state in its title,
offers models under **Select model**, and sets effort with a model-dependent
**Power** control whose ladder depends on the chat. The companion reads the
title without opening anything, selects models from that list, and steps the
Power control using the segment count in its readout. Cache-only Max is omitted
because current pickers skip it. The companion selects the current model explicitly before changing
effort, refuses a segment that changes the model, and verifies the visible title
after each apply. Five- and six-segment readouts are supported. The task must
be active, but the composer does not need a blinking cursor.

Push-to-talk uses the focused composer's native **Dictate** accessibility
control and does not hold a keyboard shortcut. The watchdog verifies that
**Stop dictation** appears before reporting a successful start. Releasing the
key, leaving the page, stopping the plugin, losing the parent process, a failed
start, or the 60-second maximum hold invokes the native stop path. A bounded
legacy key-up cleanup remains only to recover from older installed builds that
may have left a modifier pressed.

## Privacy and security

The plugin runs locally and:

- opens Codex's local SQLite index read-only with `PRAGMA query_only`;
- reads bounded tails of recent Codex rollout and desktop-log files;
- matches Claude Desktop session metadata to the local CLI session ID and reads
  up to 1 MiB from that transcript's tail when the UI lacks a context reading;
- uses the Codex App's bundled local app-server for account limits and model
  metadata;
- uses documented `codex://` links and user-authorized macOS UI automation;
- never writes Codex's SQLite database, rollouts, config, or App files;
- has no analytics, telemetry, independent network service, credential prompt,
  or direct credential access.

The plugin package is immutable at runtime and does not read its own manifest,
which keeps it compatible with Elgato Marketplace DRM packaging.

See [SECURITY.md](SECURITY.md) for private vulnerability reporting.

## Troubleshooting

### A key displays an alert or does nothing

1. Confirm Codex is open with a chat selected.
2. Confirm Stream Deck is enabled under macOS Accessibility.
3. Clear any unsent draft before using Plan. FAST uses the picker control and preserves drafts.
4. Press the key again while the intended Codex window is visible.

The plugin refuses ambiguous focus instead of sending input to another chat.

### Permissions shows a failure reason

Open the intended Codex chat and keep its composer frontmost, then press
Permissions again. The key reads the visible composer; it does not guess from
saved configuration or another chat. Instead of a success state it shows one of
these causes, which the Health action and `npm run doctor` report as the
matching reason code:

| Key label     | Reason code          | Meaning                                               |
| ------------- | -------------------- | ----------------------------------------------------- |
| `No Chat`     | `no-focus`           | No focused primary Codex chat was found               |
| `Background`  | `codex-background`   | Codex is not the frontmost app                        |
| `Access`      | `accessibility`      | macOS Accessibility permission is missing             |
| `Stale`       | `stale`              | The newest local data is older than the freshness cap |
| `Unsupported` | `unsupported-schema` | Codex exposed data in a shape this build cannot read  |
| `Timeout`     | `timeout`            | The native read did not finish within its budget      |
| `Wrong Chat`  | `target-mismatch`    | Focus moved to a different chat during the read       |
| `Busy`        | `busy`               | A draft or an in-flight operation blocked the read    |
| `No Data`     | `not-exposed`        | Codex did not expose the control at all               |

### No profile appeared

Open the [matching profile](#included-codex-profiles) from your release. If
the model-specific profile still does not appear, confirm the Stream Deck App
recognizes the device, then include its exact model in a beta bug report.

### Usage or Context shows no data

Usage needs a working signed-in Codex App session. Context needs a recent token
snapshot from the focused chat. Both display no data rather than borrowing a
value from another chat. Run:

```sh
npm run doctor
```

The report gives one of the reason codes from the table above. It is local and
omits task IDs, titles, prompts, transcripts, URLs, and full paths by default;
pass `--include-paths` to include the resolved install path, and `--json` for
the machine-readable form.

### Optional macOS usage agent

When the Codex CLI works in Terminal but account usage stays cached in Stream
Deck, run this from a stable source checkout after `npm ci` and `npm run build`.
Use the default Codex home and a signed-in Codex app or the Homebrew CLI.

```sh
job=com.todd.streamdeckcodex.usage-helper
plist="$HOME/Library/LaunchAgents/$job.plist"
mkdir -p "$HOME/Library/LaunchAgents"
node scripts/usage-agent.mjs | plutil -convert xml1 -o "$plist" -- -
launchctl bootstrap "gui/$(id -u)" "$plist"
launchctl print "gui/$(id -u)/$job"
```

The job runs at load and every 60 seconds in the user session. It reads
`account/rateLimits/read` and atomically publishes only numeric usage fields,
timestamps and source labels to `~/.cache/streamdeckcodex/codex-usage.json`
(mode 0600). The plugin skips the usage subprocess while the file is under
five minutes old. If a refresh fails, the last good file remains until
the direct RPC and cached fallback take over. A custom `CODEX_HOME` bypasses
this shared file. After switching accounts, remove the old snapshot and
restart the job. The plist contains absolute paths. Regenerate it after
moving the checkout or changing the Node installation.

To uninstall, run `launchctl bootout "gui/$(id -u)/$job"` in the same shell,
then move the plist and cached JSON to Trash.

### Signing local builds

Set `STREAMDECKCODEX_CODESIGN_IDENTITY` to an available Developer ID Application
or Apple Development signing identity before `npm run build`. The build signs
and verifies `bin/codex-ui-control` with a stable identifier. Choose the
same identity on subsequent builds. Leave the variable unset for the default
local build. Signing does not grant Accessibility. If needed, enable the
new helper once in System Settings → Privacy & Security → Accessibility.

### Reporting a bug

Use the [bug report
template](https://github.com/twidtwid/streamdeckcodex/issues/new?template=bug_report.yml).
Do not attach Codex transcripts, rollout files, credentials, or private paths.
Include the plugin build SHA printed by `npm run doctor -- --json`.

## Known limitations

- Codex does not publish a stable desktop command API for every action, so some
  controls depend on documented shortcuts and visible accessibility labels.
- A Codex UI or local-schema update can require a companion update; failures
  are explicit and never shown as successful.
- Accept and Reject act on the currently visible approval or question. Read the
  request in Codex before accepting it.
- Unread acknowledgement is companion-local and resets when the plugin process
  is replaced.
- Stream Deck preserves customized profiles during plugin upgrades; profiles
  do not auto-update in place.
- The companion never fetches remote transcripts. For chats without a local
  record, context and permissions depend on a supported Desktop route and
  visible controls in a single focused window. Model and effort still require
  local state. Account usage works independently.
- Antigravity keys are not part of "Follow active app" or the bundled profiles;
  add them from the action list. With several Antigravity conversations open in
  one window, the Permissions key fails closed rather than guess.

## Build from source

Development requires Node.js 24, the Xcode command-line tools (for `swiftc`),
librsvg, and ImageMagick. Stream Deck runs the plugin on its own embedded
Node 24, so verify on Node 24 before a release even when a newer Node is on
your PATH.

```sh
git clone https://github.com/twidtwid/streamdeckcodex.git
cd streamdeckcodex
npm ci
npm run check
npm run link
```

Useful commands:

```sh
npm run check       # formatting, types, tests, visual QA, build, validation
npm test            # build the native helper, then run every test
npm run test:fast   # unit tests only; no native helper or subprocesses
npm run pack        # create dist/com.todd.streamdeckcodex.streamDeckPlugin
npm run qa:design   # render and evaluate every profile key
npm run doctor      # read-only installed/runtime health and build identity
```

Run a single test file with `npx vitest run test/<name>.test.ts`.

### Environment variables

| Variable                     | Read by        | Effect                                                          |
| ---------------------------- | -------------- | --------------------------------------------------------------- |
| `CODEX_HOME`                 | plugin, doctor | Codex home directory (default `~/.codex`)                       |
| `CODEX_SQLITE_HOME`          | plugin, doctor | Directory or file for `state_5.sqlite`; overrides `config.toml` |
| `CODEX_UI_CONTROL`           | plugin, doctor | Path to the native helper (default `bin/codex-ui-control`)      |
| `STREAMDECK_CODEX_BIN`       | plugin, doctor | Codex CLI used for the local app-server usage read              |
| `STREAMDECK_PTT_MAX_HOLD_MS` | push-to-talk   | Maximum hold before dictation stops (default 60000)             |
| `STREAMDECK_CODEX_ROOT`      | doctor         | Repository root the doctor reports against                      |

The plugin sets `STREAMDECK_PTT_TARGET_RUNNER` and
`STREAMDECK_PTT_WITNESS_TOKEN` for its own push-to-talk guard; they are not
user settings.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the runtime boundaries, source
layout, polling model, and safety invariants.

The connected mutation gate is intentionally separate from CI and fails closed
unless it can prove a disposable fixture, exact foreground chat, empty
composer, and cleanup. See [QA.md](QA.md) before running connected QA.

## Release checklist

```sh
npm ci
npm run release:verify
```

`release:verify` runs full and production dependency audits, generated-source
parity, type/unit/native/visual checks, the official Elgato validator, package
creation, documentation checks, and a read-only doctor report. Connected
mutations remain separate and must be run explicitly with
`npm run release:verify:connected` only after the visible composer is empty.

Pushing a `v*` tag runs `release:bundle` in GitHub Actions and publishes the
release. It contains:

- `com.todd.streamdeckcodex.streamDeckPlugin`
- `streamdeckcodex-stream-deck.streamDeckProfile`
- `streamdeckcodex-mini.streamDeckProfile`
- `streamdeckcodex-neo.streamDeckProfile`
- `streamdeckcodex-xl.streamDeckProfile`
- `streamdeckcodex-plus.streamDeckProfile`
- `SHA256SUMS.txt`
- release notes naming supported macOS, Stream Deck, and Codex versions

The package includes this project's MIT license and complete license texts for
bundled runtime dependencies. Elgato's CLI validates the manifest and package
before creating the installer.

## Attribution

Every redistributable pictogram is generated from
[Lucide](https://lucide.dev/). YEET is an original outlined wordmark generated
from the open-licensed Barlow Condensed Black Italic font. No installed
ChatGPT/Codex or Codex Micro artwork is embedded.

Implementation research included the official
[Stream Deck SDK](https://docs.elgato.com/streamdeck/sdk/),
[Marketplace plugin guidelines](https://docs.elgato.com/guidelines/stream-deck/plugins/),
and public open-source Stream Deck integrations listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The current requirement-by-requirement release audit is in
[MARKETPLACE.md](MARKETPLACE.md).

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md) first.

When Claude has no observed exact reset count, a current account-matched local
status can show **Resets available**. This is a cached yes/no hint, not a weekly or
Fable count. Expired or mismatched status remains unknown. No Settings navigation
is needed for this fallback.
