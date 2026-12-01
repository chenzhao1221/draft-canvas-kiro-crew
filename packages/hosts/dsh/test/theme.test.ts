import { describe, expect, it } from 'vitest';
import { DARK_THEME_VARIABLES, LIGHT_THEME_VARIABLES, inferThemeFromHostVariables } from '@draft-canvas/ui';
import { dshCssVariables } from '../src/theme';

const PANEL_KEYS = [
  '--dc-bg',
  '--dc-editor-bg',
  '--dc-fg',
  '--dc-muted',
  '--dc-border',
  '--dc-accent',
  '--dc-accent-fg',
  '--dc-danger',
  '--dc-success',
  '--dc-warning',
  '--dc-info',
];

const TOKEN_FORM = /^var\(--dsw-alias-[a-z0-9-]+, .+\)$/;

describe('dshCssVariables', () => {
  for (const scheme of ['light', 'dark'] as const) {
    it(`covers all eleven panel variables for ${scheme}`, () => {
      const vars = dshCssVariables(scheme);
      expect(Object.keys(vars).sort()).toEqual([...PANEL_KEYS].sort());
    });

    it(`wraps each ${scheme} value in a DSH token with the UI fallback`, () => {
      const vars = dshCssVariables(scheme);
      const base = scheme === 'dark' ? DARK_THEME_VARIABLES : LIGHT_THEME_VARIABLES;
      for (const key of PANEL_KEYS) {
        expect(vars[key]).toMatch(TOKEN_FORM);
        expect(vars[key].endsWith(`, ${base[key]})`)).toBe(true);
      }
    });
  }

  it('uses the dark fallbacks for the dark scheme and the light fallbacks otherwise', () => {
    expect(dshCssVariables('dark')['--dc-bg']).toBe(`var(--dsw-alias-bg-base, ${DARK_THEME_VARIABLES['--dc-bg']})`);
    expect(dshCssVariables('light')['--dc-bg']).toBe(`var(--dsw-alias-bg-base, ${LIGHT_THEME_VARIABLES['--dc-bg']})`);
  });

  it('makes the panel pick its dark theme for the dark scheme and its light theme otherwise', () => {
    expect(inferThemeFromHostVariables(dshCssVariables('dark'))).toBe('dark');
    expect(inferThemeFromHostVariables(dshCssVariables('light'))).toBe('blue');
  });
});
