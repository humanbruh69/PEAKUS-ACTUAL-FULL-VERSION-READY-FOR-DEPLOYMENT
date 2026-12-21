/**
 * userProfileSync.ts
 *
 * Synchronizes public profile identity & telemetry to `/publicProfiles/{uid}` while
 * transactionally preserving server-authoritative Bounty state (`bounty`, `peakBounty`,
 * `bountyTier`, `bountyVersion`, `lastActiveDate`, `lastDecayCheck`, `streakFreezeWeek`).
 */

import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { OperationType, handleFirestoreError } from './cloudSync';
import { clampSeasonLevel } from './levelEngine';
import {
  sanitizeAvatarEmoji,
  sanitizeAvatarPhotoUrl,
  sanitizeBio,
  type PublicProfile,
} from './profileEngine';
import { BOUNTY_VERSION } from './bountyConfig';
import {
  clampBountyValue,
  computeSeedBounty,
  getBountyTier,
  loadLocalBountyRecord,
  sanitizeBountyTier,
} from './bountyEngine';

export function buildSanitizedPublicProfile(
  uid: string,
  input: Partial<PublicProfile>
): PublicProfile {
  const displayName = (input.displayName || 'Peakus Scholar').trim().slice(0, 80) || 'Peakus Scholar';
  const level = clampSeasonLevel(input.level ?? 1);
  const highestLevel = Math.max(level, clampSeasonLevel(input.highestLevel ?? level));
  const rawFocusHours = Math.max(
    0,
    Math.min(100000, Number(Number(input.rawFocusHours || 0).toFixed(2)) || 0)
  );
  const hardcorePercent = Math.max(
    0,
    Math.min(100, Math.round(Number(input.hardcorePercent || 0)) || 0)
  );
  const streakDays = Math.max(0, Math.min(36500, Math.floor(Number(input.streakDays || 0)) || 0));
  const sessionsCount = Math.max(
    0,
    Math.min(1000000, Math.floor(Number(input.sessionsCount || 0)) || 0)
  );

  const fallbackSeed = computeSeedBounty(level, rawFocusHours);
  const bounty = clampBountyValue(input.bounty ?? fallbackSeed, fallbackSeed);
  const peakBounty = Math.max(bounty, clampBountyValue(input.peakBounty ?? bounty, bounty));
  const bountyTier = sanitizeBountyTier(input.bountyTier, bounty, rawFocusHours);

  return {
    userId: uid,
    displayName,
    bio: sanitizeBio(input.bio),
    avatarEmoji: sanitizeAvatarEmoji(input.avatarEmoji),
    avatarPhotoUrl: sanitizeAvatarPhotoUrl(input.avatarPhotoUrl),
    level,
    highestLevel,
    rawFocusHours,
    hardcorePercent,
    streakDays,
    sessionsCount,
    bounty,
    peakBounty,
    bountyTier,
    bountyVersion: BOUNTY_VERSION,
    lastActiveDate: typeof input.lastActiveDate === 'string' ? input.lastActiveDate : null,
    lastDecayCheck: typeof input.lastDecayCheck === 'string' ? input.lastDecayCheck : null,
    streakFreezeWeek: typeof input.streakFreezeWeek === 'string' ? input.streakFreezeWeek : null,
    updatedAt: Date.now(),
  };
}

/**
 * Sync profile display fields AND the session-derived Bounty to `/publicProfiles/{uid}`.
 *
 * The Bounty is no longer a server-side counter that clients add to. It is recomputed from
 * the session log on every device (see `deriveBountyRecord`) and the App keeps the latest
 * derived record in local storage. This function simply publishes that derived value, so
 * replays/retries can never double-count and a stats reset really resets the poster.
 */
export async function syncMyPublicProfile(
  input: Omit<PublicProfile, 'userId' | 'updatedAt'>
): Promise<PublicProfile | null> {
  const user = auth.currentUser;
  if (!user) return null;

  const path = `publicProfiles/${user.uid}`;
  const ref = doc(db, 'publicProfiles', user.uid);
  const derived = loadLocalBountyRecord();

  try {
    const base = buildSanitizedPublicProfile(user.uid, {
      ...input,
      ...(derived
        ? {
            bounty: derived.bounty,
            peakBounty: derived.peakBounty,
            bountyTier: derived.bountyTier,
            lastActiveDate: derived.lastActiveDate,
            lastDecayCheck: derived.lastDecayCheck,
            streakFreezeWeek: derived.streakFreezeWeek,
          }
        : {
            bounty: computeSeedBounty(1, 0),
            peakBounty: computeSeedBounty(1, 0),
          }),
    });
    // Recompute tier from the published bounty/hours (never trust a stale tier label).
    base.bountyTier = getBountyTier(base.bounty ?? 100000, base.rawFocusHours ?? 0);
    await setDoc(ref, base);
    return base;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchPublicProfile(userId: string): Promise<PublicProfile | null> {
  if (!auth.currentUser || !userId || !/^[a-zA-Z0-9_-]{1,128}$/.test(userId)) {
    return null;
  }
  const path = `publicProfiles/${userId}`;
  try {
    const snap = await getDoc(doc(db, 'publicProfiles', userId));
    if (!snap.exists()) return null;
    const raw = snap.data() as Partial<PublicProfile>;
    return buildSanitizedPublicProfile(userId, raw);
  } catch (error) {
    console.warn(`Unable to fetch public profile (${path}):`, error);
    return null;
  }
}
