// Client face of the DSH plugin (design D§3.4, REQ-2). Everything is registered in `ctx.effect`, so DSH
// removes it when the plugin unloads. This file builds no UI: the bodies are module-scope components.
import { DraftCanvasTabBody } from './body';
import { DraftCanvasHeaderButton } from './header-action';
import { TAB_ID, TAB_KIND, bindOwnCopy, createFace, safeOpen, type DraftCanvasFace } from './ops';

/** Cordis services the Client face uses. */
export const inject = ['slots', 'locale', 'theme', 'sessions', 'sidebarRight', 'sidebarRightTabs'];

export function apply(ctx: DshCtx): void {
  const t = bindOwnCopy(ctx);

  // One face per Session, so the body keeps the same objects across renders of the slot.
  const faces = new Map<string, { draftCanvas: DraftCanvasFace }>();
  const faceFor = (sessionId: string): { draftCanvas: DraftCanvasFace } => {
    let injected = faces.get(sessionId);
    if (injected === undefined) {
      injected = { draftCanvas: createFace(ctx, sessionId) };
      faces.set(sessionId, injected);
    }
    return injected;
  };
  ctx.effect(() => () => faces.clear(), 'draft-canvas faces');

  ctx.effect(
    () =>
      ctx.sidebarRightTabs.register({
        id: TAB_ID,
        kind: TAB_KIND,
        keepMounted: true,
        title: () => t('tab.title'),
        guide: [{ id: 'open', order: 500, title: () => t('guide.title'), description: () => t('guide.description') }],
      }),
    'draft-canvas tab type',
  );

  ctx.effect(
    () =>
      ctx.slots.inject('sidebar.right.pane.tab', () =>
        ctx.slots.register(
          { name: 'sidebar.right.pane.tab', key: TAB_ID, inject: (sessionId: string) => faceFor(sessionId) },
          DraftCanvasTabBody,
        ),
      ),
    'draft-canvas body',
  );

  ctx.effect(
    () =>
      ctx.slots.inject('conversation.session.header.actions', () =>
        ctx.slots.register(
          {
            name: 'conversation.session.header.actions',
            id: 'draft-canvas',
            inject: (sessionId: string) => ({ open: () => safeOpen(ctx, sessionId), label: t('header.button') }),
          },
          DraftCanvasHeaderButton,
        ),
      ),
    'draft-canvas header action',
  );
}
