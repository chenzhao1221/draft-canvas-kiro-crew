import { describe, expect, it } from 'vitest';

/**
 * Harness smoke test only: proves that Vitest runs this package's tests under jsdom with a
 * working localStorage, which the Crew adapter needs. It intentionally does not import
 * `../src/index` while the adapter and panel entry are still being written by Kiro.
 */
describe('kiro-crew host test harness', () => {
  it('runs in a jsdom environment with localStorage', () => {
    expect(typeof document).toBe('object');
    window.localStorage.setItem('draft-canvas:harness', 'ok');
    expect(window.localStorage.getItem('draft-canvas:harness')).toBe('ok');
    window.localStorage.removeItem('draft-canvas:harness');
  });

  it('executes assertions', () => {
    expect(1 + 1).toBe(2);
  });
});
