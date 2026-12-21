# Contributing

DeckMeter supports Claude Code, Codex and Google Antigravity.
You can help by testing an existing layout on real hardware.

## Hardware credits

We've verified DeckMeter on the **Corsair Galleon 100 SD**, **Stream Deck +**
and **Stream Deck Mini**. The Galleon uses manually placed actions. The
Plus and Mini also have bundled profiles.

**Stream Deck XL, MK.2, Neo and Studio owners** — please send a hardware PR.
You can contribute a test result without changing the plugin.

1. Follow [installation and setup](README.md#install-from-github). Use a spare
   profile. Record the device model, macOS, Stream Deck and DeckMeter versions.
2. Try the [three rows](README.md#build-a-33-layout) with the apps you use.
   The stripes are peach for Claude Code, cyan for Codex and violet for Antigravity.
   Note which keys you pressed, what changed on screen and what you didn't test.
   Only cycle permissions in a disposable session where you can restore the original mode.
3. Open a PR updating this section with your results. Include a GitHub handle if
   you'd like credit. If a key fails, link a sanitized issue with steps to reproduce.

XL and Neo have generated layouts. Check how the 15-key layout fits MK.2.
Studio has no bundled profile. Reports on device recognition and manual
placement are useful even if setup stops there.

## Before opening an issue

- Search existing issues first.
- Use the bug-report template for reproducible defects.
- Use the feature-request template for proposed behavior.
- Do not include transcripts, rollout data, daemon files, credentials, account
  details, or private filesystem paths.

## Development setup

Requirements:

- macOS 13 or newer
- Node.js 24 (the plugin runs on Stream Deck's embedded Node 24)
- Xcode command-line tools, for `swiftc`
- librsvg and ImageMagick (`brew install librsvg imagemagick`), for visual QA
- Stream Deck 7.1 or newer for connected-device testing

Install dependencies and run the automated gate:

```sh
npm ci
npm run check
```

Useful loops:

```sh
npm run test:fast              # unit tests only, no native helper needed
npm test                       # builds the native helper, then every test
npx vitest run test/<name>.test.ts
```

The compiled-native fixture tests (`test/native-*.test.ts` and the acceptance
files) call `bin/codex-ui-control` with `--*-fixture` flags; they need the
helper built by `npm run native:build`, which `npm test` runs for you.

The bundled layouts use `profile-src/profile-contract.json`. Adding, moving,
or relabeling a key means editing the contract and running
`npm run profile:generate` so every device profile is regenerated; `check`
fails if the generated sources are stale.

Antigravity Left, Context and Permissions are independent actions. Test them
separately from **Follow active app**, which routes Claude Code and Codex.
Keep quota and context requests read-only. Verify permission changes against
the visible composer and reject ambiguous targets.

After updating `lucide-static`, run `npm run icons:lucide` and `npm run icons:static`.
Review and commit any changes to the key glyphs and action icons with the
lockfile. Run `npm run generated:check` to verify both sets of assets.

Read [ARCHITECTURE.md](ARCHITECTURE.md) before changing chat targeting, native
Accessibility control, app-server transport, refresh scheduling, or process
cleanup. Those boundaries carry the project's fail-closed guarantees.

Connected foreground QA is never a CI requirement. It requires an explicitly
marked disposable fixture, journals every mutation, and must restore the
original task state. Read [QA.md](QA.md) before running it.

## Pull requests

- Keep each pull request focused.
- Add or update tests for behavior changes.
- Update the README or QA documentation when user-visible behavior changes.
- Run `npm run check` before submitting.
- Do not copy assets or source from the ChatGPT/Codex desktop application,
  Codex Micro, or third-party projects.
- Keep processing local and avoid asking users for keys or tokens.

By participating, you agree to follow the
[Code of Conduct](CODE_OF_CONDUCT.md).
