export type CliCanvasFormat = 'svg' | 'html' | 'markdown';

export interface CliCanvasState {
  isOpen: boolean;
  title: string;
  format: CliCanvasFormat;
  content: string;
  zoom: number;
  updatedAt: number;
}

export interface CliCanvasEvent {
  action: 'written' | 'patched';
  title: string;
  format: CliCanvasFormat;
}

export const CLI_CANVAS_STORAGE_KEY = 'peakus.cli.canvas.v1';
export const MIN_CANVAS_ZOOM = 0.4;
export const MAX_CANVAS_ZOOM = 2.5;
export const DEFAULT_CANVAS_ZOOM = 1;
export const MAX_CANVAS_TITLE_LEN = 120;
export const MAX_CANVAS_CONTENT_LEN = 120000;

export function normalizeCanvasFormat(raw: unknown): CliCanvasFormat {
  if (typeof raw !== 'string') return 'svg';
  const lowered = raw.trim().toLowerCase();
  if (lowered === 'html' || lowered === 'htm') return 'html';
  if (lowered === 'markdown' || lowered === 'md') return 'markdown';
  return 'svg';
}

export function clampCanvasZoom(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_CANVAS_ZOOM;
  const clamped = Math.min(MAX_CANVAS_ZOOM, Math.max(MIN_CANVAS_ZOOM, raw));
  return Math.round(clamped * 100) / 100;
}

export function createDefaultCanvasState(): CliCanvasState {
  return {
    isOpen: false,
    title: 'Untitled Diagram',
    format: 'svg',
    content: '',
    zoom: DEFAULT_CANVAS_ZOOM,
    updatedAt: 0,
  };
}

export function sanitizeCanvasState(raw: unknown): CliCanvasState {
  if (!raw || typeof raw !== 'object') return createDefaultCanvasState();
  const obj = raw as Record<string, unknown>;
  const content =
    typeof obj.content === 'string' ? obj.content.slice(0, MAX_CANVAS_CONTENT_LEN) : '';
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim().slice(0, MAX_CANVAS_TITLE_LEN)
      : 'Untitled Diagram';
  return {
    isOpen: Boolean(obj.isOpen),
    title,
    format: normalizeCanvasFormat(obj.format),
    content,
    zoom: clampCanvasZoom(obj.zoom),
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0,
  };
}

export function loadCliCanvasState(): CliCanvasState {
  try {
    const raw = localStorage.getItem(CLI_CANVAS_STORAGE_KEY);
    if (!raw) return createDefaultCanvasState();
    return sanitizeCanvasState(JSON.parse(raw));
  } catch {
    return createDefaultCanvasState();
  }
}

export function saveCliCanvasState(state: CliCanvasState): CliCanvasState {
  const clean = sanitizeCanvasState(state);
  try {
    localStorage.setItem(CLI_CANVAS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
  return clean;
}

export function sanitizeCanvasSvg(rawSvg: string): {
  svg: string;
  viewBox: string | null;
  error?: string;
} {
  const trimmed = (rawSvg || '').trim();
  if (!trimmed) {
    return { svg: '', viewBox: null, error: 'SVG content is empty.' };
  }

  const svgStart = trimmed.search(/<svg\b/i);
  const svgEnd = trimmed.search(/<\/svg\s*>/i);
  if (svgStart === -1 || svgEnd === -1 || svgEnd < svgStart) {
    return {
      svg: '',
      viewBox: null,
      error: 'Expected a valid <svg>...</svg> root element.',
    };
  }

  let extracted = trimmed.slice(svgStart, svgEnd + trimmed.slice(svgEnd).indexOf('>') + 1);

  // Strip dangerous script/foreignObject/iframe/object tags and inline event handlers
  extracted = extracted
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script\b[^>]*\/\s*>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/<(?:iframe|object|embed)\b[\s\S]*?(?:<\/(?:iframe|object|embed)\s*>|\/>)/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href|src)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '$1="#"');

  const openTagMatch = extracted.match(/^<svg\b([^>]*)>/i);
  if (!openTagMatch) {
    return { svg: '', viewBox: null, error: 'Malformed <svg> opening tag.' };
  }

  let attrs = openTagMatch[1] || '';
  if (!/\bxmlns\s*=/i.test(attrs)) {
    attrs += ' xmlns="http://www.w3.org/2000/svg"';
  }

  const vbMatch = attrs.match(/\bviewBox\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
  let viewBox = vbMatch ? (vbMatch[1] || vbMatch[2] || '').trim() : null;

  if (!viewBox) {
    const wMatch = attrs.match(/\bwidth\s*=\s*(?:"(\d+(?:\.\d+)?)(?:px)?"|'(\d+(?:\.\d+)?)(?:px)?')/i);
    const hMatch = attrs.match(/\bheight\s*=\s*(?:"(\d+(?:\.\d+)?)(?:px)?"|'(\d+(?:\.\d+)?)(?:px)?')/i);
    const w = wMatch ? Number(wMatch[1] || wMatch[2]) : 800;
    const h = hMatch ? Number(hMatch[1] || hMatch[2]) : 520;
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      viewBox = `0 0 ${w} ${h}`;
      attrs += ` viewBox="${viewBox}"`;
    }
  }

  // Force responsive scaling inside the paper viewport while preserving aspect ratio
  attrs = attrs
    .replace(/\s+\bwidth\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    .replace(/\s+\bheight\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    .replace(/\s+\bpreserveAspectRatio\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
  attrs += ' preserveAspectRatio="xMidYMid meet"';

  const body = extracted.slice(openTagMatch[0].length);
  return {
    svg: `<svg${attrs}>${body}`,
    viewBox,
  };
}

export function extractSvgExportDimensions(svgText: string): { width: number; height: number } {
  const vbMatch = svgText.match(/\bviewBox\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
  if (vbMatch) {
    const parts = (vbMatch[1] || vbMatch[2] || '')
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3]) && parts[2] > 0 && parts[3] > 0) {
      return { width: parts[2], height: parts[3] };
    }
  }
  return { width: 900, height: 600 };
}

export function buildSandboxedCanvasHtml(rawHtml: string, title = 'Peakus Canvas'): string {
  const trimmed = (rawHtml || '').trim();
  if (!trimmed) {
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;background:#ffffff;color:#0f172a;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;}</style></head><body><p style="color:#64748b;font-size:14px;">Empty HTML canvas</p></body></html>';
  }

  const baseResetStyle = `<style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: -apple-system, BlinkMacSystemFont, 'Plus Jakarta Sans', 'Segoe UI', sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    body {
      padding: 16px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-start;
      min-height: 100vh;
    }
    svg, canvas { max-width: 100%; height: auto; }
  </style>`;

  if (/<html[\s>]/i.test(trimmed)) {
    if (/<head[\s>]/i.test(trimmed)) {
      return trimmed.replace(/<head([^>]*)>/i, `<head$1><meta charset="utf-8">${baseResetStyle}`);
    }
    return trimmed.replace(/<html([^>]*)>/i, `<html$1><head><meta charset="utf-8">${baseResetStyle}</head>`);
  }

  const safeTitle = title.replace(/[<>&"]/g, '');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  ${baseResetStyle}
</head>
<body>
${trimmed}
</body>
</html>`;
}

export function patchCanvasContent(
  currentContent: string,
  searchText: string,
  replaceText: string
): { ok: true; nextContent: string; replacements: number } | { ok: false; error: string } {
  if (!currentContent) {
    return {
      ok: false,
      error: 'Canvas is currently empty. Call write_canvas first to create a diagram.',
    };
  }
  if (!searchText) {
    return {
      ok: false,
      error: 'searchText cannot be empty when patching the canvas.',
    };
  }
  const firstIdx = currentContent.indexOf(searchText);
  if (firstIdx === -1) {
    return {
      ok: false,
      error: 'searchText was not found in the current canvas. Call read_canvas first to inspect exact text.',
    };
  }
  const nextContent =
    currentContent.slice(0, firstIdx) +
    replaceText +
    currentContent.slice(firstIdx + searchText.length);
  return { ok: true, nextContent, replacements: 1 };
}

export function sanitizeCanvasDownloadName(title: string, ext: string): string {
  const slug = (title || 'peakus-canvas')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'peakus-canvas'}.${ext}`;
}

export function buildCanvasSystemInstructionBlock(): string {
  return [
    '[Visual Canvas Workspace Rules]',
    'You have a live collapsible Canvas panel next to the chat for math, geometry, plotted graphs, and science diagrams via `write_canvas`, `patch_canvas`, and `read_canvas`.',
    '- NEVER draw geometry figures, graphs, physics/chemistry/biology diagrams, circuits, or charts using ASCII art in chat. Always call `write_canvas` instead, and keep your chat message focused on explaining the concepts and steps.',
    '- Math in Chat: Use clean universal Unicode math symbols (`θ`, `°`, `×`, `·`, `±`, `²`, `³`, `√`, `π`, `≈`, `≠`, `≤`, `≥`, `→`, `½`) and clean fractions/arithmetic (`kO / kH = O / H`) so explanations read effortlessly without raw TeX backslash noise.',
    '- Use `format: "svg"` for geometry figures, angle/congruence markings, free-body physics diagrams, circuits, biology diagrams, and chemistry lab setups: always include an explicit `viewBox` (e.g. `viewBox="0 0 800 520"`), generous outer padding (>= 48 units on every side so text labels never clip at edges), high-contrast strokes/labels for a clean white paper background (`#ffffff` background, `#0f172a` ink, crisp semantic accents like `#2563eb`, `#dc2626`, `#059669`), and non-overlapping label offsets (`text-anchor`, `dominant-baseline`).',
    '- Use `format: "html"` for coordinate graphs, calculus curves, phase diagrams, plotted equations, and interactive math/physics visuals: write self-contained HTML/CSS with an inline vanilla `<script>` that computes exact pixel coordinates mathematically onto an `<svg>` or `<canvas>` grid (no external CDN dependencies).',
    '- Use `format: "markdown"` for clean study sheets, derivation summaries, or formula reference tables when requested on Canvas.',
    '- Use `read_canvas` to inspect the active canvas and `patch_canvas` to make surgical label, coordinate, or equation fixes without regenerating the whole diagram.',
  ].join('\n');
}
