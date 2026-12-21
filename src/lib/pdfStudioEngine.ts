export type PdfToolMode = 'select' | 'highlight' | 'text' | 'draw' | 'eraser';

export interface NormalizedRect {
  x: number; // 0..1 from left
  y: number; // 0..1 from top
  width: number; // 0..1
  height: number; // 0..1
}

export interface NormalizedPoint {
  x: number; // 0..1 from left
  y: number; // 0..1 from top
}

export interface PdfHighlightAnnotation {
  id: string;
  type: 'highlight';
  page: number;
  rect: NormalizedRect;
  color: string;
  opacity?: number;
  textExcerpt?: string;
}

export interface PdfTextAnnotation {
  id: string;
  type: 'text';
  page: number;
  x: number; // 0..1
  y: number; // 0..1
  text: string;
  color: string;
  fontSize: number; // pt in 100% view
}

export interface PdfDrawAnnotation {
  id: string;
  type: 'draw';
  page: number;
  points: NormalizedPoint[];
  color: string;
  strokeWidth: number; // px at 100% view
}

export type PdfAnnotation =
  | PdfHighlightAnnotation
  | PdfTextAnnotation
  | PdfDrawAnnotation;

export interface PdfDocMeta {
  id: string;
  name: string;
  sizeBytes: number;
  numPages: number;
  updatedAt: number;
  annotations: Record<number, PdfAnnotation[]>;
}

export interface PdfReadingProgress {
  pageNumber: number;
  zoom: number;
  nightReader: boolean;
  updatedAt: number;
}

export interface PdfStudioProgressStore {
  activeDocId: string | null;
  docs: Record<string, PdfReadingProgress>;
}

export interface PdfTextBoxItem {
  str: string;
  rect: NormalizedRect;
}

export const PDF_PROGRESS_STORAGE_KEY = 'peakus.pdfstudio.progress.v1';
export const PDF_MIN_ZOOM = 0.5;
export const PDF_MAX_ZOOM = 2.5;
export const PDF_DEFAULT_ZOOM = 1;

export const PDF_ANNOTATION_COLORS = [
  { id: 'amber', label: 'Amber Highlight', hex: '#facc15' },
  { id: 'mint', label: 'Mint Green', hex: '#4ade80' },
  { id: 'sky', label: 'Sky Blue', hex: '#38bdf8' },
  { id: 'rose', label: 'Rose Pink', hex: '#fb7185' },
  { id: 'ink', label: 'Crisp Ink', hex: '#111827' },
] as const;

export function clampPdfZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return PDF_DEFAULT_ZOOM;
  const clamped = Math.min(PDF_MAX_ZOOM, Math.max(PDF_MIN_ZOOM, zoom));
  return Math.round(clamped * 100) / 100;
}

export function clampPdfPage(page: number, numPages: number): number {
  const maxPage = Math.max(1, Math.floor(Number.isFinite(numPages) ? numPages : 1));
  if (!Number.isFinite(page)) return 1;
  return Math.min(maxPage, Math.max(1, Math.floor(page)));
}

export function sanitizePdfReadingProgress(
  raw: unknown,
  numPages = 9999
): PdfReadingProgress {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    pageNumber: clampPdfPage(Number(obj.pageNumber ?? 1), numPages),
    zoom: clampPdfZoom(Number(obj.zoom ?? PDF_DEFAULT_ZOOM)),
    nightReader: Boolean(obj.nightReader),
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
        ? obj.updatedAt
        : Date.now(),
  };
}

export function sanitizePdfStudioProgressStore(raw: unknown): PdfStudioProgressStore {
  if (!raw || typeof raw !== 'object') {
    return { activeDocId: null, docs: {} };
  }
  const parsed = raw as Record<string, unknown>;
  const activeDocId =
    typeof parsed.activeDocId === 'string' && parsed.activeDocId.trim()
      ? parsed.activeDocId.trim()
      : null;

  const docs: Record<string, PdfReadingProgress> = {};
  if (parsed.docs && typeof parsed.docs === 'object') {
    for (const [docId, val] of Object.entries(parsed.docs as Record<string, unknown>)) {
      if (docId) {
        docs[docId] = sanitizePdfReadingProgress(val);
      }
    }
  }
  return { activeDocId, docs };
}

export function loadPdfStudioProgress(
  storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined'
    ? localStorage
    : undefined
): PdfStudioProgressStore {
  if (!storage) return { activeDocId: null, docs: {} };
  try {
    const raw = storage.getItem(PDF_PROGRESS_STORAGE_KEY);
    if (!raw) return { activeDocId: null, docs: {} };
    return sanitizePdfStudioProgressStore(JSON.parse(raw));
  } catch {
    return { activeDocId: null, docs: {} };
  }
}

export function savePdfStudioProgress(
  store: PdfStudioProgressStore,
  storage: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined'
    ? localStorage
    : undefined
): void {
  if (!storage) return;
  try {
    storage.setItem(PDF_PROGRESS_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

export function updateDocReadingProgress(
  store: PdfStudioProgressStore,
  docId: string,
  patch: Partial<Pick<PdfReadingProgress, 'pageNumber' | 'zoom' | 'nightReader'>>,
  numPages = 9999,
  now = Date.now()
): PdfStudioProgressStore {
  const prev = store.docs[docId] || {
    pageNumber: 1,
    zoom: PDF_DEFAULT_ZOOM,
    nightReader: false,
    updatedAt: now,
  };
  const nextDoc: PdfReadingProgress = {
    pageNumber: clampPdfPage(
      patch.pageNumber !== undefined ? patch.pageNumber : prev.pageNumber,
      numPages
    ),
    zoom: clampPdfZoom(patch.zoom !== undefined ? patch.zoom : prev.zoom),
    nightReader:
      patch.nightReader !== undefined ? Boolean(patch.nightReader) : prev.nightReader,
    updatedAt: now,
  };
  return {
    activeDocId: docId,
    docs: {
      ...store.docs,
      [docId]: nextDoc,
    },
  };
}

export function normalizedRectToPdfRect(
  rect: NormalizedRect,
  pageWidth: number,
  pageHeight: number
): { x: number; y: number; width: number; height: number } {
  const nx = Math.min(1, Math.max(0, rect.x));
  const ny = Math.min(1, Math.max(0, rect.y));
  const nw = Math.min(1 - nx, Math.max(0, rect.width));
  const nh = Math.min(1 - ny, Math.max(0, rect.height));
  return {
    x: nx * pageWidth,
    y: pageHeight - (ny + nh) * pageHeight,
    width: nw * pageWidth,
    height: nh * pageHeight,
  };
}

export function normalizedPointToPdfPoint(
  point: NormalizedPoint,
  pageWidth: number,
  pageHeight: number
): { x: number; y: number } {
  const nx = Math.min(1, Math.max(0, point.x));
  const ny = Math.min(1, Math.max(0, point.y));
  return {
    x: nx * pageWidth,
    y: pageHeight - ny * pageHeight,
  };
}

export function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const cleaned = hex.replace('#', '').trim();
  const normalized =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map(ch => ch + ch)
          .join('')
      : cleaned;
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
    return { r: 0.98, g: 0.8, b: 0.08 };
  }
  const int = parseInt(normalized, 16);
  return {
    r: ((int >> 16) & 255) / 255,
    g: ((int >> 8) & 255) / 255,
    b: (int & 255) / 255,
  };
}

export function rectsIntersect(a: NormalizedRect, b: NormalizedRect): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

export function extractTextIntersectingRect(
  textItems: PdfTextBoxItem[],
  targetRect: NormalizedRect
): string {
  const matches = textItems
    .filter(item => item.str.trim().length > 0 && rectsIntersect(item.rect, targetRect))
    .sort((a, b) => {
      const dy = a.rect.y - b.rect.y;
      if (Math.abs(dy) > 0.015) return dy;
      return a.rect.x - b.rect.x;
    })
    .map(item => item.str.trim());
  return matches.join(' ').replace(/\s+/g, ' ').trim();
}

export function isPointNearAnnotation(
  ann: PdfAnnotation,
  nx: number,
  ny: number,
  tolerance = 0.025
): boolean {
  if (ann.type === 'highlight') {
    return (
      nx >= ann.rect.x - tolerance &&
      nx <= ann.rect.x + ann.rect.width + tolerance &&
      ny >= ann.rect.y - tolerance &&
      ny <= ann.rect.y + ann.rect.height + tolerance
    );
  }
  if (ann.type === 'text') {
    return (
      nx >= ann.x - tolerance &&
      nx <= ann.x + 0.24 &&
      ny >= ann.y - tolerance &&
      ny <= ann.y + 0.06
    );
  }
  for (const pt of ann.points) {
    const dx = pt.x - nx;
    const dy = pt.y - ny;
    if (dx * dx + dy * dy <= tolerance * tolerance) {
      return true;
    }
  }
  return false;
}

export function createAnnotationId(prefix = 'ann'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function formatPdfBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildEditedPdfFilename(originalName: string): string {
  const trimmed = (originalName || 'document.pdf').trim();
  const base = trimmed.replace(/\.pdf$/i, '') || 'document';
  return `${base}-annotated.pdf`;
}

export function truncateHighlightForStudyBot(text: string, maxChars = 2400): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars - 1)}…`;
}

export function computeFitWidthZoom(
  containerWidth: number,
  pageWidthAtScale1: number,
  horizontalPadding = 32
): number {
  if (!Number.isFinite(containerWidth) || !Number.isFinite(pageWidthAtScale1) || pageWidthAtScale1 <= 0) {
    return PDF_DEFAULT_ZOOM;
  }
  const available = Math.max(160, containerWidth - horizontalPadding);
  return clampPdfZoom(available / pageWidthAtScale1);
}

export function clampFloatingPosition(
  x: number,
  y: number,
  elementWidth: number,
  elementHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 12
): { x: number; y: number } {
  const maxX = Math.max(margin, viewportWidth - elementWidth - margin);
  const maxY = Math.max(margin, viewportHeight - elementHeight - margin);
  return {
    x: Math.round(Math.min(maxX, Math.max(margin, x))),
    y: Math.round(Math.min(maxY, Math.max(margin, y))),
  };
}

export function appendPointWithMinDistance(
  points: NormalizedPoint[],
  next: NormalizedPoint,
  minDistance = 0.0025
): NormalizedPoint[] {
  if (points.length === 0) return [next];
  const last = points[points.length - 1];
  const dx = next.x - last.x;
  const dy = next.y - last.y;
  if (dx * dx + dy * dy < minDistance * minDistance) {
    return points;
  }
  return [...points, next];
}

export interface PdfSearchMatch {
  page: number;
  matchCount: number;
  snippet: string;
}

export function searchPdfPagesText(
  pages: Array<{ page: number; text: string }>,
  rawQuery: string
): PdfSearchMatch[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];
  const results: PdfSearchMatch[] = [];

  for (const entry of pages) {
    const text = entry.text || '';
    const lower = text.toLowerCase();
    let idx = lower.indexOf(query);
    if (idx === -1) continue;

    let matchCount = 0;
    const firstIdx = idx;
    while (idx !== -1) {
      matchCount += 1;
      idx = lower.indexOf(query, idx + query.length);
    }

    const start = Math.max(0, firstIdx - 28);
    const end = Math.min(text.length, firstIdx + query.length + 52);
    const prefix = start > 0 ? '…' : '';
    const suffix = end < text.length ? '…' : '';
    results.push({
      page: entry.page,
      matchCount,
      snippet: `${prefix}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${suffix}`,
    });
  }

  return results;
}

