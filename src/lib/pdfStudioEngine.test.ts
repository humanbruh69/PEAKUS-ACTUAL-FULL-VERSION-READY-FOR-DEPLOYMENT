import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendPointWithMinDistance,
  buildEditedPdfFilename,
  clampFloatingPosition,
  clampPdfPage,
  clampPdfZoom,
  computeFitWidthZoom,
  extractTextIntersectingRect,
  formatPdfBytes,
  hexToRgb01,
  isPointNearAnnotation,
  loadPdfStudioProgress,
  normalizedPointToPdfPoint,
  normalizedRectToPdfRect,
  savePdfStudioProgress,
  searchPdfPagesText,
  truncateHighlightForStudyBot,
  updateDocReadingProgress,
} from './pdfStudioEngine';

test('clampPdfZoom and clampPdfPage enforce valid reader bounds', () => {
  assert.equal(clampPdfZoom(0.1), 0.5);
  assert.equal(clampPdfZoom(4.0), 2.5);
  assert.equal(clampPdfZoom(1.256), 1.26);
  assert.equal(clampPdfZoom(Number.NaN), 1);

  assert.equal(clampPdfPage(0, 12), 1);
  assert.equal(clampPdfPage(99, 12), 12);
  assert.equal(clampPdfPage(4.8, 12), 4);
});

test('reading progress store persists pageNumber, zoom, and nightReader in storage', () => {
  const bag = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => bag.get(k) ?? null,
    setItem: (k: string, v: string) => {
      bag.set(k, v);
    },
  };

  let store = loadPdfStudioProgress(mockStorage);
  assert.equal(store.activeDocId, null);

  store = updateDocReadingProgress(
    store,
    'doc-bio-101',
    { pageNumber: 7, zoom: 1.5, nightReader: true },
    20,
    1700000000000
  );
  savePdfStudioProgress(store, mockStorage);

  const reloaded = loadPdfStudioProgress(mockStorage);
  assert.equal(reloaded.activeDocId, 'doc-bio-101');
  assert.deepEqual(reloaded.docs['doc-bio-101'], {
    pageNumber: 7,
    zoom: 1.5,
    nightReader: true,
    updatedAt: 1700000000000,
  });
});

test('normalizedRectToPdfRect and normalizedPointToPdfPoint invert Y axis for pdf-lib', () => {
  const rect = normalizedRectToPdfRect({ x: 0.1, y: 0.2, width: 0.5, height: 0.1 }, 600, 800);
  assert.equal(Math.round(rect.x), 60);
  assert.equal(Math.round(rect.y), 560);
  assert.equal(Math.round(rect.width), 300);
  assert.equal(Math.round(rect.height), 80);

  const pt = normalizedPointToPdfPoint({ x: 0.25, y: 0.25 }, 600, 800);
  assert.equal(pt.x, 150);
  assert.equal(pt.y, 600);
});

test('extractTextIntersectingRect joins covered PDF spans in reading order', () => {
  const spans = [
    { str: 'Mitochondria', rect: { x: 0.1, y: 0.2, width: 0.15, height: 0.03 } },
    { str: 'generate', rect: { x: 0.26, y: 0.2, width: 0.12, height: 0.03 } },
    { str: 'ATP.', rect: { x: 0.39, y: 0.2, width: 0.07, height: 0.03 } },
    { str: 'Unrelated footer', rect: { x: 0.1, y: 0.9, width: 0.3, height: 0.03 } },
  ];
  const text = extractTextIntersectingRect(spans, {
    x: 0.08,
    y: 0.18,
    width: 0.4,
    height: 0.07,
  });
  assert.equal(text, 'Mitochondria generate ATP.');
});

test('isPointNearAnnotation detects highlight, text, and freehand stroke hits', () => {
  assert.equal(
    isPointNearAnnotation(
      {
        id: 'h1',
        type: 'highlight',
        page: 1,
        rect: { x: 0.2, y: 0.3, width: 0.2, height: 0.04 },
        color: '#facc15',
      },
      0.25,
      0.32
    ),
    true
  );
  assert.equal(
    isPointNearAnnotation(
      {
        id: 'd1',
        type: 'draw',
        page: 1,
        points: [
          { x: 0.5, y: 0.5 },
          { x: 0.55, y: 0.52 },
        ],
        color: '#38bdf8',
        strokeWidth: 3,
      },
      0.51,
      0.51
    ),
    true
  );
  assert.equal(
    isPointNearAnnotation(
      {
        id: 'd1',
        type: 'draw',
        page: 1,
        points: [{ x: 0.5, y: 0.5 }],
        color: '#38bdf8',
        strokeWidth: 3,
      },
      0.1,
      0.1
    ),
    false
  );
});

test('formatting helpers produce clean RGB, byte sizes, filenames, and bounded excerpts', () => {
  const rgb = hexToRgb01('#38bdf8');
  assert.ok(Math.abs(rgb.r - 56 / 255) < 0.001);
  assert.equal(formatPdfBytes(2 * 1024 * 1024), '2.0 MB');
  assert.equal(buildEditedPdfFilename('lecture-04.pdf'), 'lecture-04-annotated.pdf');
  assert.equal(truncateHighlightForStudyBot('  hello   world  ', 100), 'hello world');
});

test('computeFitWidthZoom adapts PDFs cleanly to mobile and desktop containers', () => {
  assert.equal(computeFitWidthZoom(370, 595, 24), 0.58);
  assert.equal(computeFitWidthZoom(1000, 595, 48), 1.6);
  assert.equal(computeFitWidthZoom(120, 595, 20), 0.5); // clamped to PDF_MIN_ZOOM
});

test('clampFloatingPosition keeps floating Study Bot controls inside mobile and desktop viewports', () => {
  assert.deepEqual(clampFloatingPosition(-40, 5, 160, 44, 390, 844, 12), { x: 12, y: 12 });
  assert.deepEqual(clampFloatingPosition(340, 830, 160, 44, 390, 844, 12), { x: 218, y: 788 });
});

test('appendPointWithMinDistance filters micro-jitter while preserving significant pen strokes', () => {
  let pts = appendPointWithMinDistance([], { x: 0.2, y: 0.2 });
  pts = appendPointWithMinDistance(pts, { x: 0.2005, y: 0.2005 });
  assert.equal(pts.length, 1);
  pts = appendPointWithMinDistance(pts, { x: 0.25, y: 0.22 });
  assert.equal(pts.length, 2);
});

test('searchPdfPagesText counts matches across pages and generates clean context snippets', () => {
  const matches = searchPdfPagesText(
    [
      { page: 1, text: 'Mitochondria generate ATP via oxidative phosphorylation. ATP fuels cells.' },
      { page: 2, text: 'Chloroplasts drive photosynthesis in plants.' },
    ],
    'ATP'
  );
  assert.equal(matches.length, 1);
  assert.equal(matches[0].page, 1);
  assert.equal(matches[0].matchCount, 2);
  assert.ok(matches[0].snippet.includes('ATP'));
});

