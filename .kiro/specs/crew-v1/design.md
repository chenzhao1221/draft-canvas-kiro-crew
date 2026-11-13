# Design: Draft Canvas Crew v1

Inputs: `requirements.md` (this folder), `.kiro/specs/module-plan/module-plan.md` (approved), `docs/research/r0-crew-plugin-and-oss.md`, `../PLAN.md`.
Normative adapter contract: **`docs/ADAPTER_INTERFACE.md`**. This design does not restate the types; where they differ, the document wins and this file is corrected.

## 1. Frozen decisions

| # | Decision |
|---|---|
| D1 | Licence Apache-2.0 (`LICENSE`, `NOTICE`). |
| D2 | Changelog injection: `useChatLauncher().openChat({ slotKey, message, autoSend: false })` appends to the unsent composer; the changelog persists in the user message when sent. The `UserPromptSubmit` hook is a documented fallback, built only if the primary path fails the reload test; it is `context-only`. |
| D3 | Staging is an explicit "Add changes to my message" button. No debounce auto-staging. |
| D4 | Changelog body: Aider SEARCH/REPLACE blocks inside `*** Begin Patch` / `*** End Patch`. |
| D5 | Crew cannot open a panel tab programmatically. The user opens Draft Canvas from the chat side-panel + menu. |
| D6 | Editor: CodeMirror 6 + `@codemirror/merge`. No block editor. |
| D7 | App id `draft-canvas`, display name "Draft Canvas", `minKiroCrewVersion` 0.12.2. |
| D8 | No MCP App in v1. |
| D9 | Working copies in panel tab `localStorage`, keyed by session + draft id, best-effort, never a committed version. |
| D10 | v1 builds core, ui and the Crew adapter/panel only. No other host packages. |

## 2. Architecture

```
 Kiro Crew (host)                                     packages/hosts/kiro-crew
 ┌───────────────────────────┐   useAppApi    ┌──────────────────────────────────┐
 │ Gateway :5476             │◄──────────────►│ KiroCrewAdapter (HostAdapter)    │
 │  GET /api/chat/slots      │   useAppEvents │  - maps frames → HostEvent       │
 │  GET /api/chat/slots/{s}  │───────────────►│  - injectNextTurn → openChat     │
 │  POST /api/chat           │ useChatLauncher│    (autoSend: false)             │
 │ WS chat_chunk/done/message│◄───────────────│  - sendNow → POST /api/chat      │
 │ Composer (unsent text)    │                │  - LocalStorageWorkingCopies     │
 │ Side-panel tab host       │── mounts ─────►│ panel entry (React)              │
 └───────────────────────────┘ useAppInfo     └───────────────┬──────────────────┘
                                                              │ props: adapter, active
                                              ┌───────────────▼──────────────────┐
                                              │ packages/ui  DraftCanvasPanel    │
                                              │  React + CodeMirror 6 + merge    │
                                              └───────────────┬──────────────────┘
                                                              │ public API only
                                              ┌───────────────▼──────────────────┐
                                              │ packages/core (no DOM, no SDK)   │
                                              │  fence · versions · changelog ·  │
                                              │  selection · review · session    │
                                              │  adapter types                   │
                                              └──────────────────────────────────┘
```

Dependency direction: `hosts/kiro-crew → ui → core`, and `hosts/kiro-crew → core`. Core depends only on `diff` (jsdiff).

## 3. Core (`packages/core`)

All functions are pure unless noted. Text inputs are normalized to LF by `normalizeEol` at the entry points (`parseFences`, `rebuild`, controller).

| Module | Main exports | Notes |
|---|---|---|
| `adapter/` | All types of ADAPTER_INTERFACE §4, `HostAdapterError`, `INTERFACE_VERSION` | Changing a file here requires updating `docs/ADAPTER_INTERFACE.md` (agent hook reminds). |
| `text/` | `normalizeEol(s)`, `splitLines(s)`, `joinLines(a)`, `codePointLength(s)`, `utf16ToCodePoint(line, i)`, `codePointToUtf16(line, cp)`, `utf8ByteLength(s)`, `hashText(s)` | `hashText` = 32-bit FNV-1a over UTF-8, 8 lowercase hex digits. |
| `fence/scan` | `scanFences(text): ScannedFence[]` | Line scanner per ADAPTER §10.1: tracks all top-level fences (backtick and tilde) so draft openers inside other blocks are content. Returns kind, attrs, body, closed, fenceLength, fenceIndex, line range. |
| `fence/attrs` | `parseAttrs(info)`, `formatAttrs(obj)` | Quoted values with `\"` / `\\`; bare values; last key wins; unknown keys ignored. |
| `fence/parse` | `parseDraftFences(text)`, `parseChangelogFences(text)`, `parseRewriteFences(text)` | Validates `id` and numeric attributes. Changelog body parsed into blocks; malformed body → fence ignored. |
| `fence/generate` | `fenceLengthFor(body)`, `formatDraftFence(f)`, `formatChangelogFence(c)`, `formatRewriteMessage(r)` | Implements §10.4 length rule. `formatChangelogFence` output is the **canonical text** used for `stagedHash` / `sentHash`. |
| `fence/stream` | `StreamTracker` (stateful): `push(messageId, delta)`, `previews(messageId): StreamPreview[]`, `end(messageId)` | Re-scans the accumulated buffer (holding back an incomplete last line); reports open and closed draft fences for preview only. |
| `versions/` | `VersionStore`, `rebuild(messages): VersionStore`, `applyAssistantMessage(store, msg)` | Algorithm ADAPTER §13. Store is keyed by draft id within one session; records processed message ids and their text hash for idempotence. |
| `changelog/` | `buildChangelog(id, base, baseN, text): ChangelogFence \| ChangelogError`, `applyChangelog(base, blocks): string`, `validateChangelog(base, blocks)` | Uses jsdiff `diffLines`; widening, merging, self-check and whole-document fallback per ADAPTER §11.2; errors `marker_conflict`, `no_changes`. |
| `selection/` | `toRewriteRequest(versionBody, rev, range, instruction)`, `mapWorkingRangeToBase(base, working, range)` | `range` is in code points of the working text; mapping succeeds only if the range lies in unchanged text (jsdiff), else returns `null`. |
| `review/` | `computeHunks(left, right): Hunk[]`, `resolveReview(left, right, decisions): string` | `decisions[i]` is `accept` (take right) or `reject` (keep left). Result is the new working-copy text against `right`'s version. |
| `session/` | `DraftSessionController` | Stateful orchestrator; only module that calls the adapter. Emits a `SessionSnapshot` to subscribers (the UI). |

### 3.1 Data model

```ts
interface DraftState {
  draftId: string;
  title?: string;                 // from the latest version that has one
  lang: string;
  versions: DraftVersion[];       // committed, n = index + 1
  workingCopy?: WorkingCopy;      // at most one, against versions[baseVersion-1]
  status: WorkingCopyStatus;
  preview?: StreamPreview;        // streaming, read-only, never committed
  review?: ReviewState;           // pending per-hunk review
  pendingRewrite?: { rev: number; sentAt: string };
}

type WorkingCopyStatus =
  | 'clean'          // no working copy
  | 'dirty'          // edits not staged
  | 'staged'         // current changelog appended to composer, not yet seen in a user message
  | 'staged-stale'   // edited after staging; composer holds an outdated changelog
  | 'sent'           // a user message contains a changelog equal to the current one
  | 'stale-base';    // base version missing or changed after rebuild

interface StreamPreview { messageId: string; body: string; closed: boolean; title?: string }
interface ReviewState { leftText: string; leftLabel: string; rightVersion: number; hunks: Hunk[]; decisions: ('accept'|'reject'|null)[] }

interface SessionSnapshot {
  session: SessionRef | null;
  completeness: HistoryCompleteness;
  fidelity: TranscriptFidelity;    // from capabilities, updated by the last InjectResult
  connection: 'connected' | 'reconnecting' | 'disconnected';
  drafts: DraftState[];            // order of first appearance
  notices: Notice[];               // e.g. "unclosed draft discarded", storage errors
}
```

Status is derived, not stored: compare `hashText(formatChangelogFence(current))` with `stagedHash` and `sentHash`.

## 4. Fence grammar summary

Full grammar, attribute table, escaping and examples: ADAPTER_INTERFACE §10–12; `docs/FENCE_SPEC.md` (to be written) repeats them for model and user readers.

- `draft id rev? title? lang?`: assistant only; full text; same id = new version; last fence of an id in one reply wins; `rev` advisory; plugin number `n` = count of committed appearances.
- `draft-changelog id from to`: plugin-generated; SEARCH/REPLACE inside Begin/End Patch; cumulative against `from`; last one for an id supersedes.
- `draft-rewrite id rev start_line end_line start_offset end_offset`: plugin-generated; body = selection; instruction after a blank line; 1-based lines, code-point offsets, end exclusive.
- Top-level backtick fences only; fence length `max(3, longest leading backtick run + 1)`.

## 5. Flows

### 5.1 Startup and rebuild

1. Panel entry renders; builds `CrewBindings` from SDK hooks; constructs `KiroCrewAdapter` once (`useMemo`) and passes it to `DraftCanvasPanel`.
2. Controller: `connect()` → `subscribe()` (buffer) → `getActiveSession()` → `getHistory()` → `rebuild()` → load working copies (`storage.list` or `load` per draft) → check `baseHash` → apply buffered events (dedupe by message id) → publish snapshot.
3. User messages in history are scanned with `parseChangelogFences` to restore `sentHash` (no versions).
4. `history_reset` or `connection: connected` → steps 2–3 again. `session_changed` → drop state, repeat.

### 5.2 Streaming

1. `assistant_chunk` → `StreamTracker.push`. If an open or closed draft fence is present, `DraftState.preview` is set (new drafts appear as preview-only entries). Rendered read-only with a "streaming" badge, only while `active`.
2. `assistant_done` → tracker `end`; parse `message.text` (not the buffer); commit closed fences via `applyAssistantMessage`; clear preview.
3. If the final text contains an unclosed draft fence, add notice "Draft `<id>` was not finished and was not saved". Nothing is committed.

### 5.3 Editing and storage

- The editor shows the working copy if present, else the latest version. Editing creates a working copy `{ baseVersion: latest.n, baseHash, text }`.
- Text equal to the base removes the working copy (status `clean`).
- Saves are debounced (500 ms per draft) to `adapter.storage`; Crew uses `localStorage` key `draft-canvas:v1:wc:<enc(sessionId)>:<enc(draftId)>`. Failures → notice, in-memory copy kept.
- Older versions are read-only. Only the latest version can be edited.

### 5.4 Changelog injection (primary path)

```
User edits ──► status dirty
User clicks "Add changes to my message"
  controller: for each draft with status dirty | staged-stale:
      buildChangelog(...)  ── marker_conflict ─► notice, skip that draft
  text = canonical fences joined by "\n\n"
  if utf8ByteLength(text) > maxInjectBytes ─► "Too large" notice, stop
  adapter.injectNextTurn(slot, text)
     KiroCrewAdapter → openChat({ slotKey: slot, message: separator + text, autoSend: false })
  ◄─ { fidelity: 'context-only', requiresUserSend: true }   (reported until the reload test AI §8.1 passes; then 'persisted')
  stagedHash = hash(canonical fence) per draft; save; status staged
  panel: "Added to your message. Send it in the chat when ready."
User types the request in the Crew composer and sends
  Crew persists the user message (user text + changelog fences)
  chat_message(user) ─► user_message ─► parseChangelogFences ─► sentHash ─► status sent
Assistant replies with a new draft fence (same id)
  assistant_done ─► new version n+1 ─► review (§5.6) of working copy vs n+1
```

- If the user edits after staging, status becomes `staged-stale`; the panel says the message already holds an older changelog and the button reads "Update changes in my message". The new fence is appended; the skill and ADAPTER §11.2 rule 7 make the last one win. The panel cannot remove composer text and says so.
- If status is `staged` (nothing changed), the button is disabled with "Already in your message".
- Separator: the adapter adds `\n\n` before the text unless verification V-6 shows Crew already separates appended text.

### 5.5 Selection rewrite

1. User selects text in the editor and opens the rewrite popover (instruction field + Send).
2. Selection converted from CodeMirror UTF-16 offsets to code points per line.
3. If a working copy exists: `mapWorkingRangeToBase`; `null` → the popover says "This selection includes unsent edits. Add your changes to your message and send it, or discard them, then try again." and Send is disabled.
4. `toRewriteRequest` → `formatRewriteMessage` → size check (`maxSendBytes`) → `adapter.sendNow(slot, text)` (`POST /api/chat`). Set `pendingRewrite`.
5. `user_message` with the rewrite arrives (persisted). The next assistant draft for the id becomes version n+1; because `pendingRewrite` is set, review (§5.6) opens against the previous version (or the working copy, if any).
6. If the reply has no draft fence for the id, `pendingRewrite` is cleared on `assistant_done` with a notice "The reply did not contain a new version of `<id>`".

### 5.6 Per-hunk review

- Opened automatically when a new version arrives while a working copy exists, or when it answers a pending rewrite. Otherwise a "Review changes" button opens it on demand for the latest vs previous version.
- Left = working copy text if one exists, else previous version body. Right = new latest version.
- `@codemirror/merge` shows hunks with Accept / Reject per hunk, plus Accept all / Reject all.
- Accept keeps the right (model) text; reject keeps the left text. On Done, `resolveReview` produces a text; if it equals the latest version, the working copy is removed; otherwise it becomes a new working copy with `baseVersion` = latest (status `dirty`), which flows into the next changelog.
- Committed versions are never modified.

### 5.7 Version paging and compare

- Pager: ‹ prev, "vN of M", next ›, "Latest". Older versions shown read-only.
- Compare: pick two committed versions → read-only merge view (no accept/reject).
- Uncommitted indicator: badge with status and a "Show my changes" diff of working copy vs base.

## 6. UI (`packages/ui`)

`DraftCanvasPanel({ adapter, active, openHint })` (ADAPTER_INTERFACE §14.1). Internally `useDraftSession(adapter)` creates one `DraftSessionController` and subscribes to snapshots.

Layout, top to bottom:

1. **Banners** (only when relevant): fidelity `context-only` warning; history `window` warning; connection state; `stale-base` working copy.
2. **Draft list**: drafts of the session in order of first appearance; streaming entries with a badge. Empty state: "No drafts yet. Ask the agent to write a draft." plus the skill hint.
3. **Header** for the selected draft: title, `vN of M`, pager, Compare, status badge.
4. **Editor**: CodeMirror 6 (`@codemirror/lang-markdown` for `markdown`, plain otherwise), line wrapping, read-only for older versions and previews.
5. **Action bar**: "Add changes to my message" (D3), "Discard changes", "Show my changes".
6. **Rewrite popover**: appears on non-empty selection in the latest version; instruction textarea, Send.
7. **Review view**: replaces the editor while `review` is set; `@codemirror/merge` unified or side-by-side; Accept / Reject per hunk; Accept all / Reject all; Done.
8. **Notices**: dismissible list.

Theme: follow the host theme where the panel entry passes it (Crew `useTheme()`); `packages/ui` takes optional CSS variables and has no Crew import.

Visibility: when `active === false`, the editor stays mounted (keeps CodeMirror state), previews are not rendered, no timers run except the storage debounce flush. On `false → true` with `controller.dirtySinceHidden`, the controller performs one history fetch and rebuild.

## 7. Kiro Crew adapter and App (`packages/hosts/kiro-crew`)

### 7.1 Files

```
packages/hosts/kiro-crew/
  app.json
  src/panel.tsx              panel entry: hooks → bindings → adapter → <DraftCanvasPanel/>
  src/adapter.ts             KiroCrewAdapter implements HostAdapter
  src/bindings.ts            CrewBindings type (thin wrapper over SDK hooks)
  src/frames.ts              chat_chunk / chat_done / chat_message → HostEvent mapping
  src/history.ts             GET /api/chat/slots/{slot} response → Message[]
  src/storage.ts             LocalStorageWorkingCopies implements WorkingCopyStorage
  skill/draft-fence.md       the draft-fence skill text
  README.md                  install, open from + menu, verified behaviour (links to docs/hosts/kiro-crew.md)
```

Build output (produced by WorkBuddy's packaging task): an app folder whose `ui/` contains the entry module named in `app.json`, with `@kirocrew/app-sdk`, `react`, `react-dom`, `lucide-react` left as bare imports for the host import map.

### 7.2 Bindings

React hooks cannot be called inside a class, so the panel entry calls them and passes plain functions:

```ts
interface CrewBindings {
  api: { get(path: string): Promise<unknown>; post(path: string, body: unknown): Promise<unknown> };  // from useAppApi()
  openChat(opts: { slotKey: string; message: string; autoSend: boolean }): void | Promise<void>; // from useChatLauncher()
  slotKey: string | null;      // the chat the tab belongs to (V-1)
  hostVersion?: string;
}
```

Events: the panel entry calls `useAppEvents('chat_chunk' | 'chat_done' | 'chat_message', cb)` and forwards each frame to `adapter.handleFrame(name, payload)`, which maps it (`frames.ts`) and emits `HostEvent`s. When the tab's slot changes, the entry calls `adapter.setSlot(slotKey)`, which emits `session_changed`. `useAppInfo().active` is passed to `DraftCanvasPanel` as `active`.

### 7.3 Method mapping

As in ADAPTER_INTERFACE §16. Additional rules:

- `assistant_done` is emitted once per assistant message id; if neither `chat_done` nor `chat_message` carries the full final text, the adapter fetches `GET /api/chat/slots/{slot}` and emits the persisted message.
- `injectNextTurn` returns `{ ok: true, fidelity: 'context-only', requiresUserSend: true }` once `openChat` resolves or returns, and the adapter reports `canRewritePersistedUserMessage: false`, because AI §8 requires `'context-only'` when unsure and the reload test (V-10, T-49) has not run. After it passes, the adapter returns `'persisted'`. If `openChat` throws → `host_error`.
- `sendNow` tries `POST /api/chat` first with the unverified default body `{ slot, text }`, then falls back once to `openChat({ slotKey, message, autoSend: true })` if the POST fails. It returns `messageId` if the response includes one. It never retries, and never calls both on success.
- Gateway errors: HTTP 403 → `permission_denied`, 404 → `session_not_found`, 413 → `payload_too_large`, 429 → `rate_limited` (with `Retry-After` if present), others → `host_error`.
- Message ids: from the history payload; if absent, `${slot}:${index}` (ADAPTER §9.3).

### 7.4 Manifest

Illustrative; keys other than `contributes.panelTabs`, `permissions.api` and `minKiroCrewVersion` are confirmed against the Crew manifest docs (V-9) before writing.

```json
{
  "name": "draft-canvas",
  "displayName": "Draft Canvas",
  "version": "0.1.1",
  "description": "Edit assistant drafts in a side panel; send your edits with your next message.",
  "license": "Apache-2.0",
  "minKiroCrewVersion": "0.12.2",
  "contributes": {
    "panelTabs": [
      {
        "id": "draft-canvas",
        "title": "Draft Canvas",
        "menuLabel": "Draft Canvas",
        "menuDescription": "Edit drafts from this chat",
        "icon": "FilePenLine",
        "entry": "panel.js"
      }
    ]
  },
  "permissions": {
    "api": ["/api/chat/slots", "/api/chat"]
  }
}
```

- `entry` has no `ui/` prefix (the host resolves it under the app's `ui/` directory).
- `permissions.api` holds bare pathnames. The Crew 0.12.2 SDK compares the request pathname with each entry as written (a bare path also matches everything below it); it has no `"METHOD /path"` form and no `{slot}` parameter (V-7, observed after the first install failed). The list is `/api/chat/slots` (history route included) and `/api/chat`. No wildcard is granted.
- No `ui.pages`, no `mcpServers`, no MCP App, no `backend` in v1 (a backend route appears only if the hook fallback is built, §7.6).
- Skill registration: if Crew Apps can bundle a skill, the manifest references `skill/draft-fence.md`; otherwise the README tells the user how to install it as a Crew steering/skill file (V-8).

### 7.5 Skill (`skill/draft-fence.md`)

Under one page. Content:

1. When to use a draft fence: the user asks for a piece of prose or text they will refine (section, letter, post, outline), or explicitly mentions Draft Canvas. Not for short answers or code the user will run.
2. Format: ` ```draft id="<slug>" title="<title>" lang="markdown" ` … ` ``` `; always the full text; one fence per draft per reply.
3. Revisions: reuse the same `id`; `rev` is optional; never fragments.
4. Nested code: wrap in 4+ backticks when the draft contains ` ``` `.
5. Reading `draft-changelog`: the user edited the draft in the panel; apply the SEARCH/REPLACE blocks to version `from`; the last changelog for an id wins; keep the user's edits unless asked otherwise; reply with a full new `draft` fence for that id when the request involves the draft.
6. Reading `draft-rewrite`: rewrite only the selected passage per the instruction; reply with a full `draft` fence of the whole updated document, same id.
7. Telling the user: the first time a draft is written in a chat, mention once that they can open **Draft Canvas from the chat side-panel + menu** to edit it.

The parser tolerates a model that ignores the skill: no fence means no draft.

### 7.6 Hook fallback (contingent)

Built only if task "Reload verification" shows the composer path does not persist (D2). Design:

- Panel mirrors pending changelogs (per slot) to an app backend route or file the hook can read (mechanism chosen at that time from Crew docs; requires adding that route to `permissions.api`).
- `UserPromptSubmit` hook in `~/.kiro/crew/hooks.json` prints the pending fences for the slot named in its stdin event JSON, then marks them consumed. Output kept under 64 KiB; larger payloads are refused in the panel (`payload_too_large`).
- Adapter reports `canRewritePersistedUserMessage: false`, `canAppendToComposer: false`, `maxInjectBytes: 65536`; `injectNextTurn` returns `{ fidelity: 'context-only', requiresUserSend: false }`; the panel shows the fidelity warning; sent detection follows ADAPTER §8.2 (next `user_message` after injection).
- README states the degraded behaviour.

### 7.7 Verification items (read-only checks during implementation)

Each item is checked against the local Crew 0.12.2 docs (`kiro_crew\docs\apps.md`, `mcp-apps.md`, `steering-and-hooks.md`), the SDK docs, and recorded Gateway traffic. Findings go into `docs/hosts/kiro-crew.md`. None of them changes a frozen decision.

| Id | Question | Default if unresolved |
|---|---|---|
| V-1 | How the panel entry learns its chat slot key | Auto-pick from `GET /api/chat/slots` when the list singles out one chat; otherwise a labelled session picker |
| V-2 | Entry module export contract (default-exported React component?) | Default export a React component |
| V-3 | Payload fields of `chat_chunk`, `chat_done`, `chat_message` | Map by recorded frames |
| V-4 | Shape and completeness of `GET /api/chat/slots/{slot}` | Report `'window'` |
| V-5 | `POST /api/chat` request body | `sendNow` posts `{ slot, text }` (unverified), then falls back once to `openChat({ autoSend: true })` |
| V-6 | Whether `openChat` with `autoSend: false` adds a separator, focuses or switches chat | Adapter adds `\n\n` |
| V-7 | `permissions.api` entry syntax | Bare pathnames, matched as written (observed in the Crew 0.12.2 SDK) |
| V-8 | Whether apps can bundle a skill | Steering-file install instructions in README |
| V-9 | Required top-level `app.json` keys | Per manifest docs |
| V-10 | Reload test (ADAPTER §8.1) of the composer path | Fallback §7.6 |

## 8. Limits

- No programmatic panel-tab opening (D5); `canAutoOpenPanel: false`; `openHint` = "Open Draft Canvas from the chat side-panel + menu."
- Hook stdout cap 64 KiB (fallback only).
- The composer path cannot retract staged text.
- Selection rewrite requires the selection to lie in text unchanged since the latest committed version.
- Lines identical to SEARCH/REPLACE markers cannot be expressed in a changelog (ADAPTER §11.2 rule 9).
- History windows renumber versions from the first visible appearance.
- Working copies are best-effort (D9).

## 9. Error handling

Adapter errors follow ADAPTER_INTERFACE §15. The controller never throws into React; it turns errors into notices or banners. Parsing never throws: malformed fences are ignored (and counted in a debug counter). Storage failures are non-blocking.

## 10. Testing (WorkBuddy)

Kiro writes pure, deterministic functions with injectable clock and storage, so WorkBuddy can test headlessly:

- core unit tests: fences (nesting, lengths, attrs, repeated ids, user-message fences, unclosed), rebuild idempotence, changelog build/apply/validate including widening and marker conflicts, code-point conversion with CJK and emoji, review resolution, status derivation.
- adapter tests against recorded Gateway JSON and WebSocket frames (no live Crew).
- conformance fixtures for ADAPTER §19.
- optional headless smoke and reload test against a local Gateway.
- packaging and licence check.

Test rules: headless or hidden window; close only PIDs the tester started; never kill by image name; do not touch Ollama, llama-server or already-running processes; no extra Crew windows.

## 11. Licence and attribution

- Repository Apache-2.0. `NOTICE` lists each third-party component with name, licence, URL and what was used, added in the same change as the dependency: jsdiff (BSD-3-Clause), CodeMirror 6 and `@codemirror/merge` (MIT), markdown-it (MIT, if used), Aider marker format (Apache-2.0, format only), Continue.dev and Open Canvas (UX references only, no code).
- `@kirocrew/app-sdk`, React, ReactDOM, lucide-react are host-provided and not redistributed.

