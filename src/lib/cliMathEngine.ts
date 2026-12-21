/**
 * Pure math, Unicode symbol, and table rendering engine for Peakus CLI.
 * Translates LaTeX math and raw TeX symbols into crisp universal Unicode,
 * and parses markdown tables and math blocks for clean mobile & desktop display.
 */

export interface ParsedTableRow {
  cells: string[];
}

export interface ParsedTableBlock {
  headers: string[];
  alignments: ('left' | 'center' | 'right')[];
  rows: ParsedTableRow[];
}

const GREEK_MAP: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  vartheta: 'ϑ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  varpi: 'ϖ',
  rho: 'ρ',
  varrho: 'ϱ',
  sigma: 'σ',
  varsigma: 'ς',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  varphi: 'ϕ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Xi: 'Ξ',
  Pi: 'Π',
  Sigma: 'Σ',
  Upsilon: 'Υ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
};

const SYMBOL_MAP: Record<string, string> = {
  circ: '°',
  degree: '°',
  angle: '∠',
  times: '×',
  cdot: '·',
  div: '÷',
  pm: '±',
  mp: '∓',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  ne: '≠',
  neq: '≠',
  approx: '≈',
  equiv: '≡',
  sim: '∼',
  simeq: '≃',
  cong: '≅',
  propto: '∝',
  infty: '∞',
  partial: '∂',
  nabla: '∇',
  sum: '∑',
  prod: '∏',
  int: '∫',
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  Rightarrow: '⇒',
  Leftarrow: '⇐',
  iff: '⇔',
  Leftrightarrow: '⇔',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  subseteq: '⊆',
  cup: '∪',
  cap: '∩',
  emptyset: '∅',
  forall: '∀',
  exists: '∃',
  sqrt: '√',
  triangle: '△',
  perp: '⊥',
  parallel: '∥',
};

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  n: 'ⁿ',
  i: 'ⁱ',
  x: 'ˣ',
  y: 'ʸ',
};

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  '=': '₌',
  '(': '₍',
  ')': '₎',
  a: 'ₐ',
  e: 'ₑ',
  h: 'ₕ',
  i: 'ᵢ',
  j: 'ⱼ',
  k: 'ₖ',
  l: 'ₗ',
  m: 'ₘ',
  n: 'ₙ',
  o: 'ₒ',
  p: 'ₚ',
  r: 'ᵣ',
  s: 'ₛ',
  t: 'ₜ',
  u: 'ᵤ',
  v: 'ᵥ',
  x: 'ₓ',
};

/**
 * Formats a raw LaTeX or TeX snippet into clean, readable Unicode math text.
 * Example: "\\theta" -> "θ"
 * Example: "90^\\circ - \\theta" -> "90° - θ"
 * Example: "\\frac{kO}{kH} = \\frac{O}{H}" -> "kO / kH = O / H"
 */
export function formatLatexToUnicode(rawTex: string): string {
  if (!rawTex) return '';
  let text = rawTex.trim();

  // Strip standard outer math delimiters if passed
  if (text.startsWith('$$') && text.endsWith('$$') && text.length >= 4) {
    text = text.slice(2, -2).trim();
  } else if (text.startsWith('$') && text.endsWith('$') && text.length >= 2) {
    text = text.slice(1, -1).trim();
  } else if (text.startsWith('\\(') && text.endsWith('\\)') && text.length >= 4) {
    text = text.slice(2, -2).trim();
  } else if (text.startsWith('\\[') && text.endsWith('\\]') && text.length >= 4) {
    text = text.slice(2, -2).trim();
  }

  // Handle standard LaTeX text wrappers: \text{foo}, \mathrm{foo}, \mathbf{foo}
  text = text.replace(/\\(?:text|mathrm|mathbf|mathit|textnormal|operatorname)\{([^{}]+)\}/g, '$1');

  // Handle fractions \frac{num}{denom} or \dfrac{num}{denom}
  text = text.replace(/\\(?:d)?frac\{([^{}]+)\}\{([^{}]+)\}/g, (_match, num, denom) => {
    const cleanNum = formatLatexToUnicode(num).trim();
    const cleanDenom = formatLatexToUnicode(denom).trim();
    return `${cleanNum} / ${cleanDenom}`;
  });

  // Handle roots \sqrt{x}
  text = text.replace(/\\sqrt\{([^{}]+)\}/g, (_match, inner) => {
    return `√(${formatLatexToUnicode(inner).trim()})`;
  });

  // Handle degree shortcuts: ^\circ or ^{\circ}
  text = text.replace(/\^\{?\\circ\}?/g, '°');

  // Replace Greek letters
  text = text.replace(/\\([a-zA-Z]+)/g, (fullMatch, cmd) => {
    if (Object.prototype.hasOwnProperty.call(GREEK_MAP, cmd)) {
      return GREEK_MAP[cmd];
    }
    if (Object.prototype.hasOwnProperty.call(SYMBOL_MAP, cmd)) {
      return SYMBOL_MAP[cmd];
    }
    // Remove backslash from trigonometric and math functions: \sin -> sin, \cos -> cos, \tan -> tan
    if (/^(sin|cos|tan|csc|sec|cot|arcsin|arccos|arctan|sinh|cosh|tanh|ln|log|exp|lim|max|min|det)$/i.test(cmd)) {
      return cmd;
    }
    return fullMatch;
  });

  // Convert superscripts: x^2 -> x², x^{3} -> x³, x^n -> xⁿ
  text = text.replace(/\^\{?([0-9a-zA-Z+-])\}?/g, (fullMatch, ch) => {
    return SUPERSCRIPT_MAP[ch] || fullMatch;
  });

  // Convert subscripts: x_0 -> x₀, x_{1} -> x₁, x_i -> xᵢ
  text = text.replace(/_\{?([0-9a-zA-Z+-])\}?/g, (fullMatch, ch) => {
    return SUBSCRIPT_MAP[ch] || fullMatch;
  });

  // Clean residual backslashes before punctuation or whitespace
  text = text.replace(/\\([,;:! ])/g, '$1');
  text = text.replace(/\\{/g, '{').replace(/\\}/g, '}');

  // Collapse consecutive whitespace
  text = text.replace(/[ \t]{2,}/g, ' ').trim();

  return text;
}

/**
 * Checks whether a line of text represents a Markdown table delimiter row, e.g.
 * | :--- | :---: | ---: |
 */
export function isTableDelimiterRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') && !trimmed.includes('|')) return false;
  const parts = trimmed.split('|').filter(p => p.trim() !== '');
  if (parts.length === 0) return false;
  return parts.every(p => /^:?-+:?$/.test(p.trim()));
}

/**
 * Parses cell alignments from a delimiter row.
 */
export function parseTableAlignments(delimiterLine: string): ('left' | 'center' | 'right')[] {
  const parts = delimiterLine
    .trim()
    .split('|')
    .map(p => p.trim())
    .filter(p => p !== '');
  return parts.map(p => {
    const leftColon = p.startsWith(':');
    const rightColon = p.endsWith(':');
    if (leftColon && rightColon) return 'center';
    if (rightColon) return 'right';
    return 'left';
  });
}

/**
 * Parses cells from a standard table row string.
 * Example: "| Sine | Opposite / Hypotenuse |" -> ["Sine", "Opposite / Hypotenuse"]
 */
export function parseTableRowCells(line: string): string[] {
  const trimmed = line.trim();
  const rawParts = trimmed.split('|');
  // If first character was '|', shift off the leading empty item
  if (trimmed.startsWith('|')) rawParts.shift();
  // If last character was '|', pop the trailing empty item
  if (trimmed.endsWith('|')) rawParts.pop();
  return rawParts.map(p => p.trim());
}

/**
 * Attempts to parse consecutive lines starting at `startIndex` into a markdown table.
 * Returns the parsed table and the next line index if successful, or null if not a table.
 */
export function tryParseTable(
  lines: string[],
  startIndex: number
): { table: ParsedTableBlock; nextIndex: number } | null {
  if (startIndex + 1 >= lines.length) return null;
  const headerLine = lines[startIndex].trim();
  const delimiterLine = lines[startIndex + 1].trim();

  if (!headerLine.includes('|') || !isTableDelimiterRow(delimiterLine)) {
    return null;
  }

  const headers = parseTableRowCells(headerLine);
  if (headers.length === 0) return null;

  const alignments = parseTableAlignments(delimiterLine);
  const rows: ParsedTableRow[] = [];
  let curr = startIndex + 2;

  while (curr < lines.length) {
    const line = lines[curr].trim();
    if (!line || !line.includes('|')) break;
    if (isTableDelimiterRow(line)) {
      curr++;
      continue;
    }
    const cells = parseTableRowCells(line);
    // Pad cells if fewer than headers, or keep up to headers length
    while (cells.length < headers.length) cells.push('');
    rows.push({ cells });
    curr++;
  }

  return {
    table: { headers, alignments, rows },
    nextIndex: curr,
  };
}

/**
 * Evaluates whether a multi-line string contains math blocks (`$$...$$` or `\[...\]`)
 * or LaTeX expressions (`$\theta$`, `\frac`, etc.) that should be sanitized into Unicode.
 */
export function containsLatexOrMath(text: string): boolean {
  if (!text) return false;
  return (
    /\$\$[\s\S]+?\$\$/.test(text) ||
    /\\\[[\s\S]+?\\\]/.test(text) ||
    /\$[^$\n]+\$/.test(text) ||
    /\\[a-zA-Z]+(?:\{[^}]*\})?/.test(text)
  );
}
