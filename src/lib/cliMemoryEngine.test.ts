import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMemorySystemInstructionBlock,
  formatMemoryPromptLine,
  normalizeFirestoreMemoryDoc,
  normalizeMemoryCategory,
  normalizeTimestampValue,
  sanitizeMemoryContent,
  searchCliMemories,
  sortMemoriesByUpdatedDesc,
  type CliMemoryItem,
} from './cliMemoryEngine';

function makeMemory(overrides: Partial<CliMemoryItem> & { id: string }): CliMemoryItem {
  const updatedAtMs = overrides.updatedAtMs ?? 1_700_000_000_000;
  const createdAtMs = overrides.createdAtMs ?? updatedAtMs;
  return {
    id: overrides.id,
    content: overrides.content ?? `Memory ${overrides.id}`,
    category: overrides.category ?? 'fact',
    createdAtMs,
    updatedAtMs,
    createdAtIso: new Date(createdAtMs).toISOString(),
    updatedAtIso: new Date(updatedAtMs).toISOString(),
  };
}

test('normalizeMemoryCategory and sanitizeMemoryContent sanitize untrusted inputs safely', () => {
  assert.equal(normalizeMemoryCategory('study'), 'study');
  assert.equal(normalizeMemoryCategory('PREFERENCE'), 'preference');
  assert.equal(normalizeMemoryCategory('work'), 'project');
  assert.equal(normalizeMemoryCategory('random-unknown'), 'fact');

  const dirty = '  Hello\u0000\u0007\r\nWorld  ';
  assert.equal(sanitizeMemoryContent(dirty), 'Hello\nWorld');
  assert.equal(sanitizeMemoryContent('a'.repeat(2000)).length, 1500);
});

test('normalizeFirestoreMemoryDoc handles Firestore Timestamp-like and ISO timestamp formats', () => {
  const docA = normalizeFirestoreMemoryDoc('mem-1', {
    content: 'Prefers 45-minute deep work blocks',
    category: 'preference',
    createdAt: { toMillis: () => 1_700_000_100_000 },
    updatedAt: { toMillis: () => 1_700_000_200_000 },
  });
  assert.ok(docA);
  assert.equal(docA.id, 'mem-1');
  assert.equal(docA.category, 'preference');
  assert.equal(docA.createdAtMs, 1_700_000_100_000);
  assert.equal(docA.updatedAtMs, 1_700_000_200_000);

  const isoParsed = normalizeTimestampValue('2026-12-01T10:30:00.000Z');
  assert.equal(isoParsed.iso, '2026-12-01T10:30:00.000Z');

  assert.equal(normalizeFirestoreMemoryDoc('mem-empty', { content: '   ', category: 'fact' }), null);
});

test('searchCliMemories matches case-insensitive content & category and returns all when query empty', () => {
  const list: CliMemoryItem[] = [
    makeMemory({ id: 'm1', category: 'study', content: 'Fluid Mechanics midterm on Friday', updatedAtMs: 1000 }),
    makeMemory({ id: 'm2', category: 'preference', content: 'Prefers dark cafe rain ambience', updatedAtMs: 3000 }),
    makeMemory({ id: 'm3', category: 'project', content: 'Building Peakus CLI cloud memory', updatedAtMs: 2000 }),
  ];

  const all = searchCliMemories(list, '   ');
  assert.deepEqual(
    all.map(m => m.id),
    ['m2', 'm3', 'm1']
  );

  const byContent = searchCliMemories(list, 'FLUID');
  assert.deepEqual(byContent.map(m => m.id), ['m1']);

  const byCategory = searchCliMemories(list, 'preference');
  assert.deepEqual(byCategory.map(m => m.id), ['m2']);

  const multiToken = searchCliMemories(list, 'peakus memory');
  assert.deepEqual(multiToken.map(m => m.id), ['m3']);
});

test('buildMemorySystemInstructionBlock caps at 75 most recent memories and formats [id] (category): content', () => {
  const many: CliMemoryItem[] = [];
  for (let i = 1; i <= 90; i++) {
    many.push(
      makeMemory({
        id: `mem-${i}`,
        category: i % 2 === 0 ? 'study' : 'fact',
        content: `Fact line\nnumber ${i}`,
        updatedAtMs: i * 1000,
      })
    );
  }

  const sorted = sortMemoriesByUpdatedDesc(many);
  assert.equal(sorted[0].id, 'mem-90');
  assert.equal(formatMemoryPromptLine(many[0]), '[mem-1] (fact): Fact line number 1');

  const block = buildMemorySystemInstructionBlock(many, 75);
  assert.match(block, /showing 75 most recently updated/i);
  assert.match(block, /replaceId/i);
  assert.match(block, /\[mem-90\] \(study\): Fact line number 90/);
  assert.match(block, /\[mem-16\] \(study\): Fact line number 16/);
  assert.doesNotMatch(block, /\[mem-15\]/);

  const emptyBlock = buildMemorySystemInstructionBlock([]);
  assert.match(emptyBlock, /0 stored yet/i);
});
