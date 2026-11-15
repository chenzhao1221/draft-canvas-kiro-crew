import { describe, expect, it } from 'vitest';
import { chatEventsGranted } from '../src/grants';

describe('chatEventsGranted', () => {
  it('is false while the slots:user grant is still pending (approved list empty)', () => {
    expect(chatEventsGranted([])).toBe(false);
    expect(chatEventsGranted(['notification'])).toBe(false);
  });

  it('is true once a slots scope or a wildcard is approved', () => {
    expect(chatEventsGranted(['slots:user'])).toBe(true);
    expect(chatEventsGranted(['slots:all'])).toBe(true);
    expect(chatEventsGranted(['*'])).toBe(true);
  });

  it('does not warn when the SDK exposes no permissions', () => {
    expect(chatEventsGranted(undefined)).toBe(true);
  });
});
