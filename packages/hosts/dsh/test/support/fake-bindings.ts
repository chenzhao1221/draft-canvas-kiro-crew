// Scriptable stand-in for what the DSH Client gives the adapter (design D§3.3). No DSH code runs: the
// window, prompt, composer and openPanel are plain in-memory objects shaped like src/bindings.ts.
import type {
  DshBindings,
  DshChange,
  DshEntry,
  DshInputState,
  DshRemoteResult,
  DshSessionWindow,
  DshSpan,
} from '../../src/bindings';

export const FAKE_SESSION_ID = 's1';
const BASE_TIME = 1_700_000_000_000;

/** A durable `user/message` entry. `kind` is the `source.kind`. */
export function userEntry(id: string, seq: number, text: string, kind = 'user'): DshEntry {
  return {
    type: 'event',
    event: {
      type: 'user/message',
      seq,
      time: BASE_TIME + seq * 1000,
      data: { id, source: { kind }, content: [{ type: 'text', text }] },
    },
  };
}

/** A durable `assistant/message` entry. */
export function assistantEntry(id: string, seq: number, text: string): DshEntry {
  return {
    type: 'event',
    event: {
      type: 'assistant/message',
      seq,
      time: BASE_TIME + seq * 1000,
      data: { message: { id, content: [{ type: 'text', text }] } },
    },
  };
}

/** A transient live chunk, which the fold ignores. */
export function transientEntry(seq: number): DshEntry {
  return {
    type: 'transient',
    event: {
      type: 'assistant/live-chunk',
      seq,
      time: BASE_TIME + seq * 1000,
      data: { attemptId: 'a', turn: 1, step: 1, chunk: { type: 'text-delta', index: 0, text: 'x' } },
    },
  };
}

export interface FakeBindingsOptions {
  sessionId?: string;
  sessionTitle?: string;
  hostVersion?: string;
  /** Entries of the window the Session starts with. */
  entries?: DshEntry[];
  /** Pages `loadOlder()` prepends, newest page first. `hasMore` is true while pages remain. */
  olderPages?: DshEntry[][];
  /** `loadOlder()` resolves without changing the window, so `hasMore` stays true. */
  stuckPaging?: boolean;
  /** Make `loadOlder()` reject with this value. */
  loadOlderError?: unknown;
  /** Make `ready()` reject with this value. */
  readyError?: unknown;
  /** Result of `prompt()`. Defaults to accepted. */
  promptResult?: DshRemoteResult;
  /** Present: the bindings expose a composer in this state. */
  composer?: Partial<DshInputState> | null;
  /** Result of `composer.insertText`. Defaults to true. */
  insertAccepted?: boolean;
  /** Present: the bindings expose `openPanel`. */
  withOpenPanel?: boolean;
}

export class FakeBindings implements DshBindings {
  readonly sessionId: string;
  readonly sessionTitle?: string;
  readonly hostVersion?: string;
  readonly composer?: NonNullable<DshBindings['composer']>;
  readonly openPanel?: () => void;

  // What tests inspect
  retainCalls: string[] = [];
  releaseCount = 0;
  readyCalls = 0;
  loadOlderCalls = 0;
  promptCalls: { sessionId: string; text: string }[] = [];
  openPanelCalls = 0;
  setDraftCalls: string[] = [];
  insertCalls: { text: string; span: DshSpan }[] = [];
  captureCalls = 0;

  // What tests script
  promptResult: DshRemoteResult;
  readyError: unknown;
  insertAccepted: boolean;
  stuckPaging: boolean;
  loadOlderError: unknown;
  /** Runs inside `prompt()` before it resolves, e.g. to append the persisted user message. */
  onPrompt?: (text: string) => void;
  openPanelThrows = false;
  inputState: DshInputState;

  private entries: DshEntry[];
  private hasMore: boolean;
  private revision = 1;
  private change: DshChange;
  private readonly older: DshEntry[][];
  private readonly listeners = new Set<() => void>();

  constructor(options: FakeBindingsOptions = {}) {
    this.sessionId = options.sessionId ?? FAKE_SESSION_ID;
    if (options.sessionTitle !== undefined) this.sessionTitle = options.sessionTitle;
    if (options.hostVersion !== undefined) this.hostVersion = options.hostVersion;
    this.entries = [...(options.entries ?? [])];
    this.older = [...(options.olderPages ?? [])];
    this.hasMore = this.older.length > 0 || options.stuckPaging === true;
    this.stuckPaging = options.stuckPaging === true;
    this.loadOlderError = options.loadOlderError;
    this.change = { kind: 'replace', entries: this.entries };
    this.promptResult = options.promptResult ?? { ok: true, value: { accepted: true } };
    this.readyError = options.readyError;
    this.insertAccepted = options.insertAccepted ?? true;
    this.inputState = { draft: '', draftRev: 0, phase: 'plain', occurrences: [], ...(options.composer ?? {}) };

    if (options.composer !== undefined && options.composer !== null) {
      this.composer = {
        read: () => this.inputState,
        setDraft: (t) => {
          this.setDraftCalls.push(t);
          this.inputState = { ...this.inputState, draft: t, draftRev: this.inputState.draftRev + 1 };
        },
        captureInsertion: () => {
          this.captureCalls += 1;
          const end = this.inputState.draft.length;
          return { start: end, end, draftRev: this.inputState.draftRev };
        },
        insertText: (t, span) => {
          this.insertCalls.push({ text: t, span });
          if (!this.insertAccepted) return false;
          const d = this.inputState.draft;
          this.inputState = { ...this.inputState, draft: d.slice(0, span.start) + t + d.slice(span.end) };
          return true;
        },
      };
    }
    if (options.withOpenPanel === true) {
      this.openPanel = () => {
        this.openPanelCalls += 1;
        if (this.openPanelThrows) throw new Error('openTabIn failed');
      };
    }
  }

  // ---------------------------------------------------------------- DshBindings

  retain(sessionId: string): DshSessionWindow {
    this.retainCalls.push(sessionId);
    let released = false;
    return {
      ready: async () => {
        this.readyCalls += 1;
        if (this.readyError !== undefined) throw this.readyError;
      },
      read: () => this.read(),
      subscribe: (onChange) => {
        this.listeners.add(onChange);
        return () => {
          this.listeners.delete(onChange);
        };
      },
      loadOlder: async () => {
        this.loadOlderCalls += 1;
        if (this.loadOlderError !== undefined) throw this.loadOlderError;
        if (this.stuckPaging) return;
        const page = this.older.shift();
        if (page !== undefined) this.prepend(page, this.older.length > 0);
      },
      release: () => {
        if (released) return;
        released = true;
        this.releaseCount += 1;
      },
    };
  }

  async prompt(sessionId: string, text: string): Promise<DshRemoteResult> {
    this.promptCalls.push({ sessionId, text });
    this.onPrompt?.(text);
    return this.promptResult;
  }

  // ------------------------------------------------------------- window scripting

  read(): { entries: readonly DshEntry[]; hasMore: boolean; revision: number; change: DshChange } {
    return { entries: [...this.entries], hasMore: this.hasMore, revision: this.revision, change: this.change };
  }

  listenerCount(): number {
    return this.listeners.size;
  }

  /** Durable entries added at the end (`append`). */
  append(...added: DshEntry[]): void {
    this.entries = [...this.entries, ...added];
    this.publish({ kind: 'append', entries: added });
  }

  /** The assistant message that closes a live attempt (`settle-assistant`). */
  settle(entry: DshEntry | undefined, attemptId = 'a1'): void {
    if (entry !== undefined) this.entries = [...this.entries, entry];
    this.publish(entry === undefined ? { kind: 'settle-assistant', attemptId } : { kind: 'settle-assistant', attemptId, entry });
  }

  /** Older entries at the front (`prepend`). */
  prepend(added: DshEntry[], hasMore: boolean): void {
    this.entries = [...added, ...this.entries];
    this.hasMore = hasMore;
    this.publish({ kind: 'prepend', entries: added });
  }

  /** The whole window swapped (`replace`). */
  replace(entries: DshEntry[], hasMore = this.hasMore): void {
    this.entries = [...entries];
    this.hasMore = hasMore;
    this.publish({ kind: 'replace', entries: this.entries });
  }

  /** Skips a revision number before the next change, as a missed notification would. */
  skipRevision(): void {
    this.revision += 1;
  }

  private publish(change: DshChange): void {
    this.revision += 1;
    this.change = change;
    for (const listener of [...this.listeners]) listener();
  }
}

/** Waits for pending microtasks and one timer turn. */
export function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
