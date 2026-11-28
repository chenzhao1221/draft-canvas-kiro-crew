import { useEffect, useRef, type ReactElement } from 'react';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { Annotation, Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, drawSelection, keymap } from '@codemirror/view';
import { utf16ToCodePoint, type SelectionRange } from '@draft-canvas/core';
import { styles } from './styles';

/** Marks transactions that come from the `text` prop, so they are not echoed to `onChange`. */
const external = Annotation.define<boolean>();

export interface DraftEditorProps {
  /**
   * Identity of the shown document (draft id plus which version). When it changes the editor is
   * rebuilt, which also resets the undo history.
   */
  docKey: string;
  text: string;
  readOnly: boolean;
  /** `markdown` turns on Markdown highlighting; anything else is plain text. */
  lang: string;
  /** Called with the full text after each user edit (UTF-16 string, LF line endings). */
  onChange?: (text: string) => void;
  /** Called when the non-empty selection changes; `null` for an empty selection. Code-point coordinates. */
  onSelectionChange?: (range: SelectionRange | null) => void;
  /**
   * Called when the user finishes selecting: the mouse button is released (anywhere on the page), a touch
   * ends, or a key is released. It is never called while a mouse drag is in progress, so the panel opens
   * the comment form only once the gesture is over. Carries the selection at that moment (`null` when it
   * is empty) and the editor edge that is farther from it, measured once here and never on pointer move;
   * the floating form goes there so it stays clear of the selected text.
   */
  onSelectionCommit?: (range: SelectionRange | null, freeEdge: FreeEdge) => void;
  /** Accessible label of the editing surface. */
  label?: string;
  /** Changing this number collapses the selection to its end (the panel bumps it after adding a comment). */
  clearSelectionSignal?: number;
}

/** The edge of the editor where a floating form leaves the selected text uncovered. */
export type FreeEdge = 'top' | 'bottom';

/**
 * The editor edge farther from the visible part of a selection. `box` is the editor's visible rectangle;
 * `from` and `to` are the vertical extents of the selection's first and last character, or `null` when
 * CodeMirror has not rendered them. Unknown or off-screen selections get the bottom edge.
 */
export function freeEdgeFor(
  box: { top: number; bottom: number },
  from: { top: number; bottom: number } | null,
  to: { top: number; bottom: number } | null,
): FreeEdge {
  if (from === null || to === null) return 'bottom';
  const top = Math.max(box.top, from.top);
  const bottom = Math.min(box.bottom, to.bottom);
  if (!(bottom >= top)) return 'bottom';
  return (top + bottom) / 2 > (box.top + box.bottom) / 2 ? 'top' : 'bottom';
}

/** The editor selection as an ADAPTER_INTERFACE section 12 range: 1-based lines, code-point offsets. */
export function selectionToRange(state: EditorState): SelectionRange | null {
  const { from, to } = state.selection.main;
  if (from === to) return null;
  const first = state.doc.lineAt(from);
  const last = state.doc.lineAt(to);
  return {
    startLine: first.number,
    startOffset: utf16ToCodePoint(first.text, from - first.from),
    endLine: last.number,
    endOffset: utf16ToCodePoint(last.text, to - last.from),
  };
}

function rangeKey(range: SelectionRange | null): string {
  return range === null ? '' : `${range.startLine}:${range.startOffset}-${range.endLine}:${range.endOffset}`;
}

function accessMode(readOnly: boolean): Extension {
  return [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];
}

const baseTheme = EditorView.theme({
  '&': { fontSize: 'var(--dc-editor-font-size, 16px)', background: 'transparent', color: 'inherit' },
  '.cm-content': { padding: '16px 20px', fontFamily: 'inherit', lineHeight: '1.8', caretColor: 'var(--dc-accent, #4567AA)' },
  '.cm-scroller': { fontFamily: 'var(--dc-editor-font, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)' },
  '.cm-line': { padding: '0' },
  '&.cm-focused': { outline: 'none' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    background: 'color-mix(in srgb, var(--dc-accent, #4567AA) 22%, transparent) !important',
  },
});

/** Reads the layout once; it changes nothing. jsdom and unrendered positions fall back to the bottom edge. */
function measureFreeEdge(view: EditorView, box: HTMLElement): FreeEdge {
  const { from, to, empty } = view.state.selection.main;
  if (empty) return 'bottom';
  try {
    return freeEdgeFor(box.getBoundingClientRect(), view.coordsAtPos(from, 1), view.coordsAtPos(to, -1));
  } catch {
    return 'bottom';
  }
}

/** CodeMirror 6 view wrapped for React. Text flows in through `text`, edits flow out through `onChange`. */
export function DraftEditor(props: DraftEditorProps): ReactElement {
  const { docKey, text, readOnly, lang, label } = props;
  const host = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const accessRef = useRef(new Compartment());
  // Latest values for the long-lived view callbacks.
  const latest = useRef(props);
  latest.current = props;
  const lastRange = useRef('');

  // Create the view; rebuild it when the document identity or language changes.
  useEffect(() => {
    const parent = host.current;
    if (parent === null) return undefined;
    const isMarkdown = lang.toLowerCase() === 'markdown';
    // A mouse drag runs from a mousedown in the editor to the next mouseup anywhere on the page, so the
    // release is caught by a document listener that exists only for the length of the drag.
    const doc = parent.ownerDocument;
    let dragging = false;
    let pending: ReturnType<typeof setTimeout> | undefined;
    const commitNow = (): void => {
      pending = undefined;
      if (viewRef.current !== view) return;
      latest.current.onSelectionCommit?.(selectionToRange(view.state), measureFreeEdge(view, parent));
    };
    // Later than CodeMirror's own mouseup / touch handling, which applies the final pointer position.
    const commitSoon = (): void => {
      clearTimeout(pending);
      pending = setTimeout(commitNow, 0);
    };
    const endDrag = (): void => {
      if (!dragging) return;
      dragging = false;
      doc.removeEventListener('mouseup', endDrag, true);
      doc.removeEventListener('dragend', endDrag, true);
      commitSoon();
    };
    const view: EditorView = new EditorView({
      parent,
      state: EditorState.create({
        doc: latest.current.text,
        extensions: [
          history(),
          drawSelection(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.lineWrapping,
          isMarkdown ? markdown() : [],
          baseTheme,
          accessRef.current.of(accessMode(latest.current.readOnly)),
          EditorView.contentAttributes.of({ 'aria-label': latest.current.label ?? 'Draft text' }),
          EditorView.domEventHandlers({
            mousedown: (event) => {
              if (event.button !== 0 || dragging) return false;
              dragging = true;
              doc.addEventListener('mouseup', endDrag, true);
              doc.addEventListener('dragend', endDrag, true);
              return false;
            },
            touchend: () => {
              commitSoon();
              return false;
            },
            // Shift+arrows, Ctrl/Cmd+A and the like: the key is up, so the selection is final.
            keyup: () => {
              if (!dragging) commitNow();
              return false;
            },
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((t) => t.annotation(external) === true)) {
              latest.current.onChange?.(update.state.doc.toString());
            }
            if (update.selectionSet || update.docChanged) {
              const range = selectionToRange(update.state);
              const key = rangeKey(range);
              if (key !== lastRange.current) {
                lastRange.current = key;
                latest.current.onSelectionChange?.(range);
              }
            }
          }),
        ],
      }),
    });
    viewRef.current = view;
    if (lastRange.current !== '') {
      lastRange.current = '';
      latest.current.onSelectionChange?.(null);
    }
    return () => {
      dragging = false;
      doc.removeEventListener('mouseup', endDrag, true);
      doc.removeEventListener('dragend', endDrag, true);
      clearTimeout(pending);
      view.destroy();
      viewRef.current = null;
    };
  }, [docKey, lang]);

  // Controlled text: apply outside changes (version switch, review result, discard).
  useEffect(() => {
    const view = viewRef.current;
    if (view === null) return;
    const current = view.state.doc.toString();
    if (current === text) return;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: text },
      annotations: external.of(true),
    });
  }, [text, docKey, lang]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: accessRef.current.reconfigure(accessMode(readOnly)) });
  }, [readOnly, docKey, lang]);

  // Collapse the selection on request; the update listener then reports `null` to the parent.
  const clearSignal = props.clearSelectionSignal;
  useEffect(() => {
    if (clearSignal === undefined || clearSignal === 0) return;
    const view = viewRef.current;
    if (view === null) return;
    const head = view.state.selection.main.to;
    view.dispatch({ selection: { anchor: head } });
  }, [clearSignal]);

  // The selection belongs to this editor instance; clear it for the parent when the editor goes away.
  useEffect(
    () => () => {
      latest.current.onSelectionChange?.(null);
    },
    [],
  );

  return <div ref={host} style={styles.editorBox} data-testid="draft-editor" aria-label={label} />;
}
