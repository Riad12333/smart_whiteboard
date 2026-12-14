import React, { useCallback, useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { ChevronLeft, ChevronRight, Eye, EyeOff, ImagePlus, Maximize, Maximize2, Minimize2, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingSkeleton } from "@/components/ui/DesignSystem";
import { idbGetFile } from "@/services/storage";
import { LibraryDocument } from "@/services/mock/types";
import { visionBridge } from "@/services/visionBridge";

// Configure local worker bundled by Vite
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

export interface LiveDocPreview {
  id: string;
  title: string;
  pageNum: number;
  numPages: number;
  src: string;
}

interface PdfViewerPanelProps {
  doc: LibraryDocument | null;
  onExtractImageToCanvas: (dataUrl: string) => void;
  onPageTextExtracted?: (text: string) => void;
  onPagePreviewChange?: (preview: LiveDocPreview | null) => void;
  focusMode?: boolean;
  onFocusModeChange?: (enabled: boolean) => void;
}

type FitMode = "page" | "width" | "manual";

interface PdfPageItemProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  fitMode: FitMode;
  manualScale: number;
  rotation: number;
  boxSize: { w: number; h: number };
  baseAspect: number; // width / height fallback before page renders
  isCurrent: boolean;
  onRegisterRef: (pageNum: number, el: HTMLDivElement | null, canvas: HTMLCanvasElement | null) => void;
  onScaleComputed: (pageNum: number, s: number) => void;
  onPageRendered?: (pageNum: number, canvas: HTMLCanvasElement) => void;
}

const PdfPageItem: React.FC<PdfPageItemProps> = React.memo(
  ({
    pdfDoc,
    pageNumber,
    fitMode,
    manualScale,
    rotation,
    boxSize,
    baseAspect,
    isCurrent,
    onRegisterRef,
    onScaleComputed,
    onPageRendered,
  }) => {
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const activeTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
    const renderedKeyRef = useRef<string>("");
    const [visible, setVisible] = useState(pageNumber <= 3);
    const [renderedSize, setRenderedSize] = useState<{ w: number; h: number } | null>(null);

    useEffect(() => {
      onRegisterRef(pageNumber, wrapRef.current, canvasRef.current);
      return () => onRegisterRef(pageNumber, null, null);
    }, [pageNumber, onRegisterRef]);

    useEffect(() => {
      const el = wrapRef.current;
      if (!el || visible) return;
      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setVisible(true);
            io.disconnect();
          }
        },
        { rootMargin: "700px 0px" }
      );
      io.observe(el);
      return () => io.disconnect();
    }, [visible]);

    useEffect(() => {
      if (!visible || !canvasRef.current || boxSize.w === 0) return;
      const renderKey = `${pageNumber}|${fitMode}|${manualScale}|${rotation}|${boxSize.w}|${boxSize.h}`;
      if (renderedKeyRef.current === renderKey) return;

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
        onScaleComputed(pageNumber, targetScale);

        const viewport = page.getViewport({ scale: targetScale, rotation });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const cssW = Math.floor(viewport.width);
        const cssH = Math.floor(viewport.height);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const task = page.render({ canvasContext: ctx, viewport });
        activeTaskRef.current = task;
        try {
          await task.promise;
          if (!cancelled) {
            renderedKeyRef.current = renderKey;
            setRenderedSize({ w: cssW, h: cssH });
            onPageRendered?.(pageNumber, canvas);
          }
        } catch {
          // cancelled
        } finally {
          if (activeTaskRef.current === task) activeTaskRef.current = null;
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
    }, [visible, pdfDoc, pageNumber, fitMode, manualScale, rotation, boxSize.w, boxSize.h, onScaleComputed]);

    const estW = renderedSize?.w ?? Math.max(240, boxSize.w - 32);
    const estH = renderedSize?.h ?? Math.round(estW / (baseAspect || 1.33));

    return (
      <div
        ref={wrapRef}
        data-pdf-page={pageNumber}
        className="flex flex-col items-center gap-1 shrink-0"
        style={!renderedSize ? { minWidth: estW, minHeight: estH + 20 } : undefined}
      >
        <canvas
          ref={canvasRef}
          className={`shadow-lg rounded-md bg-white border ${
            isCurrent ? "border-[var(--sc-accent)] ring-2 ring-[var(--sc-accent)]/25" : "border-[var(--sc-border)]"
          }`}
        />
        <span className="text-[10px] font-semibold text-[var(--sc-text-meta)]">Page {pageNumber}</span>
      </div>
    );
  }
);

export const PdfViewerPanel: React.FC<PdfViewerPanelProps> = ({
  doc,
  onExtractImageToCanvas,
  onPageTextExtracted,
  onPagePreviewChange,
  focusMode = false,
  onFocusModeChange,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pageElsRef = useRef<Map<number, { wrap: HTMLDivElement | null; canvas: HTMLCanvasElement | null }>>(new Map());

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [numPages, setNumPages] = useState(0);
  const [baseAspect, setBaseAspect] = useState(1.33);
  const [fitMode, setFitMode] = useState<FitMode>("page");
  const [scale, setScale] = useState(1);
  const [effectiveScale, setEffectiveScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [toolbarVisible, setToolbarVisible] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFallbackUrl, setImgFallbackUrl] = useState<string | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const goToPageRef = useRef<((target: number) => void) | null>(null);

  // Main hand mode: pinch and drag vertically to scroll the PDF like a grabbed page.
  useEffect(() => {
    let drag: { startY: number; startScrollTop: number } | null = null;

    const unsubscribe = visionBridge.subscribe((snapshot) => {
      const viewport = viewportRef.current;
      if (
        !viewport ||
        snapshot.mode !== "HAND_ML" ||
        !snapshot.pointer.detected ||
        !snapshot.pointer.pinching
      ) {
        drag = null;
        return;
      }

      const rect = viewport.getBoundingClientRect();
      const { clientX, clientY } = snapshot.pointer;
      const pointerInside =
        clientX >= rect.left && clientX <= rect.right &&
        clientY >= rect.top && clientY <= rect.bottom;

      if (!pointerInside) {
        drag = null;
        return;
      }

      if (!drag) {
        drag = { startY: clientY, startScrollTop: viewport.scrollTop };
        return;
      }

      // Moving the hand up scrolls forward; moving it down pulls the page down.
      viewport.scrollTop = drag.startScrollTop - (clientY - drag.startY);
    });

    return () => {
      drag = null;
      unsubscribe();
    };
  }, [doc?.id]);

  // Remote mapping: Page Up (RIGHT_CLICK / upper arrow) = previous;
  // Page Down (LEFT_CLICK / lower arrow) = next.
  useEffect(() => {
    if (doc?.type !== "pdf") return;

    return visionBridge.onRemoteAction((event, snapshot) => {
      if (snapshot.mode !== "REMOTE" || !snapshot.pointer.detected) return;

      // Page Up / Page Down only control the presentation while the hand
      // pointer is physically inside the PDF viewport. The other half of the
      // split workspace remains fully available for whiteboard interaction.
      const viewport = viewportRef.current;
      if (!viewport) return;
      const rect = viewport.getBoundingClientRect();
      const { clientX, clientY } = snapshot.pointer;
      const pointerInside =
        clientX >= rect.left && clientX <= rect.right &&
        clientY >= rect.top && clientY <= rect.bottom;
      if (!pointerInside) return;

      if (event === "RIGHT_CLICK") goToPageRef.current?.(pageNum - 1);
      else if (event === "LEFT_CLICK") goToPageRef.current?.(pageNum + 1);
    });
  }, [doc?.id, doc?.type, pageNum]);

  useEffect(() => {
    setPageInput(String(pageNum));
  }, [pageNum]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      setBoxSize((prev) => (Math.abs(prev.w - w) > 2 || Math.abs(prev.h - h) > 2 ? { w, h } : prev));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc?.id]);

  // Charger le document uniquement quand doc.id change (jamais lors d'un re-render parent)
  useEffect(() => {
    let cancelled = false;
    setPdfDoc(null);
    setImgFallbackUrl(null);
    setError(null);
    setPageNum(1);
    setNumPages(0);
    setFitMode("page");
    setScale(1);
    setToolbarVisible(true);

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
          const firstPage = await loaded.getPage(1);
          const vp = firstPage.getViewport({ scale: 1 });
          if (!cancelled) {
            setBaseAspect(vp.width / Math.max(1, vp.height));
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
  }, [doc?.id, doc?.type, doc?.hasBinary, doc?.sampleUrl]);

  // Extraire le texte de la page courante pour l'Assistant IA sans toucher aux canvas
  useEffect(() => {
    if (!pdfDoc || !onPageTextExtracted) return;
    let cancelled = false;
    pdfDoc
      .getPage(pageNum)
      .then((p) => p.getTextContent())
      .then((tc) => {
        if (cancelled) return;
        const txt = tc.items
          .map((it: any) => ("str" in it ? it.str : ""))
          .join(" ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 3000);
        onPageTextExtracted(txt);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pageNum, onPageTextExtracted]);

  // Envoyer un aperçu léger de la page PDF courante pour la classe en direct
  const emitPreviewFromCanvas = useCallback(
    (pNum: number, canvas: HTMLCanvasElement | null | undefined) => {
      if (!onPagePreviewChange || !doc || !pdfDoc || !canvas || canvas.width === 0 || canvas.height === 0) {
        return;
      }
      try {
        const maxW = 900;
        const ratio = Math.min(1, maxW / canvas.width);
        const w = Math.max(1, Math.round(canvas.width * ratio));
        const h = Math.max(1, Math.round(canvas.height * ratio));
        const off = document.createElement("canvas");
        off.width = w;
        off.height = h;
        const ctx = off.getContext("2d");
        if (!ctx) return;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(canvas, 0, 0, w, h);
        const src = off.toDataURL("image/jpeg", 0.78);
        onPagePreviewChange({
          id: `pdf-${doc.id}-p${pNum}-r${rotation}`,
          title: doc.name,
          pageNum: pNum,
          numPages: pdfDoc.numPages,
          src,
        });
      } catch {
        // ignore canvas export errors
      }
    },
    [onPagePreviewChange, doc, pdfDoc, rotation]
  );

  useEffect(() => {
    if (!onPagePreviewChange) return;
    if (!pdfDoc || !doc) {
      onPagePreviewChange(null);
      return;
    }
    const existingCanvas = pageElsRef.current.get(pageNum)?.canvas;
    if (existingCanvas && existingCanvas.width > 0) {
      emitPreviewFromCanvas(pageNum, existingCanvas);
    }
  }, [pdfDoc, doc, pageNum, onPagePreviewChange, emitPreviewFromCanvas]);

  const handlePageRendered = useCallback(
    (pNum: number, canvas: HTMLCanvasElement) => {
      if (pNum === pageNum) {
        emitPreviewFromCanvas(pNum, canvas);
      }
    },
    [pageNum, emitPreviewFromCanvas]
  );

  const registerPageRef = useCallback(
    (pNum: number, wrap: HTMLDivElement | null, canvas: HTMLCanvasElement | null) => {
      if (!wrap && !canvas) {
        pageElsRef.current.delete(pNum);
      } else {
        pageElsRef.current.set(pNum, { wrap, canvas });
      }
    },
    []
  );

  const handleScaleComputed = useCallback(
    (pNum: number, s: number) => {
      if (pNum === pageNum) setEffectiveScale(s);
    },
    [pageNum]
  );

  const goToPage = (target: number) => {
    if (numPages <= 0) return;
    const clamped = Math.max(1, Math.min(numPages, target));
    setPageNum(clamped);
    const entry = pageElsRef.current.get(clamped);
    entry?.wrap?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  goToPageRef.current = goToPage;

  const handleViewportScroll = () => {
    const vp = viewportRef.current;
    if (!vp || numPages === 0) return;
    const vpTop = vp.getBoundingClientRect().top + 40;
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
    <div className="relative flex flex-col h-full bg-[var(--sc-surface)]">
      {/* Presentation toolbar: can be hidden to maximize the document area. */}
      {toolbarVisible ? (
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
          {pdfDoc && onFocusModeChange && (
            <Button
              size="sm"
              variant={focusMode ? "primary" : "secondary"}
              onClick={() => {
                const next = !focusMode;
                if (next) setFitMode("width");
                else setFitMode("page");
                onFocusModeChange(next);
              }}
              aria-label={focusMode ? "Quitter le mode présentation" : "Agrandir la présentation"}
              title={focusMode ? "Revenir à la vue partagée" : "Agrandir le document"}
            >
              {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span>{focusMode ? "Réduire" : "Agrandir"}</span>
            </Button>
          )}
          <Button size="sm" variant="primary" onClick={handleExtract} actionId="pdf:extract">
            <ImagePlus className="w-3.5 h-3.5" />
            <span>Vers Tableau</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setToolbarVisible(false)}
            aria-label="Masquer la barre d’outils"
            title="Masquer la barre d’outils"
          >
            <EyeOff className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>
      ) : (
        <div className="absolute right-3 top-2 z-20 flex items-center gap-1 rounded-xl border border-[var(--sc-border)] bg-[var(--sc-surface)]/95 p-1 shadow-md backdrop-blur-sm">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setFitMode("manual");
              setScale(Math.max(0.25, Number((effectiveScale - 0.15).toFixed(2))));
            }}
            aria-label="Zoom arrière"
            title="Zoom arrière"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </Button>
          <span className="min-w-[42px] text-center text-[11px] font-semibold tabular-nums text-[var(--sc-text-meta)]">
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
            title="Zoom avant"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setToolbarVisible(true)}
            aria-label="Afficher la barre d’outils"
            title="Afficher la barre d’outils"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Outils</span>
          </Button>
        </div>
      )}

      {/* Document Viewport (défilement vertical continu isolé du tableau) */}
      <div
        ref={viewportRef}
        data-hand-target=""
        onClick={() => {
          // LEFT_CLICK is routed through this target by VisionBridge. Only
          // advance when the remote pointer is actually over the PDF viewport.
          const snapshot = visionBridge.getSnapshot();
          if (snapshot.mode !== "REMOTE" || !snapshot.pointer.detected) return;
          const rect = viewportRef.current?.getBoundingClientRect();
          if (!rect) return;
          const { clientX, clientY } = snapshot.pointer;
          if (
            clientX >= rect.left && clientX <= rect.right &&
            clientY >= rect.top && clientY <= rect.bottom
          ) {
            goToPage(pageNum + 1);
          }
        }}
        onScroll={handleViewportScroll}
        onWheel={(e) => e.stopPropagation()}
        style={{ overscrollBehavior: "contain" }}
        className="flex-1 min-h-0 overflow-auto p-3 flex flex-col items-center gap-4 bg-[var(--sc-bg)] select-none"
      >
        {loading && <LoadingSkeleton label="Chargement du document..." />}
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
              baseAspect={baseAspect}
              isCurrent={pNum === pageNum}
              onRegisterRef={registerPageRef}
              onScaleComputed={handleScaleComputed}
              onPageRendered={handlePageRendered}
            />
          ))}
      </div>
    </div>
  );
};
