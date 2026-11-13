import type { HistoryCompleteness, Message, SessionRef } from '@draft-canvas/core';
import {
  ID_KEYS,
  ROLE_KEYS,
  isRecord,
  normalizeRole,
  pickString,
  pickText,
  pickTime,
  TEXT_KEYS,
  type AnyRecord,
} from './frames';

/**
 * Mapping of the Gateway responses to adapter types. The response shapes are unverified (V-4: no recorded
 * Gateway traffic was available), so the mappers accept a bare array or an object that wraps the array under
 * a common key, and probe several field names. `docs/hosts/kiro-crew.md` records this as a default.
 */

const LIST_KEYS = ['messages', 'history', 'items', 'data', 'results', 'slots', 'sessions', 'chats'] as const;
const SLOT_ID_KEYS = ['slot', 'slot_key', 'slotKey', 'key', 'id', 'session_id', 'sessionId', 'name'] as const;
const TITLE_KEYS = ['title', 'label', 'summary', 'display_name', 'displayName', 'name'] as const;

/** The first array found in `payload`: the payload itself, or one of the well-known wrapper keys. */
function findList(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (isRecord(payload)) {
    for (const key of LIST_KEYS) {
      const value = payload[key];
      if (Array.isArray(value)) return value;
    }
    // A map keyed by slot: `{ "slot-a": { ... }, "slot-b": { ... } }`.
    const values = Object.entries(payload).filter(([, v]) => isRecord(v));
    if (values.length > 0 && values.length === Object.keys(payload).length) {
      return values.map(([key, value]) => ({ slot: key, ...(value as AnyRecord) }));
    }
  }
  return [];
}

/** `GET /api/chat/slots` to `SessionRef[]`. Entries without a usable id are skipped. */
export function mapSlots(payload: unknown): SessionRef[] {
  const refs: SessionRef[] = [];
  const seen = new Set<string>();
  for (const entry of findList(payload)) {
    let sessionId: string | undefined;
    let title: string | undefined;
    if (typeof entry === 'string' && entry !== '') {
      sessionId = entry;
    } else if (isRecord(entry)) {
      sessionId = pickString(entry, SLOT_ID_KEYS, true);
      title = pickString(entry, TITLE_KEYS);
      if (title === sessionId) title = undefined;
    }
    if (sessionId === undefined || seen.has(sessionId)) continue;
    seen.add(sessionId);
    refs.push(title === undefined ? { sessionId } : { sessionId, title });
  }
  return refs;
}

/** True for a record the Gateway marks as still streaming. */
function isStreaming(entry: AnyRecord): boolean {
  return entry.streaming === true || entry.is_streaming === true || entry.complete === false || entry.done === false;
}

export interface MapHistoryOptions {
  /** ISO time used for messages that carry no timestamp. Provide a stable value per message id. */
  fallbackTime: (messageId: string) => string;
}

/**
 * `GET /api/chat/slots/{slot}` to `Message[]`, oldest first. Ids come from the payload, otherwise
 * `${slot}:${index}` with the 0-based position in the returned list (ADAPTER_INTERFACE section 9.3).
 * Entries with an unknown role or no text are dropped; their position still counts for the fallback id.
 */
export function mapHistory(
  slot: string,
  payload: unknown,
  options: MapHistoryOptions,
): { messages: Message[]; completeness: HistoryCompleteness } {
  const messages: Message[] = [];
  findList(payload).forEach((entry, index) => {
    if (!isRecord(entry)) return;
    const role = ROLE_KEYS.map((key) => normalizeRole(entry[key])).find((r) => r !== undefined);
    if (role === undefined) return;
    const text = pickText(entry, TEXT_KEYS);
    if (text === undefined) return;
    const id = pickString(entry, ID_KEYS, true) ?? `${slot}:${index}`;
    messages.push({
      id,
      sessionId: slot,
      role,
      text,
      createdAt: pickTime(entry) ?? options.fallbackTime(id),
      complete: role === 'assistant' ? !isStreaming(entry) : true,
    });
  });
  // V-4 default: nothing in the available sources says the response starts at the first message.
  return { messages, completeness: 'window' };
}
