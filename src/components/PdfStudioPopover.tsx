import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { Icon } from './Icons';
import { getRandomThinkingVerb } from '../lib/cliThinkingVerbs';
import {
  PDF_ANNOTATION_COLORS,
  PDF_DEFAULT_ZOOM,
  PDF_MAX_ZOOM,
  PDF_MIN_ZOOM,
  appendPointWithMinDistance,
  buildEditedPdfFilename,
  clampFloatingPosition,
  clampPdfPage,
  clampPdfZoom,
  computeFitWidthZoom,
  createAnnotationId,
  extractTextIntersectingRect,
  formatPdfBytes,
  isPointNearAnnotation,
  loadPdfStudioProgress,
  savePdfStudioProgress,
  searchPdfPagesText,
  truncateHighlightForStudyBot,
  updateDocReadingProgress,
  type NormalizedPoint,
  type NormalizedRect,
  type PdfAnnotation,
  type PdfDocMeta,
  type PdfHighlightAnnotation,
  type PdfReadingProgress,
  type PdfSearchMatch,
  type PdfTextBoxItem,
  type PdfToolMode,
} from '../lib/pdfStudioEngine';
import {
  deletePdfDocument,
  exportAnnotatedPdf,
  loadPdfDocumentBytes,
  loadPdfLibraryIndex,
  savePdfDocument,
  updatePdfDocumentAnnotations,
} from '../lib/pdfStorage';
import { destroyPdfProxy, loadPdfProxyResilient } from '../lib/pdfWorker';

interface PdfStudioPopoverProps {
  open: boolean;
  isFocused?: boolean;
  onClose: () => void;
  language?: string;
  onToast: (msg: string, type?: 'err' | '') => void;
  onAppendToNotes?: (text: string) => void;
}

interface StudyBotState {
  open: boolean;
  excerpt: string;
  userQuery: string;
  loading: boolean;
  answer: string | null;
  source: 'gemini' | 'offline' | null;
}

interface FloatingActionPrompt {
  x: number;
  y: number;
  excerpt?: string;
  annotationId?: string;
}

export const PdfStudioPopover: React.FC<PdfStudioPopoverProps> = ({
  open,
  isFocused = true,
  onToast,
  onAppendToNotes,
}) => {
  // Library & active document state
  const [docsList, setDocsList] = useState<PdfDocMeta[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [activeDocBytes, setActiveDocBytes] = useState<Uint8Array | null>(null);
  const [pdfProxy, setPdfProxy] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState<number>(1);
  const [loadingDoc, setLoadingDoc] = useState<boolean>(false);
  const [renderingPage, setRenderingPage] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);

  // Reading progress state
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageInputVal, setPageInputVal] = useState<string>('1');
  const [zoom, setZoom] = useState<number>(PDF_DEFAULT_ZOOM);
  const [nightReader, setNightReader] = useState<boolean>(false);

  // Tool & Annotation state
  const [activeTool, setActiveTool] = useState<PdfToolMode>('select');
  const [activeColor, setActiveColor] = useState<string>('#facc15');
  const [fontSize] = useState<number>(13);
  const [annotations, setAnnotations] = useState<Record<number, PdfAnnotation[]>>({});
  const [undoStack, setUndoStack] = useState<Record<number, PdfAnnotation[]>[]>([]);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);

  // In-PDF Find state
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchingPdf, setSearchingPdf] = useState<boolean>(false);
  const [searchResults, setSearchResults] = useState<PdfSearchMatch[]>([]);

  // Refs for synchronous access inside event listeners & async handlers
  const annotationsRef = useRef<Record<number, PdfAnnotation[]>>({});
  annotationsRef.current = annotations;
  const pdfProxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const docLoadSeqRef = useRef<number>(0);
  const pageTextCacheRef = useRef<Map<number, string>>(new Map());
  const pageBaseWidthRef = useRef<number>(595);

  // Canvas interaction refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageWrapperRef = useRef<HTMLDivElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const pageTextSpansRef = useRef<PdfTextBoxItem[]>([]);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const drawRafRef = useRef<number | null>(null);

  // Drawing & Highlighting interaction state
  const isPointerDownRef = useRef<boolean>(false);
  const dragStartPointRef = useRef<NormalizedPoint | null>(null);
  const currentDrawPointsRef = useRef<NormalizedPoint[]>([]);
  const [tempHighlightRect, setTempHighlightRect] = useState<NormalizedRect | null>(null);

  // Dedicated mouse-pan & pinch-zoom refs (never shared with drawing state)
  const panStateRef = useRef<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const zoomRef = useRef<number>(zoom);
  zoomRef.current = zoom;

  // Inline text-box creation
  const [inlineTextInput, setInlineTextInput] = useState<{
    x: number;
    y: number;
    text: string;
  } | null>(null);

  // Floating contextual bar ("Ask Study Bot" / "Delete")
  const [floatingPrompt, setFloatingPrompt] = useState<FloatingActionPrompt | null>(null);

  const [studyBot, setStudyBot] = useState<StudyBotState>({
    open: false,
    excerpt: '',
    userQuery: '',
    loading: false,
    answer: null,
    source: null,
  });

  const activeDocMeta = useMemo(
    () => docsList.find(d => d.id === activeDocId) || null,
    [docsList, activeDocId]
  );

  // Keep pdfProxyRef synced and clean up old PDF proxy on unmount
  useEffect(() => {
    return () => {
      if (drawRafRef.current !== null) {
        cancelAnimationFrame(drawRafRef.current);
      }
      if (pdfProxyRef.current) {
        destroyPdfProxy(pdfProxyRef.current);
        pdfProxyRef.current = null;
      }
    };
  }, []);

  // Helper: clamp floating prompt inside viewport bounds
  const showClampedFloatingPrompt = useCallback((raw: FloatingActionPrompt) => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const promptW = raw.annotationId && raw.excerpt ? 235 : 165;
    const clamped = clampFloatingPosition(raw.x, raw.y, promptW, 44, vw, vh, 12);
    setFloatingPrompt({
      ...raw,
      x: clamped.x,
      y: clamped.y,
    });
  }, []);

  // 2. Select and Load Document Bytes from IndexedDB
  const selectDocument = useCallback(
    async (
      docId: string,
      availableDocs?: PdfDocMeta[],
      savedProg?: PdfReadingProgress
    ) => {
      const seq = ++docLoadSeqRef.current;
      setLoadingDoc(true);
      setActiveDocId(docId);
      setFloatingPrompt(null);
      setInlineTextInput(null);
      setSelectedAnnotationId(null);
      setUndoStack([]);
      setSearchResults([]);
      pageTextCacheRef.current.clear();

      try {
        const bytes = await loadPdfDocumentBytes(docId);
        if (seq !== docLoadSeqRef.current) return;
        if (!bytes || bytes.byteLength === 0) {
          onToast('Could not load PDF data from storage.', 'err');
          return;
        }

        const list = availableDocs || (await loadPdfLibraryIndex());
        if (seq !== docLoadSeqRef.current) return;

        const targetMeta = list.find(d => d.id === docId);
        const docAnnotations = targetMeta?.annotations || {};
        setAnnotations(docAnnotations);
        annotationsRef.current = docAnnotations;
        setActiveDocBytes(bytes);

        const pdf = await loadPdfProxyResilient(bytes);
        if (seq !== docLoadSeqRef.current) {
          destroyPdfProxy(pdf);
          return;
        }

        if (pdfProxyRef.current && pdfProxyRef.current !== pdf) {
          destroyPdfProxy(pdfProxyRef.current);
        }
        pdfProxyRef.current = pdf;

        // Measure page 1 width for responsive fit-width default on mobile/narrow frames
        let defaultFitZoom = PDF_DEFAULT_ZOOM;
        try {
          const p1 = await pdf.getPage(1);
          if (seq !== docLoadSeqRef.current) return;
          const vp1 = p1.getViewport({ scale: 1 });
          pageBaseWidthRef.current = vp1.width || 595;
          const containerW = containerRef.current?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 800);
          if (containerW < pageBaseWidthRef.current + 36) {
            defaultFitZoom = computeFitWidthZoom(containerW, pageBaseWidthRef.current, 20);
          }
        } catch {}

        // Restore saved reading progress (page, zoom, night reader) before triggering renderPage
        const prog = savedProg || loadPdfStudioProgress().docs[docId];
        const pageToLoad = clampPdfPage(prog?.pageNumber ?? 1, pdf.numPages);
        const zoomToLoad =
          prog?.zoom !== undefined
            ? clampPdfZoom(prog.zoom)
            : defaultFitZoom;
        const nightToLoad = Boolean(prog?.nightReader);

        setCurrentPage(pageToLoad);
        setPageInputVal(String(pageToLoad));
        setZoom(zoomToLoad);
        setNightReader(nightToLoad);
        setNumPages(pdf.numPages);
        setPdfProxy(pdf);

        // Save active doc selection
        const currentStore = loadPdfStudioProgress();
        savePdfStudioProgress({ ...currentStore, activeDocId: docId });
      } catch (err: unknown) {
        if (seq !== docLoadSeqRef.current) return;
        console.error('Failed to load PDF document:', err);
        onToast('Failed to parse PDF document.', 'err');
      } finally {
        if (seq === docLoadSeqRef.current) {
          setLoadingDoc(false);
        }
      }
    },
    [onToast]
  );

  // 1. Initial Load: Load Index from IndexedDB and saved progress from localStorage
  useEffect(() => {
    let isSubscribed = true;
    async function initLibrary() {
      const list = await loadPdfLibraryIndex();
      if (!isSubscribed) return;
      setDocsList(list);

      const progressStore = loadPdfStudioProgress();
      const initialDocId =
        progressStore.activeDocId && list.some(d => d.id === progressStore.activeDocId)
          ? progressStore.activeDocId
          : list[0]?.id || null;

      if (initialDocId) {
        selectDocument(initialDocId, list, progressStore.docs[initialDocId]);
      }
    }
    initLibrary();
    return () => {
      isSubscribed = false;
    };
  }, [selectDocument]);

  // 4. Draw Overlay Annotations (Highlights, Text boxes, Freehand strokes)
  const drawOverlayAnnotations = useCallback(() => {
    const overlayCanvas = overlayCanvasRef.current;
    if (!overlayCanvas) return;
    const ctx = overlayCanvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = overlayCanvas.width / dpr;
    const h = overlayCanvas.height / dpr;

    ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pageAnns = annotations[currentPage] || [];

    // Draw Highlights
    for (const ann of pageAnns) {
      if (ann.type === 'highlight') {
        const isSel = ann.id === selectedAnnotationId;
        ctx.fillStyle = ann.color;
        ctx.globalAlpha = isSel ? 0.56 : ann.opacity ?? 0.36;
        ctx.fillRect(ann.rect.x * w, ann.rect.y * h, ann.rect.width * w, ann.rect.height * h);

        if (isSel) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = '#6366f1';
          ctx.lineWidth = 2;
          ctx.strokeRect(ann.rect.x * w, ann.rect.y * h, ann.rect.width * w, ann.rect.height * h);
        }
      }
    }

    // Draw Temporary Active Highlight Preview
    if (tempHighlightRect) {
      ctx.fillStyle = activeColor;
      ctx.globalAlpha = 0.4;
      ctx.fillRect(
        tempHighlightRect.x * w,
        tempHighlightRect.y * h,
        tempHighlightRect.width * w,
        tempHighlightRect.height * h
      );
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = activeColor;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(
        tempHighlightRect.x * w,
        tempHighlightRect.y * h,
        tempHighlightRect.width * w,
        tempHighlightRect.height * h
      );
    }

    // Draw Freehand Drawings
    for (const ann of pageAnns) {
      if (ann.type === 'draw' && ann.points.length > 0) {
        const isSel = ann.id === selectedAnnotationId;
        ctx.strokeStyle = ann.color;
        ctx.lineWidth = Math.max(
          1.5,
          ((ann.strokeWidth || 2.5) + (isSel ? 1.5 : 0)) * (zoom / PDF_DEFAULT_ZOOM)
        );
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = isSel ? 1 : 0.9;

        ctx.beginPath();
        ctx.moveTo(ann.points[0].x * w, ann.points[0].y * h);
        for (let i = 1; i < ann.points.length; i++) {
          ctx.lineTo(ann.points[i].x * w, ann.points[i].y * h);
        }
        ctx.stroke();
      }
    }

    // Draw Active Freehand Stroke in progress
    if (currentDrawPointsRef.current.length > 1) {
      ctx.strokeStyle = activeColor;
      ctx.lineWidth = Math.max(1.5, 2.5 * (zoom / PDF_DEFAULT_ZOOM));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = 0.95;

      const pts = currentDrawPointsRef.current;
      ctx.beginPath();
      ctx.moveTo(pts[0].x * w, pts[0].y * h);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x * w, pts[i].y * h);
      }
      ctx.stroke();
    }

    // Draw Text Annotations
    for (const ann of pageAnns) {
      if (ann.type === 'text') {
        const isSel = ann.id === selectedAnnotationId;
        const scaledFont = Math.max(10, Math.round(ann.fontSize * (zoom / PDF_DEFAULT_ZOOM)));
        ctx.font = `600 ${scaledFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
        ctx.fillStyle = ann.color;
        ctx.globalAlpha = 1;

        const lines = ann.text.split('\n');
        let maxLineW = 0;
        lines.forEach((line, lineIdx) => {
          const metrics = ctx.measureText(line);
          if (metrics.width > maxLineW) maxLineW = metrics.width;
          ctx.fillText(line, ann.x * w, ann.y * h + (lineIdx + 1) * (scaledFont * 1.25));
        });

        if (isSel) {
          ctx.strokeStyle = '#6366f1';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(
            ann.x * w - 5,
            ann.y * h - 2,
            maxLineW + 10,
            lines.length * (scaledFont * 1.25) + 6
          );
        }
      }
    }

    ctx.restore();
  }, [annotations, currentPage, tempHighlightRect, activeColor, zoom, selectedAnnotationId]);

  const drawOverlayAnnotationsRef = useRef<() => void>(() => {});
  drawOverlayAnnotationsRef.current = drawOverlayAnnotations;

  const scheduleDrawOverlay = useCallback(() => {
    if (drawRafRef.current !== null) return;
    drawRafRef.current = requestAnimationFrame(() => {
      drawRafRef.current = null;
      drawOverlayAnnotationsRef.current();
    });
  }, []);

  useEffect(() => {
    drawOverlayAnnotations();
  }, [drawOverlayAnnotations]);

  // 3. Render current page on Canvas & TextLayer whenever page, zoom, or open changes
  useEffect(() => {
    if (!pdfProxy || !open) return;
    let cancelled = false;

    async function renderPage() {
      if (!pdfProxy) return;
      setRenderingPage(true);
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {}
          renderTaskRef.current = null;
        }

        const page = await pdfProxy.getPage(currentPage);
        if (cancelled) return;

        const baseVp = page.getViewport({ scale: 1 });
        pageBaseWidthRef.current = baseVp.width || 595;

        const viewport = page.getViewport({ scale: zoom });
        const canvas = canvasRef.current;
        const overlayCanvas = overlayCanvasRef.current;
        if (!canvas || !overlayCanvas) return;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const dpr = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        overlayCanvas.width = Math.floor(viewport.width * dpr);
        overlayCanvas.height = Math.floor(viewport.height * dpr);
        overlayCanvas.style.width = `${Math.floor(viewport.width)}px`;
        overlayCanvas.style.height = `${Math.floor(viewport.height)}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const task = page.render({
          canvasContext: ctx,
          canvas,
          viewport,
        });
        renderTaskRef.current = task;
        await task.promise;
        if (cancelled) return;

        // Extract textContent and compute accurate viewport-transformed bounding boxes
        const textContent = await page.getTextContent();
        if (cancelled) return;

        const items: PdfTextBoxItem[] = [];
        const plainStrings: string[] = [];

        textContent.items.forEach(item => {
          if ('str' in item && typeof item.str === 'string' && item.str.trim()) {
            plainStrings.push(item.str);
            const m = pdfjsLib.Util.transform(viewport.transform, item.transform);
            const scaledHeight = Math.max(
              6,
              Math.hypot(m[2], m[3]) || (item.height || 10) * viewport.scale
            );
            const scaledWidth = Math.max(4, (item.width || 10) * viewport.scale);
            const leftX = m[4];
            const topY = m[5] - scaledHeight;

            items.push({
              str: item.str,
              rect: {
                x: Math.min(1, Math.max(0, leftX / viewport.width)),
                y: Math.min(1, Math.max(0, topY / viewport.height)),
                width: Math.min(1, scaledWidth / viewport.width),
                height: Math.min(1, scaledHeight / viewport.height),
              },
            });
          }
        });
        pageTextSpansRef.current = items;
        pageTextCacheRef.current.set(currentPage, plainStrings.join(' '));

        // Render TextLayer DOM node
        const textLayerDiv = textLayerRef.current;
        if (textLayerDiv) {
          textLayerDiv.innerHTML = '';
          textLayerDiv.style.width = `${Math.floor(viewport.width)}px`;
          textLayerDiv.style.height = `${Math.floor(viewport.height)}px`;
          textLayerDiv.style.setProperty('--total-scale-factor', `${zoom}`);

          try {
            const textLayer = new pdfjsLib.TextLayer({
              textContentSource: textContent,
              container: textLayerDiv,
              viewport,
            });
            await textLayer.render();
          } catch {
            // Optional text layer fallback
          }
        }

        drawOverlayAnnotationsRef.current();
      } catch (err: unknown) {
        if (!cancelled && (err as { name?: string })?.name !== 'RenderingCancelledException') {
          console.warn('PDF page rendering error:', err);
        }
      } finally {
        if (!cancelled) {
          setRenderingPage(false);
        }
      }
    }

    renderPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {}
      }
    };
  }, [pdfProxy, currentPage, zoom, open]);

  // 3b. Detect text selection (mouse OR mobile long-press) inside TextLayer -> floating "Ask Study Bot"
  useEffect(() => {
    if (!open) return;
    let selectionTimer: ReturnType<typeof setTimeout> | null = null;

    const inspectSelection = () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) return;
      const text = selection.toString().trim();
      if (!text || text.length < 2) return;

      const container = textLayerRef.current;
      if (!container) return;

      const anchorNode = selection.anchorNode;
      const focusNode = selection.focusNode;
      const isInside =
        Boolean(anchorNode && container.contains(anchorNode)) ||
        Boolean(focusNode && container.contains(focusNode));

      if (isInside) {
        try {
          const range = selection.getRangeAt(0);
          const rect = range.getBoundingClientRect();
          if (rect && rect.width > 0) {
            showClampedFloatingPrompt({
              x: rect.left + rect.width / 2 - 75,
              y: rect.top - 48,
              excerpt: text,
            });
          }
        } catch {}
      }
    };

    const handleSelectionChange = () => {
      if (selectionTimer) clearTimeout(selectionTimer);
      selectionTimer = setTimeout(inspectSelection, 130);
    };

    document.addEventListener('mouseup', inspectSelection);
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      if (selectionTimer) clearTimeout(selectionTimer);
      document.removeEventListener('mouseup', inspectSelection);
      document.removeEventListener('selectionchange', handleSelectionChange);
    };
  }, [open, showClampedFloatingPrompt]);

  // Helper to commit annotations atomically (with Undo history & IndexedDB persistence)
  const commitAnnotations = useCallback(
    async (
      updater: (prev: Record<number, PdfAnnotation[]>) => Record<number, PdfAnnotation[]>,
      pushUndo = true
    ) => {
      if (!activeDocId) return;
      const prevSnapshot = annotationsRef.current;
      const next = updater(prevSnapshot);

      if (pushUndo) {
        setUndoStack(stack => [...stack.slice(-24), prevSnapshot]);
      }
      annotationsRef.current = next;
      setAnnotations(next);

      try {
        const updatedList = await updatePdfDocumentAnnotations(activeDocId, next);
        setDocsList(updatedList);
      } catch (err) {
        console.warn('Failed to persist annotation:', err);
      }
    },
    [activeDocId]
  );

  const handleUndo = useCallback(async () => {
    if (!activeDocId || undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack(stack => stack.slice(0, -1));
    annotationsRef.current = previous;
    setAnnotations(previous);
    setSelectedAnnotationId(null);
    setFloatingPrompt(null);
    try {
      const updatedList = await updatePdfDocumentAnnotations(activeDocId, previous);
      setDocsList(updatedList);
    } catch {}
    onToast('Undid last annotation');
  }, [activeDocId, undoStack, onToast]);

  const handleDeleteAnnotationById = useCallback(
    (annId: string) => {
      commitAnnotations(prev => ({
        ...prev,
        [currentPage]: (prev[currentPage] || []).filter(a => a.id !== annId),
      }));
      setSelectedAnnotationId(null);
      setFloatingPrompt(null);
      onToast('Removed annotation');
    },
    [commitAnnotations, currentPage, onToast]
  );

  // 5. Persist Reading Progress (Page, Zoom, NightReader)
  const saveCurrentProgress = useCallback(
    (page: number, currentZoom: number, night: boolean) => {
      if (!activeDocId) return;
      const store = loadPdfStudioProgress();
      const updated = updateDocReadingProgress(
        store,
        activeDocId,
        {
          pageNumber: page,
          zoom: currentZoom,
          nightReader: night,
        },
        numPages
      );
      savePdfStudioProgress(updated);
    },
    [activeDocId, numPages]
  );

  const handlePageChange = useCallback(
    (newPage: number) => {
      const clamped = clampPdfPage(newPage, numPages);
      setCurrentPage(clamped);
      setPageInputVal(String(clamped));
      setFloatingPrompt(null);
      setSelectedAnnotationId(null);
      saveCurrentProgress(clamped, zoom, nightReader);
    },
    [numPages, zoom, nightReader, saveCurrentProgress]
  );

  const handleZoomChange = useCallback(
    (newZoom: number) => {
      const clamped = clampPdfZoom(newZoom);
      setZoom(clamped);
      setFloatingPrompt(null);
      saveCurrentProgress(currentPage, clamped, nightReader);
    },
    [currentPage, nightReader, saveCurrentProgress]
  );

  // Smooth non-passive 2-finger pinch-to-zoom centered at pinch midpoint (leaves 1-finger touch scroll 100% native)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !open) return;

    let pinchActive = false;
    let initialDist = 0;
    let initialZoom = PDF_DEFAULT_ZOOM;
    let anchorContentX = 0;
    let anchorContentY = 0;
    let anchorViewportX = 0;
    let anchorViewportY = 0;
    let pinchRaf: number | null = null;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinchActive = true;
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        initialDist = Math.max(1, Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY));
        initialZoom = zoomRef.current;

        const rect = el.getBoundingClientRect();
        const midX = (t0.clientX + t1.clientX) / 2;
        const midY = (t0.clientY + t1.clientY) / 2;
        anchorViewportX = midX - rect.left;
        anchorViewportY = midY - rect.top;
        anchorContentX = el.scrollLeft + anchorViewportX;
        anchorContentY = el.scrollTop + anchorViewportY;
      } else {
        pinchActive = false;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!pinchActive || e.touches.length !== 2) return;
      e.preventDefault();
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const currentDist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
      const ratio = currentDist / initialDist;
      const nextZoom = clampPdfZoom(initialZoom * ratio);

      if (Math.abs(nextZoom - zoomRef.current) >= 0.025) {
        const scaleChange = nextZoom / zoomRef.current;
        setZoom(nextZoom);
        if (pinchRaf !== null) cancelAnimationFrame(pinchRaf);
        pinchRaf = requestAnimationFrame(() => {
          pinchRaf = null;
          el.scrollLeft = Math.max(0, anchorContentX * scaleChange - anchorViewportX);
          el.scrollTop = Math.max(0, anchorContentY * scaleChange - anchorViewportY);
          anchorContentX *= scaleChange;
          anchorContentY *= scaleChange;
        });
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (pinchActive && e.touches.length < 2) {
        pinchActive = false;
        saveCurrentProgress(currentPage, zoomRef.current, nightReader);
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      if (pinchRaf !== null) cancelAnimationFrame(pinchRaf);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [open, currentPage, nightReader, saveCurrentProgress]);

  const handleFitWidth = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const isNarrow = container.clientWidth < 540;
    const fit = computeFitWidthZoom(
      container.clientWidth,
      pageBaseWidthRef.current || 595,
      isNarrow ? 16 : 36
    );
    handleZoomChange(fit);
  }, [handleZoomChange]);

  const handleToggleNightReader = useCallback(() => {
    const nextVal = !nightReader;
    setNightReader(nextVal);
    saveCurrentProgress(currentPage, zoom, nextVal);
    onToast(nextVal ? 'Night Reader active' : 'Standard day mode');
  }, [nightReader, currentPage, zoom, saveCurrentProgress, onToast]);

  // Keyboard navigation & shortcuts when PDF Studio is open and focused
  useEffect(() => {
    if (!open || !isFocused) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !isInput) {
        e.preventDefault();
        handleUndo();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        if (activeDocId) {
          e.preventDefault();
          setSearchOpen(true);
        }
        return;
      }

      if (isInput) return;

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAnnotationId) {
        e.preventDefault();
        handleDeleteAnnotationById(selectedAnnotationId);
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        if (currentPage < numPages) {
          e.preventDefault();
          handlePageChange(currentPage + 1);
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        if (currentPage > 1) {
          e.preventDefault();
          handlePageChange(currentPage - 1);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    open,
    isFocused,
    activeDocId,
    selectedAnnotationId,
    currentPage,
    numPages,
    handleUndo,
    handleDeleteAnnotationById,
    handlePageChange,
  ]);

  // 6. Pointer & Canvas Overlay Coordinate Tracking
  const getNormalizedPoint = (
    clientX: number,
    clientY: number
  ): NormalizedPoint | null => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return null;
    const rect = overlay.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)),
    };
  };

  // In Select mode, clicking/tapping an existing highlight/text/ink selects it without blocking scroll/text selection
  const handleSelectModeTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeTool !== 'select') return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim().length > 0) {
      return;
    }

    const pt = getNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;

    const pageAnns = annotations[currentPage] || [];
    const hit = [...pageAnns].reverse().find(ann => isPointNearAnnotation(ann, pt.x, pt.y));

    if (hit) {
      setSelectedAnnotationId(hit.id);
      const overlay = overlayCanvasRef.current;
      const rect = overlay?.getBoundingClientRect();
      if (rect) {
        if (hit.type === 'highlight') {
          showClampedFloatingPrompt({
            x: rect.left + hit.rect.x * rect.width,
            y: rect.top + hit.rect.y * rect.height - 46,
            excerpt: hit.textExcerpt,
            annotationId: hit.id,
          });
        } else {
          showClampedFloatingPrompt({
            x: e.clientX - 60,
            y: e.clientY - 46,
            annotationId: hit.id,
          });
        }
      }
    } else {
      setSelectedAnnotationId(null);
      setFloatingPrompt(null);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTool === 'select') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const pt = getNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;

    isPointerDownRef.current = true;
    dragStartPointRef.current = pt;
    try {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}

    if (activeTool === 'eraser') {
      const pageAnns = annotations[currentPage] || [];
      const hit = [...pageAnns].reverse().find(ann => isPointNearAnnotation(ann, pt.x, pt.y));
      if (hit) {
        handleDeleteAnnotationById(hit.id);
      }
    } else if (activeTool === 'highlight') {
      setTempHighlightRect({ x: pt.x, y: pt.y, width: 0, height: 0 });
    } else if (activeTool === 'draw') {
      currentDrawPointsRef.current = [pt];
    } else if (activeTool === 'text') {
      isPointerDownRef.current = false;
      setInlineTextInput({ x: pt.x, y: pt.y, text: '' });
      setActiveTool('select');
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isPointerDownRef.current) return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    if (!pt || !dragStartPointRef.current) return;

    if (activeTool === 'highlight') {
      const start = dragStartPointRef.current;
      setTempHighlightRect({
        x: Math.min(start.x, pt.x),
        y: Math.min(start.y, pt.y),
        width: Math.abs(pt.x - start.x),
        height: Math.abs(pt.y - start.y),
      });
    } else if (activeTool === 'draw') {
      const nextPts = appendPointWithMinDistance(currentDrawPointsRef.current, pt);
      if (nextPts !== currentDrawPointsRef.current) {
        currentDrawPointsRef.current = nextPts;
        scheduleDrawOverlay();
      }
    } else if (activeTool === 'eraser') {
      const pageAnns = annotationsRef.current[currentPage] || [];
      const hit = [...pageAnns].reverse().find(ann => isPointNearAnnotation(ann, pt.x, pt.y));
      if (hit) {
        commitAnnotations(
          prev => ({
            ...prev,
            [currentPage]: (prev[currentPage] || []).filter(a => a.id !== hit.id),
          }),
          false
        );
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}

    const start = dragStartPointRef.current;
    const end = getNormalizedPoint(e.clientX, e.clientY);
    dragStartPointRef.current = null;

    if (activeTool === 'highlight' && start && end) {
      const x = Math.min(start.x, end.x);
      const y = Math.min(start.y, end.y);
      const width = Math.abs(end.x - start.x);
      const height = Math.abs(end.y - start.y);

      if (width > 0.012 && height > 0.008) {
        const normBox: NormalizedRect = { x, y, width, height };
        const excerpt = extractTextIntersectingRect(pageTextSpansRef.current, normBox);

        const newAnn: PdfHighlightAnnotation = {
          id: createAnnotationId('hl'),
          type: 'highlight',
          page: currentPage,
          rect: normBox,
          color: activeColor,
          opacity: 0.36,
          textExcerpt: excerpt || undefined,
        };

        commitAnnotations(prev => ({
          ...prev,
          [currentPage]: [...(prev[currentPage] || []), newAnn],
        }));

        setSelectedAnnotationId(newAnn.id);

        const overlay = overlayCanvasRef.current;
        const rect = overlay?.getBoundingClientRect();
        if (rect) {
          showClampedFloatingPrompt({
            x: rect.left + x * rect.width,
            y: rect.top + y * rect.height - 46,
            excerpt: excerpt || undefined,
            annotationId: newAnn.id,
          });
        }
      }
      setTempHighlightRect(null);
    } else if (activeTool === 'draw') {
      const pts = [...currentDrawPointsRef.current];
      currentDrawPointsRef.current = [];
      if (pts.length >= 2) {
        commitAnnotations(prev => ({
          ...prev,
          [currentPage]: [
            ...(prev[currentPage] || []),
            {
              id: createAnnotationId('draw'),
              type: 'draw',
              page: currentPage,
              points: pts,
              color: activeColor,
              strokeWidth: 2.5,
            },
          ],
        }));
      } else {
        drawOverlayAnnotations();
      }
    }
  };

  // Commit typed text box annotation
  const handleCommitInlineText = () => {
    if (!inlineTextInput || !inlineTextInput.text.trim()) {
      setInlineTextInput(null);
      return;
    }
    commitAnnotations(prev => ({
      ...prev,
      [currentPage]: [
        ...(prev[currentPage] || []),
        {
          id: createAnnotationId('txt'),
          type: 'text',
          page: currentPage,
          x: inlineTextInput.x,
          y: inlineTextInput.y,
          text: inlineTextInput.text.trim(),
          color: activeColor === '#facc15' ? '#b45309' : activeColor,
          fontSize,
        },
      ],
    }));
    setInlineTextInput(null);
  };

  // 7. Upload and Store PDF in IndexedDB
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      onToast('Please select a valid PDF document.', 'err');
      e.target.value = '';
      return;
    }

    try {
      setLoadingDoc(true);
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);

      const parsedPdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const pagesCount = parsedPdf.getPageCount();

      const newDocMeta: PdfDocMeta = {
        id: `pdf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        sizeBytes: file.size,
        numPages: pagesCount,
        updatedAt: Date.now(),
        annotations: {},
      };

      const updatedList = await savePdfDocument(newDocMeta, bytes);
      setDocsList(updatedList);
      await selectDocument(newDocMeta.id, updatedList);
      onToast(`Imported "${file.name}" (${formatPdfBytes(file.size)})`);
    } catch (err: unknown) {
      console.error('Upload PDF failed:', err);
      onToast('Could not parse uploaded PDF file.', 'err');
    } finally {
      setLoadingDoc(false);
      e.target.value = '';
    }
  };

  // 8. Generate & Load Biology 101 Sample Guide
  const handleLoadSampleStudyGuide = async () => {
    try {
      setLoadingDoc(true);
      const pdfDoc = await PDFDocument.create();
      const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

      const page1 = pdfDoc.addPage([595, 842]);
      page1.drawText('PEAKUS STUDY STUDIO · BIOLOGY 101', {
        x: 48,
        y: 780,
        size: 11,
        font: fontBold,
        color: rgb(0.38, 0.42, 0.82),
      });

      page1.drawText('Mitochondria and Cellular Energetics', {
        x: 48,
        y: 748,
        size: 22,
        font: fontBold,
        color: rgb(0.08, 0.1, 0.16),
      });

      const bodyText1 = [
        'Mitochondria are double-membraned organelles known as the powerhouses of the cell.',
        'They generate most of the chemical energy needed to power the biochemical reactions,',
        'converting nutrients into adenosine triphosphate (ATP) through oxidative phosphorylation.',
        '',
        'Key Structural Regions:',
        '1. Outer Mitochondrial Membrane: Freely permeable to small nutrient molecules and ions.',
        '2. Intermembrane Space: Houses proton accumulation crucial for ATP synthesis.',
        '3. Inner Mitochondrial Membrane: Highly folded into cristae to maximize surface area.',
        '4. Matrix: Contains circular mitochondrial DNA, ribosomes, and citric acid cycle enzymes.',
        '',
        'Clinical Relevance: Impaired mitochondrial oxidative metabolism leads to metabolic fatigue,',
        'neurodegenerative conditions, and exercise intolerance. Highlighting these core concepts',
        'enables deep recall practice with Peakus Study Bot.',
      ];

      bodyText1.forEach((line, idx) => {
        page1.drawText(line, {
          x: 48,
          y: 690 - idx * 20,
          size: 12,
          font: line.startsWith('Key') || line.startsWith('Clinical') ? fontBold : fontRegular,
          color: rgb(0.18, 0.22, 0.28),
        });
      });

      const page2 = pdfDoc.addPage([595, 842]);
      page2.drawText('PEAKUS STUDY STUDIO · BIOLOGY 101 (CONT.)', {
        x: 48,
        y: 780,
        size: 11,
        font: fontBold,
        color: rgb(0.38, 0.42, 0.82),
      });

      page2.drawText('Photosynthesis and Light-Dependent Reactions', {
        x: 48,
        y: 748,
        size: 22,
        font: fontBold,
        color: rgb(0.08, 0.1, 0.16),
      });

      const bodyText2 = [
        'Photosynthesis converts solar energy into chemical bond energy in carbohydrates.',
        'The process takes place within chloroplasts through two integrated phases:',
        '',
        'Phase I: The Light Reactions (Thylakoid Membrane)',
        'Photon absorption in Photosystem II splits water (photolysis), releasing molecular oxygen,',
        'electrons, and generating a proton gradient across the thylakoid lumen to drive ATP synthesis.',
        '',
        'Phase II: The Calvin-Benson Cycle (Stroma)',
        'Carbon dioxide fixation catalyzed by RuBisCO produces glyceraldehyde 3-phosphate (G3P).',
        '',
        'Study Reminder: Use the annotation toolbar (Highlight, Text Box, Pen) to annotate key pathways.',
        'Click "Ask Study Bot" to generate flashcards or practice questions directly from any passage.',
      ];

      bodyText2.forEach((line, idx) => {
        page2.drawText(line, {
          x: 48,
          y: 690 - idx * 20,
          size: 12,
          font: line.startsWith('Phase') || line.startsWith('Study') ? fontBold : fontRegular,
          color: rgb(0.18, 0.22, 0.28),
        });
      });

      const bytes = await pdfDoc.save();

      const sampleDoc: PdfDocMeta = {
        id: `sample_bio_101_${Date.now().toString(36)}`,
        name: 'Biology 101 - Mitochondria & Energetics.pdf',
        sizeBytes: bytes.byteLength,
        numPages: 2,
        updatedAt: Date.now(),
        annotations: {
          1: [
            {
              id: 'sample_hl_1',
              type: 'highlight',
              page: 1,
              rect: { x: 0.08, y: 0.175, width: 0.82, height: 0.042 },
              color: '#facc15',
              opacity: 0.36,
              textExcerpt:
                'converting nutrients into adenosine triphosphate (ATP) through oxidative phosphorylation.',
            },
          ],
        },
      };

      const updatedList = await savePdfDocument(sampleDoc, bytes);
      setDocsList(updatedList);
      await selectDocument(sampleDoc.id, updatedList);
      onToast('Loaded Biology 101 Sample Guide');
    } catch (err) {
      console.error('Failed to create sample PDF:', err);
      onToast('Failed to generate sample PDF guide.', 'err');
    } finally {
      setLoadingDoc(false);
    }
  };

  // 9. Download Edited PDF with pdf-lib
  const handleDownloadEditedPdf = async () => {
    if (!activeDocBytes || !activeDocMeta) {
      onToast('No active PDF to export.', 'err');
      return;
    }
    setExporting(true);
    try {
      const editedBytes = await exportAnnotatedPdf(activeDocBytes, annotations);
      const blob = new Blob([editedBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildEditedPdfFilename(activeDocMeta.name);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onToast(`Downloaded ${buildEditedPdfFilename(activeDocMeta.name)}`);
    } catch (err: unknown) {
      console.error('Export failed:', err);
      onToast('Failed to export edited PDF.', 'err');
    } finally {
      setExporting(false);
    }
  };

  // 10. Delete Document from IndexedDB
  const handleDeleteDoc = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const nextList = await deletePdfDocument(id);
      setDocsList(nextList);
      if (activeDocId === id) {
        if (nextList.length > 0) {
          selectDocument(nextList[0].id, nextList);
        } else {
          if (pdfProxyRef.current) {
            destroyPdfProxy(pdfProxyRef.current);
            pdfProxyRef.current = null;
          }
          setActiveDocId(null);
          setActiveDocBytes(null);
          setPdfProxy(null);
          setAnnotations({});
          annotationsRef.current = {};
        }
      }
      onToast('Document removed from local storage.');
    } catch {
      onToast('Failed to delete document.', 'err');
    }
  };

  // 10b. In-PDF Full-Document Text Search
  const handleSearchPdf = async (query: string) => {
    setSearchQuery(query);
    if (!pdfProxy || !query.trim()) {
      setSearchResults([]);
      return;
    }

    setSearchingPdf(true);
    try {
      const pagesData: Array<{ page: number; text: string }> = [];
      for (let p = 1; p <= pdfProxy.numPages; p++) {
        let cached = pageTextCacheRef.current.get(p);
        if (cached === undefined) {
          const page = await pdfProxy.getPage(p);
          const tc = await page.getTextContent();
          cached = tc.items
            .map(item => ('str' in item && typeof item.str === 'string' ? item.str : ''))
            .join(' ');
          pageTextCacheRef.current.set(p, cached);
        }
        pagesData.push({ page: p, text: cached });
      }
      setSearchResults(searchPdfPagesText(pagesData, query));
    } catch {
      setSearchResults([]);
    } finally {
      setSearchingPdf(false);
    }
  };

  // 11. Study Bot Query
  const handleAskStudyBot = async (customQuery?: string) => {
    const q = customQuery !== undefined ? customQuery : studyBot.userQuery;
    const excerpt = studyBot.excerpt;
    if (!excerpt) return;

    setStudyBot(prev => ({ ...prev, loading: true, answer: null }));

    try {
      const res = await fetch('/api/studybot/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          textExcerpt: truncateHighlightForStudyBot(excerpt),
          userQuery:
            q || 'Explain this highlighted concept simply and give 2 key study takeaways.',
          documentName: activeDocMeta?.name || 'PDF Document',
        }),
      });

      const data = await res.json();
      setStudyBot(prev => ({
        ...prev,
        loading: false,
        answer: data.answer || 'No response returned.',
        source: data.source || 'gemini',
      }));
    } catch (err: unknown) {
      console.warn('Study Bot fetch error:', err);
      setStudyBot(prev => ({
        ...prev,
        loading: false,
        answer: `Core Concept Breakdown\n\nHighlighted Passage:\n"${excerpt.slice(0, 160)}..."\n\nKey Takeaways:\n- Connect this passage to the surrounding section in ${activeDocMeta?.name || 'your PDF'}.\n- Write a quick 1-sentence summary in Notes (shortcut N) for active recall.`,
        source: 'offline',
      }));
    }
  };

  const handleOpenStudyBotFromPrompt = (excerpt: string) => {
    setFloatingPrompt(null);
    setStudyBot({
      open: true,
      excerpt,
      userQuery: '',
      loading: false,
      answer: null,
      source: null,
    });
  };

  if (!open) return null;

  const pageAnnotationCount = (annotations[currentPage] || []).length;

  return (
    <div
      className="pop pdfstudio-pop window-embedded flex flex-col h-full overflow-hidden text-white bg-[#0e101c]/95 select-none"
      id="pdfStudioPopover"
      data-testid="pdfStudioWindowContent"
      aria-label="PDF Studio Reader & Annotator"
    >
      {/* Top Toolbar: Mobile-first 2-row responsive structure */}
      <div className="flex flex-col gap-1.5 px-2.5 sm:px-3 py-2 border-b border-white/10 bg-black/45 shrink-0">
        {/* Row 1: Document Management & Primary Actions */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <label
              htmlFor="pdfUploadInput"
              title="Upload PDF from device (stored locally in IndexedDB)"
              className="flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-[32px] px-2.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/12 text-xs font-medium cursor-pointer transition-colors shrink-0"
              data-testid="pdfUploadBtn"
            >
              <Icon name="upload" className="w-3.5 h-3.5 text-white/85" />
              <span>Upload</span>
            </label>
            <input
              id="pdfUploadInput"
              type="file"
              accept=".pdf,application/pdf"
              onChange={handleFileUpload}
              className="hidden"
            />

            {docsList.length > 0 && (
              <select
                value={activeDocId || ''}
                onChange={e => selectDocument(e.target.value)}
                aria-label="Select active document"
                className="min-h-[36px] sm:min-h-[32px] min-w-0 flex-1 max-w-[260px] px-2 rounded-lg bg-white/[0.06] border border-white/12 text-xs text-white/90 truncate focus:outline-none focus:border-[var(--accent)]"
                data-testid="pdfDocSelector"
              >
                {docsList.map(doc => (
                  <option key={doc.id} value={doc.id} className="bg-[#121422] text-white">
                    {doc.name} ({formatPdfBytes(doc.sizeBytes)})
                  </option>
                ))}
              </select>
            )}

            {activeDocMeta && (
              <button
                type="button"
                onClick={e => handleDeleteDoc(activeDocMeta.id, e)}
                title="Delete document from local storage"
                aria-label="Delete document"
                className="min-w-[36px] min-h-[36px] sm:min-w-[32px] sm:min-h-[32px] rounded-lg flex items-center justify-center text-white/45 hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
                data-testid="pdfDeleteDocBtn"
              >
                <Icon name="trash" className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSearchOpen(prev => !prev);
                if (searchOpen) setSearchResults([]);
              }}
              disabled={!activeDocId}
              title="Search inside PDF (Ctrl+F)"
              aria-label="Search PDF"
              aria-pressed={searchOpen}
              data-testid="pdfFindBtn"
              className={`min-w-[36px] min-h-[36px] sm:min-w-[32px] sm:min-h-[32px] px-2 rounded-lg flex items-center justify-center gap-1 text-xs border transition-colors disabled:opacity-35 ${
                searchOpen
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-transparent'
                  : 'bg-white/[0.06] border-white/10 text-white/75 hover:text-white hover:bg-white/[0.12]'
              }`}
            >
              <Icon name="search" className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Find</span>
            </button>

            <button
              type="button"
              onClick={handleToggleNightReader}
              title={nightReader ? 'Disable Night Reader' : 'Enable Night Reader (inverted dark reading mode)'}
              aria-label="Night Reader toggle"
              aria-pressed={nightReader}
              data-testid="pdfNightReaderBtn"
              className={`flex items-center gap-1 min-h-[36px] sm:min-h-[32px] px-2.5 rounded-lg text-xs font-medium border transition-colors ${
                nightReader
                  ? 'bg-indigo-600/35 border-indigo-400/50 text-indigo-200'
                  : 'bg-white/[0.06] border-white/10 text-white/75 hover:text-white hover:bg-white/[0.12]'
              }`}
            >
              <Icon name={nightReader ? 'moon' : 'sun'} className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Night</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadEditedPdf}
              disabled={exporting || !activeDocBytes}
              title="Export annotated PDF"
              aria-label="Download edited PDF"
              data-testid="pdfDownloadBtn"
              className="flex items-center gap-1.5 min-h-[36px] sm:min-h-[32px] px-2.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/12 text-xs font-semibold text-white transition-all disabled:opacity-40"
            >
              <Icon name="download" className="w-3.5 h-3.5 text-white/90" />
              <span className="hidden sm:inline">{exporting ? 'Saving…' : 'Export'}</span>
            </button>
          </div>
        </div>

        {/* Row 2: Annotation Tools, Page Stepper & Zoom Strip (wraps cleanly on narrow phones so Prev/Next & Zoom are never hidden) */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pb-0.5">
          <div className="flex items-center gap-1.5 shrink-0 max-w-full overflow-x-auto no-scrollbar">
            <div
              className="flex items-center gap-0.5 p-0.5 rounded-lg bg-white/[0.06] border border-white/10"
              role="toolbar"
              aria-label="Annotation tools"
            >
              <button
                type="button"
                title="Select & Read text"
                aria-label="Select mode"
                aria-pressed={activeTool === 'select'}
                onClick={() => setActiveTool('select')}
                data-testid="pdfToolSelect"
                className={`min-w-[32px] min-h-[32px] sm:min-w-[28px] sm:min-h-[28px] rounded-md flex items-center justify-center text-xs transition-colors ${
                  activeTool === 'select'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-sm'
                    : 'text-white/65 hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon name="target" className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                title="Highlight area"
                aria-label="Highlight tool"
                aria-pressed={activeTool === 'highlight'}
                onClick={() => setActiveTool('highlight')}
                data-testid="pdfToolHighlight"
                className={`min-w-[32px] min-h-[32px] sm:min-w-[28px] sm:min-h-[28px] rounded-md flex items-center justify-center text-xs transition-colors ${
                  activeTool === 'highlight'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-sm'
                    : 'text-white/65 hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon name="highlighter" className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                title="Add text note"
                aria-label="Text box tool"
                aria-pressed={activeTool === 'text'}
                onClick={() => setActiveTool('text')}
                data-testid="pdfToolText"
                className={`min-w-[32px] min-h-[32px] sm:min-w-[28px] sm:min-h-[28px] rounded-md flex items-center justify-center text-xs transition-colors ${
                  activeTool === 'text'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-sm'
                    : 'text-white/65 hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon name="type" className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                title="Freehand pen"
                aria-label="Freehand draw tool"
                aria-pressed={activeTool === 'draw'}
                onClick={() => setActiveTool('draw')}
                data-testid="pdfToolDraw"
                className={`min-w-[32px] min-h-[32px] sm:min-w-[28px] sm:min-h-[28px] rounded-md flex items-center justify-center text-xs transition-colors ${
                  activeTool === 'draw'
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-sm'
                    : 'text-white/65 hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon name="pen" className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                title="Eraser"
                aria-label="Eraser tool"
                aria-pressed={activeTool === 'eraser'}
                onClick={() => setActiveTool('eraser')}
                data-testid="pdfToolEraser"
                className={`min-w-[32px] min-h-[32px] sm:min-w-[28px] sm:min-h-[28px] rounded-md flex items-center justify-center text-xs transition-colors ${
                  activeTool === 'eraser'
                    ? 'bg-rose-500 text-white shadow-sm'
                    : 'text-white/65 hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon name="eraser" className="w-3.5 h-3.5" />
              </button>

              {/* Color Swatches */}
              <div className="flex items-center gap-1.5 px-2 ml-1 border-l border-white/10">
                {PDF_ANNOTATION_COLORS.map(c => (
                  <button
                    key={c.id}
                    type="button"
                    title={c.label}
                    aria-label={c.label}
                    onClick={() => setActiveColor(c.hex)}
                    style={{ backgroundColor: c.hex }}
                    className={`w-4 h-4 rounded-full transition-transform shrink-0 ${
                      activeColor === c.hex
                        ? 'scale-115 ring-2 ring-white shadow-sm'
                        : 'opacity-75 hover:opacity-100 hover:scale-110'
                    }`}
                  />
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              title="Undo last annotation (Ctrl+Z)"
              aria-label="Undo annotation"
              data-testid="pdfUndoBtn"
              className="min-w-[32px] min-h-[32px] sm:min-w-[28px] sm:min-h-[28px] rounded-lg bg-white/[0.06] border border-white/10 flex items-center justify-center text-white/75 hover:text-white hover:bg-white/12 disabled:opacity-30 disabled:pointer-events-none"
            >
              <Icon name="undo" className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Right Cluster: Always-accessible Page Stepper + Zoom & Fit Width */}
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            {activeDocId && (
              <div
                className="flex items-center gap-0.5 rounded-lg bg-white/[0.06] border border-white/10 p-0.5 shrink-0"
                aria-label="Quick page navigation"
              >
                <button
                  type="button"
                  onClick={() => handlePageChange(currentPage - 1)}
                  disabled={currentPage <= 1}
                  title="Previous Page (←)"
                  aria-label="Previous page (top)"
                  data-testid="pdfTopPrevPageBtn"
                  className="min-w-[30px] min-h-[30px] sm:min-w-[26px] sm:min-h-[26px] rounded-md flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none"
                >
                  <Icon name="arrowLeft" className="w-3.5 h-3.5" />
                </button>
                <span className="px-1.5 text-[11px] font-mono tabular-nums text-white/85 whitespace-nowrap">
                  {currentPage}/{numPages}
                </span>
                <button
                  type="button"
                  onClick={() => handlePageChange(currentPage + 1)}
                  disabled={currentPage >= numPages}
                  title="Next Page (→)"
                  aria-label="Next page (top)"
                  data-testid="pdfTopNextPageBtn"
                  className="min-w-[30px] min-h-[30px] sm:min-w-[26px] sm:min-h-[26px] rounded-md flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none"
                >
                  <Icon name="arrowLeft" className="w-3.5 h-3.5 rotate-180" />
                </button>
              </div>
            )}

            <div className="flex items-center gap-0.5 rounded-lg bg-white/[0.06] border border-white/10 p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => handleZoomChange(zoom - 0.15)}
                disabled={zoom <= PDF_MIN_ZOOM || !activeDocId}
                title="Zoom Out"
                aria-label="Zoom out"
                data-testid="pdfZoomOutBtn"
                className="min-w-[30px] min-h-[30px] sm:min-w-[26px] sm:min-h-[26px] rounded-md flex items-center justify-center text-white/75 hover:text-white disabled:opacity-30 disabled:pointer-events-none"
              >
                <Icon name="zoomOut" className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => handleZoomChange(PDF_DEFAULT_ZOOM)}
                disabled={!activeDocId}
                title="Reset Zoom to 100%"
                data-testid="pdfZoomResetBtn"
                className="px-1.5 min-h-[30px] sm:min-h-[26px] text-[11px] font-mono tabular-nums font-medium text-white/85 hover:text-white disabled:opacity-40"
              >
                {Math.round(zoom * 100)}%
              </button>

              <button
                type="button"
                onClick={() => handleZoomChange(zoom + 0.15)}
                disabled={zoom >= PDF_MAX_ZOOM || !activeDocId}
                title="Zoom In"
                aria-label="Zoom in"
                data-testid="pdfZoomInBtn"
                className="min-w-[30px] min-h-[30px] sm:min-w-[26px] sm:min-h-[26px] rounded-md flex items-center justify-center text-white/75 hover:text-white disabled:opacity-30 disabled:pointer-events-none"
              >
                <Icon name="zoomIn" className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={handleFitWidth}
                disabled={!activeDocId}
                title="Fit page width"
                aria-label="Fit width"
                data-testid="pdfFitWidthBtn"
                className="min-w-[30px] min-h-[30px] sm:min-w-[26px] sm:min-h-[26px] px-1.5 rounded-md flex items-center justify-center gap-1 text-[11px] text-white/75 hover:text-white hover:bg-white/10 border-l border-white/10 disabled:opacity-30 disabled:pointer-events-none"
              >
                <Icon name="fitWidth" className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Fit</span>
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible In-PDF Search Bar */}
        {searchOpen && activeDocId && (
          <div className="flex flex-col gap-1.5 pt-1 border-t border-white/10">
            <div className="flex items-center gap-1.5">
              <input
                type="search"
                autoFocus
                value={searchQuery}
                onChange={e => handleSearchPdf(e.target.value)}
                placeholder="Find text across all pages…"
                aria-label="Search text inside PDF"
                data-testid="pdfSearchInput"
                className="flex-1 h-8 px-2.5 rounded-lg bg-white/[0.07] border border-white/15 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-[var(--accent)]"
              />
              <span className="text-[11px] text-white/55 tabular-nums shrink-0 px-1">
                {searchingPdf
                  ? 'Searching…'
                  : searchQuery.trim()
                  ? `${searchResults.reduce((sum, m) => sum + m.matchCount, 0)} matches`
                  : ''}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSearchOpen(false);
                  setSearchQuery('');
                  setSearchResults([]);
                }}
                aria-label="Close search"
                className="w-7 h-7 rounded-md flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10"
              >
                <Icon name="x" className="w-3.5 h-3.5" />
              </button>
            </div>
            {searchResults.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {searchResults.map(m => (
                  <button
                    key={m.page}
                    type="button"
                    onClick={() => handlePageChange(m.page)}
                    data-testid={`pdfSearchMatch-${m.page}`}
                    className={`px-2 py-1 rounded-md text-[11px] border shrink-0 transition-colors ${
                      currentPage === m.page
                        ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-transparent font-semibold'
                        : 'bg-white/[0.06] border-white/10 text-white/80 hover:bg-white/12'
                    }`}
                  >
                    Page {m.page} ({m.matchCount})
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Body Workspace below Top Toolbar (keeps toolbar interactive while Study Bot is open) */}
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Main Reading Canvas Viewport with Native 2D Touch Scrubbing, Mouse Margin Pan & Pinch-Zoom */}
      <div
        ref={containerRef}
        onPointerDown={e => {
          if (e.pointerType !== 'mouse' || e.button !== 0) return;
          const el = containerRef.current;
          if (!el) return;
          if (e.target !== el) return;
          panStateRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            scrollLeft: el.scrollLeft,
            scrollTop: el.scrollTop,
          };
          try {
            el.setPointerCapture(e.pointerId);
          } catch {}
        }}
        onPointerMove={e => {
          const pan = panStateRef.current;
          const el = containerRef.current;
          if (!pan || !el) return;
          el.scrollLeft = pan.scrollLeft - (e.clientX - pan.startX);
          el.scrollTop = pan.scrollTop - (e.clientY - pan.startY);
        }}
        onPointerUp={e => {
          if (!panStateRef.current) return;
          panStateRef.current = null;
          try {
            containerRef.current?.releasePointerCapture(e.pointerId);
          } catch {}
        }}
        onPointerCancel={e => {
          if (!panStateRef.current) return;
          panStateRef.current = null;
          try {
            containerRef.current?.releasePointerCapture(e.pointerId);
          } catch {}
        }}
        className="relative flex-1 min-h-0 overflow-auto flex items-start p-2.5 sm:p-4 bg-[#080911]/90 custom-scrollbar touch-pan-x touch-pan-y overscroll-contain"
        data-testid="pdfViewerScrollArea"
      >
        {(loadingDoc || renderingPage) && (
          <div className="absolute top-3 right-3 flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#121422]/90 border border-white/15 z-20 text-[11px] text-white/75 shadow-lg pointer-events-none">
            <span className="w-3.5 h-3.5 border-2 border-white/25 border-t-[var(--accent)] rounded-full animate-spin" />
            <span>{loadingDoc ? 'Opening PDF…' : 'Rendering…'}</span>
          </div>
        )}

        {!activeDocId || docsList.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center max-w-md p-6 sm:p-8 m-auto rounded-2xl bg-white/[0.03] border border-white/10 shadow-xl">
            <span className="w-12 h-12 rounded-2xl bg-white/[0.06] border border-white/10 flex items-center justify-center mb-3 text-white/75">
              <Icon name="fileText" className="w-6 h-6" />
            </span>
            <h3 className="text-base font-semibold text-white mb-1">No Document Selected</h3>
            <p className="text-xs text-white/55 mb-5 leading-relaxed">
              Upload any PDF from your device to read, highlight, annotate with text and ink, and ask
              the AI Study Bot. Files are saved locally in IndexedDB so large textbooks persist across
              reloads.
            </p>

            <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full">
              <label
                htmlFor="pdfEmptyUploadInput"
                className="w-full flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold cursor-pointer hover:brightness-110 active:scale-[0.98] transition-all shadow-md"
              >
                <Icon name="upload" className="w-4 h-4" />
                <span>Upload PDF</span>
              </label>
              <input
                id="pdfEmptyUploadInput"
                type="file"
                accept=".pdf,application/pdf"
                onChange={handleFileUpload}
                className="hidden"
              />

              <button
                type="button"
                onClick={handleLoadSampleStudyGuide}
                data-testid="pdfLoadSampleGuideBtn"
                className="w-full flex items-center justify-center gap-1.5 h-10 px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/12 text-xs font-medium text-white transition-colors"
              >
                <Icon name="bulb" className="w-4 h-4 text-amber-300" />
                <span>Load Sample Guide</span>
              </button>
            </div>
          </div>
        ) : (
          <div
            ref={pageWrapperRef}
            onClick={handleSelectModeTap}
            className={`relative mx-auto shrink-0 rounded-md shadow-2xl border border-black/30 ${
              nightReader ? 'bg-[#121420]' : 'bg-white'
            }`}
          >
            {/* 1. Underlying PDF Render Canvas (Night Reader invert filter isolated strictly to document canvas) */}
            <canvas
              ref={canvasRef}
              className="block rounded-sm pointer-events-none transition-[filter] duration-200"
              style={{
                filter: nightReader ? 'invert(0.92) hue-rotate(180deg) contrast(1.08)' : undefined,
              }}
              data-testid="pdfRenderCanvas"
            />

            {/* 2. pdfjs-dist TextLayer DOM Node (topmost in select mode so native scroll & text selection work on desktop & mobile) */}
            <div
              ref={textLayerRef}
              className="textLayer absolute inset-0 select-text overflow-hidden"
              style={{
                zIndex: activeTool === 'select' ? 20 : 5,
                pointerEvents: activeTool === 'select' ? 'auto' : 'none',
              }}
            />

            {/* 3. Interactive Annotations Canvas Overlay (stays pointer-events-none in Select mode so mobile scrolling works cleanly) */}
            <canvas
              ref={overlayCanvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className={`absolute inset-0 ${
                activeTool === 'select'
                  ? 'z-10 pointer-events-none'
                  : 'z-20 pointer-events-auto touch-none cursor-crosshair'
              }`}
              data-testid="pdfOverlayCanvas"
            />

            {/* 4. Active Inline Text Box Input (clamped away from right/bottom edge) */}
            {inlineTextInput && overlayCanvasRef.current && (
              <div
                className="absolute z-30 flex items-center gap-1.5 bg-[#121422] border border-white/25 p-1.5 rounded-lg shadow-2xl"
                style={{
                  left: `${Math.min(inlineTextInput.x, 0.52) * (overlayCanvasRef.current.clientWidth || 1)}px`,
                  top: `${Math.min(inlineTextInput.y, 0.86) * (overlayCanvasRef.current.clientHeight || 1)}px`,
                }}
              >
                <input
                  type="text"
                  autoFocus
                  placeholder="Type note and hit Enter…"
                  value={inlineTextInput.text}
                  onChange={e =>
                    setInlineTextInput(prev => (prev ? { ...prev, text: e.target.value } : null))
                  }
                  onKeyDown={e => {
                    if (e.key === 'Enter') handleCommitInlineText();
                    if (e.key === 'Escape') setInlineTextInput(null);
                  }}
                  className="h-8 px-2 text-xs bg-black/60 border border-white/20 rounded text-white focus:outline-none focus:border-[var(--accent)] w-44 sm:w-52"
                />
                <button
                  type="button"
                  onClick={handleCommitInlineText}
                  className="h-8 px-2.5 rounded bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold"
                >
                  OK
                </button>
              </div>
            )}
          </div>
        )}

        {/* Floating Contextual Action Bar ("Ask Study Bot" + Delete annotation) */}
        {floatingPrompt && (
          <div
            className="fixed z-40 flex items-center gap-1 p-1 rounded-full bg-[#13162a]/95 backdrop-blur-md text-white shadow-2xl border border-white/20"
            style={{
              left: `${floatingPrompt.x}px`,
              top: `${floatingPrompt.y}px`,
            }}
          >
            {floatingPrompt.excerpt && (
              <button
                type="button"
                onClick={() => handleOpenStudyBotFromPrompt(floatingPrompt.excerpt!)}
                data-testid="floatingAskStudyBotBtn"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Icon name="sparkles" className="w-3.5 h-3.5 text-amber-200" />
                <span>Ask Study Bot</span>
              </button>
            )}
            {floatingPrompt.annotationId && (
              <button
                type="button"
                onClick={() => handleDeleteAnnotationById(floatingPrompt.annotationId!)}
                aria-label="Delete selected annotation"
                title="Delete selected annotation"
                className="flex items-center justify-center w-7 h-7 rounded-full text-white/70 hover:text-rose-300 hover:bg-rose-500/20 transition-colors"
              >
                <Icon name="trash" className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom Page Navigation & Document Metadata (clean unboxed text + tabular-nums) */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-white/10 bg-black/55 shrink-0 text-xs">
        <div className="flex items-center gap-1.5 text-white/55 truncate min-w-0">
          <span className="truncate">{activeDocMeta?.name || 'No document'}</span>
          {activeDocMeta && (
            <span className="shrink-0 tabular-nums hidden sm:inline">
              · {pageAnnotationCount} {pageAnnotationCount === 1 ? 'note' : 'notes'}
            </span>
          )}
        </div>

        {/* Page Jump Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => handlePageChange(currentPage - 1)}
            disabled={currentPage <= 1 || !activeDocId}
            title="Previous Page (←)"
            aria-label="Previous page"
            data-testid="pdfPrevPageBtn"
            className="min-w-[34px] min-h-[34px] sm:min-w-[28px] sm:min-h-[28px] rounded-md flex items-center justify-center text-white/75 hover:text-white disabled:opacity-30 disabled:pointer-events-none hover:bg-white/10"
          >
            <Icon name="arrowLeft" className="w-3.5 h-3.5" />
          </button>

          <form
            onSubmit={e => {
              e.preventDefault();
              const p = parseInt(pageInputVal, 10);
              if (!Number.isNaN(p)) handlePageChange(p);
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="number"
              min={1}
              max={numPages}
              value={pageInputVal}
              onChange={e => setPageInputVal(e.target.value)}
              onBlur={() => {
                const p = parseInt(pageInputVal, 10);
                if (!Number.isNaN(p)) handlePageChange(p);
                else setPageInputVal(String(currentPage));
              }}
              aria-label="Current page number"
              data-testid="pdfPageInput"
              className="w-11 h-8 sm:h-7 text-center rounded-md bg-white/[0.08] border border-white/15 text-white font-mono tabular-nums text-xs focus:outline-none focus:border-[var(--accent)] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <span className="text-white/45 font-mono tabular-nums">/ {numPages}</span>
          </form>

          <button
            type="button"
            onClick={() => handlePageChange(currentPage + 1)}
            disabled={currentPage >= numPages || !activeDocId}
            title="Next Page (→)"
            aria-label="Next page"
            data-testid="pdfNextPageBtn"
            className="min-w-[34px] min-h-[34px] sm:min-w-[28px] sm:min-h-[28px] rounded-md flex items-center justify-center text-white/75 hover:text-white disabled:opacity-30 disabled:pointer-events-none hover:bg-white/10"
          >
            <Icon name="arrowLeft" className="w-3.5 h-3.5 rotate-180" />
          </button>
        </div>
      </div>

      {/* Study Bot Tutor Panel: Bottom Sheet on Mobile (< sm), Side Drawer below toolbar on Desktop */}
      {studyBot.open && (
        <div
          className="absolute inset-x-0 bottom-0 h-[88%] rounded-t-2xl border-t sm:inset-y-0 sm:right-0 sm:left-auto sm:h-full sm:w-96 sm:rounded-none sm:border-t-0 sm:border-l bg-[#101222]/98 backdrop-blur-2xl border-white/15 p-3 sm:p-4 flex flex-col gap-2 sm:gap-3 shadow-2xl z-30"
          data-testid="pdfStudyBotPanel"
        >
          {/* Mobile sheet grabber handle */}
          <div className="w-10 h-1 rounded-full bg-white/20 mx-auto -mt-0.5 sm:hidden shrink-0" />

          <div className="flex items-center justify-between pb-1.5 sm:pb-2 border-b border-white/10 shrink-0">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                <Icon name="sparkles" className="w-3.5 h-3.5" />
              </span>
              <h4 className="text-xs font-semibold text-white">Peakus Study Bot</h4>
            </div>
            <button
              type="button"
              onClick={() => setStudyBot(prev => ({ ...prev, open: false }))}
              aria-label="Close Study Bot"
              className="w-8 h-8 sm:w-7 sm:h-7 rounded-md flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10"
            >
              <Icon name="x" className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Highlighted Excerpt Preview */}
          <div className="p-2 sm:p-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white/80 max-h-14 sm:max-h-24 overflow-y-auto custom-scrollbar shrink-0">
            <span className="text-[11px] font-medium text-amber-300 block mb-0.5">
              Selected Passage
            </span>
            <p className="italic text-white/75 leading-relaxed">
              "{truncateHighlightForStudyBot(studyBot.excerpt, 280)}"
            </p>
          </div>

          {/* Quick Action Buttons */}
          <div className="flex flex-wrap gap-1.5 shrink-0">
            {[
              'Explain simply',
              'Key takeaways',
              'Quiz me on this',
              'Memory hook',
            ].map(prompt => (
              <button
                key={prompt}
                type="button"
                onClick={() => {
                  setStudyBot(prev => ({ ...prev, userQuery: prompt }));
                  handleAskStudyBot(prompt);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] text-white/80 hover:text-white transition-colors"
              >
                {prompt}
              </button>
            ))}
          </div>

          {/* Custom Question Form */}
          <form
            onSubmit={e => {
              e.preventDefault();
              handleAskStudyBot();
            }}
            className="flex items-center gap-1.5 shrink-0"
          >
            <input
              type="text"
              placeholder="Ask anything about this passage…"
              value={studyBot.userQuery}
              onChange={e => setStudyBot(prev => ({ ...prev, userQuery: e.target.value }))}
              className="flex-1 h-9 sm:h-8 px-2.5 rounded-lg bg-white/[0.06] border border-white/12 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-[var(--accent)]"
              data-testid="pdfStudyBotInput"
            />
            <button
              type="submit"
              disabled={studyBot.loading}
              data-testid="pdfStudyBotSubmitBtn"
              className="h-9 sm:h-8 px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold disabled:opacity-40"
            >
              Ask
            </button>
          </form>

          {/* Answer Area */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 rounded-xl bg-black/40 border border-white/10 text-xs leading-relaxed text-white/90 custom-scrollbar">
            {studyBot.loading ? (
              <div className="flex items-center gap-2 text-white/60 py-4 justify-center">
                <span className="w-4 h-4 border-2 border-white/20 border-t-[var(--accent)] rounded-full animate-spin" />
                <span>{getRandomThinkingVerb()}…</span>
              </div>
            ) : studyBot.answer ? (
              <div className="space-y-1.5">
                {renderFormattedStudyBotText(studyBot.answer)}
                {studyBot.source === 'offline' && (
                  <p className="text-[11px] text-white/45 pt-2 mt-2 border-t border-white/10">
                    Tip: Add GEMINI_API_KEY on the server to unlock live Gemini tutor responses.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-white/45 text-center py-6">
                Tap a prompt above or ask a question for an instant explanation.
              </p>
            )}
          </div>

          {studyBot.answer && onAppendToNotes && (
            <button
              type="button"
              onClick={() => {
                onAppendToNotes(
                  `\n\n### Study Note (${activeDocMeta?.name || 'PDF'})\n${studyBot.answer}`
                );
                onToast('Appended explanation to Quick Notes (shortcut N)!');
              }}
              data-testid="pdfStudyBotSaveNoteBtn"
              className="flex items-center justify-center gap-1.5 h-9 sm:h-8 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/12 text-xs font-medium text-white transition-colors shrink-0"
            >
              <Icon name="pencil" className="w-3.5 h-3.5 text-white/75" />
              <span>Save to Quick Notes</span>
            </button>
          )}
        </div>
      )}
      </div>
    </div>
  );
};

function renderInlineFormattedRuns(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic text-indigo-200/90">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderFormattedStudyBotText(answer: string): React.ReactNode {
  const lines = answer.split('\n');
  return lines.map((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) return <div key={idx} className="h-1" />;
    if (line.startsWith('### ') || line.startsWith('## ')) {
      return (
        <h5 key={idx} className="text-xs font-semibold text-indigo-200 pt-1">
          {line.replace(/^#{2,3}\s+/, '')}
        </h5>
      );
    }
    if (line.startsWith('> ')) {
      return (
        <blockquote
          key={idx}
          className="pl-2.5 border-l-2 border-amber-400/60 text-white/75 italic text-[11px] my-1"
        >
          {renderInlineFormattedRuns(line.slice(2))}
        </blockquote>
      );
    }
    if (line.startsWith('- ') || line.startsWith('* ')) {
      return (
        <div key={idx} className="flex items-start gap-1.5 pl-1">
          <span className="text-indigo-300 mt-0.5">•</span>
          <span className="flex-1">{renderInlineFormattedRuns(line.slice(2))}</span>
        </div>
      );
    }
    return <p key={idx}>{renderInlineFormattedRuns(line)}</p>;
  });
}
