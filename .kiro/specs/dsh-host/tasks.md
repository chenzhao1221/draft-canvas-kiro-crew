# Tasks: Draft Canvas DSH host

Every task is done by Kiro. Each carries one model tag: **[haiku]** for a small single-file change, **[sonnet]** for multi-module or interface-level work. **[PAID - needs user approval]** marks a step that would need a real DeepSeek API key; none of the required steps does.

Rules for every task: follow `.kiro/steering/*.md` (updated by T-00); never modify `packages/core/**`, `packages/ui/**` or anything under `dsh-runtime` (REQ-1.8, 1.9, 18.7); no package installs, no network, and no `git commit`/`push`/`stash` by the agent; do not start servers or open windows except in the device-run tasks (T-72 and later), which are headless. Each task's "Verify" line is the only command to run for it; no full test suite.

Command conventions, run from the repository root `<workspace>\draft-canvas\app`:

- type-check this package: `npx tsc -b packages/hosts/dsh`
- run one test file: `npx vitest run --root packages/hosts/dsh test/<name>.test.ts`
- DSH sources for reference live in `<workspace>\draft-canvas\dsh-runtime\node_modules\@deepseek-ai\` (read only).

References: requirements `REQ-n.m`, design `D§n`, deviations `DV-n`, questions `OQ-n`, adapter contract `AI §n`.

## Phase 0: groundwork

- [x] **T-00 [haiku] Steering update (approved by the owner)**
  - Edit `.kiro/steering/structure.md` (add `hosts/dsh/` and `scripts/dsh-e2e/` to the layout, replace the "no other host packages" rule with "v1 hosts: kiro-crew and dsh"), `.kiro/steering/tech.md` (host-provided modules for DSH: React and `@deepseek-ai/*`, lazy-CJS Client bundle; Kiro writes the tests, scripts and packaging of the DSH host; keep the process and kill-by-PID rules) and `.kiro/steering/product.md` (DSH Web demo is in scope, second Kiroween app).
  - Refs: REQ-15.4. Verify: `Select-String -Path .kiro/steering/structure.md,.kiro/steering/tech.md,.kiro/steering/product.md -Pattern 'hosts/dsh|DSH'` prints a match in all three files.

- [x] **T-01 [haiku] Ignore local outputs**
  - Add `_local/` and `packages/hosts/dsh/lib/` to `.gitignore`.
  - Refs: REQ-15.4, 18.3. Verify: `git check-ignore _local/dsh-e2e/x.png packages/hosts/dsh/lib/client.js` prints both paths.

- [x] **T-02 [haiku] `packages/hosts/dsh/package.json`**
  - Per D§3.5: name, `private`, `type: module`, `main`, `exports` (`.`, `./client`, `./cordis.patch.yml`, `./package.json`), `files`, `engines.dsh` = `0.2.2-rc.5`, `dsh.bundle.patch`, `dsh.client` (`platform: 'web'` and the six `inject` packages), workspace deps on core and ui, peer `react` `^18.2.0`, dev deps, scripts `typecheck`/`build`/`test`.
  - Refs: REQ-1.1–1.4, 1.9. Verify: `node -e "const p=JSON.parse(require('fs').readFileSync('packages/hosts/dsh/package.json','utf8')); if(p.engines.dsh!=='0.2.2-rc.5'||!p.dsh.bundle||p.dsh.client.platform!=='web'||p.dsh.client.inject.length!==6||p.peerDependencies.react!=='^18.2.0'||p.dependencies.react) process.exit(1)"` exits 0.

- [x] **T-03 [haiku] Patch file and Host face**
  - `cordis.patch.yml` with one insert row (`id: draft-canvas`, `name: '@draft-canvas/host-dsh'`); `src/host.ts` exporting `name` and a no-op `apply`.
  - Refs: REQ-1.5, 1.6. Verify: `Select-String -Path packages/hosts/dsh/cordis.patch.yml -Pattern '@draft-canvas/host-dsh'` prints one match.

- [x] **T-04 [haiku] `tsconfig.json`, `vitest.config.ts`, `src/index.ts` stub**
  - `tsconfig.json` as in the Crew package (extends base, DOM libs, `jsx: react-jsx`, `rootDir src`, `outDir dist`, references core and ui); `vitest.config.ts` (jsdom, `include: ['test/**/*.test.{ts,tsx}']`); empty `src/index.ts`.
  - Refs: REQ-1.1. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-05 [haiku] Root wiring without breaking Crew**
  - Add `packages/hosts/dsh` to root `package.json` `workspaces` and root `tsconfig.json` `references`. Do not run `npm install`.
  - Refs: REQ-1.7. Verify: `npx tsc -b packages/hosts/kiro-crew` then `npx tsc -b`, both exit 0.

- [x] **T-06 [haiku] Harness test**
  - `test/harness.test.ts` with one assertion that runs under jsdom.
  - Verify: `npx vitest run --root packages/hosts/dsh test/harness.test.ts`.

- [x] **T-07 [haiku] Lockfile refresh (needs owner approval)**
  - `npm install --registry=https://registry.npmmirror.com` at the root so `package-lock.json` lists the new workspace; report that no new package was downloaded. Everything else in this list works without it (workspace links for core and ui already exist).
  - Refs: REQ-1.7. Verify: `npm ls @draft-canvas/host-dsh` shows the workspace.

## Phase 1: types and pure modules (`packages/hosts/dsh/src`)

- [x] **T-10 [sonnet] Ambient DSH shapes**
  - `src/types/dsh-client.d.ts` per D§3.2: the `SessionReferenceSourceMap` merge with `draftCanvas`, `DshSessionReference`, `DshBinding`, `DshWindow`, `DshChange`, `DshEntry`, `DshSessionFace`, `DshRemoteResult`, `DshInputState`, `DshInputActions`, `DshTabInfo`, `DshTabDefinition`, `DshTheme`, `DshLocale`, `DshCtx`. Re-read each source file named in D§3.2 and keep its comment path.
  - Refs: REQ-1.9, 1.11. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-11 [haiku] Bindings types**
  - `src/bindings.ts` exactly as D§3.3 (`DshSessionWindow`, `DshBindings`, re-exports of the ambient types it uses).
  - Refs: REQ-3, 5, 6. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-12 [sonnet] Fold**
  - `src/fold.ts`: `foldEntries(sessionId, entries): FoldResult` per D§4.3, `USER_SOURCE_KINDS = ['user','retry']`, defensive reads, no exhaustive switch. Export from `src/index.ts`.
  - Refs: REQ-3.4–3.7, 3.11. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-13 [sonnet] Fold tests**
  - `test/fixtures/windows.json` (synthetic windows shaped like `dsh-api-session-controller/lib/types/client/contract/events.d.ts`) and `test/fold.test.ts` (cases in D§7).
  - Verify: `npx vitest run --root packages/hosts/dsh test/fold.test.ts`.

- [x] **T-14 [sonnet] Window changes**
  - `src/window-diff.ts`: `createChangeTracker()` implementing D§4.4 (`append`, `settle-assistant`, `prepend` during paging, `replace`, revision gap, text change, `emitted` set). Pure given a fold function.
  - Refs: REQ-4.1, 4.2, 4.4. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-15 [sonnet] Window change tests**
  - `test/window-diff.test.ts`.
  - Verify: `npx vitest run --root packages/hosts/dsh test/window-diff.test.ts`.

- [x] **T-16 [haiku] Composer plan**
  - `src/composer.ts`: `planComposerInsert(state, text)` per D§4.6.
  - Refs: REQ-6.2–6.4. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-17 [haiku] Composer plan tests**
  - `test/composer.test.ts`: busy phases, empty draft, whitespace-only draft, trailing whitespace trimmed, chips present.
  - Verify: `npx vitest run --root packages/hosts/dsh test/composer.test.ts`.

- [x] **T-18 [haiku] Working-copy storage**
  - `src/storage.ts`: copy of the Crew `LocalStorageWorkingCopies` with prefix `draft-canvas:dsh:v1:wc:`, header comment naming the source file.
  - Refs: REQ-8.1–8.3. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-19 [haiku] Storage tests**
  - `test/storage.test.ts` adapted from `packages/hosts/kiro-crew/test/storage.test.ts`.
  - Verify: `npx vitest run --root packages/hosts/dsh test/storage.test.ts`.

- [x] **T-20 [haiku] Preferences**
  - `src/prefs.ts`: language toggle, text style, dismissed banners under `draft-canvas:dsh:v1:*`, best-effort (pattern of Crew `locale.ts`/`textStyle.ts`).
  - Refs: REQ-8.4. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-21 [haiku] Preferences tests**
  - `test/prefs.test.ts`. Verify: `npx vitest run --root packages/hosts/dsh test/prefs.test.ts`.

- [x] **T-22 [haiku] Locale mapping and copy**
  - `src/locale.ts`: `mapDshLocale`, `OPEN_HINTS`, and the `draftCanvas` copy dictionaries (`en`, `zh`: `tab.title`, `guide.title`, `guide.description`, `header.button`).
  - Refs: REQ-10.2, 10.4. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-23 [haiku] Locale tests**
  - `test/locale.test.ts`: `zh`, `zh-CN`, `zh-Hant` → `zh-CN`; `ja`, `fr`, `en`, `undefined` → `en`; both dictionaries have the same keys.
  - Verify: `npx vitest run --root packages/hosts/dsh test/locale.test.ts`.

- [x] **T-24 [haiku] Theme variables**
  - `src/theme.ts`: `dshCssVariables(scheme)` per D§4.8, using `LIGHT_THEME_VARIABLES`/`DARK_THEME_VARIABLES` from `@draft-canvas/ui`.
  - Refs: REQ-9.2. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-25 [haiku] Theme tests**
  - `test/theme.test.ts`: both schemes, all eleven `--dc-*` keys present, each value is `var(--dsw-alias-…, <fallback>)`.
  - Verify: `npx vitest run --root packages/hosts/dsh test/theme.test.ts`.

- [x] **T-26 [haiku] Errors and diagnostics**
  - `src/errors.ts` (`toHostAdapterError`, REQ-14.1) and `src/diag.ts` (copy of Crew `diag.ts`).
  - Refs: REQ-14.1, 3.11. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-27 [haiku] Error tests**
  - `test/errors.test.ts`: each code in REQ-14.1, unknown code, failure without message.
  - Verify: `npx vitest run --root packages/hosts/dsh test/errors.test.ts`.

## Phase 2: adapter

- [x] **T-30 [sonnet] `DshAdapter`**
  - `src/adapter.ts`: `info`, capabilities (D§4.1), lifecycle (D§4.2) with paged `getHistory`, `getActiveSession`, `subscribe` with listener isolation and microtask emits, `sendNow` (D§4.5), `injectNextTurn` (D§4.6), `openPanel`, `storage`. Export from `src/index.ts`.
  - Refs: REQ-3, 4, 5, 6, 7.1, 14. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-31 [sonnet] Fake bindings and adapter tests**
  - `test/support/fake-bindings.ts` (scriptable window with `append`/`replace`/`prepend` helpers, prompt, composer, openPanel) and `test/adapter.test.ts` (cases in D§7, AI §19 items that apply).
  - Verify: `npx vitest run --root packages/hosts/dsh test/adapter.test.ts`.

- [x] **T-32 [sonnet] Conformance through the DSH fold**
  - `test/conformance.test.ts`: convert `fixtures/conformance/` transcripts to DSH windows, drive core's `DraftSessionController` with `DshAdapter` and fake bindings, compare versions.
  - Verify: `npx vitest run --root packages/hosts/dsh test/conformance.test.ts`.

## Phase 3: Client face

- [x] **T-40 [sonnet] Session and host operations**
  - `src/client/ops.ts`: the only code that touches `DshCtx`: build `DshSessionWindow` from `ctx.sessions.retain(id, { source: 'draftCanvas' })` (`ready`, `eventSource`, `session.loadOlder`), `prompt` via `binding.session.prompt([{type:'text',text}], 'queue')`, a theme face (`getTheme().active.colorScheme` + `ctx.on('theme/change')`), a locale face (`getSnapshot().active` + `subscribe`), `safeOpen` (`openTabIn` wrapped in try/catch with `diag`), and `bindOwnCopy` (`locale.register` for `en` and `zh`, `bind('draftCanvas')`).
  - Refs: DV-1, DV-2, DV-4, DV-5, DV-6; REQ-2.3, 2.4, 3.2, 5.1, 9.1, 10.1, 10.4. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-41 [sonnet] Operations tests**
  - `test/ops.test.ts` with a fake `DshCtx`: retain/release counts, `ready` rejection, `prompt` arguments, theme and locale subscriptions, `openTabIn` failure swallowed.
  - Verify: `npx vitest run --root packages/hosts/dsh test/ops.test.ts`.

- [x] **T-42 [sonnet] Tab body**
  - `src/client/body.tsx`: module-scope `DraftCanvasTabBody` and `InputBridge` per D§3.3, D§4.6; builds bindings through a latest-props ref; creates the adapter in an effect keyed on `sessionId` and disposes it in the cleanup; passes `active = useTabInfo().tab.visible`, `locale`, `cssVariables`, prefs, `openHint`, `diagnostics` to `DraftCanvasPanel`.
  - Refs: REQ-2.6, 3.1, 6.1, 9, 10, 11. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-43 [sonnet] Tab body tests**
  - `test/body.test.tsx`: render with fake slot props and a fake face; check panel props, one adapter per `sessionId`, release on unmount, `InputBridge` keeps the latest input state.
  - Verify: `npx vitest run --root packages/hosts/dsh test/body.test.tsx`.

- [x] **T-44 [haiku] Header button**
  - `src/client/header-action.tsx`: module-scope button labelled with the injected `label`, calling the injected `open()`.
  - Refs: REQ-2.3. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-45 [sonnet] Client face `apply`**
  - `src/client/index.ts` per D§3.4: `inject` list, `bindOwnCopy`, tab type with `guide` array and `keepMounted`, body in `sidebar.right.pane.tab`, header action, `faceFor` cache per `sessionId`.
  - Refs: REQ-2.1–2.5. Verify: `npx tsc -b packages/hosts/dsh`.

- [x] **T-46 [sonnet] Client `apply` tests**
  - `test/client-apply.test.ts` with a fake `DshCtx` that records registrations.
  - Verify: `npx vitest run --root packages/hosts/dsh test/client-apply.test.ts`.

## Phase 4: skill and packaging

- [x] **T-50 [haiku] Skill**
  - `packages/hosts/dsh/skill/draft-fence/SKILL.md` per D§4.10.
  - Refs: REQ-13.1–13.4. Verify: `node -e "const t=require('fs').readFileSync('packages/hosts/dsh/skill/draft-fence/SKILL.md','utf8'); if(!t.startsWith('---\nname: draft-fence')||t.includes('side-panel + menu')||!t.includes('skills/draft-fence')) process.exit(1)"` exits 0.

- [x] **T-51 [sonnet] Packaging script**
  - `scripts/package-dsh.mjs` per D§4.11 (two esbuild passes, banner/footer wrapper, checks, `dist/dsh-plugin/`, tarball); add root script `package:dsh`. Do not change `scripts/package-crew.mjs`.
  - Refs: REQ-12.1–12.5. Verify: `node scripts/package-dsh.mjs` exits 0 and prints the bundled-package list without `react`.

- [x] **T-52 [sonnet] Bundle self-check**
  - `scripts/check-dsh-bundle.mjs`: reads `dist/dsh-plugin/lib/client.js` and its manifest and asserts the wrapper's first line, the closing text, that every `require("…")` is one of `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, and the manifest fields of REQ-12.4. Evaluates the bundle once in a `vm` sandbox with a fake `window.__ModuleLoader__` and a fake `require` to confirm it registers id `@draft-canvas/host-dsh` and exports `apply` and `inject`.
  - Verify: `node scripts/check-dsh-bundle.mjs` exits 0.

- [x] **T-53 [haiku] Skill install helper**
  - `scripts/install-dsh-skill.mjs` (dry run by default, `--write` to copy, honours `DSH_HOME`, refuses to overwrite a different file without `--force`).
  - Refs: REQ-13.3. Verify: `$env:DSH_HOME="$PWD\_local\skill-test"; node scripts/install-dsh-skill.mjs` prints the target path and writes nothing.

- [x] **T-54 [haiku] NOTICE line**
  - Add the D§9 sentence (DSH packages and React are host-provided and not redistributed).
  - Verify: `Select-String -Path NOTICE -Pattern 'DeepSeek Harness'` prints a match.

- [x] **T-55 [haiku] Licence check for the DSH bundle**
  - Extend `scripts/check-licenses.mjs` to read the DSH metafile (written by T-51) and to fail on any `@deepseek-ai/*` or React input.
  - Refs: REQ-12.3. Verify: `node scripts/check-licenses.mjs` exits 0.

## Phase 5: documentation

- [x] **T-60 [haiku] `docs/hosts/dsh.md`**
  - Install by overlay, opening the tab, the API facts with installed-package paths (copy D§0 and D§0.3), status of OQ-14 to OQ-16 (open until the device run), fidelity "unverified" until T-79.
  - Refs: REQ-17.1. Verify: `Select-String -Path docs/hosts/dsh.md -Pattern 'OQ-14|unverified'` prints matches.

- [x] **T-61 [haiku] README section**
  - "DeepSeek Harness (preview)": install by overlay, open the tab, skill install, verified behaviour only.
  - Refs: REQ-17.2, 7.4. Verify: `Select-String -Path README.md -Pattern 'DeepSeek Harness'` prints a match.

- [x] **T-62 [haiku] ADAPTER_INTERFACE §17 pointer**
  - Replace the speculative DSH bullet's API names with a pointer to `docs/hosts/dsh.md` (informational section; no type change).
  - Refs: REQ-17.3. Verify: `Select-String -Path docs/ADAPTER_INTERFACE.md -Pattern 'docs/hosts/dsh.md'` prints a match.

## Phase 6: isolated device run (headless, no API key)

Every task here follows REQ-18: `DSH_HOME` = the isolated home, `--no-open --port <free port>`, scrubbed environment, headless Chrome, screenshots under `_local/dsh-e2e/`, stop by PID. None needs a key.

- [x] **T-70 [haiku] Build the package**
  - Run `node scripts/package-dsh.mjs`; record file list and sizes in `_local/dsh-e2e/build.txt`.
  - Verify: `node scripts/check-dsh-bundle.mjs` exits 0 and `dist/draft-canvas-dsh-0.1.0.tgz` exists.

- [x] **T-71 [haiku] Add `playwright-core` (needs owner approval)**
  - `npm install -D playwright-core --registry=https://registry.npmmirror.com` at the root; no browser download (the harness uses system Chrome). Add its Apache-2.0 dev-only line to `NOTICE`.
  - Refs: REQ-18.6. Verify: `node -e "require('playwright-core')"` exits 0 and `Select-String -Path NOTICE -Pattern 'playwright-core'` prints a match.

- [x] **T-72 [sonnet] Harness core**
  - `scripts/dsh-e2e/env.mjs`: create `dsh-home` and `dsh-home\userprofile` if absent; build the child environment (copy, set `DSH_HOME`, `USERPROFILE`, `HOME`, delete every name matching `/API_KEY|TOKEN|SECRET/i`); pick a free port by listening on port 0 and closing; spawn the DSH CLI once, record the PID, parse the `dsh web:` URL from stdout into memory only; stop by PID (`taskkill /PID <pid> /T /F`) and check the port is closed; write logs to `_local/dsh-e2e/server.log`. `--self-test` runs everything except the spawn.
  - Refs: REQ-18.1–18.5, 18.7. Verify: `node scripts/dsh-e2e/env.mjs --self-test` exits 0 and prints the scrubbed variable names (not values).

- [x] **T-73 [sonnet] Compose check without booting (OQ-14, part 1)**
  - `scripts/dsh-e2e/compose.mjs`: write `dsh-home\overlay.yml` naming the absolute path of `dist/dsh-plugin`, run `dsh --profile web --dump-config --patch <overlay>` with the isolated environment and no server, and assert the output contains a layer with `@draft-canvas/host-dsh` and `dist/dsh-plugin`. If the profile cannot be composed without pnpm, record the message in `docs/hosts/dsh.md` and stop.
  - Refs: REQ-16.1, OQ-14. Verify: `node scripts/dsh-e2e/compose.mjs` exits 0 and writes `_local/dsh-e2e/compose.txt`.

- [x] **T-74 [sonnet] Seed script (OQ-16, part 1)**
  - `scripts/dsh-e2e/seed-session.mjs` per D§5.2 Plan A: build the Session `dc-seed-1` with the installed `@deepseek-ai/dsh-session` (`Session.create` + `append`), encode with `@deepseek-ai/dsh-session-format-catalog`, write `session.v4.jsonl` into `dsh-home\sessions\…`. `--check` re-reads the file with a strict current-format restore and prints message count and the draft id; it starts no server. Time-boxed to this task; if `--check` cannot pass, write the finding to `_local/dsh-e2e/seed-failed.txt` and mark Plan B in `docs/hosts/dsh.md`.
  - Refs: REQ-16.2, D§5.2. Verify: `node scripts/dsh-e2e/seed-session.mjs --check` exits 0.

- [x] **T-75 [sonnet] Boot and load check (OQ-14, part 2)**
  - `scripts/dsh-e2e/run-load.mjs`: start DSH with the overlay, open the tokenized URL in headless Chrome, wait for the shell, evaluate `window.__DSH_BOOT__.entries.map(e => e.id)`, collect console errors, screenshot `01-home.png`, stop by PID.
  - Refs: REQ-16.1. Verify: `node scripts/dsh-e2e/run-load.mjs` exits 0; `_local/dsh-e2e/result.json` has `entryPresent: true` and `consoleErrors: []` for our module.

- [x] **T-76 [sonnet] Entry points and read (OQ-16, part 2)**
  - `scripts/dsh-e2e/run-read.mjs`: open the seeded Session; assert the "Draft Canvas" header button, open the tab (button, then separately the guide entry), assert the panel shows `autumn-note` version 1 with the seeded body; screenshots `02-header.png`, `03-guide.png`, `04-panel-v1.png`.
  - Refs: REQ-16.1, 16.2. Verify: `node scripts/dsh-e2e/run-read.mjs` exits 0; `result.json` has `draftShown: true`.

- [x] **T-77 [sonnet] Edit and queued send (OQ-15)**
  - `scripts/dsh-e2e/run-send.mjs`: edit one line in the panel, click "Send to the agent", wait up to 15 s, record outcome A (new durable user message with a `draft-changelog` fence, panel status "sent") or B (panel notice from a `RemoteFailure`, with its code); screenshot `05-edited.png`, `06-sent.png`. A model failure after the user message is expected and is not a test failure.
  - Refs: REQ-5, REQ-16.3. Verify: `node scripts/dsh-e2e/run-send.mjs` exits 0; `result.json` has `sendOutcome` `A` or `B`.

- [x] **T-78 [sonnet] Composer path**
  - `scripts/dsh-e2e/run-composer.mjs`: with a fresh edit and some text typed in the composer, click "Add changes to my message"; read the composer text; assert it is the typed text, one blank line, then the fence, and that nothing was submitted; repeat with the composer empty; screenshot `07-composer.png`.
  - Refs: REQ-6, REQ-16.4. Verify: `node scripts/dsh-e2e/run-composer.mjs` exits 0; `result.json` has `composerOk: true`.

- [x] **T-79 [sonnet] Reload test (AI §8.1)**
  - `scripts/dsh-e2e/run-reload.mjs`: for the queued-prompt path (outcome A of T-77) and for the composer path (submit the composer, then reload): reload the page, reopen the Session and the tab, and check that the stored user message still contains the fence verbatim, both through the panel's sent status and through the session file (`zlib.zstdDecompressSync` when compressed); screenshot `08-reloaded.png`. Record "step 3 not run (no key)". If T-77 gave outcome B, record "not reachable without a key" and stop.
  - Refs: REQ-7.2. Verify: `node scripts/dsh-e2e/run-reload.mjs` exits 0; `result.json` has `reload` entries for each path.

- [x] **T-80 [haiku] Apply the reload result**
  - If T-79 shows the stored message contains the fence verbatim, switch `injectNextTurn` to `'persisted'` and `canRewritePersistedUserMessage: true` in `src/adapter.ts` and update its tests; otherwise leave them. Update `docs/hosts/dsh.md` (result table with DSH version, date, step 3 "not run") and the README wording.
  - Refs: REQ-7.3, 7.4. Verify: `npx tsc -b packages/hosts/dsh` and `npx vitest run --root packages/hosts/dsh test/adapter.test.ts`.

- [x] **T-81 [haiku] Record open questions**
  - Update `docs/hosts/dsh.md` with the answers to OQ-14, OQ-15 and OQ-16 from `result.json` and the files under `_local/dsh-e2e/`.
  - Refs: REQ-17.1. Verify: `Select-String -Path docs/hosts/dsh.md -Pattern 'OQ-1[456]'` prints three answered lines.

- [ ] **T-90 [sonnet] Optional live round trip [PAID - needs user approval]**
  - Only if the owner supplies a throwaway DeepSeek API key for one run: pass it through the child environment of one harness run (never write it to disk), ask the agent to revise the draft after a changelog, and check that the reply's new `draft` fence appears as version 2. Skip otherwise; no required task depends on it.
  - Refs: REQ-16.5. Verify: `result.json` has `version2: true`, or the task is recorded as skipped.
