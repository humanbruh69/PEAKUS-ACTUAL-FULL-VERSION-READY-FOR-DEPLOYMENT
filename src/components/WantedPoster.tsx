/**
 * WantedPoster.tsx
 *
 * One Piece-inspired aged parchment Wanted Poster component with:
 * - "WANTED" header in Google Font 'Rye'
 * - Portrait frame with sepia tone + SVG film grain overlay
 * - Animated count-up Berry bounty ("฿ 348,000,000")
 * - Tier title, Current Bounty, Peak Bounty, and "FOCUSED OR DISTRACTED" footer
 * - "Download Poster" PNG export powered by html-to-image
 */

import React, { useEffect, useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import { Icon } from './Icons';
import { BOUNTY_POSTER_COPY, type BountyTierName } from '../lib/bountyConfig';
import {
  clampBountyValue,
  formatPosterBounty,
  getBountyTier,
  getBountyTierDefinition,
} from '../lib/bountyEngine';
import { sanitizeAvatarPhotoUrl } from '../lib/profileEngine';

export interface WantedPosterProps {
  username: string;
  bounty: number;
  peakBounty: number;
  bountyTier?: BountyTierName;
  totalFocusHours?: number;
  avatarPhotoUrl?: string;
  avatarEmoji?: string;
  animKey?: number;
  previousBounty?: number;
  compact?: boolean;
  onToast?: (msg: string, type?: '' | 'err') => void;
}

export const WantedPoster: React.FC<WantedPosterProps> = ({
  username,
  bounty,
  peakBounty,
  bountyTier,
  totalFocusHours = 0,
  avatarPhotoUrl,
  avatarEmoji,
  animKey = 0,
  previousBounty,
  compact = false,
  onToast,
}) => {
  const targetBounty = clampBountyValue(bounty);
  const safePeak = Math.max(targetBounty, clampBountyValue(peakBounty ?? targetBounty, targetBounty));
  const resolvedTierName = bountyTier ?? getBountyTier(targetBounty, totalFocusHours);
  const tierDef = getBountyTierDefinition(resolvedTierName);
  const cleanPhotoUrl = sanitizeAvatarPhotoUrl(avatarPhotoUrl);
  const initials = (username || 'PK').trim().slice(0, 2).toUpperCase() || 'PK';

  const [imgError, setImgError] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [displayBounty, setDisplayBounty] = useState<number>(targetBounty);
  const prevDisplayedRef = useRef<number>(targetBounty);
  const posterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setImgError(false);
  }, [cleanPhotoUrl]);

  // Smooth count-up animation whenever bounty updates or animKey bumps
  useEffect(() => {
    const startVal =
      typeof previousBounty === 'number' && previousBounty !== targetBounty
        ? Math.max(0, previousBounty)
        : prevDisplayedRef.current !== targetBounty
        ? prevDisplayedRef.current
        : Math.max(0, Math.round(targetBounty * 0.86));

    if (startVal === targetBounty) {
      setDisplayBounty(targetBounty);
      prevDisplayedRef.current = targetBounty;
      return;
    }

    let rafId = 0;
    const durationMs = 950;
    const startedAt = performance.now();

    const step = (now: number) => {
      const elapsed = now - startedAt;
      const t = Math.min(1, elapsed / durationMs);
      // Cubic ease-out for crisp decelerating roll-up
      const eased = 1 - Math.pow(1 - t, 3);
      const val = Math.round(startVal + (targetBounty - startVal) * eased);
      setDisplayBounty(val);
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        setDisplayBounty(targetBounty);
        prevDisplayedRef.current = targetBounty;
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [targetBounty, animKey, previousBounty]);

  const handleDownloadPoster = async () => {
    const node = posterRef.current;
    if (!node || exporting) return;
    setExporting(true);
    const safeFileName =
      (username || 'pirate')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'pirate';

    try {
      const dataUrl = await toPng(node, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: '#dcc38f',
        style: {
          margin: '0',
          boxShadow: 'none',
        },
      });
      const link = document.createElement('a');
      link.download = `${safeFileName}-wanted-poster.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      onToast?.('Wanted Poster PNG downloaded!');
    } catch {
      try {
        // Fallback retry skipping remote cross-origin images or external font CSS if canvas/CSS tainted
        const fallbackUrl = await toPng(node, {
          cacheBust: true,
          pixelRatio: 2,
          backgroundColor: '#dcc38f',
          skipFonts: true,
          style: {
            margin: '0',
            boxShadow: 'none',
          },
          filter: el => !(el instanceof HTMLImageElement && el.src.startsWith('https://')),
        });
        const link = document.createElement('a');
        link.download = `${safeFileName}-wanted-poster.png`;
        link.href = fallbackUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        onToast?.('Wanted Poster PNG downloaded!');
      } catch {
        onToast?.('Could not export Wanted Poster PNG.', 'err');
      }
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-2.5 w-full" data-testid="wantedPosterWrapper">
      {/* Aged Parchment Wanted Poster */}
      <div
        ref={posterRef}
        data-testid="wantedPosterCard"
        className={`relative w-full select-none overflow-hidden rounded-lg border-2 border-[#4a3219] text-[#26170c] shadow-[0_18px_42px_rgba(0,0,0,0.65)] ${
          compact ? 'max-w-[330px] p-3' : 'max-w-[380px] p-3.5 sm:p-4'
        }`}
        style={{
          background:
            'radial-gradient(circle at 50% 32%, #f1e1ba 0%, #e1c794 58%, #c7a368 100%)',
        }}
      >
        {/* Subtle aged parchment edge vignette & fine paper fibers */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-35"
          style={{
            backgroundImage:
              'radial-gradient(ellipse at center, transparent 52%, rgba(72, 44, 18, 0.55) 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[6px] border border-[#5c3d1e]/45"
        />

        {/* Poster Content */}
        <div className="relative z-10 flex flex-col items-center text-center">
          {/* Header: WANTED in Rye Google Font */}
          <h2
            data-testid="wantedPosterHeading"
            className={`m-0 leading-none tracking-[0.08em] text-[#241509] drop-shadow-[0_1px_0_rgba(255,244,214,0.6)] ${
              compact ? 'text-[28px]' : 'text-[30px] sm:text-[42px]'
            }`}
            style={{ fontFamily: "'Rye', Georgia, serif" }}
          >
            {BOUNTY_POSTER_COPY.header}
          </h2>

          {/* Tier Ribbon */}
          <div className="mt-1 mb-2 flex items-center gap-1.5">
            <span
              data-testid="wantedPosterTier"
              className="px-2.5 py-0.5 rounded-sm text-[10px] font-black uppercase tracking-[0.18em] border border-[#3a2511]/45 bg-[#2d1c0d]/10 text-[#331e0d]"
            >
              {tierDef.name}
            </span>
          </div>

          {/* Portrait Frame with Sepia + Film Grain Overlay */}
          <div
            className={`relative w-full overflow-hidden border-[3px] border-[#2e1e11] bg-[#c7aa77] shadow-[inset_0_2px_12px_rgba(32,19,8,0.45)] ${
              compact ? 'h-[132px]' : 'h-[144px] sm:h-[156px]'
            }`}
          >
            {cleanPhotoUrl && !imgError ? (
              <img
                src={cleanPhotoUrl}
                alt={`${username} wanted portrait`}
                crossOrigin="anonymous"
                data-testid="wantedPosterAvatarImg"
                onError={() => setImgError(true)}
                className="w-full h-full object-cover"
                style={{
                  filter: 'sepia(0.78) contrast(1.1) brightness(0.95) saturate(0.85)',
                }}
              />
            ) : (
              <div
                className="w-full h-full flex flex-col items-center justify-center bg-[#cfb27c]"
                style={{
                  filter: 'sepia(0.68) contrast(1.06)',
                }}
              >
                {avatarEmoji ? (
                  <span className="text-6xl leading-none drop-shadow-sm">{avatarEmoji}</span>
                ) : (
                  <span
                    className="text-5xl font-bold tracking-wider text-[#331e0d]"
                    style={{ fontFamily: "'Rye', Georgia, serif" }}
                  >
                    {initials}
                  </span>
                )}
              </div>
            )}

            {/* SVG Noise Grain + Sepia Vignette Overlay */}
            <div
              aria-hidden="true"
              data-testid="wantedPosterGrainOverlay"
              className="pointer-events-none absolute inset-0 opacity-35 mix-blend-multiply"
              style={{
                backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 180 180' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.55'/%3E%3C/svg%3E")`,
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                boxShadow: 'inset 0 0 28px rgba(45, 25, 9, 0.45)',
              }}
            />
          </div>

          {/* Sub-caption & Pirate Username */}
          <div className="mt-2 w-full border-b border-[#3a2511]/35 pb-1.5">
            <div className="text-[9px] font-extrabold uppercase tracking-[0.26em] text-[#4c321b]/85">
              PEAKUS MARINE BUREAU
            </div>
            <div
              data-testid="wantedPosterUsername"
              className="mt-0.5 text-xl sm:text-2xl font-bold tracking-wide text-[#241509] truncate px-2"
              style={{ fontFamily: "'Rye', Georgia, serif" }}
            >
              {username || 'Peakus Scholar'}
            </div>
          </div>

          {/* Animated Bounty Readout */}
          <div className="mt-2 w-full">
            <div
              data-testid="wantedPosterBounty"
              className="text-2xl sm:text-[26px] font-black tracking-[0.04em] text-[#221308] tabular-nums"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {formatPosterBounty(displayBounty)}
            </div>

            {/* Current & Peak Bounty Breakdown */}
            <div className="mt-1.5 flex items-center justify-center gap-3 text-[10.5px] font-bold text-[#4a311a] flex-wrap tabular-nums">
              <span data-testid="wantedPosterCurrentBounty">
                Current: {formatPosterBounty(targetBounty)}
              </span>
              <span aria-hidden="true" className="opacity-45">
                •
              </span>
              <span data-testid="wantedPosterPeakBounty">
                Peak: {formatPosterBounty(safePeak)}
              </span>
            </div>
          </div>

          {/* Bottom Banner */}
          <div className="mt-2.5 pt-2 w-full border-t-2 border-[#3a2511]/55 flex items-center justify-between gap-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#2d1c0d]">
            <span className="flex-1 text-center" data-testid="wantedPosterFooter">
              {BOUNTY_POSTER_COPY.footer}
            </span>
          </div>
          <div className="mt-0.5 text-[8.5px] font-semibold tracking-[0.12em] uppercase text-[#5c3d1e]/80">
            PEAKUS WORLD GOVERNMENT · NAVY HQ
          </div>
        </div>
      </div>

      {/* Download Poster PNG Button (replaces Share Card) */}
      <button
        type="button"
        onClick={() => void handleDownloadPoster()}
        disabled={exporting}
        data-testid="downloadPosterBtn"
        className="w-full max-w-[380px] py-2 px-3.5 rounded-xl text-xs font-bold bg-[#2c1c0f] hover:bg-[#3c2716] border border-[#b48a4e]/45 text-[#f7e7c2] shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-55"
      >
        <Icon name="download" className="w-3.5 h-3.5" />
        <span>{exporting ? 'Rendering Poster...' : BOUNTY_POSTER_COPY.downloadLabel}</span>
      </button>
    </div>
  );
};
