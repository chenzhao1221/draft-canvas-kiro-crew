// Copied from packages/hosts/kiro-crew/src/diag.ts. Keep the two copies in step.
/**
 * A small in-memory diagnostic log (last 200 lines) for the panel's "Diagnostics" button. It records
 * what happened (frames, re-reads, history reads, errors), never draft or message text.
 */
const MAX_LINES = 200;
const lines: string[] = [];

function stamp(): string {
  const d = new Date();
  const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

export function diag(line: string): void {
  lines.push(`${stamp()} ${line}`);
  if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
}

export function diagText(header: string): string {
  return [header, ...lines].join('\n');
}

/** For tests. */
export function clearDiag(): void {
  lines.length = 0;
}
