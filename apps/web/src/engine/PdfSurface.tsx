import { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';

// Local Vite-bundled worker for offline PWA reliability
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

interface PdfSurfaceProps {
  url: string;
  pageNumber: number;
  darkMode?: boolean;
  onPageCount?: (count: number) => void;
}

export default function PdfSurface({ url, pageNumber, darkMode = false, onPageCount }: PdfSurfaceProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let loadedDoc: pdfjsLib.PDFDocumentProxy | null = null;

    const loadingTask = pdfjsLib.getDocument({ url, withCredentials: true });
    loadingTask.promise
      .then((doc) => {
        if (cancelled) {
          doc.destroy();
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        onPageCount?.(doc.numPages);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message ?? 'Failed to load PDF');
      });

    return () => {
      cancelled = true;
      loadedDoc?.destroy();
    };
  }, [url, onPageCount]);

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    const canvas = canvasRef.current;
    let renderTask: pdfjsLib.RenderTask | null = null;
    let activePage: pdfjsLib.PDFPageProxy | null = null;
    let cancelled = false;

    pdfDoc.getPage(Math.min(Math.max(1, pageNumber), pdfDoc.numPages)).then((page) => {
      if (cancelled) {
        page.cleanup();
        return;
      }
      activePage = page;
      const viewport = page.getViewport({ scale: 1.5 });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = '100%';
      canvas.style.height = 'auto';

      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      renderTask = page.render({
        canvasContext: ctx,
        canvas,
        viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
      });

      renderTask.promise.catch(() => {
        // Cancelled on rapid page switch
      });
    });

    return () => {
      cancelled = true;
      renderTask?.cancel();
      activePage?.cleanup();
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [pdfDoc, pageNumber]);

  if (error) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-sm text-[#B91C1C]">
        {error}
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      style={darkMode ? { filter: 'invert(0.88) hue-rotate(180deg)' } : undefined}
      className={`block w-full rounded shadow-xs ${darkMode ? 'bg-[#141417]' : 'bg-white'}`}
    />
  );
}
