/**
 * bountySync.ts
 *
 * Leaderboard reads for the Bounty system.
 *
 * The old client-side Firestore transactions (`seedAndDecayBountyInFirestore`,
 * `earnBountyInFirestore`, `reconcileOfflineBountyInFirestore`) were removed: they ADDED
 * earnings to a stored counter, which double-counted whenever an earn was replayed after a
 * lost ack, and seeded the bounty from (inflated) focus totals. The bounty is now derived
 * from the session log (`deriveBountyRecord` in bountyEngine.ts) and published by
 * `syncMyPublicProfile`.
 */

import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { auth, db } from './firebase';
import { OperationType, handleFirestoreError } from './cloudSync';
import type { PublicProfile } from './profileEngine';
import { buildSanitizedPublicProfile } from './userProfileSync';

export interface BountySyncProfileInput {
  displayName: string;
  bio: string;
  avatarEmoji: string;
  avatarPhotoUrl: string;
  level: number;
  highestLevel: number;
  rawFocusHours: number;
  hardcorePercent: number;
  streakDays: number;
  sessionsCount: number;
}

/**
 * Fetch the top 50 Most Wanted pirates ordered by `bounty` descending.
 */
export async function fetchMostWantedLeaderboard(maxCount = 50): Promise<PublicProfile[]> {
  if (!auth.currentUser) {
    return [];
  }
  const safeLimit = Math.min(50, Math.max(1, Math.floor(maxCount)));
  const path = 'publicProfiles';
  try {
    const q = query(
      collection(db, 'publicProfiles'),
      orderBy('bounty', 'desc'),
      limit(safeLimit)
    );
    const snap = await getDocs(q);
    const results: PublicProfile[] = [];
    snap.forEach(d => {
      const data = d.data() as Partial<PublicProfile>;
      results.push(buildSanitizedPublicProfile(d.id, data));
    });
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
