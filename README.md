# DeckMeter

[![CI](https://github.com/twidtwid/deckmeter/actions/workflows/ci.yml/badge.svg)](https://github.com/twidtwid/deckmeter/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**DeckMeter v0.3.3** puts Claude Code, Codex and Google Antigravity on your
Stream Deck. See how much usage and context you have left. Press a key to
change the permission mode in your conversation.

[**Download DeckMeter for Mac**](https://github.com/twidtwid/deckmeter/releases/download/v0.3.3/com.todd.streamdeckcodex.streamDeckPlugin)
· [Release files and checksums](https://github.com/twidtwid/deckmeter/releases/tag/v0.3.3)
· [Support](https://deckmeter.dev/support.html)
· [Privacy](https://deckmeter.dev/privacy.html)

Free and open source. Requires macOS 13 or later, Stream Deck 7.1 or later
and a signed-in desktop app. The installer includes a Developer ID-signed
helper for Apple Silicon and Intel. You don't need an API key or a developer account.

![DeckMeter showing Claude Code, Codex and Antigravity columns with rows for usage, context and permissions](assets/social-preview.png)

## Install from GitHub

1. Double-click `com.todd.streamdeckcodex.streamDeckPlugin` and approve the
   installation in Stream Deck. DeckMeter keeps the original Stream Deck Codex
   plugin ID `com.todd.streamdeckcodex` so your saved actions still work.
2. Give Stream Deck and the installed `codex-ui-control` helper access in
   **System Settings → Privacy & Security → Accessibility**. Follow the
   [one-time setup](docs/macos-26.md#accessibility) for the exact path.
   Quit and reopen Stream Deck if it misses the change. You never need to sign anything.
3. Open a **Code** session in Claude, a **Codex** conversation in ChatGPT
   or a conversation in **Antigravity**. In Stream Deck, drag the matching
   actions from **DeckMeter** onto your keys.
4. Press a **Left** key to cycle usage views. If Codex Left stays cached on
   macOS 26, try the [optional Codex usage helper](docs/macos-26.md#codex-usage-on-macos-26).
   Claude Code and Antigravity work without it.

### Build a 3×3 layout

Use one column per app. The top stripe identifies the app even when you switch modes.

| Row         | Claude Code · peach         | Codex · cyan          | Antigravity · violet    |
| ----------- | --------------------------- | --------------------- | ----------------------- |
| Usage       | Claude Left                 | Codex Left            | Antigravity Left        |
| Context     | Claude Context              | Codex Context         | Antigravity Context     |
| Permissions | Approval Mode → Claude Code | Approval Mode → Codex | Antigravity Permissions |

Add **Approval Mode** twice. Set **Application** in the inspector for each key. **Follow active app** shares a key between Claude Code and Codex.
Older bindings default to Codex. Antigravity has three dedicated actions.
Add them by hand to any editable layout, including the [bundled profiles](#included-codex-profiles).

### Stream Deck 8.0 AI / MCP Setup

In **Preferences → AI**, connect your AI app and restart it. Back up your
profile first. A connected app can edit any profile.

Ask it to use the [3×3 layout above](#build-a-33-layout) on a blank page.
DeckMeter’s 18 actions appear in the full catalog. If the app filters for
AI-ready actions, drag the keys into place yourself. Stream Deck 8.0 cannot
configure DeckMeter’s settings through MCP yet. Set **Application** on the
two **Approval Mode** keys by hand, one to **Claude Code** and one to **Codex**.
Use **Antigravity Permissions** for the third column.

## What it does

### Google Antigravity keys

- **Antigravity Left** cycles through each model group's weekly and five-hour
  limits when available. The footer shows the period and, when supplied, the time until reset.
- **Antigravity Context** estimates the percentage left in the conversation
  you viewed most recently. Press to refresh. The estimate can lag until the next turn.
- **Antigravity Permissions** changes the open conversation's preset. It steps
  through the choices in the composer, such as Request Review, Default, Auto
  and Turbo, and checks that the selected preset changed.

Usage and context are read-only queries to [Antigravity](https://antigravity.google)'s
local language server. Permissions uses macOS Accessibility to operate the
composer menu. Antigravity can stay in the background. If the helper sees
multiple possible targets, open just the conversation you want to change.

### Claude Code keys

Bring the **Code** tab to the front to use controls. **Claude Left** cycles
through allowance, weekly reset credits and Fable reset credits. Open
**Settings → Usage** for exact balances. Viewing a balance never spends a reset.
Recent readings keep their countdown when you switch apps. **CACHED** marks
an earlier balance. **OPEN USAGE** asks you to show the Usage page.

Press **Claude Context** to refresh the visible indicator or Context card.
A verified local Code session can also show **TOKENS USED** from the last
assistant turn. That record lacks the window size. SSH and Cloud sessions
need a visible reading.

In Claude Remote Control, press Permissions to open **Add → Permission mode**.
The desktop modes are **Auto**, **Manual**, **Accept edits** and **Plan**.
The plugin checks the offered modes before switching. Other pickers can offer
Bypass, which can require workspace confirmation. Current effort menus offer Low, Medium,
High, Extra and Max. Ultracode is now an independent toggle, preserved by effort
changes. Older six-level sliders remain supported. Fast uses the offered toggle
and verifies the change.

A cached permission mode is the last verified selection. For details on
other controls, see the [November session tests](docs/control-audit-2026-11-14.md).

| Claude capability                                    | Local       | SSH         | Cloud       |
| ---------------------------------------------------- | ----------- | ----------- | ----------- |
| Model / effort / permissions / Plan / Fast           | Verified    | Verified    | Verified    |
| Context / quota                                      | Exposed UI  | Exposed UI  | Exposed UI  |
| Sidebar / Changes / Browser / Files                  | Verified    | Verified    | Verified    |
| Send / Compact / Settings / Skills / Side chat / PTT | Verified    | Verified    | Verified    |
| New chat / workflow drafts in current workspace      | Verified    | Verified    | Verified    |
| Approval buttons / session navigation / New Project  | Unavailable | Unavailable | Unavailable |

Local, genuine SSH, and classic Cloud were qualified separately.
Cloud workflow creation requires its visible Environment card and a single
repository so the destination can be verified. The new draft uses the branch
selected in Claude’s new-session composer and remains unsent for review.

In Claude Code **Projects**, the model dial shows the choices in the project
picker. The coordinator's effort is **Fixed**.
Claude Context shows **AUTO / COMPACTION** when the project explicitly reports
that behavior, and Claude Left reads its visible plan quota. Other Project
controls remain unavailable. Project model changes
verify the same project/window and unchanged draft before and after selection.

### Codex keys

Select a Codex chat in ChatGPT. An ordinary Chat tab has no Codex context.
Press **Codex Left** to switch between weekly capacity and reset credits.
Press **Codex Context** to switch between percentage left and token counts
when available.

Codex retains the last known context for the exact chat and marks old readings CACHED.
If the account refresh fails, Codex Left shows **CACHED** for up to one hour
after the last reading and **STALE** afterward. Health reports the refresh error.
When local token counts are missing or stale, Codex Context can use the focused
composer's context indicator. That indicator supplies a percentage only.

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
- Provides an optional read-only DeckMeter Health action and `npm run doctor`
  report. The Health action is not placed on any bundled page; add it from the
  action list, and press it to cycle through focus, permissions, context,
  model, reasoning, usage, and input.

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

The Reasoning dial uses the exact Codex model version in the focused chat.
If the model offers no recognized effort levels, **MODEL DEFAULT / N/A**
means turning or pressing the dial leaves the chat unchanged.

| Dial      | Turn                                    | Press                          |
| --------- | --------------------------------------- | ------------------------------ |
| Agent     | Browse recent chats                     | Open selected chat             |
| Action    | Select a curated Codex action           | Run the displayed action       |
| Model     | Preview the models offered by the app   | Apply once to the focused chat |
| Reasoning | Preview a level supported by that model | Apply once to the focused chat |

Touch-strip taps and holds are intentionally inert so a page swipe cannot run a
command accidentally.

## Hardware and profiles

Verified on **Corsair Galleon 100 SD**, **Stream Deck +** and **Stream Deck Mini**.
On the Galleon, place the [nine actions](#build-a-33-layout) by hand.
There is no bundled Galleon profile. On Mini, use a second page for the third row.

![DeckMeter running on a Stream Deck +](assets/hardware/stream-deck-plus.jpg)

Have a **Stream Deck XL, MK.2, Neo or Studio**? We welcome
[hardware test PRs and credits](CONTRIBUTING.md#hardware-credits).
Automated checks cover the five profile layouts below. They can't verify button presses.

### Included Codex profiles

Stream Deck can install a matching Codex profile automatically.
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

### Shared profiles

To import a shared Claude Code and Codex profile, replace `streamdeckcodex-`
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

The original button layouts each carry the same 50 Codex keys. Model, Reasoning
Effort, and Agent Navigator are dial-only; the key experience does not depend
on them. Hold PTT while speaking and release the key to stop.

## macOS Accessibility

Enable the [installed helper](docs/macos-26.md#accessibility) for controls
that read or operate the visible desktop UI. The native helper accepts only
a fixed set of commands.

Plan, FAST, Model, Reasoning, and Permissions reread the visible Codex control
before reporting success. If Codex changes focus, contains a draft where that
would be unsafe, or does not expose the expected control, the action fails
closed and displays an alert.

Current Codex builds may expose the empty composer hint as its accessibility
value. The composer's Model/Effort picker shows the live state in its title,
offers models under **Select model**, and sets effort with a model-dependent
**Power** control whose ladder depends on the chat. DeckMeter reads the
title without opening anything, selects models from that list, and steps the
Power control using the segment count in its readout. Cache-only Max is omitted
because current pickers skip it. DeckMeter selects the current model explicitly before changing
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

DeckMeter runs on your Mac without analytics, telemetry or API key setup.
Your desktop apps still contact their providers.

- **Claude Code** uses visible controls. When context is missing, DeckMeter
  matches a local CLI session ID and reads up to 1 MiB from the end of that transcript.
- **Codex** uses the local SQLite index in read-only mode (`PRAGMA query_only`),
  bounded reads of recent rollouts and desktop logs, and the local app-server
  for usage and models. DeckMeter opens chats with `codex://` links and never
  edits the database, rollouts, configuration or app files.
- **Antigravity** uses the daemon’s per-launch token for read-only quota and
  context requests over loopback. Permission changes go through the composer
  menu using the same Accessibility grant as the other desktop controls.

The plugin package is immutable at runtime and does not read its own manifest,
which keeps it compatible with Elgato Marketplace DRM packaging.

See [SECURITY.md](SECURITY.md) for private vulnerability reporting.

## Troubleshooting

### A key displays an alert or does nothing

1. Select the right app and conversation. Check the [targeting guide](docs/macos-26.md#desktop-targeting).
2. Check the [Accessibility grant](docs/macos-26.md#accessibility) for Stream Deck and the helper.
3. Clear any unsent draft before using Plan. FAST uses the picker control and preserves drafts.
4. Press again with a single matching composer visible.

The plugin refuses ambiguous focus instead of sending input to another chat.

### Codex Permissions shows a failure reason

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
recognizes the device, then include its exact model in your bug report.

### Usage or Context shows no data

For Antigravity, **NOT OPEN** means the local server isn't running. Open a conversation
and let it finish a turn if Context shows **NO CHAT**. For Codex, select a Codex
conversation in ChatGPT. For Claude Code, bring the Code tab forward.
Check the [targeting guide](docs/macos-26.md#desktop-targeting) if the key stays
blank. From a source checkout you can also run the diagnostic command.

```sh
npm run doctor
```

The report gives one of the reason codes from the table above. It is local and
omits task IDs, titles, prompts, transcripts, URLs, and full paths by default;
pass `--include-paths` to include the resolved install path, and `--json` for
the machine-readable form.

### Optional macOS usage agent

If **Codex Left** stays cached on macOS 26, start Stream Deck with
DeckMeter installed, sign in to Codex and paste this into Terminal once.

```sh
/bin/zsh "$HOME/Library/Application Support/com.elgato.StreamDeck/Plugins/com.todd.streamdeckcodex.sdPlugin/bin/usage-agent.sh" --install
```

The optional LaunchAgent refreshes Codex usage outside Stream Deck every
minute. Replace `--install` with `--status` to check freshness or
`--uninstall` to remove the job and cache. See the
[macOS guide](docs/macos-26.md#codex-usage-on-macos-26) for details.

### Signing local builds

**Contributors only.** Source builds work with default ad-hoc signing.
An optional [stable local signing identity](docs/macos-26.md#local-rebuilds)
can help preserve Accessibility across recompiles. Release users skip this step.

### Reporting a bug

Use the [bug report
template](https://github.com/twidtwid/deckmeter/issues/new?template=bug_report.yml).
Include your device, app versions and action name. Omit transcripts, rollout
files, daemon descriptors, credentials and private paths. For source builds,
include the build SHA printed by `npm run doctor -- --json`.

## Known limitations

- Codex does not publish a stable desktop command API for every action, so some
  controls depend on documented shortcuts and visible accessibility labels.
- A Codex UI or local-schema update can require a DeckMeter update; failures
  are explicit and never shown as successful.
- Accept and Reject act on the currently visible approval or question. Read the
  request in Codex before accepting it.
- Unread acknowledgement is local to DeckMeter and resets when the plugin process
  is replaced.
- Stream Deck preserves customized profiles during plugin upgrades; profiles
  do not auto-update in place.
- DeckMeter never fetches remote transcripts. For Codex chats without a local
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
git clone https://github.com/twidtwid/deckmeter.git
cd deckmeter
npm ci
npm run check
npm run link
```

Already linked Stream Deck to an existing clone? Keep the folder in place
so the plugin link and Accessibility helper path stay valid. For an HTTPS
checkout, run `git remote set-url origin https://github.com/twidtwid/deckmeter.git`
inside that folder. For SSH, use `git@github.com:twidtwid/deckmeter.git`.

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

| Variable                            | Read by        | Effect                                                          |
| ----------------------------------- | -------------- | --------------------------------------------------------------- |
| `CODEX_HOME`                        | plugin, doctor | Codex home directory (default `~/.codex`)                       |
| `CODEX_SQLITE_HOME`                 | plugin, doctor | Directory or file for `state_5.sqlite`; overrides `config.toml` |
| `CODEX_UI_CONTROL`                  | plugin, doctor | Path to the native helper (default `bin/codex-ui-control`)      |
| `STREAMDECKCODEX_CODESIGN_IDENTITY` | source build   | Optional local signing identity for contributors                |
| `STREAMDECK_CODEX_BIN`              | plugin, doctor | Codex CLI used for the local app-server usage read              |
| `STREAMDECK_PTT_MAX_HOLD_MS`        | push-to-talk   | Maximum hold before dictation stops (default 60000)             |
| `STREAMDECK_CODEX_ROOT`             | doctor         | Repository root the doctor reports against                      |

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

Pushing a `v*` tag runs `release:bundle` in GitHub Actions and creates a
**draft**. Follow the [maintainer signing checklist](docs/macos-26.md#release-packaging)
before publishing the existing draft. Check for these assets and notes.

- `com.todd.streamdeckcodex.streamDeckPlugin`
- `streamdeckcodex-stream-deck.streamDeckProfile`
- `streamdeckcodex-mini.streamDeckProfile`
- `streamdeckcodex-neo.streamDeckProfile`
- `streamdeckcodex-xl.streamDeckProfile`
- `streamdeckcodex-plus.streamDeckProfile`
- The five corresponding `streamdeckai-*` shared profiles
- `SHA256SUMS.txt`
- release notes naming supported macOS, Stream Deck, and tested provider app versions

The package includes this project's MIT license and complete license texts for
bundled runtime dependencies. Elgato's CLI validates the manifest and package
before creating the installer.

## Attribution

[DeckMeter](https://deckmeter.dev) is an independent project with no affiliation
to Anthropic, OpenAI, Google, Work Louder, Elgato or Corsair.

The DeckMeter mark uses three rising meters. Action pictograms come from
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
