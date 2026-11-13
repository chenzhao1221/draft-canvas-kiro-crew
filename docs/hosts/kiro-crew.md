# Draft Canvas on Kiro Crew: verification notes (T-40)

Status: **notes, not a README.** The README and the install guide come later (T-60).

## How these notes were produced

This round did **not** read the live Crew install, the Crew SDK docs or any recorded Gateway traffic. The findings come only from three in-repo sources:

- `docs/research/r0-crew-plugin-and-oss.md` (research gathered 2026-11-13 against Crew 0.12.2, and its read of the Crew docs and source),
- `.kiro/specs/crew-v1/design.md` sections 7.4, 7.5 and 7.7 (V-1 to V-9 and their defaults),
- `docs/ADAPTER_INTERFACE.md` section 16.

So every item below is one of:

- **Documented**: stated in the r0 notes (a secondary source for the Crew docs).
- **Default (unverified)**: the design's default for that item, used because no source answers it. It stays unverified until recorded Gateway traffic or the Crew docs confirm it. T-47 (recorded traffic) and T-49 (reload test) are WorkBuddy tasks and have not run.

## Findings V-1 to V-10

| Id | Question | Finding | Status | What the code does |
|---|---|---|---|---|
| V-1 | How does the panel entry learn its chat slot? | The sources describe no API that gives a panel tab its slot key. `GET /api/chat/slots` lists sessions. | **Default (unverified)**: session picker | `panel.tsx` passes `slotKey: null`. `getActiveSession()` returns `null` and the panel shows a picker built from `listSessions()`. `KiroCrewAdapter.setSlot()` exists for when the slot becomes known. Frames that carry no slot are ignored while no slot is set. |
| V-2 | Entry module export contract | r0: the host mounts `entry` as an ESM module from the app's `ui/` directory at `/apps/<name>/ui/<entry>`. The export shape is not stated. | **Default (unverified)**: default-exported React component | `src/panel.tsx` default-exports `DraftCanvasTab`. |
| V-3 | Payload fields of `chat_chunk`, `chat_done`, `chat_message` | r0 names the three frames only. No payload shape is recorded. | **Default (unverified)**: map by recorded frames, none exist | `src/frames.ts` probes several field names for slot, id, text, role and time (for example `slot`/`slot_key`, `message_id`/`id`, `delta`/`text`/`content`). Chunk text is assumed to be a delta, not cumulative text. Narrow these lists once frames are recorded. |
| V-4 | Shape and completeness of `GET /api/chat/slots/{slot}` | r0: this route returns the message history for a slot. Its shape, and whether it starts at the first message, are not stated. | **Default (unverified)**: report `'window'` | `src/history.ts` accepts a bare array or a wrapper object (`messages`, `history`, `items`, …) and probes field names. Missing ids become `${slot}:${index}`. `completeness` is always `'window'`, so `canReadFullHistory` is `false` and the panel warns that older versions may be missing. |
| V-5 | `POST /api/chat` request body | r0 lists `POST /api/chat` (and the Python client's `send_message(slot, text)`) but gives no body. r0 does document that `openChat` with `autoSend: true` or omitted sends immediately and suggests it for selection rewrite. | **Default (unverified)**: use `openChat({ autoSend: true })` | `sendNow` calls `openChat({ slotKey, message, autoSend: true })`. `POST /api/chat` stays in `permissions.api` but is not called. Pass `postChatBody` to `KiroCrewAdapter` once the body is confirmed; `sendNow` then posts instead. |
| V-6 | Does `openChat` with `autoSend: false` add a separator, focus, or switch chat? | r0 and the design: it appends to that session's unsent composer draft. Separator, focus and chat switching are not stated. | Append: **documented**. Rest: **default (unverified)** | `injectNextTurn` sends `"\n\n" + text`. The adapter cannot read the composer, so it always starts a new paragraph. If Crew already separates appended text, there is a harmless extra blank line. |
| V-7 | `permissions.api` entry syntax | r0: `permissions.api` must allowlist the chat routes the app calls. The design's manifest example writes them as `"METHOD /path"` strings. | **Default (unverified)**: `"METHOD /path"` strings | `app.json` lists exactly `GET /api/chat/slots`, `GET /api/chat/slots/{slot}`, `POST /api/chat`. |
| V-8 | Can an app bundle a skill? | Not stated. The design's fallback is install instructions. | **Default (unverified)**: manual install | `app.json` does not reference the skill. `skill/draft-fence.md` ends with install notes. The exact location where Crew reads skills or steering files is not recorded here; add it after checking the Crew docs. |
| V-9 | Required top-level `app.json` keys | r0: an app is a directory with `app.json`. `contributes.panelTabs` has at most 8 entries, each requiring `id`, `title`, `menuLabel` and `entry`, with optional `menuDescription` and `icon` (a lucide-react name). `id` matches `^[a-z][a-z0-9_-]{0,63}$`. `entry` must not start with `ui/`. | `panelTabs` rules: **documented**. Other top-level keys (`name`, `displayName`, `version`, `description`, `license`): **default (unverified)** from the design's illustrative manifest | `app.json` follows the design's example. Check it against the manifest docs before packaging. |
| V-10 | Reload test of the composer path (ADAPTER_INTERFACE 8.1) | Not run. | **Unverified** | `injectNextTurn` returns `fidelity: 'persisted'` as the design specifies, and `canRewritePersistedUserMessage` is `true`. Neither claim is verified. Do not state persistence in the README until T-49 passes. If T-49 fails, build the hook fallback (T-50). |

## Other facts used (all from the r0 notes)

- Crew version found when the research was done: 0.12.2. The Gateway listens on `http://localhost:5476` by default.
- Crew has no API to open a panel tab programmatically. The user opens Draft Canvas from the chat side-panel **+ menu**. `canAutoOpenPanel` is `false` and the panel's `openHint` is "Open Draft Canvas from the chat side-panel + menu."
- A panel tab stays mounted while hidden. `useAppInfo().active` is `true` only while the tab is visible; `undefined` counts as visible. The panel passes it to `DraftCanvasPanel` as `active`.
- `@kirocrew/app-sdk`, `react`, `react-dom` and `lucide-react` come from the host import map and are bundler externals. The repository holds only a local ambient declaration for the SDK hooks (`src/types/kirocrew-app-sdk.d.ts`).
- The `UserPromptSubmit` hook adds its stdout to the model context and is not documented as rewriting the persisted user message (relevant only to the fallback, T-50).

## What the adapter assumes

Because the items above are defaults, the adapter is written to degrade rather than guess:

- **Frames without a persisted id.** If a `chat_done` or `chat_message` frame lacks an id or text, the adapter reads the history for that slot and emits the last persisted message of that role. It emits `assistant_done` once per message id.
- **Streaming ids.** Chunks use the frame's message id, or `stream:<slot>` if there is none. If the final message has a different id, the adapter emits `history_reset` right after `assistant_done`, and core rebuilds from history, which drops the preview.
- **If frame ids differ from history ids**, an incremental update could count a version twice until the next rebuild (reconnect, reload, or the panel becoming visible again). Recorded traffic will show whether this happens.
- **Errors.** Failed requests map to `HostAdapterError`: 403 `permission_denied`, 404 `session_not_found`, 413 `payload_too_large`, 429 `rate_limited` (with `Retry-After` when present), anything else `host_error`. How the SDK reports an HTTP status is unverified, so the status is looked up in `status`, `statusCode`, `response.status` and the message text. The adapter never retries a send.
- **Connection state.** The SDK gives no connection events in the sources used, so the adapter emits none. The panel catches up by re-reading history when it becomes visible again.
- **Storage.** Working copies live in the panel tab's `localStorage` under `draft-canvas:v1:wc:<encodeURIComponent(sessionId)>:<encodeURIComponent(draftId)>`. Records are validated on read; a corrupt record counts as missing. Write failures become `host_error` and the panel keeps the copy in memory.

## Open items for later tasks

- T-47: record Gateway JSON and WebSocket frames; narrow `frames.ts` and `history.ts`; resolve V-1, V-3, V-4, V-5, V-6.
- T-48: check `app.json` against the manifest docs (V-7, V-9); learn whether a skill can be bundled (V-8); emit `ui/panel.js`.
- T-49: run the reload test (V-10) and record fidelity, Crew version and date.
