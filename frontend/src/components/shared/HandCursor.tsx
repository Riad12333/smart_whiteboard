import React, { useEffect, useRef } from "react";
import { visionBridge } from "@/services/visionBridge";

/**
 * Global Viewport Hand Cursor Overlay (#hand-cursor).
 * Covers the entire window above toolbars and modals without blocking pointer events.
 */
export const HandCursor: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener("resize", resize);

    const unsubscribe = visionBridge.subscribe((snap) => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (snap.mode === "MOUSE" || !snap.pointer.detected) return;

      const { clientX, clientY, snapped, dwellProgress, pinching } =
        snap.pointer;
      ctx.save();

      // Inner dot
      ctx.fillStyle = pinching ? "#1971C2" : "#DC2626";
      ctx.beginPath();
      ctx.arc(clientX, clientY, pinching ? 8 : 6, 0, Math.PI * 2);
      ctx.fill();

      // Outer ring
      const radius = snapped ? 20 : 14;
      ctx.strokeStyle = snapped ? "#047857" : pinching ? "#1971C2" : "#16A34A";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(clientX, clientY, radius, 0, Math.PI * 2);
      ctx.stroke();

      // Dwell progress arc (900 ms)
      if (dwellProgress > 0.02) {
        ctx.strokeStyle = "#0B1F3A";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(
          clientX,
          clientY,
          radius + 5,
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * dwellProgress,
        );
        ctx.stroke();
      }

      ctx.restore();
    });

    return () => {
      window.removeEventListener("resize", resize);
      unsubscribe();
    };
  }, []);

  return (
    <canvas
      id="hand-cursor"
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-screen h-screen pointer-events-none z-[9999]"
    />
  );
};
