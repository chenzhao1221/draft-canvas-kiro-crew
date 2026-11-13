import type { CSSProperties } from 'react';

/**
 * The panel has no stylesheet pipeline, so styles are inline objects built on CSS custom
 * properties with neutral fallbacks. A host can override them by passing `cssVariables` to
 * `DraftCanvasPanel` (for example `{ '--dc-accent': '#7c3aed' }`). The UI package has no
 * dependency on any host theme API.
 */
const v = (name: string, fallback: string): string => `var(--dc-${name}, ${fallback})`;

export const color = {
  fg: v('fg', 'inherit'),
  bg: v('bg', 'transparent'),
  muted: v('muted', 'rgba(128, 128, 128, 0.95)'),
  border: v('border', 'rgba(128, 128, 128, 0.4)'),
  accent: v('accent', '#2563eb'),
  accentFg: v('accent-fg', '#ffffff'),
  warnBg: v('warn-bg', 'rgba(234, 179, 8, 0.16)'),
  warnBorder: v('warn-border', 'rgba(202, 138, 4, 0.7)'),
  dangerBg: v('danger-bg', 'rgba(239, 68, 68, 0.14)'),
  dangerBorder: v('danger-border', 'rgba(220, 38, 38, 0.7)'),
  infoBg: v('info-bg', 'rgba(59, 130, 246, 0.12)'),
  infoBorder: v('info-border', 'rgba(37, 99, 235, 0.6)'),
  addBg: v('add-bg', 'rgba(34, 197, 94, 0.18)'),
  delBg: v('del-bg', 'rgba(239, 68, 68, 0.16)'),
};

const button: CSSProperties = {
  font: 'inherit',
  fontSize: 13,
  padding: '4px 10px',
  borderRadius: 6,
  border: `1px solid ${color.border}`,
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
};

export const styles = {
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    height: '100%',
    minHeight: 0,
    boxSizing: 'border-box',
    padding: 8,
    fontSize: 13,
    lineHeight: 1.4,
    color: color.fg,
    background: color.bg,
  } satisfies CSSProperties,
  hidden: { display: 'none' } satisfies CSSProperties,
  row: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
  muted: { color: color.muted } satisfies CSSProperties,
  button,
  buttonPrimary: {
    ...button,
    background: color.accent,
    borderColor: color.accent,
    color: color.accentFg,
  } satisfies CSSProperties,
  buttonDisabled: { opacity: 0.5, cursor: 'not-allowed' } satisfies CSSProperties,
  buttonSmall: { ...button, fontSize: 12, padding: '2px 8px' } satisfies CSSProperties,
  chip: {
    ...button,
    padding: '2px 8px',
    borderRadius: 12,
    maxWidth: 180,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  } satisfies CSSProperties,
  chipSelected: { borderColor: color.accent, background: color.infoBg } satisfies CSSProperties,
  badge: {
    fontSize: 11,
    padding: '1px 6px',
    borderRadius: 10,
    border: `1px solid ${color.border}`,
    color: color.muted,
    whiteSpace: 'nowrap',
  } satisfies CSSProperties,
  badgeStreaming: { borderColor: color.accent, color: color.accent } satisfies CSSProperties,
  title: { fontWeight: 600, fontSize: 14 } satisfies CSSProperties,
  banner: {
    padding: '6px 8px',
    borderRadius: 6,
    border: '1px solid',
    display: 'flex',
    gap: 8,
    alignItems: 'flex-start',
  } satisfies CSSProperties,
  bannerInfo: { background: color.infoBg, borderColor: color.infoBorder } satisfies CSSProperties,
  bannerWarning: { background: color.warnBg, borderColor: color.warnBorder } satisfies CSSProperties,
  bannerError: { background: color.dangerBg, borderColor: color.dangerBorder } satisfies CSSProperties,
  editorBox: {
    flex: 1,
    minHeight: 160,
    overflow: 'auto',
    border: `1px solid ${color.border}`,
    borderRadius: 6,
  } satisfies CSSProperties,
  box: {
    border: `1px solid ${color.border}`,
    borderRadius: 6,
    padding: 8,
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  } satisfies CSSProperties,
  textarea: {
    font: 'inherit',
    fontSize: 13,
    width: '100%',
    boxSizing: 'border-box',
    minHeight: 48,
    resize: 'vertical',
    padding: 6,
    borderRadius: 6,
    border: `1px solid ${color.border}`,
    background: 'transparent',
    color: 'inherit',
  } satisfies CSSProperties,
  select: {
    font: 'inherit',
    fontSize: 12,
    padding: '2px 4px',
    borderRadius: 6,
    border: `1px solid ${color.border}`,
    background: 'transparent',
    color: 'inherit',
  } satisfies CSSProperties,
  hunk: {
    border: `1px solid ${color.border}`,
    borderRadius: 6,
    overflow: 'hidden',
  } satisfies CSSProperties,
  hunkBar: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: '3px 8px',
    borderBottom: `1px solid ${color.border}`,
  } satisfies CSSProperties,
  pre: {
    margin: 0,
    padding: '4px 8px',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    fontFamily: 'var(--dc-editor-font, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)',
    fontSize: 'var(--dc-editor-font-size, 12px)',
  } satisfies CSSProperties,
  preAdd: { background: color.addBg } satisfies CSSProperties,
  preDel: { background: color.delBg } satisfies CSSProperties,
  list: { margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4 } satisfies CSSProperties,
};

export function bannerStyle(level: 'info' | 'warning' | 'error'): CSSProperties {
  if (level === 'error') return { ...styles.banner, ...styles.bannerError };
  if (level === 'warning') return { ...styles.banner, ...styles.bannerWarning };
  return { ...styles.banner, ...styles.bannerInfo };
}
