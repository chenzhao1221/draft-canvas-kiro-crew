# Design: Draft Canvas DSH host (`packages/hosts/dsh`)

Inputs: `requirements.md` (this folder), `docs/ADAPTER_INTERFACE.md` ("AI §n"), `docs/PROJECT.md`, `.kiro/specs/crew-v1/design.md`, the Kiro Crew host, the DSH docs snapshot (`..\dsh-docs\docs`, commit 4b399c3, cited "DSH docs `<path>:<line>`") and the installed DSH packages.
Evidence paths below are relative to `<workspace>\draft-canvas\dsh-runtime\node_modules\@deepseek-ai\` and written `<package>/<file>:<line>`. They were read only; nothing under `dsh-runtime` is changed.
This design does not restate the adapter types; AI wins where they differ.

## 0. Deviations from brief

Each row is a place where the brief's name or shape differs from what DSH 0.2.2-rc.5 really exposes. The design follows the code.

| # | Brief said | DSH really has | Evidence | What the design does |
|---|---|---|---|---|
| DV-1 | `ctx.sessions.retain()` gives a `SessionEvent` stream | `retain(target, { source, signal? })` returns a `SessionReference` with `ready: Promise<SessionBinding>` and `release()`. History is not a stream of events; it is an observable **window**: `binding.eventSource` is `ObservableSnapshot<SessionEventWindow>` with `entries: SessionEventLikeEntry[]`, `hasMore`, `revision` and the last `change` (`append`, `prepend`, `replace` or `settle-assistant`). Older history is paged with `binding.session.loadOlder()`. | `dsh-api-session-controller/lib/types/client/contract/sessions.d.ts:22-27,52`; `…/contract/events.d.ts:41,56,63`; `…/sessions/service.d.ts:88`; `…/contract/session.d.ts:140` | The adapter retains, awaits `ready`, subscribes to the window and folds `event` entries into `Message[]` (§4.3, §4.4). See DV-11 for the options `retain` does not have. |
| DV-2 | `session.prompt({ mode: 'queue' })` | `binding.session.prompt(content: PromptContentPart[], mode: 'queue' \| 'steer', signal?, requestId?)` returns `Promise<RemoteResult<{ accepted: true }>>`. Positional arguments, text content is `[{ type: 'text', text }]`. A failure is a value (`{ ok: false, error: RemoteFailure }`), not a throw. | `dsh-api-session-controller/lib/types/client/contract/session.d.ts:93`; `src/types.ts:80`; `src/client/sessions/session.ts:270-310` | `sendNow` calls it with `'queue'` and maps the result (§4.5). |
| DV-3 | `ctx.conversation.input` with `setDraft` / `insertText` | There is no `ctx.conversation`. The composer face is delivered to every Session-scope slot component as the standard props `useInput` (selector hook over `InputState`) and `inputActions`. `inputActions.setDraft(text)` replaces the whole draft with plain text; `captureInsertion()` + `insertText(text, span)` insert at the caret and return `false` if the draft changed or is locked. | `dsh-client-ui-conversation/src/client/contract/input.ts:195,264-300,306`; `…/contract/slots.ts:395-402`; `…/apply.ts:317-333`; `…/input/facade.ts:150-160` | `setDraft` exists, so it is the primary path (merged text = old draft + blank line + changelog); `insertText` is the fallback when reference chips are present (§4.6). |
| DV-4 | Theme from `ctx.theme` | **Confirmed real**, with one difference: no subscribe method. `ctx.theme.getTheme()` returns `ThemeSnapshot` (`active.colorScheme: 'light' \| 'dark'`, `preference`, `revision`); changes arrive as the Cordis event `theme/change`. | `dsh-client-ui-theme/lib/types/client/index.d.ts:52,104,113,152` | Face reads `getTheme()` and re-reads on `ctx.on('theme/change', …)` (§4.8). |
| DV-5 | Language from `ctx.locale` | **Confirmed real**: `ctx.locale.getSnapshot()` returns `{ active, locales, revision }` and `subscribe(fn)` exists. Language ids are `zh`, `en`, `ja`, `es`, `fr`, `de`, `ru`, `pt` (Chinese is `zh`, not `zh-CN`). | `dsh-client-locale/lib/types/client/index.d.ts:136,144,209,226`; `src/locale-settings.ts:15` | `mapDshLocale` maps `zh`/`zh-*` to `zh-CN`, all else to `en` (§4.9). |
| DV-6 | `sidebarRight.openTab` | `ctx.sidebarRight` (type `SidebarRightController`) has `openTab(kind, options?)` for the on-screen Session and `openTabIn(sessionId, kind, options?)` for a named Session. A tab type needs two registrations sharing one `id` (definition in `ctx.sidebarRightTabs`, body in slot `sidebar.right.pane.tab`). `guide` on the definition is an **array** of entries. | `dsh-client-ui-sidebar-right/src/client/service.ts:390,416`; `…/tab-registry.ts:62,94`; `…/contract/slots.ts:59`; `lib/types/client/index.d.ts:23`; `dsh-client-ui-sidebar-terminal/src/client/index.ts:107` | Uses `openTabIn` (works for the Session of the header button without relying on the on-screen Session). |
| DV-7 | Dual-face plugin; React as peer; externalize | Confirmed, with exact form: the Client file is a lazy-CJS script `window.__ModuleLoader__.load({id,factory:require=>{…}})`; React reaches it through the page's platform module table (`react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, plus four `@deepseek-ai` modules). DSH ships React **18.3.1**. | `dsh-client-ui-sidebar-browser/lib/client.js:2`; `dsh-client-modules/README.md:53-55,75`; `dsh-web-frontend/dist/assets/index-Ciz7DZxv.js` (minified; contains `version:"18.3.1"` and the table `{react, "react/jsx-runtime", "react-dom", "react-dom/client", "@deepseek-ai/cordis", zod, "@tanstack/react-virtual", …}`) | esbuild `format: 'cjs'` with `banner`/`footer` supplying the wrapper (§4.11); peer `react` `^18.2.0`. |
| DV-8 | `engines.dsh` pinned | When present it decides alone; `workspace:` is invalid there (DSH docs `upgrade-guide/v0.2.1-alpha.3/plugin-engines-dsh/guide.md:12,18-19`). | same | `"engines": { "dsh": "0.2.2-rc.5" }` (§1.2); the installed runtime is exactly that version (`dsh/package.json`). |
| DV-9 | Skill at `~/.dsh/skills/draft-fence` | Confirmed: user root `<dshHome>/skills`, `dshHome` = `$DSH_HOME` or `~/.dsh`, `<name>/SKILL.md` bundles, kebab-case names. | DSH docs `subsystems/skills.md:73,85`; `config-catalog.md:3836` | Install helper honours `DSH_HOME`. |
| DV-10 | Local install via `dsh plugin add` | `dsh plugin` forwards to pnpm, and pnpm is **not installed** on this machine. The documented local alternative is a `--patch` overlay naming the plugin. | `dsh/src/args.ts:99,170`; DSH docs `user/develop/basic/publish.md:79`; `Get-Command pnpm` returns nothing | Mount through a `--patch` overlay with the unpacked folder path (§5); a tarball is still built for later `dsh plugin add`. |
| DV-11 | (docs snapshot) `retain(target, { source, facets: { conversation: true }, connection })` | The docs snapshot (commit 4b399c3) describes `facets` and `connection` options. The installed 0.2.2-rc.5 does **not** have them: `SessionRetainOptions` is `{ source, signal? }` and no `facets` string occurs in the session controller, conversation or sidebar sources. | DSH docs `upgrade-guide/v0.2.2-rc.3/session-retain-conversation-facet/guide.md:12-14`; `dsh-api-session-controller/lib/types/client/contract/sessions.d.ts:29-34`; search for `facets` in `dsh-api-session-controller/src`, `dsh-client-ui-conversation/src`, `dsh-client-ui-sidebar-right/src` finds nothing | The adapter calls `retain(id, { source: 'draftCanvas' })` only. The docs snapshot is therefore not a safe source for the pinned version; the installed code is. |

### 0.1 Notes against DSH's own guidance (not deviations)

- DSH review rules prefer projection reads over folding the log (DSH docs `defensive-patterns/conversation-and-session.md:9-11`). Core needs full message text and no projection publishes it, so the brief's fold is kept. `ui-conversation` reads the same window.
- Components should not subscribe to observables themselves (DSH docs `defensive-patterns/client-components.md:135-139`). The adapter, not a component, subscribes to the window; the body builds the adapter in an effect and renders the panel.
- The Host face follows the tutorial and the first-party browser-only plugins (`dsh-client-ui-sidebar-browser/src/index.ts:4`): a bare `apply(): void {}`; this plugin also exports `name`.

### 0.2 Open questions (need a running DSH; each is checked by a named task)

| Id | Question | Default until checked | Checked by |
|---|---|---|---|
| OQ-14 | Does a `--patch` overlay row whose `name` is the absolute path of the unpacked package folder attach the package's Client half? DSH docs say the client scan resolves each Loader specifier and takes the nearest package manifest (`client-modules.md:96`) but also that only a row whose specifier is the bare package name carries a half (`cookbook/adding-a-settings-card.md:58`). | Assumed yes; if no, the overlay uses the bare name and the unpacked folder is placed where Node resolves it (`<isolated home>/profiles/web/node_modules/@draft-canvas/host-dsh`, a plain folder copy, no pnpm). | T-73, T-75 |
| OQ-15 | Does a prompt sent with no model credentials reach a durable `user/message` (turn starts, model call fails afterwards), or is it refused before admission? Nothing in the controller sources refuses admission for missing credentials (the only credential check, `dsh-api-session-controller/src/catalog.ts:99-103`, is used for default-model setup). | Assumed: the user message is written, the turn then fails. REQ-16.3 accepts both outcomes. | T-77 |
| OQ-16 | Does the Web profile list and open a Session whose log was written by the seed script (§5.2) into `<isolated home>/sessions`? | Assumed yes (`dsh-base/cordis.patch.yml:141` roots sessions at `dshHomePath('sessions')`; raw `.jsonl` generations are read, `dsh-session-persistence-jsonl/README.md:55-72`). Plan B in §5.2 if not. | T-74, T-76 |

### 0.3 Resolved questions (from the installed code)

| Id | Question | Answer and evidence |
|---|---|---|
| OQ-1 | How to read history and changes | `ctx.sessions.retain(id, { source })` → `reference.ready` → `binding.eventSource`, an `ObservableSnapshot<SessionEventWindow>`: `getSnapshot(): { entries, hasMore, revision, change }`, `subscribe(listener: () => void): () => void`; listeners run synchronously per accepted mutation. `dsh-api-session-controller/lib/types/client/contract/events.d.ts:41-66,76-95`; `…/sessions.d.ts:22-27,52`; `…/service.d.ts:88`. |
| OQ-2 | Paging and "full history" | `binding.session.loadOlder(options?)` extends history by ≥ 50 messages (cap 500); `eventSource` and `SessionSnapshot` both carry `hasMore`; `loadThrough(seq)` also exists. Full = `hasMore === false`. `…/contract/session.d.ts:140`; `…/snapshot.d.ts:69`; `src/client/sessions/session.ts:54`. |
| OQ-3 | Client prompt / queue call | `binding.session.prompt([{ type: 'text', text }], 'queue', signal?, requestId?)` → `RemoteResult<{ accepted: true }>`; without a `requestId` it mints one itself (`session.ts:270-290`). `PromptContentPart = text \| image \| file` (`src/types.ts:80-90`). No `messageId` in the receipt. |
| OQ-4 | Composer set / insert | `InputActions.setDraft(text: string): void` (replace whole draft with plain text, drops reference chips), `captureInsertion(): TokenSpan`, `insertText(text, span): boolean`; state from `useInput(selector)` over `InputState { draft, draftRev, phase: 'plain'\|'adjudicating'\|'claimed'\|'submitting'\|'sending', occurrences, queue, attachmentIds }`. `dsh-client-ui-conversation/src/client/contract/input.ts:195,264-300,306-330`; delivered as `SessionStandardProps` (`…/contract/slots.ts:395-402`) via `ctx.uiSession.provide` (`…/apply.ts:317-333`). `insertText` returns `false` when the phase is frozen or the span's `draftRev` is stale (`…/input/facade.ts:150-155`); `setDraft` has no such guard, so the adapter checks `phase === 'plain'` itself. |
| OQ-5 | Lazy-CJS registration and React | Wrapper text in §4.11, copied from `dsh-client-ui-sidebar-browser/lib/client.js:2` and `dsh-client-ui-theme/lib/client.js:2`. Platform table keys: `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `@deepseek-ai/cordis`, `zod`, `@tanstack/react-virtual`, `@deepseek-ai/dsh-client-store`, `@deepseek-ai/dsh-client-ui-slots`, `@deepseek-ai/dsh-client-ui-primitives`, `@deepseek-ai/dsh-client-ui-dockkit` (`dsh-web-frontend/dist/assets/index-Ciz7DZxv.js`); `react/jsx-dev-runtime` is not in it. `dsh.client` accepts `platform`, `inject`, `external`, `immediately` (`dsh-client-modules/src/client/manifest.ts:173-191`). |
| OQ-6 | React version | 18.3.1 (`dsh-web-frontend/dist/assets/index-Ciz7DZxv.js`; every first-party client package pins `react ^18.2.0`). `packages/ui` uses only hooks present in 18 (`useSyncExternalStore`, `useEffect`, `useMemo`, `useState`, `useRef`, `useCallback`, `createContext`). |
| OQ-7 | Theme | See DV-4. Dark mode is `body[data-ds-dark-theme]`; alias tokens are defined on `body` (`dsh-client-ui-theme/src/styles/design-platform.css`, selector `body[data-ds-dark-theme]`). Token names used in §4.8 exist in that file. |
| OQ-8 | Language | See DV-5. Active id read with `getSnapshot().active`. |
| OQ-9 | Live-chunk shape | `{ type: 'assistant/live-chunk', seq, time, data: { attemptId, turn, step, chunk: StreamChunk } }` with `chunk` = `{ type: 'text-delta', index, text }` etc. (`dsh-api-session-controller/lib/types/client/contract/events.d.ts:6-15`; `dsh-llm/src/types.ts:498`). The chunk carries an `attemptId`, not the final message id, so it cannot satisfy AI §6 "messageId stable for the whole message" without a correlation the docs do not give. Streaming stays off in v1. |
| OQ-10 | `source.kind` of sent prompts | A Client prompt is stored with source `{ kind: 'user', rpcId, clientTimeZone?, principal? }`; a retry is `{ kind: 'retry', rpcId, … }`; machine context uses other kinds (`action-cards`, `runtime-context`, `agent-instructions`, …). `dsh-api-session-controller/src/types.ts:400-402`. The fold treats `user` and `retry` as user messages. |
| OQ-11 | Body props | The body of `sidebar.right.pane.tab` is Session-scoped (`dsh-client-ui-sidebar-right/src/client/contract/slots.ts:59-64`), so it receives `sessionId`, `useSession`, `useProjection`, `useConversation`, `useInput`, `inputActions` plus `useTabInfo` and `t`. Reference body: `dsh-client-ui-sidebar-browser/src/client/view/BrowserBody.tsx:35-43`; registration with `inject: (sessionId, actions) => …`: `…/src/client/index.ts:83-95`. |
| OQ-12 | Test machine | Installed DSH = 0.2.2-rc.5 (`dsh/package.json`), engines `node >=24.9.0` (`:184`), Node v26.13.0 present. `dsh` CLI at `dsh-runtime/node_modules/@deepseek-ai/dsh/lib/bin.js`. pnpm absent. Playwright absent (system Chrome and Edge present) → `playwright-core` needs owner approval (REQ-18.6). Launch: `dsh --profile web --no-open --port N` (`dsh-web-app/README.md:40,53`). |
| OQ-13 | Size caps | No prompt or composer cap in DSH; the only body cap is 300 MiB (`dsh-client-connection/src/http-bridge.ts:15`). `maxInjectBytes` and `maxSendBytes` stay unset. |

## 1. Decisions

| # | Decision |
|---|---|
| H1 | One package `packages/hosts/dsh`, npm name `@draft-canvas/host-dsh`, dual face: Host `lib/index.js` (name + no-op apply), Client `lib/client.js` (lazy-CJS). |
| H2 | `engines.dsh` = `0.2.2-rc.5` (§1.2). |
| H3 | Panel = right-Sidebar tab type, kind `draft-canvas`, opened from the Sidebar guide or a Session-header button; no `conversation.view`. |
| H4 | History = retained Session window folded into `Message[]`; live updates = window changes. Streaming off in v1. |
| H5 | "Send to the agent" = `prompt([...], 'queue')`. Composer injection = `inputActions.setDraft` (or `insertText` when chips exist), reported `context-only` until the reload test. |
| H6 | Working copies and panel preferences in `localStorage`, prefix `draft-canvas:dsh:v1:`. |
| H7 | Theme via `ctx.theme` + CSS variables mapped to `--dsw-alias-*`; language via `ctx.locale`, mapped to `en` / `zh-CN`. |
| H8 | `packages/core` and `packages/ui` unchanged. |
| H9 | Kiro writes source, tests, scripts, skill and docs for this package (steering updated in T-00). |

### 1.1 Reuse from the Kiro Crew host

Copied with a new key prefix and no import across host packages: `storage.ts`, the locale/text-style/banner persistence helpers, `diag.ts`, and the "build the adapter once, forward to the latest props through a ref" pattern of `panel.tsx`. The skill's format sections are copied verbatim.

### 1.2 Why `engines.dsh` = `0.2.2-rc.5`

- It is the version installed in `dsh-runtime` and the npm `latest`, so every API in §0.3 was read from the code that will run.
- Because `engines.dsh` decides alone (DV-8), any other DSH gets a refusal that names `engines.dsh`; this is intended for a developer-preview host. Widening the range is a one-line change after testing.
- The docs snapshot also contains a v0.2.3-alpha.1 guide that only raises the Node requirement (DSH docs `upgrade-guide/v0.2.3-alpha.1/node-24-22-3/guide.md:12`); no 0.2.3 is published, so pinning it would make the plugin uninstallable.

## 2. Architecture

```
 DSH Web Client (browser)                                 packages/hosts/dsh  (lib/client.js)
 ┌─────────────────────────────────────┐ inject          ┌─────────────────────────────────────────────┐
 │ ctx.sidebarRightTabs  (registry)    │◄────────────────│ client/index.ts  apply(ctx)                 │
 │ ctx.sidebarRight  (openTabIn)       │◄────────────────│  - tab type 'draft-canvas' + guide entry    │
 │ ctx.slots                           │◄────────────────│  - body  → sidebar.right.pane.tab           │
 │   sidebar.right.pane.tab            │                 │  - button → conversation.session.header.    │
 │   conversation.session.header.      │                 │            actions                          │
 │     actions                         │                 │  - inject face: retain / prompt / theme /   │
 │ ctx.sessions.retain ─► reference    │◄── retain ──────│    locale / openTabIn                       │
 │   .ready ─► binding                 │                 └──────────────┬──────────────────────────────┘
 │   binding.eventSource (window)      │── entries ─────►               │ face + slot props
 │   binding.session.prompt(…,'queue') │◄── prompt ──────┐ ┌────────────▼──────────────────────────────┐
 │ ctx.theme / ctx.locale              │── read ────────►│ │ client/body.tsx  DraftCanvasTabBody       │
 │ props: sessionId, useInput,         │── props ───────►│ │  InputBridge (useInput → ref)             │
 │   inputActions, useTabInfo          │                 │ │  builds DshAdapter per sessionId (effect) │
 └─────────────────────────────────────┘                 │ └────────────┬──────────────────────────────┘
 DSH Host (Node)                                         │              │ adapter, active, locale, cssVariables
 ┌───────────────────────────┐ Loader row from            │ ┌────────────▼──────────────────────────────┐
 │ lib/index.js  name, apply │ cordis.patch.yml           │ │ packages/ui  DraftCanvasPanel  (as-is)    │
 └───────────────────────────┘                            │ └────────────┬──────────────────────────────┘
                                                          │ ┌────────────▼──────────────────────────────┐
                                                          └─│ packages/core  (as-is)                    │
                                                            └───────────────────────────────────────────┘
```

Dependency direction: `hosts/dsh → ui → core`, `hosts/dsh → core`. The adapter and the pure modules never import DSH types at runtime; they take a `DshBindings` object, so tests drive them with fakes (as the Crew adapter does with `CrewBindings`).

## 3. Interfaces

### 3.1 Files

```
packages/hosts/dsh/
  package.json             dsh.bundle + dsh.client + engines.dsh + peer react (§3.5)
  cordis.patch.yml         one insert row, name: '@draft-canvas/host-dsh'
  tsconfig.json            extends tsconfig.base.json; refs ../../core, ../../ui; jsx react-jsx; outDir dist
  vitest.config.ts         jsdom, include test/**/*.test.{ts,tsx}
  skill/draft-fence/SKILL.md
  src/host.ts              Host face: export const name; export function apply() {}
  src/index.ts             library exports used by tests
  src/types/dsh-client.d.ts  ambient copy of the DSH shapes below, each annotated with its source path
  src/bindings.ts          DshBindings, DshSessionWindow, DshEntry, DshWindowChange
  src/fold.ts              foldEntries(): entries → FoldResult
  src/window-diff.ts       diffFolds(), applyChange()
  src/composer.ts          planComposerInsert(): pure choice between setDraft and insertText
  src/adapter.ts           DshAdapter implements HostAdapter
  src/storage.ts           LocalStorageWorkingCopies (prefix draft-canvas:dsh:v1:wc:)
  src/prefs.ts             language toggle, text style, dismissed banners (draft-canvas:dsh:v1:*)
  src/locale.ts            mapDshLocale(), OPEN_HINTS
  src/theme.ts             dshCssVariables(scheme)
  src/errors.ts            toHostAdapterError(RemoteFailure)
  src/diag.ts              200-line ring buffer, no message text
  src/client/index.ts      Client face apply(ctx) and inject list
  src/client/ops.ts        the only code that touches DSH objects (retain, prompt, theme, locale, openTabIn)
  src/client/body.tsx      DraftCanvasTabBody, InputBridge (module scope)
  src/client/header-action.tsx  DraftCanvasHeaderButton (module scope)
  test/…                   one file per module above, plus fixtures under test/fixtures/
scripts/package-dsh.mjs         build lib/, dist/dsh-plugin/, tarball
scripts/install-dsh-skill.mjs   copy skill to <dshHome>/skills/draft-fence/ (dry run by default)
scripts/dsh-e2e/                isolated-run harness (§5)
```

`lib/` holds the two built entry files named in `exports`; it is git-ignored.

### 3.2 Ambient DSH shapes (`src/types/dsh-client.d.ts`)

The file declares only what the DSH host touches, copied from the installed `.d.ts`:

```ts
// dsh-api-session-controller/lib/types/client/index.d.ts:18  (declaration merge)
declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap { draftCanvas: unknown }
}
// …/contract/sessions.d.ts:22-27,52  (narrowed)
interface DshSessionReference { readonly sessionId: string; readonly ready: Promise<DshBinding>; release(): void }
interface DshBinding { readonly session: DshSessionFace; readonly eventSource: DshObservable<DshWindow> }
// …/contract/events.d.ts:41-66
interface DshObservable<T> { getSnapshot(): T; subscribe(listener: () => void): () => void }
interface DshWindow { entries: readonly DshEntry[]; hasMore: boolean; revision: number; change: DshChange }
type DshChange =
  | { kind: 'replace' | 'prepend' | 'append'; entries: readonly DshEntry[] }
  | { kind: 'settle-assistant'; attemptId: string; entry?: DshEntry }
type DshEntry = { type: 'event'; event: DshEvent } | { type: 'transient'; event: { type: string; seq: number; time: number; data: unknown } }
interface DshEvent { type: string; seq: number; time: number; data: unknown }   // merge-extensible: never switch exhaustively
// …/contract/session.d.ts:93,140
interface DshSessionFace {
  prompt(content: readonly { type: 'text'; text: string }[], mode: 'queue' | 'steer', signal?: AbortSignal): Promise<DshRemoteResult>
  loadOlder(options?: { deferConsumption?: boolean }): Promise<void>
}
type DshRemoteResult = { ok: true; value: { accepted: true } } | { ok: false; error: { code: string; message: string } }
// dsh-client-ui-conversation/src/client/contract/input.ts:195,264-330  (narrowed)
interface DshInputState { draft: string; draftRev: number; phase: 'plain' | 'adjudicating' | 'claimed' | 'submitting' | 'sending'; occurrences: readonly unknown[] }
interface DshInputActions { setDraft(text: string): void; captureInsertion(): { start: number; end: number; draftRev: number }; insertText(text: string, span: { start: number; end: number; draftRev: number }): boolean }
// dsh-client-ui-sidebar-right/src/client/contract/slots.ts:185-215
interface DshTabInfo { tab: { visible: boolean; signal: AbortSignal; actions: { close(): void } } }
// dsh-client-ui-sidebar-right/src/client/tab-registry.ts:62,94
interface DshTabDefinition {
  id: string; kind: string; keepMounted?: boolean; priority?: 'extension' | 'builtin' | 'fallback'
  title(address: string): string
  guide?: readonly { id: string; order: number; title(): string; description?(): string }[]
}
// theme / locale (dsh-client-ui-theme/lib/types/client/index.d.ts:52,104,113,152; dsh-client-locale/lib/types/client/index.d.ts:136,144,209,226)
interface DshTheme { getTheme(): { active: { colorScheme: 'light' | 'dark' } } }
interface DshLocale { getSnapshot(): { active: string }; subscribe(fn: () => void): () => void
  register(ns: string, locale: string, dict: Record<string, string>): () => void; bind(ns: string): (key: string, params?: Record<string, string | number>) => string }
// the Context members the Client face uses
interface DshCtx {
  sessions: { retain(target: string, o: { source: 'draftCanvas'; signal?: AbortSignal }): DshSessionReference }
  sidebarRight: { openTabIn(sessionId: string, kind: string, o?: { revealIfOpened?: boolean }): void }
  sidebarRightTabs: { register(def: DshTabDefinition): () => void }
  slots: { inject(key: string, callback: () => () => void): () => void; register(options: object, component: unknown): () => void }
  theme: DshTheme; locale: DshLocale
  on(event: 'theme/change', listener: () => void): () => void
  effect(setup: () => (() => void) | void, label?: string): void
}
```

This is a spec-level shape list; T-10 writes it as a real `.d.ts` and re-checks each member against the installed file named in its comment.

### 3.3 Bindings (what the adapter sees)

```ts
export interface DshSessionWindow {                   // built by client/ops.ts from the reference
  ready(): Promise<void>;                              // awaits reference.ready
  read(): { entries: readonly DshEntry[]; hasMore: boolean; revision: number; change: DshChange };
  subscribe(onChange: () => void): () => void;         // eventSource.subscribe
  loadOlder(): Promise<void>;                          // binding.session.loadOlder()
  release(): void;                                     // reference.release(), idempotent
}
export interface DshBindings {
  readonly sessionId: string;
  readonly sessionTitle?: string;
  retain(sessionId: string): DshSessionWindow;
  prompt(sessionId: string, text: string): Promise<DshRemoteResult>;     // session.prompt([{type:'text',text}], 'queue')
  composer?: { read(): DshInputState; setDraft(t: string): void;         // from the body's InputBridge and inputActions
               captureInsertion(): DshSpan; insertText(t: string, s: DshSpan): boolean };
  openPanel?(): void;                                                    // ctx.sidebarRight.openTabIn
  readonly hostVersion?: string;                                         // '0.2.2-rc.5' constant of the pinned build
}
```

`body.tsx` builds `DshBindings` per `sessionId` inside an effect; functions forward to a ref holding the latest props so the adapter never sees stale hooks.

### 3.4 Client face registrations (`src/client/index.ts`)

```ts
export const inject = ['slots', 'locale', 'theme', 'sessions', 'sidebarRight', 'sidebarRightTabs'];

export function apply(ctx: DshCtx): void {
  const t = bindOwnCopy(ctx);                                    // registers namespace draftCanvas (en, zh), returns ctx.locale.bind('draftCanvas')
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: '@draft-canvas/host-dsh', kind: 'draft-canvas', keepMounted: true,
    title: () => t('tab.title'),
    guide: [{ id: 'open', order: 500, title: () => t('guide.title'), description: () => t('guide.description') }],
  }), 'draft-canvas tab type');
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
    { name: 'sidebar.right.pane.tab', key: '@draft-canvas/host-dsh', inject: (sessionId) => faceFor(ctx, sessionId) },
    DraftCanvasTabBody)), 'draft-canvas body');
  ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register(
    { name: 'conversation.session.header.actions', id: 'draft-canvas', inject: (sessionId) => ({ open: () => safeOpen(ctx, sessionId), label: t('header.button') }) },
    DraftCanvasHeaderButton)), 'draft-canvas header action');
}
```

The shape follows the first-party registrants: `dsh-client-ui-sidebar-browser/src/client/index.ts:40,78-95` (tab type, body, `ctx.effect` labels) and `dsh-client-ui-sidebar-terminal/src/client/index.ts:107,129` (header action with `inject: (sessionId) => …`). `faceFor` caches one face per `sessionId`.

### 3.5 Package manifest (illustrative)

```json
{
  "name": "@draft-canvas/host-dsh",
  "version": "0.1.0",
  "private": true,
  "license": "Apache-2.0",
  "type": "module",
  "main": "./lib/index.js",
  "exports": {
    ".": { "default": "./lib/index.js" },
    "./client": { "default": "./lib/client.js" },
    "./cordis.patch.yml": "./cordis.patch.yml",
    "./package.json": "./package.json"
  },
  "files": ["lib/index.js", "lib/client.js", "cordis.patch.yml", "skill"],
  "engines": { "dsh": "0.2.2-rc.5" },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "inject": [
        "@deepseek-ai/dsh-client-ui-sidebar-right",
        "@deepseek-ai/dsh-api-session-controller",
        "@deepseek-ai/dsh-client-ui-conversation",
        "@deepseek-ai/dsh-client-ui-session",
        "@deepseek-ai/dsh-client-locale",
        "@deepseek-ai/dsh-client-ui-theme"
      ]
    }
  },
  "dependencies": { "@draft-canvas/core": "*", "@draft-canvas/ui": "*" },
  "peerDependencies": { "react": "^18.2.0" },
  "devDependencies": { "@types/react": "^19.3.0", "typescript": "^5.9.3" },
  "scripts": { "typecheck": "tsc -b", "build": "tsc -b", "test": "vitest run" }
}
```

Shape copied from `dsh-deepseek-chat-import/package.json` (dual `dsh.bundle` + `dsh.client`, `./cordis.patch.yml` export, lines 39-60 and the `dsh` block) and `dsh-client-ui-sidebar-right/package.json` (`dsh.client.inject` listing client packages). `private: true` stops accidental npm publishing; the packaged manifest drops it (REQ-12.4). `cordis.patch.yml` (same form as `dsh-deepseek-chat-import/cordis.patch.yml`):

```yaml
- insert:
    - id: draft-canvas
      name: '@draft-canvas/host-dsh'
```

## 4. Behaviour

### 4.1 Capabilities (constant after construction)

| Flag | Value | Reason |
|---|---|---|
| `canReadFullHistory` | `true` | `loadOlder()` pages to the first event (OQ-2) |
| `canStreamTokens` | `false` | OQ-9 |
| `canSendNow` | `true` | `prompt(…, 'queue')` |
| `canRewritePersistedUserMessage` | `false` | until the reload test (REQ-7) |
| `canAppendToComposer` | `bindings.composer !== undefined` | OQ-11 |
| `canAutoOpenPanel` | `bindings.openPanel !== undefined` | `openTabIn` |
| `hasHostStorage` | `true` | localStorage |
| `maxInjectBytes`, `maxSendBytes` | unset | OQ-13 |

`info = { id: 'dsh', displayName: 'DeepSeek Harness', adapterVersion, interfaceVersion: '1', hostVersion: bindings.hostVersion }`.

### 4.2 Lifecycle

1. Construct: no I/O.
2. `connect()`: `win = bindings.retain(sessionId)`; `await win.ready()` (rejection → `host_error`/`permission_denied`); `last = foldEntries(win.read().entries)`; `lastRevision = read().revision`; subscribe; emit `connection: connected` via `queueMicrotask`. Idempotent.
3. `getActiveSession()` → `{ sessionId, title }`.
4. `getHistory(id)`: id check; set `paging = true`; `while (read().hasMore && calls < 200) { await win.loadOlder() }` (stop when `hasMore` does not change after a call); `paging = false`; `last = foldEntries(read().entries)`; return `{ messages, completeness: hasMore ? 'window' : 'full' }`.
5. Window notification → §4.4.
6. `dispose()`: unsubscribe, `win.release()`, clear listeners, mark disposed. Idempotent; later calls reject `not_connected`.

### 4.3 Fold (`foldEntries`, pure)

```text
for entry in entries (ascending seq):
  if entry.type != 'event': continue                         # transient live chunks ignored (OQ-9)
  e = entry.event
  if e.type == 'assistant/message':
      msg = e.data.message;  text = join(textBlocks(msg.content), '');  role = 'assistant'; id = msg.id
  elif e.type == 'user/message':
      msg = e.data;          text = join(textBlocks(msg.content), '\n\n')
      role = msg.source.kind in {'user','retry'} ? 'user' : 'system'; id = msg.id
  else: continue                                             # tool, system, developer, boundaries, unknown
  push { id: id ?? `${sessionId}:seq:${e.seq}`, sessionId, role, text, createdAt: iso(e.time), complete: true }
output: { messages, firstSeq, lastSeq, textById }
```

`textBlocks` keeps only blocks with `type === 'text'` and a string `text` (`dsh-llm/src/types.ts:69`). Paths follow `dsh-session/README.md` ("`user/message` data is the `UserMessage`") and `dsh-llm/src/message.ts:138-170` (`MessageBase { id, content, source }`, `AssistantMessage`). Every read is defensive; a malformed event is skipped.

### 4.4 Window changes (`applyChange`)

```text
on notification:
  w = read();  if w.revision <= lastRevision: return
  if w.revision == lastRevision + 1 and w.change.kind in {'append','settle-assistant'}:
       fresh = foldEntries(change.entries or [change.entry]);  emit user_message / assistant_done for ids not in `emitted`
  elif w.change.kind == 'prepend' and paging:  rebaseline (last = foldEntries(w.entries)); no event
  else:  last = foldEntries(w.entries);  emit one history_reset          # replace, foreign prepend, revision gap
  lastRevision = w.revision
```

`emitted` is a set of message ids already announced; it also guards against a `settle-assistant` that repeats a message the adapter has seen. A changed text for a known id inside a full re-fold also yields `history_reset`.

### 4.5 Send now

```
core "Send to the agent" ─► adapter.sendNow(sessionId, text)
   ├─ assertConnected, session check
   ├─ r = await bindings.prompt(sessionId, text)       # session.prompt([{type:'text',text}], 'queue')
   │     r.ok == false  → throw toHostAdapterError(r.error)        # no retry, no fallback
   └─ resolve { ok: true }
window append (user/message with source.kind 'user') ─► user_message ─► core sent detection (AI §8.2)
agent reply (assistant/message) ─► assistant_done ─► new version n+1
```

### 4.6 Composer injection (`planComposerInsert`, pure)

```
input: state (phase, draft, occurrences), text
if state.phase != 'plain'                  → { kind: 'refuse' }
if state.occurrences.length == 0:
     merged = state.draft.trim() == '' ? text : state.draft.replace(/\s+$/, '') + '\n\n' + text
     → { kind: 'setDraft', text: merged }
else → { kind: 'insert', text: '\n\n' + text }          # caller: insertText(text, captureInsertion())
```

`adapter.injectNextTurn` runs the plan: `refuse` → `host_error` "The chat input is busy. Try again when it is idle."; `setDraft` → `composer.setDraft(merged)`; `insert` → `ok = composer.insertText(text, composer.captureInsertion())`, `false` → `host_error`. Result: `{ ok: true, fidelity: 'context-only', requiresUserSend: true, detail: 'Added to the chat input. Send it when ready.' }` until REQ-7.3.

Why `setDraft` first: it appends at the end of the draft, which is what AI §8 expects, and it is the explicit API for setting the draft. Its cost is that it flattens reference chips to their clipboard text, which is why chips send the plan to `insertText` instead. The draft text is read from `useInput`'s `state.draft` (clipboard projection, chips expanded), so no text is lost either way. `body.tsx` contains a render-null `InputBridge` that calls `useInput(s => s)` into a ref, so keystrokes re-render only that child.

### 4.7 Storage and preferences

`LocalStorageWorkingCopies` is the Crew implementation with `PREFIX = 'draft-canvas:dsh:v1:wc:'`. Preferences: `draft-canvas:dsh:v1:locale`, `…:text-style`, `…:dismissed-banners`. All access is wrapped in `try/catch`.

### 4.8 Theme

`dshCssVariables(scheme)` returns `{ ...base, … }` where `base` is `LIGHT_THEME_VARIABLES` or `DARK_THEME_VARIABLES` from `@draft-canvas/ui`, and each entry is rewritten to `var(<token>, <base value>)`:

| Panel variable | DSH token (exists in `dsh-client-ui-theme/src/styles/design-platform.css`) |
|---|---|
| `--dc-bg` | `--dsw-alias-bg-base` |
| `--dc-editor-bg` | `--dsw-alias-bg-layer-1` |
| `--dc-fg` | `--dsw-alias-label-primary` |
| `--dc-muted` | `--dsw-alias-label-secondary` |
| `--dc-border` | `--dsw-alias-border-l3` |
| `--dc-accent` | `--dsw-alias-brand-primary` |
| `--dc-accent-fg` | `--dsw-alias-label-on-color` |
| `--dc-danger` | `--dsw-alias-state-error-primary` |
| `--dc-success` | `--dsw-alias-state-success-primary` |
| `--dc-warning` | `--dsw-alias-state-warn-primary` |
| `--dc-info` | `--dsw-alias-link` |

The tokens are defined on `body`, and the panel root is inside `body`, so they inherit. The scheme comes from the face (`getTheme().active.colorScheme`); the fallback values keep the panel readable if a token is missing. The panel's variable names are the eleven keys in `packages/ui/src/styles.ts`.

### 4.9 Language

`mapDshLocale(id)`: `id === 'zh' || id?.startsWith('zh-')` → `'zh-CN'`, else `'en'`. The body reads `face.locale.get()` through `useSyncExternalStore(face.locale.subscribe, face.locale.get)`. `OPEN_HINTS`:

- en: "Open Draft Canvas from the Draft Canvas button in the chat header, or from the right sidebar's guide page."
- zh-CN: "点聊天标题栏里的 Draft Canvas 按钮，或在右侧边栏的引导页中选择 Draft Canvas。"

### 4.10 Skill

`skill/draft-fence/SKILL.md` = front matter (`name: draft-fence`, one-line `description`) + the format, changelog, rewrite and "edits and comments" sections of the Crew skill unchanged + a DSH "tell the user once" section (open hint above) + a DSH install section (`<dshHome>/skills/draft-fence/SKILL.md`; the local skill provider watches that root (DSH docs `subsystems/skills.md:81`), so a new Session is enough). `scripts/install-dsh-skill.mjs` prints the target and a diff by default and writes only with `--write`.

### 4.11 Build (`scripts/package-dsh.mjs`)

1. esbuild `src/host.ts` → `lib/index.js` (ESM).
2. esbuild `src/client/index.ts` → CommonJS: `format: 'cjs'`, `platform: 'browser'`, `jsx: 'automatic'` (so only `react/jsx-runtime` is required), `external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client']`, aliases from `@draft-canvas/core` and `@draft-canvas/ui` to their `src/index.ts` (as `package-crew.mjs` does), `define: { 'process.env.NODE_ENV': '"production"' }`, metafile on, no source map. `banner.js` and `footer.js` carry the wrapper:

```text
banner: window.__ModuleLoader__.load({id:`@draft-canvas/host-dsh`,factory:require=>{var module={exports:{}};var exports=module.exports;Object.defineProperty(exports,Symbol.toStringTag,{value:`Module`});
footer: return module.exports}});
```

   The text is the one in `dsh-client-ui-sidebar-browser/lib/client.js:2` with the package id replaced.
3. Checks: no forbidden package among metafile inputs; every `require("…")` in the output is one of the four platform specifiers; the first line starts with `window.__ModuleLoader__.load(`; `exports` targets exist; `engines.dsh` is an exact version.
4. Emit `dist/dsh-plugin/` (manifest per REQ-12.4, `lib/`, `cordis.patch.yml`, `skill/`) and `npm pack` it to `dist/draft-canvas-dsh-<version>.tgz`.

## 5. Real-device verification plan (isolated, headless, no API key)

### 5.1 Environment

| Item | Value |
|---|---|
| DSH | `node <workspace>\draft-canvas\dsh-runtime\node_modules\@deepseek-ai\dsh\lib\bin.js --profile web --no-open --port <free port> --patch <overlay.yml>` (`dsh-web-app/README.md:40`) |
| `DSH_HOME` | `<workspace>\draft-canvas\dsh-home` (also `USERPROFILE`/`HOME` → `dsh-home\userprofile`, REQ-18.1) |
| Child env | parent env minus every name matching `API_KEY`, `TOKEN`, `SECRET` (case-insensitive); no credential file is read or written |
| Overlay | `<dsh-home>\overlay.yml`: `- insert: [{ id: draft-canvas, name: '<abs path of dist\dsh-plugin>' }]` (OQ-14 decides the bare-name variant) |
| Browser | `playwright-core`, `chromium.launch({ channel: 'chrome', headless: true })`, fresh temp profile, no persistent context |
| Outputs | `…\app\_local\dsh-e2e\` (screenshots `NN-step.png`, `server.log`, `result.json`); git-ignored |
| Process control | spawn once, record PID, stop with `taskkill /PID <pid> /T /F` after the run; check the port is free afterwards |

The startup line `dsh web: …` carries a tokenized URL; the harness reads it from the child's stdout, opens it once, and never writes the token to `result.json` or screenshots' file names.

### 5.2 How the draft gets into a Session without a model call

Plan A (primary): `scripts/dsh-e2e/seed-session.mjs` builds a log with DSH's own code and writes it into the isolated home:

1. `Session.create(id, { meta: { cwd } })` from the installed `@deepseek-ai/dsh-session` (an independent instance; `dsh-session/README.md:34`), then `append(...)` with `surfaceOp: 'append'` for: `turn/start`, `user/message` (`source: { kind: 'user' }`, text "Write a short note about autumn."), `step/start`, `assistant/message` (text = one `draft` fence with id `autumn-note`, three lines of body, plus a closing sentence), `step/end`, `turn/end`. The exact event shapes and the compact `stream` of the assistant message are copied from `dsh-session/src/types.ts` and `dsh-llm` types by the task; the script's `--check` mode proves them.
2. Encode with `sessionFormatCatalog.encodeCurrentHeader(header, 0)` and `encodeCurrentEvent` from `@deepseek-ai/dsh-session-format-catalog` (`README.md:37-44`), and write `session.v4.jsonl` (raw, `SESSION_FORMAT_VERSION = 4`, `dsh-session/src/types.ts:90`) under `<dsh-home>\sessions\--<normalized cwd>--\<encoded id>\` per the layout in `dsh-session-persistence-jsonl/README.md:55-72` (path rules in `src/format.ts:199-300`).
3. `--check` re-reads the file with `sessionFormatCatalog.createRestore(header, { recovery: 'strict', validation: 'current' })`, decodes every row and prints the message count. It needs no DSH server.

Plan B (only if A's `--check` or the Web listing fails after one bounded attempt): a model-free fake provider. `scripts/dsh-e2e/fake-model.mjs` answers the Messages-style route that `dsh-llm-deepseek` calls (`dsh-llm-deepseek/src/adapter.ts:142`, base URL from config or `DEEPSEEK_BASE_URL`, `src/config.ts:311`) with a canned streamed reply containing the draft fence; the child gets `DEEPSEEK_BASE_URL=http://127.0.0.1:<port>` and a dummy key that exists only in that child's environment (not a real key, no network). This is a contingency; its details are written only if needed.

### 5.3 Steps and expected evidence

| Step | Check | Pass means |
|---|---|---|
| Compose (no boot) | `dsh --profile web --dump-config --patch overlay.yml` with the isolated env | exits 0 and prints a layer containing `@draft-canvas/host-dsh` |
| Boot | start the child; wait for the `dsh web:` URL; open it headless | page loads, no console error from our module; `window.__DSH_BOOT__.entries` has `@draft-canvas/host-dsh` (OQ-14) |
| Entry points | open the seeded Session | header shows "Draft Canvas"; Sidebar guide lists the entry; clicking either opens the tab in the right Sidebar |
| Read | tab body renders | panel shows `autumn-note` version 1 with the seeded body; no model call made |
| Edit + send | change one line, click "Send to the agent" | `prompt(..., 'queue')` called once. Outcome (OQ-15) recorded as A: a new durable `user/message` containing a `draft-changelog` fence appears in the Session window and the panel status becomes "sent"; or B: a `RemoteFailure` notice appears in the panel and the panel stays usable. The model call is expected to fail for lack of a key; that failure is not a test failure |
| Composer | click "Add changes to my message" | the composer shows the existing text, one blank line, then the fence; nothing was submitted |
| Reload | reload the page, reopen the Session and the tab | in outcome A, the stored user message still contains the fence verbatim (read from the page through the panel's sent state and from `<dsh-home>\sessions\…` with `zlib.zstdDecompressSync` if the file is compressed) |
| Stop | stop the PID, confirm the port is closed | nothing from the harness is still running |

The reload row is the AI §8.1 test for the queued-prompt path. The composer path needs the composer text to be submitted (outcome A applies the same way, because submitting stores the text as a user message); step 3 of AI §8.1 (the model's reply refers to the edit) cannot run without a key and is recorded as "not run". `docs/hosts/dsh.md` says so (REQ-7.4).

### 5.4 Paid step

Only one step would need a real key: the live round trip in which the model answers a changelog with a version 2. It is optional, marked `[PAID - needs user approval]` in `tasks.md`, and runs only if the owner supplies a throwaway key through the child environment for that one run.

## 6. Error handling

| Situation | Adapter behaviour |
|---|---|
| Call before `connect()` / after `dispose()` | reject `not_connected` |
| `sessionId` ≠ bound Session | reject `session_not_found` |
| `reference.ready` rejects | `connect()` rejects `host_error` (`permission_denied` for `remote-access/denied`) |
| prompt result `{ ok: false }` | `toHostAdapterError(error)`; no retry, no fallback |
| composer busy or `insertText` returns `false` | `host_error`, nothing inserted |
| `openTabIn` throws | caught, logged to `diag`, no rethrow |
| storage failure | `host_error` (core keeps the copy in memory and shows a notice) |
| malformed event in the window | skipped by the fold |

`toHostAdapterError(failure)` reads `failure.code` and `failure.message` only, never message text, and applies REQ-14.1.

## 7. Testing strategy

All headless, Vitest with jsdom, no DSH install, no network. Fixtures are loaded relative to `import.meta.url`, so every command works from the repository root with `--root packages/hosts/dsh`.

| Test file | Covers |
|---|---|
| `test/harness.test.ts` | runner works in jsdom |
| `test/fold.test.ts` | user/assistant mapping, `retry` as user, other source kinds → system, text-block joins, reasoning and tool blocks excluded, ids, unknown event types, malformed data |
| `test/window-diff.test.ts` | append, settle-assistant, prepend during paging, replace, revision gap, text change; no duplicates |
| `test/composer.test.ts` | busy phase, empty draft, trailing whitespace, chips present |
| `test/storage.test.ts`, `test/prefs.test.ts`, `test/locale.test.ts`, `test/theme.test.ts`, `test/errors.test.ts` | as named |
| `test/adapter.test.ts` | lifecycle idempotence, capabilities constant, paging and completeness, `sendNow` single call and failure mapping, `injectNextTurn` both paths, listener isolation, no re-entrant emits, release exactly once |
| `test/conformance.test.ts` | `fixtures/conformance/` transcripts converted to DSH windows give the expected versions through core |
| `test/ops.test.ts` | `client/ops.ts` against a fake `DshCtx` |
| `test/client-apply.test.ts` | registrations: tab type fields, body key, header action, `openTabIn` errors swallowed |
| `test/body.test.tsx` | props passed to the panel, one adapter per `sessionId`, release on unmount |
| `scripts/dsh-e2e/*.mjs --self-test` | env scrubbing, port selection, PID bookkeeping (no DSH started) |

Rules: headless only, close only PIDs the harness started, never kill by image name, do not touch Ollama, llama-server or any running process.

## 8. Limits

- Streaming previews are off in v1 (OQ-9).
- History version numbers start at the first loaded appearance if paging stops early (AI §13 rule 7).
- The composer path cannot remove text it inserted; a later changelog supersedes an earlier one (AI §11.2 rule 7).
- With chips in the composer, the changelog goes in at the caret, not at the end.
- Only DSH `0.2.2-rc.5` is accepted.
- Web profile only; no desktop, no marketplace listing.
- Local mounting depends on OQ-14.

## 9. Licence and attribution

No new runtime dependency: the Client bundle contains core, ui, CodeMirror and jsdiff, which `NOTICE` already lists. `NOTICE` gains one line saying DSH packages and React are host-provided and not redistributed, and one dev-only line for `playwright-core` (Apache-2.0) once it is approved.
