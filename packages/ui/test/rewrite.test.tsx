import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ReactElement } from 'react';
import { DraftSessionController, type DraftState, type RewriteMode, type SelectionRange } from '@draft-canvas/core';
import { DraftCanvasPanel } from '../src/index';
// RewritePopover is not part of the package's public API; the test uses the component module directly.
import { RewritePopover } from '../src/RewritePopover';
import { assistantMessage, editorView, selectRange } from './support/dom';
import { UiFakeHost, draftReply } from './support/fake-host';

afterEach(cleanup);

const BODY = 'Line one.\nLine two.\nLine three.';

async function makeController(body = BODY): Promise<{ host: UiFakeHost; controller: DraftSessionController }> {
  const host = new UiFakeHost({ messages: [assistantMessage('a1', draftReply('d1', body))] });
  const controller = new DraftSessionController({ adapter: host });
  await controller.start();
  return { host, controller };
}

function draftOf(controller: DraftSessionController): DraftState {
  const draft = controller.getSnapshot()?.drafts.find((d) => d.draftId === 'd1');
  if (draft === undefined) throw new Error('draft d1 is missing');
  return draft;
}

function hunkRange(): SelectionRange {
  return { startLine: 2, startOffset: 0, endLine: 2, endOffset: 8 };
}

/**
 * Rewrite gating (REQ-12.1-12.8): the popover only exists when the host can rewrite, it refuses an empty
 * instruction, it refuses a selection that includes unsent edits, and it is only offered on the latest
 * version of the draft.
 */
describe('RewritePopover', () => {
  it('renders nothing when the host cannot send a rewrite', async () => {
    const { controller } = await makeController();
    const mode: RewriteMode = 'unavailable';
    const { container } = render(
      <RewritePopover controller={controller} draft={draftOf(controller)} range={hunkRange()} mode={mode} />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('disables the send button until the instruction is not just whitespace', async () => {
    const { controller } = await makeController();
    render(<RewritePopover controller={controller} draft={draftOf(controller)} range={hunkRange()} mode="send" />);

    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);

    const input = screen.getByLabelText('Rewrite instruction') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: '   ' } });
    expect(send.disabled).toBe(true);

    fireEvent.change(input, { target: { value: 'Make it shorter.' } });
    expect(send.disabled).toBe(false);
  });

  it('sends a draft-rewrite message for the latest version', async () => {
    const { host, controller } = await makeController();
    render(<RewritePopover controller={controller} draft={draftOf(controller)} range={hunkRange()} mode="send" />);

    fireEvent.change(screen.getByLabelText('Rewrite instruction'), { target: { value: 'Make it shorter.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(host.sent).toHaveLength(1));
    const sent = host.sent[0] ?? '';
    expect(sent.startsWith('```draft-rewrite id="d1" rev="1" start_line="2"')).toBe(true);
    expect(sent).toContain('\n\nMake it shorter.');
    expect(draftOf(controller).pendingRewrite?.rev).toBe(1);
  });

  it('refuses a selection that includes unsent edits', async () => {
    const { controller } = await makeController();
    controller.edit('d1', 'Line one changed.\nLine two.\nLine three.');
    const draft = draftOf(controller);

    render(
      <RewritePopover
        controller={controller}
        draft={draft}
        range={{ startLine: 1, startOffset: 0, endLine: 1, endOffset: 4 }}
        mode="send"
      />,
    );

    expect(screen.getAllByRole('alert').map((node) => node.textContent).join('\n')).toContain(
      'This selection includes unsent edits',
    );
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('allows a selection outside the edited lines', async () => {
    const { controller } = await makeController();
    controller.edit('d1', 'Line one changed.\nLine two.\nLine three.');

    render(
      <RewritePopover controller={controller} draft={draftOf(controller)} range={hunkRange()} mode="send" />,
    );

    expect(screen.queryByText(/This selection includes unsent edits/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Rewrite instruction'), { target: { value: 'Soften it.' } });
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('puts the request in the composer when the host cannot send now', async () => {
    const host = new UiFakeHost({
      messages: [assistantMessage('a1', draftReply('d1', BODY))],
      capabilities: { canSendNow: false },
    });
    const controller = new DraftSessionController({ adapter: host });
    await controller.start();

    render(<RewritePopover controller={controller} draft={draftOf(controller)} range={hunkRange()} mode="compose" />);
    fireEvent.change(screen.getByLabelText('Rewrite instruction'), { target: { value: 'Tighten it.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to my message' }));

    await waitFor(() => expect(host.injected).toHaveLength(1));
    expect(host.injected[0]).toContain('```draft-rewrite id="d1"');
    expect(host.sent).toHaveLength(0);
  });
});

describe('panel rewrite gating', () => {
  function panelFor(host: UiFakeHost): ReactElement {
    return <DraftCanvasPanel adapter={host} />;
  }

  it('shows the popover for a selection in the latest version and hides it on an older version', async () => {
    const host = new UiFakeHost({
      messages: [
        assistantMessage('a1', draftReply('d1', BODY)),
        assistantMessage('a2', draftReply('d1', `${BODY}\nLine four.`)),
      ],
    });
    render(panelFor(host));
    await waitFor(() => expect(screen.getByTestId('draft-editor')).toBeDefined());
    await waitFor(() => expect(screen.getByText('v2 of 2')).toBeDefined());

    selectRange(editorView(), 0, 4);
    await waitFor(() => expect(screen.getByTestId('rewrite-popover')).toBeDefined());

    fireEvent.click(screen.getByRole('button', { name: 'Previous version' }));
    await waitFor(() => expect(screen.getByText('v1 of 2')).toBeDefined());
    expect(screen.queryByTestId('rewrite-popover')).toBeNull();
  });
});
