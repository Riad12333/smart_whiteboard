import React, { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { ChevronLeft, ChevronRight, ImagePlus, Maximize, Minimize2, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingSkeleton } from "@/components/ui/DesignSystem";
import { idbGetFile } from "@/services/storage";
import { LibraryDocument } from "@/services/mock/types";

// Configure local worker bundled by Vite
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

interface PdfViewerPanelProps {
  doc: LibraryDocument | null;
  onExtractImageToCanvas: (dataUrl: string) => void;
  onPageTextExtracted?: (text: string) => void;
}

type FitMode = "page" | "width" | "manual";

export const PdfViewerPanel: React.FC<PdfViewerPanelProps> = ({ doc, onExtractImageToCanvas, onPageTextExtracted }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const activeRenderRef = useRef<pdfjsLib.RenderTask | null>(null);

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [numPages, setNumPages] = useState(0);
  const [fitMode, setFitMode] = useState<FitMode>("page");
  const [scale, setScale] = useState(1);
  const [effectiveScale, setEffectiveScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFallbackUrl, setImgFallbackUrl] = useState<string | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    setPageInput(String(pageNum));
  }, [pageNum]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      setBoxSize({ w: el.clientWidth, h: el.clientHeight });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc]);

  useEffect(() => {
    let cancelled = false;
    setPdfDoc(null);
    setImgFallbackUrl(null);
    setError(null);
    setPageNum(1);
    setNumPages(0);
    setFitMode("page");
    setScale(1);

    if (!doc) return;

    const load = async () => {
      setLoading(true);
      try {
        if (doc.type === "image") {
          if (doc.hasBinary) {
            const rec = await idbGetFile(doc.id);
            if (rec && !cancelled) setImgFallbackUrl(URL.createObjectURL(rec.blob));
          } else if (doc.sampleUrl && !cancelled) {
            setImgFallbackUrl(doc.sampleUrl);
          }
          setLoading(false);
          return;
        }

        if (doc.type === "pdf" && doc.hasBinary) {
          const rec = await idbGetFile(doc.id);
          if (!rec) throw new Error("Fichier PDF introuvable dans IndexedDB.");
          const buf = await rec.blob.arrayBuffer();
          const loaded = await pdfjsLib.getDocument({ data: buf }).promise;
          if (!cancelled) {
            setPdfDoc(loaded);
            setNumPages(loaded.numPages);
            setPageNum(1);
          }
        } else {
          setError("Importez un fichier PDF depuis la Bibliothèque pour le visualiser page par page.");
        }
      } catch (err: any) {
        if (!cancelled) setError(err?.message ?? "Erreur de lecture du document.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [doc]);

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;

    const renderPage = async () => {
      // Attendre l'annulation propre d'un rendu précédent avant de réutiliser le canvas
      if (activeRenderRef.current) {
        try {
          activeRenderRef.current.cancel();
          await activeRenderRef.current.promise.catch(() => {});
        } catch {
          // ignore
        }
        activeRenderRef.current = null;
      }
      if (cancelled) return;

      const page = await pdfDoc.getPage(pageNum);
      if (cancelled) return;

      const baseVp = page.getViewport({ scale: 1, rotation });
      const availW = Math.max(200, boxSize.w - 24);
      const availH = Math.max(200, boxSize.h - 24);

      let targetScale = scale;
      if (fitMode === "page" && boxSize.w > 0 && boxSize.h > 0) {
        targetScale = Math.min(availW / baseVp.width, availH / baseVp.height);
      } else if (fitMode === "width" && boxSize.w > 0) {
        targetScale = availW / baseVp.width;
      }
      targetScale = Math.max(0.25, Math.min(3.0, targetScale));
      setEffectiveScale(targetScale);

      const viewport = page.getViewport({ scale: targetScale, rotation });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const canvas = canvasRef.current;
      if (!canvas || cancelled) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const task = page.render({ canvasContext: ctx, viewport });
      activeRenderRef.current = task;
      await task.promise.catch(() => {});
      if (activeRenderRef.current === task) {
        activeRenderRef.current = null;
      }

      if (!cancelled && onPageTextExtracted) {
        try {
          const tc = await page.getTextContent();
          const txt = tc.items
            .map((it: any) => ("str" in it ? it.str : ""))
            .join(" ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 3000);
          onPageTextExtracted(txt);
        } catch {
          // ignore
        }
      }
    };

    renderPage();
    return () => {
      cancelled = true;
      if (activeRenderRef.current) {
        try {
          activeRenderRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pageNum, scale, fitMode, rotation, boxSize, onPageTextExtracted]);

  if (!doc) {
    return (
      <EmptyState
        title="Aucun document sélectionné"
        description="Choisissez un document dans la liste ou importez un PDF depuis la Bibliothèque."
      />
    );
  }

  const handleExtract = () => {
    if (doc.type === "image" && imgFallbackUrl) {
      onExtractImageToCanvas(imgFallbackUrl);
      return;
    }
    if (canvasRef.current) {
      onExtractImageToCanvas(canvasRef.current.toDataURL("image/png"));
    }
  };

  const commitPageJump = (e: React.FormEvent) => {
    e.preventDefault();
    const n = parseInt(pageInput, 10);
    if (Number.isFinite(n) && numPages > 0) {
      setPageNum(Math.max(1, Math.min(numPages, n)));
    } else {
      setPageInput(String(pageNum));
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--sc-surface)]">
      {/* Document Controls */}
      <div className="px-2.5 py-2 border-b border-[var(--sc-border)] flex flex-wrap items-center justify-between gap-1.5 sc-action-group">
        <span className="font-semibold text-xs truncate max-w-[140px]" title={doc.name}>
          {doc.name}
        </span>

        <div className="flex flex-wrap items-center gap-1 sc-action-group">
          {pdfDoc && (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={pageNum <= 1}
                onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                aria-label="Page précédente"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </Button>
              <form onSubmit={commitPageJump} className="inline-flex items-center gap-1">
                <input
                  type="text"
                  inputMode="numeric"
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value)}
                  onBlur={commitPageJump}
                  aria-label="Numéro de page PDF"
                  className="w-10 text-center text-xs font-semibold rounded-md border border-[var(--sc-border)] bg-[var(--sc-bg)] py-1 tabular-nums"
                />
                <span className="text-xs font-semibold text-[var(--sc-text-meta)] tabular-nums">/ {numPages}</span>
              </form>
              <Button
                size="sm"
                variant="secondary"
                disabled={pageNum >= numPages}
                onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
                aria-label="Page suivante"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant={fitMode === "page" ? "primary" : "secondary"}
            onClick={() => setFitMode("page")}
            title="Voir la page entière"
          >
            <Maximize className="w-3.5 h-3.5" />
            <span>Page</span>
          </Button>
          <Button
            size="sm"
            variant={fitMode === "width" ? "primary" : "secondary"}
            onClick={() => setFitMode("width")}
            title="Ajuster à la largeur"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            <span>Largeur</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setFitMode("manual");
              setScale(Math.max(0.4, Number((effectiveScale - 0.15).toFixed(2))));
            }}
            aria-label="Zoom arrière"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </Button>
          <span className="text-[11px] font-semibold px-1 tabular-nums text-[var(--sc-text-meta)]">
            {Math.round(effectiveScale * 100)}%
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setFitMode("manual");
              setScale(Math.min(3.0, Number((effectiveScale + 0.15).toFixed(2))));
            }}
            aria-label="Zoom avant"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setRotation((r) => (r + 90) % 360)} aria-label="Rotation">
            <RotateCw className="w-3.5 h-3.5" />
          </Button>
          <Button size="sm" variant="primary" onClick={handleExtract} actionId="pdf:extract">
            <ImagePlus className="w-3.5 h-3.5" />
            <span>Vers Tableau</span>
          </Button>
        </div>
      </div>

      {/* Document Viewport */}
      <div
        ref={viewportRef}
        className="flex-1 min-h-0 overflow-auto p-3 flex flex-col items-center bg-[var(--sc-bg)]"
      >
        {loading && <LoadingSkeleton label="Rendu haute qualité du document..." />}
        {error && <ErrorState message={error} />}
        {!loading && !error && doc.type === "image" && imgFallbackUrl && (
          <img
            src={imgFallbackUrl}
            alt={doc.name}
            style={{
              transform: fitMode === "manual" ? `scale(${scale}) rotate(${rotation}deg)` : `rotate(${rotation}deg)`,
              transformOrigin: "center center",
            }}
            className="my-auto max-w-full max-h-full object-contain rounded-lg shadow border border-[var(--sc-border)]"
          />
        )}
        {!loading && !error && pdfDoc && (
          <canvas ref={canvasRef} className="my-auto shadow-lg rounded-md bg-white border border-[var(--sc-border)] shrink-0" />
        )}
      </div>
    </div>
  );
};
