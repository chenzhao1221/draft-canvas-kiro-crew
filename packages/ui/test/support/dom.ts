import { EditorView } from '@codemirror/view';
import type { Message } from '@draft-canvas/core';

/** Helpers shared by the panel component tests. They touch only the public CodeMirror API. */

export function assistantMessage(id: string, text: string): Message {
  return {
    id,
    sessionId: 'session-1',
    role: 'assistant',
    text,
    createdAt: '2026-01-01T00:00:00.000Z',
    complete: true,
  };
}

/** The CodeMirror view the panel mounted, found from the DOM (the panel owns the instance). */
export function editorView(container: ParentNode = document): EditorView {
  const dom = container.querySelector('.cm-editor');
  if (!(dom instanceof HTMLElement)) throw new Error('the panel rendered no CodeMirror editor');
  const view = EditorView.findFromDOM(dom);
  if (view === null) throw new Error('no EditorView is attached to the editor DOM');
  return view;
}

/** Appends text at the end of the document, as typing would. */
export function appendText(view: EditorView, text: string): void {
  view.dispatch({ changes: { from: view.state.doc.length, insert: text } });
}

/** Replaces the whole document, as a paste over a selection would. */
export function replaceText(view: EditorView, text: string): void {
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
}

/** Marks 0-based UTF-16 offsets as selected; the panel converts them to code points. */
export function selectRange(view: EditorView, from: number, to: number): void {
  view.dispatch({ selection: { anchor: from, head: to } });
}

/** Presses the primary mouse button on the editor text, as the start of a drag selection. */
export function pressEditor(view: EditorView): void {
  view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
}

/** Releases the primary mouse button. It goes to the document, so it also covers a release outside the editor. */
export function releaseMouse(target: EventTarget = document): void {
  target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
}

/** Presses on the editor, marks `from`..`to` as the pointer moves, and releases: a whole mouse selection. */
export function dragSelect(view: EditorView, from: number, to: number): void {
  pressEditor(view);
  selectRange(view, from, to);
  releaseMouse(view.contentDOM);
}