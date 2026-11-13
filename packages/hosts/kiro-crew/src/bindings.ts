/**
 * Thin wrapper over the Kiro Crew App SDK hooks (design section 7.2).
 *
 * React hooks cannot be called inside a class, so `panel.tsx` calls them and hands plain functions to
 * `KiroCrewAdapter` through this shape. The adapter never imports `@kirocrew/app-sdk` itself, which keeps
 * it testable with recorded traffic and a fake `CrewBindings`.
 */
export interface CrewBindings {
  api: {
    /** `useAppApi().get`: a Gateway route listed in `permissions.api`. Resolves to the parsed JSON body. */
    get(path: string): Promise<unknown>;
    /** `useAppApi().post`. */
    post(path: string, body: unknown): Promise<unknown>;
  };
  /** `useChatLauncher().openChat`. `autoSend: false` appends to the unsent composer. */
  openChat(options: { slotKey: string; message: string; autoSend: boolean }): void | Promise<void>;
  /**
   * The chat the tab belongs to. Unresolved (V-1): Crew 0.12.2 documents no way for a panel tab to learn its
   * slot, so the panel passes `null`. The adapter then auto-picks from the session list when the list singles
   * out one chat, and otherwise the user chooses from the session picker.
   */
  slotKey: string | null;
  /** Host version if the SDK exposes it (`useAppInfo().hostVersion`). */
  hostVersion?: string;
}
