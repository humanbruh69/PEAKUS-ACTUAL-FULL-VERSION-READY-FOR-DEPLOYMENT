import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

let workerConfigured = false;
let mainThreadWorkerLoaded = false;

export function ensurePdfJsWorkerConfigured(): void {
  if (typeof window === 'undefined' || workerConfigured) return;
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  workerConfigured = true;
}

async function enableBundledMainThreadWorker(): Promise<void> {
  if (mainThreadWorkerLoaded) return;
  const workerModule = await import('pdfjs-dist/build/pdf.worker.min.mjs');
  (globalThis as unknown as { pdfjsWorker?: unknown }).pdfjsWorker = workerModule;
  mainThreadWorkerLoaded = true;
}

/**
 * Loads a PDFDocumentProxy reliably across Vite dev/prod, Cloud Run proxies,
 * and mobile WebViews. Always clones the source Uint8Array so transferring to a
 * Web Worker never detaches the caller's original buffer (needed for pdf-lib export).
 */
export async function loadPdfProxyResilient(
  bytes: Uint8Array
): Promise<pdfjsLib.PDFDocumentProxy> {
  ensurePdfJsWorkerConfigured();

  try {
    const task = pdfjsLib.getDocument({
      data: bytes.slice(),
      verbosity: pdfjsLib.VerbosityLevel.ERRORS,
    });
    return await task.promise;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err || '');
    const isWorkerFailure =
      /worker|dynamically imported module|failed to fetch|importScripts/i.test(msg);
    if (!isWorkerFailure && mainThreadWorkerLoaded) {
      throw err;
    }

    // Fallback: load worker handler inside bundled module scope so dynamic URL
    // imports (e.g. `?import` on proxies or restricted iframes) are never needed.
    await enableBundledMainThreadWorker();
    const retryTask = pdfjsLib.getDocument({
      data: bytes.slice(),
      verbosity: pdfjsLib.VerbosityLevel.ERRORS,
    });
    return await retryTask.promise;
  }
}

export function destroyPdfProxy(proxy: pdfjsLib.PDFDocumentProxy | null | undefined): void {
  if (!proxy) return;
  try {
    const maybeDestroy = (proxy as unknown as { destroy?: () => Promise<void> | void }).destroy;
    if (typeof maybeDestroy === 'function') {
      void maybeDestroy.call(proxy);
    } else {
      void proxy.cleanup();
    }
  } catch {
    // ignore cleanup errors on already-disposed PDF proxies
  }
}
