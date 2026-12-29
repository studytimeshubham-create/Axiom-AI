import { describe, expect, it } from 'vitest';
import { AXIOM_BRAND_NAVY, generateM3Tokens } from '../src/renderer/src/theme/m3Theme';

const REQUIRED_M3_VARS = [
  '--md-sys-color-primary',
  '--md-sys-color-on-primary',
  '--md-sys-color-primary-container',
  '--md-sys-color-on-primary-container',
  '--md-sys-color-secondary',
  '--md-sys-color-secondary-container',
  '--md-sys-color-surface',
  '--md-sys-color-on-surface',
  '--md-sys-color-surface-container-lowest',
  '--md-sys-color-surface-container-low',
  '--md-sys-color-surface-container',
  '--md-sys-color-surface-container-high',
  '--md-sys-color-surface-container-highest',
  '--md-sys-color-outline',
  '--md-sys-color-outline-variant',
  '--md-sys-color-error',
  '--axiom-color-receivable',
  '--axiom-color-payable',
  '--axiom-color-warning',
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

describe('Material 3 dynamic token generator', () => {
  it('generates complete Light and Dark M3 CSS variables seeded from Axiom Navy (#0A215C)', () => {
    const light = generateM3Tokens('light', AXIOM_BRAND_NAVY);
    const dark = generateM3Tokens('dark', AXIOM_BRAND_NAVY);

    for (const cssVar of REQUIRED_M3_VARS) {
      expect(light[cssVar], `Missing light token ${cssVar}`).toMatch(HEX_COLOR_RE);
      expect(dark[cssVar], `Missing dark token ${cssVar}`).toMatch(HEX_COLOR_RE);
    }

    expect(light['--md-sys-color-surface']).not.toBe(dark['--md-sys-color-surface']);
    expect(light['--md-sys-color-primary']).not.toBe(dark['--md-sys-color-primary']);
    expect(light['--axiom-brand-navy']).toBe('#0A215C');
  });
});
