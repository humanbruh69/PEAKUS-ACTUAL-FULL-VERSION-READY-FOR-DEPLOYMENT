import test from 'node:test';
import assert from 'node:assert/strict';
import {
  latexToUnicodeFallback,
  renderMathHtml,
  parseMarkdownTableLines,
  toSuperscript,
  toSubscript,
} from './cliMarkdown';

test('toSuperscript and toSubscript map digits and operators accurately', () => {
  assert.equal(toSuperscript('3'), '³');
  assert.equal(toSuperscript('-1'), '⁻¹');
  assert.equal(toSubscript('0'), '₀');
  assert.equal(toSubscript('e'), 'ₑ');
  assert.equal(toSubscript('Z'), 'Z'); // unmapped chars preserved
});

test('latexToUnicodeFallback translates scientific formulas to clear unicode', () => {
  const f1 = latexToUnicodeFallback(String.raw`Q \times t = V`);
  assert.match(f1, /Q\s*×\s*t\s*=\s*V/);

  const f2 = latexToUnicodeFallback(String.raw`V = A \cdot (v \cdot t)`);
  assert.match(f2, /V\s*=\s*A\s*·\s*\(v\s*·\s*t\)/);

  const f3 = latexToUnicodeFallback(String.raw`[L^3 \cdot T^{-1}]`);
  assert.match(f3, /\[L³\s*·\s*T⁻¹\]/);

  const f4 = latexToUnicodeFallback(String.raw`\text{m}^3/\text{s}`);
  assert.match(f4, /m³\/s/);

  const f5 = latexToUnicodeFallback(String.raw`\Delta E = mc^2`);
  assert.match(f5, /Δ\s*E\s*=\s*mc²/);
});

test('renderMathHtml produces valid KaTeX HTML output with MathML & HTML nodes', () => {
  const res1 = renderMathHtml(String.raw`Q \times t = V`, false);
  assert.equal(res1.isError, false);
  assert.match(res1.html, /class="katex"/);
  assert.match(res1.html, /<math/);

  const res2 = renderMathHtml(String.raw`V = A \cdot (v \cdot t)`, true);
  assert.equal(res2.isError, false);
  assert.match(res2.html, /class="katex"/);
  assert.match(res2.html, /class="katex-display"/);
});

test('parseMarkdownTableLines parses structured markdown tables with alignment', () => {
  const tableInput = [
    '| Property | Symbol | SI Unit | Formula |',
    '| :--- | :---: | ---: | :---|',
    '| Velocity | $v$ | m/s | $d / t$ |',
    '| Volume Flow | $Q$ | m³/s | $A \\cdot v$ |',
    'Next paragraph after table',
  ];

  const parsed = parseMarkdownTableLines(tableInput);
  assert.notEqual(parsed, null);
  assert.equal(parsed!.consumedLineCount, 4);
  assert.deepEqual(parsed!.table.headers, ['Property', 'Symbol', 'SI Unit', 'Formula']);
  assert.deepEqual(parsed!.table.alignments, ['left', 'center', 'right', 'left']);
  assert.equal(parsed!.table.rows.length, 2);
  assert.equal(parsed!.table.rows[0][0], 'Velocity');
  assert.equal(parsed!.table.rows[1][1], '$Q$');
});

test('parseMarkdownTableLines rejects non-tables cleanly', () => {
  const nonTable = ['Just a normal line', 'Another line'];
  assert.equal(parseMarkdownTableLines(nonTable), null);
});
