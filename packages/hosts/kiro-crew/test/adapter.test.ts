import { beforeEach, describe, expect, it } from 'vitest';
import { HostAdapterError, type HostEvent } from '@draft-canvas/core';
import { COMPOSER_SEPARATOR, KiroCrewAdapter, ROUTE_CHAT, ROUTE_SLOTS, slotRoute } from '../src/adapter';
import { FakeBindings, errorWith, loadFixture, settle } from './support/bindings';

interface HistoryFixture {
  slot: string;
  responses: Record<string, unknown>;
  slots: Record<string, unknown>;
}

const fixture = loadFixture<HistoryFixture>('history');
const SLOT = fixture.slot;

/**
 * Adapter behaviour against synthetic Gateway/WebSocket traffic (T-47). No Gateway is contacted: the
 * bindings are in-memory and every payload comes from `test/fixtures`, which is compiled from the docs.
 */

function make(options: { slotKey?: string | null; hostVersion?: string } = {}) {
  const bindings = new FakeBindings(options);
  const adapter = new KiroCrewAdapter({
    bindings,
    now: () => Date.parse('2026-01-01T00:00:00.000Z'),
    rereadDelayMs: 0,
  });
  const events: HostEvent[] = [];
  adapter.subscribe((event) => events.push(event));
  return { bindings, adapter, events };
}

async function connected(options: { slotKey?: string | null } = {}) {
  const made = make(options);
  await made.adapter.connect();
  return made;
}

beforeEach(() => {
  window.localStorage.clear();
});

describe('lifecycle and info', () => {
  it('reports the Kiro Crew identity and capabilities from the design', async () => {
    const { adapter } = make({ hostVersion: '0.12.2' });
    expect(adapter.info).toEqual({
      id: 'kiro-crew',
      displayName: 'Kiro Crew',
      hostVersion: '0.12.2',
      adapterVersion: '0.1.0',
      interfaceVersion: '1',
    });
    expect(adapter.capabilities).toEqual({
      canReadFullHistory: false,
      canStreamTokens: true,
      canSendNow: true,
      canRewritePersistedUserMessage: false,
      canAppendToComposer: true,
      canAutoOpenPanel: false,
      hasHostStorage: true,
    });
  });

  it('rejects calls before connect() and after dispose() with not_connected', async () => {
    const { adapter } = make();
    await expect(adapter.getActiveSession()).rejects.toMatchObject({ code: 'not_connected' });
    await adapter.connect();
    await adapter.dispose();
    await expect(adapter.listSessions()).rejects.toMatchObject({ code: 'not_connected' });
  });

  it('emits session_changed in a microtask when the host sets a slot', async () => {
    const { adapter, events } = await connected();
    adapter.setSlot('slot-a');
    expect(events).toHaveLength(0);
    await settle();
    expect(events).toEqual([{ type: 'session_changed', session: { sessionId: 'slot-a' } }]);
  });
});

describe('sessions and history', () => {
  it('uses the slot the host supplied without asking the Gateway', async () => {
    const { adapter, bindings } = await connected({ slotKey: 'slot-a' });
    await expect(adapter.getActiveSession()).resolves.toEqual({ sessionId: 'slot-a' });
    expect(bindings.api.calls).toHaveLength(0);
  });

  it('auto-picks the only current chat from the slot list', async () => {
    const { adapter, bindings } = await connected();
    bindings.api.on(ROUTE_SLOTS, fixture.slots['objects']);
    await expect(adapter.getActiveSession()).resolves.toEqual({ sessionId: 'slot-a', title: 'Lighthouse chat' });
    expect(bindings.api.calls).toEqual([{ method: 'get', path: ROUTE_SLOTS }]);
  });

  it('returns null and leaves the choice to the user when the list is ambiguous', async () => {
    const { adapter, bindings } = await connected();
    bindings.api.on(ROUTE_SLOTS, fixture.slots['ambiguous']);
    await expect(adapter.getActiveSession()).resolves.toBeNull();
  });

  it('remembers the chat whose history was read', async () => {
    const { adapter, bindings } = await connected();
    bindings.api.on(slotRoute('slot-b'), fixture.responses['wrapped-messages']);
    bindings.api.on(ROUTE_SLOTS, fixture.slots['ambiguous']);

    await adapter.getHistory('slot-b');
    await expect(adapter.getActiveSession()).resolves.toEqual({ sessionId: 'slot-b' });
  });

  it('lists sessions from GET /api/chat/slots', async () => {
    const { adapter, bindings } = await connected();
    bindings.api.on(ROUTE_SLOTS, fixture.slots['bare-list']);
    await expect(adapter.listSessions()).resolves.toEqual([{ sessionId: 'slot-a' }, { sessionId: 'slot-b' }]);
  });

  it('maps the history response and always reports a window', async () => {
    const { adapter, bindings } = await connected({ slotKey: SLOT });
    bindings.api.on(slotRoute(SLOT), fixture.responses['wrapped-messages']);

    const history = await adapter.getHistory(SLOT);
    expect(history.completeness).toBe('window');
    expect(history.messages.map((message) => message.text)).toEqual(['Hello', 'Hi']);
    expect(bindings.api.calls[0]).toEqual({ method: 'get', path: slotRoute(SLOT) });
  });

  it('maps a 404 on history to session_not_found and forgets the attached chat', async () => {
    const { adapter, bindings } = await connected();
    bindings.api.on(slotRoute('slot-b'), fixture.responses['wrapped-messages']);
    await adapter.getHistory('slot-b');

    bindings.api.failWith(slotRoute('slot-b'), errorWith('No such chat', { status: 404 }));
    await expect(adapter.getHistory('slot-b')).rejects.toMatchObject({ code: 'session_not_found' });

    bindings.api.on(ROUTE_SLOTS, fixture.slots['objects']);
    await expect(adapter.getActiveSession()).resolves.toEqual({ sessionId: 'slot-a', title: 'Lighthouse chat' });
  });
});

describe('frames', () => {
  it('emits assistant_chunk for chat_chunk with the frame id', async () => {
    const { adapter, events } = await connected({ slotKey: SLOT });
    adapter.handleFrame('chat_chunk', { slot: SLOT, message_id: 'm1', delta: 'Once upon' });
    expect(events).toEqual([{ type: 'assistant_chunk', sessionId: SLOT, messageId: 'm1', delta: 'Once upon' }]);
  });

  it('falls back to stream:<slot> when a chunk has no message id', async () => {
    const { adapter, events } = await connected({ slotKey: SLOT });
    adapter.handleFrame('chat_chunk', { slot: SLOT, delta: 'Hi' });
    expect(events[0]).toEqual({ type: 'assistant_chunk', sessionId: SLOT, messageId: `stream:${SLOT}`, delta: 'Hi' });
  });

  it('ignores frames while no chat is attached', async () => {
    const { adapter, events } = await connected();
    adapter.handleFrame('chat_chunk', { delta: 'Hi' });
    adapter.handleFrame('chat_done', { message_id: 'm1', text: 'Done' });
    await settle();
    expect(events).toHaveLength(0);
  });

  it('drops frames for another chat and frames that name no chat', async () => {
    const { adapter, events } = await connected({ slotKey: SLOT });
    adapter.handleFrame('chat_chunk', { slot: 'some-other-chat', message_id: 'x1', delta: 'Not ours' });
    adapter.handleFrame('chat_done', { slot: 'some-other-chat', message_id: 'x1', text: 'Not ours.' });
    adapter.handleFrame('chat_chunk', { message_id: 'x2', delta: 'No slot' });
    adapter.handleFrame('chat_done', { message_id: 'x2', text: 'No slot.' });
    await settle();
    expect(events).toHaveLength(0);
  });

  it('emits one assistant_done for a chat_message followed by chat_done with the same id', async () => {
    const { adapter, events } = await connected({ slotKey: SLOT });
    adapter.handleFrame('chat_message', { slot: SLOT, id: 'm1', role: 'assistant', text: 'Full reply.' });
    adapter.handleFrame('chat_done', { slot: SLOT, message_id: 'm1', text: 'Full reply.' });
    await settle();

    const done = events.filter((event) => event.type === 'assistant_done');
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({ sessionId: SLOT, message: { id: 'm1', role: 'assistant', text: 'Full reply.' } });
  });

  it('falls back to the persisted history when chat_done carries no text, still emitting once', async () => {
    const { adapter, bindings, events } = await connected({ slotKey: SLOT });
    bindings.api.on(slotRoute(SLOT), {
      messages: [
        { id: 'u1', role: 'user', text: 'Hello', created_at: '2026-01-01T00:00:00.000Z' },
        { id: 'a1', role: 'assistant', text: 'Persisted reply.', created_at: '2026-01-01T00:00:01.000Z' },
      ],
    });

    adapter.handleFrame('chat_done', { slot: SLOT, message_id: 'a1' });
    adapter.handleFrame('chat_done', { slot: SLOT, message_id: 'a1' });
    await settle();

    const done = events.filter((event) => event.type === 'assistant_done');
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({ message: { id: 'a1', text: 'Persisted reply.' } });
    expect(bindings.api.calls.some((call) => call.path === slotRoute(SLOT))).toBe(true);
  });

  it('asks core to rebuild when the streamed id differs from the persisted one', async () => {
    const { adapter, bindings, events } = await connected({ slotKey: SLOT });
    bindings.api.on(slotRoute(SLOT), fixture.responses['wrapped-messages']);

    adapter.handleFrame('chat_chunk', { slot: SLOT, message_id: `stream:${SLOT}`, delta: 'Hel' });
    adapter.handleFrame('chat_chunk', { slot: SLOT, message_id: `stream:${SLOT}`, delta: 'lo\n' });
    adapter.handleFrame('chat_done', { slot: SLOT, message_id: 'a1' });
    await settle();

    expect(events.map((event) => event.type)).toEqual([
      'assistant_chunk',
      'assistant_chunk',
      'assistant_done',
      'history_reset', // the streamed id differed
      'history_reset', // the re-read every chat_done asks for (0.1.10)
    ]);
  });

  it('asks for a full re-read on chat_done even when history still ends with an old reply (0.1.10)', async () => {
    const { adapter, bindings, events } = await connected({ slotKey: SLOT });
    // The reply is not stored yet when chat_done arrives: history still ends with the previous one.
    bindings.api.on(slotRoute(SLOT), {
      messages: [{ id: 'a0', role: 'assistant', text: 'Previous reply.', created_at: '2026-01-01T00:00:00.000Z' }],
    });
    adapter.handleFrame('chat_done', { slot: SLOT });
    await settle();
    expect(events.some((event) => event.type === 'history_reset' && event.sessionId === SLOT)).toBe(true);
  });

  it('emits one user_message for a user chat_message', async () => {
    const { adapter, events } = await connected({ slotKey: SLOT });
    adapter.handleFrame('chat_message', { slot: SLOT, id: 'u1', role: 'user', text: 'My message' });
    adapter.handleFrame('chat_message', { slot: SLOT, id: 'u1', role: 'user', text: 'My message' });
    await settle();

    const user = events.filter((event) => event.type === 'user_message');
    expect(user).toHaveLength(1);
    expect(user[0]).toMatchObject({ message: { id: 'u1', role: 'user', text: 'My message', complete: true } });
  });

  it('ignores unknown frames and malformed payloads', async () => {
    const { adapter, events } = await connected({ slotKey: SLOT });
    adapter.handleFrame('chat_typing', { slot: SLOT });
    adapter.handleFrame('chat_chunk', { slot: SLOT, delta: '' });
    adapter.handleFrame('chat_done', 'not an object');
    await settle();
    expect(events).toHaveLength(0);
  });
});

describe('injectNextTurn', () => {
  it('appends to the composer with a blank line and reports context-only', async () => {
    const { adapter, bindings } = await connected({ slotKey: SLOT });
    const result = await adapter.injectNextTurn(SLOT, '```draft-changelog id="d1" ...```');

    expect(bindings.chats).toEqual([
      { slotKey: SLOT, message: `${COMPOSER_SEPARATOR}\`\`\`draft-changelog id="d1" ...\`\`\``, autoSend: false },
    ]);
    expect(result).toEqual({ ok: true, fidelity: 'context-only', requiresUserSend: true });
  });

  it('maps a launcher failure to host_error', async () => {
    const { adapter, bindings } = await connected({ slotKey: SLOT });
    bindings.openChatError = errorWith('launcher failed', { status: 500 });
    await expect(adapter.injectNextTurn(SLOT, 'text')).rejects.toMatchObject({ code: 'host_error' });
  });
});

describe('sendNow', () => {
  it('posts { slot, text } and does not touch the launcher on success', async () => {
    const { adapter, bindings } = await connected({ slotKey: SLOT });
    bindings.api.on(ROUTE_CHAT, { message_id: 'u9' });

    await expect(adapter.sendNow(SLOT, 'rewrite text')).resolves.toEqual({ ok: true, messageId: 'u9' });
    expect(bindings.api.calls).toEqual([{ method: 'post', path: ROUTE_CHAT, body: { slot: SLOT, text: 'rewrite text' } }]);
    expect(bindings.chats).toHaveLength(0);
  });

  it('succeeds without a message id when the response has none', async () => {
    const { adapter, bindings } = await connected({ slotKey: SLOT });
    bindings.api.on(ROUTE_CHAT, { ok: true });
    await expect(adapter.sendNow(SLOT, 'text')).resolves.toEqual({ ok: true });
  });

  it('falls back once to openChat({ autoSend: true }) when the POST fails', async () => {
    const { adapter, bindings } = await connected({ slotKey: SLOT });
    bindings.api.failWith(ROUTE_CHAT, errorWith('Forbidden', { status: 403 }));

    await expect(adapter.sendNow(SLOT, 'text')).resolves.toEqual({ ok: true });
    expect(bindings.chats).toEqual([{ slotKey: SLOT, message: 'text', autoSend: true }]);
    expect(bindings.api.calls.filter((call) => call.path === ROUTE_CHAT)).toHaveLength(1);
  });

  it('reports host_error, not rate_limited, when both attempts fail', async () => {
    const { adapter, bindings } = await connected({ slotKey: SLOT });
    bindings.api.failWith(ROUTE_CHAT, errorWith('Slow down', { status: 429, retryAfter: 1 }));
    bindings.openChatError = errorWith('Slow down too', { status: 429 });

    const failure = await adapter.sendNow(SLOT, 'text').catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(HostAdapterError);
    expect(failure).toMatchObject({ code: 'host_error' });
    expect((failure as HostAdapterError).message).toContain('also failed');
    expect(bindings.chats).toHaveLength(1);
  });

  it('uses a caller-supplied body once the real one is known', async () => {
    const bindings = new FakeBindings({ slotKey: SLOT });
    const adapter = new KiroCrewAdapter({
      bindings,
      postChatBody: (slot, text) => ({ slot_key: slot, message: text, auto_send: true }),
    });
    await adapter.connect();
    bindings.api.on(ROUTE_CHAT, {});

    await adapter.sendNow(SLOT, 'text');
    expect(bindings.api.calls[0]?.body).toEqual({ slot_key: SLOT, message: 'text', auto_send: true });
  });
});
