import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MAX_CANVAS_ZOOM,
  MIN_CANVAS_ZOOM,
  buildSandboxedCanvasHtml,
  clampCanvasZoom,
  extractSvgExportDimensions,
  sanitizeCanvasDownloadName,
  sanitizeCanvasSvg,
  type CliCanvasFormat,
  type CliCanvasState,
} from '../lib/cliCanvasEngine';
import { formatLatexToUnicode, tryParseTable } from '../lib/cliMathEngine';

interface CliCanvasPanelProps {
  canvas: CliCanvasState;
  animationsDisabled?: boolean;
  onChangeZoom: (nextZoom: number) => void;
  onClose: () => void;
  onLoadSample?: (sample: { title: string; format: CliCanvasFormat; content: string }) => void;
  onToast: (msg: string, type?: 'err' | '') => void;
}

const SAMPLE_SVG_TRIANGLE = `<svg viewBox="0 0 760 480" xmlns="http://www.w3.org/2000/svg">
  <rect width="760" height="480" fill="#ffffff"/>
  <defs>
    <pattern id="grid30" width="30" height="30" patternUnits="userSpaceOnUse">
      <path d="M 30 0 L 0 0 0 30" fill="none" stroke="#f1f5f9" stroke-width="1"/>
    </pattern>
  </defs>
  <rect x="48" y="48" width="664" height="384" fill="url(#grid30)" stroke="#e2e8f0" stroke-width="1.5" rx="8"/>
  <text x="380" y="84" text-anchor="middle" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="18" font-weight="700" fill="#0f172a">3-4-5 Right Triangle &amp; Altitude Projection</text>
  <polygon points="150,360 550,360 550,140" fill="rgba(37,99,235,0.08)" stroke="#1e293b" stroke-width="3" stroke-linejoin="round"/>
  <rect x="526" y="336" width="24" height="24" fill="none" stroke="#1e293b" stroke-width="2"/>
  <line x1="550" y1="360" x2="454.8" y2="192.4" stroke="#dc2626" stroke-width="2.2" stroke-dasharray="6 4"/>
  <path d="M 205 360 A 55 55 0 0 0 198 333" fill="none" stroke="#2563eb" stroke-width="2.5"/>
  <text x="220" y="346" font-family="Georgia, serif" font-style="italic" font-size="18" fill="#2563eb">θ</text>
  <circle cx="150" cy="360" r="5" fill="#0f172a"/>
  <circle cx="550" cy="360" r="5" fill="#0f172a"/>
  <circle cx="550" cy="140" r="5" fill="#0f172a"/>
  <text x="134" y="382" text-anchor="end" font-family="system-ui, sans-serif" font-size="15" font-weight="700" fill="#0f172a">A</text>
  <text x="568" y="382" text-anchor="start" font-family="system-ui, sans-serif" font-size="15" font-weight="700" fill="#0f172a">C (90°)</text>
  <text x="568" y="138" text-anchor="start" font-family="system-ui, sans-serif" font-size="15" font-weight="700" fill="#0f172a">B</text>
  <text x="350" y="390" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="15" font-weight="600" fill="#0f172a">b = 4</text>
  <text x="598" y="254" text-anchor="start" font-family="IBM Plex Mono, monospace" font-size="15" font-weight="600" fill="#0f172a">a = 3</text>
  <text x="326" y="226" text-anchor="end" font-family="IBM Plex Mono, monospace" font-size="15" font-weight="600" fill="#2563eb">c = 5</text>
  <text x="504" y="294" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="13" font-weight="600" fill="#dc2626">h = 2.4</text>
</svg>`;

const SAMPLE_HTML_PLOT = `<div style="width:100%;max-width:720px;font-family:system-ui,sans-serif;color:#0f172a;">
  <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;">
    <h3 style="margin:0;font-size:16px;font-weight:700;">y = sin(x) with Tangent at x = π/4</h3>
    <span style="font-size:12px;color:#475569;font-family:monospace;">f'(π/4) = √2/2 ≈ 0.707</span>
  </div>
  <svg id="plot" viewBox="0 0 720 420" style="width:100%;height:auto;border:1px solid #e2e8f0;border-radius:8px;background:#ffffff;"></svg>
</div>
<script>
(() => {
  const svg = document.getElementById('plot');
  const W = 720, H = 420, pad = 54;
  const xMin = -Math.PI, xMax = 2 * Math.PI, yMin = -1.6, yMax = 1.6;
  const px = x => pad + ((x - xMin) / (xMax - xMin)) * (W - 2 * pad);
  const py = y => H - pad - ((y - yMin) / (yMax - yMin)) * (H - 2 * pad);
  const el = (tag, attrs, text) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
    if (text != null) node.textContent = text;
    svg.appendChild(node);
  };
  for (let gx = -3; gx <= 6; gx += 1) {
    const vx = px(gx);
    el('line', { x1: vx, y1: pad, x2: vx, y2: H - pad, stroke: '#f1f5f9', 'stroke-width': 1 });
  }
  for (let gy = -1.5; gy <= 1.5; gy += 0.5) {
    const vy = py(gy);
    el('line', { x1: pad, y1: vy, x2: W - pad, y2: vy, stroke: '#f1f5f9', 'stroke-width': 1 });
    el('text', { x: pad - 10, y: vy + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#64748b' }, gy.toFixed(1));
  }
  el('line', { x1: pad, y1: py(0), x2: W - pad, y2: py(0), stroke: '#94a3b8', 'stroke-width': 1.5 });
  el('line', { x1: px(0), y1: pad, x2: px(0), y2: H - pad, stroke: '#94a3b8', 'stroke-width': 1.5 });
  let d = '';
  for (let i = 0; i <= 240; i++) {
    const x = xMin + (i / 240) * (xMax - xMin);
    const y = Math.sin(x);
    d += (i === 0 ? 'M' : 'L') + px(x).toFixed(2) + ' ' + py(y).toFixed(2) + ' ';
  }
  el('path', { d, fill: 'none', stroke: '#2563eb', 'stroke-width': 3 });
  const x0 = Math.PI / 4, y0 = Math.sin(x0), m = Math.cos(x0);
  const tx1 = x0 - 1.4, tx2 = x0 + 1.4;
  el('line', {
    x1: px(tx1), y1: py(y0 + m * (tx1 - x0)),
    x2: px(tx2), y2: py(y0 + m * (tx2 - x0)),
    stroke: '#dc2626', 'stroke-width': 2.2, 'stroke-dasharray': '6 4'
  });
  el('circle', { cx: px(x0), cy: py(y0), r: 5.5, fill: '#dc2626', stroke: '#ffffff', 'stroke-width': 2 });
  el('text', { x: px(x0) + 12, y: py(y0) - 12, 'font-size': 12, 'font-weight': 700, fill: '#dc2626' }, '(π/4, √2/2)');
})();
</script>`;

function formatCanvasBadgeLabel(fmt: CliCanvasFormat): string {
  if (fmt === 'html') return 'Interactive HTML';
  if (fmt === 'markdown') return 'Study Sheet';
  return 'SVG Diagram';
}

function renderInlinePaperMd(text: string): React.ReactNode[] {
  const tokens = text.split(
    /(\$\$[^\n$]+?\$\$|\$[^$\n]+\$|\\\([^\n]+?\\\)|\`[^\`]+\`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\(https?:\/\/[^)]+\))/g
  );
  return tokens.map((tok, i) => {
    if (!tok) return null;
    if (tok.startsWith('$$') && tok.endsWith('$$') && tok.length >= 4) {
      return (
        <span key={i} className="cli-canvas-md-math-inline" title={tok}>
          {formatLatexToUnicode(tok)}
        </span>
      );
    }
    if (
      (tok.startsWith('$') && tok.endsWith('$') && tok.length >= 2) ||
      (tok.startsWith('\\(') && tok.endsWith('\\)') && tok.length >= 4)
    ) {
      return (
        <span key={i} className="cli-canvas-md-math-inline" title={tok}>
          {formatLatexToUnicode(tok)}
        </span>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length >= 2) {
      return (
        <code key={i} className="cli-canvas-md-code">
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length >= 4) {
      return <strong key={i}>{formatLatexToUnicode(tok.slice(2, -2))}</strong>;
    }
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length >= 2 && !tok.startsWith('**')) {
      return <em key={i}>{formatLatexToUnicode(tok.slice(1, -1))}</em>;
    }
    const linkMatch = tok.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (linkMatch) {
      return (
        <a key={i} href={linkMatch[2]} target="_blank" rel="noopener noreferrer" className="cli-canvas-md-link">
          {linkMatch[1]}
        </a>
      );
    }
    return <React.Fragment key={i}>{formatLatexToUnicode(tok)}</React.Fragment>;
  });
}

function renderPaperMarkdown(markdown: string): React.ReactNode {
  const lines = (markdown || '').replace(/\r\n/g, '\n').split('\n');
  const nodes: React.ReactNode[] = [];
  let inCode = false;
  let codeLang = '';
  let codeBuf: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith('```')) {
      if (!inCode) {
        inCode = true;
        codeLang = line.trim().slice(3).trim();
        codeBuf = [];
      } else {
        nodes.push(
          <pre key={`code-${i}`} className="cli-canvas-md-pre">
            {codeLang ? <span className="cli-canvas-md-pre-lang">{codeLang}</span> : null}
            <code>{codeBuf.join('\n')}</code>
          </pre>
        );
        inCode = false;
        codeLang = '';
        codeBuf = [];
      }
      i++;
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      i++;
      continue;
    }

    // Markdown Table check
    const tableResult = tryParseTable(lines, i);
    if (tableResult) {
      const { table, nextIndex } = tableResult;
      nodes.push(
        <div key={`table-${i}`} className="cli-canvas-md-table-wrap">
          <table className="cli-canvas-md-table">
            <thead>
              <tr>
                {table.headers.map((h, hIdx) => (
                  <th key={hIdx} style={{ textAlign: table.alignments[hIdx] || 'left' }}>
                    {renderInlinePaperMd(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, rIdx) => (
                <tr key={rIdx} className={rIdx % 2 === 1 ? 'is-alt' : ''}>
                  {row.cells.map((cell, cIdx) => (
                    <td key={cIdx} style={{ textAlign: table.alignments[cIdx] || 'left' }}>
                      {renderInlinePaperMd(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      i = nextIndex;
      continue;
    }

    // Horizontal Rule
    if (/^[-*_]{3,}\s*$/.test(line.trim())) {
      nodes.push(<hr key={`hr-${i}`} className="cli-canvas-md-hr" />);
      i++;
      continue;
    }

    // Display math
    const trimmed = line.trim();
    if (trimmed.startsWith('$$')) {
      if (trimmed.endsWith('$$') && trimmed.length > 2) {
        nodes.push(
          <div key={`math-${i}`} className="cli-canvas-md-math-block">
            {formatLatexToUnicode(trimmed)}
          </div>
        );
        i++;
        continue;
      }
      const mathLines: string[] = [line];
      let j = i + 1;
      while (j < lines.length) {
        mathLines.push(lines[j]);
        if (lines[j].includes('$$')) {
          j++;
          break;
        }
        j++;
      }
      nodes.push(
        <div key={`math-${i}`} className="cli-canvas-md-math-block">
          {formatLatexToUnicode(mathLines.join(' '))}
        </div>
      );
      i = j;
      continue;
    }

    const hMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      nodes.push(
        <div key={`h-${i}`} className={`cli-canvas-md-h is-h${level}`}>
          {renderInlinePaperMd(hMatch[2])}
        </div>
      );
      i++;
      continue;
    }

    const ulMatch = line.match(/^\s*[-*]\s+(.+)$/);
    if (ulMatch) {
      nodes.push(
        <div key={`ul-${i}`} className="cli-canvas-md-li">
          <span className="cli-canvas-md-dot" aria-hidden="true">•</span>
          <span>{renderInlinePaperMd(ulMatch[1])}</span>
        </div>
      );
      i++;
      continue;
    }

    const olMatch = line.match(/^\s*(\d+\.)\s+(.+)$/);
    if (olMatch) {
      nodes.push(
        <div key={`ol-${i}`} className="cli-canvas-md-li">
          <span className="cli-canvas-md-num">{olMatch[1]}</span>
          <span>{renderInlinePaperMd(olMatch[2])}</span>
        </div>
      );
      i++;
      continue;
    }

    const quoteMatch = line.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      nodes.push(
        <blockquote key={`quote-${i}`} className="cli-canvas-md-quote">
          {renderInlinePaperMd(quoteMatch[1])}
        </blockquote>
      );
      i++;
      continue;
    }

    if (!line.trim()) {
      nodes.push(<div key={`gap-${i}`} className="cli-canvas-md-gap" />);
      i++;
      continue;
    }

    nodes.push(
      <p key={`p-${i}`} className="cli-canvas-md-p">
        {renderInlinePaperMd(line)}
      </p>
    );
    i++;
  }

  if (inCode && codeBuf.length > 0) {
    nodes.push(
      <pre key="code-tail" className="cli-canvas-md-pre">
        <code>{codeBuf.join('\n')}</code>
      </pre>
    );
  }

  return <div className="cli-canvas-md-doc">{nodes}</div>;
}

export const CliCanvasPanel: React.FC<CliCanvasPanelProps> = ({
  canvas,
  animationsDisabled = false,
  onChangeZoom,
  onClose,
  onLoadSample,
  onToast,
}) => {
  const [showSource, setShowSource] = useState(false);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [copiedSource, setCopiedSource] = useState(false);
  const downloadWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!downloadMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (downloadWrapRef.current && !downloadWrapRef.current.contains(e.target as Node)) {
        setDownloadMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [downloadMenuOpen]);

  // Reset source view when new visual content arrives so visual diagram is always primary
  useEffect(() => {
    setShowSource(false);
  }, [canvas.updatedAt]);

  const sanitizedSvgResult = useMemo(() => {
    if (canvas.format !== 'svg' || !canvas.content.trim()) return null;
    return sanitizeCanvasSvg(canvas.content);
  }, [canvas.content, canvas.format]);

  const sandboxedHtml = useMemo(() => {
    if (canvas.format !== 'html' || !canvas.content.trim()) return '';
    return buildSandboxedCanvasHtml(canvas.content, canvas.title);
  }, [canvas.content, canvas.format, canvas.title]);

  const hasContent = canvas.content.trim().length > 0;
  const zoomPct = Math.round(canvas.zoom * 100);

  const triggerDownloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadSvg = () => {
    setDownloadMenuOpen(false);
    if (!sanitizedSvgResult?.svg) {
      onToast('No valid SVG diagram to export.', 'err');
      return;
    }
    const blob = new Blob([sanitizedSvgResult.svg], { type: 'image/svg+xml;charset=utf-8' });
    triggerDownloadBlob(blob, sanitizeCanvasDownloadName(canvas.title, 'svg'));
    onToast('Downloaded SVG diagram.');
  };

  const handleDownloadPng = async () => {
    setDownloadMenuOpen(false);
    if (!sanitizedSvgResult?.svg) {
      onToast('PNG export works for SVG diagrams.', 'err');
      return;
    }
    try {
      const dims = extractSvgExportDimensions(sanitizedSvgResult.svg);
      const scale = 2;
      const svgBlob = new Blob([sanitizedSvgResult.svg], { type: 'image/svg+xml;charset=utf-8' });
      const svgUrl = URL.createObjectURL(svgBlob);
      await new Promise<void>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          try {
            const c = document.createElement('canvas');
            c.width = Math.max(320, Math.round(dims.width * scale));
            c.height = Math.max(240, Math.round(dims.height * scale));
            const ctx = c.getContext('2d');
            if (!ctx) throw new Error('Canvas 2D context unavailable.');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, c.width, c.height);
            ctx.drawImage(img, 0, 0, c.width, c.height);
            c.toBlob(pngBlob => {
              if (!pngBlob) {
                reject(new Error('Failed to encode PNG image.'));
                return;
              }
              triggerDownloadBlob(pngBlob, sanitizeCanvasDownloadName(canvas.title, 'png'));
              onToast('Downloaded 2× PNG image.');
              resolve();
            }, 'image/png');
          } catch (err) {
            reject(err);
          } finally {
            URL.revokeObjectURL(svgUrl);
          }
        };
        img.onerror = () => {
          URL.revokeObjectURL(svgUrl);
          reject(new Error('Could not rasterize SVG to PNG.'));
        };
        img.src = svgUrl;
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PNG export failed.', 'err');
    }
  };

  const handleDownloadRawSource = () => {
    setDownloadMenuOpen(false);
    if (!hasContent) return;
    if (canvas.format === 'html') {
      const blob = new Blob([sandboxedHtml], { type: 'text/html;charset=utf-8' });
      triggerDownloadBlob(blob, sanitizeCanvasDownloadName(canvas.title, 'html'));
      onToast('Downloaded interactive HTML diagram.');
    } else if (canvas.format === 'markdown') {
      const blob = new Blob([canvas.content], { type: 'text/markdown;charset=utf-8' });
      triggerDownloadBlob(blob, sanitizeCanvasDownloadName(canvas.title, 'md'));
      onToast('Downloaded Markdown study sheet.');
    } else {
      handleDownloadSvg();
    }
  };

  const handleCopySource = async () => {
    if (!hasContent) return;
    try {
      await navigator.clipboard.writeText(canvas.content);
      setCopiedSource(true);
      setTimeout(() => setCopiedSource(false), 1500);
    } catch {
      onToast('Clipboard permission denied.', 'err');
    }
  };

  return (
    <aside
      data-testid="cliCanvasPanel"
      aria-label="Visual Canvas workspace"
      className={`cli-canvas-pane ${animationsDisabled ? 'no-anim' : ''}`}
    >
      {/* Document Title Bar */}
      <div className="cli-canvas-head">
        <div className="cli-canvas-title-wrap">
          <span className="cli-canvas-title" title={canvas.title}>
            {canvas.title}
          </span>
          <span className="cli-canvas-meta">
            {formatCanvasBadgeLabel(canvas.format)}
            {canvas.updatedAt > 0 ? ` · ${zoomPct}%` : ''}
          </span>
        </div>

        <div className="cli-canvas-controls">
          <div className="cli-canvas-zoom-group" role="group" aria-label="Canvas zoom controls">
            <button
              type="button"
              data-testid="cliCanvasZoomOutBtn"
              className="cli-code-btn"
              aria-label="Zoom out canvas"
              disabled={!hasContent || showSource || canvas.zoom <= MIN_CANVAS_ZOOM}
              onClick={() => onChangeZoom(clampCanvasZoom(canvas.zoom - 0.15))}
            >
              −
            </button>
            <button
              type="button"
              data-testid="cliCanvasZoomFitBtn"
              className="cli-code-btn"
              aria-label="Fit canvas to frame"
              disabled={!hasContent || showSource}
              onClick={() => onChangeZoom(1)}
            >
              Fit
            </button>
            <button
              type="button"
              data-testid="cliCanvasZoomInBtn"
              className="cli-code-btn"
              aria-label="Zoom in canvas"
              disabled={!hasContent || showSource || canvas.zoom >= MAX_CANVAS_ZOOM}
              onClick={() => onChangeZoom(clampCanvasZoom(canvas.zoom + 0.15))}
            >
              +
            </button>
          </div>

          <div className="cli-canvas-dl-wrap" ref={downloadWrapRef}>
            <button
              type="button"
              data-testid="cliCanvasDownloadBtn"
              className="cli-code-btn"
              disabled={!hasContent}
              aria-haspopup={canvas.format === 'svg' ? 'menu' : undefined}
              aria-expanded={canvas.format === 'svg' ? downloadMenuOpen : undefined}
              onClick={() => {
                if (canvas.format === 'svg') {
                  setDownloadMenuOpen(v => !v);
                } else {
                  handleDownloadRawSource();
                }
              }}
            >
              Download SVG/PNG
            </button>
            {downloadMenuOpen && canvas.format === 'svg' && (
              <div className="cli-canvas-dl-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  data-testid="cliCanvasDownloadSvgItem"
                  className="cli-canvas-dl-item"
                  onClick={handleDownloadSvg}
                >
                  Download SVG (.svg)
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="cliCanvasDownloadPngItem"
                  className="cli-canvas-dl-item"
                  onClick={handleDownloadPng}
                >
                  Download PNG (.png)
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="cliCanvasSourceToggle"
            className={`cli-code-btn ${showSource ? 'is-saved' : ''}`}
            disabled={!hasContent}
            aria-pressed={showSource}
            onClick={() => setShowSource(v => !v)}
          >
            {showSource ? 'Diagram' : 'Source'}
          </button>

          <button
            type="button"
            data-testid="cliCanvasCloseBtn"
            className="cli-ghost-btn"
            aria-label="Collapse Visual Canvas"
            title="Collapse Canvas"
            onClick={onClose}
          >
            Collapse
          </button>
        </div>
      </div>

      {/* Visual-First White Paper Viewport */}
      <div className="cli-canvas-stage">
        {!hasContent ? (
          <div className="cli-canvas-paper is-empty" data-testid="cliCanvasPaper">
            <div className="cli-canvas-empty-inner">
              <div className="cli-canvas-empty-title">Visual Math &amp; Science Canvas</div>
              <p className="cli-canvas-empty-copy">
                Ask the assistant for a geometry figure, free-body diagram, circuit, plotted calculus graph, or formula sheet—it renders directly onto this paper card without ASCII clutter.
              </p>
              {onLoadSample && (
                <div className="cli-canvas-sample-row">
                  <button
                    type="button"
                    data-testid="cliCanvasSampleSvgBtn"
                    className="cli-canvas-sample-btn"
                    onClick={() =>
                      onLoadSample({
                        title: '3-4-5 Right Triangle & Altitude',
                        format: 'svg',
                        content: SAMPLE_SVG_TRIANGLE,
                      })
                    }
                  >
                    Preview Geometry (SVG)
                  </button>
                  <button
                    type="button"
                    data-testid="cliCanvasSampleHtmlBtn"
                    className="cli-canvas-sample-btn"
                    onClick={() =>
                      onLoadSample({
                        title: 'y = sin(x) & Tangent Line',
                        format: 'html',
                        content: SAMPLE_HTML_PLOT,
                      })
                    }
                  >
                    Preview Plotted Graph (HTML)
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : showSource ? (
          <div className="cli-canvas-source-card" data-testid="cliCanvasSourceView">
            <div className="cli-canvas-source-head">
              <span>{canvas.format} source ({canvas.content.length.toLocaleString()} chars)</span>
              <button
                type="button"
                className={`cli-code-btn ${copiedSource ? 'is-copied' : ''}`}
                onClick={handleCopySource}
              >
                {copiedSource ? '✓ Copied' : 'Copy Source'}
              </button>
            </div>
            <pre className="cli-canvas-source-pre">
              <code>{canvas.content}</code>
            </pre>
          </div>
        ) : (
          <div className="cli-canvas-paper-scroll">
            <div
              className={`cli-canvas-paper is-${canvas.format}`}
              data-testid="cliCanvasPaper"
              style={
                canvas.format === 'svg'
                  ? { width: `${Math.round(canvas.zoom * 100)}%`, minWidth: '100%' }
                  : undefined
              }
            >
              {canvas.format === 'svg' ? (
                sanitizedSvgResult?.error ? (
                  <div className="cli-canvas-parse-err">{sanitizedSvgResult.error}</div>
                ) : (
                  <div
                    className="cli-canvas-svg-host"
                    data-testid="cliCanvasSvgRender"
                    dangerouslySetInnerHTML={{ __html: sanitizedSvgResult?.svg || '' }}
                  />
                )
              ) : canvas.format === 'html' ? (
                <div
                  className="cli-canvas-iframe-wrap"
                  style={{
                    transform: canvas.zoom !== 1 ? `scale(${canvas.zoom})` : undefined,
                    transformOrigin: 'top center',
                    width: canvas.zoom < 1 ? `${100 / canvas.zoom}%` : '100%',
                  }}
                >
                  <iframe
                    data-testid="cliCanvasHtmlIframe"
                    className="cli-canvas-iframe"
                    title={canvas.title}
                    sandbox="allow-scripts"
                    srcDoc={sandboxedHtml}
                  />
                </div>
              ) : (
                <div
                  className="cli-canvas-md-wrap"
                  data-testid="cliCanvasMarkdownRender"
                  style={{ fontSize: `${Math.round(14 * canvas.zoom)}px` }}
                >
                  {renderPaperMarkdown(canvas.content)}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
