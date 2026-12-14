import React, { useEffect, useRef, useState } from "react";
import { Button, Input } from "@/components/ui/DesignSystem";
import { CalibrationMode, visionBridge, VisionSnapshot } from "@/services/visionBridge";
import {
  CHECKERBOARD_COLS,
  CHECKERBOARD_ROWS,
  computeReprojectionError,
  CornerId,
  cornerReferencePoints,
  detectCheckerboardFromImageData,
  estimateHomographyNormalizedDLT,
  PrintedBoardConfig,
  projectedCheckerboardLayout,
  projectedReferencePoints,
} from "@/utils/checkerboardCalibration";

const MANUAL_CORNER_LABELS = [
  "1. Haut-Gauche",
  "2. Haut-Droit",
  "3. Bas-Droit",
  "4. Bas-Gauche",
];

const PRINTED_CORNERS: Array<{ id: CornerId; label: string }> = [
  { id: "tl", label: "Haut-Gauche (TL)" },
  { id: "tr", label: "Haut-Droit (TR)" },
  { id: "br", label: "Bas-Droit (BR)" },
  { id: "bl", label: "Bas-Gauche (BL)" },
];

interface CalibrationModalProps {
  open: boolean;
  onClose: () => void;
}

export const CalibrationModal: React.FC<CalibrationModalProps> = ({ open, onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);

  const [vision, setVision] = useState<VisionSnapshot>(visionBridge.getSnapshot());
  const [tab, setTab] = useState<CalibrationMode>(visionBridge.getSnapshot().calibrationMode);
  const [statusMsg, setStatusMsg] = useState<string>("");

  // Mode 2: Projected Checkerboard fullscreen overlay
  const [projectingFullscreen, setProjectingFullscreen] = useState(false);
  const [projectedSamples, setProjectedSamples] = useState<number[][][]>([]);

  // Mode 3: Printed Checkerboard (4 corners)
  const [printedCfg, setPrintedCfg] = useState<PrintedBoardConfig>({
    squareMm: 25,
    boardWidthMm: 1200,
    boardHeightMm: 675,
    cornerMarginMm: 0,
  });
  const [cornerIdx, setCornerIdx] = useState(0);
  const [cornerCaptures, setCornerCaptures] = useState<Record<CornerId, number[][] | null>>({
    tl: null,
    tr: null,
    br: null,
    bl: null,
  });

  // Mode 4: Manual 4 clicks
  const [manualPoints, setManualPoints] = useState<number[][]>([]);
  const [lastDetectedCorners, setLastDetectedCorners] = useState<number[][] | null>(null);

  useEffect(() => {
    return visionBridge.subscribe(setVision);
  }, []);

  useEffect(() => {
    if (!open) {
      setProjectingFullscreen(false);
      return;
    }
    setTab(visionBridge.getSnapshot().calibrationMode);
    setStatusMsg("");
  }, [open]);

  // Camera preview + live checkerboard detection loop (when in checkerboard tabs)
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    let frameTick = 0;

    const drawLoop = () => {
      const canvas = canvasRef.current;
      const video = visionBridge.getVideoElement();
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const vw = video?.videoWidth || 640;
          const vh = video?.videoHeight || 480;
          if (canvas.width !== vw || canvas.height !== vh) {
            canvas.width = vw;
            canvas.height = vh;
          }

          if (video && video.readyState >= 2 && vision.hasCamera) {
            ctx.drawImage(video, 0, 0, vw, vh);

            // Run pure-JS checkerboard detection every 8 frames when in checkerboard modes
            frameTick++;
            if (
              (tab === "checkerboard_auto" || tab === "checkerboard_corners") &&
              frameTick % 8 === 0
            ) {
              if (!offscreenRef.current) {
                offscreenRef.current = document.createElement("canvas");
              }
              const oc = offscreenRef.current;
              oc.width = vw;
              oc.height = vh;
              const octx = oc.getContext("2d");
              if (octx) {
                octx.drawImage(video, 0, 0, vw, vh);
                const imgData = octx.getImageData(0, 0, vw, vh);
                const detected = detectCheckerboardFromImageData(
                  imgData,
                  CHECKERBOARD_COLS,
                  CHECKERBOARD_ROWS
                );
                setLastDetectedCorners(detected);
                if (projectingFullscreen && detected) {
                  setProjectedSamples((prev) => {
                    const next = [...prev, detected];
                    if (next.length >= 4) {
                      // Average detected corners & solve normalized DLT
                      const avg = detected.map((_, i) => [
                        next.reduce((s, sample) => s + sample[i][0], 0) / next.length,
                        next.reduce((s, sample) => s + sample[i][1], 0) / next.length,
                      ]);
                      const W = window.innerWidth || 1280;
                      const H = window.innerHeight || 720;
                      const dst = projectedReferencePoints(
                        CHECKERBOARD_COLS,
                        CHECKERBOARD_ROWS,
                        W,
                        H
                      );
                      try {
                        const Hmat = estimateHomographyNormalizedDLT(avg, dst);
                        const err = computeReprojectionError(Hmat, avg, dst);
                        visionBridge.applyHomographyCalibration(
                          Hmat,
                          [W, H],
                          err.meanErrorPx,
                          "checkerboard_auto"
                        );
                        setProjectingFullscreen(false);
                        setStatusMsg(
                          `Damier projeté calibré ! Erreur moyenne : ${err.meanErrorPx} px (max ${err.maxErrorPx} px).`
                        );
                      } catch {
                        // keep sampling
                      }
                      return [];
                    }
                    return next;
                  });
                }
              }
            }
          } else {
            ctx.fillStyle = "#111827";
            ctx.fillRect(0, 0, vw, vh);
            ctx.fillStyle = "#E5E7EB";
            ctx.font = "15px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(
              "Caméra inactive — allumez la caméra (mode Main ou Remote)",
              vw / 2,
              vh / 2
            );
          }

          // Draw detected checkerboard corners overlay
          if (
            (tab === "checkerboard_auto" || tab === "checkerboard_corners") &&
            lastDetectedCorners
          ) {
            lastDetectedCorners.forEach(([cx, cy], idx) => {
              ctx.fillStyle = idx === 0 ? "#EF4444" : "#10B981";
              ctx.beginPath();
              ctx.arc(cx, cy, 4, 0, Math.PI * 2);
              ctx.fill();
            });
          }

          // Draw manual 4-click overlay
          if (tab === "manual_4pt") {
            if (manualPoints.length >= 2) {
              ctx.strokeStyle = "#16A34A";
              ctx.lineWidth = 2.5;
              ctx.beginPath();
              ctx.moveTo(manualPoints[0][0], manualPoints[0][1]);
              for (let i = 1; i < manualPoints.length; i++) {
                ctx.lineTo(manualPoints[i][0], manualPoints[i][1]);
              }
              if (manualPoints.length === 4) ctx.closePath();
              ctx.stroke();
            }
            manualPoints.forEach(([px, py], idx) => {
              ctx.fillStyle = "#DC2626";
              ctx.beginPath();
              ctx.arc(px, py, 7, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = "#FFFFFF";
              ctx.lineWidth = 2;
              ctx.stroke();
              ctx.fillStyle = "#FACC15";
              ctx.font = "bold 13px sans-serif";
              ctx.textAlign = "left";
              ctx.fillText(MANUAL_CORNER_LABELS[idx], px + 10, py - 6);
            });
          }
        }
      }
      raf = requestAnimationFrame(drawLoop);
    };

    raf = requestAnimationFrame(drawLoop);
    return () => cancelAnimationFrame(raf);
  }, [open, tab, vision.hasCamera, manualPoints, lastDetectedCorners, projectingFullscreen]);

  if (!open) return null;

  const handleManualCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (tab !== "manual_4pt" || !vision.hasCamera || manualPoints.length >= 4) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const camX = Math.round(((e.clientX - rect.left) / rect.width) * canvas.width);
    const camY = Math.round(((e.clientY - rect.top) / rect.height) * canvas.height);
    setManualPoints((prev) => [...prev, [camX, camY]]);
    setStatusMsg("");
  };

  const handleValidateManual = () => {
    if (manualPoints.length !== 4) return;
    try {
      const W = window.innerWidth || 1280;
      const H = window.innerHeight || 720;
      const dst = [
        [0, 0],
        [W, 0],
        [W, H],
        [0, H],
      ];
      const Hmat = estimateHomographyNormalizedDLT(manualPoints, dst);
      const err = computeReprojectionError(Hmat, manualPoints, dst);
      visionBridge.applyHomographyCalibration(
        Hmat,
        [W, H],
        err.meanErrorPx,
        "manual_4pt",
        manualPoints
      );
      setStatusMsg(
        `Calibration manuelle DLT réussie ! Erreur : ${err.meanErrorPx} px (max ${err.maxErrorPx} px).`
      );
      setTimeout(() => onClose(), 800);
    } catch {
      setStatusMsg("Erreur : les 4 coins ne doivent pas être alignés.");
    }
  };

  const handleCapturePrintedCorner = () => {
    if (!lastDetectedCorners) {
      setStatusMsg("Aucun damier 5×7 détecté dans la caméra pour ce coin.");
      return;
    }
    const corner = PRINTED_CORNERS[cornerIdx].id;
    const updated = { ...cornerCaptures, [corner]: lastDetectedCorners };
    setCornerCaptures(updated);
    if (cornerIdx < 3) {
      setCornerIdx(cornerIdx + 1);
      setStatusMsg(`Coin ${PRINTED_CORNERS[cornerIdx].label} capturé ! Passez au suivant.`);
    } else {
      // All 4 corners captured -> solve DLT across 4 x 35 = 140 points
      const W = window.innerWidth || 1280;
      const H = window.innerHeight || 720;
      const srcAll: number[][] = [];
      const dstAll: number[][] = [];
      for (const c of PRINTED_CORNERS) {
        const pts = updated[c.id];
        if (!pts) return;
        srcAll.push(...pts);
        dstAll.push(
          ...cornerReferencePoints(
            printedCfg,
            CHECKERBOARD_COLS,
            CHECKERBOARD_ROWS,
            W,
            H,
            c.id
          )
        );
      }
      try {
        const Hmat = estimateHomographyNormalizedDLT(srcAll, dstAll);
        const err = computeReprojectionError(Hmat, srcAll, dstAll);
        visionBridge.applyHomographyCalibration(
          Hmat,
          [W, H],
          err.meanErrorPx,
          "checkerboard_corners"
        );
        setStatusMsg(
          `Damier imprimé (4 coins) calibré ! Erreur moyenne : ${err.meanErrorPx} px (max ${err.maxErrorPx} px).`
        );
      } catch {
        setStatusMsg("Échec du calcul DLT sur les 4 coins. Vérifiez les captures.");
      }
    }
  };

  // Fullscreen projected 6x8 checkerboard overlay
  if (projectingFullscreen) {
    const W = window.innerWidth || 1280;
    const H = window.innerHeight || 720;
    const { x0, y0, sq } = projectedCheckerboardLayout(
      CHECKERBOARD_COLS,
      CHECKERBOARD_ROWS,
      W,
      H
    );
    const nx = CHECKERBOARD_COLS + 1;
    const ny = CHECKERBOARD_ROWS + 1;

    return (
      <div className="fixed inset-0 z-[10050] bg-white flex items-center justify-center">
        <div
          className="relative"
          style={{
            position: "fixed",
            left: x0,
            top: y0,
            width: nx * sq,
            height: ny * sq,
            display: "grid",
            gridTemplateColumns: `repeat(${nx}, ${sq}px)`,
            gridTemplateRows: `repeat(${ny}, ${sq}px)`,
          }}
        >
          {Array.from({ length: nx * ny }).map((_, idx) => {
            const r = Math.floor(idx / nx);
            const c = idx % nx;
            return (
              <div
                key={idx}
                style={{ backgroundColor: (r + c) % 2 === 0 ? "#000000" : "#FFFFFF" }}
              />
            );
          })}
        </div>

        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[10060] flex items-center gap-3 px-4 py-2.5 rounded-xl bg-black/80 text-white text-sm shadow-xl">
          <span>
            Détection damier 5×7 en cours ({projectedSamples.length}/4 vues)...
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setProjectingFullscreen(false);
              setProjectedSamples([]);
            }}
          >
            Annuler (Échap)
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[var(--sc-border)] bg-[var(--sc-surface)] p-5 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold">Calibration Caméra / Tableau</h2>
            <p className="text-sm text-[var(--sc-text-secondary)]">
              Mode actif :{" "}
              <strong className="text-[var(--sc-accent)]">{vision.calibrationMode}</strong>
              {vision.mappingMode === "PROJECTOR" && ` • Erreur DLT : ${vision.calibrationErrorPx} px`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="../index.html"
              className="text-xs px-2.5 py-1.5 rounded-lg border border-[var(--sc-border)] hover:bg-[var(--sc-bg)]"
            >
              Interface Legacy
            </a>
            <Button variant="secondary" size="sm" onClick={onClose}>
              Fermer
            </Button>
          </div>
        </div>

        {/* 4 Calibration Mode Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          <Button
            size="sm"
            variant={tab === "browser_auto" ? "primary" : "secondary"}
            onClick={() => setTab("browser_auto")}
          >
            Auto (Navigateur)
          </Button>
          <Button
            size="sm"
            variant={tab === "checkerboard_auto" ? "primary" : "secondary"}
            onClick={() => setTab("checkerboard_auto")}
          >
            Damier projeté
          </Button>
          <Button
            size="sm"
            variant={tab === "checkerboard_corners" ? "primary" : "secondary"}
            onClick={() => setTab("checkerboard_corners")}
          >
            Damier imprimé (4 coins)
          </Button>
          <Button
            size="sm"
            variant={tab === "manual_4pt" ? "primary" : "secondary"}
            onClick={() => setTab("manual_4pt")}
          >
            Manuelle (4 clics)
          </Button>
        </div>

        {/* Tab 1: Browser Auto */}
        {tab === "browser_auto" && (
          <div className="p-4 rounded-xl bg-[var(--sc-bg)] border border-[var(--sc-border)] space-y-3">
            <p className="text-sm">
              La <strong>Calibration Automatique (Navigateur)</strong> est le mode par défaut pour
              webcam face à soi. Aucun damier n&apos;est requis : le curseur suit votre main avec
              marge ergonomique droite/bas et filtre 1-Euro.
            </p>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                visionBridge.setBrowserAutoCalibration();
                setStatusMsg("Calibration Automatique (Navigateur) activée.");
              }}
            >
              Activer Auto (Navigateur)
            </Button>
          </div>
        )}

        {/* Camera preview for tabs 2, 3, 4 */}
        {tab !== "browser_auto" && (
          <div className="rounded-xl overflow-hidden border border-[var(--sc-border)] bg-black">
            <canvas
              ref={canvasRef}
              onClick={handleManualCanvasClick}
              className={`w-full max-h-[340px] object-contain block mx-auto ${
                tab === "manual_4pt" ? "cursor-crosshair" : ""
              }`}
            />
          </div>
        )}

        {/* Tab 2: Projected Checkerboard */}
        {tab === "checkerboard_auto" && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm">
              {lastDetectedCorners
                ? "Damier 5×7 détecté dans l'aperçu."
                : "Projetez le damier 6×8 plein écran face à la caméra."}
            </div>
            <Button
              variant="primary"
              size="sm"
              disabled={!vision.hasCamera}
              onClick={() => {
                setProjectedSamples([]);
                setProjectingFullscreen(true);
              }}
            >
              Projeter le damier 6×8 (Auto)
            </Button>
          </div>
        )}

        {/* Tab 3: Printed Checkerboard (4 corners) */}
        {tab === "checkerboard_corners" && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <label className="space-y-1">
                <span>Case (mm)</span>
                <Input
                  type="number"
                  value={printedCfg.squareMm}
                  onChange={(e) =>
                    setPrintedCfg((c) => ({ ...c, squareMm: Number(e.target.value) || 25 }))
                  }
                />
              </label>
              <label className="space-y-1">
                <span>Largeur tableau (mm)</span>
                <Input
                  type="number"
                  value={printedCfg.boardWidthMm}
                  onChange={(e) =>
                    setPrintedCfg((c) => ({ ...c, boardWidthMm: Number(e.target.value) || 1200 }))
                  }
                />
              </label>
              <label className="space-y-1">
                <span>Hauteur tableau (mm)</span>
                <Input
                  type="number"
                  value={printedCfg.boardHeightMm}
                  onChange={(e) =>
                    setPrintedCfg((c) => ({ ...c, boardHeightMm: Number(e.target.value) || 675 }))
                  }
                />
              </label>
              <label className="space-y-1">
                <span>Marge bord (mm)</span>
                <Input
                  type="number"
                  value={printedCfg.cornerMarginMm}
                  onChange={(e) =>
                    setPrintedCfg((c) => ({ ...c, cornerMarginMm: Number(e.target.value) || 0 }))
                  }
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-medium">
                Coin courant :{" "}
                <strong className="text-[var(--sc-accent)]">
                  {PRINTED_CORNERS[cornerIdx].label}
                </strong>{" "}
                ({cornerIdx + 1}/4) •{" "}
                {lastDetectedCorners ? "Damier 5×7 prêt" : "Placez le damier dans ce coin"}
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setCornerIdx(0);
                    setCornerCaptures({ tl: null, tr: null, br: null, bl: null });
                    setStatusMsg("");
                  }}
                >
                  Recommencer
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!vision.hasCamera || !lastDetectedCorners}
                  onClick={handleCapturePrintedCorner}
                >
                  Capturer ce coin
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Tab 4: Manual 4 clicks */}
        {tab === "manual_4pt" && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-medium">
              {manualPoints.length < 4 ? (
                <span>
                  Cliquez le coin :{" "}
                  <strong className="text-[var(--sc-accent)]">
                    {MANUAL_CORNER_LABELS[manualPoints.length]}
                  </strong>{" "}
                  ({manualPoints.length}/4)
                </span>
              ) : (
                <span className="text-emerald-600 font-semibold">4 coins sélectionnés.</span>
              )}
            </div>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setManualPoints([]);
                  setStatusMsg("");
                }}
              >
                Effacer
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={manualPoints.length !== 4}
                onClick={handleValidateManual}
              >
                Valider DLT
              </Button>
            </div>
          </div>
        )}

        {statusMsg && (
          <div className="text-sm font-medium px-3 py-2 rounded-lg bg-[var(--sc-bg)] border border-[var(--sc-border)]">
            {statusMsg}
          </div>
        )}
      </div>
    </div>
  );
};
