import type { DshInputState } from './bindings';

/**
 * What `injectNextTurn` does with the chat input (design D§4.6, REQ-6.2-6.4). Pure: the caller
 * runs the plan against `composer` and maps `refuse` or a `false` from `insertText` to `host_error`.
 */
export type ComposerPlan =
  | { kind: 'refuse' }
  | { kind: 'setDraft'; text: string }
  | { kind: 'insert'; text: string };

/** Separator between what the user typed and the changelog fence. */
const SEPARATOR = '\n\n';

export function planComposerInsert(
  state: Pick<DshInputState, 'phase' | 'draft' | 'occurrences'>,
  text: string,
): ComposerPlan {
  if (state.phase !== 'plain') return { kind: 'refuse' };

  // Reference chips: setDraft would flatten them to their clipboard text, so insert at the caret instead.
  if (state.occurrences.length > 0) return { kind: 'insert', text: SEPARATOR + text };

  const merged =
    state.draft.trim() === '' ? text : state.draft.replace(/\s+$/, '') + SEPARATOR + text;
  return { kind: 'setDraft', text: merged };
}
