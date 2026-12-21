import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXTERNAL_SOUNDSCAPES,
  MYNOISE_CREDIT,
  filterExternalSoundscapes,
} from './externalSoundscapes';

test('EXTERNAL_SOUNDSCAPES exposes valid HTTPS myNoise.net generator URLs including Our Server & focus tracks', () => {
  assert.ok(EXTERNAL_SOUNDSCAPES.length >= 14);
  const ids = new Set<string>();

  for (const item of EXTERNAL_SOUNDSCAPES) {
    assert.ok(item.id.length > 0);
    assert.equal(ids.has(item.id), false, `Duplicate soundscape id: ${item.id}`);
    ids.add(item.id);

    assert.ok(item.peakusName.trim().length > 0);
    assert.ok(item.originalTitle.trim().length > 0);
    assert.ok(item.description.trim().length > 0);
    assert.ok(item.url.startsWith('https://mynoise.net/NoiseMachines/'));
  }

  const ourServer = EXTERNAL_SOUNDSCAPES.find(s => s.id === 'our-server');
  assert.ok(ourServer);
  assert.equal(ourServer.peakusName, 'Our Server');
  assert.equal(
    ourServer.url,
    'https://mynoise.net/NoiseMachines/dataCenterNoiseGenerator.php'
  );
  assert.ok(ourServer.description.includes('where your information are stored'));
});

test('MYNOISE_CREDIT includes clear attribution to myNoise.net and Stéphane Pigeon', () => {
  assert.equal(MYNOISE_CREDIT.provider, 'myNoise.net');
  assert.ok(MYNOISE_CREDIT.creator.includes('Stéphane Pigeon'));
  assert.equal(MYNOISE_CREDIT.homeUrl, 'https://mynoise.net/');
});

test('filterExternalSoundscapes returns all or category-matched soundscapes cleanly', () => {
  const all = filterExternalSoundscapes('all');
  assert.equal(all.length, EXTERNAL_SOUNDSCAPES.length);

  const focus = filterExternalSoundscapes('focus');
  assert.ok(focus.length >= 7);
  assert.ok(focus.every(item => item.category === 'focus'));

  const nature = filterExternalSoundscapes('nature');
  assert.ok(nature.length >= 3);
  assert.ok(nature.every(item => item.category === 'nature'));

  const cozy = filterExternalSoundscapes('cozy');
  assert.ok(cozy.length >= 3);
  assert.ok(cozy.every(item => item.category === 'cozy'));
});
