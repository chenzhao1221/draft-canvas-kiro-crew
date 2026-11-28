// Host face of the DSH plugin (REQ-1.5, REQ-1.6). The plugin name is the bare package name and
// apply() does nothing: all registrations happen in the Client face (src/client/index.ts).

export const name = '@draft-canvas/host-dsh';

export function apply(): void {
  // Intentionally empty. The Host face registers nothing on the DSH host.
}
