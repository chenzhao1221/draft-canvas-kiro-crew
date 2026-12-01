import { DARK_THEME_VARIABLES, LIGHT_THEME_VARIABLES } from '@draft-canvas/ui';

/**
 * Maps each panel `--dc-*` variable to a DSH semantic token (design D§4.8, REQ-9.2). The token is
 * defined on `body` in DSH's design-platform stylesheet, so the panel inherits it.
 */
const DSH_TOKENS: Record<string, string> = {
  '--dc-bg': '--dsw-alias-bg-base',
  '--dc-editor-bg': '--dsw-alias-bg-layer-1',
  '--dc-fg': '--dsw-alias-label-primary',
  '--dc-muted': '--dsw-alias-label-secondary',
  '--dc-border': '--dsw-alias-border-l3',
  '--dc-accent': '--dsw-alias-brand-primary',
  '--dc-accent-fg': '--dsw-alias-label-on-color',
  '--dc-danger': '--dsw-alias-state-error-primary',
  '--dc-success': '--dsw-alias-state-success-primary',
  '--dc-warning': '--dsw-alias-state-warn-primary',
  '--dc-info': '--dsw-alias-link',
};

/**
 * `--dc-*` values for the panel. Each value is `var(<DSH token>, <fallback>)`, where the fallback is the
 * UI package's value for the same scheme, so the panel stays readable when a token is missing.
 */
export function dshCssVariables(scheme: 'light' | 'dark'): Record<string, string> {
  const base = scheme === 'dark' ? DARK_THEME_VARIABLES : LIGHT_THEME_VARIABLES;
  // Only the variables DSH has a token for. The panel fills the rest (glass, shadows, card tints) from its
  // own theme, which it picks from the `--dc-bg` fallback: dark for the dark scheme.
  const out: Record<string, string> = {};
  for (const [name, token] of Object.entries(DSH_TOKENS)) {
    const fallback = base[name];
    out[name] = fallback === undefined ? `var(${token})` : `var(${token}, ${fallback})`;
  }
  return out;
}
