import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The panel is React + CodeMirror 6 and needs a DOM, so component tests run under jsdom.
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    passWithNoTests: false,
  },
});
