// Pure fold of DSH window entries into adapter messages (design D§4.3, REQ-3.4 to 3.7, REQ-3.11).
// No DSH import: the input is the structural DshEntry shape. Every read is defensive and an event that
// does not look as expected is skipped. Event types are merge-extensible in DSH, so this is an
// if-chain over the two types it understands, never an exhaustive switch.

import type { Message } from '@draft-canvas/core';
import type { DshEntry } from './bindings';

/** `source.kind` values that make a `user/message` a message the user wrote (OQ-10). */
export const USER_SOURCE_KINDS: readonly string[] = ['user', 'retry'];

export interface FoldResult {
  /** Messages in ascending seq order. */
  messages: Message[];
  /** Seq of the first / last event that produced a message; null when there is none. */
  firstSeq: number | null;
  lastSeq: number | null;
  /** Message id to its folded text (the last occurrence wins for a repeated id). */
  textById: Map<string, string>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** Text of the `{ type: 'text', text: string }` blocks, joined by `sep`. Other blocks are dropped. */
function textOf(content: unknown, sep: string): string {
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content as unknown[]) {
    if (isRecord(block) && block.type === 'text' && typeof block.text === 'string') parts.push(block.text);
  }
  return parts.join(sep);
}

function isoOf(time: unknown): string {
  const ms = typeof time === 'number' && Number.isFinite(time) ? time : 0;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString();
}

/**
 * Fold DSH window entries into messages.
 * @param sessionId - the Session the entries belong to.
 * @param entries - window entries, ascending by seq.
 */
export function foldEntries(sessionId: string, entries: readonly DshEntry[]): FoldResult {
  const messages: Message[] = [];
  const textById = new Map<string, string>();
  let firstSeq: number | null = null;
  let lastSeq: number | null = null;

  for (const entry of entries ?? []) {
    if (!isRecord(entry) || entry.type !== 'event') continue; // transient live chunks are ignored (OQ-9)
    const e = entry.event;
    if (!isRecord(e)) continue;
    const data = e.data;
    let msg: Record<string, unknown> | undefined;
    let role: Message['role'];
    let text: string;

    if (e.type === 'assistant/message') {
      if (!isRecord(data) || !isRecord(data.message)) continue;
      msg = data.message;
      role = 'assistant';
      text = textOf(msg.content, '');
    } else if (e.type === 'user/message') {
      if (!isRecord(data)) continue;
      msg = data;
      const kind = isRecord(msg.source) ? msg.source.kind : undefined;
      role = typeof kind === 'string' && USER_SOURCE_KINDS.includes(kind) ? 'user' : 'system';
      text = textOf(msg.content, '\n\n');
    } else {
      continue; // tool, system, developer, boundaries and unknown types
    }

    const seq = typeof e.seq === 'number' ? e.seq : NaN;
    const id = typeof msg.id === 'string' && msg.id !== '' ? msg.id : `${sessionId}:seq:${String(e.seq)}`;
    messages.push({ id, sessionId, role, text, createdAt: isoOf(e.time), complete: true });
    textById.set(id, text);
    if (Number.isFinite(seq)) {
      if (firstSeq === null) firstSeq = seq;
      lastSeq = seq;
    }
  }

  return { messages, firstSeq, lastSeq, textById };
}
