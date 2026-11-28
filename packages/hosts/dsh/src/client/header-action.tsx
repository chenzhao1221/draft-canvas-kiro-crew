// "Draft Canvas" button in the Session header actions (REQ-2.3). A module-scope function component: it
// gets its label and its `open` function through the slot `inject` callback, never through a Cordis `ctx`.
import type { ReactElement } from 'react';

export interface DraftCanvasHeaderButtonProps {
  /** Opens or focuses the Draft Canvas tab of this Session. Must not throw. */
  open: () => void;
  /** Localized button text. */
  label: string;
}

export function DraftCanvasHeaderButton({ open, label }: DraftCanvasHeaderButtonProps): ReactElement {
  return (
    <button
      type="button"
      onClick={open}
      style={{
        font: 'inherit',
        color: 'inherit',
        background: 'transparent',
        border: '1px solid var(--dsw-alias-border-l3, currentColor)',
        borderRadius: 6,
        padding: '2px 8px',
        cursor: 'pointer',
      }}
    >
      {label}
    </button>
  );
}
