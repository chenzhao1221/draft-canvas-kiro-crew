/**
 * Ambient shapes of the DeepSeek Harness (DSH) Client API that the DSH host touches (REQ-1.9, REQ-1.11).
 *
 * DSH packages are host-provided and never installed here, so this file declares only the members the
 * host uses, narrowed from the installed 0.2.2-rc.5 `.d.ts` / source files named in each comment.
 * Paths are relative to `node_modules/@deepseek-ai/`.
 *
 * This file is a script (no top-level import or export) so its declarations are global. Modules reach
 * them through `src/bindings.ts`, which re-exports the ones it uses under the same names.
 */

// dsh-api-session-controller/lib/types/client/index.d.ts:18  (declaration merge; adds the consumer label)
declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    draftCanvas: unknown;
  }
}

// dsh-api-session-controller/lib/types/client/contract/sessions.d.ts:22-27,52  (narrowed)
// `retain(target, { source, signal? })` returns a reference; `ready` resolves to the binding.
interface DshSessionReference {
  readonly sessionId: string;
  readonly ready: Promise<DshBinding>;
  release(): void;
}
interface DshBinding {
  readonly session: DshSessionFace;
  readonly eventSource: DshObservable<DshWindow>;
}

// dsh-api-session-controller/lib/types/client/contract/events.d.ts:41-66  (narrowed)
// ObservableSnapshot (dsh-client-store): getSnapshot() and subscribe(listener) returning an unsubscribe.
interface DshObservable<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
}
interface DshWindow {
  readonly entries: readonly DshEntry[];
  readonly hasMore: boolean;
  readonly revision: number;
  readonly change: DshChange;
}
type DshChange =
  | { readonly kind: 'replace' | 'prepend' | 'append'; readonly entries: readonly DshEntry[] }
  | { readonly kind: 'settle-assistant'; readonly attemptId: string; readonly entry?: DshEntry };
type DshEntry =
  | { readonly type: 'event'; readonly event: DshEvent }
  | { readonly type: 'transient'; readonly event: { readonly type: string; readonly seq: number; readonly time: number; readonly data: unknown } };
/** Session event. Its `type` set is merge-extensible in DSH: never switch over it exhaustively. */
interface DshEvent {
  readonly type: string;
  readonly seq: number;
  readonly time: number;
  readonly data: unknown;
}

// dsh-api-session-controller/lib/types/client/contract/session.d.ts:93,140  (narrowed)
interface DshSessionFace {
  prompt(
    content: readonly { type: 'text'; text: string }[],
    mode: 'queue' | 'steer',
    signal?: AbortSignal,
  ): Promise<DshRemoteResult>;
  loadOlder(options?: { deferConsumption?: boolean }): Promise<void>;
}
// RemoteResult from dsh-typert-protocol; a failure is a value, not a throw (DV-2).
type DshRemoteResult =
  | { ok: true; value: { accepted: true } }
  | { ok: false; error: { code: string; message: string } };

// dsh-client-ui-conversation/src/client/contract/input.ts:195,264-330  (narrowed)
// TokenSpan is the revision-guarded selection copy returned by captureInsertion().
interface DshSpan {
  start: number;
  end: number;
  draftRev: number;
}
interface DshInputState {
  draft: string;
  draftRev: number;
  phase: 'plain' | 'adjudicating' | 'claimed' | 'submitting' | 'sending';
  occurrences: readonly unknown[];
}
interface DshInputActions {
  setDraft(text: string): void;
  captureInsertion(): DshSpan;
  insertText(text: string, span: DshSpan): boolean;
}

// dsh-client-ui-sidebar-right/src/client/contract/slots.ts:185-215  (narrowed)
interface DshTabInfo {
  tab: { visible: boolean; signal: AbortSignal; actions: { close(): void } };
}

// dsh-client-ui-sidebar-right/src/client/tab-registry.ts:62,94  (narrowed)
interface DshTabDefinition {
  id: string;
  kind: string;
  keepMounted?: boolean;
  priority?: 'extension' | 'builtin' | 'fallback';
  title(address: string): string;
  guide?: readonly { id: string; order: number; title(): string; description?(): string }[];
}

// Theme: dsh-client-ui-theme/lib/types/client/index.d.ts:52,104,113,152 (ThemeSnapshot.active.colorScheme, getTheme(), 'theme/change')
interface DshTheme {
  getTheme(): { active: { colorScheme: 'light' | 'dark' } };
}
// Locale: dsh-client-locale/lib/types/client/index.d.ts:136,144,209,226 (active id is zh, en, ja, es, fr, de, ru or pt)
interface DshLocale {
  getSnapshot(): { active: string };
  subscribe(fn: () => void): () => void;
  register(ns: string, locale: string, dict: Record<string, string>): () => void;
  bind(ns: string): (key: string, params?: Record<string, string | number>) => string;
}

// The Cordis Context members the Client face uses.
//   sessions:        dsh-api-session-controller/lib/types/client/contract/sessions.d.ts:61  (ISessions.retain)
//   sidebarRight:    dsh-client-ui-sidebar-right/src/client/service.ts:416                  (openTabIn)
//   sidebarRightTabs:dsh-client-ui-sidebar-right/src/client/tab-registry.ts:94              (register)
//   slots:           dsh-client-ui-slots                                                    (inject, register)
interface DshCtx {
  sessions: { retain(target: string, o: { source: 'draftCanvas'; signal?: AbortSignal }): DshSessionReference };
  sidebarRight: { openTabIn(sessionId: string, kind: string, o?: { revealIfOpened?: boolean }): void };
  sidebarRightTabs: { register(def: DshTabDefinition): () => void };
  slots: { inject(key: string, callback: () => () => void): () => void; register(options: object, component: unknown): () => void };
  theme: DshTheme;
  locale: DshLocale;
  on(event: 'theme/change', listener: () => void): () => void;
  effect(setup: () => (() => void) | void, label?: string): void;
}
