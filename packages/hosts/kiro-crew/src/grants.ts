/**
 * Whether Crew will deliver chat frames (`chat_chunk`, `chat_done`, `chat_message`) for the user's own
 * chats. Crew 0.12.2 only sends them for chats an app owns unless `permissions.events` holds a `slots:`
 * scope, and an update stages new entries until the user approves them. `undefined` (an SDK that does not
 * expose permissions) counts as granted, so the panel does not warn on a guess.
 */
export function chatEventsGranted(events: readonly string[] | undefined): boolean {
  if (events === undefined) return true;
  return events.some((e) => e === '*' || e === 'slots:user' || e === 'slots:all');
}
