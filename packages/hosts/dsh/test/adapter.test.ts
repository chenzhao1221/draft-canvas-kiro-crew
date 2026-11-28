import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HostAdapterError, type HostEvent } from '@draft-canvas/core';
import { COMPOSER_BUSY_MESSAGE, DshAdapter, MAX_LOAD_OLDER_CALLS } from '../src/adapter';
import { clearDiag, diagText } from '../src/diag';
import {
  FakeBindings,
  assistantEntry,
  settle,
  transientEntry,
  userEntry,
  type FakeBindingsOptions,
} from './support/fake-bindings';

/**
 * Adapter behaviour against a scripted window (design D§7). No DSH is involved: the bindings are in-memory
 * and every entry is built in `support/fake-bindings.ts`.
 */

function make(options: FakeBindingsOptions = {}) {
  const bindings = new FakeBindings(options);
  const adapter = new DshAdapter({ bindings });
  const events: HostEvent[] = [];
  adapter.subscribe((event) => events.push(event));
  return { bindings, adapter, events };
}

async function connected(options: FakeBindingsOptions = {}) {
  const made = make(options);
  await made.adapter.connect();
  await settle();
  made.events.length = 0; // drop the connection event; tests that care assert it themselves
  return made;
}

const U1 = userEntry('u1', 1, 'Write a poem.');
const A1 = assistantEntry('a1', 2, 'Roses are red.');

beforeEach(() => {
  window.localStorage.clear();
  clearDiag();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('identity and capabilities', () => {
  it('reports the DSH identity', () => {
    const { adapter } = make({ hostVersion: '0.2.2-rc.5' });
    expect(adapter.info).toEqual({
      id: 'dsh',
      displayName: 'DeepSeek Harness',
      hostVersion: '0.2.2-rc.5',
      adapterVersion: '0.1.0',
      interfaceVersion: '1',
    });
  });

  it('omits hostVersion when the bindings have none', () => {
    expect('hostVersion' in make().adapter.info).toBe(false);
  });

  it('reports capabilities from D§4.1 and keeps them constant across connect and dispose', async () => {
    const { adapter } = make({ composer: {}, withOpenPanel: true });
    const expected = {
      canReadFullHistory: true,
      canStreamTokens: false,
      canSendNow: true,
      canRewritePersistedUserMessage: true,
      canAppendToComposer: true,
      canAutoOpenPanel: true,
      hasHostStorage: true,
    };
    expect(adapter.capabilities).toEqual(expected);
    await adapter.connect();
    expect(adapter.capabilities).toEqual(expected);
    await adapter.dispose();
    expect(adapter.capabilities).toEqual(expected);
    expect(Object.isFrozen(adapter.capabilities)).toBe(true);
  });

  it('derives canAppendToComposer and canAutoOpenPanel from the bindings', () => {
    const { adapter } = make();
    expect(adapter.capabilities.canAppendToComposer).toBe(false);
    expect(adapter.capabilities.canAutoOpenPanel).toBe(false);
    expect(adapter.openPanel).toBeUndefined();
  });

  it('provides working-copy storage', () => {
    expect(make().adapter.storage).toBeDefined();
  });
});

describe('lifecycle', () => {
  it('does no I/O in the constructor', () => {
    const { bindings } = make();
    expect(bindings.retainCalls).toEqual([]);
    expect(bindings.listenerCount()).toBe(0);
  });

  it('rejects calls before connect() with not_connected', async () => {
    const { adapter } = make({ composer: {} });
    await expect(adapter.getActiveSession()).rejects.toMatchObject({ code: 'not_connected' });
    await expect(adapter.getHistory('s1')).rejects.toMatchObject({ code: 'not_connected' });
    await expect(adapter.sendNow('s1', 'x')).rejects.toMatchObject({ code: 'not_connected' });
    await expect(adapter.injectNextTurn('s1', 'x')).rejects.toMatchObject({ code: 'not_connected' });
  });

  it('retains the Session once, waits for ready and emits one connection event', async () => {
    const { bindings, adapter, events } = make();
    await adapter.connect();
    expect(bindings.retainCalls).toEqual(['s1']);
    expect(bindings.readyCalls).toBe(1);
    expect(bindings.listenerCount()).toBe(1);
    await settle();
    expect(events).toEqual([{ type: 'connection', state: 'connected' }]);
  });

  it('does not call listeners synchronously inside connect()', async () => {
    const { adapter, events } = make();
    const p = adapter.connect();
    expect(events).toEqual([]);
    await p;
    await settle();
    expect(events).toHaveLength(1);
  });

  it('connect() is idempotent, also when called concurrently', async () => {
    const { bindings, adapter, events } = make();
    await Promise.all([adapter.connect(), adapter.connect()]);
    await adapter.connect();
    await settle();
    expect(bindings.retainCalls).toHaveLength(1);
    expect(events.filter((e) => e.type === 'connection')).toHaveLength(1);
  });

  it('dispose() releases exactly once, is idempotent, and later calls reject not_connected', async () => {
    const { bindings, adapter } = await connected();
    await adapter.dispose();
    await adapter.dispose();
    expect(bindings.releaseCount).toBe(1);
    expect(bindings.listenerCount()).toBe(0);
    await expect(adapter.getActiveSession()).rejects.toMatchObject({ code: 'not_connected' });
    await expect(adapter.getHistory('s1')).rejects.toMatchObject({ code: 'not_connected' });
    await expect(adapter.connect()).rejects.toMatchObject({ code: 'not_connected' });
  });

  it('dispose() before connect() releases nothing and rejects later calls', async () => {
    const { bindings, adapter } = make();
    await adapter.dispose();
    expect(bindings.releaseCount).toBe(0);
    await expect(adapter.connect()).rejects.toMatchObject({ code: 'not_connected' });
  });

  it('dispose() while ready is pending releases once and connect() rejects', async () => {
    const bindings = new FakeBindings();
    const adapter = new DshAdapter({ bindings });
    const p = adapter.connect();
    const rejected = expect(p).rejects.toMatchObject({ code: 'not_connected' });
    await adapter.dispose();
    await rejected;
    expect(bindings.releaseCount).toBe(1);
    expect(bindings.listenerCount()).toBe(0);
  });

  it('a ready() failure rejects connect() as host_error and releases the reference', async () => {
    const { bindings, adapter } = make({ readyError: { code: 'session/not-found', message: 'gone' } });
    await expect(adapter.connect()).rejects.toMatchObject({ code: 'host_error' });
    expect(bindings.releaseCount).toBe(1);
    expect(bindings.listenerCount()).toBe(0);
  });

  it('a remote-access/denied failure of ready() becomes permission_denied', async () => {
    const { adapter } = make({ readyError: { code: 'remote-access/denied', message: 'no' } });
    await expect(adapter.connect()).rejects.toMatchObject({ code: 'permission_denied' });
  });

  it('a plain Error from ready() becomes host_error', async () => {
    const { adapter } = make({ readyError: new Error('boom') });
    const err = await adapter.connect().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HostAdapterError);
    expect((err as HostAdapterError).code).toBe('host_error');
  });

  it('getActiveSession returns the bound Session with its title', async () => {
    const { adapter } = await connected({ sessionTitle: 'Poem' });
    await expect(adapter.getActiveSession()).resolves.toEqual({ sessionId: 's1', title: 'Poem' });
  });

  it('getActiveSession omits the title when there is none', async () => {
    const { adapter } = await connected();
    await expect(adapter.getActiveSession()).resolves.toEqual({ sessionId: 's1' });
  });

  it('rejects another sessionId with session_not_found', async () => {
    const { adapter } = await connected({ composer: {} });
    await expect(adapter.getHistory('other')).rejects.toMatchObject({ code: 'session_not_found' });
    await expect(adapter.sendNow('other', 'x')).rejects.toMatchObject({ code: 'session_not_found' });
    await expect(adapter.injectNextTurn('other', 'x')).rejects.toMatchObject({ code: 'session_not_found' });
  });
});

describe('history and paging', () => {
  it('folds the window into messages and reports full when nothing is left to page', async () => {
    const { adapter, bindings } = await connected({ entries: [U1, transientEntry(3), A1] });
    const history = await adapter.getHistory('s1');
    expect(history.completeness).toBe('full');
    expect(history.messages.map((m) => [m.id, m.role, m.text])).toEqual([
      ['u1', 'user', 'Write a poem.'],
      ['a1', 'assistant', 'Roses are red.'],
    ]);
    expect(bindings.loadOlderCalls).toBe(0);
  });

  it('pages with loadOlder until hasMore is false and returns oldest first', async () => {
    const { adapter, bindings, events } = await connected({
      entries: [userEntry('u3', 5, 'three'), assistantEntry('a3', 6, 'reply three')],
      olderPages: [
        [userEntry('u2', 3, 'two'), assistantEntry('a2', 4, 'reply two')],
        [userEntry('u1', 1, 'one'), assistantEntry('a1', 2, 'reply one')],
      ],
    });
    const history = await adapter.getHistory('s1');
    expect(bindings.loadOlderCalls).toBe(2);
    expect(history.completeness).toBe('full');
    expect(history.messages.map((m) => m.id)).toEqual(['u1', 'a1', 'u2', 'a2', 'u3', 'a3']);
    await settle();
    expect(events).toEqual([]); // the adapter's own paging is not a conversation event
  });

  it('reports a window when paging stops making progress', async () => {
    const { adapter, bindings } = await connected({ entries: [U1], stuckPaging: true });
    const history = await adapter.getHistory('s1');
    expect(history.completeness).toBe('window');
    expect(bindings.loadOlderCalls).toBe(1);
  });

  it(`stops after ${MAX_LOAD_OLDER_CALLS} loadOlder calls`, async () => {
    const pages = Array.from({ length: MAX_LOAD_OLDER_CALLS + 20 }, (_, i) => [userEntry(`p${i}`, 1000 - i, `page ${i}`)]);
    const { adapter, bindings } = await connected({ entries: [U1], olderPages: pages });
    const history = await adapter.getHistory('s1');
    expect(bindings.loadOlderCalls).toBe(MAX_LOAD_OLDER_CALLS);
    expect(history.completeness).toBe('window');
  });

  it('maps a loadOlder failure to a HostAdapterError and clears the paging flag', async () => {
    const { adapter, bindings, events } = await connected({
      entries: [U1],
      olderPages: [[userEntry('u0', 0, 'old')]],
      loadOlderError: new Error('offline'),
    });
    await expect(adapter.getHistory('s1')).rejects.toMatchObject({ code: 'host_error' });
    // A prepend after the failed call is not "expected" any more.
    bindings.prepend([userEntry('u-1', -1, 'older')], true);
    await settle();
    expect(events).toEqual([{ type: 'history_reset', sessionId: 's1' }]);
  });

  it('does not put message text into the diagnostics', async () => {
    const { adapter } = await connected({ entries: [userEntry('u1', 1, 'SECRET-TEXT')] });
    await adapter.getHistory('s1');
    expect(diagText('')).not.toContain('SECRET-TEXT');
  });
});

describe('live events', () => {
  it('emits user_message and assistant_done once each, in order', async () => {
    const { bindings, events } = await connected();
    bindings.append(U1);
    bindings.append(A1);
    await settle();
    expect(events.map((e) => e.type)).toEqual(['user_message', 'assistant_done']);
    expect(events[0]).toMatchObject({ sessionId: 's1', message: { id: 'u1', role: 'user', text: 'Write a poem.', complete: true } });
    expect(events[1]).toMatchObject({ sessionId: 's1', message: { id: 'a1', role: 'assistant', text: 'Roses are red.' } });
  });

  it('emits assistant_done for settle-assistant and nothing for transient appends', async () => {
    const { bindings, events } = await connected({ entries: [U1] });
    bindings.append(transientEntry(3));
    bindings.settle(A1);
    await settle();
    expect(events.map((e) => e.type)).toEqual(['assistant_done']);
  });

  it('does not emit system-sourced user messages', async () => {
    const { bindings, events } = await connected();
    bindings.append(userEntry('ctx1', 1, 'Today is Tuesday.', 'runtime-context'));
    await settle();
    expect(events).toEqual([]);
  });

  it('never emits assistant_chunk', async () => {
    const { bindings, events } = await connected({ entries: [U1] });
    bindings.append(transientEntry(3), transientEntry(4));
    await settle();
    expect(events.some((e) => e.type === 'assistant_chunk')).toBe(false);
  });

  it('emits one history_reset for a replace, a foreign prepend and a revision gap', async () => {
    const { bindings, events } = await connected({ entries: [U1, A1] });
    bindings.replace([U1]);
    await settle();
    bindings.prepend([userEntry('u0', 0, 'older')], true);
    await settle();
    bindings.skipRevision();
    bindings.append(assistantEntry('a2', 9, 'later'));
    await settle();
    expect(events).toEqual([
      { type: 'history_reset', sessionId: 's1' },
      { type: 'history_reset', sessionId: 's1' },
      { type: 'history_reset', sessionId: 's1' },
    ]);
  });

  it('does not replay old messages after a replacement window', async () => {
    const { bindings, events } = await connected({ entries: [U1, A1] });
    bindings.replace([U1, A1, userEntry('u2', 3, 'more')]);
    await settle();
    expect(events).toEqual([{ type: 'history_reset', sessionId: 's1' }]);
  });

  it('isolates a throwing listener and keeps delivering', async () => {
    const { bindings, adapter } = await connected();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const seen: HostEvent[] = [];
    adapter.subscribe(() => {
      throw new Error('listener bug');
    });
    adapter.subscribe((e) => seen.push(e));
    bindings.append(U1);
    await settle();
    expect(seen.map((e) => e.type)).toEqual(['user_message']);
    expect(error).toHaveBeenCalled();
  });

  it('stops delivering to an unsubscribed listener', async () => {
    const { bindings, adapter } = await connected();
    const seen: HostEvent[] = [];
    const off = adapter.subscribe((e) => seen.push(e));
    off();
    bindings.append(U1);
    await settle();
    expect(seen).toEqual([]);
  });

  it('ignores window changes after dispose', async () => {
    const { bindings, adapter, events } = await connected();
    await adapter.dispose();
    bindings.append(U1);
    await settle();
    expect(events).toEqual([]);
  });
});

describe('sendNow', () => {
  it('calls prompt once with the text and resolves { ok: true } without a messageId', async () => {
    const { adapter, bindings } = await connected();
    await expect(adapter.sendNow('s1', 'Rewrite this.')).resolves.toEqual({ ok: true });
    expect(bindings.promptCalls).toEqual([{ sessionId: 's1', text: 'Rewrite this.' }]);
  });

  it('delivers the persisted user message through the window, not synthetically', async () => {
    const { adapter, bindings, events } = await connected();
    await adapter.sendNow('s1', 'Rewrite this.');
    await settle();
    expect(events).toEqual([]);
    bindings.append(userEntry('u9', 7, 'Rewrite this.'));
    await settle();
    expect(events).toEqual([
      expect.objectContaining({ type: 'user_message', message: expect.objectContaining({ id: 'u9', text: 'Rewrite this.' }) }),
    ]);
  });

  it('does not call listeners inside the sendNow call, even when the window changes during prompt', async () => {
    const { adapter, bindings } = await connected();
    let inCall = false;
    let reentrant = false;
    adapter.subscribe(() => {
      if (inCall) reentrant = true;
    });
    bindings.onPrompt = (text) => bindings.append(userEntry('u9', 7, text));
    inCall = true;
    const pending = adapter.sendNow('s1', 'go');
    inCall = false;
    await pending;
    await settle();
    expect(reentrant).toBe(false);
    expect(bindings.promptCalls).toHaveLength(1);
  });

  it.each([
    ['remote-access/denied', 'permission_denied', undefined],
    ['gateway/peer-disposed', 'not_connected', undefined],
    ['session/agent-busy', 'host_error', true],
    ['something/else', 'host_error', undefined],
  ] as const)('maps the failure %s to %s without retrying', async (code, expectedCode, retryable) => {
    const { adapter, bindings } = await connected({ promptResult: { ok: false, error: { code, message: 'msg' } } });
    const err = (await adapter.sendNow('s1', 'x').catch((e: unknown) => e)) as HostAdapterError;
    expect(err).toBeInstanceOf(HostAdapterError);
    expect(err.code).toBe(expectedCode);
    expect(err.options.retryable).toBe(retryable);
    expect(bindings.promptCalls).toHaveLength(1);
  });

  it('maps a thrown prompt to a HostAdapterError', async () => {
    const { adapter, bindings } = await connected();
    bindings.prompt = async () => {
      throw new Error('socket closed');
    };
    await expect(adapter.sendNow('s1', 'x')).rejects.toMatchObject({ code: 'host_error' });
  });
});

describe('injectNextTurn', () => {
  const FENCE = '```draft-changelog id="d1" from=1 to=2\n*** Begin Patch\n*** End Patch\n```';

  it('sets the draft to the text when the composer is empty', async () => {
    const { adapter, bindings } = await connected({ composer: { draft: '' } });
    const result = await adapter.injectNextTurn('s1', FENCE);
    expect(bindings.setDraftCalls).toEqual([FENCE]);
    expect(result).toMatchObject({ ok: true, fidelity: 'persisted', requiresUserSend: true });
    expect(typeof result.detail).toBe('string');
  });

  it('appends after the typed text, trimmed, with one blank line', async () => {
    const { adapter, bindings } = await connected({ composer: { draft: 'Please tighten this.  \n' } });
    await adapter.injectNextTurn('s1', FENCE);
    expect(bindings.setDraftCalls).toEqual([`Please tighten this.\n\n${FENCE}`]);
    expect(bindings.inputState.draft).toBe(`Please tighten this.\n\n${FENCE}`);
  });

  it('treats a whitespace-only draft as empty', async () => {
    const { adapter, bindings } = await connected({ composer: { draft: '  \n ' } });
    await adapter.injectNextTurn('s1', FENCE);
    expect(bindings.setDraftCalls).toEqual([FENCE]);
  });

  it('inserts at the caret instead of setDraft when reference chips are present', async () => {
    const { adapter, bindings } = await connected({ composer: { draft: 'See [chip]', occurrences: [{}] } });
    await adapter.injectNextTurn('s1', FENCE);
    expect(bindings.setDraftCalls).toEqual([]);
    expect(bindings.captureCalls).toBe(1);
    expect(bindings.insertCalls).toEqual([{ text: `\n\n${FENCE}`, span: { start: 10, end: 10, draftRev: 0 } }]);
  });

  it('rejects host_error and changes nothing when insertText returns false', async () => {
    const { adapter, bindings } = await connected({ composer: { draft: 'x', occurrences: [{}] }, insertAccepted: false });
    await expect(adapter.injectNextTurn('s1', FENCE)).rejects.toMatchObject({ code: 'host_error' });
    expect(bindings.inputState.draft).toBe('x');
    expect(bindings.setDraftCalls).toEqual([]);
  });

  it.each(['adjudicating', 'claimed', 'submitting', 'sending'] as const)(
    'rejects host_error and changes nothing while the composer phase is %s',
    async (phase) => {
      const { adapter, bindings } = await connected({ composer: { draft: 'typing', phase } });
      const err = (await adapter.injectNextTurn('s1', FENCE).catch((e: unknown) => e)) as HostAdapterError;
      expect(err).toBeInstanceOf(HostAdapterError);
      expect(err.code).toBe('host_error');
      expect(err.message).toBe(COMPOSER_BUSY_MESSAGE);
      expect(bindings.setDraftCalls).toEqual([]);
      expect(bindings.insertCalls).toEqual([]);
      expect(bindings.inputState.draft).toBe('typing');
    },
  );

  it('rejects unsupported when the bindings have no composer', async () => {
    const { adapter, bindings } = await connected();
    await expect(adapter.injectNextTurn('s1', FENCE)).rejects.toMatchObject({ code: 'unsupported' });
    expect(bindings.promptCalls).toEqual([]);
  });

  it('never sends: the prompt is not called', async () => {
    const { adapter, bindings } = await connected({ composer: {} });
    await adapter.injectNextTurn('s1', FENCE);
    expect(bindings.promptCalls).toEqual([]);
  });

  it('maps a throwing composer to host_error', async () => {
    const { adapter, bindings } = await connected({ composer: {} });
    bindings.composer!.setDraft = () => {
      throw new Error('input unmounted');
    };
    await expect(adapter.injectNextTurn('s1', FENCE)).rejects.toMatchObject({ code: 'host_error' });
  });
});

describe('openPanel', () => {
  it('calls the binding once', async () => {
    const { adapter, bindings } = await connected({ withOpenPanel: true });
    await adapter.openPanel!();
    expect(bindings.openPanelCalls).toBe(1);
  });

  it('swallows a failure of the binding', async () => {
    const { adapter, bindings } = await connected({ withOpenPanel: true });
    bindings.openPanelThrows = true;
    await expect(adapter.openPanel!()).resolves.toBeUndefined();
  });

  it('rejects not_connected after dispose', async () => {
    const { adapter } = await connected({ withOpenPanel: true });
    await adapter.dispose();
    await expect(adapter.openPanel!()).rejects.toMatchObject({ code: 'not_connected' });
  });
});

describe('storage', () => {
  it('round-trips a working copy under the DSH prefix', async () => {
    const { adapter } = make();
    const copy = {
      sessionId: 's1',
      draftId: 'd1',
      baseVersion: 1,
      baseHash: 'h',
      text: 'edited',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    await adapter.storage.save(copy);
    expect(window.localStorage.key(0)).toMatch(/^draft-canvas:dsh:v1:wc:/);
    await expect(adapter.storage.load('s1', 'd1')).resolves.toEqual(copy);
  });
});
