import { useEffect, useState, type ReactElement } from 'react';
import type { DraftSessionController, DraftState, RewriteMode, RewriteResult, SelectionRange } from '@draft-canvas/core';
import { bannerStyle, styles } from './styles';

export interface RewritePopoverProps {
  controller: DraftSessionController;
  draft: DraftState;
  /** Non-empty selection in the editor (code-point coordinates), or null. */
  range: SelectionRange;
  mode: RewriteMode;
}

function describeRange(range: SelectionRange): string {
  return range.startLine === range.endLine
    ? `line ${range.startLine}`
    : `lines ${range.startLine}–${range.endLine}`;
}

/**
 * Rewrite request for the selected passage (design section 5.5, REQ-12). The panel shows it only for a
 * non-empty selection in the latest version. Sending is blocked for an empty instruction and for a
 * selection that includes unsent edits; core supplies the message for the second case.
 */
export function RewritePopover({ controller, draft, range, mode }: RewritePopoverProps): ReactElement | null {
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RewriteResult | null>(null);

  // A result describes one selection; drop it when the selection moves.
  const rangeKey = `${range.startLine}:${range.startOffset}-${range.endLine}:${range.endOffset}`;
  useEffect(() => {
    setResult(null);
  }, [rangeKey, draft.draftId]);

  if (mode === 'unavailable') return null;

  const check = controller.checkRewrite(draft.draftId, range);
  const pending = draft.pendingRewrite !== undefined;
  const empty = instruction.trim() === '';
  const blocked = !check.ok || pending || busy || empty;
  const sendLabel = mode === 'compose' ? 'Add to my message' : 'Send';

  const onSend = (): void => {
    if (blocked) return;
    setBusy(true);
    setResult(null);
    controller
      .sendRewrite({ draftId: draft.draftId, range, instruction })
      .then((r) => {
        setResult(r);
        if (r.status === 'sent' || r.status === 'queued_in_composer') setInstruction('');
      })
      .catch((err: unknown) =>
        setResult({
          status: 'error',
          message: err instanceof Error ? err.message : 'Could not send the rewrite request.',
        }),
      )
      .finally(() => setBusy(false));
  };

  return (
    <div style={styles.box} data-testid="rewrite-popover">
      <div style={styles.row}>
        <span style={styles.title}>Rewrite selection</span>
        <span style={styles.muted}>{describeRange(range)}</span>
      </div>
      <textarea
        style={styles.textarea}
        value={instruction}
        placeholder="What should change in this passage?"
        aria-label="Rewrite instruction"
        disabled={pending}
        onChange={(e) => setInstruction(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            onSend();
          }
        }}
      />
      {!check.ok ? (
        <div style={bannerStyle('warning')} role="alert">
          {check.message}
        </div>
      ) : null}
      {pending ? (
        <div style={bannerStyle('info')} role="status">
          Waiting for the agent&apos;s reply to your rewrite request…
        </div>
      ) : null}
      {result !== null ? (
        <div
          style={bannerStyle(result.status === 'sent' || result.status === 'queued_in_composer' ? 'info' : 'warning')}
          role="status"
        >
          {result.message}
        </div>
      ) : null}
      <div style={styles.row}>
        <span style={styles.muted}>
          {mode === 'compose' ? 'The request goes into your message. Send it in the chat.' : 'Sent to the chat right away.'}
        </span>
        <span style={styles.spacer} />
        <button
          type="button"
          style={{ ...styles.buttonPrimary, ...(blocked ? styles.buttonDisabled : {}) }}
          disabled={blocked}
          onClick={onSend}
        >
          {sendLabel}
        </button>
      </div>
    </div>
  );
}
