import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The Crew adapter touches localStorage and DOM events, so run it under jsdom too.
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    passWithNoTests: false,
  },
});
