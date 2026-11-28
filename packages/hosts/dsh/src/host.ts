// Host face of the DSH plugin (REQ-1.5, REQ-1.6). The plugin name is the bare package name and
// apply() does nothing: all registrations happen in the Client face (src/client/index.ts).

declare const __DSH_BUNDLE_NAME__: string;
export const name = typeof __DSH_BUNDLE_NAME__ === 'string' ? __DSH_BUNDLE_NAME__ : '@draft-canvas/host-dsh';

export function apply(): void {
  // Intentionally empty. The Host face registers nothing on the DSH host.
}
