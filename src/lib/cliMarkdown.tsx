import React from 'react';
import katex from 'katex';

/**
 * Clean scientific LaTeX to Unicode fallback converter.
 * Used when KaTeX throws on malformed fragments, or to enrich plain scientific notation.
 */
const GREEK_MAP: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  Gamma: 'Γ',
  delta: 'δ',
  Delta: 'Δ',
  epsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  Theta: 'Θ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  Lambda: 'Λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  Xi: 'Ξ',
  pi: 'π',
  Pi: 'Π',
  rho: 'ρ',
  sigma: 'σ',
  Sigma: 'Σ',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  Phi: 'Φ',
  chi: 'χ',
  psi: 'ψ',
  Psi: 'Ψ',
  omega: 'ω',
  Omega: 'Ω',
};

const SYMBOL_MAP: Record<string, string> = {
  times: '×',
  cdot: '·',
  div: '÷',
  pm: '±',
  mp: '∓',
  approx: '≈',
  neq: '≠',
  ne: '≠',
  leq: '≤',
  le: '≤',
  geq: '≥',
  ge: '≥',
  equiv: '≡',
  propto: '∝',
  infty: '∞',
  partial: '∂',
  nabla: '∇',
  int: '∫',
  iint: '∬',
  iiint: '∭',
  oint: '∮',
  sum: '∑',
  prod: '∏',
  sqrt: '√',
  rightarrow: '→',
  to: '→',
  leftarrow: '←',
  leftrightarrow: '↔',
  Rightarrow: '⇒',
  implies: '⇒',
  Leftarrow: '⇐',
  Leftrightarrow: '⇔',
  iff: '⇔',
  deg: '°',
  degree: '°',
  forall: '∀',
  exists: '∃',
  empty: '∅',
  emptyset: '∅',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  subseteq: '⊆',
  cup: '∪',
  cap: '∩',
  wedge: '∧',
  vee: '∨',
  neg: '¬',
};

const SUPERSCRIPTS: Record<string, string> = {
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
};

const SUBSCRIPTS: Record<string, string> = {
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
  o: 'ₒ',
  x: 'ₓ',
};

export function toSuperscript(str: string): string {
  return str
    .split('')
    .map(ch => SUPERSCRIPTS[ch] || ch)
    .join('');
}

export function toSubscript(str: string): string {
  return str
    .split('')
    .map(ch => SUBSCRIPTS[ch] || ch)
    .join('');
}

export function latexToUnicodeFallback(tex: string): string {
  let s = tex.trim();
  // Strip outer $ or $$
  s = s.replace(/^\$\$([\s\S]*)\$\$$/, '$1').replace(/^\$([\s\S]*)\$$/, '$1').trim();

  // \text{...} -> ...
  s = s.replace(/\\text\{([^}]+)\}/g, '$1');
  // \mathrm{...} -> ...
  s = s.replace(/\\mathrm\{([^}]+)\}/g, '$1');
  // \mathbf{...} -> ...
  s = s.replace(/\\mathbf\{([^}]+)\}/g, '$1');
  // \frac{a}{b} -> (a)/(b)
  s = s.replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)');
  // \sqrt{a} -> √(a)
  s = s.replace(/\\sqrt\{([^}]+)\}/g, '√($1)');

  // Greek letters
  s = s.replace(/\\([a-zA-Z]+)/g, (full, name) => {
    if (GREEK_MAP[name]) return GREEK_MAP[name];
    if (SYMBOL_MAP[name]) return SYMBOL_MAP[name];
    return full;
  });

  // Exponents: ^{...} or ^x
  s = s.replace(/\^\{([^}]+)\}/g, (_, exp) => toSuperscript(exp));
  s = s.replace(/\^([0-9+\-n])/g, (_, ch) => toSuperscript(ch));

  // Subscripts: _{...} or _x
  s = s.replace(/_\{([^}]+)\}/g, (_, sub) => toSubscript(sub));
  s = s.replace(/_([0-9+\-a-z])/g, (_, ch) => toSubscript(ch));

  // Remove lone backslashes
  s = s.replace(/\\/g, '');

  return s;
}

/** Render LaTeX math safely into HTML via KaTeX with Unicode fallback */
export function renderMathHtml(rawMath: string, displayMode: boolean): { html: string; isError: boolean } {
  const clean = rawMath.trim();
  try {
    const html = katex.renderToString(clean, {
      displayMode,
      throwOnError: false,
      output: 'htmlAndMathml',
      strict: false,
    });
    return { html, isError: false };
  } catch {
    const fallback = latexToUnicodeFallback(clean);
    return {
      html: `<span class="cli-math-fallback">${escapeHtml(fallback)}</span>`,
      isError: true,
    };
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface MarkdownTableData {
  headers: string[];
  alignments: ('left' | 'center' | 'right')[];
  rows: string[][];
}

/** Detect if lines form a valid Markdown table */
export function parseMarkdownTableLines(lines: string[]): {
  table: MarkdownTableData;
  consumedLineCount: number;
} | null {
  if (lines.length < 2) return null;

  const headerLine = lines[0].trim();
  const sepLine = lines[1].trim();

  // Header must contain '|' and not be a code block
  if (!headerLine.includes('|') || !sepLine.includes('|')) return null;

  // Delimiter line must be dashes, colons, pipes, and whitespace only
  const sepContent = sepLine.replace(/^\|/, '').replace(/\|$/, '');
  const sepCols = sepContent.split('|').map(c => c.trim());
  if (sepCols.length === 0) return null;

  const isValidSep = sepCols.every(c => /^:?-+:?$/.test(c));
  if (!isValidSep) return null;

  const alignments: ('left' | 'center' | 'right')[] = sepCols.map(c => {
    const leftColon = c.startsWith(':');
    const rightColon = c.endsWith(':');
    if (leftColon && rightColon) return 'center';
    if (rightColon) return 'right';
    return 'left';
  });

  const splitCells = (line: string): string[] => {
    let raw = line.trim();
    if (raw.startsWith('|')) raw = raw.slice(1);
    if (raw.endsWith('|')) raw = raw.slice(0, -1);
    return raw.split('|').map(c => c.trim());
  };

  const headers = splitCells(headerLine);
  if (headers.length === 0) return null;

  const rows: string[][] = [];
  let idx = 2;
  while (idx < lines.length) {
    const rowLine = lines[idx].trim();
    if (!rowLine.includes('|') || !rowLine) break;
    const cells = splitCells(rowLine);
    // Pad or trim to match column count
    while (cells.length < headers.length) cells.push('');
    rows.push(cells.slice(0, headers.length));
    idx++;
  }

  return {
    table: {
      headers,
      alignments,
      rows,
    },
    consumedLineCount: idx,
  };
}

/**
 * Tokenize and render inline markdown, including inline LaTeX ($...$),
 * bold (**...**), italic (*...* or _..._), inline code (`...`), links ([...](...)),
 * and scientific unicode symbols.
 */
export function renderInlineCliMarkdown(text: string): React.ReactNode[] {
  if (!text) return [];

  // Match:
  // 1. Math: $...$ (non-greedy, not spanning multiple lines)
  // 2. Code: `...`
  // 3. Bold: **...**
  // 4. Italic: *...* or _..._
  // 5. Links: [label](url)
  const pattern =
    /(\$\$[\s\S]+?\$\$|\$(?:\\\$|[^\$\n])+\$|`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|_[^_\n]+_|\[[^\]]+\]\(https?:\/\/[^)]+\))/g;

  const tokens = text.split(pattern);

  return tokens.map((tok, i) => {
    if (!tok) return null;

    // Display math if placed inline: $$...$$
    if (tok.startsWith('$$') && tok.endsWith('$$') && tok.length >= 4) {
      const math = tok.slice(2, -2);
      const { html } = renderMathHtml(math, true);
      return (
        <span
          key={i}
          className="cli-math-block inline-display"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }

    // Inline math: $...$
    if (tok.startsWith('$') && tok.endsWith('$') && tok.length >= 2) {
      const math = tok.slice(1, -1);
      const { html } = renderMathHtml(math, false);
      return (
        <span
          key={i}
          className="cli-math-inline"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }

    // Inline code: `...`
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length >= 2) {
      return (
        <code key={i} className="cli-inline-code">
          {tok.slice(1, -1)}
        </code>
      );
    }

    // Bold: **...**
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length >= 4) {
      return (
        <strong key={i} className="cli-md-strong">
          {renderInlineCliMarkdown(tok.slice(2, -2))}
        </strong>
      );
    }

    // Italic: *...*
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length >= 2) {
      return (
        <em key={i} className="cli-md-em">
          {renderInlineCliMarkdown(tok.slice(1, -1))}
        </em>
      );
    }

    // Italic: _..._
    if (tok.startsWith('_') && tok.endsWith('_') && tok.length >= 2) {
      return (
        <em key={i} className="cli-md-em">
          {renderInlineCliMarkdown(tok.slice(1, -1))}
        </em>
      );
    }

    // Links: [label](url)
    const linkMatch = tok.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (linkMatch) {
      return (
        <a
          key={i}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="cli-md-link"
        >
          {linkMatch[1]}
        </a>
      );
    }

    // Plain text: Apply superscript/subscript and scientific unicode touches if present
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

/**
 * Render structured markdown block segments:
 * - Standalone display math ($$ ... $$)
 * - Markdown tables (| ... |)
 * - Numbered lists (1. 2. 3.)
 * - Bullet lists (- or *)
 * - Headings (#, ##, ###)
 * - Blockquotes (>)
 * - Paragraphs with inline math, unicodes, and scientific formatting
 */
export function renderCliMarkdownText(text: string): React.ReactNode {
  if (!text) return null;

  // First handle multi-line display math blocks:
  // Split on $$ ... $$
  const displayMathRegex = /\$\$([\s\S]*?)\$\$/g;
  const sections: { type: 'text' | 'display_math'; content: string }[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = displayMathRegex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      sections.push({ type: 'text', content: text.slice(lastIdx, match.index) });
    }
    sections.push({ type: 'display_math', content: match[1].trim() });
    lastIdx = displayMathRegex.lastIndex;
  }
  if (lastIdx < text.length) {
    sections.push({ type: 'text', content: text.slice(lastIdx) });
  }

  return (
    <div className="cli-md-text">
      {sections.map((sec, sIdx) => {
        if (sec.type === 'display_math') {
          const { html } = renderMathHtml(sec.content, true);
          return (
            <div key={`math-${sIdx}`} className="cli-math-block-wrap">
              <div
                className="cli-math-block"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            </div>
          );
        }

        // Process text lines (handling tables, lists, quotes, headings, paragraphs)
        const lines = sec.content.split('\n');
        const elements: React.ReactNode[] = [];
        let lineIdx = 0;

        while (lineIdx < lines.length) {
          const line = lines[lineIdx];

          // 1. Check for Markdown Table starting here
          const tableParsed = parseMarkdownTableLines(lines.slice(lineIdx));
          if (tableParsed) {
            const { table, consumedLineCount } = tableParsed;
            elements.push(
              <div key={`tbl-${sIdx}-${lineIdx}`} className="cli-table-wrap">
                <table className="cli-table">
                  <thead>
                    <tr>
                      {table.headers.map((h, hIdx) => (
                        <th
                          key={hIdx}
                          style={{ textAlign: table.alignments[hIdx] || 'left' }}
                        >
                          {renderInlineCliMarkdown(h)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            style={{ textAlign: table.alignments[cIdx] || 'left' }}
                          >
                            {renderInlineCliMarkdown(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
            lineIdx += consumedLineCount;
            continue;
          }

          // 2. Headings (#, ##, ###)
          const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
          if (headingMatch) {
            elements.push(
              <div
                key={`h-${sIdx}-${lineIdx}`}
                className={`cli-md-h cli-md-h${headingMatch[1].length}`}
              >
                {renderInlineCliMarkdown(headingMatch[2])}
              </div>
            );
            lineIdx++;
            continue;
          }

          // 3. Numbered list item (e.g. "1. Volumetric Flow Rate")
          const numMatch = line.match(/^(\s*)(\d+)\.\s+(.+)$/);
          if (numMatch) {
            elements.push(
              <div key={`ol-${sIdx}-${lineIdx}`} className="cli-md-ol-item">
                <span className="cli-md-num" aria-hidden="true">
                  {numMatch[2]}.
                </span>
                <span className="cli-md-ol-content">
                  {renderInlineCliMarkdown(numMatch[3])}
                </span>
              </div>
            );
            lineIdx++;
            continue;
          }

          // 4. Bullet list item (e.g. "- item" or "* item")
          const bulletMatch = line.match(/^\s*[-*]\s+(.+)$/);
          if (bulletMatch) {
            elements.push(
              <div key={`li-${sIdx}-${lineIdx}`} className="cli-md-li">
                <span className="cli-md-bullet" aria-hidden="true">
                  ·
                </span>
                <span>{renderInlineCliMarkdown(bulletMatch[1])}</span>
              </div>
            );
            lineIdx++;
            continue;
          }

          // 5. Blockquote
          const quoteMatch = line.match(/^>\s?(.*)$/);
          if (quoteMatch) {
            elements.push(
              <div key={`q-${sIdx}-${lineIdx}`} className="cli-md-quote">
                {renderInlineCliMarkdown(quoteMatch[1])}
              </div>
            );
            lineIdx++;
            continue;
          }

          // 6. Empty spacer line
          if (!line.trim()) {
            elements.push(
              <div key={`sp-${sIdx}-${lineIdx}`} className="cli-md-spacer" />
            );
            lineIdx++;
            continue;
          }

          // 7. Regular paragraph
          elements.push(
            <div key={`p-${sIdx}-${lineIdx}`} className="cli-md-p">
              {renderInlineCliMarkdown(line)}
            </div>
          );
          lineIdx++;
        }

        return <React.Fragment key={`sec-${sIdx}`}>{elements}</React.Fragment>;
      })}
    </div>
  );
}
