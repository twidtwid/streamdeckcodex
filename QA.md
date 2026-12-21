# Release acceptance

## Three-provider hardware checks

Follow the [macOS setup](docs/macos-26.md) and build the [nine-key grid](README.md#build-a-33-layout).
Check the installed helper signature and Accessibility after restart. Use
disposable conversations for mode changes. Record and restore the initial
mode. Stop if a change would grant access you haven't approved.

| Stripe               | Usage                                                                                 | Context                                                                                     | Permissions                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Claude Code · peach  | Cycle allowance and both reset credit views. Check zero and the background countdown. | Refresh the visible reading. Check local tokens used separately.                            | In Remote Control, verify the change under Add → Permission mode.                             |
| Codex · cyan         | Toggle capacity and reset credits. If using the macOS 26 agent, check snapshot age.   | Verify the selected Codex chat and refusal in an ordinary Chat tab.                         | Check the focused composer after each press.                                                  |
| Antigravity · violet | Cycle through the available weekly and five-hour groups and back to the first.        | View another conversation, finish a turn and refresh. Close the app and check for NOT OPEN. | Reopen one composer and check the next offered preset. Verify refusal with ambiguous targets. |

Antigravity usage and context must stay read-only. Test its dedicated keys
separately from the shared Claude Code and Codex profiles. Record device,
app versions and untested surfaces with the [hardware credits](CONTRIBUTING.md#hardware-credits).

## Codex profile acceptance

This is the release gate for the connected Stream Deck Plus profile. A source
pass is necessary but not sufficient: release also requires exact installed
profile parity and evidence from all seven pages in the live Stream Deck editor.
Page numbers below are the Stream Deck + layout; the button-only profiles order
their pages differently and Mini splits the same sections across twelve pages.

## Automated gate

```sh
npm ci
npm run audit:full
npm run audit:production
npm run check
npm run docs:check
```

`npm run check` verifies formatting, types, tests, the complete 144px/72px
visual atlas, the design evaluator, the production build, and Elgato manifest
validation.

The design evaluator rejects:

- missing, inert, unregistered, or misleading key actions;
- redundant copy, dirty metadata, banned navigation, and wrong page grouping;
- duplicate labels, icon aliases, or underlying Lucide path data;
- missing YOLO/YEET primary contracts or duplicate Usage/Context keys;
- edge collisions, icon/caption overlap, ellipses, and weak glyph mass;
- installed page names, key counts, mappings, or settings that differ from
  source.

## Physical input matrix

| Surface          | Required behavior                                                                                                                                                                                                                                                                                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page 1 sessions  | Six ordered live sessions, New Chat, and Plan Mode use the exact 50-key contract. Sessions use the same compact labels and status palette as Dial 1; the focused session shows `NOW`, and an empty slot shows `New chat / EMPTY SLOT` and opens a new chat.                                                                                                |
| Page 2 controls  | FAST, Permissions, PTT, Quota, YEET, New Project, Compact, and Context appear once and remain legible at hardware size.                                                                                                                                                                                                                                    |
| Permissions      | Reads the focused Codex window's visible mode. Press performs one native read-cycle-verify transaction through the modes Codex offers; `APPROVE → YOLO` confirms Codex's Full Access dialog when it appears (first time only) before the key redraws `YOLO`, and `YOLO` cycles back to `ASK` when no Custom mode is offered.                               |
| Usage            | Defaults to weekly percentage left and compact reset time; press toggles to available resets without consuming one.                                                                                                                                                                                                                                        |
| Context          | Resolves only the focused primary task's fresh UTC-partitioned token snapshot. Press toggles remaining/exact views. Unknown is `CONTEXT / NO DATA` in both views.                                                                                                                                                                                          |
| PTT              | Hold presses the focused composer's native `Dictate` control and must visibly confirm `Stop dictation`; release presses the native stop control and must confirm it disappears. No keyboard shortcut is synthesized. Timeout, process loss, page exit, and plugin shutdown all run idempotent stop cleanup.                                                |
| Pages 3–7        | Git & Delivery, Code Quality, Decisions, Workspace, and Codex Panels preserve every documented functional key; intentionally empty positions remain empty rather than becoming filler.                                                                                                                                                                     |
| Dials            | Agent, Action, Model, and Reasoning preserve selection-on-turn and one-apply-on-press semantics with visible feedback. Rotation performs zero Codex mutations. Model families and Reasoning values come from the active model catalog; `none`/`minimal` are supported, cache-only `MAX` is excluded, and Ultra appears only when that model advertises it. |
| Health           | The optional action and `npm run doctor` are read-only. They expose bounded reason codes and build identity without changing the canonical profile or logging task content.                                                                                                                                                                                |
| Failure feedback | External failures never show success and always retain a readable failure state or `showAlert()`.                                                                                                                                                                                                                                                          |

## Connected release gate

Close Stream Deck before installing a generated profile so its cached profile
cannot overwrite the new manifests:

```sh
npm run profile:keycaps:install -- "/path/to/Active.sdProfile"
```

After relaunch:

1. Select pages 1 through 7 in the Stream Deck editor.
2. Save full-window screenshots as `page-1.png` through `page-7.png`.
3. Run the release evaluator:

```sh
node scripts/evaluate-profile-design.mjs \
  --release \
  --installed "/path/to/Active.sdProfile" \
  --live-pages ".cache/live-profile-pages"
```

Release passes only if installed manifests match source, all seven live grids are
distinct, and macOS Vision OCR finds page-specific labels—including YOLO and
YEET on Page 2.

Connected foreground QA requires an explicitly marked disposable fixture and
must restore state before it can report success. Never run it against a
personal project or existing draft. The current command is fail-closed while
the foreground verifier lacks an independent empty-composer and cleanup
witness; a STOP result is not connected release evidence:

- workflow and New Chat do not expose cleanup-capable task identities;
- Send and Compact have no inverse operation;
- New Project has no verified picker-dismiss cleanup; and
- preflight cannot independently verify permissions, the foreground fixture
  task, or an empty composer without a safe read-only witness.

```sh
npm run qa:dials
npm run qa:modes
npm run qa:keys:preflight -- --fixture "/path/to/disposable-fixture"
npm run qa:keys:connected -- --fixture "/path/to/disposable-fixture"
```

`qa:dials` is a separate reversible connected event-path gate for Model and
Reasoning. It requires the exact frontmost task and an empty composer; records
zero mutation on rotation, one targeted mutation on press, verifies the visible
picker, and restores the original model/effort. It does not simulate a human
turning the physical encoder, so physical-device evidence must still be observed
on the installed build. A connected pass must record plugin SHA, Codex version,
Stream Deck version, date, postcondition, and restoration result.

Current Codex exposes the live model and effort in the picker button title,
lists models under **Select model**, and sets effort with a model-dependent
**Power** control whose readout (`5.6 Sol Standard, 3 of 5.`) names the model,
the level, the segment, and the total segment count. Fixtures also cover a
six-segment ladder (`6 Astra Ultra, 6 of 6.`), invalid readouts,
and click geometry. Current pickers skip cache-only Max; the dial omits it.
Compact composer fixtures cover selecting without text-entry focus and reject
unrelated or ambiguous inline answer fields. Offline fixtures do not establish a connected UI pass.
Empty composers may expose `Do anything` or the
Plan hint through AXValue rather than AXPlaceholderValue. The native gate has
compiled fixtures for these placeholders, the title and readout parsers, the
Power stepping rule, and the offered-mode permission cycle, uses semantic
AXPress for model selection, and still rejects arbitrary draft text.

The complete non-connected release gate is `npm run release:verify`. It does
not claim physical-device success. `npm run release:verify:connected` runs
`qa:dials`, `qa:modes`, and then `qa:release:connected`, which chains `check`,
the keys preflight, the connected keys gate, and the release design evaluator
against the installed profile and live page screenshots. Run it only with
explicit connected QA intent and the required disposable fixture:

```sh
npm run qa:release:connected -- \
  --fixture "/path/to/disposable-fixture" \
  --installed "/path/to/Active.sdProfile" \
  --live-pages ".cache/live-profile-pages"
```

Record connected evidence outside the repository while testing. A release note
may summarize the verified device model, software versions, postconditions, and
restoration result, but must not include device serials, task identifiers,
private paths, Codex logs, or account data.

## Claude Code acceptance

The Claude integration passed native Local and SSH acceptance. For repeat testing, use an idle
Code session with a recognizable project and empty draft. Validate
Local, SSH and Cloud separately. Record installed Claude version and supported
capabilities in the research matrix. Exercise duplicate titles, multiple windows,
side composers, app/session switches during dial preview, unchanged drafts after
picker changes, Plan restoration, and lack of fallback on Chat/Cowork or login window.
Verify a mixed hand-built Mini profile and a shared Plus profile; preserve the stable
installed plugin until the candidate is ready. Unsupported features must remain
labeled and must not send fallback hotkeys. Do not claim that fixture tests establish
live acceptance or ship while exact targeting is unverified.

The repeatable native gate is `node scripts/qa-claude-controls.mjs
--environment=local --activate --exercise` (use `ssh` for SSH). The command verifies
and restores supported settings and omits private identifiers from its output.
See the research matrix for the exact live cases already completed.

The complete Local and SSH replays passed on 2026-09-06 after fixing the metadata size limit;
see `docs/claude-integration-research.md`. Locked desktops must return `LOCKED`
without a Claude target. Record Mini and Plus hardware results separately from the automated tests.

On current pickers, verify effort changes preserve the independent Ultracode
toggle. On older sliders, check all six named effort levels. Where Bypass is
offered, verify the full cycle, Bypass → Plan → Bypass and a Plan exit with
no plugin history. The permission-cycle
test includes Bypass and may accept Claude's first-use workspace confirmation;
Claude remembers that consent even after the test restores the original mode.
Also verify that a recreated composer after that specific confirmation is accepted
only if the original window/session and draft match.
