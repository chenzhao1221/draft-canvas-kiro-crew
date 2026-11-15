# Draft Canvas on Kiro Crew: notes and status

Status: **notes plus status, not the README.** Installation and usage are in the repository [`README.md`](../../README.md). This file records what is known about Kiro Crew 0.12.2, what the adapter assumes where nothing is known, and what is still unverified.

## How these notes were produced

No live Crew install, Crew SDK docs or recorded Gateway traffic were read. The findings come only from three in-repo sources:

- `docs/research/r0-crew-plugin-and-oss.md` (research gathered 2026-11-13 against Crew 0.12.2, and its read of the Crew docs and source),
- `.kiro/specs/crew-v1/design.md` sections 5.5, 7.4, 7.5 and 7.7 (V-1 to V-10 and their defaults),
- `docs/ADAPTER_INTERFACE.md` section 16.

So every item below is one of:

- **Documented**: stated in the r0 notes (a secondary source for the Crew docs).
- **Default (unverified)**: the design's default for that item, or a conservative choice, used because no source answers it. It stays unverified until recorded Gateway traffic or the Crew docs confirm it.

T-47 (adapter tests) and T-48 (packaging) are WorkBuddy tasks and have landed; the app installs and runs in Kiro Crew 0.12.2. T-49 (reload test) is a WorkBuddy task and **has not run**, so the findings below that depend on it stay unverified.

## Findings V-1 to V-10

| Id | Question | Finding | Status | What the code does |
|---|---|---|---|---|
| V-1 | How does the panel entry learn its chat slot? | No source describes an API that gives a panel tab its slot key. `GET /api/chat/slots` lists sessions. | **Default (unverified)**: auto-pick when the list singles out one chat, else a session picker | `panel.tsx` passes `slotKey: null`. `getActiveSession()` returns, in order: a slot set with `setSlot()`; the chat core last read history for (so the user's pick survives a refresh); an auto-pick from the slot list; otherwise `null`. The auto-pick takes the chat that the list marks as the only current/active one, or the only listed chat, or, when every chat has a last-used time (`updated_at`, `last_active`, `last_message_at` and similar), the strictly newest one. The last rule is a heuristic and may pick the wrong chat. When nothing is picked, or more than one chat is listed, the panel shows a labelled chat picker, also when a single chat is listed but was not picked. Frames that carry no slot use the attached chat and are ignored while none is attached. |
| V-2 | Entry module export contract | r0: the host mounts `entry` as an ESM module from the app's `ui/` directory at `/apps/<name>/ui/<entry>`. The export shape is not stated. | **Default (unverified)**: default-exported React component | `src/panel.tsx` default-exports `DraftCanvasTab`. |
| V-3 | Payload fields of `chat_chunk`, `chat_done`, `chat_message` | r0 names the three frames only. No payload shape is recorded. | **Default (unverified)** | `src/frames.ts` probes several field names for slot, id, text, role and time (for example `slot`/`slot_key`, `message_id`/`id`, `delta`/`text`/`content`). Chunk text is assumed to be a delta, not cumulative text. Narrow these lists once frames are recorded. |
| V-4 | Shape and completeness of `GET /api/chat/slots/{slot}` | r0: this route returns the message history for a slot. Its shape, and whether it starts at the first message, are not stated. | **Default (unverified)**: report `'window'` | `src/history.ts` accepts a bare array or a wrapper object (`messages`, `history`, `items`, …) and probes field names. Missing ids become `${slot}:${index}`. `completeness` is always `'window'`, `canReadFullHistory` is `false`, and the panel says older versions may be missing and that numbering starts at the first visible version. |
| V-5 | `POST /api/chat` request body | r0 lists `POST /api/chat` and the Python client's `send_message(slot, text)` but gives no body. r0 also documents `openChat` with `autoSend: true` (or omitted) as sending immediately. | **Default (unverified)**: body `{ "slot": <slot key>, "text": <message> }` | `sendNow` posts that body to `/api/chat` first. If the call fails with any error, it falls back **once** to `openChat({ slotKey, message, autoSend: true })`. If the POST succeeds, `openChat` is not called. Neither call is retried. A `postChatBody` option on `KiroCrewAdapter` overrides the body once the real one is known. A POST that fails after Crew already accepted the text (for example a timeout) can lead to a second message through the fallback. |
| V-6 | Does `openChat` with `autoSend: false` add a separator, focus, or switch chat? | r0 and the design: it appends to that session's unsent composer draft. Separator, focus and chat switching are not stated. | Append: **documented**. Rest: **default (unverified)** | `injectNextTurn` passes `"\n\n" + text`. The adapter cannot read the composer, so it always starts a new paragraph. If Crew already separates appended text, there is a harmless extra blank line. |
| V-7 | `permissions.api` entry syntax | Corrected after a live failure. r0 and the design guessed `"METHOD /path"` strings. The Crew 0.12.2 app-sdk compares the request **pathname only** (query string removed) with each declared string as written. It strips no method prefix and has no `{slot}` parameters. An entry without a trailing `*` matches that path and everything below it (`path === entry \|\| path.startsWith(entry + "/")`). The SDK refused the old entries with `App "draft-canvas" not permitted to access /api/chat/slots`. | **Observed (Crew 0.12.2 host bundle, read by the owner)** | `app.json` lists bare paths: `/api/chat/slots` (also covers `/api/chat/slots/<slot>`) and `/api/chat`. The matcher cannot restrict by HTTP method, and `/api/chat` also covers anything below it, so no narrower list can allow `POST /api/chat`. `test/permissions.test.ts` holds a copy of the matcher and checks the manifest against the adapter's routes. See [Permission matcher](#permission-matcher-crew-0122). |
| V-8 | Can an app bundle a skill? | Not documented in the in-repo research. | **Unverified**: manual install | `app.json` has no skill field. `skill/draft-fence.md` ends with manual install notes. The place where Crew reads skills or steering files is not recorded here. |
| V-9 | Required top-level `app.json` keys | r0: an app is a directory with `app.json`. `contributes.panelTabs` has at most 8 entries, each requiring `id`, `title`, `menuLabel` and `entry`, with optional `menuDescription` and `icon` (a lucide-react name). `id` matches `^[a-z][a-z0-9_-]{0,63}$`. `entry` must not start with `ui/`. | `panelTabs` rules: **documented**. Other top-level keys (`name`, `displayName`, `version`, `description`, `license`): **default (unverified)** from the design's illustrative manifest | `app.json` follows the design's example. Check it against the manifest docs before packaging (T-48). |
| V-10 | Reload test of the composer path (ADAPTER_INTERFACE 8.1) | Not run (T-49). | **Unverified** | `injectNextTurn` returns `fidelity: 'context-only'` with `requiresUserSend: true`, and `canRewritePersistedUserMessage` is `false`. ADAPTER_INTERFACE section 8 says to report `'context-only'` when unsure, and `'persisted'` is forbidden until the test passes. The composer path is meant to put the changelog into the user's own message, but nobody has checked. The panel banner says so without claiming either outcome. If the test shows the text is not persisted, build the hook fallback (T-50). If it passes, switch the adapter to `'persisted'` and record Crew version and date. |

## Permission matcher (Crew 0.12.2)

Found after the first install failed with `[app-sdk] App "draft-canvas" not permitted to access /api/chat/slots. Declared: [GET /api/chat/slots, GET /api/chat/slots/{slot}, POST /api/chat]`. The cause was the manifest syntax (V-7), not a missing route. The matcher in the host's app-sdk, as the owner extracted it from the 0.12.2 bundle:

```js
// allowed = permissions.api entries as declared in app.json; path = new URL(url, "http://localhost").pathname
function isAllowed(allowed, path) {
  return allowed.some((raw) => {
    const n = raw.trim();
    if (!n) return false;
    if (n.endsWith("/*")) {
      const e = n.slice(0, -2);
      return path === e || path.startsWith(e + "/");
    }
    return n.endsWith("*")
      ? path.startsWith(n.slice(0, -1))
      : path === n || path.startsWith(n + "/");
  });
}
```

What follows from it:

- Only the pathname is checked. `"GET /api/chat/slots"` can never equal `/api/chat/slots`, and `/api/chat/slots/{slot}` matches only that literal path.
- A bare path is a prefix on `/` boundaries. `"/api/chat/slots"` allows `/api/chat/slots` and `/api/chat/slots/<slot>`. `"/api/chat"` allows `/api/chat` and, by the same rule, everything below it.
- There is no method restriction. The declared list says which paths the app may call, not with which verb.
- `app.json` therefore declares `["/api/chat/slots", "/api/chat"]`. It grants no `/api/*`. `/api/apps`, `/api/settings` and `/api/chatter` stay refused.

`packages/hosts/kiro-crew/test/permissions.test.ts` encodes this matcher (copied, with no SDK dependency) and checks that the manifest allows `ROUTE_SLOTS`, `slotRoute(<slot>)` and `ROUTE_CHAT` from `src/adapter.ts`, and refuses unrelated paths. The matcher itself is an observation of 0.12.2; a later Crew version may change it.

## Language

The panel is English by default and has a Simplified Chinese (zh-CN) table. A two-button toggle (English / 中文) sits at the top of the panel. Selection order, first match wins:

1. The language the user picked with the toggle, stored in the panel tab's `localStorage` under `draft-canvas:v1:locale` (`en` or `zh-CN`). It stays until the user changes it.
2. A language reported by the Crew SDK. Crew 0.12.2 reports none: the typings in `src/types/kirocrew-app-sdk.d.ts` give `useAppInfo()` only `active`, `name`, `version` and `hostVersion`, and `useTheme()` only `mode` and `variables`. Nothing was invented here; `DraftCanvasPanel` takes one as its `locale` prop if a later SDK exposes it.
3. Any tag in `navigator.languages`, then `navigator.language`, that starts with `zh` (including `zh-TW`, `zh-HK` and `zh-Hant`) selects Chinese, even when `navigator.language` is `en`.
4. `document.documentElement.lang`, when it starts with `zh`.
5. English.

Every `zh` tag uses the Simplified Chinese table, because there is no Traditional Chinese table. Messages that come from `@draft-canvas/core` in English (for example "There are no changes to add.") are translated in the panel when they are known strings. Text that comes from the host or the browser, such as an HTTP error, is shown as received. The `app.json` strings (tab title, menu description) and the skill file stay English; Crew has no per-language manifest fields in the sources used here.

## App updates and the already-open tab

A live check on 13 November 2026 (Asia/Singapore) showed that pressing **Update** does install the new files. The installed `app.json` was already `0.1.2`, and `ui/panel.js` had the same size and SHA-256 as `dist/crew-app/ui/panel.js` of that build, including the zh-CN table and the language toggle. The panel still showed the English 0.1.1 UI with no toggle.

Cause: a panel tab stays mounted while hidden, and Crew does not emit `app_reload` after an update unless the app is in dev mode (`installed.json` has `dev: false` for a normal install). Non-dev UI is served with `Cache-Control: no-cache` and an ETag, so a full window reload would revalidate, but the already-imported ESM module is kept until the tab is closed or the Crew window is reloaded. From 0.1.3 the manifest entry is the versioned bare name `panel-0.1.3.js`, so a remount loads a new URL. After Update, close the Draft Canvas tab and open it again from the **+ menu**, or reload the Crew window.

## App updates and the permission grant

An Update that changes `permissions.api` does not grant the new entries. Crew 0.12.2 stages them and records `grants_widened` / `staged` ("update added permissions.api/events entries; approve to grant them") in `~/.kiro/crew/security_events.jsonl`. Until the user approves them on the app's page, `~/.kiro/crew/apps/draft-canvas/approved-grants.json` holds `"api": []`.

With no grant, the SDK refuses every call before it is sent, with an `AppApiPermissionError` that carries no HTTP status (`[app-sdk] App "draft-canvas" not permitted to access /api/chat/slots. Declared: []`). Up to 0.1.3 this mapped to `host_error`, and the panel showed "No drafts yet" with the error only in the notice list. This happened on 13 November 2026 and looked like a history-shape bug; the history was fine. From 0.1.4 the adapter maps `AppApiPermissionError` to `permission_denied`, and the panel shows "approve the permissions on the Apps page, then reopen this tab" instead of the empty or no-chat state.

The slot-detail shape from that chat is kept as a fully synthetic fixture (invented text, same structure), `packages/hosts/kiro-crew/test/fixtures/crew-slot-detail-sample.json` and tested in `history.test.ts`: the draft fence is plain text in the assistant `content`, tool rows keep their output in `meta.output`, and regenerated replies carry `variants` with `content` holding the selected one.

## Text size and font

From 0.1.5 the panel header has A− / A+ (12 to 24 px, default 13) and a font menu (monospace, Song, Hei, Kai; default monospace). The panel sets `--dc-editor-font-size` and `--dc-editor-font` on its root, and the editor, compare and review views read them. The choice is stored in `localStorage` under `draft-canvas:v1:text-style` as JSON (`{"size":13,"font":"mono"}`).

## Other facts used (all from the r0 notes)

- Crew version found when the research was done: 0.12.2. The Gateway listens on `http://localhost:5476` by default.
- Crew has no API to open a panel tab programmatically. The user opens Draft Canvas from the chat side-panel **+ menu**. `canAutoOpenPanel` is `false` and the panel's `openHint` is "Open Draft Canvas from the chat side-panel + menu."
- A panel tab stays mounted while hidden. `useAppInfo().active` is `true` only while the tab is visible; `undefined` counts as visible. The panel passes it to `DraftCanvasPanel` as `active`.
- `@kirocrew/app-sdk`, `react`, `react-dom` and `lucide-react` come from the host import map and are bundler externals. The repository holds only a local ambient declaration for the SDK hooks (`src/types/kirocrew-app-sdk.d.ts`).
- `openChat({ slotKey, message, autoSend: false })` appends to that session's unsent composer. `autoSend: true` or omitted sends immediately.
- The `UserPromptSubmit` hook adds its stdout to the model context and is not documented as rewriting the persisted user message (relevant only to the fallback, T-50).
- Installing and removing apps: Crew Apps Library ("Install from local path"), or `POST http://localhost:5476/api/apps/install` with `{"source":"<absolute path>"}` and then enabling it. Uninstalling: the Library, or `POST /api/apps/draft-canvas/uninstall`; Crew keeps app data by default. These were not exercised here.

## What the adapter assumes

Because the items above are defaults, the adapter is written to degrade rather than guess:

- **Frames without a persisted id.** If a `chat_done` or `chat_message` frame lacks an id or text, the adapter reads the history for that slot and emits the last persisted message of that role. It emits `assistant_done` once per message id.
- **Streaming ids.** Chunks use the frame's message id, or `stream:<slot>` if there is none. If the final message has a different id, the adapter emits `history_reset` right after `assistant_done`, and core rebuilds from history, which drops the preview.
- **If frame ids differ from history ids**, an incremental update could count a version twice until the next rebuild (reconnect, reload, or the panel becoming visible again). Recorded traffic will show whether this happens.
- **Errors.** Failed requests map to `HostAdapterError`: the SDK's `AppApiPermissionError` (no status; see "App updates and the permission grant") and 403 `permission_denied`, 404 `session_not_found`, 413 `payload_too_large`, 429 `rate_limited` (with `Retry-After` when present), anything else `host_error`. How the SDK reports an HTTP status is unverified, so the status is looked up in `status`, `statusCode`, `response.status` and the message text. The adapter never retries a send; the only second attempt is the one `openChat` fallback described under V-5.
- **Selection rewrite.** `sendNow` carries only the formatted `draft-rewrite` message (fence with the selection, coordinates and instruction, then the instruction). The whole document is sent only if the selection is the whole document.
- **Connection state.** The SDK gives no connection events in the sources used, so the adapter emits none. The panel catches up by re-reading history when it becomes visible again.
- **Storage.** Working copies live in the panel tab's `localStorage` under `draft-canvas:v1:wc:<encodeURIComponent(sessionId)>:<encodeURIComponent(draftId)>`. Records are validated on read; a corrupt record counts as missing. Write failures become `host_error` and the panel keeps the copy in memory.

## Status of the surrounding tasks

| Task | Owner | State |
|---|---|---|
| T-40 read-only verification | Kiro | Done to the extent the in-repo sources allow; the table above lists what stays unverified. |
| T-47 adapter tests | WorkBuddy | Done. The fixtures follow the defaults in this file; they do not turn the unverified items above into verified ones. |
| T-48 packaging | WorkBuddy | Done. `npm run package:crew` writes `dist/crew-app/`, which installs from a local path in Kiro Crew 0.12.2. |
| T-49 reload test | WorkBuddy | Not run. No fidelity result exists. |
| T-50 hook fallback | Kiro | Not built; only needed if T-49 shows the composer path does not persist. |

## Open items for later tasks

- Recorded traffic: record Gateway JSON and WebSocket frames; narrow `frames.ts` and `history.ts`; resolve V-1, V-3, V-4, V-5, V-6.
- Manifest: check `app.json` against the manifest docs (V-7, V-9); learn whether a skill can be bundled (V-8).
- T-49: run the reload test (V-10) and record fidelity, Crew version and date. Then update the adapter, the banner wording, the README and ADAPTER_INTERFACE section 16.
