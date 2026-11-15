import { describe, expect, it } from 'vitest';
import { parseDraftFences } from '@draft-canvas/core';
import { mapHistory, mapSlotInfos, mapSlots, pickAutoSlot } from '../src/history';
import { loadFixture } from './support/bindings';

interface HistoryFixture {
  slot: string;
  responses: Record<string, unknown>;
  slots: Record<string, unknown>;
}

const fixture = loadFixture<HistoryFixture>('history');
const SLOT = fixture.slot;
const FALLBACK = '2026-01-01T00:00:00.000Z';
const fallbackTime = (): string => FALLBACK;

/**
 * History mapping (V-4, AI section 9). The Gateway shapes are unverified, so these cases cover every
 * wrapper and field spelling the adapter accepts, plus the stable-id rule for messages without an id.
 */
describe('mapHistory', () => {
  it('maps a bare array, drops unusable entries and keeps their position for fallback ids', () => {
    const { messages, completeness } = mapHistory(SLOT, fixture.responses['mixed-history'], { fallbackTime });

    expect(messages.map((message) => message.id)).toEqual(['u1', `${SLOT}:1`, 'a3', 'a5']);
    expect(messages.map((message) => message.role)).toEqual(['user', 'assistant', 'assistant', 'assistant']);
    expect(messages.map((message) => message.text)).toEqual([
      'Write a draft about a lighthouse.',
      'First answer.',
      'Still writing',
      'Final answer.',
    ]);
    // V-4: the sources do not show that the response starts at the first message.
    expect(completeness).toBe('window');
  });

  it('marks a streaming assistant message incomplete and everything else complete', () => {
    const { messages } = mapHistory(SLOT, fixture.responses['mixed-history'], { fallbackTime });
    expect(messages.map((message) => message.complete)).toEqual([true, true, false, true]);
  });

  it('uses the payload time, otherwise the fallback time of that id', () => {
    const { messages } = mapHistory(SLOT, fixture.responses['mixed-history'], { fallbackTime });
    expect(messages[0]?.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(messages[1]?.createdAt).toBe('2026-01-01T00:00:01.000Z');
    expect(messages[2]?.createdAt).toBe(FALLBACK);
  });

  it('keeps fallback ids stable across calls', () => {
    const first = mapHistory(SLOT, fixture.responses['mixed-history'], { fallbackTime }).messages;
    const second = mapHistory(SLOT, fixture.responses['mixed-history'], { fallbackTime }).messages;
    expect(second.map((message) => message.id)).toEqual(first.map((message) => message.id));
  });

  it('accepts the messages and history wrappers', () => {
    for (const key of ['wrapped-messages', 'wrapped-history']) {
      const { messages } = mapHistory(SLOT, fixture.responses[key], { fallbackTime });
      expect(messages.map((message) => message.text)).toEqual(['Hello', 'Hi']);
    }
  });

  it('returns an empty window for an empty payload', () => {
    expect(mapHistory(SLOT, fixture.responses['empty'], { fallbackTime })).toEqual({
      messages: [],
      completeness: 'window',
    });
    expect(mapHistory(SLOT, null, { fallbackTime })).toEqual({ messages: [], completeness: 'window' });
  });

  it('stamps the session id on every message', () => {
    const { messages } = mapHistory(SLOT, fixture.responses['wrapped-messages'], { fallbackTime });
    expect(messages.every((message) => message.sessionId === SLOT)).toBe(true);
  });
});

describe('mapSlots', () => {
  it('accepts a bare list of ids', () => {
    expect(mapSlots(fixture.slots['bare-list'])).toEqual([{ sessionId: 'slot-a' }, { sessionId: 'slot-b' }]);
  });

  it('reads slot_key/slotKey and a title or label', () => {
    expect(mapSlots(fixture.slots['objects'])).toEqual([
      { sessionId: 'slot-a', title: 'Lighthouse chat' },
      { sessionId: 'slot-b', title: 'Other chat' },
    ]);
  });

  it('accepts an object keyed by slot', () => {
    expect(mapSlots(fixture.slots['keyed-by-slot'])).toEqual([
      { sessionId: 'slot-a', title: 'Lighthouse chat' },
      { sessionId: 'slot-b', title: 'Other chat' },
    ]);
  });

  it('skips duplicates and entries without an id', () => {
    expect(mapSlots(fixture.slots['duplicates'])).toEqual([{ sessionId: 'slot-a' }]);
  });
});

describe('pickAutoSlot', () => {
  it('prefers the only chat marked current', () => {
    const infos = mapSlotInfos(fixture.slots['objects']);
    expect(pickAutoSlot(infos)).toEqual({ sessionId: 'slot-a', title: 'Lighthouse chat' });
  });

  it('takes the only listed chat', () => {
    expect(pickAutoSlot(mapSlotInfos(['slot-a']))).toEqual({ sessionId: 'slot-a' });
  });

  it('takes the strictly newest chat when every chat has a last-used time', () => {
    expect(pickAutoSlot(mapSlotInfos(fixture.slots['recency']))).toEqual({
      sessionId: 'slot-b',
      title: 'Newer chat',
    });
  });

  it('returns undefined when the list does not single one chat out', () => {
    expect(pickAutoSlot(mapSlotInfos(fixture.slots['ambiguous']))).toBeUndefined();
    expect(pickAutoSlot([])).toBeUndefined();
  });

  it('reads a current slot named on the list itself', () => {
    const infos = mapSlotInfos({ current: 'slot-b', slots: ['slot-a', 'slot-b'] });
    expect(infos.filter((info) => info.current).map((info) => info.ref.sessionId)).toEqual(['slot-b']);
  });
});

/**
 * The kind of chat that first showed "no drafts" (0.1.3, 13 November 2026). The cause was an unapproved API grant,
 * not the message shape: the stored history has the draft fence as plain text in the assistant `content`.
 * This keeps that shape covered with synthetic content (tool rows with a fence in `meta.output`, regenerated variants).
 */
describe('mapHistory on a recorded Crew slot detail', () => {
  const recorded = loadFixture<{ slot: string; slotDetailResponse: unknown }>('crew-slot-detail-sample');
  const { messages } = mapHistory(recorded.slot, recorded.slotDetailResponse, { fallbackTime });

  it('reads the envelope and keeps every row with a known role', () => {
    expect(messages.map((m) => m.role)).toEqual([
      'user',
      'tool',
      'tool',
      'assistant',
      'user',
      'assistant',
      'user',
      'tool',
      'assistant',
    ]);
  });

  it('finds the draft only in the last assistant message', () => {
    const withDrafts = messages
      .filter((m) => m.role === 'assistant')
      .map((m) => parseDraftFences(m.text).map((d) => d.id));
    expect(withDrafts).toEqual([[], [], ['sample_v3']]);
  });

  it('does not read the example fence in a tool row as text', () => {
    const tools = messages.filter((m) => m.role === 'tool');
    expect(tools.every((m) => !m.text.includes('```draft'))).toBe(true);
  });
});
