import { useEffect, useState, type ReactElement } from 'react';
import type { DraftSessionController, DraftState, RewriteMode, RewriteResult, SelectionRange } from '@draft-canvas/core';
import { useI18n, type I18n } from './i18n';
import { bannerStyle, styles } from './styles';

export interface RewritePopoverProps {
  controller: DraftSessionController;
  draft: DraftState;
  /** Non-empty selection in the editor (code-point coordinates), or null. */
  range: SelectionRange;
  mode: RewriteMode;
}

function describeRange(range: SelectionRange, t: I18n['t']): string {
  return range.startLine === range.endLine
    ? t('rewrite.line', { n: range.startLine })
    : t('rewrite.lines', { a: range.startLine, b: range.endLine });
}

/**
 * Rewrite request for the selected passage (design section 5.5, REQ-12). The panel shows it only for a
 * non-empty selection in the latest version. Sending is blocked for an empty instruction and for a
 * selection that includes unsent edits; core supplies the message for the second case.
 */
export function RewritePopover({ controller, draft, range, mode }: RewritePopoverProps): ReactElement | null {
  const { t, msg } = useI18n();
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
  const sendLabel = mode === 'compose' ? t('rewrite.addToMessage') : t('rewrite.send');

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
          message: err instanceof Error ? err.message : t('rewrite.sendFailed'),
        }),
      )
      .finally(() => setBusy(false));
  };

  return (
    <div style={styles.box} data-testid="rewrite-popover">
      <div style={styles.row}>
        <span style={styles.title}>{t('rewrite.title')}</span>
        <span style={styles.muted}>{describeRange(range, t)}</span>
      </div>
      <textarea
        style={styles.textarea}
        value={instruction}
        placeholder={t('rewrite.placeholder')}
        aria-label={t('rewrite.instructionLabel')}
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
          {msg(check.message)}
        </div>
      ) : null}
      {pending ? (
        <div style={bannerStyle('info')} role="status">
          {t('rewrite.waiting')}
        </div>
      ) : null}
      {result !== null ? (
        <div
          style={bannerStyle(result.status === 'sent' || result.status === 'queued_in_composer' ? 'info' : 'warning')}
          role="status"
        >
          {msg(result.message)}
        </div>
      ) : null}
      <div style={styles.row}>
        <span style={styles.muted}>
          {mode === 'compose' ? t('rewrite.hintCompose') : t('rewrite.hintSend')}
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
