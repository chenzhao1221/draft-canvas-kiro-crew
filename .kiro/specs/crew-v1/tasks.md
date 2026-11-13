# Tasks: Draft Canvas Crew v1

Ordered. Every task is tagged:

- **[kiro]**: done in Kiro (Sonnet by default, Haiku for small mechanical edits). Core, Crew adapter, panel UI, skill, steering/hook reminders, `docs/ADAPTER_INTERFACE.md` sync, README, `docs/FENCE_SPEC.md`, NOTICE expansion. Kiro tasks never include the test harness, tests, headless scripts or packaging.
- **[workbuddy]**: done by WorkBuddy, needs the owner's approval to start. Test harness and tests, headless scripts, packaging, conformance fixtures, licence check.

Rules for every task: follow `.kiro/steering/*.md`; no package installs without the owner's approval (mirror `https://registry.npmmirror.com`); no `git commit` / `git push` by the agent; do not start servers or open windows unless the task says so.

Testing rules for every [workbuddy] task: run headless or in a hidden window; close only PIDs the tester started; never kill processes by image name; do not touch Ollama, llama-server or any already-running process; do not open extra Kiro Crew windows.

References: requirements `REQ-n.m`, design `D§n`, adapter contract `AI §n`.

## Phase 0: groundwork

- [x] **T-01 [kiro] Agent hook: adapter doc sync reminder**
  - Create one Kiro hook in `.kiro/hooks/` that fires when files under `packages/core/src/adapter/` are saved and runs a command-only script (`.kiro/hooks/remind-adapter-doc.mjs`) that prints a reminder to update `docs/ADAPTER_INTERFACE.md` in the same change. It never injects a prompt; no hook runs tests or packaging.
  - Refs: REQ-18.6. Done when: the hook file exists and names only that path pattern.

- [x] **T-02 [kiro] Write `docs/FENCE_SPEC.md`**
  - Restate AI §10–12 for model and user readers: three fences, attributes, fence-length rule, SEARCH/REPLACE rules (unique match, cumulative, last wins, marker conflict), selection coordinates, worked examples (copy from AI). Link back to AI as normative.
  - Refs: REQ-22.2. Done when: every rule matches AI §10–12 word for word in meaning.

- [x] **T-03 [kiro] Workspace manifests (no install)**
  - Root `package.json` (private, npm workspaces: `packages/core`, `packages/ui`, `packages/hosts/kiro-crew`, `"license": "Apache-2.0"`), `tsconfig.base.json` (strict, ES2022, `moduleResolution: bundler`), one `package.json` + `tsconfig.json` per package.
  - Dependencies: core → `diff`; ui → `@codemirror/state`, `@codemirror/view`, `@codemirror/commands`, `@codemirror/lang-markdown`, `@codemirror/merge`, optional `markdown-it`, peer `react`; kiro-crew → workspace deps, peer `react`, `react-dom`, `lucide-react`. Dev: `typescript`, `@types/react`, `@types/diff`. Never `@kirocrew/app-sdk`; add a local `src/types/kirocrew-app-sdk.d.ts` ambient declaration for the hooks used (D§7.2).
  - Only a `typecheck` script (`tsc -b`). No bundler, test or package scripts (those are WorkBuddy's).
  - Refs: REQ-15.4, REQ-18.1, REQ-20.4. Done when: files exist; nothing installed.
  - Done by WorkBuddy (471d93e). The monorepo config landed in the T-04 commit.

- [x] **T-04 [workbuddy] Install dependencies (after owner approval)**
  - `npm install --registry=https://registry.npmmirror.com` at the root; report installed versions and licences; `npm run typecheck` on the empty packages.
  - Done when: lockfile created (left for the owner to commit) and versions reported.
  - Done by WorkBuddy (471d93e).

- [x] **T-05 [kiro] Expand `NOTICE`**
  - Using T-04's report: one entry per third-party component (name, version range, licence, URL, what is used). Aider marker format, Continue.dev and Open Canvas as format/UX references without code. Host-provided packages listed as not redistributed.
  - Refs: REQ-20.2, REQ-20.3. Done when: every runtime dependency in the manifests has an entry.

- [x] **T-06 [workbuddy] Test harness**
  - Headless runner for TypeScript packages (for example Vitest in node environment for core, jsdom for ui), `test` script per package, no browser windows. Fixture folder `fixtures/conformance/`.
  - Done when: an empty suite runs headless in CI-like mode.
  - Done by WorkBuddy (e59daff).

## Phase 1: core (`packages/core`)

- [x] **T-10 [kiro] Adapter types** — `src/adapter/`: every type, `HostAdapterError`, `INTERFACE_VERSION`, exactly as AI §4.1–4.2. Refs: REQ-18.2. Done when: `tsc` passes and the doc and code agree field for field.

- [x] **T-11 [kiro] Text utilities** — `src/text/`: `normalizeEol`, `splitLines`, `joinLines`, `codePointLength`, `utf16ToCodePoint`, `codePointToUtf16`, `utf8ByteLength`, `hashText` (FNV-1a 32 over UTF-8, 8 lowercase hex). Refs: REQ-1.6, REQ-12.4. Done when: all are pure functions; UTF-8 length and hashing are computed from code points, without `TextEncoder` or other globals.

- [x] **T-12 [kiro] Fence scanner and attributes** — `src/fence/scan.ts`, `src/fence/attrs.ts`: line scanner per AI §10.1 (top-level only, tracks backtick and tilde fences, indent 0–3, closing length ≥ opening, unclosed to end), attribute parser/formatter (quotes, `\"`, `\\`, bare values, last key wins). Refs: REQ-1.1, 1.3, 1.5, 1.8, 3.3.

- [x] **T-13 [kiro] Fence parsers** — `parseDraftFences`, `parseChangelogFences` (Begin/End Patch, blocks), `parseRewriteFences`; id regex and numeric validation per AI §10.2; malformed → ignored. Refs: REQ-1.2, 1.4, 1.7, 4.6.

- [x] **T-14 [kiro] Fence generators** — `fenceLengthFor`, `formatDraftFence`, `formatChangelogFence` (canonical text), `formatRewriteMessage`. Round-trip with T-13. Refs: REQ-3.1–3.3.

- [x] **T-15 [kiro] Stream tracker** — `src/fence/stream.ts` `StreamTracker` per D§5.2: append deltas per message id, hold incomplete last line, report open/closed draft previews, never commit. Refs: REQ-5.1, 5.2.

- [x] **T-16 [kiro] Version store and rebuild** — `src/versions/`: `rebuild(messages)`, `applyAssistantMessage`, last-fence rule, numbering by appearance, rev as hint, dedupe by message id + text hash, unclosed-fence notices. Refs: REQ-2.1–2.6, 4.2, 4.3, 5.3.

- [x] **T-17 [kiro] Changelog builder, applier, validator** — `src/changelog/` with jsdiff `diffLines`: hunks → blocks, insertion context, widening (before, then after, alternating), overlap merge, base-located apply, self-check with whole-document fallback, `marker_conflict` and `no_changes` results. Refs: REQ-8.1–8.6; AI §11.

- [x] **T-18 [kiro] Selection coordinates** — `src/selection/`: `toRewriteRequest` (1-based lines, code-point offsets, end exclusive, body = exact selection), `mapWorkingRangeToBase` (null if overlapping edits). Refs: REQ-12.2–12.5; AI §12.

- [x] **T-19 [kiro] Review model** — `src/review/`: `computeHunks(left, right)`, `resolveReview(left, right, decisions)`. Refs: REQ-13.3, 13.4.

- [x] **T-20 [kiro] `DraftSessionController`** — `src/session/`: lifecycle of AI §5 (subscribe, buffer, attach, rebuild, apply buffered, reconnect, session switch), working-copy load/save with 500 ms debounce, status derivation (D§3.1), staging (`stage()` → `injectNextTurn`), sent detection (AI §8.2), rewrite (`sendRewrite()` → `sendNow`), review state, `setActive(boolean)` with catch-up fetch, notices, snapshot subscription. Injectable clock and storage. Refs: REQ-4, 6, 7.2–7.4, 9, 10, 12, 13.1, 16.2, 19.

- [x] **T-21 [kiro] Core public API and doc sync** — `src/index.ts` exports; re-read `docs/ADAPTER_INTERFACE.md` and fix any drift (types, function names in AI §4.2, §14.1). Refs: REQ-18.2, 22.1.

- [x] **T-22 [workbuddy] Core unit tests** — fences (nesting, 4+ backticks, attrs, repeated ids in one reply, user-message fences, fences inside other blocks, unclosed), stream tracker, rebuild idempotence (rebuild == incremental), changelog (AI §11.3–11.5 examples, widening, overlap merge, deletion, empty base, marker conflict, apply(base) == working on random edits), code points (CJK, emoji, AI §12.3 example), review resolution, status derivation, controller with a fake adapter.

- [x] **T-23 [workbuddy] Conformance fixtures** — `fixtures/conformance/`: transcripts (JSON `Message[]`) with expected versions, changelog validity cases and rewrite messages; a fake-host harness that drives any `HostAdapter` through the AI §19 checklist. Document how outside implementers run it.

## Phase 2: UI (`packages/ui`)

- [x] **T-30 [kiro] Panel shell** — `DraftCanvasPanel({ adapter, active, openHint })`, `useDraftSession`, draft list, banners (fidelity, window, connection, stale-base), notices, empty state with `openHint`. Refs: REQ-4.4, 14.3, 15.6, 19.1–19.3.

- [x] **T-31 [kiro] Editor** — CodeMirror 6 view (markdown/plain, wrapping), read-only for older versions and previews, change events to the controller, UTF-16 ↔ code-point conversion at the boundary. Refs: REQ-6.1–6.3, 12.4.

- [x] **T-32 [kiro] Version pager and compare** — prev/next/latest, "vN of M", read-only compare of two versions via `@codemirror/merge`, "Show my changes" diff. Refs: REQ-6.4, 14.1, 14.2.

- [x] **T-33 [kiro] Streaming preview** — read-only preview with "streaming" badge; removed on done; unclosed notice. Refs: REQ-5.1–5.4.

- [x] **T-34 [kiro] Staging action bar** — "Add changes to my message" (disabled when staged, "Update changes in my message" when staged-stale), result message, stale warning, too-large and marker-conflict notices, "Discard changes" with confirm. Refs: REQ-6.6, 8.5, 9.1–9.6, 10.2.

- [x] **T-35 [kiro] Review view** — merge view with per-hunk Accept/Reject, Accept all/Reject all, Done → `resolveReview`. Refs: REQ-13.1–13.4.

- [x] **T-36 [kiro] Rewrite popover** — on non-empty selection in the latest version; instruction field; Send disabled for empty instruction or selection over unsent edits (with the D§5.5 message); pending state; no-new-version notice. Refs: REQ-12.1–12.8.

- [x] **T-37 [kiro] Visibility gating** — `active === false`: no previews rendered, no animation, no timers except storage flush; `undefined` = visible; catch-up via controller. Refs: REQ-16.1–16.3.

- [x] **T-38 [workbuddy] UI tests** — headless (jsdom) component tests with a fake adapter: staging button states, review resolution, rewrite gating, visibility gating.

## Phase 3: Kiro Crew adapter and App (`packages/hosts/kiro-crew`)

- [x] **T-40 [kiro] Read-only Crew verification (V-1 … V-9)** — answer D§7.7 items from the local Crew 0.12.2 docs (`kiro_crew\docs\apps.md`, `mcp-apps.md`, `steering-and-hooks.md`) and SDK docs, read-only; do not modify the Crew install. Write findings to `docs/hosts/kiro-crew.md`. Where unresolved, use the D§7.7 default and say so.

- [x] **T-41 [kiro] `app.json`** — per D§7.4 and T-40: id `draft-canvas`, "Draft Canvas", `minKiroCrewVersion` `0.12.2`, one `panelTabs` entry (`id: draft-canvas`, entry without `ui/`, lucide icon), `permissions.api` with exactly the three routes, skill reference if V-8 allows. No MCP App, no `ui.pages`. Refs: REQ-15.1–15.5.

- [x] **T-42 [kiro] Bindings and panel entry** — `src/bindings.ts`, `src/panel.tsx`: call `useAppApi`, `useChatLauncher`, `useAppEvents` (three frames), `useAppInfo`, `useTheme`; build `CrewBindings`; construct the adapter once; render `<DraftCanvasPanel adapter active openHint="Open Draft Canvas from the chat side-panel + menu." />`. Refs: REQ-15.4, 15.6, 16.

- [x] **T-43 [kiro] Frame and history mapping** — `src/frames.ts`, `src/history.ts`: map recorded payload shapes (T-40) to `HostEvent` / `Message`; one `assistant_done` per message id with persisted text (history fetch if needed); stable ids. Refs: REQ-4.1, 5; AI §6, §9.

- [x] **T-44 [kiro] `KiroCrewAdapter`** — `src/adapter.ts`: info, capabilities (D§7.3), lifecycle, `getActiveSession`/`setSlot`/`session_changed`, `listSessions`, `getHistory`, `injectNextTurn` via `openChat({ slotKey, message, autoSend: false })` with separator per V-6, `sendNow` via `POST /api/chat` (or V-5 default), HTTP → `HostAdapterError` mapping, no automatic resend. Refs: REQ-9.2, 9.7, 12.7, 18.3, 19.

- [x] **T-45 [kiro] `LocalStorageWorkingCopies`** — `src/storage.ts`: key `draft-canvas:v1:wc:<enc(sessionId)>:<enc(draftId)>`, JSON, `list(sessionId)` by prefix, errors → `host_error`. Refs: REQ-7.1–7.3.

- [x] **T-46 [kiro] Draft-fence skill** — `skill/draft-fence.md` per D§7.5, under one page, plus install instructions if V-8 requires manual install. Refs: REQ-17.1–17.3.

- [x] **T-47 [workbuddy] Adapter tests with recorded traffic** — record Gateway JSON and WebSocket frames from a local Crew (headless capture, no new Crew windows) or use owner-provided recordings; test mapping, error mapping, storage, single `assistant_done`.

- [x] **T-48 [workbuddy] Packaging** — bundler config with `@kirocrew/app-sdk`, `react`, `react-dom`, `lucide-react` as externals; emit the app folder (`app.json`, `ui/<entry>`, skill) and a zip; verify install by copying into the Crew apps directory per Crew docs; check that the tab appears in the chat side-panel + menu.

- [ ] **T-49 [workbuddy] Headless smoke and reload test (V-10)** — against the local Gateway: history fetch, staging via the composer path, user send, reload, check the persisted user message contains the changelog (AI §8.1); send a rewrite and check persistence. Report fidelity, Crew version and date.

- [ ] **T-50 [kiro] Hook fallback (only if T-49 shows the composer path does not persist)** — implement D§7.6: pending-changelog mirror, `UserPromptSubmit` hook script and install notes, 64 KiB cap, adapter in `context-only` mode, panel warning. Update AI §16 and the README. Skip entirely if T-49 passes. Refs: REQ-11.1–11.4.

- [ ] **T-51 [workbuddy] Re-verify fallback (only if T-50 was done)** — rerun T-49 for the hook path; confirm `context-only` behaviour and the cap.

## Phase 4: documentation and acceptance

- [x] **T-60 [kiro] README and `docs/hosts/kiro-crew.md`** — what Draft Canvas does, install (from T-48), **open Draft Canvas from the chat side-panel + menu**, the skill, the verified changelog behaviour from T-49 (fidelity, version, date), limits (D§8), licence. Refs: REQ-15.6, 21.6, 22.3.
  - Done in Round 3 without T-48 and T-49 results: the README says the source tree is not yet installable and that fidelity is unverified. Update both when T-48 and T-49 land.

- [x] **T-61 [kiro] Final sync of `docs/ADAPTER_INTERFACE.md`** — align with final core types, T-40 findings in AI §16 (remove resolved *verify* marks), and T-49 results. Keep `interfaceVersion` `'1'`; changes additive only. Refs: REQ-18.2, 22.1.
  - Done in Round 3 without T-49 results: section 16 matches the adapter (`sendNow` POST with an unverified body plus one `openChat` fallback, `injectNextTurn` reported as `context-only` until section 8.1, history `window`, no skill in the manifest). The *verify* marks stay until the traffic recordings and the reload test exist.

- [x] **T-62 [workbuddy] Licence check** — compare `NOTICE` with installed dependencies (`npm ls --all` licences); report gaps; confirm host-provided packages are not in the bundle. Refs: REQ-20.

- [ ] **T-63 [workbuddy] End-to-end acceptance run** — script and checklist for REQ-21.1–21.5 in the owner's Crew (owner drives the chat; tester observes, headless where possible, no extra windows); record results next to T-49's report.
