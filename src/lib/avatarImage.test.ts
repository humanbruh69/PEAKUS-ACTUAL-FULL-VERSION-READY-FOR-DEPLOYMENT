import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCenterSquareCrop } from './avatarImage';

test('computeCenterSquareCrop centers wide, tall, and square images cleanly', () => {
  assert.deepEqual(computeCenterSquareCrop(1920, 1080), {
    sx: 420,
    sy: 0,
    size: 1080,
  });
  assert.deepEqual(computeCenterSquareCrop(600, 1000), {
    sx: 0,
    sy: 200,
    size: 600,
  });
  assert.deepEqual(computeCenterSquareCrop(512, 512), {
    sx: 0,
    sy: 0,
    size: 512,
  });
});
