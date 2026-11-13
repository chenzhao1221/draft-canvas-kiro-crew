# Requirements: Draft Canvas Crew v1

Status: approved scope (frozen decisions D1–D10 in `design.md` §1).
Normative wire formats and adapter contract: `docs/ADAPTER_INTERFACE.md` (cited as "AI §n").
Notation: EARS. "THE SYSTEM" means Draft Canvas (core + ui + Kiro Crew adapter and panel) unless a component is named.

## Glossary

- **Draft fence**: a top-level Markdown fence ` ```draft id="…" ` in an assistant message (AI §10).
- **Version n**: the n-th committed appearance of a draft id in the session, counted by the plugin (1-based).
- **Latest version**: the version with the highest n for an id.
- **Working copy**: uncommitted local text for one draft, based on a committed version.
- **Changelog**: a ` ```draft-changelog ` fence with SEARCH/REPLACE blocks (AI §11).
- **Rewrite message**: a ` ```draft-rewrite ` fence plus instruction (AI §12).
- **Slot**: a Kiro Crew chat session; its key is the `sessionId`.
- **Composer**: the unsent message text box of a Crew chat.

## REQ-1 Draft fence parsing

1.1 WHEN an assistant message is complete, THE SYSTEM SHALL extract every closed, top-level `draft` fence with a valid `id` (or no `id`, see 1.4) as defined in AI §10.
1.2 THE SYSTEM SHALL ignore `draft` fences in user, system and tool messages.
1.3 THE SYSTEM SHALL ignore a `draft` fence opener that lies inside another fenced code block, inside a block quote or list item, or indented by 4 or more spaces.
1.4 IF a `draft` fence has no `id` attribute, THEN THE SYSTEM SHALL give it the stable auto id `draft-1`, so that all id-less drafts of a session are versions of one draft. IF a `draft` fence has an `id` that is present but invalid, THEN THE SYSTEM SHALL not create a version from it. (Changed in 0.1.3: before, a missing `id` was ignored.)
1.5 THE SYSTEM SHALL accept opening fences of 3 or more backticks and SHALL close a fence only at a line of at least as many backticks with nothing but whitespace after them.
1.6 THE SYSTEM SHALL normalize `\r\n` and lone `\r` to `\n` before parsing.
1.7 THE SYSTEM SHALL default `lang` to `markdown` when absent.
1.8 IF parsing fails for any reason, THEN THE SYSTEM SHALL skip the malformed fence without throwing and continue with the rest of the message.

## REQ-2 Version chain

2.1 WHEN one assistant message contains several closed `draft` fences with the same `id`, THE SYSTEM SHALL commit only the last of them.
2.2 THE SYSTEM SHALL number versions of an id 1, 2, 3, … in conversation order, counting committed appearances.
2.3 THE SYSTEM SHALL store the `rev` attribute of a `draft` fence as an advisory hint only and SHALL NOT use it for numbering or ordering.
2.4 THE SYSTEM SHALL record for each version its draft id, number, source message id, fence index, rev hint, title, lang, body and timestamp.
2.5 THE SYSTEM SHALL keep versions per (session, draft id) and SHALL treat a new fence with an existing id as a new version of the same draft.
2.6 THE SYSTEM SHALL never modify a committed version.

## REQ-3 Fence generation

3.1 THE SYSTEM SHALL generate `draft`, `draft-changelog` and `draft-rewrite` fences that its own parser reads back to the same values.
3.2 WHEN generating a fence, THE SYSTEM SHALL use a fence length of max(3, 1 + the longest backtick run that starts a body line after 0–3 spaces) (AI §10.4).
3.3 WHEN an attribute value contains `"` or `\`, THE SYSTEM SHALL escape it as `\"` or `\\`; WHEN it contains a backtick or a line break, THE SYSTEM SHALL replace it with `'` or a space.

## REQ-4 Rebuild from history

4.1 WHEN the panel loads, the session changes, the connection is restored, or a `history_reset` event arrives, THE SYSTEM SHALL fetch the session history (Crew: `GET /api/chat/slots/{slot}`) and rebuild all versions from it (AI §13).
4.2 THE SYSTEM SHALL produce the same versions from a rebuild as from processing the same messages incrementally (idempotence).
4.3 WHEN the same assistant message id is processed again with identical text, THE SYSTEM SHALL leave the versions unchanged; IF the text differs, THEN THE SYSTEM SHALL rebuild from history.
4.4 WHERE the history is reported as `window`, THE SYSTEM SHALL show a notice that older versions may be missing.
4.5 WHEN a stored working copy's base version is missing or its body hash differs after rebuild, THE SYSTEM SHALL mark the working copy stale and offer review against the latest version or discard, and SHALL NOT apply it silently.
4.6 THE SYSTEM SHALL restore sent-changelog state by parsing `draft-changelog` fences in user messages of the history, without creating versions from them.

## REQ-5 Streaming

5.1 WHILE an assistant message is streaming, THE SYSTEM SHALL show the body of an open or newly closed `draft` fence as a read-only preview marked "streaming".
5.2 THE SYSTEM SHALL NOT commit a version from streamed chunks; it SHALL commit only from the complete message text at `assistant_done`.
5.3 IF a `draft` fence is still unclosed when the assistant message is complete, THEN THE SYSTEM SHALL discard it, commit nothing for it, and show a notice naming the draft id.
5.4 WHEN `assistant_done` arrives, THE SYSTEM SHALL remove the preview for that message.

## REQ-6 Editing and working copy

6.1 THE SYSTEM SHALL let the user edit the latest version of a draft in a CodeMirror 6 editor and SHALL show older versions read-only.
6.2 WHEN the user edits the latest version, THE SYSTEM SHALL create or update a working copy recording the base version number, base hash and current text.
6.3 WHEN the working copy text equals its base version, THE SYSTEM SHALL remove the working copy.
6.4 THE SYSTEM SHALL show an uncommitted-changes indicator with the working-copy status (dirty, staged, staged-stale, sent, stale-base) and a diff of the working copy against its base on request.
6.5 THE SYSTEM SHALL never present a working copy as a committed version.
6.6 WHEN the user clicks "Discard changes", THE SYSTEM SHALL remove the working copy after confirmation.

## REQ-7 Working-copy storage

7.1 THE Crew adapter SHALL store working copies in the panel tab's `localStorage`, keyed by session id and draft id.
7.2 WHEN the panel is mounted again, THE SYSTEM SHALL restore stored working copies for the session on a best-effort basis.
7.3 IF storage fails, THEN THE SYSTEM SHALL keep the working copy in memory and show a non-blocking notice.
7.4 THE SYSTEM SHALL treat loss of stored working copies as loss of uncommitted edits only; committed versions SHALL remain rebuildable from history.

## REQ-8 Changelog building

8.1 WHEN a changelog is built, THE SYSTEM SHALL produce Aider-style SEARCH/REPLACE blocks inside `*** Begin Patch` / `*** End Patch` in a `draft-changelog` fence with `id`, `from` = base version number and `to` = `from` + 1 (AI §11).
8.2 THE SYSTEM SHALL make each SEARCH section match the base version exactly once as a contiguous run of lines, adding context lines until it does.
8.3 THE SYSTEM SHALL order blocks by base position, merge blocks whose ranges would overlap, and verify that applying the blocks to the base yields the working copy exactly; IF verification fails, THEN THE SYSTEM SHALL emit one block whose SEARCH is the whole base.
8.4 THE SYSTEM SHALL build each changelog cumulatively against the latest committed version.
8.5 IF a SEARCH or REPLACE line would equal a marker line, THEN THE SYSTEM SHALL refuse to stage that draft and tell the user which line to change.
8.6 THE SYSTEM SHALL produce no changelog for a draft without uncommitted edits.

## REQ-9 Staging the changelog (primary path)

9.1 THE panel SHALL provide an explicit "Add changes to my message" button; THE SYSTEM SHALL NOT stage changelogs automatically.
9.2 WHEN the user clicks the button, THE SYSTEM SHALL build changelogs for every draft of the session with unstaged edits, join them with one blank line, and call `useChatLauncher().openChat({ slotKey, message, autoSend: false })` to append them to that slot's unsent composer text.
9.3 WHEN the append succeeds, THE SYSTEM SHALL record the staged changelog hash per draft and tell the user to send their message in the chat.
9.4 WHILE no draft of the session has unstaged edits, THE SYSTEM SHALL disable the button; WHILE the selected draft's current changelog is already staged and unchanged, THE SYSTEM SHALL say "Already in your message".
9.5 WHEN the user edits a draft after staging, THE SYSTEM SHALL mark it staged-stale, warn that the composer holds an outdated changelog that the panel cannot remove, and offer to append an updated changelog that supersedes it.
9.6 IF the combined text exceeds the host's byte cap, THEN THE SYSTEM SHALL not call the host and SHALL show a "too large" notice.
9.7 THE Crew adapter SHALL report fidelity `persisted` with `requiresUserSend: true` for this path, subject to REQ-11.4.

## REQ-10 Sent detection

10.1 WHEN a user message arrives that contains a `draft-changelog` fence whose `id` matches a working copy and whose `from` equals its base version, THE SYSTEM SHALL record that changelog's hash as sent.
10.2 WHEN the working copy's current changelog equals the sent changelog, THE SYSTEM SHALL show the status "sent, waiting for a new version".
10.3 WHEN a user message contains several changelogs for one id, THE SYSTEM SHALL use the last one.

## REQ-11 Hook fallback and fidelity

11.1 THE SYSTEM SHALL implement the `UserPromptSubmit` hook path only IF the reload verification of the primary path (REQ-21.6) fails.
11.2 WHERE the hook path is used, THE Crew adapter SHALL report `TranscriptFidelity = 'context-only'`, `canRewritePersistedUserMessage: false` and `maxInjectBytes: 65536`, and THE panel SHALL show a warning that changelogs will not appear in the chat history after reload.
11.3 WHERE the hook path is used, THE SYSTEM SHALL keep hook stdout under 64 KiB and SHALL refuse larger payloads before the hook runs.
11.4 THE SYSTEM SHALL report fidelity according to the observed result of the reload test and SHALL NOT report `persisted` for a path that failed it.

## REQ-12 Selection rewrite

12.1 WHEN the user selects non-empty text in the latest version, THE panel SHALL offer a rewrite popover with an instruction field and a Send button.
12.2 WHEN the user sends, THE SYSTEM SHALL send immediately, as a user message, a `draft-rewrite` fence containing only the selected text, with `rev` = the version number, 1-based `start_line`/`end_line`, and `start_offset`/`end_offset` in Unicode code points (end exclusive), followed by a blank line and the instruction (AI §12).
12.3 THE SYSTEM SHALL send the whole document only when the selection is the whole document.
12.4 THE SYSTEM SHALL convert editor positions to code points so that characters outside the Basic Multilingual Plane count as one.
12.5 IF a working copy exists and the selection lies entirely in text unchanged since the base version, THEN THE SYSTEM SHALL map the coordinates to the base version; IF the selection overlaps edited text, THEN THE SYSTEM SHALL disable Send and ask the user to send or discard their edits first.
12.6 IF the instruction is empty, THEN THE SYSTEM SHALL disable Send.
12.7 THE Crew adapter SHALL send the rewrite message via `POST /api/chat` (or, per verification V-5, `openChat` with `autoSend: true`).
12.8 WHEN the next assistant message after a rewrite contains a `draft` fence for the same id, THE SYSTEM SHALL show it as the new latest version and open the review against the previous text; IF it contains none, THEN THE SYSTEM SHALL show a notice.

## REQ-13 Per-hunk accept / reject

13.1 WHEN a new version arrives while a working copy exists, or in answer to a rewrite, THE SYSTEM SHALL open a `@codemirror/merge` review between the previous text (working copy, else previous version) and the new version.
13.2 THE review SHALL offer Accept and Reject per hunk and Accept all / Reject all.
13.3 WHEN the review is finished, THE SYSTEM SHALL keep the new version's text for accepted hunks and the previous text for rejected hunks, and store the result as a working copy against the new version, or remove the working copy if the result equals the new version.
13.4 THE review SHALL only shape the working copy and SHALL NOT modify any committed version.

## REQ-14 Version paging and compare

14.1 THE panel SHALL let the user page through committed versions (previous, next, latest) and SHALL show "vN of M".
14.2 THE panel SHALL let the user compare any two committed versions in a read-only diff view.
14.3 THE panel SHALL list the session's drafts in order of first appearance.

## REQ-15 Crew App and panel tab

15.1 THE app SHALL be a Crew App with id `draft-canvas`, display name "Draft Canvas" and `minKiroCrewVersion` `0.12.2`.
15.2 THE manifest SHALL declare one `contributes.panelTabs` entry with id `draft-canvas`, a `title`, `menuLabel`, a lucide icon name, and an `entry` without a `ui/` prefix.
15.3 THE manifest's `permissions.api` SHALL allow the routes `GET /api/chat/slots`, `GET /api/chat/slots/{slot}` and `POST /api/chat` and no others (plus a fallback route only if REQ-11 applies). Entries SHALL be bare pathnames (`/api/chat/slots`, `/api/chat`), because the Crew 0.12.2 SDK matches the pathname as written and has no method or `{slot}` syntax.
15.4 THE app SHALL treat `@kirocrew/app-sdk`, React, ReactDOM and lucide-react as host-provided externals and SHALL NOT bundle them.
15.5 THE app SHALL NOT include an MCP App, `ui.pages`, or a block editor in v1.
15.6 Because Crew has no API to open a panel tab, THE README, the skill and the panel's empty state SHALL tell the user to open Draft Canvas from the chat side-panel + menu; THE SYSTEM SHALL NOT attempt to open the tab programmatically.

## REQ-16 Visibility gating

16.1 WHILE `useAppInfo().active` is `false`, THE panel SHALL not poll, animate or render streaming previews, and SHALL keep its event subscription.
16.2 WHEN `active` changes from `false` to `true` and events arrived while hidden, THE panel SHALL perform one history fetch and rebuild.
16.3 WHERE `active` is `undefined`, THE panel SHALL behave as visible.

## REQ-17 Skill

17.1 THE app SHALL ship a draft-fence skill of under one page that teaches the model: when to emit a `draft` fence; to reuse the same id for revisions; to output the full draft every time; to use 4 or more backticks when the draft contains code fences; how to read `draft-changelog` (apply to `from`, last one wins); how to answer `draft-rewrite` with a full new `draft` fence for the same id; and to tell the user once to open Draft Canvas from the chat side-panel + menu.
17.2 THE skill SHALL be advice and SHALL NOT override the system prompt.
17.3 IF the model emits no draft fence, THEN THE SYSTEM SHALL show no draft and SHALL NOT fail.

## REQ-18 Host adapter contract and core isolation

18.1 `packages/core` SHALL contain no DOM, network, storage or host SDK access and SHALL depend only on jsdiff.
18.2 THE `HostAdapter` types SHALL live in `packages/core/src/adapter/` and match `docs/ADAPTER_INTERFACE.md`, `interfaceVersion` `'1'`.
18.3 THE Kiro Crew adapter SHALL implement `HostAdapter` and SHALL be the only code that uses Crew APIs.
18.4 THE UI SHALL depend only on core's public API and an injected `HostAdapter`.
18.5 THE v1 repository SHALL NOT contain packages, folders or stubs for other hosts.
18.6 WHEN a file in `packages/core/src/adapter/` changes, THE same change SHALL update `docs/ADAPTER_INTERFACE.md`.

## REQ-19 Errors and degradation

19.1 IF an adapter call fails, THEN THE SYSTEM SHALL show the error as a notice or banner and SHALL keep the panel usable.
19.2 THE SYSTEM SHALL degrade per capability flag as defined in AI §7.
19.3 IF the connection drops, THEN THE panel SHALL show the connection state and SHALL rebuild from history after reconnecting.

## REQ-20 Licence and attribution

20.1 THE repository SHALL be licensed Apache-2.0 with `LICENSE` and `NOTICE` at the root.
20.2 WHEN a third-party dependency is added, THE same change SHALL add a `NOTICE` entry with its name, licence, URL and what is used.
20.3 THE project SHALL credit Aider (marker format), Continue.dev and Open Canvas (UX references) in `NOTICE` and SHALL NOT copy their code without adding attribution.
20.4 THE project SHALL use only dependencies whose licences are compatible with Apache-2.0.

## REQ-21 End-to-end acceptance (PLAN.md §7)

21.1 WHEN the user asks the agent in Kiro Crew to write a short section and the agent replies with a `draft` fence, THE Draft Canvas panel (opened from the + menu) SHALL show the draft as version 1.
21.2 WHEN the user edits that draft in the panel, THE SYSTEM SHALL keep the edit as a working copy and show it as uncommitted.
21.3 WHEN the user clicks "Add changes to my message" and sends a further request, THE model's reply SHALL reflect the changelog, and after reloading the session THE persisted user message SHALL contain the `draft-changelog` fence (primary path).
21.4 WHEN the user selects one sentence and asks to make it more colloquial, THE SYSTEM SHALL send only the selection and its position, and THE reply SHALL contain a new `draft` fence for the same id that the panel shows as the next version.
21.5 THE SYSTEM SHALL parse and generate all three fences, show an unclosed streaming fence temporarily, rebuild versions from the current session, show local diffs and page versions, install locally as a Crew App with `panelTabs`, and ship the skill.
21.6 THE project SHALL run the reload test of AI §8.1 for the primary path and SHALL write the observed behaviour (fidelity, Crew version, date) in the README.

## REQ-22 Documentation

22.1 THE repository SHALL contain `docs/ADAPTER_INTERFACE.md` as a standalone contract for outside adapter implementers.
22.2 THE repository SHALL contain `docs/FENCE_SPEC.md` with the three fence grammars, escaping rules and examples, consistent with AI §10–12.
22.3 THE README SHALL describe install, opening Draft Canvas from the chat side-panel + menu, the verified changelog persistence behaviour, and the limits in `design.md` §8.
