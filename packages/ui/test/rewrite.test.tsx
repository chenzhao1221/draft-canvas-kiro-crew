import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorView } from '@codemirror/view';
import { DraftSessionController, type DraftComment, type DraftState, type SelectionRange } from '@draft-canvas/core';
import { DraftCanvasPanel } from '../src/index';
// CommentPopover is not part of the package's public API; the test uses the component module directly.
import { CommentPopover } from '../src/CommentPopover';
import { appendText, assistantMessage, dragSelect, editorView, pressEditor, releaseMouse, selectRange } from './support/dom';
import { UiFakeHost, draftReply } from './support/fake-host';

afterEach(cleanup);

const BODY = 'Line one.\nLine two.\nLine three.';

async function makeController(body = BODY): Promise<{ host: UiFakeHost; controller: DraftSessionController }> {
  const host = new UiFakeHost({ messages: [assistantMessage('a1', draftReply('d1', body))] });
  const controller = new DraftSessionController({ adapter: host });
  await controller.start();
  return { host, controller };
}

function draftOf(controller: DraftSessionController): DraftState {
  const draft = controller.getSnapshot()?.drafts.find((d) => d.draftId === 'd1');
  if (draft === undefined) throw new Error('draft d1 is missing');
  return draft;
}

const LINE_TWO: SelectionRange = { startLine: 2, startOffset: 0, endLine: 2, endOffset: 8 };

describe('CommentPopover', () => {
  it('renders nothing when the host cannot send', async () => {
    const { controller } = await makeController();
    const { container } = render(
      <CommentPopover draft={draftOf(controller)} range={LINE_TWO} mode="unavailable" onAdd={() => undefined} />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('adds a comment with the selected text and sends nothing', async () => {
    const { host, controller } = await makeController();
    const added: DraftComment[] = [];
    render(<CommentPopover draft={draftOf(controller)} range={LINE_TWO} mode="send" onAdd={(c) => added.push(c)} />);

    const add = screen.getByRole('button', { name: 'Add comment' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Rewrite instruction'), { target: { value: '   ' } });
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Rewrite instruction'), { target: { value: 'Make it shorter.' } });
    fireEvent.click(add);

    expect(added).toEqual([{ draftId: 'd1', range: LINE_TWO, quote: 'Line two', instruction: 'Make it shorter.' }]);
    expect(host.sent).toHaveLength(0);
    expect(host.injected).toHaveLength(0);
  });

  it('accepts a selection inside the user\'s own unsent edits', async () => {
    const { controller } = await makeController();
    controller.edit('d1', 'Line one changed.\nLine two.\nLine three.');
    const added: DraftComment[] = [];
    render(
      <CommentPopover
        draft={draftOf(controller)}
        range={{ startLine: 1, startOffset: 9, endLine: 1, endOffset: 16 }}
        mode="send"
        onAdd={(c) => added.push(c)}
      />,
    );
    fireEvent.change(screen.getByLabelText('Rewrite instruction'), { target: { value: 'Another word.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
    expect(added[0]?.quote).toBe('changed');
  });
});

describe('panel: one send for edits and comments', () => {
  async function renderPanel(): Promise<UiFakeHost> {
    const host = new UiFakeHost({ messages: [assistantMessage('a1', draftReply('d1', BODY))] });
    render(<DraftCanvasPanel adapter={host} />);
    await waitFor(() => expect(screen.getByTestId('draft-editor')).toBeDefined());
    return host;
  }

  function sendButton(): HTMLButtonElement {
    return screen.getByTestId('send-button') as HTMLButtonElement;
  }

  it('has a single send button and no separate staging or rewrite send', async () => {
    await renderPanel();
    expect(sendButton().textContent).toBe('Send to the agent');
    expect(sendButton().disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /Add changes to my message|^Send$/ })).toBeNull();
  });

  it('sends the edits first and a comment on the edited text in the same message', async () => {
    const host = await renderPanel();
    act(() => {
      appendText(editorView(), '\nMy new line.');
    });
    await waitFor(() => expect(sendButton().disabled).toBe(false));

    // Select "My new line" (line 4), which exists only in the user's edits.
    act(() => {
      const doc = editorView().state.doc.toString();
      const from = doc.indexOf('My new line');
      dragSelect(editorView(), from, from + 'My new line'.length);
    });
    await waitFor(() => expect(screen.getByTestId('comment-popover')).toBeDefined());
    fireEvent.change(screen.getByLabelText('Rewrite instruction'), { target: { value: 'Say it warmer.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
    await waitFor(() => expect(screen.getByTestId('comment-list').textContent).toContain('Say it warmer.'));
    // Adding the comment drops the selection, so the comment box closes.
    expect(editorView().state.selection.main.empty).toBe(true);
    expect(screen.queryByTestId('comment-popover')).toBeNull();

    fireEvent.click(sendButton());
    await waitFor(() => expect(host.sent).toHaveLength(1));
    const sent = host.sent[0] ?? '';
    const changelogAt = sent.indexOf('```draft-changelog id="d1" from="1" to="2"');
    const rewriteAt = sent.indexOf('```draft-rewrite id="d1" rev="2" start_line="4"');
    expect(changelogAt).toBe(0);
    expect(rewriteAt).toBeGreaterThan(changelogAt);
    expect(sent).toContain('My new line');
    expect(sent.trimEnd().endsWith('Say it warmer.')).toBe(true);
    expect(host.injected).toHaveLength(0);
    await waitFor(() => expect(screen.queryByTestId('comment-list')).toBeNull());
  });

  it('sends a comment alone when there are no edits', async () => {
    const host = await renderPanel();
    act(() => {
      dragSelect(editorView(), 10, 18);
    });
    await waitFor(() => expect(screen.getByTestId('comment-popover')).toBeDefined());
    fireEvent.change(screen.getByLabelText('Rewrite instruction'), { target: { value: 'Shorter.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
    await waitFor(() => expect(sendButton().disabled).toBe(false));
    fireEvent.click(sendButton());
    await waitFor(() => expect(host.sent).toHaveLength(1));
    expect(host.sent[0]?.startsWith('```draft-rewrite id="d1" rev="1" start_line="2"')).toBe(true);
  });

  it('removes a comment from the list', async () => {
    await renderPanel();
    act(() => {
      dragSelect(editorView(), 0, 4);
    });
    await waitFor(() => expect(screen.getByTestId('comment-popover')).toBeDefined());
    fireEvent.change(screen.getByLabelText('Rewrite instruction'), { target: { value: 'Drop it.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
    await waitFor(() => expect(screen.getByTestId('comment-list')).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: 'Remove comment' }));
    await waitFor(() => expect(screen.queryByTestId('comment-list')).toBeNull());
    expect(sendButton().disabled).toBe(true);
  });

  it('hides the comment box on an older version', async () => {
    const host = new UiFakeHost({
      messages: [
        assistantMessage('a1', draftReply('d1', BODY)),
        assistantMessage('a2', draftReply('d1', `${BODY}\nLine four.`)),
      ],
    });
    render(<DraftCanvasPanel adapter={host} />);
    await waitFor(() => expect(screen.getByText('v2 of 2')).toBeDefined());
    act(() => {
      dragSelect(editorView(), 0, 4);
    });
    await waitFor(() => expect(screen.getByTestId('comment-popover')).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: 'Previous version' }));
    await waitFor(() => expect(screen.getByText('v1 of 2')).toBeDefined());
    expect(screen.queryByTestId('comment-popover')).toBeNull();
  });
});

describe('panel: the comment box and the selection gesture', () => {
  const TWO_DRAFTS = [assistantMessage('a1', draftReply('d1', BODY)), assistantMessage('a2', draftReply('d2', 'Other draft text.'))];

  async function renderPanel(messages = [assistantMessage('a1', draftReply('d1', BODY))]): Promise<void> {
    render(<DraftCanvasPanel adapter={new UiFakeHost({ messages })} />);
    await waitFor(() => expect(screen.getByTestId('draft-editor')).toBeDefined());
  }

  /** Lets the editor's deferred commit (a macrotask after the release) run. */
  const settle = (): Promise<void> => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  const popoverText = (): string => screen.getByTestId('comment-popover').textContent ?? '';

  it('keeps the comment box closed during a mouse drag and opens it on release, even outside the editor', async () => {
    await renderPanel();
    const view = editorView();
    act(() => {
      pressEditor(view);
      selectRange(view, 0, 4);
    });
    await settle();
    expect(view.state.selection.main.empty).toBe(false);
    expect(screen.queryByTestId('comment-popover')).toBeNull();
    act(() => {
      selectRange(view, 0, 9);
    });
    await settle();
    expect(screen.queryByTestId('comment-popover')).toBeNull();

    // The pointer left the editor before the button came up.
    act(() => releaseMouse(document.body));
    await waitFor(() => expect(screen.getByTestId('comment-popover')).toBeDefined());
    expect(popoverText()).toContain('line 1');

    // The listener lives for one drag only: a later release without a press commits nothing new.
    act(() => {
      selectRange(view, 10, 18);
    });
    act(() => releaseMouse(document.body));
    await settle();
    expect(popoverText()).toContain('line 1');
  });

  it('keeps the earlier box steady during a new drag and never quotes it for the new range', async () => {
    await renderPanel();
    const view = editorView();
    act(() => dragSelect(view, 0, 4));
    await waitFor(() => expect(screen.getByTestId('comment-popover')).toBeDefined());
    expect(popoverText()).toContain('line 1');

    act(() => {
      pressEditor(view);
      selectRange(view, 10, 18);
    });
    await settle();
    // Still the first range, from the first gesture.
    expect(popoverText()).toContain('line 1');
    act(() => releaseMouse(view.contentDOM));
    await waitFor(() => expect(popoverText()).toContain('line 2'));

    fireEvent.change(screen.getByLabelText('Rewrite instruction'), { target: { value: 'Shorter.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
    await waitFor(() => expect(screen.getByTestId('comment-list').textContent).toContain('Line two'));
    expect(screen.getByTestId('comment-list').textContent).not.toContain('Line one');
  });

  it('closes the box when the selection is cleared, and a new drag starts without it', async () => {
    await renderPanel();
    const view = editorView();
    act(() => dragSelect(view, 0, 4));
    await waitFor(() => expect(screen.getByTestId('comment-popover')).toBeDefined());

    // A click elsewhere puts the caret down and drops the selection.
    act(() => {
      pressEditor(view);
      view.dispatch({ selection: { anchor: 12 } });
    });
    await waitFor(() => expect(screen.queryByTestId('comment-popover')).toBeNull());
    act(() => releaseMouse(view.contentDOM));
    await settle();
    expect(screen.queryByTestId('comment-popover')).toBeNull();

    // The next drag does not bring the old range back.
    act(() => {
      pressEditor(view);
      selectRange(view, 10, 18);
    });
    await settle();
    expect(screen.queryByTestId('comment-popover')).toBeNull();
    act(() => releaseMouse(view.contentDOM));
    await waitFor(() => expect(popoverText()).toContain('line 2'));
  });

  it('opens the box after keyboard selection (Shift+Arrow, Ctrl+A) only when the key comes up', async () => {
    await renderPanel();
    const view = editorView();
    const key = (type: 'keydown' | 'keyup', init: KeyboardEventInit): void => {
      view.contentDOM.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }));
    };

    act(() => {
      view.dispatch({ selection: { anchor: 0 } });
      for (let i = 0; i < 4; i += 1) key('keydown', { key: 'ArrowRight', shiftKey: true });
    });
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(4);
    expect(screen.queryByTestId('comment-popover')).toBeNull();
    act(() => key('keyup', { key: 'ArrowRight', shiftKey: true }));
    await waitFor(() => expect(popoverText()).toContain('line 1'));

    act(() => {
      view.dispatch({ selection: { anchor: 0 } });
    });
    await waitFor(() => expect(screen.queryByTestId('comment-popover')).toBeNull());
    act(() => {
      key('keydown', { key: 'a', ctrlKey: true });
      // Ctrl is often released before the letter.
      key('keyup', { key: 'a', ctrlKey: false });
    });
    expect(view.state.selection.main.to).toBe(view.state.doc.length);
    await waitFor(() => expect(popoverText()).toContain('lines 1'));
  });

  it('opens the box when a touch selection ends', async () => {
    await renderPanel();
    const view = editorView();
    act(() => {
      selectRange(view, 0, 4);
    });
    await settle();
    expect(screen.queryByTestId('comment-popover')).toBeNull();
    act(() => {
      view.contentDOM.dispatchEvent(new Event('touchend', { bubbles: true, cancelable: true }));
    });
    await waitFor(() => expect(screen.getByTestId('comment-popover')).toBeDefined());
  });

  /** Counts CodeMirror scroll-into-view effects among the dispatches seen by `spy`. */
  const scrollEffects = (spy: { mock: { calls: unknown[][] } }): number =>
    spy.mock.calls.filter(([spec]) => {
      const effects = (spec as { effects?: unknown } | undefined)?.effects;
      return [effects].flat().some((e) => {
        const value = typeof e === 'object' && e !== null && 'value' in e ? (e as { value: unknown }).value : null;
        return typeof value === 'object' && value !== null && 'yMargin' in value;
      });
    }).length;

  it('never dispatches a scroll into view when the form opens, switches, is dismissed or closes', async () => {
    await renderPanel();
    const view = editorView();
    const dispatch = vi.spyOn(view, 'dispatch');
    try {
      // The detector sees a scroll effect when there is one.
      act(() => view.dispatch({ effects: EditorView.scrollIntoView(0) }));
      expect(scrollEffects(dispatch)).toBe(1);
      dispatch.mockClear();

      act(() => {
        pressEditor(view);
        selectRange(view, 10, 18);
      });
      await settle();
      act(() => releaseMouse(view.contentDOM));
      await waitFor(() => expect(popoverText()).toContain('line 2'));
      // A second drag switches the form to the new range.
      act(() => dragSelect(view, 0, 4));
      await waitFor(() => expect(popoverText()).toContain('line 1'));
      fireEvent.click(screen.getByRole('button', { name: 'Close comment form' }));
      expect(screen.queryByTestId('comment-popover')).toBeNull();
      expect(scrollEffects(dispatch)).toBe(0);
    } finally {
      dispatch.mockRestore();
    }
  });

  it('floats the form in a positioned stage around the editor, outside the normal flow', async () => {
    await renderPanel();
    const view = editorView();
    const editor = screen.getByTestId('draft-editor');
    const stage = editor.parentElement as HTMLElement;
    expect(stage.style.position).toBe('relative');
    // The stage owns the editor's flex slot; the editor box still fills it.
    expect(stage.style.flex).toBe('1 1 0%');
    expect(stage.style.minHeight).toBe('200px');
    expect(editor.style.flex).toBe('1 1 0%');
    expect(Array.from(stage.children)).toEqual([editor]);

    // Mid-drag the old form is absent; nothing was added next to the editor.
    act(() => {
      pressEditor(view);
      selectRange(view, 0, 4);
    });
    await settle();
    expect(Array.from(stage.children)).toEqual([editor]);
    act(() => releaseMouse(view.contentDOM));
    const popover = await screen.findByTestId('comment-popover');

    // Same stage and the very same editor node: nothing remounted, and the form is not a flex sibling of
    // the panel's column but an absolutely positioned child of the stage.
    expect(editor.parentElement).toBe(stage);
    expect(editorView()).toBe(view);
    expect(popover.parentElement).toBe(stage);
    expect(Array.from(stage.children)).toEqual([editor, popover]);
    expect(popover.style.position).toBe('absolute');
    expect(popover.style.zIndex).toBe('300');
    expect(popover.style.bottom).toBe('8px');
    expect(popover.style.top).toBe('');
    // The send controls are outside the stage, so the form cannot cover them.
    const send = screen.getByRole('button', { name: 'Send to the agent' });
    expect(stage.contains(send)).toBe(false);

    // Switching to a new range keeps the same nodes.
    act(() => dragSelect(view, 10, 18));
    await waitFor(() => expect(popoverText()).toContain('line 2'));
    expect(screen.getByTestId('comment-popover')).toBe(popover);
    expect(editor.parentElement).toBe(stage);

    // Closing removes only the form.
    fireEvent.click(screen.getByRole('button', { name: 'Close comment form' }));
    expect(Array.from(stage.children)).toEqual([editor]);
    expect(editor.parentElement).toBe(stage);
  });

  it('opens the form at the edge opposite the committed selection, measured only at the commit', async () => {
    await renderPanel();
    const view = editorView();
    const editor = screen.getByTestId('draft-editor');
    const box = vi.spyOn(editor, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 400, left: 0, right: 300, width: 300, height: 400, x: 0, y: 0, toJSON: () => ({}) });
    let at = 330;
    const coords = vi.spyOn(view, 'coordsAtPos').mockImplementation(() => ({ top: at, bottom: at + 20, left: 0, right: 10 }));
    try {
      act(() => {
        pressEditor(view);
        selectRange(view, 0, 4);
      });
      await settle();
      // Nothing is measured while the pointer is down. CodeMirror reads its own layout; the editor box is ours.
      expect(box).not.toHaveBeenCalled();
      act(() => releaseMouse(view.contentDOM));
      let popover = await screen.findByTestId('comment-popover');
      expect(box).toHaveBeenCalledTimes(1);
      // Selection in the lower half: the form goes to the top edge.
      expect(popover.getAttribute('data-edge')).toBe('top');
      expect(popover.style.top).toBe('8px');
      expect(popover.style.bottom).toBe('');

      at = 20;
      act(() => dragSelect(view, 10, 18));
      await waitFor(() => expect(popoverText()).toContain('line 2'));
      popover = screen.getByTestId('comment-popover');
      expect(popover.getAttribute('data-edge')).toBe('bottom');
      expect(popover.style.bottom).toBe('8px');
    } finally {
      coords.mockRestore();
      box.mockRestore();
    }
  });

  it('dismisses the form with the button or Escape, keeps the selection, and reopens on the next selection', async () => {
    await renderPanel();
    const view = editorView();
    act(() => dragSelect(view, 0, 4));
    await screen.findByTestId('comment-popover');
    // The form does not take focus on its own.
    expect(document.activeElement).not.toBe(screen.getByLabelText('Rewrite instruction'));

    fireEvent.click(screen.getByRole('button', { name: 'Close comment form' }));
    expect(screen.queryByTestId('comment-popover')).toBeNull();
    expect(view.state.selection.main.empty).toBe(false);
    expect(view.state.doc.toString()).toBe(BODY);

    act(() => dragSelect(view, 10, 18));
    await waitFor(() => expect(popoverText()).toContain('line 2'));
    fireEvent.keyDown(screen.getByLabelText('Rewrite instruction'), { key: 'Escape' });
    expect(screen.queryByTestId('comment-popover')).toBeNull();
    expect(view.state.selection.main.empty).toBe(false);
  });

  it('adds a comment with Ctrl+Enter from the floating form', async () => {
    await renderPanel();
    act(() => dragSelect(editorView(), 0, 4));
    await screen.findByTestId('comment-popover');
    const field = screen.getByLabelText('Rewrite instruction');
    fireEvent.change(field, { target: { value: 'Warmer.' } });
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(screen.getByTestId('comment-list').textContent).toContain('Warmer.'));
    expect(screen.queryByTestId('comment-popover')).toBeNull();
  });

  it('drops the box when another draft is chosen or an older version is shown', async () => {
    await renderPanel(TWO_DRAFTS);
    act(() => dragSelect(editorView(), 0, 5));
    await waitFor(() => expect(screen.getByTestId('comment-popover')).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: 'd1' }));
    await waitFor(() => expect(screen.queryByTestId('comment-popover')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'd2' }));
    await settle();
    expect(screen.queryByTestId('comment-popover')).toBeNull();
    // Choosing the first draft again does not bring the old quote back either.
    fireEvent.click(screen.getByRole('button', { name: 'd1' }));
    await settle();
    expect(screen.queryByTestId('comment-popover')).toBeNull();
  });
});