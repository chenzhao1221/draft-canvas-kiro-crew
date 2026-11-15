# draft-canvas r0 research notes (read-only)

These notes were gathered on 2026-11-13 (Asia/Singapore, UTC+8) before writing the module plan. They are for Kiro and for the human reviewer. Do not treat them as a substitute for the product plan in the parent folder `../PLAN.md` (outside this git repo). Do not modify Kiro Crew, manga-lab, MultiDraft, or any path outside this repository.

## Scope given by the author (binding)

- This team builds ONLY the Kiro Crew version: `packages/core` (draft-block parser, version store, changelog merge), the Crew host adapter, and the Crew panel.
- Other hosts (OpenCode, DeepSeek Harness, CodeBuddy / WorkBuddy) will be written later by other agents (WorkBuddy / Codex) from our interface document. They are not ours and are not public yet.
- The module plan MUST define a clear host adapter interface (TypeScript types + lifecycle/events + message formats) and MUST plan a standalone document at `docs/ADAPTER_INTERFACE.md`, written well enough for an outside implementer who cannot see our private chat.
- Tests, scripts, and packaging chores are planned for WorkBuddy, not for Kiro. Mark them explicitly in the plan. Do not implement them in this r0 pass (r0 is plan-only).
- (Scope at the time of this r0 note: no contest submission and no remote repository. Both have since been decided: the repository is being prepared for public release as the Kiroween 2026 entry.)
- v1 is Kiro Crew only. Leave adapter stubs / package folders for other hosts out of v1 implementation, but keep the interface stable so those adapters can be added later without changing core.

## Installed Crew (read-only inspection)

- Product: KiroCrew desktop (Electron), user-level install.
- Version found: **0.12.2** (task brief said 0.12.1; the installed Uninstall registry DisplayVersion is 0.12.2).
- Install dir (do not modify): `%LOCALAPPDATA%\Programs\KiroCrew`
- User data / gateway: `~/.kiro/crew` (hooks.json currently empty; mcp.json has two disabled example servers).
- Chat UI / Gateway default: `http://localhost:5476`
- Python package in the install: `kiro_crew` 0.12.2 under `resources\backend-dist\kirocrew-backend\Lib\site-packages\kiro_crew`.
- App Kit official docs (do not need network if you trust this summary):
  - https://kiro.dev/docs/crew/apps/manifest/
  - https://kiro.dev/docs/crew/apps/sdk/
  - https://kiro.dev/docs/crew/capabilities/hooks/
  - Local copies also live under `kiro_crew\docs\` (apps.md, mcp-apps.md, steering-and-hooks.md).
  - App Kit source docs: https://github.com/kirodotdev/KiroCrew/blob/main/docs/app-kit/README.md

## Crew plugin surfaces relevant to v1

### 1. Crew App + `contributes.panelTabs` (primary UI)

This is the main editor surface. An app is a directory with `app.json`. Side-panel tabs are declared under `contributes.panelTabs` (max **8** tabs per app). Each tab requires `id`, `title`, `menuLabel`, `entry`. Optional: `menuDescription`, `icon` (lucide-react name).

- `id` is a storage-safe slug: `^[a-z][a-z0-9_-]{0,63}$`.
- The host persists the tab kind as `app:<app_name>:<id>` and mounts `entry` as an ESM module from the app's `ui/` directory through the same static route as `ui.pages` (`/apps/<name>/ui/<entry>`). Do not prefix `entry` with `ui/` (that would resolve to `ui/ui/...`).
- The user opens a tab from the chat side-panel **+ menu**. **No programmatic "open this panel tab" API was found** in 0.12.2 source or docs (`openPanelTab` / `openTab` absent). The plan should assume the user must open the Draft tab once; we cannot auto-pop it when a `draft` fence appears. Document this limit honestly.
- A panel tab **stays mounted while hidden** (other tab, panel closed, or another chat active). `useAppInfo().active` is `true` only when the tab is the visible surface. Hidden tabs must not poll, animate, or otherwise burn work. Treat `active === undefined` as visible (older hosts).
- `ui.pages` is a full dashboard page (sidebar entry). Useful later for settings, not required for MVP chat-side editing.
- Dashboard UI uses `@kirocrew/app-sdk` (and React, ReactDOM, lucide-react) provided at runtime by the host import map. **Do not `npm install @kirocrew/app-sdk`.** Mark those packages as bundler externals.

Useful SDK hooks:

| Hook | Use for draft-canvas |
|---|---|
| `useChatLauncher()` | Preferred way to merge a changelog into the **next user message**. `openChat({ slotKey, message, autoSend: false })` appends to that session's unsent composer draft (persisted as the user's own text when they send). `autoSend: true` / omitted sends immediately (use for selection rewrite). `agent` applies only to new sessions. |
| `useAppEvents(event, cb)` | Subscribe to dashboard WebSocket events (unsubscribe on cleanup). |
| `useAppApi()` | Permission-scoped HTTP to Gateway routes listed in `permissions.api`. |
| `useAppInfo()` | `active` visibility flag; app metadata. |
| `useNotify()` / `useTheme()` / `useNavigate()` | Toasts, theme, routes. |

Gateway chat APIs (from 0.12.2 source + SDK docs; Python client is `kirocrew-client`, no published TS gateway client):

- `GET /api/chat/slots` — list sessions.
- `GET /api/chat/slots/{slot}` — **message history for a slot** (this is the getSlotHistory equivalent). Prefer this (plus compact/full persisted logs if needed) so version rebuild survives context compression.
- `POST /api/chat` / client `send_message(slot, text)` — send a user message now (selection rewrite).
- WebSocket frames include `chat_chunk`, `chat_done`, `chat_message`. Use these for streaming fences: show a temporary body while the fence is open; commit a version only when the turn ends with a complete fence.
- `permissions.api` must allowlist the chat routes we actually call.

### 2. Hooks (`UserPromptSubmit` / `Stop`)

Configured in `~/.kiro/crew/hooks.json` or via the Hooks page. App `backend.hooks` in `app.json` are **process lifecycle** hooks (routes, on_shutdown), not chat lifecycle hooks.

- `UserPromptSubmit`: on exit 0, **stdout is added to the turn's model context**. Official wording: "stdout enters the model context" / "stdout is added to the turn's context". This is **not documented as rewriting the persisted user message**. Risk: changelog may be invisible after reload/compaction if we rely on the hook alone.
- v1 recommendation: **primary path** = `useChatLauncher({ slotKey, autoSend: false })` so the changelog fence is part of the user-visible, persisted prompt. **Fallback** = `UserPromptSubmit` hook injection, clearly labelled as "context-only, transcript completeness degraded". Implementation must verify with a reload test and document the real behaviour in the README later.
- `Stop`: good time to parse a completed assistant turn for `draft` fences. A Stop hook can continue the agent with a special JSON decision; we do not need that for MVP.
- Hook stdout is capped (64 KiB in hook runtime). Keep changelogs compact (SEARCH/REPLACE / patch, not full document dumps).

### 3. MCP tools and MCP Apps (supplement only)

- Ordinary MCP servers: `~/.kiro/crew/mcp.json` or `mcpServers` in `app.json`. Useful if we expose tools such as "list drafts in this session", but the editor must not live only in a tool result.
- **MCP Apps** (SEP-1865 Stable 2026-01-26): when a tool returns a `ui://` resource, Crew mounts it as a sandboxed iframe in the chat (or in the side panel if Settings → Chat → "MCP Apps in Side Panel" / `dashboard.mcp_app_panel` is on).
- Hard limits that rule MCP Apps out as the **main** editor (confirmed in `kiro_crew/docs/mcp-apps.md` and `dashboard/handlers/mcp_apps.py`):
  - Null-origin iframe, `sandbox="allow-scripts allow-forms"` **without** `allow-same-origin`. **No cookies, no `localStorage`.** Unmounting drops in-canvas state.
  - Iframe cannot be moved in the DOM without reload.
  - Only command-based stdio MCP servers routed through the gateway stub can render MCP Apps; HTTP/SSE servers cannot.
  - `sendMessage` from an MCP App: max **16384** characters, min interval **3 seconds**, max **20** messages **per spool/instance**.
  - Warm set of app tabs is bounded; evicted payload shows "This app render is no longer available".
- Allowed v1 use: optional "a draft was detected — open the Draft Canvas tab from the + menu" card. Not the editor, not the working-copy store. Can be deferred.

## Product rules from PLAN.md (parent of this repo)

Fence formats (Markdown info-string, not XML):

1. Assistant output: ` ```draft id="..." rev="..." title="..." lang="markdown" ` — same `id` = new version. Parse assistant messages only. If one reply repeats an id, keep the last fence. `rev` is advisory; the plugin counts appearances.
2. Next-user-turn merge: ` ```draft-changelog id="..." from="..." to="..." ` wrapping an Aider-style patch (`*** Begin Patch` / `*** End Patch`, SEARCH/REPLACE or unified-diff markers as frozen in the later spec). Insert at the end of the user's outgoing message. Multiple drafts may each have a changelog in one turn. Skip if there are no uncommitted edits.
3. Immediate selection rewrite: ` ```draft-rewrite id="..." rev="..." start_line end_line start_offset end_offset ` plus the selected text and the user's instruction. Send only the selection and position, not the whole document (unless the selection is the whole document). Line numbers are 1-based; offsets are Unicode code points (state this in the interface doc).

Conversation is the source of truth. Local cache is a working copy + uncommitted patch; it may be lost. Rebuild versions by replaying assistant `draft` fences from full slot history.

## Host adapter interface (must be planned in detail)

Define a TypeScript interface in core (name can be `HostAdapter` or similar) plus events and wire formats so an outside implementer can write OpenCode / DeepSeek / CodeBuddy adapters without this chat.

The standalone document path is **`docs/ADAPTER_INTERFACE.md`**. The module plan should outline its sections now; the full prose is written in the later spec/implementation phase, not necessarily in r0 beyond a clear outline and the type-level contract.

The interface should cover at least:

- Identity: `id`, `displayName`, host version detection.
- Lifecycle: `connect` / `dispose`; attach to a session; recover after reload.
- Session: current `sessionId` / slot key; list or watch the active conversation.
- Transcript: `getHistory(sessionId) -> Message[]` (full persisted history, not just the compressed window); subscribe to `assistant_chunk`, `assistant_done`, `user_message`.
- Inject-next-turn: append changelog fence(s) to the **persisted user message** about to be sent. Must report whether the injection landed in the transcript or only in hidden model context (`TranscriptFidelity: 'persisted' | 'context-only'`).
- Send-now: post a `draft-rewrite` user message immediately.
- Panel: the host mounts UI; core does not assume a DOM. Host tells UI the active session. Document that some hosts cannot auto-open a panel (Crew cannot).
- Working-copy persistence hooks (optional host storage): save/load uncommitted patches; Crew can use app-local storage or the panel tab's web storage (this is the Crew App, not an MCP App iframe).
- Errors, capability flags (`canRewritePersistedUserMessage`, `canAutoOpenPanel`, `canStreamTokens`, …).

Message formats in the doc: the three fences, version records, working-copy patch, selection payload. Keep core host-agnostic.

## Recommended repo layout (v1 implements only the first three packages)

- `packages/core` — parse/generate fences, version chain, diff/patch, selection coordinates, session rebuild, **HostAdapter types**. Write most of this; reuse jsdiff for diff/patch.
- `packages/ui` — shared editor (CodeMirror 6 markdown + merge view), version pager, selection rewrite affordance, per-hunk accept/reject, uncommitted diff. UX reference: Open Canvas (no fork) and Continue per-hunk review. Reuse CodeMirror 6, `@codemirror/merge`, markdown-it, jsdiff.
- `packages/hosts/kiro-crew` — Crew App: `app.json` with `contributes.panelTabs`, hook optional, skill that teaches the model when to emit `draft` fences, launcher/history/send wiring.
- `docs/ADAPTER_INTERFACE.md` — the outside-implementer contract (planned now, written in a later phase).
- `docs/` — fence spec, Crew install notes, third-party disclosure.
- Other host packages: **deferred**, not started in v1.

## Open-source reuse (licences checked 2026-11-13)

| Piece | Licence | How we use it |
|---|---|---|
| Aider SEARCH/REPLACE / patch marker style | Apache-2.0 | Format + maybe small marker helpers. Do not vendor the Aider agent. Attribute in NOTICE. |
| Continue.dev selection-edit and per-hunk accept/reject | Apache-2.0 | UX/behaviour reference; implement our own UI. If any code is later copied, attribute and keep Apache terms. |
| LangChain Open Canvas | MIT, archived 2026-02-26 | UX only (selection rewrite, linear version paging). **Do not fork the repo.** No built-in writing model. |
| jsdiff | BSD-3-Clause | Library for unified diff / patch apply in core and the uncommitted changelog. |
| CodeMirror 6 + `@codemirror/merge` | MIT | Panel editor and per-hunk merge view. |
| markdown-it | MIT | Markdown preview in the panel if needed. |
| MCP TypeScript SDK | Apache-2.0 (project relicensing; some remaining MIT) | Only if we ship an MCP server / MCP App supplement. Optional for v1. |
| `@kirocrew/app-sdk` | Host-provided, not bundled | External; do not vendor. |

**Repository licence recommendation: Apache-2.0** (already added as `LICENSE` + `NOTICE`). Reasons: Aider and Continue are Apache-2.0, so if we later adapt even a small amount of their code the umbrella licence already matches; MIT/BSD dependencies can be used from an Apache-2.0 project with attribution; MCP SDK is moving to Apache-2.0. MIT would also be legally workable if we only reuse formats and MIT/BSD libraries, but Apache-2.0 is the safer default.

When installing npm packages later, use the domestic mirror `https://registry.npmmirror.com`. r0 must not install anything.

## Labour split and credit budget (for the plan)

Kiro models (multipliers vs auto=1.0): Opus 5.5 = 2.0, Sonnet 5.5 = 1.3, Haiku 5.5 = 0.06.

- r0 (this run): Opus writes the module plan only. Target ≤12 credits.
- Next, after the author approves the plan: Opus writes the Kiroween spec (`.kiro/specs/...`) including the adapter-interface outline. Rough budget **25–45 credits**.
- Implementation (Crew v1 only): Sonnet in Kiro, likely 2–3 coding rounds. Rough budget **80–120 credits per round**, **180–320 credits** total for core + Crew adapter + panel + skill + hook path, including a headless smoke. Do not start other hosts.
- WorkBuddy (needs the author's own approval later; label honestly in the "how Kiro was used" write-up): unit/integration tests, headless scripts, packaging (Crew app install bundle / zip), adapter-interface conformance fixtures for outside implementers. Rough budget: if done in Kiro instead it would be another 40–80 credits; prefer WorkBuddy to save Kiro credits. **Do not assign this work to Kiro in the plan.**
- Keep a 20–30% contingency for Crew API surprises (hook persistence, streaming fences, Unicode offsets).
- Combined "Crew v1 usable" after this plan: about **250–450 Kiro credits** including spec, implementation, and contingency, plus WorkBuddy for tests/packaging. This is an estimate for the author, not a spend approval.

All tests must be headless / hidden-window. Close only processes the tester started, by PID, never by image name. Do not touch Ollama or other already-running llama-server processes. Do not pop Crew windows beyond what the user already has open.

## Open decisions for the author (with recommendations)

1. **Repo licence: Apache-2.0 vs MIT.** Recommend **Apache-2.0** (already placed in the repo for this plan). Switch only if he prefers MIT and we promise not to copy Apache-licensed source.
2. **Changelog injection path.** Recommend **composer append via `useChatLauncher({ autoSend: false })` as primary**, hook as fallback; verify persistence and document the real behaviour.
3. **Cannot auto-open the Crew side-panel tab.** Recommend v1: ship a short in-panel / skill instruction "open Draft Canvas from the chat + menu"; optional MCP App tip is deferred, not required for acceptance.
4. **Editor stack.** Recommend **CodeMirror 6 + `@codemirror/merge`** for markdown/text and per-hunk accept/reject. Do not bring a block editor (BlockNote etc.) in v1.
5. **App id / display name.** Recommend npm/app id `draft-canvas`, display name "Draft Canvas".
6. **`minKiroCrewVersion`.** Recommend `0.12.0` or `0.12.2` (the inspected desktop). Call out that this machine already runs 0.12.2.
7. **MCP App supplement in v1?** Recommend **no** for v1; keep a bullet under deferred work.
8. **Working-copy storage.** Recommend store uncommitted patches in Crew App storage / tab localStorage keyed by session + draft id, with honest "best-effort across restarts" semantics.

## What r0 must produce

A single English document: `.kiro/specs/module-plan/module-plan.md` covering modules (reuse vs from-scratch, sources, licences), v1 Crew-only scope, deferred hosts and WorkBuddy chores, the adapter-interface plan (including the `docs/ADAPTER_INTERFACE.md` path), open decisions, and a credit estimate per phase. No application code, no installs, no network, no commits by Kiro (the human/executor will commit).
