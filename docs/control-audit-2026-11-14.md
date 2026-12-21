# Connected control audit — November 14–15, 2026

> Historical test record. This work predates the Antigravity keys.
> For DeckMeter v0.3.2, see the [Claude Code, Codex and Antigravity layout](../README.md#build-a-33-layout)
> and [current desktop controls](macos-26.md#desktop-targeting).

Status: software and installed-profile qualification completed. Expanded Local, genuine SSH, and classic Cloud coverage supersedes the earlier limited adapter audit. The test used separate Plus and Mini profiles.

Environment: ChatGPT 26.1111.21308, Claude 5.11492.5, Stream Deck 7.5.1 (22901), Plus and Mini. Source baseline d3960ec plus local development changes. GUI tests and installation occur on the test Mac. Existing profiles are preserved; separate QA copies of the hand-built layouts are used.

## Evidence standard

A passing operation requires the bundled SDK handler, an independently observed app result, and cleanup or restoration. Successful dispatch, native-only results, simulated selectors, and idle refusals do not establish a positive end-to-end pass. Stream Deck's device preview establishes rendering, not a physical button press. GUI mutations run serially. The SDK harness executes the current bundled code. A final process check showed that the Elgato plugin-only stop/restart command did not reliably terminate the installed process; it must not be used as evidence of process isolation. Final installation therefore used a complete host exit/relaunch and verified the new plugin process, startup log, and updated artwork.

Private evidence under `.cache/control-audit` can contain UI text and must not be committed. Local/SSH submitted requests use an isolated QA workspace with no remotes. Cloud requests use this project’s public repository and explicitly prohibit tools, edits, commits, and pushes. Workflow previews are never submitted. Approval tests request only a no-op command.

The old all-key connected-release harness deliberately stops before dispatch. It did not establish comprehensive control coverage. The first Codex dial test in this audit overlapped another GUI test and was discarded; its isolated repeat passed.

## Repairs discovered in the full audit

- **Codex Sidebar:** repeated accessibility labels rejected the real toggle. Match its own visible label and verify the transition.
- **Codex workspace panes:** current Review, Browser and Side chat use selected radio tabs. Recognize their actual names and numeric state. The tab group reports a two-pixel anchor, so accept a tab only inside its visible framed header; hidden and off-window controls remain rejected.
- **Files:** the old shortcut opened file search. Use the installed app's dedicated file-tree shortcut and verify the actual toggle.
- **Skills:** numeric heading state was mistaken for text. Read numeric state only for toggle roles.
- **New chat/workflows:** current new chats are unsaved drafts. Verify the exact draft, account-selected project and canonical project path without borrowing a retained chat identity. Decode the current plain-text document format conservatively; unknown content never means an empty draft.
- **New Project:** the current folder chooser is a focused native sheet. Verify its exact owner without recursively inspecting the directory listing.
- **Send:** press the composer-owned Send button. Verify an empty current composer and the newly observed sent message, including composer replacement and repeated messages in a virtualized transcript.
- **Compact:** focus the verified empty composer before entering the command.
- **Picker cleanup:** model, effort and Fast verify that the picker has actually closed; fixed Escape timing could leave the menu open and report a failed selection after the app had applied it.
- **Action dial:** retain both command ID and index across page changes; honor legacy Claude command indexes.
- **Claude model confirmation:** handle the current cache-cost dialog only when the captured session and exact old/new models match. Preserve the draft and the user's confirmation preference.
- **Claude Bypass confirmation:** an accessibility press can succeed during the opening animation without dismissing the dialog. Require actual dismissal, retrying only the same verified dialog.
- **Claude context:** a collapsed card reports `Context 24%`, while its expanded body reports `24% used`. Recognize both with the same card ownership checks; reject contradictory or out-of-range values. The key correctly reports 76% remaining.
- **Codex session navigation:** retained stream activity is not foreground identity. Use the renderer-owned route synchronization event, with one supported window, one composer, complete process provenance and continuity. Cached-chat returns change the route cursor; unknown routes and ambiguous windows invalidate the target.
- **UTC midnight:** current desktop logs split into daily fragments. Reduce complete process history across those fragments rather than retaining yesterday's route or rejecting the new file. Keep startup fragments even when newer empty worker logs exceed the ordinary discovery limit.
- **Pending approvals:** the current app replaces the composer with an approval footer. Recognize unique visible Allow once, Deny and Approval options siblings; target the verified footer and require the composer to return after resolution. Hidden, duplicate, split-owner and composer-present fixtures are rejected.
- **Plus effort text:** reduce the value font so the full Extra High label fits beside its icon; verify actual installed device preview rendering for both providers.
- **Native latency:** remove redundant full-log parsing and compile the helper with production optimization. Live acceptance requires both the app outcome and an SDK response without a timeout warning.

## Expanded control matrix

A genuine SSH session was created using the test Mac's SSH connection and an isolated QA folder. Transport was independently confirmed in its `sshConfig`, rather than inferred from a title. A classic Cloud session used this project's public GitHub repository and a no-tools QA request. The Cloud environment card and exact Code content route established its environment. No private source, credentials, or database writes were used.

| Control                            | Codex                                                   | Claude Local / SSH                                                      | Claude classic Cloud                                      | Claude Project                |
| ---------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------- | ----------------------------- |
| Model / effort                     | SDK preview, commit, restore                            | Named options, preview, selection and restoration                       | Offered options and restoration                           | Model selector; effort Fixed  |
| Permissions / Plan                 | Ask, Approve, YOLO; restoration                         | All five offered modes, Bypass dialog, Plan restoration                 | Actual three offered modes; Plan restoration              | Unavailable                   |
| Fast                               | On/off restored                                         | Actual offered toggle, restored                                         | Actual offered toggle, restored                           | Unavailable                   |
| PTT                                | Start/stop; release after switching app                 | Actual recording checkbox; background release                           | Actual recording checkbox; background release             | Unavailable                   |
| Send / Compact                     | Actual harmless send and compaction                     | Actual harmless send and compaction                                     | Actual harmless send and compaction                       | Unavailable                   |
| Settings / Skills                  | Opened and verified                                     | Opened and verified                                                     | Cloud Skills tab selected and verified separately         | Unavailable                   |
| Sidebar / Review / Browser / Files | Actual pane changes                                     | Actual pane changes                                                     | Actual pane changes                                       | Unavailable                   |
| Side chat                          | Second composer observed                                | Separate Side chat composer observed                                    | Separate Side chat composer observed                      | Unavailable                   |
| New chat / workflow draft          | 35 bindings: exact destination and unsent text          | 35 bindings: current folder/environment and exact unsent text preserved | Repository/environment preserved; all three control types | Unavailable                   |
| Accept / Reject                    | Genuine Allow once / Deny verified                      | Removed from shared masters and Claude command choices                  | Removed                                                   | Removed                       |
| New Project                        | Native chooser opened and canceled                      | Removed from shared masters                                             | Removed                                                   | Removed                       |
| Agent Status / Navigator           | All eight keys, three dial selections; duplicate titles | Removed from shared masters                                             | Removed                                                   | Removed                       |
| Quota / resets                     | All press display cycles                                | Visible quota; separate weekly/Fable credit counts                      | Same account quota and reset inventory                    | Visible quota                 |
| Context                            | Exact-chat reading; old values marked CACHED            | Current Context card; missing readings never zero                       | Current Context card                                      | Explicit automatic compaction |
| Health                             | All eight views                                         | Capability status                                                       | Capability status                                         | Limited-capability status     |

There is no separate Stop action in the published catalog. Send is not relabeled as Stop. Cloud new-session/workflow creation verifies the visible Environment card, one repository, and the new draft’s repository/environment. Draft identity also includes the branch selected by the new-session composer. Multi-repository or hidden/unexposed destination evidence remains unavailable. Local/SSH workflows preserve the current folder. All workflows leave the prompt unsent. Existing Codex action IDs remain available for saved user profiles.

## Additional fixes after the first audit

- Persist observed weekly/Fable reset balances in the plugin's own account-scoped cache. Saved values remain visibly CACHED after restart; account switches, invalid values and future timestamps are rejected. Usage observation refreshes the inventory without consuming a reset.
- Retain the last valid Codex token event for its exact chat instead of expiring the display to NO DATA after an idle period. Old readings say CACHED; Health still distinguishes fresh and stale data.
- Implement Local/SSH Files, Send, Compact, Settings, Skills, Side chat, new-session, workflow drafting and PTT from actual observed controls.
- Match saved Local/SSH environment presets for new drafts by account, exact visible name, environment kind, folder and SSH connection identity. Never choose a preset by recency.
- Guard Claude PTT with the existing child-process lease mechanism: key release, page disappearance, maximum hold and parent exit stop the captured recording. App changes do not redirect release to another provider.
- Recognize case-sensitive classic Cloud IDs only on exact Code routes, together with one session header and main Code composer. Cloud has no Local session JSON. Pane changes can hide Session Details without invalidating the route; duplicate or missing ownership still fails closed.
- Freeze new-draft identity before Send changes its live accessibility URL. Verify the resulting session and message rather than rereading the former draft URL after navigation. A successful Cloud send must not generate a false warning.
- Use Cloud's actual Skills tab and Active heading instead of Local's In this project heading.
- Cancel obsolete page appearances, share a fresh observation across queued controls, and invalidate render caches when pages reappear. The actual nine-page Plus archive can be traversed and returned home with model/effort labels restored in 1,026 ms in the embedded SDK harness. Button and dial input still revalidates its target independently.
- Skip unavailable Claude commands on the Actions dial. Omit stale approval/session controls from new shared profiles without deleting their working Codex implementations.

## New master profiles

Five distinct opt-in **Codex + Claude Master** archives cover Plus, Mini, Neo, Standard, and XL. Every page reserves the last two keys for native Previous/Next Page actions. The Mini therefore needs no swipe or editor to reach subsequent pages. Plus keeps Workflows, Actions, Model, and Effort on all pages. Live controls contain fixed Codex/Claude quota/context keys; remaining actions follow the supported foreground app.

The original five Codex archives and original installed profiles are preserved. Masters have separate profile/page/action identities, so importing them does not overwrite hand-built layouts.

## Qualification record

The expanded workflow sweep passed 27 keycaps, four Workflow keys and four Workflow encoder bindings in a genuine SSH session. Every draft matched exactly and was cleared before returning to the original session; nothing was submitted. Two QA harness defects (unbounded AX cleanup traversal and waiting for a key image from an encoder) were corrected and their affected cases rerun. They were not counted as product passes until successful reruns. Model and Effort SDK preview/apply/restore also passed in SSH.

Automated: 814 tests across 56 files pass, including parent-loss/max-hold recording cleanup, reset persistence/account isolation, stale context and exact Cloud route rejection. Type checking, generated asset/profile checks, formatting, documentation and public-tree checks, and Elgato validation pass. All ten profile archives and the packaged plugin pass archive integrity checks. All 36 installed plugin files match the final build.

New-draft Send passes independently in Local, SSH, and Cloud, with the sent message and resulting session verified, no SDK warning, and navigation restored to the original QA chat. The first SSH attempt refused before dispatch; its isolated repeat passed. Cloud workflow coverage includes a keycap, Workflow key, and all four encoder prompts. The reset-cache restart test retains two weekly and one Fable reset as CACHED without reopening Usage; the exact Codex chat context also remains available as CACHED. PTT parent-exit and maximum-hold tests stop the actual recording.

The SDK harness exercises actual bundled handlers in Stream Deck's embedded Node runtime against the real applications. Device previews establish rendering and profile loading. Physical switch actuation requires a person; neither software events nor previews are reported as physical button presses. Actual permission revocation and unavailable-app scenarios are not simulated by disabling the user's permissions or uninstalling applications. Ambiguous targets remain guarded by regression tests and live changed-target refusals.

The Plus Master has nine pages; Mini has twelve. Every installed page was selected through the real UI and checked against the saved current-page identity, then both devices were restored to their first pages. Mini’s live control page shows PTT, Send, Fast, and Permissions; Plus retains all four dials. The original 172 saved-profile files are byte-for-byte unchanged. Neo, Standard, and XL archives are structurally validated; those physical layouts were not tested on attached hardware.

After the verified host relaunch, the plugin remained running through more than two minutes of observation and provider switching. Logs contained the expected background-target refusals during app changes, with no timeout or crash. Installed previews showed Astra/Extra High in Codex and Opus 5.5/High in Claude, current Claude context, retained Codex context, separate provider quota keys, and the corrected Permissions shield.

The final package SHA-256 is `97c6d5ee883000138f3f6d12d3f426a5b123d93120b110d5bff400654b82f2c6`. Private detailed traces and screenshots remain outside tracked source.

## References

- [ChatGPT/Codex commands](https://learn.chatgpt.com/docs/reference/commands), reviewed November 14, 2026 and compared with the tested controls.
- [Claude Desktop reference](https://code.claude.com/docs/en/desktop), reviewed November 14, 2026 and compared with Local and Project surfaces.
