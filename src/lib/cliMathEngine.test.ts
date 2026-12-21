import test from 'node:test';
import assert from 'node:assert/strict';
import {
  containsLatexOrMath,
  formatLatexToUnicode,
  isTableDelimiterRow,
  parseTableAlignments,
  parseTableRowCells,
  tryParseTable,
} from './cliMathEngine';

test('formatLatexToUnicode translates Greek, powers, and degree marks cleanly', () => {
  assert.equal(formatLatexToUnicode('\\theta'), 'θ');
  assert.equal(formatLatexToUnicode('$\\theta$'), 'θ');
  assert.equal(formatLatexToUnicode('$90^\\circ - \\theta$'), '90° - θ');
  assert.equal(formatLatexToUnicode('\\alpha^2 + \\beta^2 = \\gamma^2'), 'α² + β² = γ²');
  assert.equal(formatLatexToUnicode('x_0 + x_1 = x_n'), 'x₀ + x₁ = xₙ');
});

test('formatLatexToUnicode handles fractions, roots, and reciprocal identities', () => {
  assert.equal(formatLatexToUnicode('\\frac{kO}{kH} = \\frac{O}{H}'), 'kO / kH = O / H');
  assert.equal(formatLatexToUnicode('\\csc \\theta = \\frac{1}{\\sin \\theta}'), 'csc θ = 1 / sin θ');
  assert.equal(formatLatexToUnicode('\\sqrt{a^2 + b^2}'), '√(a² + b²)');
  assert.equal(formatLatexToUnicode('\\text{Opposite} / \\text{Hypotenuse}'), 'Opposite / Hypotenuse');
});

test('formatLatexToUnicode handles inequalities, arrows, and sets', () => {
  assert.equal(formatLatexToUnicode('k \\le 0 \\text{ or } k \\ge 1'), 'k ≤ 0 or k ≥ 1');
  assert.equal(formatLatexToUnicode('x \\to \\infty'), 'x → ∞');
  assert.equal(formatLatexToUnicode('A \\cap B \\neq \\emptyset'), 'A ∩ B ≠ ∅');
});

test('isTableDelimiterRow and parseTableAlignments parse markdown alignment rules', () => {
  assert.equal(isTableDelimiterRow('| :--- | :---: | ---: |'), true);
  assert.equal(isTableDelimiterRow('| --- | --- |'), true);
  assert.equal(isTableDelimiterRow('Not a table line'), false);

  assert.deepEqual(parseTableAlignments('| :--- | :---: | ---: |'), ['left', 'center', 'right']);
});

test('tryParseTable accurately extracts headers, alignments, and padded rows', () => {
  const lines = [
    '| Function | Right-Triangle Ratio | Reciprocal Identity |',
    '| :--- | :--- | :--- |',
    '| **Sine (\\sin \\theta)** | \\frac{O}{H} | \\csc \\theta = \\frac{1}{\\sin \\theta} |',
    '| **Cosine (\\cos \\theta)** | \\frac{A}{H} | \\sec \\theta = \\frac{1}{\\cos \\theta} |',
    '| **Tangent (\\tan \\theta)** | \\frac{O}{A} | \\cot \\theta = \\frac{1}{\\tan \\theta} |',
    '',
    'Next paragraph',
  ];

  const res = tryParseTable(lines, 0);
  assert.ok(res !== null);
  if (res) {
    assert.equal(res.nextIndex, 5);
    assert.deepEqual(res.table.headers, ['Function', 'Right-Triangle Ratio', 'Reciprocal Identity']);
    assert.equal(res.table.rows.length, 3);
    assert.equal(res.table.rows[0].cells[0], '**Sine (\\sin \\theta)**');
    assert.equal(res.table.rows[0].cells[1], '\\frac{O}{H}');
  }

  assert.equal(containsLatexOrMath('$\\\\theta$ is acute'), true);
  assert.equal(containsLatexOrMath('plain text without symbols'), false);
});
