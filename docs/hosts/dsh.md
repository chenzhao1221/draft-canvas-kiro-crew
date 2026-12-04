# Draft Canvas on DeepSeek Harness Web (dsh)

Status: developer preview. The host package is `packages/hosts/dsh` (npm name `@draft-canvas/host-dsh`), version 0.1.3. It supports DSH / DeepSeek Harness **0.2.2 and newer** and does **not** pin `engines.dsh`; the device tests below ran on 0.2.2-rc.5.

**Fidelity: persisted.** On DSH 0.2.2-rc.5, a changelog sent from the panel is stored in the persisted user message, and the chat shows it again after a reload. The result and its limits are in section 5. The model's reply to an edit was not run, because no model key was available.

## 1. Install on Desktop (recommended)

Requires DSH / DeepSeek Harness 0.2.2 or newer. The installer reads the runtime version, warns below 0.2.2 **and continues**, and never refuses a package because the runtime is not an exact release candidate.

1. Download `draft-canvas-dsh-0.1.3-desktop.tgz` from the [0.1.3 release](https://github.com/chenzhao1221/draft-canvas-kiro-crew/releases/tag/dsh-0.1.3), or pass its URL to the script.
2. Quit DeepSeek Harness completely, then run:

   ```powershell
   node scripts/install-dsh.mjs --tgz https://github.com/chenzhao1221/draft-canvas-kiro-crew/releases/download/dsh-0.1.3/draft-canvas-dsh-0.1.3-desktop.tgz
   ```

   The script finds the Desktop's `dsh.cmd` (environment override, common install roots, then fixed drives; no drive letter is hard-coded), checks that the app is closed, runs `dsh plugin --profile desktop add <tgz> --offline`, and installs every skill under `packages/hosts/dsh/skill` (today: `draft-fence`). It does not write an overlay and does not ask for an absolute `dsh.cmd` path.
3. Reopen the app and open a Session; click **Draft Canvas** in the Session header.

No npm package is published for this host. If `plugin add` ever rejects the package's `engines.dsh`, the installer rebuilds the tarball with the detected runtime version and retries once; the shipped package has no such pin, so this is a fallback only.

## 1.1 Install the Web build by overlay

DSH is not installed through `dsh plugin add` on the development machine, because `dsh plugin` forwards to pnpm and pnpm is not installed. The local install uses a `--patch` overlay that names the compiled entry file.

1. Build the package. This writes `dist/dsh-plugin/` (the unpacked folder) and `dist/draft-canvas-dsh-0.1.0.tgz` (a tarball for a later `dsh plugin add`):

   ```powershell
   node scripts/package-dsh.mjs
   node scripts/check-dsh-bundle.mjs
   ```

2. Create an overlay file, for example `<dsh home>\overlay.yml`, whose row names the absolute path of the compiled entry file `dist\dsh-plugin\lib\index.js`:

   ```yaml
   - insert: [{ id: draft-canvas, name: 'C:\path\to\app\dist\dsh-plugin\lib\index.js' }]
   ```

   A row that names the folder fails with `ERR_UNSUPPORTED_DIR_IMPORT`. Naming the entry file attaches the Client half of the plugin (OQ-14, section 4).

3. Start the Web profile with the overlay. Use a free port and an explicit DSH home:

   ```powershell
   $env:DSH_HOME = '<dsh home>'
   node <dsh-runtime>\node_modules\@deepseek-ai\dsh\lib\bin.js --profile web --patch <dsh home>\overlay.yml --no-open --port <free port>
   ```

   `--no-open` stops DSH from opening a browser. Open the printed `dsh web:` URL yourself.

4. Install the DSH skill (optional, for the agent's `draft` fence format). The dry run prints the target and writes nothing:

   ```powershell
   node scripts/install-dsh-skill.mjs
   node scripts/install-dsh-skill.mjs --write
   ```

   The skill is written to `<DSH_HOME or ~/.dsh>\skills\draft-fence\SKILL.md`.

## 1.2 Build the Desktop artifact

The Desktop runs the Web client platform in Electron, so `dsh.client.platform` stays `web`. The artifact does not carry `engines.dsh`: DSH's preflight (`evaluatePluginCompatibility`) only gates a plugin when it declares `engines.dsh` or `@deepseek-ai/dsh*` peer dependencies, so this host installs on any DSH at or above the supported 0.2.2 line.

```powershell
npm run package:dsh:desktop     # node scripts/package-dsh.mjs --desktop
npm run check:dsh:desktop       # node scripts/check-dsh-bundle.mjs --desktop
```

Output (separate from the Web files): `dist/dsh-plugin-desktop/` and `dist/draft-canvas-dsh-0.1.3-desktop.tgz`. Both come from the same sources. The packaged manifest has no `engines.dsh`; the panel reports `0.2.2` as the minimum DSH version it was written against.

Compatibility with rc.5 was checked by reading the installed files only: the Client packages this host uses (`dsh-api-session-controller`, `dsh-client-ui-sidebar-right`, `dsh-client-ui-conversation`, `dsh-client-ui-session`, `dsh-client-ui-theme`, `dsh-client-locale`, `dsh-client-modules`, `dsh-web-app`, `dsh-web-frontend`) have the same code in rc.3 and rc.5, apart from CSS-module class hashes and the build commit id. The rc.3 changes that remain are in web search routing and are not used here.

Install it with `node scripts/install-dsh.mjs` (section 1). By hand, the equivalent is:

```powershell
& '<app>\resources\runtime\cli\bin\dsh.cmd' plugin --profile desktop add '<path>\draft-canvas-dsh-0.1.3-desktop.tgz' --offline
```

For an isolated test, set `DSH_HOME` and use a separate Electron data folder so the main profile is not changed. A brand-new `DSH_HOME` has no Desktop profile and DSH asks you to open the app once first.

Status of the earlier 0.1.2 artifact, verified 2026-11-25 on the official Windows Desktop 0.2.2-rc.3 with an isolated `DSH_HOME` and Electron data:

- `plugin --profile desktop add <tarball> --offline` exited 0 and registered `@draft-canvas/host-dsh`.
- In the `dsh-app://app/` window, the header button opened the panel, and the seeded `autumn-note` version 1 was shown.
- An unsent edit was saved and restored after a page reload. There were no page errors.
- The test instance was closed. The main app kept running.

The current 0.1.3 artifact passed `package:dsh:desktop` and `check:dsh:desktop`. It was **not** installed into the owner's main profile, and a fresh isolated `DSH_HOME` cannot run `plugin --profile desktop` until the app has opened once, so this release did not run the 0.1.3 `plugin add` on a device.

Not covered on Desktop: model replies, and whether a sent changelog persists. The persistence result in section 5 is for DSH Web 0.2.2-rc.5 only.

## 2. Open the tab

The panel is a right-Sidebar tab of kind `draft-canvas`. It appears in two places, both for the Session that is on screen:

- the Session header, as a Draft Canvas button;
- the Sidebar guide, as an entry in the right Sidebar.

The device read check (T-76, `read.checks` in `_local/dsh-e2e/result.json`) found both entries and recorded that each one opens the panel. Section 5 lists the panel actions the run did and did not perform.

## 3. DSH API facts used

The facts below come from the installed runtime, not from the DSH docs. The base folder for every path is `<workspace>\draft-canvas\dsh-runtime\node_modules\@deepseek-ai\`. Paths are written `<package>/<file>:<line>`. The DSH docs snapshot is at commit 4b399c3 and was checked only where it is cited.

Where the docs snapshot and the installed code differ, the installed code wins. The device tests below ran on 0.2.2-rc.5; the package itself supports 0.2.2 and newer.

| # | Brief said | DSH 0.2.2-rc.5 really has | Evidence | What the host does |
|---|---|---|---|---|
| DV-1 | `ctx.sessions.retain()` gives a `SessionEvent` stream | `retain(target, { source, signal? })` returns a `SessionReference` with `ready: Promise<SessionBinding>` and `release()`. History is an observable window: `binding.eventSource` is an `ObservableSnapshot<SessionEventWindow>` with `entries`, `hasMore`, `revision` and the last `change`. Older history is paged with `binding.session.loadOlder()`. | `dsh-api-session-controller/lib/types/client/contract/sessions.d.ts:22-27,52`; `…/contract/events.d.ts:41,56,63`; `…/sessions/service.d.ts:88`; `…/contract/session.d.ts:140` | The adapter retains the Session, awaits `ready`, subscribes to the window and folds `event` entries into messages. |
| DV-2 | `session.prompt({ mode: 'queue' })` | `binding.session.prompt(content, mode, signal?, requestId?)` with positional arguments. Text content is `[{ type: 'text', text }]`. A failure is a value (`{ ok: false, error }`), not a throw. | `dsh-api-session-controller/lib/types/client/contract/session.d.ts:93`; `src/types.ts:80`; `src/client/sessions/session.ts:270-310` | "Send to the agent" calls `prompt([...], 'queue')` and maps the result. |
| DV-3 | `ctx.conversation.input` with `setDraft` and `insertText` | No `ctx.conversation` exists. The composer is delivered to Session-scope slot components as `useInput` and `inputActions`. `setDraft(text)` replaces the whole draft with plain text. `captureInsertion()` and `insertText(text, span)` insert at the caret and return `false` if the draft changed or is locked. | `dsh-client-ui-conversation/src/client/contract/input.ts:195,264-300,306`; `…/contract/slots.ts:395-402`; `…/apply.ts:317-333`; `…/input/facade.ts:150-160` | `setDraft` is the main path. `insertText` is the fallback when reference chips are present. |
| DV-4 | Theme from `ctx.theme` | Real, with one difference: no subscribe method. `ctx.theme.getTheme()` returns the snapshot. Changes arrive as the Cordis event `theme/change`. | `dsh-client-ui-theme/lib/types/client/index.d.ts:52,104,113,152` | The face re-reads the theme on `theme/change`. |
| DV-5 | Language from `ctx.locale` | Real. `ctx.locale.getSnapshot()` returns `{ active, locales, revision }` and `subscribe(fn)` exists. Chinese is `zh`, not `zh-CN`. | `dsh-client-locale/lib/types/client/index.d.ts:136,144,209,226`; `src/locale-settings.ts:15` | `zh` and `zh-*` map to `zh-CN`. Everything else maps to `en`. |
| DV-6 | `sidebarRight.openTab` | `ctx.sidebarRight` has `openTab(kind, options?)` for the on-screen Session and `openTabIn(sessionId, kind, options?)` for a named Session. A tab type needs two registrations with one `id`: the definition in `ctx.sidebarRightTabs` and the body in slot `sidebar.right.pane.tab`. The definition's `guide` is an array. | `dsh-client-ui-sidebar-right/src/client/service.ts:390,416`; `…/tab-registry.ts:62,94`; `…/contract/slots.ts:59`; `lib/types/client/index.d.ts:23`; `dsh-client-ui-sidebar-terminal/src/client/index.ts:107` | The host uses `openTabIn`, so the tab opens for the Session of the header button. |
| DV-7 | Dual-face plugin with React as a peer | Confirmed. The Client file is a lazy-CJS script `window.__ModuleLoader__.load({ id, factory: require => {…} })`. React is reached through the page's platform module table. DSH ships React 18.3.1. | `dsh-client-ui-sidebar-browser/lib/client.js:2`; `dsh-client-modules/README.md:53-55,75`; `dsh-web-frontend/dist/assets/index-Ciz7DZxv.js` (minified; contains `version:"18.3.1"` and the module table) | The Client face is built by esbuild with `format: 'cjs'` and the DSH wrapper as banner and footer. Peer `react` is `^18.2.0`. |
| DV-8 | `engines.dsh` pinned | When present it decides alone. `workspace:` is invalid there. When absent, only `@deepseek-ai/dsh*` peer dependencies are checked. | DSH docs `upgrade-guide/v0.2.1-alpha.3/plugin-engines-dsh/guide.md:12,18-19`; installed `dsh-app-boot/src/plugin-compatibility.ts` | The manifest has **no** `engines.dsh`; that keeps the plugin installable on 0.2.2 and newer instead of one exact candidate. |
| DV-9 | Skill at `~/.dsh/skills/draft-fence` | Confirmed. The user root is `<dshHome>/skills`, where `dshHome` is `$DSH_HOME` or `~/.dsh`. Each skill is a `<name>/SKILL.md` bundle with a kebab-case name. | DSH docs `subsystems/skills.md:73,85`; `config-catalog.md:3836` | `scripts/install-dsh-skill.mjs` honours `DSH_HOME`. |
| DV-10 | Local install via `dsh plugin add` | `dsh plugin` forwards to pnpm, and pnpm is not installed on the development machine. The documented local alternative is a `--patch` overlay. | `dsh/src/args.ts:99,170`; DSH docs `user/develop/basic/publish.md:79` | Install by overlay (section 1). A tarball is still built. |
| DV-11 | `retain(target, { source, facets: { conversation: true }, connection })` | The installed version has no `facets` or `connection` options. `SessionRetainOptions` is `{ source, signal? }`. The docs snapshot describes options the pinned version does not have. | DSH docs `upgrade-guide/v0.2.2-rc.3/session-retain-conversation-facet/guide.md:12-14`; `dsh-api-session-controller/lib/types/client/contract/sessions.d.ts:29-34`; no `facets` string in the controller, conversation or sidebar sources | The host calls `retain(id, { source: 'draftCanvas' })` only. |

### 3.1 Resolved questions (from the installed code)

| Id | Question | Answer and evidence |
|---|---|---|
| OQ-1 | How to read history and changes | `ctx.sessions.retain(id, { source })`, then `reference.ready`, then `binding.eventSource`. The window has `getSnapshot()` and `subscribe(listener)`. Listeners run synchronously per accepted change. `dsh-api-session-controller/lib/types/client/contract/events.d.ts:41-66,76-95`; `…/sessions.d.ts:22-27,52`; `…/service.d.ts:88`. |
| OQ-2 | Paging and full history | `binding.session.loadOlder(options?)` adds at least 50 messages, up to a cap of 500. `hasMore === false` means the history is complete. `…/contract/session.d.ts:140`; `…/snapshot.d.ts:69`; `src/client/sessions/session.ts:54`. |
| OQ-3 | Client prompt call | `binding.session.prompt([{ type: 'text', text }], 'queue', signal?, requestId?)` returns `RemoteResult<{ accepted: true }>`. The receipt has no `messageId`. `session.ts:270-290`; `src/types.ts:80-90`. |
| OQ-4 | Composer set and insert | `InputActions.setDraft(text)`, `captureInsertion()` and `insertText(text, span)`. State comes from `useInput(selector)`. `insertText` returns `false` when the phase is frozen or the span is stale. `setDraft` has no such guard, so the host checks `phase === 'plain'` itself. `dsh-client-ui-conversation/src/client/contract/input.ts:195,264-330`; `…/contract/slots.ts:395-402`; `…/input/facade.ts:150-155`. |
| OQ-5 | Lazy-CJS registration and React | Wrapper text copied from `dsh-client-ui-sidebar-browser/lib/client.js:2`. The platform table keys are `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `@deepseek-ai/cordis`, `zod`, `@tanstack/react-virtual`, `@deepseek-ai/dsh-client-store`, `@deepseek-ai/dsh-client-ui-slots`, `@deepseek-ai/dsh-client-ui-primitives` and `@deepseek-ai/dsh-client-ui-dockkit` (`dsh-web-frontend/dist/assets/index-Ciz7DZxv.js`). `react/jsx-dev-runtime` is not in the table. `dsh-client-modules/src/client/manifest.ts:173-191`. |
| OQ-6 | React version | 18.3.1. The host uses only hooks available in React 18. |
| OQ-7 | Theme tokens | Dark mode is `body[data-ds-dark-theme]`. Alias tokens are defined on `body` in `dsh-client-ui-theme/src/styles/design-platform.css`. |
| OQ-8 | Language | See DV-5. The active id is read with `getSnapshot().active`. |
| OQ-9 | Live-chunk shape | Live chunks are `assistant/live-chunk` events carrying an `attemptId`, not the final message id. Streaming stays off in v1. `dsh-api-session-controller/lib/types/client/contract/events.d.ts:6-15`; `dsh-llm/src/types.ts:498`. |
| OQ-10 | `source.kind` of sent prompts | A prompt from the client has source `{ kind: 'user', rpcId, … }`. A retry has `kind: 'retry'`. The host treats both as user messages. `dsh-api-session-controller/src/types.ts:400-402`. |
| OQ-11 | Body props of the tab | The tab body is Session-scoped (`dsh-client-ui-sidebar-right/src/client/contract/slots.ts:59-64`). It receives `sessionId`, `useSession`, `useProjection`, `useConversation`, `useInput`, `inputActions`, `useTabInfo` and `t`. `dsh-client-ui-sidebar-browser/src/client/view/BrowserBody.tsx:35-43`. |
| OQ-12 | Test machine | DSH 0.2.2-rc.5 with Node `>=24.9.0` (`dsh/package.json:184`). The CLI is `dsh-runtime/node_modules/@deepseek-ai/dsh/lib/bin.js`. pnpm is absent. Playwright is absent, so `playwright-core` needs the owner's approval (REQ-18.6). The Web launch is `dsh --profile web --no-open --port N` (`dsh-web-app/README.md:40,53`). |
| OQ-13 | Size caps | DSH sets no prompt or composer cap. The only body cap is 300 MiB (`dsh-client-connection/src/http-bridge.ts:15`). The host sets no `maxInjectBytes` or `maxSendBytes`. |

## 4. Open runtime questions

These questions can be answered only by running DSH. Each has a default that the host uses until the device run checks it. The Answer column records tested answers for DSH 0.2.2-rc.5. The Default column keeps the previous assumptions as historical context.

| Id | Question | Default until checked | Checked by | Answer |
|---|---|---|---|---|
| OQ-14 | Does a `--patch` overlay row whose name is the absolute path of the unpacked plugin folder attach the Client half? DSH docs say the client scan takes the nearest package manifest (`client-modules.md:96`), but also say only a row whose specifier is the bare package name carries a half (`cookbook/adding-a-settings-card.md:58`). | Assumed yes. If not, the overlay uses the bare name and the folder is copied to where Node resolves it. | T-73, T-75 | No for the unpacked folder: a row naming it fails with `ERR_UNSUPPORTED_DIR_IMPORT`. The compiled entry file `dist\dsh-plugin\lib\index.js` works: it attaches the Client half and loads. |
| OQ-15 | Does a prompt sent with no model credentials reach a durable `user/message`, or is it refused before it is admitted? | Assumed: the user message is written and the turn then fails. Both outcomes are accepted by REQ-16.3. | T-77 | Outcome A: the durable user message is written before the turn fails for the missing credential. |
| OQ-16 | Does the Web profile list and open a Session whose log was written by the seed script into `<dsh home>\sessions`? | Assumed yes (`dsh-base/cordis.patch.yml:141`; `dsh-session-persistence-jsonl/README.md:55-72`). | T-74, T-76 | Yes, in the installed zstd configuration: the Web profile lists and opens the seeded Session from `session.v4.jsonl.zstd`. An uncompressed `session.v4.jsonl` seed was rejected. |

Status: all three are answered by the device run on DSH 0.2.2-rc.5. The evidence is in `_local/dsh-e2e/` (run logs and `result.json`).

## 5. Reload test result

Run: `node scripts/dsh-e2e/run-reload.mjs` (T-79). Exit code 0. Artifact: `_local/dsh-e2e/result.json`, `reloadAt` 2026-11-24T17:51:45.273Z (2026-11-25 01:51 UTC+8).

- DSH version: `@deepseek-ai/dsh` 0.2.2-rc.5, checked against the package manifest beside the `bin.js` that was launched.
- Step 3 (the model's reply to an edit): not run. No model key.
- Fidelity: `persisted`. Two paths were run:
  - queued send (outcome A of T-77), submitted with the DSH send button;
  - composer send, after staging through `controller.stage()` and submitting with the DSH composer "Send message" button.
  Both saved a `draft-changelog` fence containing the edit in the user message. The stored text measured the same before the reload and after the DSH process stopped.
- Chat: the fence is shown after an ordinary reload and after localStorage is cleared.
- Panel: after an ordinary reload it still shows "Sent, waiting for a new version". After localStorage is cleared that local status is gone.
- Not performed in the run: the panel's "Add changes to my message" button was not present, so composer staging used `controller.stage()`. The panel button was not clicked, and generated text was not compared byte for byte with the stored text.
