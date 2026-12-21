/**
 * Purpose: Centralized configuration, font mapping, and display formatters for
 * Peakus NOW Mode across clocks, timers, previews, documents, and study rooms.
 *
 * Edge cases handled:
 * - Unknown or missing ClockStyle values safely fall back to 'bold'.
 * - Effective NOW mode resolves true if either personal clock.nowMode OR active room.nowMode is enabled.
 * - Preserves fontVariationSettings and letterSpacing for variable fonts like Fraunces and Bold/Thin.
 */

import type { CSSProperties } from 'react';
import type { ClockStyle } from '../types';

export const NOW_DISPLAY_TEXT = 'NOW' as const;

export interface ClockFontSpec {
  fontFamily: string;
  fontWeight: number;
  letterSpacing?: string;
  fontVariationSettings?: string;
}

export const CLOCK_FONT_MAP: Record<ClockStyle, ClockFontSpec> = {
  bold: {
    fontFamily: 'var(--display-font)',
    fontWeight: 800,
    letterSpacing: '-0.035em',
    fontVariationSettings: "'opsz' 18",
  },
  thin: {
    fontFamily: 'var(--display-font)',
    fontWeight: 250,
    fontVariationSettings: "'opsz' 18",
  },
  minimal: {
    fontFamily: 'var(--ui-font)',
    fontWeight: 650,
    letterSpacing: '-0.04em',
  },
  serif: {
    fontFamily: "'DM Serif Display', Georgia, 'Times New Roman', serif",
    fontWeight: 400,
  },
  hand: {
    fontFamily: "'Caveat Variable', 'Caveat', 'Segoe Print', cursive",
    fontWeight: 600,
  },
  'minimal-light': {
    fontFamily: 'var(--ui-font)',
    fontWeight: 200,
    letterSpacing: '-0.03em',
  },
  'serif-condensed': {
    fontFamily: "'Instrument Serif', Georgia, serif",
    fontWeight: 400,
  },
  outfit: {
    fontFamily: "'Outfit', sans-serif",
    fontWeight: 700,
    letterSpacing: '-0.025em',
  },
  'plus-jakarta': {
    fontFamily: "'Plus Jakarta Sans', sans-serif",
    fontWeight: 750,
    letterSpacing: '-0.035em',
  },
  'dm-sans': {
    fontFamily: "'DM Sans', sans-serif",
    fontWeight: 650,
    letterSpacing: '-0.03em',
  },
  fraunces: {
    fontFamily: "'Fraunces', Georgia, serif",
    fontWeight: 600,
    letterSpacing: '-0.02em',
    fontVariationSettings: "'opsz' 144, 'SOFT' 100",
  },
  'space-mono': {
    fontFamily: "'Space Mono', monospace",
    fontWeight: 700,
    letterSpacing: '-0.04em',
  },
  syne: {
    fontFamily: "'Syne', sans-serif",
    fontWeight: 800,
    letterSpacing: '-0.02em',
  },
};

/**
 * Resolves the React inline CSSProperties for a given ClockStyle so any clock,
 * timer readout, Study Room badge, or preview card renders with the exact chosen font.
 */
export function getClockFontInlineStyle(style?: ClockStyle | string): CSSProperties {
  const key = (style && style in CLOCK_FONT_MAP ? style : 'bold') as ClockStyle;
  const spec = CLOCK_FONT_MAP[key];
  const css: CSSProperties = {
    fontFamily: spec.fontFamily,
    fontWeight: spec.fontWeight,
  };
  if (spec.letterSpacing) css.letterSpacing = spec.letterSpacing;
  if (spec.fontVariationSettings) css.fontVariationSettings = spec.fontVariationSettings;
  return css;
}

/**
 * Returns true if NOW mode should be rendered based on the user's personal
 * preference or the active study room's synced NOW mode toggle.
 */
export function isEffectiveNowMode(
  personalNowMode?: boolean,
  roomNowMode?: boolean
): boolean {
  return Boolean(personalNowMode || roomNowMode);
}

/**
 * Replaces any formatted clock or timer text with "NOW" when NOW mode is enabled.
 */
export function formatTimeDisplay(
  formattedTime: string,
  nowMode?: boolean
): string {
  return nowMode ? NOW_DISPLAY_TEXT : formattedTime;
}

/**
 * Formats a study room member's live status timer text, replacing time digits
 * with "NOW" when either viewer NOW mode or the member's own NOW mode is active.
 */
export function formatMemberTimerText(
  baseTimerText: string,
  viewerNowMode?: boolean,
  memberNowMode?: boolean
): string {
  if (viewerNowMode || memberNowMode) {
    return NOW_DISPLAY_TEXT;
  }
  return baseTimerText;
}
