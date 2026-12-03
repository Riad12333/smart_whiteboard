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

const PdfPageItem: React.FC<{
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  fitMode: FitMode;
  manualScale: number;
  rotation: number;
  boxSize: { w: number; h: number };
  onRegisterRef: (pageNum: number, el: HTMLDivElement | null, canvas: HTMLCanvasElement | null) => void;
  onScaleComputed?: (s: number) => void;
  onTextExtracted?: (text: string) => void;
  isCurrent: boolean;
}> = ({
  pdfDoc,
  pageNumber,
  fitMode,
  manualScale,
  rotation,
  boxSize,
  onRegisterRef,
  onScaleComputed,
  onTextExtracted,
  isCurrent,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const [visible, setVisible] = useState(pageNumber <= 2);

  useEffect(() => {
    onRegisterRef(pageNumber, wrapRef.current, canvasRef.current);
    return () => onRegisterRef(pageNumber, null, null);
  }, [pageNumber, onRegisterRef]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setVisible(true);
      },
      { rootMargin: "500px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !canvasRef.current) return;
    let cancelled = false;

    const render = async () => {
      if (activeTaskRef.current) {
        try {
          activeTaskRef.current.cancel();
          await activeTaskRef.current.promise.catch(() => {});
        } catch {
          // ignore
        }
        activeTaskRef.current = null;
      }
      if (cancelled) return;

      const page = await pdfDoc.getPage(pageNumber);
      if (cancelled) return;

      const baseVp = page.getViewport({ scale: 1, rotation });
      const availW = Math.max(200, boxSize.w - 32);
      const availH = Math.max(200, boxSize.h - 32);

      let targetScale = manualScale;
      if (fitMode === "page" && boxSize.w > 0 && boxSize.h > 0) {
        targetScale = Math.min(availW / baseVp.width, availH / baseVp.height);
      } else if (fitMode === "width" && boxSize.w > 0) {
        targetScale = availW / baseVp.width;
      }
      targetScale = Math.max(0.25, Math.min(3.0, targetScale));
      if (isCurrent) onScaleComputed?.(targetScale);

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
      activeTaskRef.current = task;
      await task.promise.catch(() => {});
      if (activeTaskRef.current === task) activeTaskRef.current = null;

      if (!cancelled && isCurrent && onTextExtracted) {
        try {
          const tc = await page.getTextContent();
          const txt = tc.items
            .map((it: any) => ("str" in it ? it.str : ""))
            .join(" ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 3000);
          onTextExtracted(txt);
        } catch {
          // ignore
        }
      }
    };

    render();
    return () => {
      cancelled = true;
      if (activeTaskRef.current) {
        try {
          activeTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [visible, pdfDoc, pageNumber, fitMode, manualScale, rotation, boxSize, isCurrent, onScaleComputed, onTextExtracted]);

  return (
    <div ref={wrapRef} data-pdf-page={pageNumber} className="flex flex-col items-center gap-1 shrink-0">
      <canvas
        ref={canvasRef}
        className={`shadow-lg rounded-md bg-white border ${
          isCurrent ? "border-[var(--sc-accent)] ring-2 ring-[var(--sc-accent)]/25" : "border-[var(--sc-border)]"
        }`}
      />
      <span className="text-[10px] font-semibold text-[var(--sc-text-meta)]">Page {pageNumber}</span>
    </div>
  );
};

export const PdfViewerPanel: React.FC<PdfViewerPanelProps> = ({ doc, onExtractImageToCanvas, onPageTextExtracted }) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pageElsRef = useRef<Map<number, { wrap: HTMLDivElement | null; canvas: HTMLCanvasElement | null }>>(new Map());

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
    const update = () => setBoxSize({ w: el.clientWidth, h: el.clientHeight });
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

  const registerPageRef = React.useCallback(
    (pNum: number, wrap: HTMLDivElement | null, canvas: HTMLCanvasElement | null) => {
      if (!wrap && !canvas) {
        pageElsRef.current.delete(pNum);
      } else {
        pageElsRef.current.set(pNum, { wrap, canvas });
      }
    },
    []
  );

  const goToPage = (target: number) => {
    if (numPages <= 0) return;
    const clamped = Math.max(1, Math.min(numPages, target));
    setPageNum(clamped);
    const entry = pageElsRef.current.get(clamped);
    entry?.wrap?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleViewportScroll = () => {
    const vp = viewportRef.current;
    if (!vp || numPages === 0) return;
    const vpTop = vp.getBoundingClientRect().top;
    let closest = pageNum;
    let bestDist = Infinity;
    pageElsRef.current.forEach((val, pNum) => {
      if (!val.wrap) return;
      const dist = Math.abs(val.wrap.getBoundingClientRect().top - vpTop);
      if (dist < bestDist) {
        bestDist = dist;
        closest = pNum;
      }
    });
    if (closest !== pageNum) setPageNum(closest);
  };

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
    const canvas = pageElsRef.current.get(pageNum)?.canvas;
    if (canvas) {
      onExtractImageToCanvas(canvas.toDataURL("image/png"));
    }
  };

  const commitPageJump = (e: React.FormEvent) => {
    e.preventDefault();
    const n = parseInt(pageInput, 10);
    if (Number.isFinite(n) && numPages > 0) {
      goToPage(n);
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
                onClick={() => goToPage(pageNum - 1)}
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
                onClick={() => goToPage(pageNum + 1)}
                aria-label="Page suivante"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant={fitMode !== "manual" ? "primary" : "secondary"}
            onClick={() => setFitMode((m) => (m === "page" ? "width" : "page"))}
            title="Basculer entre Page entière et Pleine largeur"
          >
            {fitMode === "page" ? <Maximize className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
            <span>{fitMode === "page" ? "Page" : "Largeur"}</span>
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

      {/* Document Viewport (défilement continu de toutes les pages) */}
      <div
        ref={viewportRef}
        onScroll={handleViewportScroll}
        className="flex-1 min-h-0 overflow-auto p-3 flex flex-col items-center gap-4 bg-[var(--sc-bg)]"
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
        {!loading &&
          !error &&
          pdfDoc &&
          Array.from({ length: numPages }, (_, idx) => idx + 1).map((pNum) => (
            <PdfPageItem
              key={pNum}
              pdfDoc={pdfDoc}
              pageNumber={pNum}
              fitMode={fitMode}
              manualScale={scale}
              rotation={rotation}
              boxSize={boxSize}
              isCurrent={pNum === pageNum}
              onRegisterRef={registerPageRef}
              onScaleComputed={setEffectiveScale}
              onTextExtracted={onPageTextExtracted}
            />
          ))}
      </div>
    </div>
  );
};
