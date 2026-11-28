import { describe, expect, it } from 'vitest';
import type { DshEntry } from '../src/bindings';
import { foldEntries, USER_SOURCE_KINDS } from '../src/fold';
import windowsJson from './fixtures/windows.json';

interface Case {
  sessionId: string;
  entries: DshEntry[];
}
const windows = windowsJson as unknown as Record<string, Case>;

describe('foldEntries', () => {
  const conv = windows.conversation;
  const r = foldEntries(conv.sessionId, conv.entries);

  it('keeps only user and assistant messages, in order, all complete', () => {
    expect(r.messages.map((m) => [m.id, m.role])).toEqual([
      ['u1', 'user'],
      ['ctx1', 'system'],
      ['m1', 'assistant'],
      ['u2', 'user'],
    ]);
    expect(r.messages.every((m) => m.complete && m.sessionId === 's1')).toBe(true);
  });

  it('treats the user and retry source kinds as user messages and other kinds as system', () => {
    expect(USER_SOURCE_KINDS).toEqual(['user', 'retry']);
    expect(r.messages.find((m) => m.id === 'u2')?.role).toBe('user'); // retry
    expect(r.messages.find((m) => m.id === 'ctx1')?.role).toBe('system'); // runtime-context
  });

  it('joins assistant text blocks with nothing and excludes reasoning and tool blocks', () => {
    expect(r.textById.get('m1')).toBe('```draft id="poem"\nRoses are red\n```');
  });

  it('joins user text blocks with a blank line and drops non-text blocks', () => {
    expect(r.textById.get('u2')).toBe('First part\n\nSecond part');
    expect(r.textById.get('u1')).toBe('Write a poem.');
  });

  it('ignores transient live chunks, tool results, session events and unknown event types', () => {
    expect(r.messages).toHaveLength(4);
    expect(r.messages.some((m) => m.text.includes('Ro') && m.text.length === 2)).toBe(false);
  });

  it('reports first and last seq of the folded messages', () => {
    expect(r.firstSeq).toBe(2);
    expect(r.lastSeq).toBe(7);
  });

  it('formats createdAt as ISO 8601 from the event time', () => {
    expect(r.messages[0].createdAt).toBe(new Date(1700000001000).toISOString());
  });

  it('derives a deterministic id from the session and seq when a message has none', () => {
    const a = foldEntries('s2', windows.withoutIds.entries);
    const b = foldEntries('s2', windows.withoutIds.entries);
    expect(a.messages.map((m) => m.id)).toEqual(['s2:seq:10', 's2:seq:11']);
    expect(b.messages.map((m) => m.id)).toEqual(a.messages.map((m) => m.id));
    expect(a.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
  });

  it('skips malformed events without throwing and keeps the valid text of partial ones', () => {
    const m = foldEntries('s3', windows.malformed.entries);
    expect(m.messages.map((x) => x.id)).toEqual(['bad1', 'bad2', 'ok1']);
    expect(m.textById.get('bad1')).toBe('');
    expect(m.textById.get('bad2')).toBe('kept');
    expect(m.messages[1].role).toBe('system'); // no source
    expect(m.messages[2].createdAt).toBe(new Date(0).toISOString()); // unusable time
  });

  it('returns an empty result for no entries', () => {
    const e = foldEntries('s', []);
    expect(e).toEqual({ messages: [], firstSeq: null, lastSeq: null, textById: new Map() });
  });

  it('does not mutate its input', () => {
    const copy = JSON.stringify(conv.entries);
    foldEntries(conv.sessionId, conv.entries);
    expect(JSON.stringify(conv.entries)).toBe(copy);
  });
});
