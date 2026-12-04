// What the DSH adapter sees of the DSH Client (design D§3.3). Only src/client/ops.ts and the body
// build these objects; the adapter and the pure modules depend on nothing else from DSH.
// The DSH shapes are global declarations from src/types/dsh-client.d.ts; they are re-exported here so
// modules import them from one place.

export type DshEntry = globalThis.DshEntry;
export type DshChange = globalThis.DshChange;
export type DshEvent = globalThis.DshEvent;
export type DshWindow = globalThis.DshWindow;
export type DshRemoteResult = globalThis.DshRemoteResult;
export type DshInputState = globalThis.DshInputState;
export type DshSpan = globalThis.DshSpan;

export interface DshSessionWindow {
  /** Awaits `reference.ready`. */
  ready(): Promise<void>;
  /** Current window: entries, paging flag, revision and the delta that produced it. */
  read(): { entries: readonly DshEntry[]; hasMore: boolean; revision: number; change: DshChange };
  /** `eventSource.subscribe`; returns the unsubscribe function. */
  subscribe(onChange: () => void): () => void;
  /** `binding.session.loadOlder()`. */
  loadOlder(): Promise<void>;
  /** `reference.release()`, idempotent. */
  release(): void;
}

export interface DshBindings {
  readonly sessionId: string;
  readonly sessionTitle?: string;
  retain(sessionId: string): DshSessionWindow;
  /** `session.prompt([{ type: 'text', text }], 'queue')`. A failure is a value, not a throw. */
  prompt(sessionId: string, text: string): Promise<DshRemoteResult>;
  /** From the body's InputBridge and `inputActions`. */
  composer?: {
    read(): DshInputState;
    setDraft(t: string): void;
    captureInsertion(): DshSpan;
    insertText(t: string, s: DshSpan): boolean;
  };
  /** `ctx.sidebarRight.openTabIn`. */
  openPanel?(): void;
  /** The minimum DSH version the host is written against (`0.2.2`), not a runtime pin. */
  readonly hostVersion?: string;
}
