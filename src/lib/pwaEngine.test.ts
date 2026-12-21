import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PWA_MANIFEST_REQUIREMENTS,
  detectAndroidUserAgent,
  detectIOSUserAgent,
  getInstallInstructionsSteps,
  getInstallInstructionsTitle,
  isStandaloneDisplay,
  resolveInstallSurfaceState,
} from './pwaEngine';

test('manifest short_name respects 12-character mobile home screen limit', () => {
  assert.ok(
    PWA_MANIFEST_REQUIREMENTS.shortName.length <=
      PWA_MANIFEST_REQUIREMENTS.maxShortNameLength
  );
  assert.equal(PWA_MANIFEST_REQUIREMENTS.display, 'standalone');
  assert.equal(PWA_MANIFEST_REQUIREMENTS.startUrl, '/');
  assert.equal(PWA_MANIFEST_REQUIREMENTS.scope, '/');
});

test('detectIOSUserAgent identifies iPhone, iPad, and iPod cleanly', () => {
  assert.equal(
    detectIOSUserAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15'
    ),
    true
  );
  assert.equal(
    detectIOSUserAgent(
      'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15'
    ),
    true
  );
  assert.equal(
    detectIOSUserAgent(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36'
    ),
    false
  );
});

test('detectAndroidUserAgent identifies Android devices without false positives', () => {
  assert.equal(
    detectAndroidUserAgent(
      'Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36'
    ),
    true
  );
  assert.equal(
    detectAndroidUserAgent(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4) AppleWebKit/537.36'
    ),
    false
  );
});

test('isStandaloneDisplay handles CSS display-mode and iOS navigator.standalone', () => {
  assert.equal(isStandaloneDisplay(true, false), true);
  assert.equal(isStandaloneDisplay(false, true), true);
  assert.equal(isStandaloneDisplay(false, false), false);
  assert.equal(isStandaloneDisplay(false, undefined), false);
});

test('resolveInstallSurfaceState prioritizes installed > native-prompt > platform guide', () => {
  assert.equal(
    resolveInstallSurfaceState({
      isInstalled: true,
      isInstallable: true,
      isIOS: true,
      isAndroid: true,
    }),
    'installed'
  );
  assert.equal(
    resolveInstallSurfaceState({
      isInstalled: false,
      isInstallable: true,
      isIOS: false,
      isAndroid: true,
    }),
    'native-prompt'
  );
  assert.equal(
    resolveInstallSurfaceState({
      isInstalled: false,
      isInstallable: false,
      isIOS: true,
      isAndroid: false,
    }),
    'ios-guide'
  );
  assert.equal(
    resolveInstallSurfaceState({
      isInstalled: false,
      isInstallable: false,
      isIOS: false,
      isAndroid: true,
    }),
    'android-guide'
  );
  assert.equal(
    resolveInstallSurfaceState({
      isInstalled: false,
      isInstallable: false,
      isIOS: false,
      isAndroid: false,
    }),
    'desktop-guide'
  );
});

test('install instructions produce non-empty titles and actionable steps for all states', () => {
  const states = [
    'installed',
    'native-prompt',
    'ios-guide',
    'android-guide',
    'desktop-guide',
  ] as const;

  for (const state of states) {
    assert.ok(getInstallInstructionsTitle(state).length > 0);
    const steps = getInstallInstructionsSteps(state);
    assert.ok(steps.length >= 1);
    assert.ok(steps.every(step => step.trim().length > 0));
  }
});
