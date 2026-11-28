import { describe, expect, it } from 'vitest';
import type { DshChange, DshEntry } from '../src/bindings';
import { createChangeTracker, type TrackedWindow } from '../src/window-diff';

const SID = 's1';

function userEntry(id: string, seq: number, text: string, kind = 'user'): DshEntry {
  return { type: 'event', event: { type: 'user/message', seq, time: 1700000000000 + seq, data: { id, source: { kind }, content: [{ type: 'text', text }] } } };
}
function assistantEntry(id: string, seq: number, text: string): DshEntry {
  return { type: 'event', event: { type: 'assistant/message', seq, time: 1700000000000 + seq, data: { message: { id, content: [{ type: 'text', text }] } } } };
}
function transientEntry(seq: number): DshEntry {
  return { type: 'transient', event: { type: 'assistant/live-chunk', seq, time: 1, data: { attemptId: 'a', turn: 1, step: 1, chunk: { type: 'text-delta', index: 0, text: 'x' } } } };
}
function win(revision: number, entries: DshEntry[], change: DshChange): TrackedWindow {
  return { revision, entries, change };
}

const U1 = userEntry('u1', 1, 'hello');
const A1 = assistantEntry('a1', 2, 'reply');

describe('createChangeTracker', () => {
  it('baseline emits nothing and records the revision and ids', () => {
    const t = createChangeTracker(SID);
    t.baseline(win(5, [U1, A1], { kind: 'replace', entries: [U1, A1] }));
    expect(t.lastRevision()).toBe(5);
    expect([...t.emitted()].sort()).toEqual(['a1', 'u1']);
  });

  it('append of a user message emits user_message', () => {
    const t = createChangeTracker(SID);
    t.baseline(win(1, [], { kind: 'replace', entries: [] }));
    const ev = t.apply(win(2, [U1], { kind: 'append', entries: [U1] }));
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ type: 'user_message', message: { id: 'u1', role: 'user', text: 'hello', complete: true } });
    expect(t.lastRevision()).toBe(2);
  });

  it('settle-assistant emits assistant_done once; transient appends emit nothing', () => {
    const t = createChangeTracker(SID);
    t.baseline(win(1, [U1], { kind: 'replace', entries: [U1] }));
    const tr = transientEntry(2);
    expect(t.apply(win(2, [U1, tr], { kind: 'append', entries: [tr] }))).toEqual([]);
    const ev = t.apply(win(3, [U1, A1], { kind: 'settle-assistant', attemptId: 'a', entry: A1 }));
    expect(ev).toEqual([{ type: 'assistant_done', message: expect.objectContaining({ id: 'a1', role: 'assistant', text: 'reply' }) }]);
  });

  it('settle-assistant without an entry (discarded attempt) emits nothing and advances the revision', () => {
    const t = createChangeTracker(SID);
    t.baseline(win(1, [U1], { kind: 'replace', entries: [U1] }));
    expect(t.apply(win(2, [U1], { kind: 'settle-assistant', attemptId: 'a' }))).toEqual([]);
    expect(t.lastRevision()).toBe(2);
  });

  it('does not announce a message twice (repeated settle, repeated append)', () => {
    const t = createChangeTracker(SID);
    t.baseline(win(1, [U1], { kind: 'replace', entries: [U1] }));
    expect(t.apply(win(2, [U1, A1], { kind: 'settle-assistant', attemptId: 'a', entry: A1 }))).toHaveLength(1);
    expect(t.apply(win(3, [U1, A1], { kind: 'settle-assistant', attemptId: 'a', entry: A1 }))).toEqual([]);
    expect(t.apply(win(4, [U1, A1], { kind: 'append', entries: [U1] }))).toEqual([]);
    expect(t.lastRevision()).toBe(4);
  });

  it('does not announce messages already in the baseline when they arrive again', () => {
    const t = createChangeTracker(SID);
    t.baseline(win(1, [U1], { kind: 'replace', entries: [U1] }));
    expect(t.apply(win(2, [U1], { kind: 'append', entries: [U1] }))).toEqual([]);
  });

  it('does not announce system-sourced user/message events, but remembers them', () => {
    const t = createChangeTracker(SID);
    t.baseline(win(1, [], { kind: 'replace', entries: [] }));
    const ctx = userEntry('ctx', 1, 'context', 'runtime-context');
    expect(t.apply(win(2, [ctx], { kind: 'append', entries: [ctx] }))).toEqual([]);
    expect(t.emitted().has('ctx')).toBe(true);
  });

  it('announces a retry-sourced user message as a user message', () => {
    const t = createChangeTracker(SID);
    t.baseline(win(1, [], { kind: 'replace', entries: [] }));
    const r = userEntry('r1', 1, 'again', 'retry');
    expect(t.apply(win(2, [r], { kind: 'append', entries: [r] }))[0]).toMatchObject({ type: 'user_message', message: { id: 'r1' } });
  });

  it('a prepend during paging rebaselines and emits nothing', () => {
    const t = createChangeTracker(SID);
    const old = userEntry('old', 0, 'older');
    t.baseline(win(1, [U1], { kind: 'replace', entries: [U1] }));
    expect(t.apply(win(2, [old, U1], { kind: 'prepend', entries: [old] }), true)).toEqual([]);
    expect(t.lastRevision()).toBe(2);
    expect(t.emitted().has('old')).toBe(true);
    // the next live append still works from the new baseline
    expect(t.apply(win(3, [old, U1, A1], { kind: 'append', entries: [A1] }))).toHaveLength(1);
  });

  it('a prepend nobody asked for emits one history_reset', () => {
    const t = createChangeTracker(SID);
    const old = userEntry('old', 0, 'older');
    t.baseline(win(1, [U1], { kind: 'replace', entries: [U1] }));
    expect(t.apply(win(2, [old, U1], { kind: 'prepend', entries: [old] }), false)).toEqual([{ type: 'history_reset' }]);
    expect(t.emitted().has('old')).toBe(true);
  });

  it('replace emits one history_reset and rebaselines', () => {
    const t = createChangeTracker(SID);
    t.baseline(win(1, [U1], { kind: 'replace', entries: [U1] }));
    expect(t.apply(win(2, [A1], { kind: 'replace', entries: [A1] }))).toEqual([{ type: 'history_reset' }]);
    expect([...t.emitted()]).toEqual(['a1']);
    expect(t.lastRevision()).toBe(2);
  });

  it('a revision gap emits one history_reset, even for an append', () => {
    const t = createChangeTracker(SID);
    t.baseline(win(1, [U1], { kind: 'replace', entries: [U1] }));
    const ev = t.apply(win(5, [U1, A1], { kind: 'append', entries: [A1] }));
    expect(ev).toEqual([{ type: 'history_reset' }]);
    expect(t.lastRevision()).toBe(5);
    expect(t.emitted().has('a1')).toBe(true); // not announced again afterwards
    expect(t.apply(win(6, [U1, A1], { kind: 'settle-assistant', attemptId: 'a', entry: A1 }))).toEqual([]);
  });

  it('a stale or repeated revision is ignored', () => {
    const t = createChangeTracker(SID);
    t.baseline(win(4, [U1], { kind: 'replace', entries: [U1] }));
    expect(t.apply(win(4, [U1, A1], { kind: 'append', entries: [A1] }))).toEqual([]);
    expect(t.apply(win(3, [U1, A1], { kind: 'append', entries: [A1] }))).toEqual([]);
    expect(t.lastRevision()).toBe(4);
    expect(t.emitted().has('a1')).toBe(false);
  });

  it('a known id with changed text yields history_reset and the new text becomes the baseline', () => {
    const t = createChangeTracker(SID);
    t.baseline(win(1, [A1], { kind: 'replace', entries: [A1] }));
    const edited = assistantEntry('a1', 2, 'edited reply');
    expect(t.apply(win(2, [edited], { kind: 'append', entries: [edited] }))).toEqual([{ type: 'history_reset' }]);
    expect(t.apply(win(3, [edited], { kind: 'append', entries: [edited] }))).toEqual([]);
  });

  it('emits several fresh messages of one append in order', () => {
    const t = createChangeTracker(SID);
    t.baseline(win(1, [], { kind: 'replace', entries: [] }));
    const ev = t.apply(win(2, [U1, A1], { kind: 'append', entries: [U1, A1] }));
    expect(ev.map((e) => e.type)).toEqual(['user_message', 'assistant_done']);
  });

  it('uses an injected fold function', () => {
    const t = createChangeTracker(SID, () => ({ messages: [], firstSeq: null, lastSeq: null, textById: new Map() }));
    t.baseline(win(1, [], { kind: 'replace', entries: [] }));
    expect(t.apply(win(2, [U1], { kind: 'append', entries: [U1] }))).toEqual([]);
  });

  it('apply before baseline treats the first window as a reset', () => {
    const t = createChangeTracker(SID);
    expect(t.apply(win(3, [U1], { kind: 'append', entries: [U1] }))).toEqual([{ type: 'history_reset' }]);
    expect(t.lastRevision()).toBe(3);
  });
});
