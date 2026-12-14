import React, { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/DesignSystem";
import { visionBridge, VisionSnapshot } from "@/services/visionBridge";

const CORNER_LABELS = [
  "1. Haut-Gauche",
  "2. Haut-Droit",
  "3. Bas-Droit",
  "4. Bas-Gauche",
];

interface CalibrationModalProps {
  open: boolean;
  onClose: () => void;
}

export const CalibrationModal: React.FC<CalibrationModalProps> = ({ open, onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [vision, setVision] = useState<VisionSnapshot>(visionBridge.getSnapshot());
  const [points, setPoints] = useState<number[][]>([]);
  const [statusMsg, setStatusMsg] = useState<string>("");

  useEffect(() => {
    return visionBridge.subscribe(setVision);
  }, []);

  useEffect(() => {
    if (!open) return;
    setStatusMsg("");
    let raf = 0;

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
          } else {
            ctx.fillStyle = "#111827";
            ctx.fillRect(0, 0, vw, vh);
            ctx.fillStyle = "#E5E7EB";
            ctx.font = "16px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("Caméra inactive — cliquez sur Allumer la caméra", vw / 2, vh / 2);
          }

          if (points.length >= 2) {
            ctx.strokeStyle = "#16A34A";
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(points[0][0], points[0][1]);
            for (let i = 1; i < points.length; i++) {
              ctx.lineTo(points[i][0], points[i][1]);
            }
            if (points.length === 4) {
              ctx.closePath();
            }
            ctx.stroke();
          }

          points.forEach(([px, py], idx) => {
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
            ctx.fillText(CORNER_LABELS[idx], px + 10, py - 6);
          });
        }
      }
      raf = requestAnimationFrame(drawLoop);
    };

    raf = requestAnimationFrame(drawLoop);
    return () => cancelAnimationFrame(raf);
  }, [open, points, vision.hasCamera]);

  if (!open) return null;

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!vision.hasCamera || points.length >= 4) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const camX = Math.round(((e.clientX - rect.left) / rect.width) * canvas.width);
    const camY = Math.round(((e.clientY - rect.top) / rect.height) * canvas.height);
    setPoints((prev) => [...prev, [camX, camY]]);
    setStatusMsg("");
  };

  const handleValidate = () => {
    if (points.length !== 4) return;
    const res = visionBridge.calibrateBoard(points);
    if (res.ok) {
      setStatusMsg(`Calibration DLT réussie ! Erreur moyenne : ${res.meanErrorPx} px (Mode Cas 1 Projecteur activé)`);
      setTimeout(() => {
        onClose();
      }, 900);
    } else {
      setStatusMsg("Erreur : les 4 coins ne doivent pas être alignés. Recommencez.");
    }
  };

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-3xl rounded-xl bg-[var(--sc-surface)] border border-[var(--sc-border)] p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold">Calibration Projecteur — 4 coins (DLT 8×8)</h2>
            <p className="text-sm text-[var(--sc-text-secondary)]">
              {points.length < 4
                ? `Cliquez sur le coin : ${CORNER_LABELS[points.length]}`
                : "4 coins sélectionnés ! Cliquez sur Valider la calibration."}
            </p>
          </div>
          <Button variant="secondary" onClick={onClose}>
            Fermer
          </Button>
        </div>

        <div className="relative overflow-hidden rounded-lg border border-[var(--sc-border)] bg-black">
          <canvas
            ref={canvasRef}
            onClick={handleCanvasClick}
            className="w-full h-auto block cursor-crosshair"
          />
        </div>

        {statusMsg && (
          <div className="text-sm font-medium px-3 py-2 rounded-lg bg-[var(--sc-bg)] border border-[var(--sc-border)]">
            {statusMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {!vision.hasCamera && (
              <Button variant="primary" onClick={() => visionBridge.setMode("HAND_ML")}>
                Allumer la caméra
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => setPoints((prev) => prev.slice(0, -1))}
              disabled={points.length === 0}
            >
              Annuler dernier point
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setPoints([]);
                setStatusMsg("");
              }}
              disabled={points.length === 0}
            >
              Effacer
            </Button>
          </div>

          <Button variant="primary" onClick={handleValidate} disabled={points.length !== 4}>
            Valider la calibration ({points.length}/4)
          </Button>
        </div>
      </div>
    </div>
  );
};

