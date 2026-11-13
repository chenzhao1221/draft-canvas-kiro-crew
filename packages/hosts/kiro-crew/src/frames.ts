import type { MessageRole } from '@draft-canvas/core';

/**
 * Mapping of Crew dashboard WebSocket frames (`chat_chunk`, `chat_done`, `chat_message`) to normalized
 * records. No recorded frames existed when this was written (V-3 is unresolved), so the field names below
 * are probes: each value is looked up under several plausible keys and anything missing stays `undefined`.
 * `docs/hosts/kiro-crew.md` lists this as unverified. When T-47 supplies recordings, narrow the key lists.
 */

export const SLOT_KEYS = ['slot', 'slot_key', 'slotKey', 'session_id', 'sessionId', 'chat', 'key'] as const;
export const ID_KEYS = ['message_id', 'messageId', 'msg_id', 'msgId', 'id', 'uuid'] as const;
export const TEXT_KEYS = ['text', 'content', 'message', 'body', 'response', 'output', 'final'] as const;
export const DELTA_KEYS = ['delta', 'text', 'content', 'chunk', 'token'] as const;
export const ROLE_KEYS = ['role', 'sender', 'author', 'type', 'from'] as const;
export const TIME_KEYS = ['created_at', 'createdAt', 'timestamp', 'ts', 'time', 'date'] as const;

export type AnyRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is AnyRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The first non-empty string under any of `keys`. Numbers are accepted for ids and converted. */
export function pickString(source: AnyRecord, keys: readonly string[], allowNumber = false): string | undefined {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value !== '') return value;
    if (allowNumber && typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

/**
 * Text that may be a plain string (possibly empty), or a list of content blocks such as
 * `[{ type: 'text', text: '...' }]`. Non-text blocks (tool calls, images) are skipped.
 */
export function textOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (const block of value) {
      if (typeof block === 'string') parts.push(block);
      else if (isRecord(block)) {
        const type = block.type;
        if (type !== undefined && type !== 'text' && type !== 'output_text') continue;
        if (typeof block.text === 'string') parts.push(block.text);
      }
    }
    return parts.join('');
  }
  if (isRecord(value)) {
    const inner = pickText(value, TEXT_KEYS);
    return inner;
  }
  return undefined;
}

/** First key in `keys` whose value yields text (an empty string counts as text). */
export function pickText(source: AnyRecord, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    if (!(key in source)) continue;
    const text = textOf(source[key]);
    if (text !== undefined) return text;
  }
  return undefined;
}

/** Frames may wrap their fields in `data` or `payload`. Unwrap one level when the outer object has no text or slot. */
export function unwrap(payload: unknown): AnyRecord | undefined {
  if (!isRecord(payload)) return undefined;
  const hasOwn =
    pickString(payload, SLOT_KEYS) !== undefined ||
    pickText(payload, TEXT_KEYS) !== undefined ||
    pickText(payload, DELTA_KEYS) !== undefined;
  if (hasOwn) return payload;
  for (const key of ['data', 'payload', 'message'] as const) {
    const inner = payload[key];
    if (isRecord(inner)) return inner;
  }
  return payload;
}

/** Normalizes a role name to a `MessageRole`; unknown names give `undefined`. */
export function normalizeRole(value: unknown): MessageRole | undefined {
  if (typeof value !== 'string') return undefined;
  switch (value.toLowerCase()) {
    case 'user':
    case 'human':
    case 'me':
      return 'user';
    case 'assistant':
    case 'agent':
    case 'ai':
    case 'bot':
    case 'model':
      return 'assistant';
    case 'system':
      return 'system';
    case 'tool':
    case 'tool_result':
    case 'tool_use':
    case 'function':
      return 'tool';
    default:
      return undefined;
  }
}

/** ISO 8601 from an ISO string, epoch seconds or epoch milliseconds; `undefined` if unusable. */
export function toIso(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value < 1e11 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  if (typeof value === 'string' && value !== '') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  return undefined;
}

export function pickTime(source: AnyRecord): string | undefined {
  for (const key of TIME_KEYS) {
    const iso = toIso(source[key]);
    if (iso !== undefined) return iso;
  }
  return undefined;
}

export interface ChunkFrame {
  kind: 'chunk';
  slot: string | undefined;
  messageId: string | undefined;
  delta: string;
}

export interface DoneFrame {
  kind: 'done';
  slot: string | undefined;
  messageId: string | undefined;
  /** Final text, if the frame carries it. */
  text: string | undefined;
  createdAt: string | undefined;
}

export interface MessageFrame {
  kind: 'message';
  slot: string | undefined;
  messageId: string | undefined;
  role: MessageRole | undefined;
  text: string | undefined;
  createdAt: string | undefined;
}

export type CrewFrame = ChunkFrame | DoneFrame | MessageFrame;

/** Maps one frame to a normalized record, or `undefined` if the payload has no usable shape. */
export function parseFrame(name: string, payload: unknown): CrewFrame | undefined {
  const body = unwrap(payload);
  if (body === undefined) return undefined;
  const slot = pickString(body, SLOT_KEYS) ?? (isRecord(payload) ? pickString(payload, SLOT_KEYS) : undefined);
  const messageId = pickString(body, ID_KEYS, true);
  switch (name) {
    case 'chat_chunk': {
      const delta = pickText(body, DELTA_KEYS);
      if (delta === undefined || delta === '') return undefined;
      return { kind: 'chunk', slot, messageId, delta };
    }
    case 'chat_done':
      return { kind: 'done', slot, messageId, text: pickText(body, TEXT_KEYS), createdAt: pickTime(body) };
    case 'chat_message': {
      const role = ROLE_KEYS.map((key) => normalizeRole(body[key])).find((r) => r !== undefined);
      return { kind: 'message', slot, messageId, role, text: pickText(body, TEXT_KEYS), createdAt: pickTime(body) };
    }
    default:
      return undefined;
  }
}
