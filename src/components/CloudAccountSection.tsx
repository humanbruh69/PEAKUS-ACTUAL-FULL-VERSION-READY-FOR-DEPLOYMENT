import React, { useState, useEffect, useMemo } from 'react';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged,
  updateProfile,
  User,
} from 'firebase/auth';
import { auth } from '../lib/firebase';
import { Session, Settings, TimerState, type ClockStyle } from '../types';
import { getClockFontInlineStyle, NOW_DISPLAY_TEXT } from '../lib/clockDisplay';
import {
  pushCloudDomains,
  clearLocalDeviceWorkspace,
  getCloudSyncStatus,
  subscribeCloudSyncStatus,
  type CloudSyncStatusState,
} from '../lib/cloudSync';
import {
  computeProfileStats,
  loadLocalProfileMeta,
  saveLocalProfileMeta,
  type PublicProfile,
} from '../lib/profileEngine';
import {
  computeSeedBounty,
  getBountyTier,
  loadLocalBountyRecord,
  type BountyRecord,
} from '../lib/bountyEngine';
import { fetchPublicProfile, syncMyPublicProfile } from '../lib/userProfileSync';
import { toLocalDateKey } from '../lib/pomodoroEngine';
import { FlexCard } from './UserProfileModal';
import { Icon } from './Icons';

interface CloudAccountSectionProps {
  settings: Settings;
  timerState: TimerState;
  sessions?: Session[];
  streakDays?: number;
  onToast: (msg: string, type?: '' | 'err') => void;
  lang?: string;
  onUpdateSettingsName?: (name: string) => void;
  onForceSync?: () => Promise<boolean>;
  nowMode?: boolean;
  clockStyle?: ClockStyle;
}

export const CloudAccountSection: React.FC<CloudAccountSectionProps> = ({
  settings,
  sessions = [],
  streakDays = 0,
  onToast,
  onUpdateSettingsName,
  onForceSync,
  nowMode = false,
  clockStyle = 'bold',
}) => {
  const [currentUser, setCurrentUser] = useState<User | null>(auth.currentUser);
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [editingName, setEditingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [savingFlex, setSavingFlex] = useState(false);
  const [profileMeta, setProfileMeta] = useState(() => loadLocalProfileMeta());
  const [bountyRecord, setBountyRecord] = useState<BountyRecord | null>(() => loadLocalBountyRecord());
  const [bountyAnimKey, setBountyAnimKey] = useState(0);
  const [prevBounty, setPrevBounty] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [syncState, setSyncState] = useState<CloudSyncStatusState>(() => getCloudSyncStatus());

  useEffect(() => {
    const onBountyUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<BountyRecord>).detail;
      if (!detail) return;
      setBountyRecord(prev => {
        if (prev && prev.bounty !== detail.bounty) {
          setPrevBounty(prev.bounty);
          setBountyAnimKey(k => k + 1);
        }
        return detail;
      });
    };
    window.addEventListener('peakus:bounty-updated', onBountyUpdated);
    return () => window.removeEventListener('peakus:bounty-updated', onBountyUpdated);
  }, []);

  useEffect(() => {
    let active = true;
    const unsubSync = subscribeCloudSyncStatus(setSyncState);
    const unsub = onAuthStateChanged(auth, async user => {
      if (!active) return;
      setCurrentUser(user);
      if (user) {
        const remote = await fetchPublicProfile(user.uid);
        if (!active || !remote) return;
        const prev = loadLocalProfileMeta();
        const merged = {
          bio: remote.bio || prev.bio,
          avatarEmoji: remote.avatarEmoji || prev.avatarEmoji,
          avatarPhotoUrl: remote.avatarPhotoUrl || prev.avatarPhotoUrl,
          highestLevel: Math.max(prev.highestLevel, remote.highestLevel),
        };
        setProfileMeta(merged);
        saveLocalProfileMeta(merged);
      }
    });
    return () => {
      active = false;
      unsubSync();
      unsub();
    };
  }, []);

  useEffect(() => {
    if (editingName) return;
    const preferred = currentUser?.displayName || settings.name || '';
    if (preferred) {
      setDisplayNameInput(preferred);
    }
  }, [currentUser?.displayName, settings.name, editingName]);

  const effectiveStreakDays = useMemo(() => {
    const todayKey = toLocalDateKey();
    const focusedToday = sessions.some(
      s => s.kind === 'focus' && s.ms > 0 && toLocalDateKey(s.end || s.start) === todayKey
    );
    if (!focusedToday && bountyRecord?.streakResetDate === todayKey) {
      return 0;
    }
    return streakDays;
  }, [sessions, streakDays, bountyRecord?.streakResetDate]);

  const computedMetrics = useMemo(
    () =>
      computeProfileStats(
        sessions,
        effectiveStreakDays,
        settings.timer?.streakGoal || 25,
        profileMeta.highestLevel
      ),
    [sessions, effectiveStreakDays, settings.timer?.streakGoal, profileMeta.highestLevel]
  );

  // Keep highest season rank monotonically updated locally
  useEffect(() => {
    if (computedMetrics.highestLevel > profileMeta.highestLevel) {
      const nextMeta = { ...profileMeta, highestLevel: computedMetrics.highestLevel };
      setProfileMeta(nextMeta);
      saveLocalProfileMeta(nextMeta);
    }
  }, [computedMetrics.highestLevel, profileMeta]);

  const flexProfile: PublicProfile = useMemo(() => {
    const fallbackName =
      currentUser?.displayName ||
      settings.name?.trim() ||
      currentUser?.email?.split('@')[0] ||
      'Peakus Scholar';
    const seedBounty = computeSeedBounty(computedMetrics.level, computedMetrics.rawFocusHours);
    const bounty = bountyRecord?.bounty ?? seedBounty;
    const peakBounty = Math.max(bounty, bountyRecord?.peakBounty ?? bounty);
    const bountyTier = bountyRecord?.bountyTier ?? getBountyTier(bounty, computedMetrics.rawFocusHours);
    return {
      userId: currentUser?.uid || 'local-preview-you',
      displayName: fallbackName,
      bio: profileMeta.bio,
      avatarEmoji: profileMeta.avatarEmoji,
      avatarPhotoUrl: profileMeta.avatarPhotoUrl,
      level: computedMetrics.level,
      highestLevel: computedMetrics.highestLevel,
      rawFocusHours: computedMetrics.rawFocusHours,
      hardcorePercent: computedMetrics.hardcorePercent,
      streakDays: computedMetrics.streakDays,
      sessionsCount: computedMetrics.sessionsCount,
      bounty,
      peakBounty,
      bountyTier,
      streakFreezeWeek: bountyRecord?.streakFreezeWeek ?? null,
      updatedAt: Date.now(),
    };
  }, [currentUser, settings.name, profileMeta, computedMetrics, bountyRecord]);

  const handleSaveFlexProfile = async (patch: {
    displayName: string;
    bio: string;
    avatarEmoji: string;
    avatarPhotoUrl: string;
  }) => {
    setSavingFlex(true);
    try {
      const nextMeta = {
        bio: patch.bio,
        avatarEmoji: patch.avatarEmoji,
        avatarPhotoUrl: patch.avatarPhotoUrl,
        highestLevel: computedMetrics.highestLevel,
      };
      setProfileMeta(nextMeta);
      saveLocalProfileMeta(nextMeta);

      if (onUpdateSettingsName && patch.displayName) {
        onUpdateSettingsName(patch.displayName);
      }

      if (currentUser) {
        if (patch.displayName && patch.displayName !== currentUser.displayName) {
          await updateProfile(currentUser, { displayName: patch.displayName });
          setCurrentUser({ ...currentUser, displayName: patch.displayName } as User);
          setDisplayNameInput(patch.displayName);
          await pushCloudDomains(currentUser.uid, {
            displayName: patch.displayName,
            settings: { ...settings, name: patch.displayName },
          });
        }
        await syncMyPublicProfile({
          displayName: patch.displayName,
          bio: patch.bio,
          avatarEmoji: patch.avatarEmoji,
          avatarPhotoUrl: patch.avatarPhotoUrl,
          level: computedMetrics.level,
          highestLevel: computedMetrics.highestLevel,
          rawFocusHours: computedMetrics.rawFocusHours,
          hardcorePercent: computedMetrics.hardcorePercent,
          streakDays: computedMetrics.streakDays,
          sessionsCount: computedMetrics.sessionsCount,
        });
      }
        onToast('Wanted Poster profile updated.');
    } catch {
      onToast('Saved locally; cloud profile sync will retry when online.', 'err');
    } finally {
      setSavingFlex(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) {
      onToast('Please enter both email and password.', 'err');
      return;
    }
    if (password.length < 6) {
      onToast('Password must be at least 6 characters.', 'err');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'signup') {
        await createUserWithEmailAndPassword(auth, email.trim(), password);
        onToast('Account created successfully.');
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
        onToast('Signed in successfully.');
      }
      setEmail('');
      setPassword('');
    } catch (err: any) {
      const code = err?.code || '';
      let msg = 'Authentication failed. Please check your credentials.';
      if (code === 'auth/email-already-in-use') {
        msg = 'An account with this email already exists. Try signing in.';
        setMode('signin');
      } else if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        msg = 'Incorrect email or password.';
      } else if (code === 'auth/weak-password') {
        msg = 'Password is too weak. Please use 6+ characters.';
      } else if (code === 'auth/invalid-email') {
        msg = 'Invalid email address format.';
      } else if (err?.message) {
        msg = err.message;
      }
      onToast(msg, 'err');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      onToast('Signed in with Google.');
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user') {
        onToast('Google sign-in was canceled or unavailable.', 'err');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    try {
      clearLocalDeviceWorkspace();
      await signOut(auth);
      onToast('Signed out of Cloud account.');
    } catch {
      onToast('Error signing out.', 'err');
    }
  };

  const handleSaveDisplayName = async () => {
    if (!currentUser) return;
    const trimmed = displayNameInput.trim();
    if (!trimmed) {
      onToast('Please enter a valid display name.', 'err');
      return;
    }
    setSavingName(true);
    try {
      await updateProfile(currentUser, { displayName: trimmed });
      setCurrentUser({ ...currentUser, displayName: trimmed } as User);
      if (onUpdateSettingsName) {
        onUpdateSettingsName(trimmed);
      }
      await pushCloudDomains(currentUser.uid, {
        displayName: trimmed,
        settings: { ...settings, name: trimmed },
      });
      await syncMyPublicProfile({
        displayName: trimmed,
        bio: profileMeta.bio,
        avatarEmoji: profileMeta.avatarEmoji,
        avatarPhotoUrl: profileMeta.avatarPhotoUrl,
        level: computedMetrics.level,
        highestLevel: computedMetrics.highestLevel,
        rawFocusHours: computedMetrics.rawFocusHours,
        hardcorePercent: computedMetrics.hardcorePercent,
        streakDays: computedMetrics.streakDays,
        sessionsCount: computedMetrics.sessionsCount,
      }).catch(() => {});
      setEditingName(false);
      onToast('Display name updated and synced to Cloud.');
    } catch {
      onToast('Failed to update display name.', 'err');
    } finally {
      setSavingName(false);
    }
  };

  const handleManualSync = async () => {
    if (!onForceSync) return;
    setSyncingNow(true);
    try {
      const ok = await onForceSync();
      if (ok) {
        onToast('Cloud workspace synced.');
      } else {
        onToast('Sync failed. Check connection and try again.', 'err');
      }
    } finally {
      setSyncingNow(false);
    }
  };

  const flexCardBlock = (
    <div style={{ marginBottom: '16px' }}>
      <FlexCard
        profile={flexProfile}
        isSelf
        editable
        googlePhotoUrl={currentUser?.photoURL || undefined}
        saving={savingFlex}
        bountyAnimKey={bountyAnimKey}
        previousBounty={prevBounty}
        onSaveProfile={handleSaveFlexProfile}
        onToast={onToast}
      />
    </div>
  );

  if (currentUser) {
    const hasPending = syncState.pendingCount > 0;
    const isOfflineState = !syncState.isOnline || syncState.status === 'offline';
    const badgeColor = isOfflineState
      ? '#fbbf24'
      : syncState.status === 'error'
      ? '#f87171'
      : syncState.status === 'syncing'
      ? '#93c5fd'
      : '#34d399';
    const badgeBg = isOfflineState
      ? 'rgba(245, 158, 11, 0.14)'
      : syncState.status === 'error'
      ? 'rgba(248, 113, 113, 0.14)'
      : syncState.status === 'syncing'
      ? 'rgba(59, 130, 246, 0.14)'
      : 'rgba(52, 211, 153, 0.12)';
    const badgeBorder = isOfflineState
      ? 'rgba(245, 158, 11, 0.35)'
      : syncState.status === 'error'
      ? 'rgba(248, 113, 113, 0.35)'
      : syncState.status === 'syncing'
      ? 'rgba(59, 130, 246, 0.35)'
      : 'rgba(52, 211, 153, 0.25)';
    const badgeText = isOfflineState
      ? hasPending
        ? `Offline · ${syncState.pendingCount} queued`
        : 'Offline · Cached'
      : syncState.status === 'error'
      ? hasPending
        ? `Retry queued (${syncState.pendingCount})`
        : 'Sync issue'
      : syncState.status === 'syncing'
      ? hasPending
        ? `Pushing ${syncState.pendingCount} cached...`
        : 'Syncing...'
      : hasPending
      ? `${syncState.pendingCount} queued`
      : 'Auto-sync active';

    return (
      <>
        {flexCardBlock}
        <div className="card" style={{ borderColor: 'var(--accent-border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                background: 'var(--accent-soft)',
                border: '1px solid var(--accent-border)',
                display: 'grid',
                placeItems: 'center',
                color: 'var(--accent-text)',
              }}
            >
              <Icon name="cloud" />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '15px', fontWeight: 650, color: '#fff' }}>
                  {currentUser.displayName || currentUser.email || 'Connected Account'}
                </span>
                <span
                  data-testid="cloudSyncBadge"
                  style={{
                    fontSize: '11px',
                    padding: '2px 8px',
                    borderRadius: '12px',
                    background: badgeBg,
                    color: badgeColor,
                    border: `1px solid ${badgeBorder}`,
                    fontWeight: 600,
                  }}
                >
                  {badgeText}
                </span>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--muted)' }}>
                {currentUser.email}
                {syncState.lastSyncedAt ? (
                  <>
                    {' · Synced '}
                    <span style={nowMode ? getClockFontInlineStyle(clockStyle) : undefined}>
                      {nowMode
                        ? NOW_DISPLAY_TEXT
                        : new Date(syncState.lastSyncedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                    </span>
                  </>
                ) : (
                  ''
                )}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {onForceSync && (
              <button
                type="button"
                className="btn"
                disabled={syncingNow || isOfflineState}
                style={{ fontSize: '13px', padding: '6px 14px', minHeight: '34px' }}
                onClick={handleManualSync}
              >
                {syncingNow
                  ? 'Syncing...'
                  : hasPending
                  ? `Push ${syncState.pendingCount} Queued`
                  : 'Sync Now'}
              </button>
            )}
            <button
              type="button"
              className="btn ghost"
              style={{ fontSize: '13px', padding: '6px 14px' }}
              onClick={handleSignOut}
            >
              Sign Out
            </button>
          </div>
        </div>

        {/* Editable User Display Name synced to Cloud */}
        <div
          style={{
            marginTop: '16px',
            padding: '12px 14px',
            borderRadius: '10px',
            background: 'rgba(255, 255, 255, 0.04)',
            border: '1px solid var(--line)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '12px', fontWeight: 650, color: 'var(--muted)' }}>
              CLOUD DISPLAY NAME
            </span>
            {!editingName && (
              <button
                type="button"
                className="btn link"
                style={{ fontSize: '12px', padding: 0 }}
                onClick={() => setEditingName(true)}
              >
                Change Name
              </button>
            )}
          </div>

          {editingName ? (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                type="text"
                value={displayNameInput}
                maxLength={40}
                placeholder="Enter your name"
                onChange={e => setDisplayNameInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleSaveDisplayName();
                  if (e.key === 'Escape') setEditingName(false);
                }}
                style={{ flex: 1, padding: '7px 10px', fontSize: '13px' }}
              />
              <button
                type="button"
                className="btn primary"
                disabled={savingName}
                style={{ fontSize: '12.5px', padding: '7px 14px' }}
                onClick={handleSaveDisplayName}
              >
                {savingName ? 'Saving...' : 'Save'}
              </button>
              <button
                type="button"
                className="btn ghost"
                style={{ fontSize: '12.5px', padding: '7px 12px' }}
                onClick={() => setEditingName(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div style={{ fontSize: '14px', color: '#fff', fontWeight: 600 }}>
              {currentUser.displayName || '(No display name set)'}
            </div>
          )}
        </div>

        <div
          style={{
            marginTop: '16px',
            padding: '12px 14px',
            borderRadius: '10px',
            background: 'rgba(255, 255, 255, 0.03)',
            border: '1px solid var(--line)',
            fontSize: '12.5px',
            color: 'rgba(255, 255, 255, 0.75)',
            lineHeight: 1.5,
          }}
        >
          All your settings, stats, YouTube links, notes, and tasks sync automatically in the background across devices. Active timers run independently on each device.
        </div>
      </div>
      </>
    );
  }

  return (
    <>
      {flexCardBlock}
      <div className="card" style={{ border: '1px solid var(--line)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
        <div
          style={{
            width: '40px',
            height: '40px',
            borderRadius: '10px',
            background: 'var(--accent-soft)',
            border: '1px solid var(--accent-border)',
            display: 'grid',
            placeItems: 'center',
            color: 'var(--accent-text)',
          }}
        >
          <Icon name="cloud" />
        </div>
        <div>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 650 }}>Cloud Account</h3>
          <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--muted)' }}>
            Sign in to automatically sync your stats, tasks, links, and preferences across devices.
          </p>
        </div>
      </div>

      {/* Mode Switcher */}
      <div
        className="seg"
        style={{
          display: 'flex',
          background: 'rgba(255, 255, 255, 0.05)',
          borderRadius: '8px',
          padding: '2px',
          marginBottom: '16px',
        }}
      >
        <button
          type="button"
          aria-pressed={mode === 'signin'}
          onClick={() => setMode('signin')}
          style={{ flex: 1, padding: '7px 12px', borderRadius: '6px', fontSize: '13px', fontWeight: 600 }}
        >
          Sign In
        </button>
        <button
          type="button"
          aria-pressed={mode === 'signup'}
          onClick={() => setMode('signup')}
          style={{ flex: 1, padding: '7px 12px', borderRadius: '6px', fontSize: '13px', fontWeight: 600 }}
        >
          Create Account
        </button>
      </div>

      <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div>
          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--muted)', marginBottom: '5px' }}>
            Email
          </label>
          <input
            type="email"
            required
            autoComplete="email"
            placeholder="you@domain.com"
            value={email}
            onChange={e => setEmail(e.target.value)}
            style={{ width: '100%', boxSizing: 'border-box' }}
          />
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--muted)', marginBottom: '5px' }}>
            Password
          </label>
          <input
            type="password"
            required
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            placeholder="At least 6 characters"
            value={password}
            onChange={e => setPassword(e.target.value)}
            style={{ width: '100%', boxSizing: 'border-box' }}
          />
        </div>

        <button
          type="submit"
          className="btn primary"
          disabled={loading}
          style={{ width: '100%', marginTop: '4px', minHeight: '38px', fontWeight: 600 }}
        >
          {loading ? 'Connecting...' : mode === 'signup' ? 'Create Account' : 'Sign In'}
        </button>
      </form>

      <div style={{ display: 'flex', alignItems: 'center', margin: '14px 0', gap: '10px' }}>
        <div style={{ flex: 1, height: '1px', background: 'var(--line)' }} />
        <span style={{ fontSize: '11px', color: 'var(--muted)', textTransform: 'uppercase' }}>or</span>
        <div style={{ flex: 1, height: '1px', background: 'var(--line)' }} />
      </div>

      <button
        type="button"
        className="btn"
        disabled={loading}
        onClick={handleGoogleSignIn}
        style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', minHeight: '38px' }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24">
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
          />
        </svg>
        Sign in with Google
      </button>
    </div>
    </>
  );
};
