import {
  HostAdapterError,
  type HistoryCompleteness,
  type HostAdapter,
  type HostCapabilities,
  type HostEvent,
  type HostInfo,
  type InjectResult,
  type Message,
  type MessageRole,
  type SendResult,
  type SessionRef,
  type WorkingCopyStorage,
} from '@draft-canvas/core';
import type { CrewBindings } from './bindings';
import { toHostAdapterError, unwrapApiResult } from './errors';
import { parseFrame, type DoneFrame, type MessageFrame } from './frames';
import { mapHistory, mapSlots } from './history';
import { LocalStorageWorkingCopies, type KeyValueStorage } from './storage';

export const ADAPTER_VERSION = '0.1.0';

/** The three Gateway routes the app may call (`permissions.api`). */
export const ROUTE_SLOTS = '/api/chat/slots';
export const ROUTE_CHAT = '/api/chat';
export const slotRoute = (slot: string): string => `${ROUTE_SLOTS}/${encodeURIComponent(slot)}`;

/**
 * Put before the changelog text. The adapter cannot read the composer, so it always starts a new paragraph
 * (V-6 default; ADAPTER_INTERFACE section 8 asks for exactly one blank line between user text and the fence).
 */
export const COMPOSER_SEPARATOR = '\n\n';

const MAX_REMEMBERED_MESSAGES = 500;

export interface KiroCrewAdapterOptions {
  bindings: CrewBindings;
  /** Defaults to `window.localStorage`. */
  storageBackend?: KeyValueStorage;
  /** Clock for "first seen" timestamps. Defaults to `Date.now`. */
  now?: () => number;
  /**
   * V-5. Leave unset to send with `openChat({ autoSend: true })`, the documented way to send now. Set it
   * to the request body builder once the `POST /api/chat` body has been confirmed against recorded
   * traffic; `sendNow` then posts to `/api/chat` through `useAppApi()` instead.
   */
  postChatBody?: (slotKey: string, text: string) => unknown;
}

/**
 * Kiro Crew host adapter (design section 7, ADAPTER_INTERFACE section 16).
 *
 * The adapter does no I/O in its constructor and owns no sockets or timers. Events arrive through
 * `handleFrame`, which the panel entry calls from `useAppEvents`. Everything about frame and history
 * payload shapes is unverified until recorded Gateway traffic exists (T-47); see `docs/hosts/kiro-crew.md`.
 */
export class KiroCrewAdapter implements HostAdapter {
  readonly capabilities: HostCapabilities = {
    // V-4 default: history is reported as a window, so the panel says older versions may be missing.
    canReadFullHistory: false,
    canStreamTokens: true,
    canSendNow: true,
    // Composer text becomes the user's own message when sent. Unverified until the reload test (V-10, T-49).
    canRewritePersistedUserMessage: true,
    canAppendToComposer: true,
    // Crew 0.12.2 has no API to open a panel tab programmatically (D5).
    canAutoOpenPanel: false,
    hasHostStorage: true,
  };

  readonly storage: WorkingCopyStorage;

  private readonly bindings: CrewBindings;
  private readonly now: () => number;
  private readonly postChatBody: ((slotKey: string, text: string) => unknown) | undefined;
  private readonly listeners = new Set<(event: HostEvent) => void>();
  private readonly firstSeen = new Map<string, string>();
  private readonly emitted = new Set<string>();
  /** Id used for the chunks of the message currently streaming in each slot. */
  private readonly openStreams = new Map<string, string>();
  private slot: string | null;
  private connected = false;
  private disposed = false;
  /** Serializes work that may fetch history, so frames are handled in arrival order. */
  private chain: Promise<void> = Promise.resolve();

  constructor(options: KiroCrewAdapterOptions) {
    this.bindings = options.bindings;
    this.now = options.now ?? (() => Date.now());
    this.postChatBody = options.postChatBody;
    this.slot = options.bindings.slotKey;
    this.storage = new LocalStorageWorkingCopies(options.storageBackend);
  }

  get info(): HostInfo {
    const hostVersion = this.bindings.hostVersion;
    return {
      id: 'kiro-crew',
      displayName: 'Kiro Crew',
      ...(hostVersion !== undefined ? { hostVersion } : {}),
      adapterVersion: ADAPTER_VERSION,
      interfaceVersion: '1',
    };
  }

  // ---------------------------------------------------------------- lifecycle

  async connect(): Promise<void> {
    if (this.disposed) throw new HostAdapterError('not_connected', 'The adapter was disposed.');
    this.connected = true;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.connected = false;
    this.listeners.clear();
    this.openStreams.clear();
  }

  /**
   * Attaches the adapter to a chat. Today the panel passes `null` (V-1 is unresolved) and the user picks a
   * chat from the picker; the method exists for when the slot of the tab becomes known.
   */
  setSlot(slot: string | null): void {
    if (slot === this.slot) return;
    this.slot = slot;
    if (!this.connected || this.disposed) return;
    const session: SessionRef | null = slot === null ? null : { sessionId: slot };
    // Never call listeners from inside a core call (ADAPTER_INTERFACE section 5).
    queueMicrotask(() => this.emit({ type: 'session_changed', session }));
  }

  // ----------------------------------------------------------------- sessions

  async getActiveSession(): Promise<SessionRef | null> {
    this.assertConnected();
    return this.slot === null ? null : { sessionId: this.slot };
  }

  async listSessions(): Promise<SessionRef[]> {
    this.assertConnected();
    return mapSlots(await this.request(() => this.bindings.api.get(ROUTE_SLOTS)));
  }

  async getHistory(sessionId: string): Promise<{ messages: Message[]; completeness: HistoryCompleteness }> {
    this.assertConnected();
    const payload = await this.request(() => this.bindings.api.get(slotRoute(sessionId)));
    return mapHistory(sessionId, payload, { fallbackTime: (id) => this.seenAt(id) });
  }

  subscribe(listener: (event: HostEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // ------------------------------------------------------------------ writing

  async injectNextTurn(sessionId: string, text: string): Promise<InjectResult> {
    this.assertConnected();
    try {
      await this.bindings.openChat({ slotKey: sessionId, message: COMPOSER_SEPARATOR + text, autoSend: false });
    } catch (err) {
      throw toHostAdapterError(err);
    }
    return { ok: true, fidelity: 'persisted', requiresUserSend: true };
  }

  async sendNow(sessionId: string, text: string): Promise<SendResult> {
    this.assertConnected();
    // No automatic retry: the host may already have accepted the text (ADAPTER_INTERFACE section 15).
    if (this.postChatBody !== undefined) {
      const body = this.postChatBody(sessionId, text);
      await this.request(() => this.bindings.api.post(ROUTE_CHAT, body));
      return { ok: true };
    }
    try {
      await this.bindings.openChat({ slotKey: sessionId, message: text, autoSend: true });
    } catch (err) {
      throw toHostAdapterError(err);
    }
    return { ok: true };
  }

  // ------------------------------------------------------------------- frames

  /**
   * Entry point for the dashboard WebSocket frames. The panel entry forwards `chat_chunk`, `chat_done`
   * and `chat_message` here. Unknown or malformed frames are ignored.
   */
  handleFrame(name: string, payload: unknown): void {
    if (!this.connected || this.disposed) return;
    const frame = parseFrame(name, payload);
    if (frame === undefined) return;
    const slot = frame.slot ?? this.slot;
    if (slot === null) return; // cannot tell which chat the frame belongs to
    switch (frame.kind) {
      case 'chunk': {
        const messageId = frame.messageId ?? `stream:${slot}`;
        this.openStreams.set(slot, messageId);
        this.emit({ type: 'assistant_chunk', sessionId: slot, messageId, delta: frame.delta });
        return;
      }
      case 'done':
        this.enqueue(() => this.completeAssistant(slot, frame));
        return;
      case 'message':
        if (frame.role === 'assistant') this.enqueue(() => this.completeAssistant(slot, frame));
        else if (frame.role === 'user') this.enqueue(() => this.completeUser(slot, frame));
        return;
    }
  }

  /**
   * Emits `assistant_done` once per assistant message. The id and text come from the frame when it has
   * both; otherwise the persisted message is read from history (ADAPTER_INTERFACE section 16).
   */
  private async completeAssistant(slot: string, frame: DoneFrame | MessageFrame): Promise<void> {
    const message =
      frame.messageId !== undefined && frame.text !== undefined && frame.text !== ''
        ? this.build(slot, 'assistant', frame.messageId, frame.text, frame.createdAt)
        : await this.latestFromHistory(slot, 'assistant');
    const stream = this.openStreams.get(slot);
    if (stream !== undefined) this.openStreams.delete(slot);
    if (message === undefined || this.disposed) return;
    if (!this.remember('assistant', slot, message.id)) return;
    this.emit({ type: 'assistant_done', sessionId: slot, message });
    // Chunks were keyed by an id that is not the persisted one: drop the preview by rebuilding.
    if (stream !== undefined && stream !== message.id) this.emit({ type: 'history_reset', sessionId: slot });
  }

  private async completeUser(slot: string, frame: MessageFrame): Promise<void> {
    const message =
      frame.messageId !== undefined && frame.text !== undefined
        ? this.build(slot, 'user', frame.messageId, frame.text, frame.createdAt)
        : await this.latestFromHistory(slot, 'user');
    if (message === undefined || this.disposed) return;
    if (!this.remember('user', slot, message.id)) return;
    this.emit({ type: 'user_message', sessionId: slot, message });
  }

  private build(slot: string, role: MessageRole, id: string, text: string, createdAt: string | undefined): Message {
    return { id, sessionId: slot, role, text, createdAt: createdAt ?? this.seenAt(id), complete: true };
  }

  private async latestFromHistory(slot: string, role: MessageRole): Promise<Message | undefined> {
    const { messages } = await this.getHistory(slot);
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const candidate = messages[i];
      if (candidate !== undefined && candidate.role === role && candidate.complete) return candidate;
    }
    return undefined;
  }

  /** false if this message was already emitted (duplicate frame, or `chat_message` followed by `chat_done`). */
  private remember(kind: 'assistant' | 'user', slot: string, id: string): boolean {
    const key = `${kind}\u0000${slot}\u0000${id}`;
    if (this.emitted.has(key)) return false;
    this.emitted.add(key);
    if (this.emitted.size > MAX_REMEMBERED_MESSAGES) {
      const oldest = this.emitted.values().next();
      if (!oldest.done) this.emitted.delete(oldest.value);
    }
    return true;
  }

  private seenAt(id: string): string {
    let seen = this.firstSeen.get(id);
    if (seen === undefined) {
      seen = new Date(this.now()).toISOString();
      this.firstSeen.set(id, seen);
      if (this.firstSeen.size > MAX_REMEMBERED_MESSAGES * 4) {
        const oldest = this.firstSeen.keys().next();
        if (!oldest.done) this.firstSeen.delete(oldest.value);
      }
    }
    return seen;
  }

  // ------------------------------------------------------------------ helpers

  private enqueue(task: () => Promise<void>): void {
    this.chain = this.chain.then(task).catch((err: unknown) => {
      // Never log message text; the code and the host's own error message are enough.
      const code = err instanceof HostAdapterError ? err.code : 'error';
      console.warn(`draft-canvas: could not complete a Kiro Crew frame (${code})`);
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

  private async request(call: () => Promise<unknown>): Promise<unknown> {
    try {
      return await unwrapApiResult(await call());
    } catch (err) {
      throw toHostAdapterError(err);
    }
  }

  private assertConnected(): void {
    if (this.disposed || !this.connected) {
      throw new HostAdapterError('not_connected', 'Not connected to Kiro Crew. Call connect() first.');
    }
  }
}
