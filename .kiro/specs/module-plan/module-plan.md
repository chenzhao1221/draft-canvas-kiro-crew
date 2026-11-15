# Module plan (r0)

Status: draft for owner approval. No spec or code may be written until the author approves this plan.
Inputs: `../PLAN.md` (product plan, read-only), `docs/research/r0-crew-plugin-and-oss.md` (research, taken as given), `LICENSE`, `NOTICE`.
Target host: Kiro Crew desktop 0.12.2 (the inspected install), Gateway `http://localhost:5476`.

## Goal

Draft Canvas is an open-source plugin for a local agent chat. When the assistant writes a draft inside a ` ```draft id=... ``` ` fence, the plugin pulls it into a side panel. The user edits it there. Those edits are not sent right away; they become a changelog that joins the user's next prompt. The user can also select a passage and ask the model to rewrite only that passage.

## Principles

1. **The conversation is the source of truth.** A version exists only if an assistant message in the session contains a complete `draft` fence for that id. Every committed version must be rebuildable from the full persisted session history.
2. **The local cache is a working copy.** It holds uncommitted edits (a patch against the latest version) and UI state. It may be lost. Losing it never loses a committed version.
3. **Core is host-agnostic.** Parsing, version chains, diff/patch, selection coordinates and rebuild live in `packages/core` and do not touch a DOM, a network API or a host SDK. Each host only supplies an adapter (read transcript, inject next turn, send now, mount panel).
4. **Honest degradation.** When a host can only inject text into hidden model context instead of the persisted user message, the adapter reports it (`TranscriptFidelity = 'context-only'`) and the UI says so.
5. **No built-in writing model.** The host's agent does all generation.
6. **Reuse formats and libraries, do not fork applications.** Open Canvas, Aider and Continue are references; jsdiff and CodeMirror are dependencies.

## Binding scope

- This team implements **only the Kiro Crew version**: `packages/core`, `packages/ui`, the Crew adapter and panel in `packages/hosts/kiro-crew`, and the skill that teaches the model the fence format.
- Adapters for OpenCode, DeepSeek Harness and CodeBuddy / WorkBuddy are written **later by other agents** (WorkBuddy / Codex) from `docs/ADAPTER_INTERFACE.md`. They are not ours, are not public yet, and get no folders or stubs in v1.
- The adapter interface must stay stable enough that those adapters can be added without changing core.
- Status note (updated for the public release): the repository is being prepared for a public GitHub release as the Kiroween 2026 entry version. The original plan text below was written before that decision.

## Repository licence

**Apache-2.0**, already in `LICENSE` and `NOTICE`. Reasons from the research notes:

- Aider (SEARCH/REPLACE marker style) and Continue.dev (selection edit, per-hunk accept/reject) are Apache-2.0. If we later adapt any of their code, the umbrella licence already matches.
- MIT and BSD dependencies (CodeMirror 6, `@codemirror/merge`, markdown-it, jsdiff, Open Canvas as UX reference) are compatible with an Apache-2.0 project given attribution.
- The MCP TypeScript SDK is moving to Apache-2.0.
- MIT would also work if we only reuse formats and MIT/BSD libraries, but Apache-2.0 is the safer default and includes an explicit patent grant.

`NOTICE` gets expanded with exact third-party entries (name, licence, URL, what was used) in the implementation phase, at the moment each dependency is added.

## Modules

| Module | Reuse / write | Source and licence | Contents | v1 |
|---|---|---|---|---|
| `packages/core` | Mostly write from scratch; reuse jsdiff | jsdiff (BSD-3-Clause). Aider SEARCH/REPLACE marker format (Apache-2.0, format only, no Aider code) | Fence parser and generator for `draft`, `draft-changelog`, `draft-rewrite`; streaming fence tracker (open/closed); version store keyed by `sessionId + draftId`; diff between versions and against the working copy; hunk model for accept/reject; changelog builder (SEARCH/REPLACE body); selection coordinates (1-based lines, code-point offsets); session rebuild from a message list; `HostAdapter` types, events, capability flags, errors. Pure TypeScript, no DOM. | Yes |
| `packages/ui` | Write the UI; reuse editor libraries | CodeMirror 6 and `@codemirror/merge` (MIT); markdown-it (MIT, preview only if needed). UX references only: Open Canvas (MIT, archived 2026-02-26, no fork), Continue.dev per-hunk review (Apache-2.0, no code copied) | Draft list for the active session; editor (Markdown / plain text); version pager (prev / next, "latest"); merge view with per-hunk accept/reject; uncommitted diff indicator; selection rewrite popover (instruction field + send); "stage changes into message" action; streaming preview of an open fence; fidelity warning banner. Depends only on core types and an injected `HostAdapter`. | Yes |
| `packages/hosts/kiro-crew` | Write from scratch against the Crew App Kit | `@kirocrew/app-sdk`, React, ReactDOM, lucide-react are **host-provided at runtime** via import map; bundler externals; never installed or vendored | `app.json` with one `contributes.panelTabs` entry (`draft-canvas`); panel entry module that mounts `packages/ui`; `KiroCrewAdapter` implementing `HostAdapter` with `useAppApi` (`GET /api/chat/slots`, `GET /api/chat/slots/{slot}`, `POST /api/chat`), `useAppEvents` (`chat_chunk`, `chat_done`, `chat_message`), `useChatLauncher` (composer append, `autoSend: false`), `useAppInfo().active` gating, tab `localStorage` for working copies; `permissions.api` limited to those routes; the draft-fence skill; documented `UserPromptSubmit` fallback. | Yes |
| `docs/ADAPTER_INTERFACE.md` | Write | Ours | Contract for outside adapter implementers (outline below). Must be readable without access to our chat. | Yes (written in spec/implementation phase) |
| `docs/` (other) | Write | Ours | `docs/FENCE_SPEC.md` (three fence grammars, escaping, examples); `docs/hosts/kiro-crew.md` (install, open the tab from the + menu, observed injection behaviour); `docs/THIRD_PARTY.md` or expanded `NOTICE`; `README.md` with the real, verified changelog persistence behaviour. `docs/research/` stays as is. | Yes |
| Draft-fence skill | Write | Ours | Short instruction (well under 1 page): when to emit a `draft` fence, keep the same `id` for revisions, output the full draft each time, how to read `draft-changelog` and answer a `draft-rewrite` with a new full `draft` fence, fence-nesting rule (use 4+ backticks around content that contains code blocks). Packaged with the Crew App; the exact Crew mechanism (app-bundled skill vs a steering file the user installs) is confirmed in the spec phase from the local `kiro_crew\docs\` copy. | Yes |
| `.kiro/specs/` | Write (Kiro, spec phase) | Ours | `module-plan/` (this file); `draft-canvas-crew-v1/requirements.md`, `design.md`, `tasks.md` after approval. | Spec phase |
| `.kiro/steering/` | Write (Kiro, spec phase) | Ours | `product.md` (principles above), `tech.md` (TypeScript, externals, no installs without approval, npm mirror `https://registry.npmmirror.com`), `structure.md` (package layout, core stays host-agnostic). Keeps implementation rounds consistent and cheaper. | Spec phase |
| `.kiro/hooks/` | Write (Kiro, spec phase), minimal | Ours | One agent hook: when files under `packages/core/src/adapter/` change, remind the agent to update `docs/ADAPTER_INTERFACE.md`. No hooks that run tests or packaging in Kiro. | Spec phase |
| `packages/hosts/opencode`, `deepseek-harness`, `codebuddy` | Deferred | Other agents | Not created in v1. Listed only so the layout is known. | No |

## v1 scope (Kiro Crew only)

### Fences

Parse assistant messages only; ignore fences in user messages so a changelog is never read as a version.

1. ` ```draft id="..." rev="..." title="..." lang="markdown" ` — the full draft. Same `id` means a new version. If one reply repeats an id, keep the last fence. `rev` is advisory; the plugin's version number is the count of committed appearances of that id in the session.
2. ` ```draft-changelog id="..." from="N" to="N+1" ` — generated by the plugin and appended to the end of the user's next message. Body is `*** Begin Patch` / `*** End Patch` wrapping one or more Aider-style blocks:
   ```text
   <<<<<<< SEARCH
   original lines
   =======
   edited lines
   >>>>>>> REPLACE
   ```
   SEARCH text must match the base version exactly and uniquely; the builder widens context lines until it does. One fence per edited draft; several fences may share one message. No fence when there are no uncommitted edits. (The unified-diff body shown in PLAN.md §2.2 stays an alternative; see Open decisions.)
3. ` ```draft-rewrite id="..." rev="N" start_line="" end_line="" start_offset="" end_offset="" ` — body is the selected text only, followed outside the fence by the user's instruction. Lines are 1-based against version N; offsets are Unicode code points within the start/end line. The whole document is sent only if the selection is the whole document. Sent immediately as a user message.

Content containing triple-backtick code blocks is wrapped with a longer fence (4+ backticks); the parser accepts any fence length ≥ 3 and matches the closing length.

### Versions and rebuild

- Version store keyed by `(sessionId, draftId)`; each version records source message id, fence index, `rev` hint, title, lang, body, and timestamp.
- On panel load, session switch and reconnect, the adapter calls `GET /api/chat/slots/{slot}` and core replays every assistant `draft` fence in order. The result must equal the incremental state built from live events (rebuild is idempotent).
- If the history endpoint returns only a compacted window, the adapter uses the persisted full or compact log if available and reports `historyCompleteness: 'window'` otherwise; the UI shows that older versions may be missing.

### Streaming

- On `chat_chunk`, core's stream tracker finds an open `draft` fence and the panel shows its body as a temporary, read-only preview marked "streaming".
- On `chat_done` / final `chat_message`, the message is parsed in full. Only complete fences create versions. An unclosed fence at turn end is discarded with a visible notice, never committed.

### Manual edits and the changelog

- Editing the latest version creates a working copy: base version number + current text. Core computes the SEARCH/REPLACE changelog against the base on demand.
- Working copies are stored in the panel tab's `localStorage`, keyed by `slotKey + draftId`, best-effort across restarts.
- **Primary path:** the user clicks "Add changes to my message" (or the panel does it on a debounce, decided in spec). The adapter calls `useChatLauncher().openChat({ slotKey, message: changelogFences, autoSend: false })`, which appends the fences to that session's unsent composer text. The changelog is then part of the persisted user message when the user sends. Fidelity: `persisted`.
- The panel remembers the hash of the staged changelog. When a `user_message` / `chat_message` with that fence arrives, the working copy's base is marked "sent, waiting for new version". If the user edits again after staging, the panel warns that the staged text is out of date and offers to stage a fresh changelog (it cannot remove composer text).
- **Fallback (documented, implemented only if the primary path fails verification):** a `UserPromptSubmit` hook in `~/.kiro/crew/hooks.json` prints pending changelogs to stdout. Stdout enters the turn's model context, not the persisted transcript, so fidelity is `context-only` and the UI shows a warning. The hook cannot read tab `localStorage`; the fallback therefore needs the panel to mirror pending changelogs to a file or app backend route. Keep output under the 64 KiB hook stdout cap.
- The real behaviour of both paths is verified with a reload test and written in the README.

### Per-hunk accept / reject

- When a new version arrives while a working copy exists, or when the user compares any two versions, the panel shows a `@codemirror/merge` view with hunks.
- Accept takes the new version's hunk; reject keeps the previous text for that hunk. Rejected hunks become working-copy edits against the new version and therefore flow into the next changelog. Accept all / reject all are provided.
- Accept/reject never rewrites committed versions; it only shapes the working copy.

### Selection rewrite

- The user selects text in the latest version, types an instruction, and clicks send.
- Core builds the `draft-rewrite` message with the selection and positions; the adapter sends it now (`POST /api/chat`, or `openChat` with `autoSend: true`). Fidelity: `persisted`.
- The panel waits for the next assistant `draft` fence with the same id and shows it as a new version, with the merge view against the previous one.
- If the selection is inside uncommitted edits, the panel asks the user to stage or discard them first (avoids positions against text the model has not seen).

### Panel and install

- One Crew App, id `draft-canvas`, display name "Draft Canvas", with one `contributes.panelTabs` tab (`id: "draft-canvas"`, `entry` without a `ui/` prefix, lucide icon).
- Crew has no API to open a panel tab programmatically. The user opens Draft Canvas once from the chat side-panel + menu; the skill and README say so.
- While `useAppInfo().active === false` the tab does no polling or animation; it keeps a cheap event subscription and catches up with one history fetch when it becomes visible. `active === undefined` counts as visible.
- `permissions.api` allowlists only the chat routes used.
- Local install: copy the built app folder into the Crew apps directory (packaging is a WorkBuddy chore).

### Skill

The draft-fence skill described in Modules ships with the app. It is advice, not a system-prompt override; the parser tolerates a model that forgets the format (no fence means no draft, nothing breaks).

### Acceptance criteria (PLAN.md §7)

1. In Kiro Crew, ask the agent to write a short section; it replies with a `draft` fence.
2. The draft appears in the Draft Canvas side panel and can be edited there.
3. The user sends another request; the model can see the changelog (verified in the model's reply and, for the primary path, in the persisted user message after reload).
4. The user selects one sentence and asks to make it more colloquial; only the selection and its position are sent, and the reply contains a new version fence for the same id.

Supporting criteria from §7: the three fences parse and generate, including temporary display of an unclosed streaming fence; versions rebuild from the current session; local diff and version paging work; the README states the verified injection behaviour; the app installs locally as a Crew App with `panelTabs`; the model has a short usage skill.

## Host adapter interface

The types live in `packages/core/src/adapter/` and are the contract described by `docs/ADAPTER_INTERFACE.md`. Shape (final names frozen in the spec):

```ts
export type TranscriptFidelity = 'persisted' | 'context-only';
export type HistoryCompleteness = 'full' | 'window';

export interface HostCapabilities {
  canReadFullHistory: boolean;            // false => history may be a compacted window
  canStreamTokens: boolean;               // assistant_chunk events available
  canSendNow: boolean;                    // send a user message immediately
  canRewritePersistedUserMessage: boolean;// inject lands in the stored user message
  canAppendToComposer: boolean;           // append to unsent user text (Crew: true)
  canAutoOpenPanel: boolean;              // Crew: false
  hasHostStorage: boolean;                // optional working-copy storage
  maxInjectBytes?: number;                // e.g. hook stdout cap
}

export interface HostInfo {
  id: string;                 // 'kiro-crew'
  displayName: string;        // 'Kiro Crew'
  hostVersion?: string;       // detected, e.g. '0.12.2'
  adapterVersion: string;
  interfaceVersion: '1';
}

export interface SessionRef { sessionId: string; title?: string }

export interface Message {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  text: string;               // plain text/markdown as persisted
  createdAt: string;          // ISO 8601
  complete: boolean;          // false only for in-flight assistant messages
}

export type HostEvent =
  | { type: 'session_changed'; session: SessionRef | null }
  | { type: 'assistant_chunk'; sessionId: string; messageId: string; delta: string }
  | { type: 'assistant_done'; sessionId: string; message: Message }
  | { type: 'user_message'; sessionId: string; message: Message }
  | { type: 'history_reset'; sessionId: string }      // compaction or reload; core re-fetches
  | { type: 'connection'; state: 'connected' | 'reconnecting' | 'disconnected' };

export interface InjectResult { ok: boolean; fidelity: TranscriptFidelity; detail?: string }
export interface SendResult { ok: boolean; messageId?: string; detail?: string }

export interface HostAdapter {
  readonly info: HostInfo;
  readonly capabilities: HostCapabilities;

  connect(): Promise<void>;
  dispose(): Promise<void>;

  getActiveSession(): Promise<SessionRef | null>;
  listSessions?(): Promise<SessionRef[]>;
  getHistory(sessionId: string): Promise<{ messages: Message[]; completeness: HistoryCompleteness }>;
  subscribe(listener: (e: HostEvent) => void): () => void;   // returns unsubscribe

  injectNextTurn(sessionId: string, text: string): Promise<InjectResult>;   // changelog fences
  sendNow(sessionId: string, text: string): Promise<SendResult>;            // draft-rewrite

  storage?: WorkingCopyStorage;
}

export interface WorkingCopyStorage {
  load(sessionId: string, draftId: string): Promise<WorkingCopy | null>;
  save(copy: WorkingCopy): Promise<void>;
  remove(sessionId: string, draftId: string): Promise<void>;
}

export class HostAdapterError extends Error {
  code: 'not_connected' | 'session_not_found' | 'permission_denied'
      | 'rate_limited' | 'payload_too_large' | 'unsupported' | 'host_error';
}
```

Core data and wire types (also in the doc): `DraftFence { id; rev?; title?; lang; body; closed }`, `DraftVersion { draftId; n; sourceMessageId; fenceIndex; revHint?; title?; lang; body; createdAt }`, `WorkingCopy { sessionId; draftId; baseVersion; text; updatedAt; stagedHash? }`, `ChangelogFence { id; from; to; blocks: { search: string; replace: string }[] }`, `RewriteRequest { id; rev; startLine; endLine; startOffset; endOffset; selection; instruction }`.

Lifecycle: `connect` → `getActiveSession` → `getHistory` → core rebuild → `subscribe`. On `session_changed` or `history_reset` the panel re-fetches and rebuilds. The panel is mounted by the host; core never assumes a DOM and never opens a panel itself.

### `docs/ADAPTER_INTERFACE.md` outline

Written at `docs/ADAPTER_INTERFACE.md` in the spec/implementation phase.

1. Purpose and audience (outside implementers; no access to our chat).
2. Principles: conversation is truth, working copy is disposable, core is host-agnostic.
3. Interface version and stability policy (`interfaceVersion`, additive changes only within a major).
4. Lifecycle and threading (connect, attach session, reconnect, dispose; event ordering guarantees).
5. `HostAdapter` reference: every method, inputs, outputs, errors.
6. Events: each `HostEvent`, when to emit, required fields, ordering (`assistant_chunk`* then `assistant_done`).
7. Capability flags: meaning, how core and UI degrade for each `false`.
8. `TranscriptFidelity`: `persisted` vs `context-only`, how to detect, what the UI shows, reload test to prove it.
9. History completeness and compaction: read full persisted logs where possible; `history_reset`.
10. Wire formats: the three fences (grammar, attributes, escaping, fence length), SEARCH/REPLACE body rules, selection coordinates (1-based lines, code-point offsets), worked examples.
11. Core data types: `DraftVersion`, `WorkingCopy`, `ChangelogFence`, `RewriteRequest`.
12. Panel hosting: how to mount `packages/ui`, active-session handoff, visibility, hosts that cannot auto-open panels.
13. Working-copy storage: optional, best-effort semantics.
14. Limits: payload size, rate limits, stdout caps; mapping to `HostAdapterError`.
15. Reference implementation walkthrough: Kiro Crew adapter.
16. Notes per future host from PLAN.md §3 (OpenCode `prompt` hook = persisted; DeepSeek `followup`/`inject`; CodeBuddy `UserPromptSubmit` = likely context-only). Informational only.
17. Conformance checklist and fixtures (fixtures produced by WorkBuddy).

## Deferred

- Host adapters for OpenCode, DeepSeek Harness, CodeBuddy / WorkBuddy (other agents, from `docs/ADAPTER_INTERFACE.md`).
- MCP App "draft detected, open Draft Canvas from the + menu" tip card.
- Multi-candidate side-by-side comparison.
- Block editors (BlockNote etc.) and code-editor modes beyond plain Markdown/text.
- Editing inside an MCP App iframe.
- Built-in LLM, cloud sync, accounts.
- A `ui.pages` settings page.

## WorkBuddy chores (not Kiro)

These are assigned to **WorkBuddy, not Kiro**, to save Kiro credits. They need the author's own approval to start and are labelled honestly in any "how Kiro was used" write-up. Kiro does not implement them; Kiro specs only define what they must check.

| Chore | Content |
|---|---|
| Unit tests for core | Fence parsing (nesting, repeated ids, unclosed fences, user-message fences ignored), version rebuild idempotence, SEARCH/REPLACE build and apply, code-point offsets with CJK and emoji. |
| Adapter tests | Crew adapter against recorded Gateway responses and WebSocket frames (fixtures, no live Crew needed). |
| Conformance fixtures | Message transcripts plus expected versions/changelogs for outside adapter implementers. |
| Headless smoke script | Optional run against a local Crew Gateway: history fetch, send a rewrite, verify persistence after reload. |
| Build and packaging | Bundle config with SDK/React externals; Crew App zip / install folder; install notes check. |
| Licence check | Verify `NOTICE` entries match installed dependencies. |

Testing rules: all tests headless or hidden-window. Close only processes the tester started, by PID; never kill by image name. Do not touch Ollama, llama-server or any already-running process. Do not open Crew windows beyond what the user already has. npm installs use `https://registry.npmmirror.com` and only after approval.

## Open decisions

| # | Decision | Recommendation |
|---|---|---|
| 1 | Repository licence: Apache-2.0 or MIT | **Apache-2.0** (already in place). Switch to MIT only if we commit to never copying Apache-licensed source. |
| 2 | Changelog injection path | **Composer append via `useChatLauncher({ slotKey, autoSend: false })` as primary**; `UserPromptSubmit` hook as documented fallback, implemented only if the primary path fails the reload test. |
| 3 | Staging trigger for the changelog | **Explicit "Add changes to my message" button** in v1 (predictable, avoids duplicate composer text). Auto-stage on debounce is a later option. |
| 4 | Changelog body format | **Aider SEARCH/REPLACE blocks** inside `*** Begin Patch` / `*** End Patch` (easier for models, robust to line drift). Unified diff (PLAN.md §2.2 example) stays available as a fallback mode; freeze one in the spec. |
| 5 | Panel tab cannot be auto-opened | Ship an in-panel and skill/README instruction: "open Draft Canvas from the chat + menu". MCP App tip deferred, not part of acceptance. |
| 6 | Editor stack | **CodeMirror 6 + `@codemirror/merge`**; no block editor in v1. |
| 7 | App id and display name | `draft-canvas` / "Draft Canvas". |
| 8 | `minKiroCrewVersion` | **`0.12.2`** (the inspected install on this machine); lower to `0.12.0` only after testing on it. |
| 9 | MCP App supplement in v1 | **No**; deferred. |
| 10 | Working-copy storage | Panel tab `localStorage` keyed by session + draft id, "best-effort across restarts". |
| 11 | Skill packaging | App-bundled skill if Crew supports it, else a steering file with install instructions; confirm from local `kiro_crew\docs\` in the spec phase. |
| 12 | WorkBuddy engagement | Approve WorkBuddy for the chores above once the spec is approved, so fixtures exist before implementation round 2. |

## Credit budget

Estimate only, not a spend approval. Multipliers vs auto (1.0): Opus 2.0, Sonnet 1.3, Haiku 0.06.

| Phase | Model | Estimate (Kiro credits) |
|---|---|---|
| r0 module plan (this run, already running) | Opus | target ≤ 12 |
| Spec after approval (`.kiro/specs/draft-canvas-crew-v1/`, steering, hook, adapter-interface outline and type contract) | Opus | ~25–45 |
| Implementation of Crew v1: core, ui, Crew adapter and panel, skill, injection path, `docs/ADAPTER_INTERFACE.md`, README | Sonnet, 2–3 rounds at ~80–120 each | ~180–320 |
| Contingency for Crew API surprises (composer persistence, streaming fences, code-point offsets, history compaction) | — | +20–30% |
| **Combined Crew v1 usable (spec + implementation + contingency)** | — | **~250–450** |
| Tests, headless scripts, packaging, conformance fixtures | WorkBuddy | 0 Kiro credits (would be ~40–80 if done in Kiro) |

Haiku can be used for small mechanical edits during implementation (for example NOTICE updates or doc formatting) to keep rounds cheap. Nothing is implemented in this r0 run.
