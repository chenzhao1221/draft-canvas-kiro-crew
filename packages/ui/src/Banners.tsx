import type { ReactElement, ReactNode } from 'react';
import type { DraftSessionController, Notice, NoticeLevel, SessionSnapshot } from '@draft-canvas/core';
import { bannerStyle, styles } from './styles';

function Banner({
  level,
  children,
  action,
}: {
  level: NoticeLevel;
  children: ReactNode;
  action?: { label: string; onClick: () => void };
}): ReactElement {
  return (
    <div style={bannerStyle(level)} role={level === 'info' ? 'status' : 'alert'}>
      <span style={styles.spacer}>{children}</span>
      {action !== undefined ? (
        <button type="button" style={styles.buttonSmall} onClick={action.onClick}>
          {action.label}
        </button>
      ) : null}
    </div>
  );
}

/**
 * Banners for state that concerns the whole panel (design section 6, item 1): connection and loading
 * state, transcript fidelity, history window and where working copies are kept. Banners for one draft
 * (stale base) are rendered by the panel next to that draft.
 */
export function StatusBanners({
  snapshot,
  controller,
}: {
  snapshot: SessionSnapshot;
  controller: DraftSessionController;
}): ReactElement | null {
  const items: ReactElement[] = [];

  if (snapshot.phase === 'connecting') {
    items.push(
      <Banner key="connecting" level="info">
        Connecting to {snapshot.host.info.displayName}…
      </Banner>,
    );
  } else if (snapshot.phase === 'loading') {
    items.push(
      <Banner key="loading" level="info">
        Loading the chat history…
      </Banner>,
    );
  } else if (snapshot.phase === 'error') {
    items.push(
      <Banner key="error" level="error" action={{ label: 'Retry', onClick: () => void controller.retryConnect() }}>
        Could not reach {snapshot.host.info.displayName}. Your drafts are not shown until the connection works.
      </Banner>,
    );
  }

  if (snapshot.connection === 'reconnecting') {
    items.push(
      <Banner key="reconnecting" level="warning">
        Connection lost. Reconnecting… New replies may be missing until it is back.
      </Banner>,
    );
  } else if (snapshot.connection === 'disconnected' && snapshot.phase !== 'error') {
    items.push(
      <Banner key="disconnected" level="error" action={{ label: 'Reload', onClick: () => void controller.refresh() }}>
        Disconnected from {snapshot.host.info.displayName}.
      </Banner>,
    );
  }

  if (snapshot.fidelity === 'context-only') {
    items.push(
      <Banner key="fidelity" level="warning">
        Your changes go to the agent when you send your message. Whether they stay in the saved chat history after a
        reload has not been confirmed for {snapshot.host.info.displayName} yet, so do not rely on them appearing there.
      </Banner>,
    );
  }

  if (snapshot.completeness === 'window') {
    items.push(
      <Banner key="window" level="info">
        Only part of this chat&apos;s history is available. Older versions may be missing, and version numbers count from
        the first one that is visible.
      </Banner>,
    );
  }

  if (snapshot.storageMode === 'memory') {
    items.push(
      <Banner key="memory" level="info">
        Unsent changes are kept in memory only and are lost when this panel closes.
      </Banner>,
    );
  }

  if (items.length === 0) return null;
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>{items}</div>;
}

/** Dismissible notices produced by the controller (storage errors, unfinished drafts, unanswered rewrites…). */
export function NoticeList({
  notices,
  controller,
}: {
  notices: readonly Notice[];
  controller: DraftSessionController;
}): ReactElement | null {
  if (notices.length === 0) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }} data-testid="notices">
      {notices.map((notice) => (
        <Banner
          key={notice.id}
          level={notice.level}
          action={{ label: 'Dismiss', onClick: () => controller.dismissNotice(notice.id) }}
        >
          {notice.message}
        </Banner>
      ))}
    </div>
  );
}
