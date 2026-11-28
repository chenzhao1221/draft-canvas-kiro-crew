import { describe, expect, it } from 'vitest';

/**
 * Harness smoke test only: proves that Vitest runs this package's tests under jsdom. It imports
 * nothing from `src/` yet, because the DSH modules are added by later tasks.
 */
describe('dsh host test harness', () => {
  it('runs in a jsdom environment', () => {
    expect(typeof document).toBe('object');
  });
});
