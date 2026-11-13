import { useEffect, useState, type ReactElement } from 'react';
import type { DraftSessionController, DraftState, NoticeLevel, StageResult } from '@draft-canvas/core';
import { bannerStyle, styles } from './styles';

export const LABEL_ADD = 'Add changes to my message';
export const LABEL_UPDATE = 'Update changes in my message';
export const LABEL_ALREADY = 'Already in your message';

export type StageButtonState = { label: string; enabled: boolean };

/**
 * Label and enabled state of the staging button (design section 5.4). Staging is explicit and covers every
 * draft that has changes not yet in the message: `dirty` drafts are added, `staged-stale` drafts are updated
 * (the new changelog is appended and the last one wins). A `staged` draft is already in the message.
 */
export function stageButtonState(drafts: readonly DraftState[]): StageButtonState {
  if (drafts.some((d) => d.status === 'dirty')) return { label: LABEL_ADD, enabled: true };
  if (drafts.some((d) => d.status === 'staged-stale')) return { label: LABEL_UPDATE, enabled: true };
  if (drafts.some((d) => d.status === 'staged')) return { label: LABEL_ALREADY, enabled: false };
  return { label: LABEL_ADD, enabled: false };
}

function resultLevel(result: StageResult): NoticeLevel {
  if (result.status === 'staged' || result.status === 'nothing_to_stage') return 'info';
  if (result.status === 'error') return 'error';
  return 'warning';
}

export interface StagingBarProps {
  controller: DraftSessionController;
  /** Every draft in the session: staging covers all drafts with unstaged changes. */
  drafts: readonly DraftState[];
  /** The draft on screen: discard, "show my changes" and the warnings refer to it. */
  selected: DraftState;
  showingChanges: boolean;
  onToggleShowChanges: () => void;
}

/** The action bar below the editor (design section 6, item 5; REQ-9). */
export function StagingBar({
  controller,
  drafts,
  selected,
  showingChanges,
  onToggleShowChanges,
}: StagingBarProps): ReactElement {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<StageResult | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  // "Added to your message" no longer describes the state once the draft is edited again.
  const selectedStatus = selected.status;
  useEffect(() => {
    if (selectedStatus === 'dirty' || selectedStatus === 'staged-stale' || selectedStatus === 'clean') {
      setResult((current) => (current?.status === 'staged' ? null : current));
    }
    if (selectedStatus === 'clean') setConfirmingDiscard(false);
  }, [selectedStatus]);
  const stage = stageButtonState(drafts);
  const hasChanges = selected.workingCopy !== undefined;
  const canReview = selected.versions.length >= 2 && selected.review === undefined;

  const onStage = (): void => {
    setBusy(true);
    setResult(null);
    controller
      .stage()
      .then((r) => setResult(r))
      .catch((err: unknown) =>
        setResult({
          status: 'error',
          stagedDraftIds: [],
          blockedDraftIds: [],
          message: err instanceof Error ? err.message : 'Could not add the changes to your message.',
        }),
      )
      .finally(() => setBusy(false));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="staging-bar">
      {selected.status === 'staged-stale' ? (
        <div style={bannerStyle('warning')} role="alert">
          Your message already contains an older copy of these changes. The button adds the current changes after it,
          and the agent uses the last one. This panel cannot remove text from your message.
        </div>
      ) : null}
      {selected.changelogError !== undefined ? (
        <div style={bannerStyle('warning')} role="alert">
          {selected.changelogError.message}
        </div>
      ) : null}
      {selected.status === 'sent' ? (
        <div style={bannerStyle('info')} role="status">
          Your changes were sent. They stay here until the agent replies with a new version.
        </div>
      ) : null}

      <div style={styles.row}>
        <button
          type="button"
          style={{ ...styles.buttonPrimary, ...(!stage.enabled || busy ? styles.buttonDisabled : {}) }}
          disabled={!stage.enabled || busy}
          onClick={onStage}
        >
          {stage.label}
        </button>
        {hasChanges ? (
          <button type="button" style={styles.button} onClick={onToggleShowChanges}>
            {showingChanges ? 'Hide my changes' : 'Show my changes'}
          </button>
        ) : null}
        {canReview ? (
          <button type="button" style={styles.button} onClick={() => controller.openReview(selected.draftId)}>
            Review changes
          </button>
        ) : null}
        <span style={styles.spacer} />
        {hasChanges && !confirmingDiscard ? (
          <button type="button" style={styles.button} onClick={() => setConfirmingDiscard(true)}>
            Discard changes
          </button>
        ) : null}
        {hasChanges && confirmingDiscard ? (
          <>
            <span style={styles.muted}>Discard your unsent changes?</span>
            <button
              type="button"
              style={styles.button}
              onClick={() => {
                setConfirmingDiscard(false);
                setResult(null);
                controller.discardChanges(selected.draftId);
              }}
            >
              Yes, discard
            </button>
            <button type="button" style={styles.button} onClick={() => setConfirmingDiscard(false)}>
              Keep
            </button>
          </>
        ) : null}
      </div>

      {result !== null ? (
        <div style={bannerStyle(resultLevel(result))} role={result.status === 'staged' ? 'status' : 'alert'}>
          {result.message}
        </div>
      ) : null}
    </div>
  );
}
