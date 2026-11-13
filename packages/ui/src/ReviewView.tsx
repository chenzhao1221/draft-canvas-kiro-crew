import type { ReactElement } from 'react';
import type { Hunk, HunkDecision, ReviewState } from '@draft-canvas/core';
import { styles } from './styles';

export interface ReviewViewProps {
  review: ReviewState;
  onDecision: (hunkIndex: number, decision: HunkDecision | null) => void;
  onDecideAll: (decision: HunkDecision | null) => void;
  onDone: () => void;
  onCancel: () => void;
}

function Lines({ text, kind }: { text: string; kind: 'add' | 'del' }): ReactElement {
  const label = kind === 'add' ? 'Agent version' : 'Your text';
  return (
    <pre
      style={{ ...styles.pre, ...(kind === 'add' ? styles.preAdd : styles.preDel) }}
      aria-label={label}
    >
      {text === '' ? '(empty line)' : text}
    </pre>
  );
}

function HunkRow({
  hunk,
  total,
  decision,
  onDecision,
}: {
  hunk: Hunk;
  total: number;
  decision: HunkDecision | null;
  onDecision: (decision: HunkDecision | null) => void;
}): ReactElement {
  const accepted = decision === 'accept';
  const rejected = decision === 'reject';
  return (
    <li style={styles.hunk} data-testid="review-hunk">
      <div style={styles.hunkBar}>
        <span style={styles.muted}>
          Change {hunk.index + 1} of {total}
        </span>
        <span style={styles.spacer} />
        <button
          type="button"
          style={{ ...styles.buttonSmall, ...(rejected ? { borderColor: 'currentColor', fontWeight: 600 } : {}) }}
          aria-pressed={rejected}
          onClick={() => onDecision(rejected ? null : 'reject')}
        >
          Reject
        </button>
        <button
          type="button"
          style={{ ...styles.buttonSmall, ...(accepted ? { borderColor: 'currentColor', fontWeight: 600 } : {}) }}
          aria-pressed={accepted}
          onClick={() => onDecision(accepted ? null : 'accept')}
        >
          Accept
        </button>
      </div>
      {hunk.leftEnd > hunk.leftStart ? <Lines text={hunk.leftText} kind="del" /> : null}
      {hunk.rightEnd > hunk.rightStart ? <Lines text={hunk.rightText} kind="add" /> : null}
    </li>
  );
}

/**
 * Per-hunk review (design section 5.6). The hunks and the decisions are the ones computed and held by
 * core (`computeHunks`, `setReviewDecision`), so what the user sees is exactly what `finishReview`
 * resolves. Accept keeps the agent's text for that change; Reject keeps the user's text.
 * A change left undecided keeps the user's text.
 */
export function ReviewView({ review, onDecision, onDecideAll, onDone, onCancel }: ReviewViewProps): ReactElement {
  const undecided = review.decisions.filter((d) => d === null).length;
  return (
    <div style={{ ...styles.editorBox, padding: 8, display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="review-view">
      <div style={styles.row}>
        <span style={styles.title}>Review changes</span>
        <span style={styles.muted}>
          {review.leftLabel} → version {review.rightVersion}
        </span>
      </div>
      {review.hunks.length === 0 ? (
        <div style={styles.muted}>No differences.</div>
      ) : (
        <ul style={styles.list}>
          {review.hunks.map((hunk) => (
            <HunkRow
              key={hunk.index}
              hunk={hunk}
              total={review.hunks.length}
              decision={review.decisions[hunk.index] ?? null}
              onDecision={(d) => onDecision(hunk.index, d)}
            />
          ))}
        </ul>
      )}
      <div style={styles.row}>
        <button type="button" style={styles.button} onClick={() => onDecideAll('reject')}>
          Reject all
        </button>
        <button type="button" style={styles.button} onClick={() => onDecideAll('accept')}>
          Accept all
        </button>
        <span style={styles.spacer} />
        {undecided > 0 ? <span style={styles.muted}>{undecided} undecided keep your text</span> : null}
        <button type="button" style={styles.button} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" style={styles.buttonPrimary} onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
