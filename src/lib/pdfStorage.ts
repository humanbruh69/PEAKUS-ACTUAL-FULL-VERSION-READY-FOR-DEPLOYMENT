import { del, get, set } from 'idb-keyval';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  hexToRgb01,
  normalizedPointToPdfPoint,
  normalizedRectToPdfRect,
  type PdfAnnotation,
  type PdfDocMeta,
} from './pdfStudioEngine';

const PDF_LIBRARY_INDEX_KEY = 'peakus.pdfstudio.docs.index.v1';
const PDF_BLOB_PREFIX = 'peakus.pdfstudio.blob.v1.';

function blobKey(docId: string): string {
  return `${PDF_BLOB_PREFIX}${docId}`;
}

export async function loadPdfLibraryIndex(): Promise<PdfDocMeta[]> {
  try {
    const list = await get<PdfDocMeta[]>(PDF_LIBRARY_INDEX_KEY);
    if (!Array.isArray(list)) return [];
    return list
      .filter(item => item && typeof item.id === 'string' && typeof item.name === 'string')
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

export async function savePdfLibraryIndex(docs: PdfDocMeta[]): Promise<void> {
  await set(PDF_LIBRARY_INDEX_KEY, docs);
}

export async function savePdfDocument(meta: PdfDocMeta, bytes: Uint8Array): Promise<PdfDocMeta[]> {
  // Store raw ArrayBuffer/Uint8Array in IndexedDB so multi-megabyte PDFs persist cleanly
  const copy = new Uint8Array(bytes);
  await set(blobKey(meta.id), copy);
  const existing = await loadPdfLibraryIndex();
  const next = [meta, ...existing.filter(d => d.id !== meta.id)];
  await savePdfLibraryIndex(next);
  return next;
}

export async function loadPdfDocumentBytes(docId: string): Promise<Uint8Array | null> {
  try {
    const raw = await get<Uint8Array | ArrayBuffer>(blobKey(docId));
    if (!raw) return null;
    if (raw instanceof Uint8Array) return raw;
    if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
    return null;
  } catch {
    return null;
  }
}

export async function updatePdfDocumentAnnotations(
  docId: string,
  annotations: Record<number, PdfAnnotation[]>
): Promise<PdfDocMeta[]> {
  const existing = await loadPdfLibraryIndex();
  const now = Date.now();
  const next = existing.map(doc =>
    doc.id === docId
      ? {
          ...doc,
          annotations,
          updatedAt: now,
        }
      : doc
  );
  await savePdfLibraryIndex(next);
  return next;
}

export async function deletePdfDocument(docId: string): Promise<PdfDocMeta[]> {
  await del(blobKey(docId));
  const existing = await loadPdfLibraryIndex();
  const next = existing.filter(d => d.id !== docId);
  await savePdfLibraryIndex(next);
  return next;
}

export async function exportAnnotatedPdf(
  sourceBytes: Uint8Array,
  annotationsByPage: Record<number, PdfAnnotation[]>
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(sourceBytes);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();

  for (let i = 0; i < pages.length; i++) {
    const pageNumber = i + 1;
    const pageAnns = annotationsByPage[pageNumber];
    if (!pageAnns || pageAnns.length === 0) continue;

    const page = pages[i];
    const { width: pageWidth, height: pageHeight } = page.getSize();

    for (const ann of pageAnns) {
      const c = hexToRgb01(ann.color);
      const pdfColor = rgb(c.r, c.g, c.b);

      if (ann.type === 'highlight') {
        const box = normalizedRectToPdfRect(ann.rect, pageWidth, pageHeight);
        if (box.width > 0.5 && box.height > 0.5) {
          page.drawRectangle({
            x: box.x,
            y: box.y,
            width: box.width,
            height: box.height,
            color: pdfColor,
            opacity: ann.opacity ?? 0.35,
          });
        }
      } else if (ann.type === 'text') {
        const cleanText = ann.text.trim();
        if (!cleanText) continue;
        const size = Math.max(8, Math.min(32, ann.fontSize || 13));
        const anchor = normalizedPointToPdfPoint({ x: ann.x, y: ann.y }, pageWidth, pageHeight);
        const lines = cleanText.split('\n');
        lines.forEach((line, lineIdx) => {
          page.drawText(line, {
            x: anchor.x,
            y: Math.max(8, anchor.y - size - lineIdx * (size * 1.25)),
            size,
            font,
            color: pdfColor,
            maxWidth: Math.max(80, pageWidth - anchor.x - 16),
          });
        });
      } else if (ann.type === 'draw' && ann.points.length >= 2) {
        const thickness = Math.max(1, Math.min(12, ann.strokeWidth || 2.5));
        for (let p = 1; p < ann.points.length; p++) {
          const start = normalizedPointToPdfPoint(ann.points[p - 1], pageWidth, pageHeight);
          const end = normalizedPointToPdfPoint(ann.points[p], pageWidth, pageHeight);
          page.drawLine({
            start,
            end,
            thickness,
            color: pdfColor,
            opacity: 0.9,
          });
        }
      }
    }
  }

  return pdfDoc.save();
}
