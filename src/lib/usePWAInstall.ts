import { useEffect, useState } from 'react';
import {
  detectAndroidUserAgent,
  detectIOSUserAgent,
  isStandaloneDisplay,
  resolveInstallSurfaceState,
} from './pwaEngine';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);

  useEffect(() => {
    const checkStandalone = () =>
      isStandaloneDisplay(
        window.matchMedia('(display-mode: standalone)').matches,
        (window.navigator as unknown as { standalone?: boolean }).standalone
      );

    setIsInstalled(checkStandalone());

    const ua = window.navigator.userAgent || '';
    setIsIOS(detectIOSUserAgent(ua));
    setIsAndroid(detectAndroidUserAgent(ua));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayChange = () => setIsInstalled(checkStandalone());

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    mediaQuery.addEventListener?.('change', handleDisplayChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mediaQuery.removeEventListener?.('change', handleDisplayChange);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  const isInstallable = !!deferredPrompt;
  const surfaceState = resolveInstallSurfaceState({
    isInstalled,
    isInstallable,
    isIOS,
    isAndroid,
  });

  return {
    isInstallable,
    isInstalled,
    isIOS,
    isAndroid,
    surfaceState,
    install,
  };
}
