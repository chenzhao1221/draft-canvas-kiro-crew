import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { DraftState, WorkingCopyStatus } from '@draft-canvas/core';
import { DraftCanvasPanel, LABEL_ADD, LABEL_ALREADY, LABEL_UPDATE, stageButtonState } from '../src/index';
import { appendText, assistantMessage, editorView } from './support/dom';
import { UiFakeHost, draftReply } from './support/fake-host';

afterEach(cleanup);

function draftWith(status: WorkingCopyStatus, draftId = 'd1'): DraftState {
  return { draftId, lang: 'markdown', versions: [], status, editable: true };
}

/**
 * The staging button (design section 5.4, REQ-9). The panel is driven through its real controller and a
 * fake adapter: an edit in the CodeMirror view is what makes a draft `dirty`.
 */
describe('stageButtonState', () => {
  it('offers Add while a draft has unstaged edits', () => {
    expect(stageButtonState([draftWith('dirty')])).toEqual({ label: LABEL_ADD, enabled: true });
  });

  it('offers Update when the message holds an older copy', () => {
    expect(stageButtonState([draftWith('staged-stale')])).toEqual({ label: LABEL_UPDATE, enabled: true });
  });

  it('reports Already and disables the button while the changes are in the message', () => {
    expect(stageButtonState([draftWith('staged')])).toEqual({ label: LABEL_ALREADY, enabled: false });
  });

  it('is disabled when every draft is clean', () => {
    expect(stageButtonState([draftWith('clean'), draftWith('clean', 'd2')])).toEqual({
      label: LABEL_ADD,
      enabled: false,
    });
  });

  it('prefers Add over Update when both states exist across drafts', () => {
    expect(stageButtonState([draftWith('staged-stale', 'd1'), draftWith('dirty', 'd2')])).toEqual({
      label: LABEL_ADD,
      enabled: true,
    });
  });
});

function stageButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: /Add changes to my message|Update changes in my message|Already in your message/ });
}

async function renderPanelWithDraft(): Promise<UiFakeHost> {
  const host = new UiFakeHost({
    messages: [assistantMessage('a1', ['Here is the draft.', '', draftReply('d1', 'First line.\nSecond line.', 'Letter')].join('\n'))],
  });
  render(<DraftCanvasPanel adapter={host} />);
  await waitFor(() => expect(screen.getByTestId('draft-editor')).toBeDefined());
  return host;
}

describe('panel staging', () => {
  it('is disabled with no edits, adds on click, then reports the changes are in the message', async () => {
    const host = await renderPanelWithDraft();
    expect(stageButton().textContent).toBe(LABEL_ADD);
    expect(stageButton().disabled).toBe(true);

    act(() => {
      appendText(editorView(), '\nA line I added.');
    });
    await waitFor(() => expect(stageButton().disabled).toBe(false));
    expect(stageButton().textContent).toBe(LABEL_ADD);

    act(() => {
      fireEvent.click(stageButton());
    });
    await waitFor(() => expect(host.injected).toHaveLength(1));
    expect(host.injected[0]).toContain('```draft-changelog id="d1"');
    await waitFor(() => expect(stageButton().textContent).toBe(LABEL_ALREADY));
    expect(stageButton().disabled).toBe(true);
  });

  it('offers Update after the draft is edited again, and stages the newer changelog last', async () => {
    const host = await renderPanelWithDraft();
    act(() => {
      appendText(editorView(), '\nFirst edit.');
    });
    act(() => {
      fireEvent.click(stageButton());
    });
    await waitFor(() => expect(host.injected).toHaveLength(1));

    act(() => {
      appendText(editorView(), '\nSecond edit.');
    });
    await waitFor(() => expect(stageButton().textContent).toBe(LABEL_UPDATE));
    expect(stageButton().disabled).toBe(false);
    expect(screen.getAllByRole('alert').map((node) => node.textContent).join('\n')).toContain(
      'older copy of these changes',
    );

    act(() => {
      fireEvent.click(stageButton());
    });
    await waitFor(() => expect(host.injected).toHaveLength(2));
    expect(host.injected[1]).toContain('Second edit.');
    await waitFor(() => expect(stageButton().textContent).toBe(LABEL_ALREADY));
  });

  it('discards the working copy after confirmation, back to clean', async () => {
    const host = await renderPanelWithDraft();
    act(() => {
      appendText(editorView(), '\nThrowaway.');
    });
    await waitFor(() => expect(stageButton().disabled).toBe(false));

    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, discard' }));

    await waitFor(() => expect(stageButton().textContent).toBe(LABEL_ADD));
    expect(stageButton().disabled).toBe(true);
    expect(host.injected).toHaveLength(0);
  });
});
