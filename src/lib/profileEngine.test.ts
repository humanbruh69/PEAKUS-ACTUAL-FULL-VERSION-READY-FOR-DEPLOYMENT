import test from 'node:test';
import assert from 'node:assert/strict';
import type { Session } from '../types';
import {
  computeProfileStats,
  getTierVisualStyle,
  sanitizeAvatarEmoji,
  sanitizeAvatarPhotoUrl,
  sanitizeBio,
} from './profileEngine';

function makeFocusSession(hours: number, opts: { hardcore?: boolean; daysAgo?: number } = {}): Session {
  const end = Date.now() - (opts.daysAgo || 0) * 86400000;
  const ms = Math.round(hours * 3600000);
  return {
    id: `s_${Math.random().toString(36).slice(2)}`,
    kind: 'focus',
    phase: 'focus',
    start: end - ms,
    end,
    ms,
    completed: true,
    hardcore: !!opts.hardcore,
    taskId: null,
    title: 'Focus',
  };
}

test('sanitizeBio, sanitizeAvatarEmoji, and sanitizeAvatarPhotoUrl enforce strict bounds', () => {
  const longBio = '  hello   world  ' + 'x'.repeat(200);
  const clean = sanitizeBio(longBio);
  assert.equal(clean.length, 160);
  assert.ok(clean.startsWith('hello world'));
  assert.equal(sanitizeAvatarEmoji('  🔥  '), '🔥');
  assert.equal(sanitizeAvatarEmoji(''), '');

  const validWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
  assert.equal(sanitizeAvatarPhotoUrl(validWebp), validWebp);
  assert.equal(
    sanitizeAvatarPhotoUrl('https://lh3.googleusercontent.com/a/photo=s96-c'),
    'https://lh3.googleusercontent.com/a/photo=s96-c'
  );
  assert.equal(sanitizeAvatarPhotoUrl('data:image/svg+xml;base64,PHN2Zz4='), '');
  assert.equal(sanitizeAvatarPhotoUrl('http://insecure.example.com/a.jpg'), '');
  assert.equal(sanitizeAvatarPhotoUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeAvatarPhotoUrl('data:image/webp;base64,' + 'A'.repeat(50000)), '');
});

test('computeProfileStats computes hours, hardcore %, streak, and monotonic highestLevel', () => {
  const sessions: Session[] = [
    makeFocusSession(2, { hardcore: true, daysAgo: 0 }),
    makeFocusSession(2, { hardcore: false, daysAgo: 0 }),
  ];

  const stats = computeProfileStats(sessions, 5, 25, 42);
  assert.equal(stats.rawFocusHours, 4);
  assert.equal(stats.hardcorePercent, 50);
  assert.equal(stats.streakDays, 5);
  assert.equal(stats.sessionsCount, 2);
  assert.ok(stats.level >= 1);
  assert.equal(stats.highestLevel, 42);
  assert.equal(stats.highestTier.name, 'Blaze');
});

test('getTierVisualStyle returns consistent tier gradients and colors', () => {
  const legendStyle = getTierVisualStyle('legend');
  assert.ok(legendStyle.ringGradient.includes('linear-gradient'));
  assert.ok(legendStyle.badgeText.length > 0);
});
