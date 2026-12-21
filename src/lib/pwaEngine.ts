export type PWAInstallSurfaceState =
  | 'installed'
  | 'native-prompt'
  | 'ios-guide'
  | 'android-guide'
  | 'desktop-guide';

export interface PWAPlatformSnapshot {
  isInstalled: boolean;
  isInstallable: boolean;
  isIOS: boolean;
  isAndroid: boolean;
}

export const PWA_MANIFEST_REQUIREMENTS = {
  id: '/',
  shortName: 'Peakus',
  maxShortNameLength: 12,
  display: 'standalone',
  startUrl: '/',
  scope: '/',
} as const;

export function detectIOSUserAgent(userAgent: string): boolean {
  if (!userAgent) return false;
  return /iphone|ipad|ipod/i.test(userAgent);
}

export function detectAndroidUserAgent(userAgent: string): boolean {
  if (!userAgent) return false;
  return /android/i.test(userAgent);
}

export function isStandaloneDisplay(
  matchMediaStandalone: boolean,
  navigatorStandalone?: boolean
): boolean {
  return Boolean(matchMediaStandalone) || navigatorStandalone === true;
}

export function resolveInstallSurfaceState(
  snapshot: PWAPlatformSnapshot
): PWAInstallSurfaceState {
  if (snapshot.isInstalled) return 'installed';
  if (snapshot.isInstallable) return 'native-prompt';
  if (snapshot.isIOS) return 'ios-guide';
  if (snapshot.isAndroid) return 'android-guide';
  return 'desktop-guide';
}

export function getInstallInstructionsTitle(state: PWAInstallSurfaceState): string {
  switch (state) {
    case 'installed':
      return 'Peakus is installed';
    case 'native-prompt':
      return 'Install Peakus App';
    case 'ios-guide':
      return 'Install on iPhone / iPad';
    case 'android-guide':
      return 'Install on Android';
    case 'desktop-guide':
    default:
      return 'Install Peakus on this device';
  }
}

export function getInstallInstructionsSteps(state: PWAInstallSurfaceState): string[] {
  switch (state) {
    case 'ios-guide':
      return [
        'Tap the Share button in Safari at the bottom or top toolbar.',
        'Scroll down and tap "Add to Home Screen".',
        'Tap "Add" to launch Peakus full-screen from your Home Screen.',
      ];
    case 'android-guide':
      return [
        'Open Peakus directly in Chrome (not inside an in-app preview browser).',
        'Tap the three-dot menu (⋮) in the top-right corner.',
        'Tap "Install app" or "Add to Home screen" to install Peakus.',
      ];
    case 'native-prompt':
      return [
        'Click "Install App" to add Peakus directly to your device.',
        'Launches in standalone full-screen mode with offline workspace caching.',
      ];
    case 'installed':
      return ['Peakus is running in standalone app mode with offline support.'];
    case 'desktop-guide':
    default:
      return [
        'Open Peakus in Chrome or Edge (in its own browser tab if viewing inside an iframe).',
        'Click the Install icon in the address bar or open browser menu → "Install Peakus".',
      ];
  }
}
