# DeckMeter on macOS

Formerly Stream Deck Codex. The plugin directory, LaunchAgent label and helper path stay the same after the name change.

See [DeckMeter support](https://deckmeter.dev/support.html) for help with
installation. The [privacy policy](https://deckmeter.dev/privacy.html) describes
how DeckMeter handles local data.

## First run

Install [DeckMeter v0.3.1](../README.md#install-from-github) and open the
desktop app you want to use. Grant Accessibility once for the installed helper.
Only Codex users with a stuck usage reading need the [LaunchAgent](#codex-usage-on-macos-26).

| App                  | Open                                       | Permission action           |
| -------------------- | ------------------------------------------ | --------------------------- |
| Claude Code · peach  | Claude’s Code tab in front                 | Approval Mode → Claude Code |
| Codex · cyan         | A Codex chat in ChatGPT                    | Approval Mode → Codex       |
| Antigravity · violet | One conversation with the composer visible | Antigravity Permissions     |

## Accessibility

**Installing the GitHub Release? Double-click the .streamDeckPlugin. You never
need to sign anything, join a developer program or compile the plugin.** The
maintainer signs the native helper. macOS still requires your permission to
read and operate the desktop apps.

1. Open **System Settings → Privacy & Security → Accessibility**. Enable
   **Stream Deck** and **trampoline_handler** if listed.
2. Click **+**, press **Command-Shift-G** and paste the installed helper path.

   ```text
   ~/Library/Application Support/com.elgato.StreamDeck/Plugins/com.todd.streamdeckcodex.sdPlugin/bin/codex-ui-control
   ```

3. Enable **codex-ui-control**. If access still fails, quit Stream Deck fully
   and reopen it. If a prior installation points elsewhere, add the current
   executable. A linked source install uses the executable in its checkout.

A stable signing identity and identifier help macOS recognize the same helper
after an update. A change of signer, path or privacy settings can still require
a new grant. Signing never grants Accessibility on its own.

## Codex usage on macOS 26

If **Codex Left** updates normally, skip this section. On affected macOS 26
systems a CLI launched by Stream Deck fails to reach the preferences service
over XPC. The same CLI works in Terminal. Repeated interrupted attempts can
leave temporary `git-*` directories under `~/.codex/.tmp`. Do not clear that
directory while Codex is running.

The optional per-user LaunchAgent runs outside Stream Deck at login and every
60 seconds. It calls `account/rateLimits/read` and atomically writes usage,
timestamps and source labels to `~/.cache/streamdeckcodex/codex-usage.json`
(mode 0600). With a valid snapshot under five minutes old, the plugin skips the
usage subprocess. A missing or expired file restores direct RPC and cached
fallbacks. A custom `CODEX_HOME` bypasses the shared snapshot.

### Install

Use a signed-in Codex account and Node.js 24 or later on your PATH. In Terminal,
run this once after installing the plugin. It points to the bundled script.
If you already have the job, uninstall it first.

```sh
(
  set -e
  job=com.todd.streamdeckcodex.usage-helper
  plist="$HOME/Library/LaunchAgents/$job.plist"
  helper="$HOME/Library/Application Support/com.elgato.StreamDeck/Plugins/com.todd.streamdeckcodex.sdPlugin/bin/codex-usage-snapshot.mjs"
  test -f "$helper" && test ! -e "$plist" || exit 1
  node -e 'if (parseInt(process.versions.node) < 24) process.exit(1)'
  mkdir -p "$HOME/Library/LaunchAgents"
  plutil -create xml1 "$plist"
  plutil -insert Label -string "$job" "$plist"
  plutil -insert ProgramArguments -json '[]' "$plist"
  plutil -insert ProgramArguments.0 -string "$(node -p process.execPath)" "$plist"
  plutil -insert ProgramArguments.1 -string "$helper" "$plist"
  plutil -insert RunAtLoad -bool true "$plist"
  plutil -insert StartInterval -integer 60 "$plist"
  plutil -insert ProcessType -string Background "$plist"
  launchctl bootstrap "gui/$(id -u)" "$plist"
)
```

### Verify

Allow a minute. Look for exit code 0 and an age below 300 seconds. A waiting
job between runs is normal.

```sh
launchctl print "gui/$(id -u)/com.todd.streamdeckcodex.usage-helper" | grep 'last exit code'
node -e 'const f = require("node:os").homedir()+"/.cache/streamdeckcodex/codex-usage.json"; console.log("Age in seconds", Math.round((Date.now()-require(f).fetchedAt)/1000))'
```

### Uninstall

```sh
launchctl bootout "gui/$(id -u)/com.todd.streamdeckcodex.usage-helper"
```

Move `~/Library/LaunchAgents/com.todd.streamdeckcodex.usage-helper.plist`
and the cached JSON above to Trash. Repeat installation after moving Node or
the plugin. For an account switch, unload the job and remove the old snapshot
before signing in and reinstalling the job.

## Desktop targeting

- **ChatGPT** — Select one Codex conversation. The helper recognizes local
  task URLs and current `/c/` routes, including encoded local task IDs.
  Ordinary Chat tabs lack a matching Codex task. If usage fails, check the
  bundled `/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex`.
  Other supported installations include the Codex app and Homebrew CLI.
  An explicit `STREAMDECK_CODEX_BIN` pins the executable.
- **Claude Code** — Bring a Code session forward. In Remote Control, a Permissions
  press uses **Add → Permission mode** and checks for **Auto**, **Manual**,
  **Accept edits** and **Plan**. A hidden menu can show **Cycle** until
  pressed. The one-way Auto shortcut cannot safely cycle modes.
  Context uses the visible indicator or Context card. A verified local
  transcript can supply tokens used. SSH and cloud sessions need a visible
  reading.
- **Claude Left** — Press to cycle quota → weekly reset credits → Fable reset
  credits → quota. Recent quota keeps the reset countdown in the background.
  Open **Settings → Usage** for exact balances, including zero. Cached balances
  and stale readings are labeled. Pressing the key never spends a reset.
- **Antigravity** — Add the three dedicated keys from DeckMeter. Left cycles
  through each model group's weekly and five-hour quota buckets when offered.
  Context refreshes the estimate for the most recently viewed conversation.
  Both use read-only requests to the app's local daemon. **NOT OPEN** means
  DeckMeter couldn't find a running daemon. For **NO CHAT**, open a conversation
  and wait for a turn to finish. Permissions uses Accessibility to select and
  verify the next composer preset. Leave one composer visible if the key alerts.
- **Nine-key layouts** — Use [the three-row grid](../README.md#build-a-33-layout)
  for quota, context and permissions. Peach identifies Claude, cyan Codex and
  violet Antigravity.

## Local rebuilds

**Optional for developers only.** Default ad-hoc builds work. You may need to
re-enable Accessibility after recompiling. To retain a consistent identity,
set `STREAMDECKCODEX_CODESIGN_IDENTITY` to your local Apple Development or
Developer ID Application identity before `npm run build`. Use the same identity
on subsequent builds. Never commit a local identity or private key.

## Release packaging

Maintainers use the clean tagged commit on a Mac with a Developer ID Application
identity. Leave the GitHub Actions draft unpublished during verification.

```sh
npm ci
npm run build
helper=com.todd.streamdeckcodex.sdPlugin/bin/codex-ui-control
codesign --force --options runtime --timestamp --sign "${STREAMDECKCODEX_CODESIGN_IDENTITY:?}" --identifier com.todd.streamdeckcodex.codex-ui-control "$helper"
codesign --verify --deep --strict "$helper"
npm run pack:artifact
```

Extract the installer into an empty directory and repeat signature verification
on the extracted helper. Confirm the timestamp, hardened runtime and manifest
version. Replace the draft installer, recalculate SHA256SUMS.txt over that
installer and all ten draft profiles, and verify the downloaded draft assets
before publishing. Report notarization separately from signing.
