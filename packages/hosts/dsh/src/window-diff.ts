// Turns DSH window notifications into adapter events (design D§4.4, REQ-4.1, 4.2, 4.4).
// Pure given a fold function: no DSH import, no timers, no I/O. The adapter feeds it the window it read
// after each `subscribe` notification and emits whatever it returns, in order.

import type { Message } from '@draft-canvas/core';
import type { DshChange, DshEntry } from './bindings';
import { foldEntries, type FoldResult } from './fold';

/** The subset of window fields the tracker reads (a `DshWindow` fits). */
export interface TrackedWindow {
  entries: readonly DshEntry[];
  revision: number;
  change: DshChange;
}

/** Event the tracker asks the adapter to emit. `history_reset` carries no message. */
export type TrackerEvent =
  | { type: 'user_message'; message: Message }
  | { type: 'assistant_done'; message: Message }
  | { type: 'history_reset' };

export type FoldFn = (sessionId: string, entries: readonly DshEntry[]) => FoldResult;

export interface ChangeTracker {
  /**
   * Take the window as the starting point without emitting anything (first read after `ready`).
   * Resets the revision and the set of announced messages.
   */
  baseline(w: TrackedWindow): void;
  /**
   * Process one notification.
   * @param w - the window read after the notification.
   * @param paging - true while the adapter itself is running `loadOlder`; a `prepend` is then expected.
   * @returns events to emit, possibly none. At most one `history_reset`, and then nothing else.
   */
  apply(w: TrackedWindow, paging?: boolean): TrackerEvent[];
  /** Ids of messages already announced or present in the baseline. */
  emitted(): ReadonlySet<string>;
  /** Revision of the last window processed; -1 before `baseline`. */
  lastRevision(): number;
}

export function createChangeTracker(sessionId: string, fold: FoldFn = foldEntries): ChangeTracker {
  let last = -1;
  /** id -> text of every message announced or seen in a baseline. */
  let known = new Map<string, string>();

  const rebase = (w: TrackedWindow): void => {
    known = new Map(fold(sessionId, w.entries).textById);
    last = w.revision;
  };

  /** Entries a delta carries: `append` lists them, `settle-assistant` has zero or one. */
  const deltaEntries = (c: DshChange): readonly DshEntry[] => {
    if (c.kind === 'settle-assistant') return c.entry ? [c.entry] : [];
    return c.entries;
  };

  return {
    baseline(w) {
      rebase(w);
    },

    apply(w, paging = false) {
      if (w.revision <= last) return [];

      const kind = w.change.kind;
      if (w.revision === last + 1 && (kind === 'append' || kind === 'settle-assistant')) {
        const out: TrackerEvent[] = [];
        const added = new Map<string, string>();
        let changed = false;
        for (const m of fold(sessionId, deltaEntries(w.change)).messages) {
          const prev = known.get(m.id) ?? added.get(m.id);
          if (prev === undefined) {
            added.set(m.id, m.text);
            // System-sourced user/message events (context, instructions) are known but never announced.
            if (m.role === 'user') out.push({ type: 'user_message', message: m });
            else if (m.role === 'assistant') out.push({ type: 'assistant_done', message: m });
          } else if (prev !== m.text) {
            changed = true; // a known id came back with other text: the log was edited
            break;
          }
        }
        if (!changed) {
          for (const [id, text] of added) known.set(id, text);
          last = w.revision;
          return out;
        }
        rebase(w);
        return [{ type: 'history_reset' }];
      }

      if (kind === 'prepend' && paging) {
        rebase(w); // older page loaded on purpose: nothing new happened in the conversation
        return [];
      }

      // replace, a prepend nobody asked for, or a revision gap
      rebase(w);
      return [{ type: 'history_reset' }];
    },

    emitted() {
      return new Set(known.keys());
    },

    lastRevision() {
      return last;
    },
  };
}
