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
import { parseFrame, isRecord, pickString, type DoneFrame, type MessageFrame } from './frames';
import { mapHistory, mapSlotInfos, mapSlots, pickAutoSlot } from './history';
import { LocalStorageWorkingCopies, type KeyValueStorage } from './storage';
import { diag } from './diag';

/** Top-level keys of a frame payload, for the log (never values). */
function payloadKeys(payload: unknown): string {
  return isRecord(payload) ? Object.keys(payload).slice(0, 8).join(',') || '-' : typeof payload;
}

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
  /** Delay of the second re-read after `chat_done`, in ms. Default 2000; 0 turns it off (tests). */
  rereadDelayMs?: number;
  /**
   * V-5. Builds the JSON body of `POST /api/chat` for `sendNow`. The real body was never recorded, so the
   * default is {@link defaultPostChatBody}. Override it once the body is confirmed against recorded traffic.
   */
  postChatBody?: (slotKey: string, text: string) => unknown;
}

/**
 * Unverified default body for `POST /api/chat` (V-5), modelled on the Python client's `send_message(slot, text)`.
 * If the Gateway rejects it, `sendNow` falls back once to `openChat({ autoSend: true })`.
 */
export const defaultPostChatBody = (slotKey: string, text: string): { slot: string; text: string } => ({
  slot: slotKey,
  text,
});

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
    // Unverified until the reload test (ADAPTER_INTERFACE 8.1, V-10, T-49): do not claim persistence.
    canRewritePersistedUserMessage: false,
    canAppendToComposer: true,
    // Crew 0.12.2 has no API to open a panel tab programmatically (D5).
    canAutoOpenPanel: false,
    hasHostStorage: true,
  };

  readonly storage: WorkingCopyStorage;

  private readonly bindings: CrewBindings;
  private readonly now: () => number;
  private readonly rereadDelayMs: number;
  private readonly postChatBody: (slotKey: string, text: string) => unknown;
  private readonly listeners = new Set<(event: HostEvent) => void>();
  private readonly firstSeen = new Map<string, string>();
  private readonly emitted = new Set<string>();
  /** Id used for the chunks of the message currently streaming in each slot. */
  private readonly openStreams = new Map<string, string>();
  /** The slot the host told us the tab belongs to (`setSlot` / bindings). Wins over everything else. */
  private slot: string | null;
  /** The chat core last read the history of, which is the one the user picked or the adapter auto-picked. */
  private attached: string | null = null;
  private connected = false;
  private disposed = false;
  /** Serializes work that may fetch history, so frames are handled in arrival order. */
  private chain: Promise<void> = Promise.resolve();

  constructor(options: KiroCrewAdapterOptions) {
    this.bindings = options.bindings;
    this.now = options.now ?? (() => Date.now());
    this.rereadDelayMs = options.rereadDelayMs ?? 2000;
    this.postChatBody = options.postChatBody ?? defaultPostChatBody;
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
   * Attaches the adapter to a chat when the host knows the slot of the tab. Today the panel passes `null`
   * (V-1 is unresolved): `getActiveSession()` auto-picks from `GET /api/chat/slots` when the list singles out
   * one chat, and otherwise the user picks one from the panel's picker.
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
    // 1. A slot the host told us about, or the chat core is already attached to (including the user's pick).
    const known = this.slot ?? this.attached;
    if (known !== null) return { sessionId: known };
    // 2. V-1: Crew documents no way for a tab to learn its own slot, so look at the list. If it does not
    //    single out one chat, return null and the panel asks the user. Errors surface as a notice.
    const infos = mapSlotInfos(await this.request(() => this.bindings.api.get(ROUTE_SLOTS)));
    return pickAutoSlot(infos) ?? null;
  }

  async listSessions(): Promise<SessionRef[]> {
    this.assertConnected();
    return mapSlots(await this.request(() => this.bindings.api.get(ROUTE_SLOTS)));
  }

  async getHistory(sessionId: string): Promise<{ messages: Message[]; completeness: HistoryCompleteness }> {
    try {
      const result = await this.fetchHistory(sessionId);
      // Core only reads the history of the chat it is attached to, so this is the chat the user (or the
      // auto-pick) chose. Remember it so a later `getActiveSession()` does not drop the choice.
      if (!this.disposed) this.attached = sessionId;
      return result;
    } catch (err) {
      if (err instanceof HostAdapterError && err.code === 'session_not_found' && this.attached === sessionId) {
        this.attached = null;
      }
      throw err;
    }
  }

  private async fetchHistory(sessionId: string): Promise<{ messages: Message[]; completeness: HistoryCompleteness }> {
    this.assertConnected();
    let payload: unknown;
    try {
      payload = await this.request(() => this.bindings.api.get(slotRoute(sessionId)));
    } catch (err) {
      const code = err instanceof HostAdapterError ? err.code : 'error';
      diag(`history ${sessionId}: FAILED (${code}: ${err instanceof Error ? err.message : String(err)})`);
      throw err;
    }
    const mapped = mapHistory(sessionId, payload, { fallbackTime: (id) => this.seenAt(id) });
    diag(`history ${sessionId}: ${mapped.messages.length} messages`);
    return mapped;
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
    // ADAPTER_INTERFACE 8: when unsure, report 'context-only'. The composer path is meant to end up in the
    // stored user message, but that has not been shown by the reload test (8.1, T-49). The user still has to
    // send the message, so `requiresUserSend` is true.
    return { ok: true, fidelity: 'context-only', requiresUserSend: true };
  }

  /**
   * Sends `text` as a user message now (design 5.5). Tries `POST /api/chat` first. If that fails, falls back
   * once to `openChat({ autoSend: true })`. Neither call is repeated, and the fallback is skipped when the
   * POST succeeded, so one request never produces two sends.
   */
  async sendNow(sessionId: string, text: string): Promise<SendResult> {
    this.assertConnected();
    let posted: unknown;
    try {
      const body = this.postChatBody(sessionId, text);
      posted = await this.request(() => this.bindings.api.post(ROUTE_CHAT, body));
    } catch (err) {
      return await this.sendWithLauncher(sessionId, text, toHostAdapterError(err));
    }
    const messageId = isRecord(posted) ? pickString(posted, ['message_id', 'messageId']) : undefined;
    return messageId === undefined ? { ok: true } : { ok: true, messageId };
  }

  private async sendWithLauncher(sessionId: string, text: string, postFailure: HostAdapterError): Promise<SendResult> {
    try {
      await this.bindings.openChat({ slotKey: sessionId, message: text, autoSend: true });
    } catch (err) {
      const failure = toHostAdapterError(err);
      // A rate limit here would make core retry the whole send, POST included. Report it as a plain error.
      const code = failure.code === 'rate_limited' ? 'host_error' : failure.code;
      throw new HostAdapterError(
        code,
        `${failure.message} (POST ${ROUTE_CHAT} also failed: ${postFailure.message})`,
        { cause: err },
      );
    }
    return { ok: true };
  }

  // ------------------------------------------------------------------- frames

  /**
   * Entry point for the dashboard WebSocket frames. The panel entry forwards `chat_chunk`, `chat_done`
   * and `chat_message` here. Unknown or malformed frames are ignored.
   */
  handleFrame(name: string, payload: unknown): void {
    if (!this.connected || this.disposed) {
      diag(`frame ${name}: dropped (adapter not connected)`);
      return;
    }
    const frame = parseFrame(name, payload);
    if (frame === undefined) {
      diag(`frame ${name}: dropped (no usable shape; keys=${payloadKeys(payload)})`);
      return;
    }
    // With `permissions.events: ["slots:user"]` Crew sends frames for every chat the user opened, not only
    // this one. Keep a frame only when it names the chat the panel follows; a frame without a slot could
    // belong to any chat, so it is dropped too.
    const current = this.slot ?? this.attached;
    if (frame.slot === undefined || current === null || frame.slot !== current) {
      // Chunks are frequent; log only the frames that end or carry a message.
      if (frame.kind !== 'chunk') diag(`frame ${name}: other chat (slot=${frame.slot ?? '-'}, following=${current ?? '-'})`);
      return;
    }
    const slot = frame.slot;
    if (frame.kind !== 'chunk') diag(`frame ${name}: kept (slot=${slot}, id=${frame.messageId ?? '-'})`);
    switch (frame.kind) {
      case 'chunk': {
        const messageId = frame.messageId ?? `stream:${slot}`;
        this.openStreams.set(slot, messageId);
        this.emit({ type: 'assistant_chunk', sessionId: slot, messageId, delta: frame.delta });
        return;
      }
      case 'done':
        this.enqueue(() => this.completeAssistant(slot, frame));
        // `chat_done` carries no text in Crew 0.12.2, and it may arrive before the reply is stored. Re-read
        // the whole chat now and once more a moment later, as switching chats does.
        this.enqueue(async () => this.requestReread(slot));
        this.laterReread(slot);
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
    // Not `getHistory`: a frame from another chat must not change which chat the panel is attached to.
    const { messages } = await this.fetchHistory(slot);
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

  private requestReread(slot: string): void {
    if (this.disposed || (this.slot ?? this.attached) !== slot) return;
    diag(`reread requested (${slot})`);
    this.emit({ type: 'history_reset', sessionId: slot });
  }

  /** One delayed re-read for a reply that is stored after its `chat_done`. */
  private laterReread(slot: string): void {
    if (this.rereadDelayMs <= 0) return;
    setTimeout(() => this.requestReread(slot), this.rereadDelayMs);
  }

  private enqueue(task: () => Promise<void>): void {
    this.chain = this.chain.then(task).catch((err: unknown) => {
      // Never log message text; the code and the host's own error message are enough.
      const code = err instanceof HostAdapterError ? err.code : 'error';
      diag(`frame task FAILED (${code}: ${err instanceof Error ? err.message : String(err)})`);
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
