import {
  argbFromHex,
  Hct,
  hexFromArgb,
  MaterialDynamicColors,
  SchemeTonalSpot,
} from '@material/material-color-utilities';
import type { ThemeMode } from '@axiom/shared/ipc';

/** Official Axiom AI brand colors from logos/axiom_favicon_navyblue.svg */
export const AXIOM_BRAND_NAVY = '#0A215C';
export const AXIOM_BRAND_ACCENT = '#4F96F7';

export type M3TokenMap = Record<string, string>;

export function generateM3Tokens(
  mode: ThemeMode,
  sourceHex: string = AXIOM_BRAND_NAVY,
): M3TokenMap {
  const isDark = mode === 'dark';
  const sourceHct = Hct.fromInt(argbFromHex(sourceHex));
  const scheme = new SchemeTonalSpot(sourceHct, isDark, 0.0);

  const color = (dyn: { getArgb: (s: SchemeTonalSpot) => number }): string =>
    hexFromArgb(dyn.getArgb(scheme));

  const tokens: M3TokenMap = {
    '--md-sys-color-primary': color(MaterialDynamicColors.primary),
    '--md-sys-color-on-primary': color(MaterialDynamicColors.onPrimary),
    '--md-sys-color-primary-container': color(MaterialDynamicColors.primaryContainer),
    '--md-sys-color-on-primary-container': color(MaterialDynamicColors.onPrimaryContainer),

    '--md-sys-color-secondary': color(MaterialDynamicColors.secondary),
    '--md-sys-color-on-secondary': color(MaterialDynamicColors.onSecondary),
    '--md-sys-color-secondary-container': color(MaterialDynamicColors.secondaryContainer),
    '--md-sys-color-on-secondary-container': color(MaterialDynamicColors.onSecondaryContainer),

    '--md-sys-color-tertiary': color(MaterialDynamicColors.tertiary),
    '--md-sys-color-on-tertiary': color(MaterialDynamicColors.onTertiary),
    '--md-sys-color-tertiary-container': color(MaterialDynamicColors.tertiaryContainer),
    '--md-sys-color-on-tertiary-container': color(MaterialDynamicColors.onTertiaryContainer),

    '--md-sys-color-error': color(MaterialDynamicColors.error),
    '--md-sys-color-on-error': color(MaterialDynamicColors.onError),
    '--md-sys-color-error-container': color(MaterialDynamicColors.errorContainer),
    '--md-sys-color-on-error-container': color(MaterialDynamicColors.onErrorContainer),

    '--md-sys-color-background': color(MaterialDynamicColors.background),
    '--md-sys-color-on-background': color(MaterialDynamicColors.onBackground),
    '--md-sys-color-surface': color(MaterialDynamicColors.surface),
    '--md-sys-color-on-surface': color(MaterialDynamicColors.onSurface),
    '--md-sys-color-surface-variant': color(MaterialDynamicColors.surfaceVariant),
    '--md-sys-color-on-surface-variant': color(MaterialDynamicColors.onSurfaceVariant),

    '--md-sys-color-surface-container-lowest': color(
      MaterialDynamicColors.surfaceContainerLowest,
    ),
    '--md-sys-color-surface-container-low': color(MaterialDynamicColors.surfaceContainerLow),
    '--md-sys-color-surface-container': color(MaterialDynamicColors.surfaceContainer),
    '--md-sys-color-surface-container-high': color(MaterialDynamicColors.surfaceContainerHigh),
    '--md-sys-color-surface-container-highest': color(
      MaterialDynamicColors.surfaceContainerHighest,
    ),

    '--md-sys-color-outline': color(MaterialDynamicColors.outline),
    '--md-sys-color-outline-variant': color(MaterialDynamicColors.outlineVariant),
    '--md-sys-color-inverse-surface': color(MaterialDynamicColors.inverseSurface),
    '--md-sys-color-inverse-on-surface': color(MaterialDynamicColors.inverseOnSurface),
    '--md-sys-color-inverse-primary': color(MaterialDynamicColors.inversePrimary),

    // Brand accents
    '--axiom-brand-navy': AXIOM_BRAND_NAVY,
    '--axiom-brand-accent': AXIOM_BRAND_ACCENT,

    // Semantic Indian MSME accounting tokens
    '--axiom-color-receivable': isDark ? '#7ADC9B' : '#146C2E',
    '--axiom-color-receivable-container': isDark ? '#0B4A20' : '#D7F5DF',
    '--axiom-color-payable': isDark ? '#FFB4AB' : '#B3261E',
    '--axiom-color-payable-container': isDark ? '#690005' : '#F9DEDC',
    '--axiom-color-warning': isDark ? '#F5C451' : '#8A5300',
    '--axiom-color-warning-container': isDark ? '#4F3000' : '#FFEDCC',
  };

  return tokens;
}

export function applyM3Theme(mode: ThemeMode): M3TokenMap {
  const tokens = generateM3Tokens(mode);
  const root = document.documentElement;
  for (const [cssVar, value] of Object.entries(tokens)) {
    root.style.setProperty(cssVar, value);
  }
  root.dataset['theme'] = mode;
  return tokens;
}
