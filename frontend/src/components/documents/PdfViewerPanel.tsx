import React, { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { ChevronLeft, ChevronRight, ImagePlus, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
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
}

export const PdfViewerPanel: React.FC<PdfViewerPanelProps> = ({ doc, onExtractImageToCanvas }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(1.1);
  const [rotation, setRotation] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFallbackUrl, setImgFallbackUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setPdfDoc(null);
    setImgFallbackUrl(null);
    setError(null);
    setPageNum(1);
    setNumPages(0);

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
      const page = await pdfDoc.getPage(pageNum);
      if (cancelled) return;
      const viewport = page.getViewport({ scale, rotation });
      const canvas = canvasRef.current!;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: ctx, viewport }).promise;
    };

    renderPage();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pageNum, scale, rotation]);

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

  return (
    <div className="flex flex-col h-full bg-[var(--sc-surface)] border-r border-[var(--sc-border)]">
      {/* Document Controls */}
      <div className="p-2.5 border-b border-[var(--sc-border)] flex flex-wrap items-center justify-between gap-2 sc-action-group">
        <span className="font-semibold text-sm truncate max-w-[200px]" title={doc.name}>
          {doc.name}
        </span>

        <div className="flex flex-wrap items-center gap-1.5 sc-action-group">
          {pdfDoc && (
            <>
              <Button size="sm" variant="secondary" disabled={pageNum <= 1} onClick={() => setPageNum((p) => Math.max(1, p - 1))}>
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <span className="text-xs font-medium px-1.5">
                {pageNum} / {numPages}
              </span>
              <Button size="sm" variant="secondary" disabled={pageNum >= numPages} onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}>
                <ChevronRight className="w-4 h-4" />
              </Button>
            </>
          )}
          <Button size="sm" variant="secondary" onClick={() => setScale((s) => Math.max(0.5, s - 0.2))} aria-label="Zoom arrière">
            <ZoomOut className="w-4 h-4" />
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setScale((s) => Math.min(2.5, s + 0.2))} aria-label="Zoom avant">
            <ZoomIn className="w-4 h-4" />
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setRotation((r) => (r + 90) % 360)} aria-label="Rotation">
            <RotateCw className="w-4 h-4" />
          </Button>
          <Button size="sm" variant="primary" onClick={handleExtract} actionId="pdf:extract">
            <ImagePlus className="w-4 h-4" />
            <span>Vers Tableau</span>
          </Button>
        </div>
      </div>

      {/* Document Viewport */}
      <div className="flex-1 overflow-auto p-4 flex items-start justify-center bg-[var(--sc-bg)]">
        {loading && <LoadingSkeleton label="Rendu du document..." />}
        {error && <ErrorState message={error} />}
        {!loading && !error && doc.type === "image" && imgFallbackUrl && (
          <img
            src={imgFallbackUrl}
            alt={doc.name}
            style={{ transform: `scale(${scale}) rotate(${rotation}deg)`, transformOrigin: "top center" }}
            className="max-w-full rounded-lg shadow border border-[var(--sc-border)]"
          />
        )}
        {!loading && !error && pdfDoc && <canvas ref={canvasRef} className="shadow-md rounded bg-white" />}
      </div>
    </div>
  );
};
