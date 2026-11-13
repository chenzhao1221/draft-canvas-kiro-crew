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
  toIso,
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

/** Keys under which a list entry may say "this is the current/active chat" (unverified; V-1). */
const CURRENT_FLAG_KEYS = ['current', 'is_current', 'isCurrent', 'active', 'is_active', 'isActive'] as const;
/** Keys on the list payload itself that may name the current slot. */
const CURRENT_SLOT_KEYS = ['current', 'current_slot', 'currentSlot', 'active_slot', 'activeSlot', 'active'] as const;
/** Keys that may carry the time a chat was last used. `created_at` is deliberately not here. */
const RECENCY_KEYS = [
  'updated_at',
  'updatedAt',
  'last_active',
  'lastActive',
  'last_active_at',
  'lastActiveAt',
  'last_activity',
  'lastActivity',
  'last_message_at',
  'lastMessageAt',
  'modified_at',
  'modifiedAt',
] as const;

/** A listed chat plus whatever the list says about how current it is. */
export interface SlotInfo {
  ref: SessionRef;
  /** The entry (or the list payload) marks this chat as the current one. */
  current: boolean;
  /** Last-used time in epoch milliseconds, if the entry has a usable one. */
  recencyMs: number | undefined;
}

/** `GET /api/chat/slots` to slots with their current flag and recency. Entries without a usable id are skipped. */
export function mapSlotInfos(payload: unknown): SlotInfo[] {
  const infos: SlotInfo[] = [];
  const seen = new Set<string>();
  const payloadCurrent = isRecord(payload) ? pickString(payload, CURRENT_SLOT_KEYS, true) : undefined;
  for (const entry of findList(payload)) {
    let sessionId: string | undefined;
    let title: string | undefined;
    let current = false;
    let recencyMs: number | undefined;
    if (typeof entry === 'string' && entry !== '') {
      sessionId = entry;
    } else if (isRecord(entry)) {
      sessionId = pickString(entry, SLOT_ID_KEYS, true);
      title = pickString(entry, TITLE_KEYS);
      if (title === sessionId) title = undefined;
      current = CURRENT_FLAG_KEYS.some((key) => entry[key] === true);
      for (const key of RECENCY_KEYS) {
        const iso = toIso(entry[key]);
        if (iso !== undefined) {
          recencyMs = Date.parse(iso);
          break;
        }
      }
    }
    if (sessionId === undefined || seen.has(sessionId)) continue;
    seen.add(sessionId);
    infos.push({
      ref: title === undefined ? { sessionId } : { sessionId, title },
      current: current || (payloadCurrent !== undefined && payloadCurrent === sessionId),
      recencyMs,
    });
  }
  return infos;
}

/** `GET /api/chat/slots` to `SessionRef[]`. Entries without a usable id are skipped. */
export function mapSlots(payload: unknown): SessionRef[] {
  return mapSlotInfos(payload).map((info) => info.ref);
}

/**
 * Picks the chat the panel should attach to without asking (V-1: Crew documents no way for a tab to learn its
 * own slot). Returns `undefined` when the list does not single one out, and the panel then asks the user.
 *
 * In order: exactly one chat is marked current/active; exactly one chat is listed; every chat has a usable
 * last-used time and one of them is strictly the newest. The last rule is a heuristic, not a fact about which
 * chat the tab belongs to, so the panel keeps its picker visible when more than one chat is listed.
 */
export function pickAutoSlot(infos: readonly SlotInfo[]): SessionRef | undefined {
  const flagged = infos.filter((info) => info.current);
  if (flagged.length === 1 && flagged[0] !== undefined) return flagged[0].ref;
  if (infos.length === 1 && infos[0] !== undefined) return infos[0].ref;
  if (infos.length > 1 && infos.every((info) => info.recencyMs !== undefined)) {
    const sorted = [...infos].sort((a, b) => (b.recencyMs ?? 0) - (a.recencyMs ?? 0));
    const [newest, next] = sorted;
    if (newest !== undefined && next !== undefined && (newest.recencyMs ?? 0) > (next.recencyMs ?? 0)) {
      return newest.ref;
    }
  }
  return undefined;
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
