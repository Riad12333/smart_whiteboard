/**
 * Camera -> board calibration screen.
 * Same flow and rules as the Python app (modules/calibration.py, CalibrationSession, commit c7c913b):
 *  - checkerboard displayed in the 4 screen corners (automatic, nothing to print): the app shows
 *    it in TL, TR, BR, BL; per corner, wait settle_delay_s, collect calib_frames detections
 *    (median); after 4 corners, DLT + leave-one-corner-out;
 *  - 4 clicks (fallback): exact fit, no independent validation;
 *  - a result whose mean error >= max_error_px does not replace a previous calibration.
 * All settings come from web/config/settings.json > "calibration".
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/DesignSystem";
import {
  CalibrationMode,
  CalibrationOutcome,
  visionBridge,
  VisionSnapshot,
} from "@/services/visionBridge";
import {
  calibrateCorners,
  calibrateFourClicks,
  CalibrationMetrics,
  CornerId,
  detectCheckerboardFromImageData,
  displayedCornerLayout,
  displayedCornerReferencePoints,
  medianPoints,
} from "@/utils/checkerboardCalibration";

const MANUAL_CORNER_LABELS = [
  "1. Haut-Gauche",
  "2. Haut-Droit",
  "3. Bas-Droit",
  "4. Bas-Gauche",
];

const CORNERS: Array<{ id: CornerId; label: string }> = [
  { id: "tl", label: "Haut-Gauche (TL)" },
  { id: "tr", label: "Haut-Droit (TR)" },
  { id: "br", label: "Bas-Droit (BR)" },
  { id: "bl", label: "Bas-Gauche (BL)" },
];

/** Run the checkerboard detector every DETECT_EVERY animation frames (the JS detector is slow). */
const DETECT_EVERY = 8;

interface CalibrationModalProps {
  open: boolean;
  onClose: () => void;
}

/** Result text, same wording as the Python result screen. */
function resultText(outcome: CalibrationOutcome, m: CalibrationMetrics): string {
  const errors =
    `erreur moyenne ${m.meanErrorPx.toFixed(2)} px   max ${m.maxErrorPx.toFixed(2)} px\n` +
    `(${m.validationLabel} : ${m.validationMeanPx.toFixed(2)} px)`;
  if (outcome === "accepted") return "Calibration OK\n" + errors;
  if (outcome === "rejected_kept_previous") {
    return "Calibration MAUVAISE - recommencez\n" + errors + "\nAncienne calibration conservée";
  }
  return (
    "Calibration MAUVAISE - recommencez\n" +
    errors +
    "\n(gardée faute de mieux : aucune calibration précédente)"
  );
}

export const CalibrationModal: React.FC<CalibrationModalProps> = ({ open, onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);

  // Settings are read when the screen opens (they can be changed in web/config/settings.json).
  const cs = useMemo(() => visionBridge.getCalibrationSettings(), [open]);
  const [mCols, mRows] = cs.patternCorners;

  const [vision, setVision] = useState<VisionSnapshot>(visionBridge.getSnapshot());
  const [tab, setTab] = useState<CalibrationMode>(visionBridge.getSnapshot().calibrationMode);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [statusOk, setStatusOk] = useState<boolean | null>(null);

  // Checkerboard displayed in the 4 corners (fullscreen, moves by itself)
  const [running, setRunning] = useState(false);
  const [cornerIdx, setCornerIdx] = useState(0);
  const [captureCount, setCaptureCount] = useState(0);
  const [cornerMsg, setCornerMsg] = useState("");
  const runRef = useRef<{
    corner: number;                                   // index in CORNERS
    t0: number;                                       // when the checkerboard moved to this corner
    samples: number[][][];                            // detections of the current corner
    items: Array<{ src: number[][]; dst: number[][] }>;
    W: number;
    H: number;
  } | null>(null);

  // 4 clicks
  const [manualPoints, setManualPoints] = useState<number[][]>([]);

  useEffect(() => {
    return visionBridge.subscribe(setVision);
  }, []);

  const showResult = (text: string, ok: boolean) => {
    setStatusMsg(text);
    setStatusOk(ok);
  };

  const startCorners = () => {
    runRef.current = {
      corner: 0,
      t0: performance.now(),
      samples: [],
      items: [],
      W: window.innerWidth || 1280,
      H: window.innerHeight || 720,
    };
    setCornerIdx(0);
    setCaptureCount(0);
    setCornerMsg("En attente de la caméra...");
    setStatusMsg("");
    setStatusOk(null);
    setRunning(true);
  };

  const stopCorners = () => {
    runRef.current = null;
    setRunning(false);
  };

  useEffect(() => {
    if (!open) {
      stopCorners();
      return;
    }
    setStatusMsg("");
    setStatusOk(null);
    // The projected-checkerboard mode was removed: an old saved "checkerboard_auto" opens on the corners tab.
    const mode = visionBridge.getSnapshot().calibrationMode;
    setTab(mode === "checkerboard_auto" ? "checkerboard_corners" : mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Escape cancels the displayed checkerboard without touching the current calibration.
  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") stopCorners();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running]);

  /** Detect the checkerboard in the current video frame. */
  const detectNow = (cols: number, rows: number): number[][] | null => {
    const video = visionBridge.getVideoElement();
    if (!video || video.readyState < 2) return null;
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    if (!offscreenRef.current) offscreenRef.current = document.createElement("canvas");
    const oc = offscreenRef.current;
    oc.width = vw;
    oc.height = vh;
    const octx = oc.getContext("2d", { willReadFrequently: true });
    if (!octx) return null;
    octx.drawImage(video, 0, 0, vw, vh);
    return detectCheckerboardFromImageData(octx.getImageData(0, 0, vw, vh), cols, rows);
  };

  /** One step of the 4-corner calibration (called with each detection result). */
  const stepCorners = (c: number[][] | null, now: number) => {
    const run = runRef.current;
    if (!run) return;
    const corner = CORNERS[run.corner];
    if (!c) {
      setCornerMsg("Damier NON détecté (la caméra doit voir tout l'écran)");
      if (now - run.t0 > cs.cornerTimeoutS * 1000) {
        stopCorners();
        showResult(`Échec : damier introuvable au coin ${corner.label}.\nVérifiez le cadrage caméra / l'éclairage.`, false);
      }
      return;
    }
    setCornerMsg("Damier détecté");
    run.samples.push(c);
    setCaptureCount(run.samples.length);
    if (run.samples.length < cs.calibFrames) return;

    // Corner done: median of its detections <-> where we drew its inner corners.
    run.items.push({
      src: medianPoints(run.samples),
      dst: displayedCornerReferencePoints(mCols, mRows, run.W, run.H, cs.cornerPatternSize, corner.id),
    });
    if (run.items.length < 4) {
      run.corner += 1;                       // move the checkerboard to the next corner
      run.t0 = now;
      run.samples = [];
      setCornerIdx(run.corner);
      setCaptureCount(0);
      setCornerMsg("");
      return;
    }
    // 4 corners captured -> DLT on all corners + leave-one-corner-out.
    const { items, W, H } = run;
    stopCorners();
    try {
      const r = calibrateCorners(items);
      const outcome = visionBridge.applyCalibrationResult(r.H, [W, H], r.metrics, "checkerboard_corners", cs.maxErrorPx);
      showResult(resultText(outcome, r.metrics), outcome === "accepted");
    } catch (e) {
      showResult(`Échec du calcul : ${(e as Error).message}`, false);
    }
  };

  // Detection loop + camera preview.
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    let frameTick = 0;

    const drawLoop = () => {
      const now = performance.now();
      const video = visionBridge.getVideoElement();
      const videoReady = Boolean(video && video.readyState >= 2 && vision.hasCamera);

      // 1. Checkerboard detection while the checkerboard is displayed (the preview is hidden then).
      frameTick++;
      const run = runRef.current;
      if (run && videoReady && frameTick % DETECT_EVERY === 0) {
        // Let the checkerboard settle in its new corner (and the camera exposure adapt) first.
        if (now - run.t0 >= cs.settleDelayS * 1000) {
          stepCorners(detectNow(mCols, mRows), now);
        }
      }

      // 2. Preview (only when the modal is visible).
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        const vw = video?.videoWidth || 640;
        const vh = video?.videoHeight || 480;
        if (canvas.width !== vw || canvas.height !== vh) {
          canvas.width = vw;
          canvas.height = vh;
        }
        if (videoReady && video) {
          ctx.drawImage(video, 0, 0, vw, vh);
        } else {
          ctx.fillStyle = "#111827";
          ctx.fillRect(0, 0, vw, vh);
          ctx.fillStyle = "#E5E7EB";
          ctx.font = "15px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("Caméra inactive — allumez la caméra (mode Main ou Remote)", vw / 2, vh / 2);
        }

        // 4-click polygon and numbered markers.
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
            // Keep the label inside the image when the point is near an edge.
            const nearRight = px > canvas.width - 130;
            ctx.textAlign = nearRight ? "right" : "left";
            ctx.fillText(MANUAL_CORNER_LABELS[idx], nearRight ? px - 10 : px + 10, py < 20 ? py + 20 : py - 6);
          });
        }
      }
      raf = requestAnimationFrame(drawLoop);
    };

    raf = requestAnimationFrame(drawLoop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tab, vision.hasCamera, manualPoints, running]);

  if (!open) return null;

  const handleManualCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (tab !== "manual_4pt" || !vision.hasCamera || manualPoints.length >= 4) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    // The canvas uses "object-contain": the camera image is scaled uniformly and centered,
    // with empty bars on the sides (or top/bottom). Map the click through the drawn area only.
    const scale = Math.min(rect.width / canvas.width, rect.height / canvas.height);
    const offX = (rect.width - canvas.width * scale) / 2;
    const offY = (rect.height - canvas.height * scale) / 2;
    const camX = Math.round((e.clientX - rect.left - offX) / scale);
    const camY = Math.round((e.clientY - rect.top - offY) / scale);
    if (camX < 0 || camY < 0 || camX > canvas.width || camY > canvas.height) return; // click in a bar
    setManualPoints((prev) => [...prev, [camX, camY]]);
    setStatusMsg("");
    setStatusOk(null);
  };

  const handleValidateManual = () => {
    if (manualPoints.length !== 4) return;
    const W = window.innerWidth || 1280;
    const H = window.innerHeight || 720;
    try {
      const r = calibrateFourClicks(manualPoints, W, H);
      // Python: the 4-click result is always saved (no threshold: the fit is exact).
      visionBridge.applyCalibrationResult(r.H, [W, H], r.metrics, "manual_4pt", Infinity);
      showResult(
        "Calibration par 4 clics enregistrée\n(4 points : ajustement exact,\npas de validation indépendante)",
        true
      );
    } catch {
      setManualPoints([]);
      setStatusMsg("Points invalides - recommencez (les coins ne doivent pas être alignés).");
      setStatusOk(false);
    }
  };

  // Fullscreen white screen with the checkerboard in the current corner.
  if (running) {
    const W = runRef.current?.W ?? window.innerWidth;
    const H = runRef.current?.H ?? window.innerHeight;
    const corner = CORNERS[cornerIdx];
    const { x0, y0, sq } = displayedCornerLayout(mCols, mRows, W, H, cs.cornerPatternSize, corner.id);
    const nx = mCols + 1;
    const ny = mRows + 1;
    return (
      <div className="fixed inset-0 z-[10050] bg-white">
        <div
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
            return <div key={idx} style={{ backgroundColor: (r + c) % 2 === 0 ? "#000000" : "#FFFFFF" }} />;
          })}
        </div>

        {/* Status in the middle of the screen, away from the checkerboard */}
        <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[10060] flex flex-col items-center gap-2 px-4 py-3 rounded-xl bg-black/80 text-white text-sm shadow-xl text-center">
          <span>
            Coin {cornerIdx + 1}/4 : {corner.label} — {cornerMsg} ({captureCount}/{cs.calibFrames})
          </span>
          <span className="text-xs opacity-80">Ne passez pas devant l&apos;écran.</span>
          <Button size="sm" variant="secondary" onClick={stopCorners}>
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
              Mode actif : <strong className="text-[var(--sc-accent)]">{vision.calibrationMode}</strong>
              {vision.mappingMode === "PROJECTOR" && ` • Erreur de validation : ${vision.calibrationErrorPx.toFixed(2)} px`}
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

        {/* Calibration mode tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
          <Button size="sm" variant={tab === "browser_auto" ? "primary" : "secondary"} onClick={() => setTab("browser_auto")}>
            Auto (Navigateur)
          </Button>
          <Button size="sm" variant={tab === "checkerboard_corners" ? "primary" : "secondary"} onClick={() => setTab("checkerboard_corners")}>
            Damier 4 coins
          </Button>
          <Button size="sm" variant={tab === "manual_4pt" ? "primary" : "secondary"} onClick={() => setTab("manual_4pt")}>
            Manuelle (4 clics)
          </Button>
        </div>

        {/* Browser auto */}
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
                setStatusOk(true);
              }}
            >
              Activer Auto (Navigateur)
            </Button>
          </div>
        )}

        {/* Camera preview for the checkerboard / click modes */}
        {tab !== "browser_auto" && (
          <div className="rounded-xl overflow-hidden border border-[var(--sc-border)] bg-black">
            <canvas
              ref={canvasRef}
              onClick={handleManualCanvasClick}
              className={`w-full max-h-[340px] object-contain block mx-auto ${tab === "manual_4pt" ? "cursor-crosshair" : ""}`}
            />
          </div>
        )}

        {/* Checkerboard displayed in the 4 corners */}
        {tab === "checkerboard_corners" && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm">
              Le damier {mCols}×{mRows} (coins intérieurs) sera affiché plein écran, successivement dans
              les 4 coins. Vérifiez dans l&apos;aperçu que la caméra voit tout l&apos;écran, puis lancez.
            </div>
            <Button variant="primary" size="sm" disabled={!vision.hasCamera} onClick={startCorners}>
              Lancer la calibration 4 coins
            </Button>
          </div>
        )}

        {/* 4 clicks */}
        {tab === "manual_4pt" && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-medium">
              {manualPoints.length < 4 ? (
                <span>
                  Cliquez le coin :{" "}
                  <strong className="text-[var(--sc-accent)]">{MANUAL_CORNER_LABELS[manualPoints.length]}</strong> (
                  {manualPoints.length}/4) — secours : pas de validation indépendante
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
                  setStatusOk(null);
                }}
              >
                Effacer
              </Button>
              <Button variant="primary" size="sm" disabled={manualPoints.length !== 4} onClick={handleValidateManual}>
                Valider DLT
              </Button>
            </div>
          </div>
        )}

        {statusMsg && (
          <div
            className={`text-sm font-medium px-3 py-2 rounded-lg border whitespace-pre-line ${
              statusOk === true
                ? "border-emerald-500 bg-emerald-500/10"
                : statusOk === false
                  ? "border-red-500 bg-red-500/10"
                  : "border-[var(--sc-border)] bg-[var(--sc-bg)]"
            }`}
          >
            {statusMsg}
          </div>
        )}
      </div>
    </div>
  );
};

