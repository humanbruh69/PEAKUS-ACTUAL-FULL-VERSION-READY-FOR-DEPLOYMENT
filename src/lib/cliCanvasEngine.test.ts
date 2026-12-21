import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCanvasSystemInstructionBlock,
  buildSandboxedCanvasHtml,
  clampCanvasZoom,
  createDefaultCanvasState,
  extractSvgExportDimensions,
  normalizeCanvasFormat,
  patchCanvasContent,
  sanitizeCanvasDownloadName,
  sanitizeCanvasState,
  sanitizeCanvasSvg,
} from './cliCanvasEngine';

test('normalizeCanvasFormat & clampCanvasZoom sanitize bounds cleanly', () => {
  assert.equal(normalizeCanvasFormat('SVG'), 'svg');
  assert.equal(normalizeCanvasFormat('html'), 'html');
  assert.equal(normalizeCanvasFormat('md'), 'markdown');
  assert.equal(normalizeCanvasFormat('unknown'), 'svg');

  assert.equal(clampCanvasZoom(0.1), 0.4);
  assert.equal(clampCanvasZoom(4.2), 2.5);
  assert.equal(clampCanvasZoom(1.25), 1.25);
  assert.equal(clampCanvasZoom(Number.NaN), 1);
});

test('sanitizeCanvasSvg strips dangerous scripts/events and ensures responsive viewBox', () => {
  const dirty = `<svg width="640" height="480" onload="alert(1)"><script>fetch('x')</script><foreignObject><div>bad</div></foreignObject><circle cx="320" cy="240" r="80" onclick="steal()" fill="#2563eb"/></svg>`;
  const res = sanitizeCanvasSvg(dirty);
  assert.equal(res.error, undefined);
  assert.equal(res.viewBox, '0 0 640 480');
  assert.ok(!res.svg.includes('<script'));
  assert.ok(!res.svg.includes('onload'));
  assert.ok(!res.svg.includes('onclick'));
  assert.ok(!res.svg.includes('foreignObject'));
  assert.ok(res.svg.includes('viewBox="0 0 640 480"'));
  assert.ok(res.svg.includes('preserveAspectRatio="xMidYMid meet"'));
  assert.deepEqual(extractSvgExportDimensions(res.svg), { width: 640, height: 480 });
});

test('sanitizeCanvasSvg rejects empty or non-svg strings cleanly', () => {
  assert.ok(sanitizeCanvasSvg('').error);
  assert.ok(sanitizeCanvasSvg('<div>not an svg</div>').error);
});

test('buildSandboxedCanvasHtml wraps fragments onto light paper canvas cleanly', () => {
  const html = buildSandboxedCanvasHtml('<canvas id="plot"></canvas><script>console.log(1)</script>', 'Sine Wave');
  assert.ok(html.includes('<!DOCTYPE html>'));
  assert.ok(html.includes('<title>Sine Wave</title>'));
  assert.ok(html.includes('background: #ffffff'));
  assert.ok(html.includes('<canvas id="plot"></canvas>'));
});

test('patchCanvasContent replaces exact matches and returns actionable errors on misses', () => {
  const emptyErr = patchCanvasContent('', 'a', 'b');
  assert.equal(emptyErr.ok, false);

  const missErr = patchCanvasContent('<svg><text>alpha</text></svg>', 'beta', 'gamma');
  assert.equal(missErr.ok, false);

  const hit = patchCanvasContent('<svg><text>alpha</text></svg>', 'alpha', 'theta = 45 deg');
  assert.equal(hit.ok, true);
  if (hit.ok) {
    assert.equal(hit.nextContent, '<svg><text>theta = 45 deg</text></svg>');
  }
});

test('sanitizeCanvasState & sanitizeCanvasDownloadName enforce clean defaults', () => {
  const def = createDefaultCanvasState();
  assert.equal(def.isOpen, false);
  assert.equal(def.format, 'svg');

  const clean = sanitizeCanvasState({
    isOpen: true,
    title: '  Unit Circle & Trig Identities  ',
    format: 'html',
    content: '<svg></svg>',
    zoom: 9,
  });
  assert.equal(clean.isOpen, true);
  assert.equal(clean.title, 'Unit Circle & Trig Identities');
  assert.equal(clean.format, 'html');
  assert.equal(clean.zoom, 2.5);
  assert.equal(sanitizeCanvasDownloadName(clean.title, 'png'), 'unit-circle-trig-identities.png');
});

test('buildCanvasSystemInstructionBlock bans ASCII diagrams and teaches SVG/HTML canvas rules', () => {
  const prompt = buildCanvasSystemInstructionBlock();
  assert.ok(prompt.includes('NEVER draw geometry'));
  assert.ok(prompt.includes('ASCII art'));
  assert.ok(prompt.includes('write_canvas'));
  assert.ok(prompt.includes('viewBox'));
  assert.ok(prompt.includes('read_canvas'));
  assert.ok(prompt.includes('patch_canvas'));
});
