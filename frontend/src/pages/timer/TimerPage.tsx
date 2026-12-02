import React, { useEffect, useState } from "react";
import { Pause, Play, RotateCcw, Timer as TimerIcon } from "lucide-react";
import { Button, Card, StatusBadge } from "@/components/ui/DesignSystem";

export const TimerPage: React.FC = () => {
  const [mode, setMode] = useState<"countdown" | "stopwatch">("countdown");
  const [presetSec, setPresetSec] = useState(300);
  const [seconds, setSeconds] = useState(300);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setSeconds((s) => {
        if (mode === "countdown") {
          if (s <= 1) {
            setRunning(false);
            return 0;
          }
          return s - 1;
        }
        return s + 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running, mode]);

  const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <h1 className="text-3xl font-bold">Minuteur de classe</h1>

      <Card>
        <div className="flex flex-col items-center py-6 space-y-6">
          <div className="flex gap-2 sc-action-group">
            <Button
              variant={mode === "countdown" ? "primary" : "secondary"}
              onClick={() => {
                setRunning(false);
                setMode("countdown");
                setSeconds(presetSec);
              }}
            >
              Compte à rebours
            </Button>
            <Button
              variant={mode === "stopwatch" ? "primary" : "secondary"}
              onClick={() => {
                setRunning(false);
                setMode("stopwatch");
                setSeconds(0);
              }}
            >
              Chronomètre
            </Button>
          </div>

          <div
            className={`text-6xl font-mono font-bold tracking-wider px-8 py-4 rounded-2xl border ${
              mode === "countdown" && seconds === 0
                ? "bg-[var(--sc-danger-bg)] text-[var(--sc-danger)] border-red-400"
                : "bg-[var(--sc-bg)] border-[var(--sc-border)]"
            }`}
          >
            {fmt(seconds)}
          </div>

          {mode === "countdown" && seconds === 0 && <StatusBadge tone="error">Temps écoulé !</StatusBadge>}

          {mode === "countdown" && (
            <div className="flex flex-wrap gap-2 justify-center sc-action-group">
              {[60, 180, 300, 600, 900].map((p) => (
                <Button
                  key={p}
                  size="sm"
                  variant={presetSec === p ? "primary" : "secondary"}
                  onClick={() => {
                    setRunning(false);
                    setPresetSec(p);
                    setSeconds(p);
                  }}
                >
                  {p / 60} min
                </Button>
              ))}
            </div>
          )}

          <div className="flex gap-3 sc-action-group">
            <Button variant="primary" size="lg" onClick={() => setRunning(!running)} actionId="timer:toggle">
              {running ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
              <span>{running ? "Pause" : "Démarrer"}</span>
            </Button>
            <Button
              variant="secondary"
              size="lg"
              onClick={() => {
                setRunning(false);
                setSeconds(mode === "countdown" ? presetSec : 0);
              }}
              actionId="timer:reset"
            >
              <RotateCcw className="w-5 h-5" /> Réinitialiser
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
};
