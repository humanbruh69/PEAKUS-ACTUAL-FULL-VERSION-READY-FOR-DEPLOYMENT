import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Check, ExternalLink, Upload, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { Settings } from '../types';
import {
  AVATAR_EMBLEMS,
  MAX_BIO_LENGTH,
  loadLocalProfileMeta,
  sanitizeAvatarEmoji,
  sanitizeAvatarPhotoUrl,
  sanitizeBio,
  saveLocalProfileMeta,
} from '../lib/profileEngine';
import { processAvatarFileToDataUrl } from '../lib/avatarImage';
import { syncMyPublicProfile } from '../lib/userProfileSync';
import { PeakusMountainLogo } from './PeakusMountainLogo';

const DAILY_GOAL_OPTIONS = [30, 60, 90, 120] as const;
const PEAKUS_SCIENCE_URL = 'https://peakus-w6drp.surething.host/';

interface ProfileSetupFlowProps {
  user: User;
  settings: Settings;
  profileStats: {
    level: number;
    highestLevel: number;
    rawFocusHours: number;
    hardcorePercent: number;
    streakDays: number;
    sessionsCount: number;
  };
  onUpdateSettings: (next: Settings, path?: string) => void;
  onComplete: () => void;
  onToast?: (msg: string, type?: '' | 'err') => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'P';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function resolveAccentColors(): string[] {
  if (typeof window === 'undefined') return ['#8fbf8a', '#cfe8cb', '#ffffff'];
  const styles = getComputedStyle(document.documentElement);
  const accent = styles.getPropertyValue('--accent').trim() || '#8fbf8a';
  const accentText = styles.getPropertyValue('--accent-text').trim() || '#cfe8cb';
  return [accent, accentText, '#ffffff'];
}

export const ProfileSetupFlow: React.FC<ProfileSetupFlowProps> = ({
  user,
  settings,
  profileStats,
  onUpdateSettings,
  onComplete,
  onToast,
}) => {
  const prefersReduced = useReducedMotion();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const initialMeta = useMemo(() => loadLocalProfileMeta(), []);

  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [name, setName] = useState<string>(() => {
    const gName = (user.displayName || '').trim();
    if (gName) return gName.slice(0, 40);
    const current = (settings.name || '').trim();
    if (current && current !== 'Peakus') return current.slice(0, 40);
    return '';
  });
  const [avatarEmoji, setAvatarEmoji] = useState<string>(() => initialMeta.avatarEmoji || '');
  const [avatarPhotoUrl, setAvatarPhotoUrl] = useState<string>(() => initialMeta.avatarPhotoUrl || '');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [bio, setBio] = useState<string>(() => initialMeta.bio || '');
  const [dailyGoal, setDailyGoal] = useState<number>(() => {
    const g = settings.timer?.streakGoal;
    return DAILY_GOAL_OPTIONS.includes(g as (typeof DAILY_GOAL_OPTIONS)[number]) ? g : 60;
  });
  const [saving, setSaving] = useState(false);

  const initials = useMemo(() => getInitials(name || user.displayName || 'Peakus'), [name, user.displayName]);
  const isStepValid = step === 0 ? name.trim().length > 0 : true;

  // Fire short confetti burst on the final "You're all set" screen and fade into the app
  useEffect(() => {
    if (step !== 3) return;
    if (!prefersReduced) {
      try {
        confetti({
          particleCount: 44,
          spread: 72,
          startVelocity: 26,
          gravity: 0.8,
          ticks: 120,
          scalar: 0.85,
          zIndex: 100000,
          disableForReducedMotion: true,
          colors: resolveAccentColors(),
          origin: { x: 0.5, y: 0.45 },
        });
      } catch {
        // Ignore headless canvas failures
      }
    }
    const timer = window.setTimeout(() => {
      onComplete();
    }, prefersReduced ? 1800 : 3200);
    return () => window.clearTimeout(timer);
  }, [step, prefersReduced, onComplete]);

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setUploading(true);
    try {
      const dataUrl = await processAvatarFileToDataUrl(file);
      setAvatarPhotoUrl(dataUrl);
    } catch (err: any) {
      setUploadError(err?.message || 'Could not process that image.');
    } finally {
      setUploading(false);
    }
  };

  const persistProfile = async (isSkip: boolean) => {
    setSaving(true);
    try {
      const prevMeta = loadLocalProfileMeta();
      const finalName = isSkip
        ? (settings.name || '').trim() || (user.displayName || '').trim().slice(0, 40) || 'Peakus'
        : name.trim().slice(0, 40);
      const nextBio = isSkip ? sanitizeBio(prevMeta.bio) : sanitizeBio(bio);
      const nextEmoji = isSkip ? sanitizeAvatarEmoji(prevMeta.avatarEmoji) : sanitizeAvatarEmoji(avatarEmoji);
      const nextPhoto = isSkip ? sanitizeAvatarPhotoUrl(prevMeta.avatarPhotoUrl) : sanitizeAvatarPhotoUrl(avatarPhotoUrl);
      const nextHighestLevel = Math.max(prevMeta.highestLevel, profileStats.highestLevel);

      if (!isSkip) {
        saveLocalProfileMeta({
          bio: nextBio,
          avatarEmoji: nextEmoji,
          avatarPhotoUrl: nextPhoto,
          highestLevel: nextHighestLevel,
        });

        onUpdateSettings(
          {
            ...settings,
            name: finalName,
            timer: {
              ...settings.timer,
              streakGoal: dailyGoal,
            },
          },
          'name'
        );

        try {
          await syncMyPublicProfile({
            displayName: finalName,
            bio: nextBio,
            avatarEmoji: nextEmoji,
            avatarPhotoUrl: nextPhoto,
            level: profileStats.level,
            highestLevel: nextHighestLevel,
            rawFocusHours: profileStats.rawFocusHours,
            hardcorePercent: profileStats.hardcorePercent,
            streakDays: profileStats.streakDays,
            sessionsCount: profileStats.sessionsCount,
          });
        } catch {
          // Offline / retry handled by App.tsx profile sync listener
        }
      }

      if (isSkip) {
        onComplete();
      } else {
        setDirection(1);
        setStep(3);
      }
    } catch (err: any) {
      onToast?.(err?.message || 'Could not save profile setup.', 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleNext = () => {
    if (!isStepValid || saving) return;
    if (step < 2) {
      setDirection(1);
      setStep((step + 1) as 0 | 1 | 2);
    } else {
      void persistProfile(false);
    }
  };

  const handleBack = () => {
    if (step === 0 || saving) return;
    setDirection(-1);
    setStep((step - 1) as 0 | 1 | 2);
  };

  const slideVariants = {
    enter: (dir: number) => (prefersReduced ? { opacity: 0 } : { opacity: 0, x: dir > 0 ? 32 : -32 }),
    center: { opacity: 1, x: 0 },
    exit: (dir: number) => (prefersReduced ? { opacity: 0 } : { opacity: 0, x: dir > 0 ? -32 : 32 }),
  };

  return (
    <div className="onb-overlay">
      <div className="onb-bg-glow" aria-hidden="true" />

      <div className="onb-shell">
        {/* Top bar with compact logo, progress dots, and Skip */}
        <header className="onb-header">
          <div className="onb-brand">
            <PeakusMountainLogo size={30} className="auth-logo-img" />
            <span>Peakus</span>
          </div>

          {step < 3 && (
            <div className="onb-dots" role="progressbar" aria-valuemin={1} aria-valuemax={3} aria-valuenow={step + 1} aria-label={`Step ${step + 1} of 3`}>
              {[0, 1, 2].map(i => (
                <span
                  key={i}
                  className={`onb-dot${i === step ? ' is-active' : i < step ? ' is-done' : ''}`}
                />
              ))}
            </div>
          )}

          {step < 3 ? (
            <button
              type="button"
              className="onb-skip-btn"
              onClick={() => void persistProfile(true)}
              disabled={saving}
            >
              Skip for now
            </button>
          ) : (
            <span className="onb-skip-spacer" aria-hidden="true" />
          )}
        </header>

        {/* Main Card */}
        <main className="onb-card">
          <AnimatePresence mode="wait" custom={direction}>
            {step === 0 && (
              <motion.section
                key="onb-step-1"
                className="onb-step"
                custom={direction}
                variants={slideVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: prefersReduced ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="onb-step-kicker">Step 1 of 3</div>
                <h1 className="onb-title">What should we call you?</h1>
                <p className="onb-sub">
                  This shows up on your greetings, Wanted Poster, and study rooms.
                </p>

                <div className="auth-field onb-name-field">
                  <input
                    id="onb-name-input"
                    type="text"
                    className="auth-input"
                    placeholder=" "
                    maxLength={40}
                    autoFocus
                    value={name}
                    onChange={e => setName(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && isStepValid) {
                        e.preventDefault();
                        handleNext();
                      }
                    }}
                  />
                  <label htmlFor="onb-name-input" className="auth-floating-label">
                    Your name
                  </label>
                </div>
                <div className="onb-char-count">{name.length}/40</div>
                <a
                  href={PEAKUS_SCIENCE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="onb-science-link"
                >
                  <span>Know more about the app and the science of peakus</span>
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
              </motion.section>
            )}

            {step === 1 && (
              <motion.section
                key="onb-step-2"
                className="onb-step"
                custom={direction}
                variants={slideVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: prefersReduced ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="onb-step-kicker">Step 2 of 3</div>
                <h1 className="onb-title">Pick your avatar</h1>
                <p className="onb-sub">
                  Choose an emblem or upload a photo for your profile.
                </p>

                <div className="onb-avatar-preview-wrap">
                  <div className="onb-avatar-preview" aria-label="Avatar preview">
                    {avatarPhotoUrl ? (
                      <img src={avatarPhotoUrl} alt="Selected avatar" className="onb-avatar-img" />
                    ) : avatarEmoji ? (
                      <span className="onb-avatar-emoji">{avatarEmoji}</span>
                    ) : (
                      <span className="onb-avatar-initials">{initials}</span>
                    )}
                  </div>
                  <div className="onb-upload-actions">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/*"
                      className="sr-only"
                      onChange={handlePhotoChange}
                    />
                    <button
                      type="button"
                      className="onb-upload-btn"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                    >
                      <Upload size={16} />
                      <span>{uploading ? 'Processing…' : avatarPhotoUrl ? 'Change photo' : 'Upload photo'}</span>
                    </button>
                    {avatarPhotoUrl && (
                      <button
                        type="button"
                        className="onb-remove-photo-btn"
                        onClick={() => setAvatarPhotoUrl('')}
                      >
                        <X size={15} />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                  {uploadError && <div className="onb-inline-err">{uploadError}</div>}
                </div>

                <div className="onb-emblem-grid" role="group" aria-label="Avatar emblems">
                  <button
                    type="button"
                    className={`onb-emblem-tile${!avatarEmoji && !avatarPhotoUrl ? ' is-selected' : ''}`}
                    onClick={() => {
                      setAvatarEmoji('');
                      setAvatarPhotoUrl('');
                    }}
                    aria-pressed={!avatarEmoji && !avatarPhotoUrl}
                  >
                    <span className="onb-emblem-initials">{initials}</span>
                  </button>
                  {AVATAR_EMBLEMS.map(em => {
                    const selected = avatarEmoji === em && !avatarPhotoUrl;
                    return (
                      <button
                        key={em}
                        type="button"
                        className={`onb-emblem-tile${selected ? ' is-selected' : ''}`}
                        onClick={() => {
                          setAvatarEmoji(em);
                          setAvatarPhotoUrl('');
                        }}
                        aria-pressed={selected}
                      >
                        <span>{em}</span>
                      </button>
                    );
                  })}
                </div>
              </motion.section>
            )}

            {step === 2 && (
              <motion.section
                key="onb-step-3"
                className="onb-step"
                custom={direction}
                variants={slideVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: prefersReduced ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="onb-step-kicker">Step 3 of 3</div>
                <h1 className="onb-title">Your focus vibe</h1>
                <p className="onb-sub">
                  Add a short bio and pick your daily focus goal.
                </p>

                <div className="onb-bio-block">
                  <label htmlFor="onb-bio-input" className="onb-field-label">
                    Bio <span className="onb-optional">(optional)</span>
                  </label>
                  <textarea
                    id="onb-bio-input"
                    className="onb-textarea"
                    rows={3}
                    maxLength={MAX_BIO_LENGTH}
                    placeholder="What are you working towards right now?"
                    value={bio}
                    onChange={e => setBio(e.target.value)}
                  />
                  <div className="onb-char-count">
                    {bio.length}/{MAX_BIO_LENGTH}
                  </div>
                </div>

                <div className="onb-goal-block">
                  <div className="onb-field-label">Daily focus goal</div>
                  <div className="onb-goal-chips" role="radiogroup" aria-label="Daily focus goal">
                    {DAILY_GOAL_OPTIONS.map(mins => {
                      const active = dailyGoal === mins;
                      return (
                        <button
                          key={mins}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`onb-goal-chip${active ? ' is-selected' : ''}`}
                          onClick={() => setDailyGoal(mins)}
                        >
                          {mins} min
                        </button>
                      );
                    })}
                  </div>
                </div>
              </motion.section>
            )}

            {step === 3 && (
              <motion.section
                key="onb-step-done"
                className="onb-step onb-done"
                initial={prefersReduced ? false : { opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: prefersReduced ? 0 : 0.3, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="onb-done-avatar">
                  {avatarPhotoUrl ? (
                    <img src={avatarPhotoUrl} alt="" className="onb-avatar-img" />
                  ) : avatarEmoji ? (
                    <span className="onb-avatar-emoji">{avatarEmoji}</span>
                  ) : (
                    <span className="onb-avatar-initials">{initials}</span>
                  )}
                  <span className="onb-done-check" aria-hidden="true">
                    <Check size={16} strokeWidth={3} />
                  </span>
                </div>
                <h1 className="onb-title">You&apos;re all set 🎯</h1>
                <p className="onb-sub">
                  Welcome to Peakus, {name.trim() || 'friend'}. Heading into your focus space…
                </p>
                <a
                  href={PEAKUS_SCIENCE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="onb-science-link"
                >
                  <span>Know more about the app and the science of peakus</span>
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
              </motion.section>
            )}
          </AnimatePresence>
        </main>

        {/* Footer Back / Continue buttons */}
        {step < 3 && (
          <footer className="onb-footer">
            {step > 0 ? (
              <button
                type="button"
                className="onb-back-btn"
                onClick={handleBack}
                disabled={saving}
              >
                <ArrowLeft size={16} />
                <span>Back</span>
              </button>
            ) : (
              <span />
            )}

            <button
              type="button"
              className="auth-submit-btn onb-next-btn"
              onClick={handleNext}
              disabled={!isStepValid || saving}
            >
              {saving ? (
                <>
                  <span className="auth-spinner" aria-hidden="true" />
                  <span>Saving…</span>
                </>
              ) : (
                <>
                  <span>{step === 2 ? 'Finish' : 'Continue'}</span>
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </footer>
        )}
      </div>
    </div>
  );
};
