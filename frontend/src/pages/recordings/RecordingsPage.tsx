import React, { useEffect, useRef, useState } from "react";
import { Download, Edit3, Pause, Play, Square, Trash2, Video } from "lucide-react";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
  StatusBadge,
  Toast,
} from "@/components/ui/DesignSystem";
import { CourseService, RecordingService } from "@/services/mock/services";
import { RecordingItem } from "@/services/mock/types";

export const RecordingsPage: React.FC = () => {
  const courses = CourseService.list();
  const [recordings, setRecordings] = useState<RecordingItem[]>(() => RecordingService.list());
  const [recState, setRecState] = useState<"idle" | "recording" | "paused">("idle");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [markers, setMarkers] = useState<Array<{ timeSec: number; label: string }>>([]);
  const [renameTarget, setRenameTarget] = useState<RecordingItem | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<RecordingItem | null>(null);
  const [previewItem, setPreviewItem] = useState<RecordingItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  useEffect(() => {
    if (recState !== "recording") return;
    const id = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [recState]);

  const startDemoRec = () => {
    setElapsedSec(0);
    setMarkers([{ timeSec: 0, label: "Début de la séance" }]);
    setRecState("recording");
    showToast("Enregistrement démarré");
  };

  const stopDemoRec = () => {
    const created: RecordingItem = {
      id: `rec-${Date.now()}`,
      title: `Séance du ${new Date().toLocaleDateString("fr-FR")}`,
      courseName: courses[0]?.name ?? "Cours",
      durationSec: Math.max(1, elapsedSec),
      createdAt: new Date().toISOString(),
      markers,
      isSimulated: true,
    };
    const next = [created, ...recordings];
    RecordingService.saveAll(next);
    setRecordings(next);
    setRecState("idle");
    setElapsedSec(0);
    showToast("Séance enregistrée dans l'historique");
  };

  const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-3xl font-bold">Recording Studio</h1>
            <StatusBadge tone="simulation">Simulation (Canvas réel dans le Studio)</StatusBadge>
          </div>
          <p className="text-[var(--sc-text-secondary)]">
            Contrôlez vos enregistrements, marqueurs temporels et exportez vos séances.
          </p>
        </div>
      </div>

      {/* Recorder Console */}
      <Card title="Console d'enregistrement">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="text-3xl font-mono font-bold">{fmt(elapsedSec)}</div>
            {recState === "recording" && <StatusBadge tone="error">● REC</StatusBadge>}
            {recState === "paused" && <StatusBadge tone="warning">PAUSE</StatusBadge>}
            {recState === "idle" && <StatusBadge tone="neutral">PRÊT</StatusBadge>}
          </div>

          <div className="flex flex-wrap gap-2 sc-action-group">
            {recState === "idle" && (
              <Button variant="primary" size="lg" onClick={startDemoRec} actionId="rec:start">
                <Play className="w-5 h-5" /> Start
              </Button>
            )}
            {recState === "recording" && (
              <>
                <Button variant="secondary" onClick={() => setRecState("paused")} actionId="rec:pause">
                  <Pause className="w-4 h-4" /> Pause
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setMarkers((m) => [...m, { timeSec: elapsedSec, label: `Marqueur ${m.length + 1}` }])}
                >
                  + Marqueur
                </Button>
                <Button variant="danger" onClick={stopDemoRec} actionId="rec:stop">
                  <Square className="w-4 h-4" /> Stop
                </Button>
              </>
            )}
            {recState === "paused" && (
              <>
                <Button variant="primary" onClick={() => setRecState("recording")} actionId="rec:resume">
                  <Play className="w-4 h-4" /> Resume
                </Button>
                <Button variant="danger" onClick={stopDemoRec} actionId="rec:stop">
                  <Square className="w-4 h-4" /> Stop
                </Button>
              </>
            )}
          </div>
        </div>
        <canvas ref={previewCanvasRef} className="hidden" />
      </Card>

      {/* History */}
      <Card title={`Historique des enregistrements (${recordings.length})`}>
        {recordings.length === 0 ? (
          <EmptyState title="Aucun enregistrement" description="Démarrez un enregistrement ci-dessus ou depuis le Studio." />
        ) : (
          <div className="space-y-3">
            {recordings.map((rec) => (
              <div key={rec.id} className="p-4 rounded-xl border border-[var(--sc-border)] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold flex items-center gap-2">
                    <Video className="w-4 h-4 text-[var(--sc-accent)]" />
                    <span>{rec.title}</span>
                    {rec.isSimulated && <StatusBadge tone="simulation">Simulation</StatusBadge>}
                  </div>
                  <div className="text-xs text-[var(--sc-text-meta)] mt-1">
                    {rec.courseName} • Durée : {fmt(rec.durationSec)} • {new Date(rec.createdAt).toLocaleString("fr-FR")}
                  </div>
                  {rec.markers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {rec.markers.map((m, i) => (
                        <span key={i} className="px-2 py-0.5 text-xs rounded bg-[var(--sc-bg)] border border-[var(--sc-border)]">
                          {fmt(m.timeSec)} — {m.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 sc-action-group">
                  <Button size="sm" variant="primary" onClick={() => setPreviewItem(rec)}>
                    <Play className="w-4 h-4" /> Lire
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const blob = new Blob([JSON.stringify(rec, null, 2)], { type: "application/json" });
                      const a = document.createElement("a");
                      a.href = URL.createObjectURL(blob);
                      a.download = `${rec.title.replace(/\s+/g, "_")}.json`;
                      a.click();
                      showToast("Métadonnées exportées");
                    }}
                  >
                    <Download className="w-4 h-4" /> Export
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="Renommer"
                    onClick={() => {
                      setRenameTarget(rec);
                      setRenameVal(rec.title);
                    }}
                  >
                    <Edit3 className="w-4 h-4" />
                  </Button>
                  <Button size="sm" variant="ghost" aria-label="Supprimer" onClick={() => setDeleteTarget(rec)}>
                    <Trash2 className="w-4 h-4 text-[var(--sc-danger)]" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal open={Boolean(previewItem)} onClose={() => setPreviewItem(null)} title={previewItem?.title ?? "Lecture"}>
        <div className="space-y-3">
          <div className="aspect-video rounded-xl bg-[var(--sc-navy)] text-white flex flex-col items-center justify-center p-6 text-center">
            <Video className="w-10 h-10 mb-2 text-[var(--sc-accent)]" />
            <p className="font-semibold">{previewItem?.title}</p>
            <p className="text-xs text-slate-300 mt-1">
              Durée : {fmt(previewItem?.durationSec ?? 0)} ({previewItem?.isSimulated ? "Démonstration simulée" : "Capture Canvas"})
            </p>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(renameTarget)} onClose={() => setRenameTarget(null)} title="Renommer la séance">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (renameTarget && renameVal.trim()) {
              const next = recordings.map((r) => (r.id === renameTarget.id ? { ...r, title: renameVal.trim() } : r));
              RecordingService.saveAll(next);
              setRecordings(next);
              setRenameTarget(null);
            }
          }}
          className="space-y-4"
        >
          <Input label="Titre" value={renameVal} onChange={(e) => setRenameVal(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRenameTarget(null)}>
              Annuler
            </Button>
            <Button type="submit" variant="primary">
              Enregistrer
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer cet enregistrement ?"
        message={`« ${deleteTarget?.title ?? ""} » sera définitivement supprimé.`}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            const next = recordings.filter((r) => r.id !== deleteTarget.id);
            RecordingService.saveAll(next);
            setRecordings(next);
            setDeleteTarget(null);
            showToast("Enregistrement supprimé");
          }
        }}
      />

      <Toast message={toast} />
    </div>
  );
};
