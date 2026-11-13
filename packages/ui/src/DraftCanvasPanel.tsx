import { useCallback, useMemo, useState, type CSSProperties, type ReactElement } from 'react';
import type { DraftSessionController, DraftState, HostAdapter, SelectionRange, SessionSnapshot } from '@draft-canvas/core';
import { NoticeList, StatusBanners } from './Banners';
import { DraftEditor } from './DraftEditor';
import { MergeCompare } from './MergeCompare';
import { ReviewView } from './ReviewView';
import { RewritePopover } from './RewritePopover';
import { StagingBar } from './StagingBar';
import { bannerStyle, styles } from './styles';
import { useDraftSession } from './useDraftSession';

/** Props of the panel (ADAPTER_INTERFACE section 14.1). */
export interface DraftCanvasPanelProps {
  adapter: HostAdapter;
  /** false while the panel is hidden; undefined counts as visible. */
  active?: boolean;
  /** Text for the "how to open this panel" hint on hosts without `canAutoOpenPanel`. */
  openHint?: string;
  /**
   * Optional CSS custom properties applied to the panel root, for example `{ '--dc-accent': '#7c3aed' }`.
   * See `styles.ts` for the names. The UI package does not read any host theme API.
   */
  cssVariables?: Record<string, string>;
}

/** What the user is looking at for one draft. Not part of the session, so it lives in the panel. */
interface DraftView {
  /** Version shown read-only; null follows the latest version. */
  version: number | null;
  compare: { a: number; b: number } | null;
  showChanges: boolean;
  previewHidden: boolean;
}

const DEFAULT_VIEW: DraftView = { version: null, compare: null, showChanges: false, previewHidden: false };

const STATUS_LABEL: Record<DraftState['status'], string | null> = {
  clean: null,
  dirty: 'Unsent changes',
  staged: 'In your message',
  'staged-stale': 'Message has older changes',
  sent: 'Sent, waiting for a new version',
  'stale-base': 'Based on an older version',
};

const STALE_TEXT: Record<NonNullable<DraftState['staleReason']>, string> = {
  base_missing: 'The version your changes were based on is no longer in the chat history.',
  base_changed: 'The version your changes were based on has changed since they were saved.',
  newer_version: 'A newer version arrived after you made these changes.',
};

function sameRange(a: SelectionRange | null, b: SelectionRange | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.startLine === b.startLine &&
    a.startOffset === b.startOffset &&
    a.endLine === b.endLine &&
    a.endOffset === b.endOffset
  );
}

function draftLabel(draft: DraftState): string {
  return draft.title !== undefined && draft.title !== '' ? draft.title : draft.draftId;
}

function EmptyState({ openHint, phase }: { openHint: string | undefined; phase: SessionSnapshot['phase'] }): ReactElement {
  return (
    <div style={{ ...styles.box, ...styles.muted }} data-testid="empty-state">
      <div style={styles.title}>{phase === 'ready' ? 'No drafts yet' : 'Waiting for drafts'}</div>
      <div>Ask the agent to write a draft, for example a letter, a post or an outline you want to refine.</div>
      <div>
        With the Draft Canvas skill installed, the agent puts the text in a draft block and it shows up here to edit.
        Your edits go back to the agent with your next message.
      </div>
      {openHint !== undefined && openHint !== '' ? <div>{openHint}</div> : null}
    </div>
  );
}

interface DraftBodyProps {
  controller: DraftSessionController;
  snapshot: SessionSnapshot;
  draft: DraftState;
  view: DraftView;
  setView: (patch: Partial<DraftView>) => void;
  selection: SelectionRange | null;
  onSelectionChange: (range: SelectionRange | null) => void;
}

/** Header, pager and the main area (editor, preview, compare or review) of the selected draft. */
function DraftBody({ controller, snapshot, draft, view, setView, selection, onSelectionChange }: DraftBodyProps): ReactElement {
  const total = draft.versions.length;
  const latest = draft.versions[total - 1];
  const shownN = view.version ?? total;
  const olderShown = total > 0 && shownN < total;
  const previewVisible = draft.preview !== undefined && snapshot.active && !view.previewHidden;
  const statusLabel = STATUS_LABEL[draft.status];
  const working = draft.workingCopy;

  const onEdit = useCallback(
    (text: string) => {
      controller.edit(draft.draftId, text);
    },
    [controller, draft.draftId],
  );

  const goto = (n: number): void => setView({ version: n >= total ? null : Math.max(1, n), compare: null, showChanges: false });
  const compare = view.compare;
  const compareA = compare !== null ? draft.versions[compare.a - 1] : undefined;
  const compareB = compare !== null ? draft.versions[compare.b - 1] : undefined;

  const header = (
    <div style={styles.row}>
      <span style={styles.title}>{draftLabel(draft)}</span>
      {total > 0 ? (
        <>
          <button
            type="button"
            style={{ ...styles.buttonSmall, ...(shownN <= 1 ? styles.buttonDisabled : {}) }}
            disabled={shownN <= 1}
            aria-label="Previous version"
            onClick={() => goto(shownN - 1)}
          >
            ‹
          </button>
          <span data-testid="version-label">
            v{shownN} of {total}
          </span>
          <button
            type="button"
            style={{ ...styles.buttonSmall, ...(!olderShown ? styles.buttonDisabled : {}) }}
            disabled={!olderShown}
            aria-label="Next version"
            onClick={() => goto(shownN + 1)}
          >
            ›
          </button>
          {olderShown ? (
            <button type="button" style={styles.buttonSmall} onClick={() => goto(total)}>
              Latest
            </button>
          ) : null}
          {total >= 2 ? (
            <button
              type="button"
              style={styles.buttonSmall}
              aria-pressed={compare !== null}
              onClick={() =>
                setView({
                  compare: compare !== null ? null : { a: Math.max(1, total - 1), b: total },
                  showChanges: false,
                })
              }
            >
              {compare !== null ? 'Close compare' : 'Compare'}
            </button>
          ) : null}
        </>
      ) : null}
      <span style={styles.spacer} />
      {draft.preview !== undefined && snapshot.active ? (
        <span style={{ ...styles.badge, ...styles.badgeStreaming }} data-testid="streaming-badge">
          {draft.preview.closed ? 'new version received' : 'streaming'}
        </span>
      ) : null}
      {statusLabel !== null ? (
        <span style={styles.badge} data-testid="status-badge">
          {statusLabel}
        </span>
      ) : null}
    </div>
  );

  const compareControls =
    compare !== null ? (
      <div style={styles.row}>
        <label style={styles.muted}>
          From{' '}
          <select
            style={styles.select}
            value={compare.a}
            onChange={(e) => setView({ compare: { a: Number(e.target.value), b: compare.b } })}
          >
            {draft.versions.map((v) => (
              <option key={v.n} value={v.n}>
                v{v.n}
              </option>
            ))}
          </select>
        </label>
        <label style={styles.muted}>
          to{' '}
          <select
            style={styles.select}
            value={compare.b}
            onChange={(e) => setView({ compare: { a: compare.a, b: Number(e.target.value) } })}
          >
            {draft.versions.map((v) => (
              <option key={v.n} value={v.n}>
                v{v.n}
              </option>
            ))}
          </select>
        </label>
      </div>
    ) : null;

  const staleBanner =
    draft.status === 'stale-base' && draft.staleReason !== undefined ? (
      <div style={bannerStyle('warning')} role="alert">
        <span style={styles.spacer}>{STALE_TEXT[draft.staleReason]} They are not sent unless you review or discard them.</span>
        <button type="button" style={styles.buttonSmall} onClick={() => controller.openReview(draft.draftId)}>
          Review against latest
        </button>
        <button type="button" style={styles.buttonSmall} onClick={() => controller.discardChanges(draft.draftId)}>
          Discard
        </button>
      </div>
    ) : null;

  let main: ReactElement;
  let canRewrite = false;
  if (draft.review !== undefined) {
    const review = draft.review;
    main = (
      <ReviewView
        review={review}
        onDecision={(i, d) => controller.setReviewDecision(draft.draftId, i, d)}
        onDecideAll={(d) => controller.setAllReviewDecisions(draft.draftId, d)}
        onDone={() => controller.finishReview(draft.draftId)}
        onCancel={() => controller.cancelReview(draft.draftId)}
      />
    );
  } else if (compare !== null && compareA !== undefined && compareB !== undefined) {
    main = (
      <MergeCompare
        left={compareA.body}
        right={compareB.body}
        leftLabel={`v${compareA.n}`}
        rightLabel={`v${compareB.n}`}
        lang={draft.lang}
      />
    );
  } else if (view.showChanges && working !== undefined && latest !== undefined) {
    const base = draft.versions[working.baseVersion - 1] ?? latest;
    main = (
      <MergeCompare
        left={base.body}
        right={working.text}
        leftLabel={`v${base.n} (agent)`}
        rightLabel="Your changes"
        lang={draft.lang}
      />
    );
  } else if (draft.preview !== undefined && previewVisible) {
    main = (
      <DraftEditor
        docKey={`${draft.draftId}:preview:${draft.preview.messageId}`}
        text={draft.preview.body}
        readOnly
        lang={draft.preview.lang}
        label="Streaming preview"
      />
    );
  } else if (latest !== undefined && olderShown) {
    const shown = draft.versions[shownN - 1] ?? latest;
    main = (
      <DraftEditor
        docKey={`${draft.draftId}:v${shown.n}:readonly`}
        text={shown.body}
        readOnly
        lang={shown.lang}
        label={`Version ${shown.n}, read-only`}
      />
    );
  } else if (latest !== undefined) {
    canRewrite = draft.editable;
    main = (
      <DraftEditor
        docKey={`${draft.draftId}:v${latest.n}`}
        text={working?.text ?? latest.body}
        readOnly={!draft.editable}
        lang={latest.lang}
        label={`${draftLabel(draft)}, latest version`}
        onChange={onEdit}
        onSelectionChange={onSelectionChange}
      />
    );
  } else {
    main = <div style={{ ...styles.box, ...styles.muted }}>Waiting for the agent to finish the draft…</div>;
  }

  const showSelection = canRewrite && selection !== null && draft.review === undefined;

  return (
    <>
      {header}
      {compareControls}
      {draft.preview !== undefined && snapshot.active && total > 0 ? (
        <div style={styles.row}>
          <span style={styles.muted}>
            {previewVisible ? 'Showing the incoming text.' : 'A new version is arriving.'}
          </span>
          <button type="button" style={styles.buttonSmall} onClick={() => setView({ previewHidden: !view.previewHidden })}>
            {previewVisible ? 'Show current version' : 'Show incoming text'}
          </button>
        </div>
      ) : null}
      {staleBanner}
      {main}
      {showSelection && selection !== null ? (
        <RewritePopover controller={controller} draft={draft} range={selection} mode={snapshot.rewrite} />
      ) : null}
      {latest !== undefined && draft.review === undefined ? (
        <StagingBar
          controller={controller}
          drafts={snapshot.drafts}
          selected={draft}
          showingChanges={view.showChanges}
          onToggleShowChanges={() => setView({ showChanges: !view.showChanges, compare: null })}
        />
      ) : null}
    </>
  );
}

/**
 * The Draft Canvas side panel (ADAPTER_INTERFACE section 14.1, design section 6). It owns one
 * `DraftSessionController` for `adapter` and renders its snapshots: banners, draft list, version
 * pager, editor, staging bar, rewrite popover, per-hunk review and notices.
 *
 * Visibility (REQ-16): `active === false` hides the panel (`display: none`) but keeps it mounted so the
 * editor state survives. The controller stops publishing and omits streaming previews while hidden; the
 * panel starts no timers or animations, and the controller catches up once when it becomes visible.
 * `active === undefined` counts as visible.
 */
export function DraftCanvasPanel({ adapter, active, openHint, cssVariables }: DraftCanvasPanelProps): ReactElement {
  const { controller, snapshot } = useDraftSession(adapter, active);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [views, setViews] = useState<Record<string, DraftView>>({});
  const [selection, setSelection] = useState<SelectionRange | null>(null);

  const rootStyle = useMemo<CSSProperties>(
    () => ({
      ...styles.root,
      ...(cssVariables as CSSProperties | undefined),
      ...(active === false ? styles.hidden : {}),
    }),
    [cssVariables, active],
  );

  const onSelectionChange = useCallback((range: SelectionRange | null) => {
    setSelection((current) => (sameRange(current, range) ? current : range));
  }, []);

  if (controller === null || snapshot === null) {
    return (
      <div style={rootStyle} data-testid="draft-canvas-panel">
        <div style={styles.muted}>Starting Draft Canvas…</div>
      </div>
    );
  }

  const drafts = snapshot.drafts;
  const selected = drafts.find((d) => d.draftId === selectedId) ?? drafts[drafts.length - 1];
  const view = selected !== undefined ? (views[selected.draftId] ?? DEFAULT_VIEW) : DEFAULT_VIEW;
  const setView = (patch: Partial<DraftView>): void => {
    if (selected === undefined) return;
    const id = selected.draftId;
    setSelection(null);
    setViews((all) => ({ ...all, [id]: { ...(all[id] ?? DEFAULT_VIEW), ...patch } }));
  };

  // Show the picker whenever there is a choice to make: several chats are listed, or no chat is attached yet
  // (including a single listed chat that was not picked automatically).
  const mustChoose = snapshot.session === null && snapshot.sessions.length > 0;
  const sessionPicker =
    snapshot.sessions.length > 1 || mustChoose ? (
      <label style={mustChoose ? { ...styles.title, display: 'flex', alignItems: 'center', gap: 6 } : styles.muted}>
        {mustChoose ? 'Choose a chat to follow' : 'Chat'}{' '}
        <select
          style={styles.select}
          aria-label="Chat"
          data-testid="session-picker"
          value={snapshot.session?.sessionId ?? ''}
          onChange={(e) => {
            const ref = snapshot.sessions.find((s) => s.sessionId === e.target.value);
            if (ref !== undefined) void controller.selectSession(ref);
          }}
        >
          {snapshot.session === null ? <option value="">Choose a chat…</option> : null}
          {snapshot.sessions.map((s) => (
            <option key={s.sessionId} value={s.sessionId}>
              {s.title ?? s.sessionId}
            </option>
          ))}
        </select>
      </label>
    ) : null;

  const noSession = snapshot.phase === 'ready' && snapshot.session === null;

  return (
    <div style={rootStyle} data-testid="draft-canvas-panel" aria-hidden={active === false ? true : undefined}>
      <StatusBanners snapshot={snapshot} controller={controller} />

      {sessionPicker !== null || drafts.length > 1 ? (
        <div style={styles.row}>
          {sessionPicker}
          {drafts.length > 1
            ? drafts.map((d) => (
                <button
                  key={d.draftId}
                  type="button"
                  style={{ ...styles.chip, ...(selected?.draftId === d.draftId ? styles.chipSelected : {}) }}
                  aria-pressed={selected?.draftId === d.draftId}
                  title={d.draftId}
                  onClick={() => {
                    setSelection(null);
                    setSelectedId(d.draftId);
                  }}
                >
                  {draftLabel(d)}
                  {d.preview !== undefined && snapshot.active ? ' ⋯' : ''}
                  {d.status === 'dirty' || d.status === 'staged-stale' ? ' •' : ''}
                </button>
              ))
            : null}
        </div>
      ) : null}

      {noSession ? (
        <div style={{ ...styles.box, ...styles.muted }} data-testid="no-session">
          {snapshot.sessions.length > 0 ? (
            <div>
              No chat is selected yet. Pick the chat you are working in from the list above, and its drafts will
              appear here.
            </div>
          ) : (
            <>
              <div>No chat found. Open or start a chat, then check again.</div>
              <div>
                <button type="button" style={styles.buttonSmall} onClick={() => void controller.refresh()}>
                  Check again
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}

      {selected === undefined ? (
        noSession ? null : <EmptyState openHint={openHint} phase={snapshot.phase} />
      ) : (
        <DraftBody
          controller={controller}
          snapshot={snapshot}
          draft={selected}
          view={view}
          setView={setView}
          selection={selection}
          onSelectionChange={onSelectionChange}
        />
      )}

      <NoticeList notices={snapshot.notices} controller={controller} />
    </div>
  );
}
