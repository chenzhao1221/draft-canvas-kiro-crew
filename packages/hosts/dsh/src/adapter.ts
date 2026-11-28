// DshAdapter: the HostAdapter of the DeepSeek Harness host (design D§4.1, D§4.2, D§4.4 to D§4.6).
// It sees DSH only through DshBindings (src/bindings.ts). It does no I/O in its constructor, never logs
// message or draft text, and delivers every event in a microtask so no listener runs inside a core call.
import {
  HostAdapterError,
  type HistoryCompleteness,
  type HostAdapter,
  type HostCapabilities,
  type HostEvent,
  type HostInfo,
  type InjectResult,
  type Message,
  type SendResult,
  type SessionRef,
  type WorkingCopyStorage,
} from '@draft-canvas/core';
import type { DshBindings, DshSessionWindow } from './bindings';
import { planComposerInsert } from './composer';
import { diag } from './diag';
import { toHostAdapterError } from './errors';
import { foldEntries } from './fold';
import { LocalStorageWorkingCopies, type KeyValueStorage } from './storage';
import { createChangeTracker, type ChangeTracker, type TrackerEvent } from './window-diff';

export const ADAPTER_VERSION = '0.1.0';

/** Upper bound of `loadOlder()` calls in one `getHistory` (REQ-3.3). */
export const MAX_LOAD_OLDER_CALLS = 200;

export const COMPOSER_BUSY_MESSAGE = 'The chat input is busy. Try again when it is idle.';
export const COMPOSER_REJECTED_MESSAGE = 'The chat input did not accept the text. Try again.';
export const COMPOSER_DETAIL = 'Added to the chat input. Send it when ready.';

export interface DshAdapterOptions {
  bindings: DshBindings;
  /** Defaults to `window.localStorage`. */
  storageBackend?: KeyValueStorage;
}

/** Any failure becomes a HostAdapterError: a RemoteFailure-shaped value is mapped by its code (REQ-14.1). */
function asAdapterError(err: unknown): HostAdapterError {
  return err instanceof HostAdapterError ? err : toHostAdapterError(err);
}

export class DshAdapter implements HostAdapter {
  readonly capabilities: HostCapabilities;
  readonly storage: WorkingCopyStorage;
  /** Present only when the bindings can open the tab (`canAutoOpenPanel`). */
  readonly openPanel?: () => Promise<void>;

  private readonly bindings: DshBindings;
  private readonly tracker: ChangeTracker;
  private readonly listeners = new Set<(event: HostEvent) => void>();
  private win: DshSessionWindow | undefined;
  private unsubscribeWindow: (() => void) | undefined;
  private connecting: Promise<void> | undefined;
  private connected = false;
  private disposed = false;
  /** Number of `getHistory` calls currently paging; a `prepend` is expected while this is above zero. */
  private paging = 0;

  constructor(options: DshAdapterOptions) {
    const { bindings } = options;
    this.bindings = bindings;
    this.tracker = createChangeTracker(bindings.sessionId, foldEntries);
    this.storage = new LocalStorageWorkingCopies(options.storageBackend);
    this.capabilities = Object.freeze({
      canReadFullHistory: true, // loadOlder() pages to the first event (OQ-2)
      canStreamTokens: false, // OQ-9
      canSendNow: true,
      // Set by the reload test (T-79, REQ-7.3): a changelog sent from the panel survives reload in the persisted user message.
      canRewritePersistedUserMessage: true,
      canAppendToComposer: bindings.composer !== undefined,
      canAutoOpenPanel: bindings.openPanel !== undefined,
      hasHostStorage: true,
    });
    if (bindings.openPanel !== undefined) {
      this.openPanel = (): Promise<void> => this.openPanelNow();
    }
  }

  get info(): HostInfo {
    const hostVersion = this.bindings.hostVersion;
    return {
      id: 'dsh',
      displayName: 'DeepSeek Harness',
      ...(hostVersion !== undefined ? { hostVersion } : {}),
      adapterVersion: ADAPTER_VERSION,
      interfaceVersion: '1',
    };
  }

  // ---------------------------------------------------------------- lifecycle

  connect(): Promise<void> {
    if (this.disposed) return Promise.reject(new HostAdapterError('not_connected', 'The adapter was disposed.'));
    if (this.connected) return Promise.resolve();
    this.connecting ??= this.open().finally(() => {
      this.connecting = undefined;
    });
    return this.connecting;
  }

  private async open(): Promise<void> {
    const win = this.bindings.retain(this.bindings.sessionId);
    this.win = win;
    try {
      await win.ready();
    } catch (err) {
      // Nothing is held after a failed connect, so a later connect() starts clean.
      if (this.win === win) {
        this.win = undefined;
        win.release();
      }
      const failure = asAdapterError(err);
      diag(`connect ${this.bindings.sessionId}: FAILED (${failure.code}: ${failure.message})`);
      throw failure;
    }
    // dispose() ran while waiting: it already released the window.
    if (this.disposed) throw new HostAdapterError('not_connected', 'The adapter was disposed.');

    this.tracker.baseline(win.read());
    this.unsubscribeWindow = win.subscribe(() => this.onWindowChange());
    this.connected = true;
    diag(`connected ${this.bindings.sessionId}`);
    this.emitLater([{ type: 'connection', state: 'connected' }]);
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.connected = false;
    const unsubscribe = this.unsubscribeWindow;
    const win = this.win;
    this.unsubscribeWindow = undefined;
    this.win = undefined;
    try {
      unsubscribe?.();
    } catch {
      diag('dispose: unsubscribe threw');
    }
    try {
      win?.release();
    } catch {
      diag('dispose: release threw');
    }
    this.listeners.clear();
  }

  // ----------------------------------------------------------------- sessions

  async getActiveSession(): Promise<SessionRef | null> {
    this.assertConnected();
    const title = this.bindings.sessionTitle;
    return title !== undefined ? { sessionId: this.bindings.sessionId, title } : { sessionId: this.bindings.sessionId };
  }

  async getHistory(sessionId: string): Promise<{ messages: Message[]; completeness: HistoryCompleteness }> {
    const win = this.assertSession(sessionId);
    this.paging += 1;
    try {
      let calls = 0;
      let before = win.read();
      while (before.hasMore && calls < MAX_LOAD_OLDER_CALLS) {
        calls += 1;
        try {
          await win.loadOlder();
        } catch (err) {
          const failure = asAdapterError(err);
          diag(`history ${sessionId}: loadOlder FAILED (${failure.code}: ${failure.message})`);
          throw failure;
        }
        if (this.disposed) throw new HostAdapterError('not_connected', 'The adapter was disposed.');
        const after = win.read();
        const progressed =
          after.revision !== before.revision ||
          after.entries.length !== before.entries.length ||
          after.hasMore !== before.hasMore;
        before = after;
        if (!progressed) break;
      }
      // Rebaseline on what is returned, so what was paged in never shows up as a new event.
      this.tracker.baseline(before);
      const { messages } = foldEntries(sessionId, before.entries);
      diag(`history ${sessionId}: ${messages.length} messages, ${calls} loadOlder calls, hasMore=${String(before.hasMore)}`);
      return { messages, completeness: before.hasMore ? 'window' : 'full' };
    } finally {
      this.paging -= 1;
    }
  }

  subscribe(listener: (event: HostEvent) => void): () => void {
    if (this.disposed) return () => undefined;
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // ------------------------------------------------------------------ writing

  async injectNextTurn(sessionId: string, text: string): Promise<InjectResult> {
    this.assertSession(sessionId);
    const composer = this.bindings.composer;
    if (composer === undefined) {
      throw new HostAdapterError('unsupported', 'The chat input is not available to Draft Canvas.');
    }
    try {
      const plan = planComposerInsert(composer.read(), text);
      if (plan.kind === 'refuse') {
        throw new HostAdapterError('host_error', COMPOSER_BUSY_MESSAGE, { retryable: true });
      }
      if (plan.kind === 'setDraft') {
        composer.setDraft(plan.text);
      } else if (!composer.insertText(plan.text, composer.captureInsertion())) {
        throw new HostAdapterError('host_error', COMPOSER_REJECTED_MESSAGE);
      }
    } catch (err) {
      const failure = asAdapterError(err);
      diag(`inject ${sessionId}: FAILED (${failure.code})`);
      throw failure;
    }
    // REQ-6.5: the user still has to send it. REQ-7.3: the reload test (T-79) showed the sent text is stored in the user message.
    return { ok: true, fidelity: 'persisted', requiresUserSend: true, detail: COMPOSER_DETAIL };
  }

  async sendNow(sessionId: string, text: string): Promise<SendResult> {
    this.assertSession(sessionId);
    let result: Awaited<ReturnType<DshBindings['prompt']>>;
    try {
      result = await this.bindings.prompt(sessionId, text);
    } catch (err) {
      const failure = asAdapterError(err);
      diag(`send ${sessionId}: FAILED (${failure.code})`);
      throw failure;
    }
    if (!result.ok) {
      const failure = toHostAdapterError(result.error);
      diag(`send ${sessionId}: rejected (${failure.code})`);
      throw failure;
    }
    // The persisted user message reaches core through the event window (REQ-5.5), not from here.
    return { ok: true };
  }

  private async openPanelNow(): Promise<void> {
    this.assertConnected();
    try {
      this.bindings.openPanel?.();
    } catch {
      diag('openPanel: threw');
    }
  }

  // ------------------------------------------------------------------ helpers

  /** One window notification: decide synchronously, deliver in a microtask. */
  private onWindowChange(): void {
    if (this.disposed || this.win === undefined) return;
    let events: TrackerEvent[];
    try {
      events = this.tracker.apply(this.win.read(), this.paging > 0);
    } catch {
      diag('window change: could not be processed');
      return;
    }
    if (events.length === 0) return;
    const sessionId = this.bindings.sessionId;
    this.emitLater(
      events.map((e): HostEvent => {
        if (e.type === 'history_reset') return { type: 'history_reset', sessionId };
        return { type: e.type, sessionId, message: e.message };
      }),
    );
  }

  private emitLater(events: HostEvent[]): void {
    queueMicrotask(() => {
      for (const event of events) this.emit(event);
    });
  }

  private emit(event: HostEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch {
        console.error('draft-canvas: a listener failed');
      }
    }
  }

  private assertConnected(): DshSessionWindow {
    if (this.disposed || !this.connected || this.win === undefined) {
      throw new HostAdapterError('not_connected', 'Not connected to DeepSeek Harness. Call connect() first.');
    }
    return this.win;
  }

  private assertSession(sessionId: string): DshSessionWindow {
    const win = this.assertConnected();
    if (sessionId !== this.bindings.sessionId) {
      throw new HostAdapterError('session_not_found', 'That Session is not the one this tab is attached to.');
    }
    return win;
  }
}
