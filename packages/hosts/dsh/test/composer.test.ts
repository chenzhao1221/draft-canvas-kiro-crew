import { describe, expect, it } from 'vitest';
import { planComposerInsert } from '../src/composer';

const FENCE = '*** Begin Patch\n*** End Patch';

describe('planComposerInsert', () => {
  it('refuses when the composer is busy', () => {
    for (const phase of ['adjudicating', 'claimed', 'submitting', 'sending'] as const) {
      expect(planComposerInsert({ phase, draft: 'hello', occurrences: [] }, FENCE)).toEqual({ kind: 'refuse' });
      expect(planComposerInsert({ phase, draft: '', occurrences: [{}] }, FENCE)).toEqual({ kind: 'refuse' });
    }
  });

  it('sets the whole draft to the text when the draft is empty', () => {
    expect(planComposerInsert({ phase: 'plain', draft: '', occurrences: [] }, FENCE)).toEqual({
      kind: 'setDraft',
      text: FENCE,
    });
  });

  it('treats a whitespace-only draft as empty', () => {
    expect(planComposerInsert({ phase: 'plain', draft: ' \n\t ', occurrences: [] }, FENCE)).toEqual({
      kind: 'setDraft',
      text: FENCE,
    });
  });

  it('appends after the draft with one blank line and trims trailing whitespace first', () => {
    expect(planComposerInsert({ phase: 'plain', draft: 'Please revise.  \n\n', occurrences: [] }, FENCE)).toEqual({
      kind: 'setDraft',
      text: `Please revise.\n\n${FENCE}`,
    });
  });

  it('keeps leading whitespace of the draft', () => {
    expect(planComposerInsert({ phase: 'plain', draft: '  indented', occurrences: [] }, 'X')).toEqual({
      kind: 'setDraft',
      text: '  indented\n\nX',
    });
  });

  it('inserts at the caret, not setDraft, when reference chips are present', () => {
    expect(planComposerInsert({ phase: 'plain', draft: 'see ', occurrences: [{ id: 1 }] }, FENCE)).toEqual({
      kind: 'insert',
      text: `\n\n${FENCE}`,
    });
  });

  it('inserts with chips even when the draft is empty', () => {
    expect(planComposerInsert({ phase: 'plain', draft: '', occurrences: [{ id: 1 }] }, 'X')).toEqual({
      kind: 'insert',
      text: '\n\nX',
    });
  });
});
