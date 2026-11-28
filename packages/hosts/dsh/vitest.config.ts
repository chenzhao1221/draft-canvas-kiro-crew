import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The DSH host touches localStorage, DOM events and React rendering, so run its tests under jsdom.
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    passWithNoTests: false,
  },
});
