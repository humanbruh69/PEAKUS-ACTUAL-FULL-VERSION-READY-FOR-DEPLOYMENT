import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLOR_THEME_TEMPLATES,
  DEFAULT_COLOR_THEME,
  applyColorThemeToAppearance,
  deriveAccentText,
  resolveAppearancePalette,
} from './colorThemes.ts';
import { DEFAULTS } from './constants.ts';
import { Store } from './store.ts';

test('default color theme is Matcha with exact specified tokens', () => {
  assert.equal(DEFAULT_COLOR_THEME.id, 'matcha');
  assert.equal(DEFAULTS.appearance.colorTheme, 'matcha');
  assert.equal(DEFAULTS.appearance.accent, '#8fbf8a');
  assert.equal(DEFAULTS.appearance.accentText, '#cfe8cb');
  assert.equal(DEFAULTS.appearance.bgBase, '#0b0f0c');
  assert.equal(DEFAULTS.appearance.cardColor, '#121a14');

  const palette = resolveAppearancePalette(DEFAULTS.appearance);
  assert.equal(palette.rgbString, '143, 191, 138');
  assert.equal(palette.accentText, '#cfe8cb');
  assert.equal(palette.bgBase, '#0b0f0c');
  assert.equal(palette.card, '#121a14');
});

test('all three curated themes expose exact accent, RGB, accent-text, bg-base, and card values', () => {
  const byId = Object.fromEntries(COLOR_THEME_TEMPLATES.map(t => [t.id, t]));

  assert.deepEqual(byId['matcha'].rgb, [143, 191, 138]);
  assert.equal(byId['matcha'].accent, '#8fbf8a');
  assert.equal(byId['matcha'].accentText, '#cfe8cb');
  assert.equal(byId['matcha'].bgBase, '#0b0f0c');
  assert.equal(byId['matcha'].card, '#121a14');

  assert.deepEqual(byId['peach-dusk'].rgb, [242, 160, 123]);
  assert.equal(byId['peach-dusk'].accent, '#f2a07b');
  assert.equal(byId['peach-dusk'].accentText, '#ffd6c2');
  assert.equal(byId['peach-dusk'].bgBase, '#120c0b');
  assert.equal(byId['peach-dusk'].card, '#1c1412');

  assert.deepEqual(byId['ocean-mist'].rgb, [111, 183, 214]);
  assert.equal(byId['ocean-mist'].accent, '#6fb7d6');
  assert.equal(byId['ocean-mist'].accentText, '#c4e6f5');
  assert.equal(byId['ocean-mist'].bgBase, '#0a0e12');
  assert.equal(byId['ocean-mist'].card, '#11181e');
});

test('applyColorThemeToAppearance switches presets cleanly and supports custom templates', () => {
  const peach = applyColorThemeToAppearance(DEFAULTS.appearance, 'peach-dusk');
  assert.equal(peach.colorTheme, 'peach-dusk');
  assert.equal(peach.accent, '#f2a07b');
  assert.equal(peach.accentText, '#ffd6c2');
  assert.equal(peach.bgBase, '#120c0b');
  assert.equal(peach.cardColor, '#1c1412');

  const customPalette = resolveAppearancePalette({
    colorTheme: 'custom',
    accent: '#ff6b8b',
    accentText: '#ffd4de',
    bgBase: '#140b10',
    cardColor: '#21131b',
    templateAtmosphere: true,
    templateAtmosphereOpacity: 42,
  });
  assert.equal(customPalette.themeId, 'custom');
  assert.equal(customPalette.accent, '#ff6b8b');
  assert.equal(customPalette.accentText, '#ffd4de');
  assert.equal(customPalette.bgBase, '#140b10');
  assert.equal(customPalette.card, '#21131b');
  assert.equal(customPalette.templateAtmosphere, true);
  assert.equal(customPalette.templateAtmosphereOpacity, 42);
  assert.ok(customPalette.atmosphereGradient.includes('255, 107, 139'));
});

test('Store.normSettings preserves legacy custom accents without clobbering them to Matcha', () => {
  const normalized = Store.normSettings({
    appearance: {
      accent: '#6366f1',
    },
  });
  assert.equal(normalized.appearance.accent, '#6366f1');
  assert.equal(normalized.appearance.colorTheme, 'custom');
  assert.equal(normalized.appearance.accentText, deriveAccentText('#6366f1'));
  assert.equal(normalized.appearance.bgBase, DEFAULTS.appearance.bgBase);
  assert.equal(normalized.appearance.cardColor, DEFAULTS.appearance.cardColor);
});
