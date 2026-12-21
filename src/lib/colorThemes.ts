import type { AppearanceSettings, ColorThemeId } from '../types';
import { getContrastTextColor, hexToRgb, normalizeHex } from './utils';

export type { ColorThemeId };

export interface ColorThemeTemplate {
  id: Exclude<ColorThemeId, 'custom'>;
  name: string;
  emoji: string;
  subtitle: string;
  accent: string;
  rgb: readonly [number, number, number];
  accentText: string;
  bgBase: string;
  card: string;
}

export const DEFAULT_COLOR_THEME_ID: Exclude<ColorThemeId, 'custom'> = 'matcha';

export const COLOR_THEME_TEMPLATES: readonly ColorThemeTemplate[] = [
  {
    id: 'matcha',
    name: 'Matcha',
    emoji: '🍵',
    subtitle: 'Botanical moss & calm green',
    accent: '#8fbf8a',
    rgb: [143, 191, 138],
    accentText: '#cfe8cb',
    bgBase: '#0b0f0c',
    card: '#121a14',
  },
  {
    id: 'peach-dusk',
    name: 'Peach Dusk',
    emoji: '🌅',
    subtitle: 'Warm sunset coral & umber',
    accent: '#f2a07b',
    rgb: [242, 160, 123],
    accentText: '#ffd6c2',
    bgBase: '#120c0b',
    card: '#1c1412',
  },
  {
    id: 'ocean-mist',
    name: 'Ocean Mist',
    emoji: '🌊',
    subtitle: 'Deep coastal mist & sky',
    accent: '#6fb7d6',
    rgb: [111, 183, 214],
    accentText: '#c4e6f5',
    bgBase: '#0a0e12',
    card: '#11181e',
  },
] as const;

export const DEFAULT_COLOR_THEME = COLOR_THEME_TEMPLATES[0];

export function isValidColorThemeId(value: unknown): value is ColorThemeId {
  return (
    value === 'matcha' ||
    value === 'peach-dusk' ||
    value === 'ocean-mist' ||
    value === 'custom'
  );
}

export function getColorThemePreset(
  id: ColorThemeId | string | undefined
): ColorThemeTemplate {
  return (
    COLOR_THEME_TEMPLATES.find(t => t.id === id) || DEFAULT_COLOR_THEME
  );
}

export function findMatchingPresetId(
  accent: string,
  accentText?: string,
  bgBase?: string,
  cardColor?: string
): Exclude<ColorThemeId, 'custom'> | null {
  const normAccent = normalizeHex(accent)?.toLowerCase();
  if (!normAccent) return null;

  for (const preset of COLOR_THEME_TEMPLATES) {
    if (preset.accent.toLowerCase() !== normAccent) continue;
    const textOk =
      !accentText || normalizeHex(accentText)?.toLowerCase() === preset.accentText.toLowerCase();
    const bgOk =
      !bgBase || normalizeHex(bgBase)?.toLowerCase() === preset.bgBase.toLowerCase();
    const cardOk =
      !cardColor || normalizeHex(cardColor)?.toLowerCase() === preset.card.toLowerCase();
    if (textOk && bgOk && cardOk) return preset.id;
  }
  return null;
}

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(normalizeHex(hexA) || '#0b0f0c');
  const b = hexToRgb(normalizeHex(hexB) || '#121a14');
  const t = Math.max(0, Math.min(1, weightB));
  return rgbToHex(
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t
  );
}

export function deriveAccentText(accentHex: string): string {
  const norm = normalizeHex(accentHex) || DEFAULT_COLOR_THEME.accent;
  const preset = COLOR_THEME_TEMPLATES.find(
    p => p.accent.toLowerCase() === norm.toLowerCase()
  );
  if (preset) return preset.accentText;
  return mixHex(norm, '#ffffff', 0.45);
}

export interface ResolvedAppearancePalette {
  themeId: ColorThemeId;
  accent: string;
  rgb: [number, number, number];
  rgbString: string;
  accentText: string;
  accentSoft: string;
  accentGlow: string;
  accentBorder: string;
  accentDark: string;
  accentContrast: string;
  bgBase: string;
  panel: string;
  side: string;
  card: string;
  card2: string;
  card3: string;
  popBg: string;
  templateAtmosphere: boolean;
  templateAtmosphereOpacity: number;
  atmosphereGradient: string;
}

export function buildAtmosphereGradient(
  accent: string,
  accentText: string,
  bgBase: string,
  card: string
): string {
  const [ar, ag, ab] = hexToRgb(accent);
  const [tr, tg, tb] = hexToRgb(accentText);
  const [br, bg, bb] = hexToRgb(bgBase);
  const [cr, cg, cb] = hexToRgb(card);

  return [
    `radial-gradient(ellipse 80% 65% at 18% 18%, rgba(${ar}, ${ag}, ${ab}, 0.36) 0%, rgba(${ar}, ${ag}, ${ab}, 0.08) 46%, transparent 74%)`,
    `radial-gradient(ellipse 75% 60% at 84% 78%, rgba(${tr}, ${tg}, ${tb}, 0.24) 0%, rgba(${cr}, ${cg}, ${cb}, 0.28) 48%, transparent 78%)`,
    `linear-gradient(155deg, rgba(${br}, ${bg}, ${bb}, 0.84) 0%, rgba(${cr}, ${cg}, ${cb}, 0.56) 52%, rgba(${br}, ${bg}, ${bb}, 0.88) 100%)`,
  ].join(', ');
}

export function resolveAppearancePalette(
  appearance?: Partial<AppearanceSettings> | null
): ResolvedAppearancePalette {
  const requestedId = appearance?.colorTheme;
  const preset = isValidColorThemeId(requestedId) && requestedId !== 'custom'
    ? getColorThemePreset(requestedId)
    : null;

  const accent =
    (preset ? preset.accent : normalizeHex(appearance?.accent)) ||
    DEFAULT_COLOR_THEME.accent;
  const accentText =
    (preset ? preset.accentText : normalizeHex(appearance?.accentText)) ||
    deriveAccentText(accent);
  const bgBase =
    (preset ? preset.bgBase : normalizeHex(appearance?.bgBase)) ||
    DEFAULT_COLOR_THEME.bgBase;
  const card =
    (preset ? preset.card : normalizeHex(appearance?.cardColor)) ||
    DEFAULT_COLOR_THEME.card;

  const themeId: ColorThemeId =
    requestedId === 'custom'
      ? 'custom'
      : preset?.id ||
        findMatchingPresetId(accent, accentText, bgBase, card) ||
        'custom';

  const [R, G, B] = hexToRgb(accent);
  const [popR, popG, popB] = hexToRgb(mixHex(bgBase, card, 0.72));

  const templateAtmosphere = appearance?.templateAtmosphere !== false;
  const rawOpacity = Number(appearance?.templateAtmosphereOpacity);
  const templateAtmosphereOpacity = Number.isFinite(rawOpacity)
    ? Math.max(0, Math.min(75, Math.round(rawOpacity)))
    : 28;

  return {
    themeId,
    accent,
    rgb: [R, G, B],
    rgbString: `${R}, ${G}, ${B}`,
    accentText,
    accentSoft: `rgba(${R}, ${G}, ${B}, 0.22)`,
    accentGlow: `rgba(${R}, ${G}, ${B}, 0.5)`,
    accentBorder: `rgba(${R}, ${G}, ${B}, 0.45)`,
    accentDark: `rgba(${R}, ${G}, ${B}, 0.12)`,
    accentContrast: getContrastTextColor(accent),
    bgBase,
    panel: mixHex(bgBase, '#000000', 0.35),
    side: mixHex(bgBase, card, 0.45),
    card,
    card2: mixHex(card, '#ffffff', 0.06),
    card3: mixHex(card, '#ffffff', 0.12),
    popBg: `rgba(${popR}, ${popG}, ${popB}, 0.90)`,
    templateAtmosphere,
    templateAtmosphereOpacity,
    atmosphereGradient: buildAtmosphereGradient(accent, accentText, bgBase, card),
  };
}

export function applyColorThemeToAppearance(
  current: AppearanceSettings,
  themeId: ColorThemeId
): AppearanceSettings {
  if (themeId === 'custom') {
    return {
      ...current,
      colorTheme: 'custom',
      accent: normalizeHex(current.accent) || DEFAULT_COLOR_THEME.accent,
      accentText: normalizeHex(current.accentText) || deriveAccentText(current.accent),
      bgBase: normalizeHex(current.bgBase) || DEFAULT_COLOR_THEME.bgBase,
      cardColor: normalizeHex(current.cardColor) || DEFAULT_COLOR_THEME.card,
      templateAtmosphere: current.templateAtmosphere ?? true,
      templateAtmosphereOpacity: current.templateAtmosphereOpacity ?? 28,
    };
  }

  const preset = getColorThemePreset(themeId);
  return {
    ...current,
    colorTheme: preset.id,
    accent: preset.accent,
    accentText: preset.accentText,
    bgBase: preset.bgBase,
    cardColor: preset.card,
    templateAtmosphere: current.templateAtmosphere ?? true,
    templateAtmosphereOpacity: current.templateAtmosphereOpacity ?? 28,
  };
}
