import React, { useMemo, useState } from 'react';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Cloud, ExternalLink, Eye, EyeOff, Flame, Users } from 'lucide-react';
import { auth } from '../lib/firebase';
import { PeakusMountainLogo } from './PeakusMountainLogo';

interface AuthGatewayModalProps {
  onSuccess?: () => void;
  onToast: (msg: string, type?: '' | 'err') => void;
  lang?: string;
}

type StrengthLevel = 0 | 1 | 2 | 3;

function getPasswordStrength(pw: string): { level: StrengthLevel; label: string } {
  if (!pw) return { level: 0, label: '' };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 10) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;

  if (pw.length < 6 || score <= 1) return { level: 1, label: 'Weak' };
  if (score <= 3) return { level: 2, label: 'OK' };
  return { level: 3, label: 'Strong' };
}

const BENEFITS = [
  { icon: Flame, text: 'Focus timer & streaks' },
  { icon: Cloud, text: 'Cloud sync across devices' },
  { icon: Users, text: 'Study rooms with friends' },
] as const;

export const AuthGatewayModal: React.FC<AuthGatewayModalProps> = ({
  onToast,
}) => {
  const prefersReduced = useReducedMotion();
  const [tab, setTab] = useState<'signin' | 'signup'>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const strength = useMemo(() => getPasswordStrength(password), [password]);
  const isBusy = loading || resetLoading;

  const handleTabChange = (nextTab: 'signin' | 'signup') => {
    setTab(nextTab);
    setErrorMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password.trim()) {
      setErrorMessage('Please fill in both email and password.');
      return;
    }

    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters long.');
      return;
    }

    setLoading(true);
    try {
      if (tab === 'signup') {
        await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        onToast('Account created! Welcome to Peakus.');
      } else {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
        onToast('Welcome back! Cloud workspace synced.');
      }
    } catch (err: any) {
      const code = err?.code || '';
      let msg = 'Authentication error. Please check your credentials.';
      if (code === 'auth/email-already-in-use') {
        msg = 'An account with this email already exists. Switching to Sign In.';
        setTab('signin');
      } else if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        msg = 'Incorrect email or password.';
      } else if (code === 'auth/user-not-found') {
        msg = 'No user found with this email. Please create an account.';
        setTab('signup');
      } else if (code === 'auth/weak-password') {
        msg = 'Password should be at least 6 characters.';
      } else if (code === 'auth/invalid-email') {
        msg = 'Please enter a valid email address.';
      } else if (err?.message) {
        msg = err.message;
      }
      setErrorMessage(msg);
      onToast(msg, 'err');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMessage(null);
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      onToast('Signed in with Google. Cloud workspace synced.');
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user') {
        const msg = 'Google Sign-In was canceled or could not complete.';
        setErrorMessage(msg);
        onToast(msg, 'err');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setErrorMessage(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage('Enter your email address above first.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }

    setResetLoading(true);
    try {
      await sendPasswordResetEmail(auth, trimmedEmail);
      onToast('Reset link sent');
    } catch (err: any) {
      const code = err?.code || '';
      let msg = 'Could not send reset email. Please check your address.';
      if (code === 'auth/invalid-email') {
        msg = 'Please enter a valid email address.';
      } else if (code === 'auth/user-not-found') {
        msg = 'No account found with this email address.';
      } else if (code === 'auth/too-many-requests') {
        msg = 'Too many attempts. Please try again in a minute.';
      }
      setErrorMessage(msg);
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div className="auth-gateway-overlay auth-shell">
      {/* Desktop Split Left Brand Panel */}
      <aside className="auth-brand-panel" aria-hidden="false">
        <div className="auth-brand-bg" aria-hidden="true" />
        <div className="auth-brand-content">
          <div className="auth-brand-lockup">
            <PeakusMountainLogo size={56} className="auth-logo-img" />
            <div>
              <div className="auth-brand-name">Peakus</div>
              <div className="auth-brand-tagline">Max your focus</div>
            </div>
          </div>

          <h2 className="auth-brand-headline">
            Deep work, calm space, synced everywhere.
          </h2>

          <ul className="auth-benefits">
            {BENEFITS.map(({ icon: BenefitIcon, text }) => (
              <li key={text} className="auth-benefit-item">
                <span className="auth-benefit-icon" aria-hidden="true">
                  <BenefitIcon size={18} strokeWidth={2} />
                </span>
                <span>{text}</span>
              </li>
            ))}
          </ul>

          <a
            href="https://peakus-w6drp.surething.host/"
            target="_blank"
            rel="noopener noreferrer"
            className="auth-science-link"
          >
            <span>Know more about the app and the science of peakus</span>
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        </div>
      </aside>

      {/* Right Form Panel (Full width on mobile) */}
      <main className="auth-form-panel">
        <div className="auth-mobile-brand">
          <PeakusMountainLogo size={42} className="auth-logo-img" />
          <div className="auth-mobile-brand-text">
            <span className="auth-brand-name">Peakus</span>
            <span className="auth-mobile-tagline">Max your focus</span>
          </div>
        </div>

        <motion.div
          className="auth-gateway-card auth-card"
          initial={prefersReduced ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: prefersReduced ? 0 : 0.28, ease: [0.16, 1, 0.3, 1] }}
        >
          <div className="auth-card-head">
            <h1 className="auth-card-title">
              {tab === 'signup' ? 'Create your account' : 'Welcome back'}
            </h1>
            <p className="auth-card-sub">
              {tab === 'signup'
                ? 'Start building streaks in seconds.'
                : 'Sign in to continue your focus session.'}
            </p>
          </div>

          {/* Segmented Pill Toggle with sliding indicator */}
          <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
            {(['signup', 'signin'] as const).map(item => {
              const active = tab === item;
              return (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`auth-tab-btn${active ? ' is-active' : ''}`}
                  onClick={() => handleTabChange(item)}
                  disabled={isBusy}
                >
                  {active && (
                    <motion.span
                      layoutId="authTabIndicator"
                      className="auth-tab-pill"
                      transition={
                        prefersReduced
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 460, damping: 34 }
                      }
                    />
                  )}
                  <span className="auth-tab-label">
                    {item === 'signup' ? 'Sign Up' : 'Sign In'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Continue with Google FIRST */}
          <button
            type="button"
            className="auth-google-btn"
            onClick={handleGoogleSignIn}
            disabled={isBusy}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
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
            <span>Continue with Google</span>
          </button>

          {/* Divider */}
          <div className="auth-divider" aria-hidden="true">
            <span className="auth-divider-line" />
            <span className="auth-divider-text">or</span>
            <span className="auth-divider-line" />
          </div>

          {/* Email & Password Form */}
          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <div className="auth-field">
              <input
                id="auth-email-input"
                type="email"
                className="auth-input"
                placeholder=" "
                required
                autoComplete="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                disabled={isBusy}
              />
              <label htmlFor="auth-email-input" className="auth-floating-label">
                Email address
              </label>
            </div>

            <div className="auth-field">
              <input
                id="auth-password-input"
                type={showPassword ? 'text' : 'password'}
                className="auth-input auth-input-pw"
                placeholder=" "
                required
                autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                disabled={isBusy}
              />
              <label htmlFor="auth-password-input" className="auth-floating-label">
                Password
              </label>
              <button
                type="button"
                className="auth-pw-toggle"
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                tabIndex={0}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>

            {/* Password strength meter (Sign Up only) */}
            {tab === 'signup' && password.length > 0 && (
              <div className="auth-strength" aria-live="polite">
                <div className="auth-strength-bars" aria-hidden="true">
                  {[1, 2, 3].map(seg => (
                    <span
                      key={seg}
                      className={`auth-strength-seg${
                        strength.level >= seg ? ` is-level-${strength.level}` : ''
                      }`}
                    />
                  ))}
                </div>
                <span className={`auth-strength-label is-level-${strength.level}`}>
                  {strength.label}
                </span>
              </div>
            )}

            {/* Forgot password (Sign In only) */}
            {tab === 'signin' && (
              <div className="auth-forgot-row">
                <button
                  type="button"
                  className="auth-forgot-btn"
                  onClick={handleForgotPassword}
                  disabled={isBusy}
                >
                  {resetLoading ? 'Sending…' : 'Forgot password?'}
                </button>
              </div>
            )}

            <button type="submit" className="auth-submit-btn" disabled={isBusy}>
              {loading ? (
                <>
                  <span className="auth-spinner" aria-hidden="true" />
                  <span>{tab === 'signup' ? 'Creating account…' : 'Signing in…'}</span>
                </>
              ) : tab === 'signup' ? (
                'Create Peakus Account'
              ) : (
                'Sign In to Workspace'
              )}
            </button>
          </form>

          {/* Inline Error under form */}
          <AnimatePresence>
            {errorMessage && (
              <motion.div
                className="auth-error"
                role="alert"
                initial={prefersReduced ? false : { opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: prefersReduced ? 0 : 0.18 }}
              >
                {errorMessage}
              </motion.div>
            )}
          </AnimatePresence>

          <p className="auth-legal">
            By continuing, you agree to store your focus sessions and workspace preferences securely in your private cloud account.
          </p>
          <div className="auth-mobile-science">
            <a
              href="https://peakus-w6drp.surething.host/"
              target="_blank"
              rel="noopener noreferrer"
              className="auth-science-link"
            >
              <span>Know more about the app and the science of peakus</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          </div>
        </motion.div>
      </main>
    </div>
  );
};
