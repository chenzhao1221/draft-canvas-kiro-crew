import { useEffect, useState, type ReactElement } from 'react';
import type { DraftSessionController, DraftState, NoticeLevel, StageResult } from '@draft-canvas/core';
import { useI18n } from './i18n';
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
  const { kind, enabled } = stageButtonKind(drafts);
  return { label: kind === 'update' ? LABEL_UPDATE : kind === 'already' ? LABEL_ALREADY : LABEL_ADD, enabled };
}

type StageButtonKind = 'add' | 'update' | 'already';

/** The decision behind `stageButtonState`, without the English label, so the panel can translate it. */
function stageButtonKind(drafts: readonly DraftState[]): { kind: StageButtonKind; enabled: boolean } {
  if (drafts.some((d) => d.status === 'dirty')) return { kind: 'add', enabled: true };
  if (drafts.some((d) => d.status === 'staged-stale')) return { kind: 'update', enabled: true };
  if (drafts.some((d) => d.status === 'staged')) return { kind: 'already', enabled: false };
  return { kind: 'add', enabled: false };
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
  const { t, msg } = useI18n();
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
  const stage = stageButtonKind(drafts);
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
          message: err instanceof Error ? err.message : t('stage.addFailed'),
        }),
      )
      .finally(() => setBusy(false));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="staging-bar">
      {selected.status === 'staged-stale' ? (
        <div style={bannerStyle('warning')} role="alert">
          {t('stage.staleCopy')}
        </div>
      ) : null}
      {selected.changelogError !== undefined ? (
        <div style={bannerStyle('warning')} role="alert">
          {msg(selected.changelogError.message)}
        </div>
      ) : null}
      {selected.status === 'sent' ? (
        <div style={bannerStyle('info')} role="status">
          {t('stage.sent')}
        </div>
      ) : null}

      <div style={styles.row}>
        <button
          type="button"
          style={{ ...styles.buttonPrimary, ...(!stage.enabled || busy ? styles.buttonDisabled : {}) }}
          disabled={!stage.enabled || busy}
          onClick={onStage}
        >
          {t(stage.kind === 'update' ? 'stage.update' : stage.kind === 'already' ? 'stage.already' : 'stage.add')}
        </button>
        {hasChanges ? (
          <button type="button" style={styles.button} onClick={onToggleShowChanges}>
            {showingChanges ? t('stage.hideChanges') : t('stage.showChanges')}
          </button>
        ) : null}
        {canReview ? (
          <button type="button" style={styles.button} onClick={() => controller.openReview(selected.draftId)}>
            {t('stage.review')}
          </button>
        ) : null}
        <span style={styles.spacer} />
        {hasChanges && !confirmingDiscard ? (
          <button type="button" style={styles.button} onClick={() => setConfirmingDiscard(true)}>
            {t('stage.discard')}
          </button>
        ) : null}
        {hasChanges && confirmingDiscard ? (
          <>
            <span style={styles.muted}>{t('stage.discardConfirm')}</span>
            <button
              type="button"
              style={styles.button}
              onClick={() => {
                setConfirmingDiscard(false);
                setResult(null);
                controller.discardChanges(selected.draftId);
              }}
            >
              {t('stage.discardYes')}
            </button>
            <button type="button" style={styles.button} onClick={() => setConfirmingDiscard(false)}>
              {t('stage.keep')}
            </button>
          </>
        ) : null}
      </div>

      {result !== null ? (
        <div style={bannerStyle(resultLevel(result))} role={result.status === 'staged' ? 'status' : 'alert'}>
          {msg(result.message)}
        </div>
      ) : null}
    </div>
  );
}
