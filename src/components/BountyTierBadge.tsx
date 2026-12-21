/**
 * BountyTierBadge.tsx
 *
 * Compact pirate Bounty Tier badge (Rookie, Supernova, Warlord, Yonko, Pirate King)
 * replacing all legacy Season Level badges across profile headers, rooms, chat, and stats.
 */

import React from 'react';
import type { BountyTierName } from '../lib/bountyConfig';
import { formatCompactBountyNumber, getBountyTierDefinition } from '../lib/bountyEngine';

interface BountyTierBadgeProps {
  tier: BountyTierName;
  bounty?: number;
  size?: 'xs' | 'sm' | 'md';
  showBounty?: boolean;
  className?: string;
}

const TIER_ICONS: Record<BountyTierName, string> = {
  Rookie: '⚓',
  Supernova: '⚡',
  Warlord: '⚔️',
  Yonko: '👑',
  'Pirate King': '🏴‍☠️',
};

export const BountyTierBadge: React.FC<BountyTierBadgeProps> = ({
  tier,
  bounty,
  size = 'sm',
  showBounty = false,
  className = '',
}) => {
  const def = getBountyTierDefinition(tier);
  const sizeClass =
    size === 'xs'
      ? 'px-1.5 py-0.5 text-[9.5px] gap-1'
      : size === 'md'
      ? 'px-2.5 py-1 text-xs gap-1.5'
      : 'px-2 py-0.5 text-[10.5px] gap-1';

  return (
    <span
      className={`inline-flex items-center rounded-md font-extrabold uppercase tracking-wider border whitespace-nowrap shrink-0 ${sizeClass} ${className}`}
      style={{
        backgroundColor: `${def.accentHex}20`,
        borderColor: `${def.accentHex}55`,
        color: def.accentHex,
      }}
      data-testid="bountyTierBadge"
      title={
        typeof bounty === 'number'
          ? `${def.name} · ฿ ${Math.round(bounty).toLocaleString('en-US')}`
          : def.name
      }
    >
      <span aria-hidden="true" className="leading-none">
        {TIER_ICONS[tier] || '⚓'}
      </span>
      <span>{def.name}</span>
      {showBounty && typeof bounty === 'number' && (
        <span className="opacity-85 tabular-nums">
          · ฿ {formatCompactBountyNumber(bounty)}
        </span>
      )}
    </span>
  );
};
