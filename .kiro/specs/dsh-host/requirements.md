# Requirements: Draft Canvas DSH host (`packages/hosts/dsh`)

Status: revised after reading the installed DSH 0.2.2-rc.5 sources. Deadline 2026-12-05 (Kiroween Skeleton Crew track, second app after `packages/hosts/kiro-crew`).
Normative adapter contract: `docs/ADAPTER_INTERFACE.md` (cited as "AI §n"). Fence formats: `docs/FENCE_SPEC.md`.
DSH facts come from two places, cited in `design.md`: the DSH docs snapshot (`..\dsh-docs\docs`, commit 4b399c3) and the installed packages in `..\dsh-runtime\node_modules\@deepseek-ai\` (version 0.2.2-rc.5, read only). Where they disagree with the original brief, `design.md` §0 ("Deviations from brief") wins; resolved questions are in §0.3 and the few that need a running DSH are in §0.2.
Notation: EARS. "THE SYSTEM" means Draft Canvas on DSH (reused `packages/core` and `packages/ui` plus the new `packages/hosts/dsh`). "THE DSH host" means `packages/hosts/dsh` only.

## Glossary

- **DSH**: DeepSeek Harness. Its browser UI is the **Web Client**; a runnable composition is a **profile** (here `web`).
- **Dual-face plugin**: one npm package with a Host face (`exports["."]`, loaded by the DSH Loader) and a Client face (`exports["./client"]`, served to the browser because `dsh.client` is declared).
- **Bundle**: a package that declares `dsh.bundle`, a patch file that inserts its plugin row into a profile.
- **Session reference**: the object returned by the Client `ctx.sessions.retain(sessionId, { source })`. `reference.ready` resolves to a **binding** (`binding.session` is the Session face, `binding.eventSource` is the event window).
- **Event window**: `binding.eventSource.getSnapshot()`, a contiguous range of the Session log as `SessionEventLikeEntry` values (`{ type: 'event', event }` or `{ type: 'transient', event }`), with `hasMore`, `revision` and the last `change`.
- **Right Sidebar**: the per-Session docking surface beside the conversation. A **tab type** is a definition in `ctx.sidebarRightTabs` plus a keyed body in the `sidebar.right.pane.tab` slot.
- **Composer**: the unsent input of a Session. Its public face is the Session-scope slot props `useInput` (state) and `inputActions` (`setDraft`, `captureInsertion`, `insertText`).
- **Isolated home**: `<workspace>\draft-canvas\dsh-home`, used as `DSH_HOME` for every DSH run in this spec.
- **Draft fence, version, working copy, changelog, rewrite message**: as in `.kiro/specs/crew-v1/requirements.md` and AI §10–12.

## REQ-1 Package shape and workspace

1.1 THE DSH host SHALL live in `packages/hosts/dsh` as an npm workspace package named `@draft-canvas/host-dsh`.
1.2 THE package's `package.json` SHALL declare both `dsh.bundle` (`patch: "./cordis.patch.yml"`) and `dsh.client` (`platform: "web"` plus an `inject` list of the DSH client packages it needs, design §3.5), and SHALL export a Host face at `exports["."]`, a Client face at `exports["./client"]` and the patch file at `exports["./cordis.patch.yml"]`.
1.3 THE package's `package.json` SHALL declare `engines.dsh` as the single exact version `0.2.2-rc.5` (justification: design §1.2), and SHALL NOT use a `workspace:` value there.
1.4 THE package SHALL declare `react` only under `peerDependencies` (range `^18.2.0`, the major DSH ships, design §0.3 OQ-6) and SHALL NOT bundle React.
1.5 THE bundle patch SHALL insert exactly one plugin row whose `name` is the bare package name `@draft-canvas/host-dsh`.
1.6 THE Host face SHALL be a function plugin that exports `name` and a no-op `apply`, and SHALL register nothing on the Host.
1.7 THE root `package.json` `workspaces` and the root `tsconfig.json` `references` SHALL include `packages/hosts/dsh`; WHEN this is added, THE existing `packages/hosts/kiro-crew` package SHALL still type-check and `scripts/package-crew.mjs` SHALL still produce the Crew app unchanged.
1.8 THE change SHALL NOT modify any file under `packages/core/` or `packages/ui/`. THE DSH host SHALL import core and ui only through their public entry points (`@draft-canvas/core`, `@draft-canvas/ui`).
1.9 THE DSH host SHALL NOT install, vendor or bundle any `@deepseek-ai/*` package, and SHALL NOT modify anything under `dsh-runtime`. DSH shapes it uses SHALL be declared in one local ambient file (`src/types/dsh-client.d.ts`) copied from the installed `.d.ts` files, each declaration annotated with its source path.
1.10 THE published manifest SHALL NOT list `@draft-canvas/*` packages as dependencies; they SHALL be compiled into the Client face.
1.11 THE DSH host SHALL declare the Session-reference source label `draftCanvas` by declaration merge into `SessionReferenceSourceMap` (design §3.1), because `retain()` requires a source label.

## REQ-2 Right Sidebar tab

2.1 WHEN the Client face is applied, THE DSH host SHALL register one tab type with `ctx.sidebarRightTabs.register(definition)` inside a `ctx.effect`, with `id` = the package name, `kind` = `draft-canvas`, no `patterns`, a localized `title(address)`, `keepMounted: true`, and one `guide` entry (an array item with `id`, `order`, `title()`, `description()`) so the tab can be picked from the Sidebar guide page.
2.2 THE DSH host SHALL register the tab body in the keyed Session-scope slot `sidebar.right.pane.tab` with `key` = the definition `id`, through `ctx.slots.inject(...)` inside a `ctx.effect`.
2.3 THE DSH host SHALL open or focus the tab for a given Session with `ctx.sidebarRight.openTabIn(sessionId, 'draft-canvas', { revealIfOpened: true })` from (a) a "Draft Canvas" button registered in the `conversation.session.header.actions` slot and (b) `adapter.openPanel()`.
2.4 IF `openTabIn` throws, THEN THE DSH host SHALL catch the error, record it in the diagnostics log and SHALL NOT break the calling control.
2.5 THE DSH host SHALL NOT use `conversation.view`, a Conversation View Definition, a Chat node renderer, an MCP App, or a desktop-only surface.
2.6 THE tab body and the header button SHALL be module-scope React function components that receive host services only through slot props and the registration `inject` face, never through a Cordis `ctx`.

## REQ-3 Session binding and history

3.1 THE tab body SHALL attach the adapter to the Session named by its `sessionId` slot prop; `getActiveSession()` SHALL return that Session.
3.2 WHEN `connect()` runs, THE DSH host SHALL call `ctx.sessions.retain(sessionId, { source: 'draftCanvas' })`, await `reference.ready`, and read `binding.eventSource`; WHEN `dispose()` runs, THE DSH host SHALL call `reference.release()` exactly once.
3.3 WHEN `getHistory(sessionId)` is called, THE DSH host SHALL, while `eventSource.getSnapshot().hasMore` is true and the last `binding.session.loadOlder()` made progress, call `loadOlder()` (at most 200 calls), and SHALL then fold the window into `Message[]` in ascending `seq` order.
3.4 THE fold SHALL map each durable `assistant/message` event to one `assistant` Message whose `text` is the `text` blocks of `event.data.message.content` joined with no separator, excluding reasoning, tool-call and other block types, with `complete: true`.
3.5 THE fold SHALL map each durable `user/message` event (its `data` is the `UserMessage`) to a `user` Message WHEN `data.source.kind` is `user` or `retry`, with `text` = its `text` blocks joined by one blank line; it SHALL map every other source kind (injected context, notices, goals, schedules) to role `system`.
3.6 THE fold SHALL ignore transient entries, `tool/call`, `tool/result`, `system/message`, `developer/message`, boundary events and every event type it does not recognize, without throwing (no exhaustive switch).
3.7 THE fold SHALL give each Message the id of its source message (`event.data.id` for user, `event.data.message.id` for assistant); WHEN absent it SHALL use `${sessionId}:seq:${seq}` (AI §9.3); `createdAt` = the event `time` as ISO 8601.
3.8 THE DSH host SHALL report `completeness: 'full'` only WHEN the window has `hasMore === false` after paging; otherwise `'window'`; and SHALL report `canReadFullHistory: true` (the window can page to the first event).
3.9 IF `getHistory` is called with a sessionId other than the attached Session, THEN THE DSH host SHALL reject with `session_not_found`.
3.10 IF `reference.ready` rejects, THEN `connect()` SHALL reject with `host_error` (or `permission_denied` for a `remote-access/denied` failure).
3.11 THE DSH host SHALL never log message or draft text.

## REQ-4 Live updates

4.1 WHEN the event window publishes a change with `kind` `append` or `settle-assistant`, THE DSH host SHALL fold only the change's entries and emit, in log order, `user_message` for each new `user` Message and `assistant_done` for each new `assistant` Message, each exactly once per message id.
4.2 WHEN the window publishes a `replace` change, a `prepend` change outside the adapter's own paging, a gap in `revision`, or a changed text for a known message id, THE DSH host SHALL emit one `history_reset` for the Session.
4.3 THE DSH host SHALL report `canStreamTokens: false` in v1 and SHALL NOT emit `assistant_chunk`; transient `assistant/live-chunk` entries SHALL be ignored (the shape is known, design §0.3 OQ-9; streaming is deferred as out of scope).
4.4 THE DSH host SHALL emit `connection: connected` once after `connect()` resolves; it SHALL NOT replay old messages as new events after a replacement window.
4.5 THE DSH host SHALL deliver events to listeners synchronously in order, SHALL isolate a throwing listener, and SHALL NOT call listeners re-entrantly from inside `injectNextTurn` or `sendNow` (AI §5).

## REQ-5 Send now (queued prompt)

5.1 WHEN core calls `sendNow(sessionId, text)`, THE DSH host SHALL call `binding.session.prompt([{ type: 'text', text }], 'queue')` on the retained Session, and SHALL report `canSendNow: true`.
5.2 THE DSH host SHALL NOT pass a `requestId`, SHALL NOT call `beginSubmission`, SHALL NOT retry, and SHALL NOT fall back to another send path (AI §15).
5.3 WHEN the result is `{ ok: true }`, THE DSH host SHALL resolve `{ ok: true }` (no `messageId`; the prompt receipt carries none).
5.4 WHEN the result is `{ ok: false, error }`, THE DSH host SHALL reject with the `HostAdapterError` that REQ-14.1 maps from `error.code`.
5.5 THE persisted user message for that prompt SHALL reach core through `user_message` from the event window (REQ-4.1), not as a synthetic event.

## REQ-6 Next-turn injection (composer)

6.1 WHEN core calls `injectNextTurn(sessionId, text)`, THE DSH host SHALL read the latest composer state from `useInput` and apply the text through `inputActions`, and SHALL report `canAppendToComposer: true`.
6.2 IF `state.phase` is not `plain`, THEN THE DSH host SHALL reject with `host_error` and change nothing.
6.3 IF `state.occurrences` is empty, THEN THE DSH host SHALL call `inputActions.setDraft(merged)` where `merged` = `text` WHEN the current draft is blank, else the current draft with trailing whitespace removed + `"\n\n"` + `text`.
6.4 IF `state.occurrences` is not empty (reference chips present), THEN THE DSH host SHALL NOT call `setDraft`; it SHALL call `inputActions.insertText("\n\n" + text, inputActions.captureInsertion())` and SHALL reject with `host_error` WHEN that returns `false`.
6.5 THE DSH host SHALL return `{ ok: true, fidelity: 'context-only', requiresUserSend: true }` until the reload test (REQ-7.2) shows the composer path persists.
6.6 THE DSH host SHALL NOT submit the composer, and SHALL NOT touch composer attachments.

## REQ-7 Honest fidelity

7.1 THE DSH host SHALL report `canRewritePersistedUserMessage: false` until the reload test passes for the composer path.
7.2 THE project SHALL run the reload test of AI §8.1 on DSH Web for the composer path and for the queued-prompt path, and SHALL record result, DSH version, date and which steps could not run in `docs/hosts/dsh.md`.
7.3 IF the reload test shows the stored user message contains the changelog fence verbatim, THEN THE DSH host SHALL switch to `fidelity: 'persisted'` and `canRewritePersistedUserMessage: true` in the same change that records the result; OTHERWISE the values SHALL stay as in REQ-6.5 and REQ-7.1.
7.4 THE README and `docs/hosts/dsh.md` SHALL NOT claim persistence that the reload test has not shown, and SHALL say that AI §8.1 step 3 (the model's reply) was not run when no model key was available.

## REQ-8 Working-copy storage

8.1 THE DSH host SHALL store working copies in the browser `localStorage` of the DSH Web origin, one JSON record per `(sessionId, draftId)`, under the key `draft-canvas:dsh:v1:wc:<encodeURIComponent(sessionId)>:<encodeURIComponent(draftId)>`, and SHALL report `hasHostStorage: true`.
8.2 THE storage SHALL implement `load`, `save`, `remove` and `list(sessionId)`; a corrupt record SHALL count as missing; a failing read or write SHALL reject with `host_error`.
8.3 THE storage constructor SHALL perform no I/O.
8.4 THE DSH host SHALL persist the panel's language toggle, text style and dismissed banners in `localStorage` under `draft-canvas:dsh:v1:*` keys, best-effort.

## REQ-9 Theme

9.1 THE tab body SHALL read the theme through an injected face backed by `ctx.theme.getTheme().active.colorScheme` and SHALL re-read it on the Cordis event `theme/change`.
9.2 THE tab body SHALL pass `cssVariables` to `DraftCanvasPanel` that map the panel's `--dc-*` variables to the DSH semantic tokens (design §4.8), each as `var(--dsw-alias-…, <fallback>)`, with the fallback taken from `LIGHT_THEME_VARIABLES` or `DARK_THEME_VARIABLES` of `@draft-canvas/ui` for the active colour scheme.
9.3 THE DSH host SHALL NOT write literal colours into DSH-owned surfaces and SHALL NOT add global style sheets.

## REQ-10 Language

10.1 THE tab body SHALL read the language through an injected face backed by `ctx.locale.getSnapshot().active` and `ctx.locale.subscribe(...)`, and SHALL pass the mapped value to `DraftCanvasPanel` as its `locale` prop.
10.2 THE DSH host SHALL map a DSH language id equal to `zh` or starting with `zh-` to `zh-CN` and every other id (including `ja`, `es`, `fr`, `de`, `ru`, `pt`) or a missing id to `en`.
10.3 THE user's own toggle choice SHALL keep priority over the DSH language, as `packages/ui` already implements.
10.4 THE DSH host SHALL register its own tab and guide strings under the locale namespace `draftCanvas` for `en` and `zh` with `ctx.locale.register(ns, locale, dict)` and read them with `ctx.locale.bind('draftCanvas')`.

## REQ-11 Visibility

11.1 THE tab body SHALL pass `active = useTabInfo().tab.visible` to `DraftCanvasPanel` (AI §14.1).
11.2 WHILE the tab is kept mounted but hidden, THE DSH host SHALL keep its Session reference and window subscription.

## REQ-12 Build and packaging

12.1 THE Client face output `lib/client.js` SHALL be one script that starts with `window.__ModuleLoader__.load({id:\`@draft-canvas/host-dsh\`,factory:require=>{var module={exports:{}};var exports=module.exports;Object.defineProperty(exports,Symbol.toStringTag,{value:\`Module\`});` and ends with `return module.exports}});`, the same lazy-CommonJS form as the first-party DSH client bundles (design §0.3 OQ-5).
12.2 THE Client face bundle SHALL leave `react`, `react/jsx-runtime`, `react-dom` and `react-dom/client` as `require(...)` calls (the DSH platform module table), SHALL contain no other `require` of a bare specifier, and SHALL compile in `@draft-canvas/core`, `@draft-canvas/ui`, CodeMirror and jsdiff.
12.3 THE packaging script SHALL fail IF the esbuild metafile shows React, ReactDOM or any `@deepseek-ai/*` package among its inputs, or IF the bundle contains a `require` of a specifier outside the platform table.
12.4 THE packaging script SHALL emit an installable folder and a tarball under the git-ignored `dist/`, whose `package.json` keeps `name`, `version`, `type`, `main`, `exports`, `files`, `dsh`, `engines` and `peerDependencies` and drops `private`, `dependencies`, `devDependencies` and `scripts`.
12.5 THE build SHALL NOT change the Crew build or its output.

## REQ-13 Skill

13.1 THE DSH host SHALL ship `skill/draft-fence/SKILL.md` with front matter `name: draft-fence` and a one-line `description`, adapted from `packages/hosts/kiro-crew/skill/draft-fence.md`: the format sections stay the same; the "tell the user once" and "install" sections describe DSH.
13.2 THE skill SHALL tell the user once how to open Draft Canvas (the Draft Canvas button in the Session header, or the Sidebar guide page).
13.3 THE skill SHALL be installed by copying it to `<dshHome>/skills/draft-fence/SKILL.md`, where `dshHome` is `$DSH_HOME` or `~/.dsh`; the install helper SHALL default to a dry run and SHALL NOT overwrite a different existing file without a flag.
13.4 THE skill SHALL be advice only; IF the model emits no draft fence, THEN the panel SHALL show no draft and SHALL NOT fail.

## REQ-14 Errors

14.1 THE DSH host SHALL map a `RemoteFailure` by `error.code`: `remote-access/denied` → `permission_denied`; `gateway/peer-disposed`, `gateway/service-unavailable`, `gateway/context-unavailable` → `not_connected`; `session/agent-busy`, `session/writer-held` → `host_error` with `retryable: true`; every other code → `host_error` with the code in the message and the failure as `cause`. `rate_limited` and `payload_too_large` are not produced (DSH has no such codes, design §0.3 OQ-13).
14.2 THE DSH host SHALL never throw synchronously from an async method.
14.3 THE DSH host SHALL report every capability truthfully, keep capabilities constant after construction, and reject methods whose capability is false with `unsupported`.

## REQ-15 Scope

15.1 THE v1 DSH host SHALL target the DSH Web profile only. Desktop, ACP, SDK and TUI surfaces are out of scope.
15.2 THE v1 DSH host SHALL NOT be published to npm or the DSH plugin market. Local mounting uses a `--patch` overlay that names the unpacked package folder (pnpm, which `dsh plugin add` needs, is not installed).
15.3 THE only flow that must work end to end is: open the right-sidebar tab → read the assistant draft from the Session → the user edits by hand → send back to the AI (queued prompt, or text put into the composer).
15.4 THE steering files `.kiro/steering/structure.md`, `product.md` and `tech.md` SHALL be updated (approved by the owner) so that `packages/hosts/dsh` is an allowed host package and so that its tests and scripts are written by Kiro; `.gitignore` SHALL list `_local/`.

## REQ-16 End-to-end acceptance on DSH Web (isolated, no API key)

16.1 WHEN the unpacked plugin is mounted through a `--patch` overlay into a `web` profile started with the isolated home, THE page's `window.__DSH_BOOT__.entries` SHALL contain `@draft-canvas/host-dsh`, the Session header SHALL show the Draft Canvas button, and the Sidebar guide SHALL list a Draft Canvas entry.
16.2 WHEN a Session that already holds an assistant message with a `draft` fence is open, THE Draft Canvas tab SHALL show that draft as version 1, without any model call.
16.3 WHEN the user edits the draft and clicks "Send to the agent", THE DSH host SHALL call `prompt(..., 'queue')` once and the outcome SHALL be recorded: either a new durable `user/message` containing the changelog fence (then sent detection marks the draft "sent"), or a `RemoteFailure` shown as a panel notice. Both outcomes keep the panel usable.
16.4 WHEN the user clicks "Add changes to my message", THE changelog SHALL appear in the Session composer, unsent, separated from existing text by one blank line.
16.5 THE verification SHALL spend no money: the isolated home holds no API key and the DSH child process environment SHALL be scrubbed of API-key variables. A step that would need a real key SHALL be marked `[PAID - needs user approval]` and SHALL NOT run without approval.

## REQ-17 Documentation

17.1 THE repository SHALL contain `docs/hosts/dsh.md` with install steps, the DSH API facts used (with installed-package file paths), the status of each runtime-only question, and the reload test result.
17.2 THE README SHALL describe the DSH install and how to open the tab, and SHALL state the verified fidelity only.
17.3 `docs/ADAPTER_INTERFACE.md` §17 (informational DSH note) SHALL point to `docs/hosts/dsh.md`. No adapter type changes are needed; IF any were, they would require changing core, which REQ-1.8 forbids.

## REQ-18 Verification environment

18.1 EVERY DSH run SHALL set `DSH_HOME` to the isolated home, SHALL pass `--no-open --port <free port>` to the web profile, and SHALL never use `~/.dsh`. The harness SHALL set `USERPROFILE`/`HOME` to a folder inside the isolated home as extra hardening, unless that breaks boot (then it records the fact and keeps only `DSH_HOME`).
18.2 THE harness SHALL NOT read any credentials file, SHALL remove from the child environment every variable whose name matches `API_KEY`, `TOKEN` or `SECRET` (case-insensitive), and SHALL NOT write a credential into the isolated home.
18.3 THE browser SHALL be headless (system Chrome through `playwright-core`, `channel: 'chrome'`, `headless: true`); no visible window SHALL open. Screenshots SHALL be written to `<workspace>\draft-canvas\app\_local\dsh-e2e\`, which SHALL be git-ignored.
18.4 THE harness SHALL start only one DSH process per run, record its PID, and stop it by that PID (process tree by PID); it SHALL NOT kill by image name and SHALL NOT touch Ollama, llama-server or any other running process.
18.5 THE harness SHALL pick the port by letting the OS assign a free one and SHALL refuse to start if that port is busy at launch time.
18.6 Adding `playwright-core` as a dev dependency SHALL need the owner's approval (steering `tech.md`), with a matching `NOTICE` entry; no browser download SHALL happen.
18.7 THE harness SHALL NOT modify anything under `dsh-runtime`; every file it writes lives in the isolated home, `_local/`, or `dist/`.
