import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icons';
import { usePWAInstall } from '../lib/usePWAInstall';
import {
  getInstallInstructionsSteps,
  getInstallInstructionsTitle,
} from '../lib/pwaEngine';

interface PWAInstallButtonProps {
  variant?: 'dock' | 'menu' | 'card';
  onToast?: (msg: string, type?: '' | 'err') => void;
  onActionTaken?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'dock',
  onToast,
  onActionTaken,
}) => {
  const { isInstallable, isInstalled, isIOS, surfaceState, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  useEffect(() => {
    if (!showGuideModal) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowGuideModal(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [showGuideModal]);

  const handleTriggerInstall = async () => {
    onActionTaken?.();
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        onToast?.('Peakus installed! Launch it straight from your home screen.');
      }
      return;
    }
    setShowGuideModal(true);
  };

  const guideModal =
    showGuideModal && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="pwa-guide-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwaGuideTitle"
            data-testid="pwaGuideModal"
            onClick={e => {
              if (e.target === e.currentTarget) {
                setShowGuideModal(false);
              }
            }}
          >
            <div className="pwa-guide-card">
              <div className="pwa-guide-head">
                <div className="pwa-guide-title-wrap">
                  <span className="pwa-guide-badge">PWA</span>
                  <h3 id="pwaGuideTitle">{getInstallInstructionsTitle(surfaceState)}</h3>
                </div>
                <button
                  type="button"
                  className="mini pwa-guide-close"
                  aria-label="Close install instructions"
                  onClick={() => setShowGuideModal(false)}
                >
                  <Icon name="x" />
                </button>
              </div>
              <ol className="pwa-guide-steps">
                {getInstallInstructionsSteps(surfaceState).map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ol>
              <button
                type="button"
                className="btn primary pwa-guide-done-btn"
                onClick={() => setShowGuideModal(false)}
              >
                Got it
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

  // Card variant inside Settings -> Extras always shows status or install path
  if (variant === 'card') {
    const steps = getInstallInstructionsSteps(surfaceState);
    return (
      <div className="card" data-testid="extrasPwaCard">
        <div className="pwa-extras-head">
          <div className="pwa-extras-title">
            <Icon name="download" />
            <div>
              <h3>Install Peakus App (PWA)</h3>
              <p className="desc">
                {isInstalled
                  ? 'Running in standalone app mode with cached offline support.'
                  : 'Add Peakus to your Android home screen or desktop as a full-screen standalone app with offline caching.'}
              </p>
            </div>
          </div>
          {isInstalled ? (
            <span className="pwa-installed-badge" data-testid="pwaInstalledBadge">
              Installed
            </span>
          ) : (
            <button
              type="button"
              className="btn primary"
              data-testid="extrasPwaInstallBtn"
              onClick={handleTriggerInstall}
            >
              <Icon name="download" />
              <span>
                {isInstallable
                  ? 'Install App'
                  : isIOS
                  ? 'Install on iOS'
                  : 'Install Guide'}
              </span>
            </button>
          )}
        </div>
        {!isInstalled && !isInstallable && (
          <ol className="pwa-extras-steps">
            {steps.map((step, idx) => (
              <li key={idx}>{step}</li>
            ))}
          </ol>
        )}
        {guideModal}
      </div>
    );
  }

  // Already running in standalone mode -> hide dock/menu buttons
  if (isInstalled) {
    return null;
  }

  if (variant === 'menu') {
    return (
      <>
        <button
          type="button"
          role="menuitem"
          data-testid="mobileMenuInstallBtn"
          onClick={handleTriggerInstall}
        >
          <Icon name="download" />
          <span>{isInstallable ? 'Install App' : isIOS ? 'Install on iOS' : 'Add to Home Screen'}</span>
        </button>
        {guideModal}
      </>
    );
  }

  // Dock variant: only appear cleanly when native install is ready or on iOS Safari
  if (isInstallable) {
    return (
      <>
        <button
          type="button"
          className="ib has-tip pwa-dock-install-btn"
          id="btnPwaInstall"
          data-testid="pwaInstallBtn"
          aria-label="Install Peakus App"
          onClick={handleTriggerInstall}
        >
          <Icon name="download" />
          <span className="tip">Install Peakus App</span>
        </button>
        {guideModal}
      </>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          className="ib has-tip pwa-dock-install-btn"
          id="btnPwaInstallIos"
          data-testid="pwaIosInstallBtn"
          aria-label="Install Peakus on iOS"
          onClick={handleTriggerInstall}
        >
          <Icon name="download" />
          <span className="tip">Install on iOS</span>
        </button>
        {guideModal}
      </>
    );
  }

  return null;
};
