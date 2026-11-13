import { describe, expect, it } from 'vitest';
import { parseFrame } from '../src/frames';
import { loadFixture } from './support/bindings';

interface FrameCase {
  name: string;
  event: string;
  payload: unknown;
}

const fixture = loadFixture<{ frames: FrameCase[] }>('frames');

function frame(name: string): FrameCase {
  const found = fixture.frames.find((entry) => entry.name === name);
  if (found === undefined) throw new Error(`fixture frame ${name} is missing`);
  return found;
}

/**
 * Frame mapping (V-3, AI section 6). The fixture carries the shapes the docs allow (flat, wrapped in
 * `data`/`payload`, content blocks, epoch timestamps) so the recorded traffic can replace it later.
 */
describe('chat_chunk mapping', () => {
  it('reads slot, message id and delta from the flat shape', () => {
    const parsed = parseFrame('chat_chunk', frame('chunk-plain').payload);
    expect(parsed).toEqual({ kind: 'chunk', slot: 'slot-a', messageId: 'm1', delta: 'Once upon' });
  });

  it('unwraps data and accepts messageId/text spellings', () => {
    const parsed = parseFrame('chat_chunk', frame('chunk-wrapped-in-data').payload);
    expect(parsed).toEqual({ kind: 'chunk', slot: 'slot-a', messageId: 'm2', delta: ' a time' });
  });

  it('joins text blocks, skips tool blocks and stringifies a numeric id', () => {
    const parsed = parseFrame('chat_chunk', frame('chunk-content-blocks').payload);
    expect(parsed).toEqual({ kind: 'chunk', slot: 'slot-a', messageId: '7', delta: 'Hello world' });
  });

  it('ignores an empty delta', () => {
    expect(parseFrame('chat_chunk', frame('chunk-empty-delta').payload)).toBeUndefined();
  });
});

describe('chat_done mapping', () => {
  it('carries the final text and a normalized timestamp', () => {
    const parsed = parseFrame('chat_done', frame('done-with-text').payload);
    expect(parsed).toEqual({
      kind: 'done',
      slot: 'slot-a',
      messageId: 'm1',
      text: 'Once upon a time.',
      createdAt: '2026-01-01T00:00:02.000Z',
    });
  });

  it('leaves the text undefined when the frame only names the message', () => {
    const parsed = parseFrame('chat_done', frame('done-without-text').payload);
    expect(parsed).toMatchObject({ kind: 'done', slot: 'slot-a', messageId: 'm1', text: undefined });
  });

  it('unwraps a nested data payload', () => {
    const parsed = parseFrame('chat_done', frame('done-nested-data').payload);
    expect(parsed).toMatchObject({
      kind: 'done',
      slot: 'slot-b',
      messageId: 'm5',
      text: 'Finished text.',
      createdAt: '2026-01-01T00:00:05.000Z',
    });
  });
});

describe('chat_message mapping', () => {
  it('normalizes a human role and an epoch-seconds timestamp', () => {
    const parsed = parseFrame('chat_message', frame('message-user').payload);
    expect(parsed).toEqual({
      kind: 'message',
      slot: 'slot-a',
      messageId: 'u1',
      role: 'user',
      text: 'Please write a draft.',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('maps author "agent" to assistant and keeps only text blocks', () => {
    const parsed = parseFrame('chat_message', frame('message-assistant-blocks').payload);
    expect(parsed).toMatchObject({ kind: 'message', role: 'assistant', text: 'Draft follows.' });
  });

  it('leaves an unknown role unmapped instead of guessing', () => {
    const parsed = parseFrame('chat_message', frame('message-unknown-role').payload);
    expect(parsed).toMatchObject({ kind: 'message', role: undefined });
  });
});

describe('unknown frames', () => {
  it('ignores an event the app does not subscribe to', () => {
    expect(parseFrame('chat_typing', frame('unknown-event').payload)).toBeUndefined();
  });

  it('ignores a payload that is not an object', () => {
    expect(parseFrame('chat_chunk', 'text')).toBeUndefined();
    expect(parseFrame('chat_chunk', null)).toBeUndefined();
    expect(parseFrame('chat_chunk', [])).toBeUndefined();
  });
});
