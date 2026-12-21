/**
 * OfflineIndicator.tsx
 *
 * Refined network & cached-sync status indicator in the top HUD.
 * Displays queued cached update counts while offline, live progress while flushing
 * cached data on reconnect, and a brief confirmation state once synced.
 */

import React, { useEffect, useState } from 'react';
import { useOnlineStatus } from '../lib/useOnlineStatus';
import {
  getCloudSyncStatus,
  subscribeCloudSyncStatus,
  type CloudSyncStatusState,
} from '../lib/cloudSync';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const [syncState, setSyncState] = useState<CloudSyncStatusState>(() => getCloudSyncStatus());
  const [justSyncedCount, setJustSyncedCount] = useState<number | null>(null);

  useEffect(() => {
    return subscribeCloudSyncStatus(setSyncState);
  }, []);

  useEffect(() => {
    if (!isOnline) {
      setJustSyncedCount(null);
      return;
    }

    const onOfflineSynced = (ev: Event) => {
      const detail = (ev as CustomEvent<{ count?: number }>).detail;
      const count = Math.max(1, Number(detail?.count) || 1);
      setJustSyncedCount(count);
    };

    window.addEventListener('peakus:offline-synced', onOfflineSynced);
    return () => window.removeEventListener('peakus:offline-synced', onOfflineSynced);
  }, [isOnline]);

  useEffect(() => {
    if (justSyncedCount === null) return;
    const timer = window.setTimeout(() => setJustSyncedCount(null), 3500);
    return () => window.clearTimeout(timer);
  }, [justSyncedCount]);

  if (!isOnline) {
    const queued = syncState.pendingCount;
    return (
      <div
        className="pwa-offline-pill"
        role="status"
        aria-live="polite"
        data-testid="offlineIndicator"
      >
        <span className="pwa-offline-dot" aria-hidden="true" />
        <span>
          {queued > 0
            ? `Offline Mode — ${queued} cached ${queued === 1 ? 'change' : 'changes'} queued for cloud`
            : 'Offline Mode — Cached workspace active'}
        </span>
      </div>
    );
  }

  if (justSyncedCount !== null) {
    return (
      <div
        className="pwa-offline-pill is-synced"
        role="status"
        aria-live="polite"
        data-testid="offlineIndicator"
      >
        <span className="pwa-offline-dot" aria-hidden="true" />
        <span>Back online — cached data synced to cloud ✓</span>
      </div>
    );
  }

  return null;
};
