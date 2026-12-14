import React, { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { AlertTriangle, Check, CheckCircle2, Eye, EyeOff, Hand, MessageCircleQuestion, Pin, Radio, RotateCcw, Sparkles, Undo2, Users, Video, VideoOff, X } from "lucide-react";
import { FloatingWindow } from "@/components/magicboard/FloatingWindow";
import { Button, StatusBadge, Tabs } from "@/components/ui/DesignSystem";
import { liveTeacher, TeacherLiveState } from "@/services/liveClass";
import { visionBridge } from "@/services/visionBridge";

// Teacher control panel for the live class: start/stop the session, show the
// join QR code, share the camera, handle draw requests and student questions.

export function useTeacherLive(): TeacherLiveState {
  const [state, setState] = useState(liveTeacher.getState());
  useEffect(() => liveTeacher.subscribe(setState), []);
  return state;
}

function joinUrlFor(ip: string): string {
  const port = window.location.port ? `:${window.location.port}` : "";
  return `${window.location.protocol}//${ip}${port}${window.location.pathname}#/student`;
}

export const TeacherLivePanel: React.FC<{
  onClose: () => void;
  onToast: (msg: string) => void;
  onPinQuestion: (text: string, name: string) => void;
  onOpenQuiz?: () => void;
  pulseBadgeVisible?: boolean;
  onTogglePulseBadge?: () => void;
  resetPulseOnPage?: boolean;
  onToggleResetPulseOnPage?: (v: boolean) => void;
}> = ({
  onClose,
  onToast,
  onPinQuestion,
  onOpenQuiz,
  pulseBadgeVisible = true,
  onTogglePulseBadge,
  resetPulseOnPage = false,
  onToggleResetPulseOnPage,
}) => {
  const live = useTeacherLive();
  const [tab, setTab] = useState<"requests" | "questions" | "students">("requests");
  const [ipIdx, setIpIdx] = useState(0);
  const [qrUrl, setQrUrl] = useState("");
  const [cameraBusy, setCameraBusy] = useState(false);
  const previewRef = useRef<HTMLVideoElement | null>(null);

  const isLive = live.status !== "idle";
  const ip = live.lanAddresses[ipIdx] ?? live.lanAddresses[0];
  const joinUrl = ip ? joinUrlFor(ip) : "";

  useEffect(() => {
    if (!joinUrl) {
      setQrUrl("");
      return;
    }
    QRCode.toDataURL(joinUrl, { width: 200, margin: 1 }).then(setQrUrl);
  }, [joinUrl]);

  useEffect(() => {
    if (previewRef.current) previewRef.current.srcObject = live.cameraOn ? liveTeacher.getLocalStream() : null;
  }, [live.cameraOn]);

  const requests = live.students.filter((s) => s.handRaised);
  const drawers = live.students.filter((s) => s.canDraw);
  const openQuestions = live.questions.filter((q) => !q.answered);

  const toggleCamera = async () => {
    if (live.cameraOn) {
      liveTeacher.stopCamera();
      onToast("Caméra coupée pour les élèves");
      return;
    }
    setCameraBusy(true);
    try {
      await liveTeacher.startCamera(visionBridge.getVideoElement());
      onToast("Caméra partagée avec les élèves");
    } catch {
      onToast("Impossible d'ouvrir la caméra");
    } finally {
      setCameraBusy(false);
    }
  };

  return (
    <FloatingWindow
      title="Classe en direct"
      icon={<Radio className="w-4 h-4" />}
      badgeText={live.status === "open" ? `${live.students.length} élève(s)` : undefined}
      onClose={onClose}
      className="w-[360px]"
    >
      {!isLive ? (
        <div className="space-y-3 text-sm text-[var(--sc-text-secondary)]">
          <p>
            Les élèves suivent le tableau et votre caméra en direct depuis leur téléphone, posent des questions et
            demandent la permission d'écrire.
          </p>
          {live.error && <p className="text-[var(--sc-danger)]">{live.error}</p>}
          <Button variant="primary" className="w-full" actionId="live:start" onClick={() => liveTeacher.start()}>
            <Radio className="w-4 h-4" /> Démarrer la classe en direct
          </Button>
        </div>
      ) : live.status !== "open" ? (
        <div className="space-y-3 text-sm text-[var(--sc-text-secondary)]">
          <StatusBadge tone="warning">Connexion au serveur…</StatusBadge>
          <p>
            Le serveur de classe ne répond pas. Sur ce PC, lancez-le dans un terminal :
          </p>
          <pre className="rounded-lg bg-[var(--sc-bg)] p-2 text-xs text-[var(--sc-text)]">cd server{"\n"}npm install{"\n"}npm start</pre>
          <Button variant="secondary" className="w-full" onClick={() => liveTeacher.stop()}>
            Annuler
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Join QR code */}
          <div className="flex gap-3 items-center">
            {qrUrl ? (
              <img src={qrUrl} alt="QR code pour rejoindre la classe" className="w-[120px] h-[120px] rounded-xl bg-white p-1 shrink-0" />
            ) : (
              <div className="w-[120px] h-[120px] rounded-xl bg-[var(--sc-bg)] shrink-0" />
            )}
            <div className="min-w-0 space-y-1.5 text-xs text-[var(--sc-text-secondary)]">
              <p className="font-semibold text-[var(--sc-text)] text-sm">Rejoindre la classe</p>
              {joinUrl ? (
                <>
                  <p>Même Wi-Fi que ce PC, puis scannez ou ouvrez :</p>
                  <p className="font-mono break-all text-[var(--sc-text)]">{joinUrl}</p>
                  {live.lanAddresses.length > 1 && (
                    <button
                      type="button"
                      className="underline cursor-pointer"
                      onClick={() => setIpIdx((i) => (i + 1) % live.lanAddresses.length)}
                    >
                      Autre réseau ({ipIdx + 1}/{live.lanAddresses.length})
                    </button>
                  )}
                </>
              ) : (
                <p>Aucun réseau détecté : connectez ce PC au Wi-Fi de la salle.</p>
              )}
            </div>
          </div>

          {/* Camera */}
          <div className="space-y-2">
            <Button
              variant={live.cameraOn ? "danger" : "secondary"}
              className="w-full"
              actionId="live:camera"
              disabled={cameraBusy}
              onClick={toggleCamera}
            >
              {live.cameraOn ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
              {live.cameraOn ? "Arrêter ma caméra" : cameraBusy ? "Ouverture…" : "Partager ma caméra et mon micro"}
            </Button>
            {live.cameraOn && (
              <video ref={previewRef} autoPlay muted playsInline className="w-full rounded-xl bg-black aspect-video object-cover" />
            )}
          </div>

          {/* 1. Compris / pas compris + 2. Quiz éclair */}
          {(() => {
            const { ok, half, lost, total } = live.pulseStats;
            const okPct = total > 0 ? Math.round((ok / total) * 100) : 0;
            const halfPct = total > 0 ? Math.round((half / total) * 100) : 0;
            const lostPct = total > 0 ? Math.round((lost / total) * 100) : 0;
            const highLost = total > 0 && lost / total > 0.3;
            return (
              <div className="rounded-xl border border-[var(--sc-border)] bg-[var(--sc-bg)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--sc-text)]">
                    {total > 0 ? `${okPct} % compris (${total} vote${total > 1 ? "s" : ""})` : "Compris / pas compris (0 vote)"}
                  </span>
                  {highLost && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 text-amber-600 dark:text-amber-300 px-2 py-0.5 text-[11px] font-bold">
                      <AlertTriangle className="w-3 h-3" /> {lostPct} % perdus
                    </span>
                  )}
                </div>
                <div className="h-2.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden flex">
                  {total > 0 && (
                    <>
                      <div className="bg-emerald-500 h-full transition-all" style={{ width: `${okPct}%` }} />
                      <div className="bg-amber-400 h-full transition-all" style={{ width: `${halfPct}%` }} />
                      <div className="bg-rose-500 h-full transition-all" style={{ width: `${lostPct}%` }} />
                    </>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--sc-text-secondary)]">
                  <span>Compris: {ok} · Moitié: {half} · Perdu: {lost}</span>
                  <div className="flex items-center gap-1">
                    {onTogglePulseBadge && (
                      <button
                        type="button"
                        onClick={onTogglePulseBadge}
                        title={pulseBadgeVisible ? "Masquer la pastille tableau" : "Afficher la pastille tableau"}
                        className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                      >
                        {pulseBadgeVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => liveTeacher.resetPulse()}>
                      <RotateCcw className="w-3 h-3" /> Réinitialiser
                    </Button>
                  </div>
                </div>
                {onToggleResetPulseOnPage && (
                  <label className="flex items-center gap-2 text-[11px] text-[var(--sc-text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resetPulseOnPage}
                      onChange={(e) => onToggleResetPulseOnPage(e.target.checked)}
                    />
                    Réinitialiser à chaque changement de page
                  </label>
                )}
              </div>
            );
          })()}

          {onOpenQuiz && (
            <Button variant="primary" className="w-full" onClick={onOpenQuiz}>
              <Sparkles className="w-4 h-4" />
              {live.quiz ? "Quiz éclair en cours…" : "Quiz éclair"}
            </Button>
          )}

          <Tabs
            tabs={[
              { id: "requests", label: `Demandes${requests.length ? ` (${requests.length})` : ""}` },
              { id: "questions", label: `Questions${openQuestions.length ? ` (${openQuestions.length})` : ""}` },
              { id: "students", label: `Élèves (${live.students.length})` },
            ]}
            activeTab={tab}
            onChange={(id) => setTab(id as typeof tab)}
          />

          {tab === "requests" && (
            <div className="space-y-2">
              {requests.length === 0 && drawers.length === 0 && (
                <p className="text-xs text-[var(--sc-text-secondary)]">Aucune demande pour écrire au tableau.</p>
              )}
              {requests.map((s) => (
                <div key={s.id} className="flex items-center gap-2 rounded-xl border border-[var(--sc-border)] p-2">
                  <Hand className="w-4 h-4 text-amber-500 shrink-0" />
                  <span className="flex-1 truncate text-sm text-[var(--sc-text)]">{s.name}</span>
                  <Button size="sm" variant="primary" onClick={() => liveTeacher.grant(s.id)}>
                    <Check className="w-4 h-4" /> Accepter
                  </Button>
                  <Button size="sm" variant="ghost" aria-label={`Refuser ${s.name}`} onClick={() => liveTeacher.deny(s.id)}>
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              ))}
              {drawers.map((s) => (
                <div key={s.id} className="flex items-center gap-2 rounded-xl bg-[var(--sc-accent-light)] p-2">
                  <CheckCircle2 className="w-4 h-4 text-[var(--sc-accent)] shrink-0" />
                  <span className="flex-1 truncate text-sm text-[var(--sc-text)]">{s.name} écrit au tableau</span>
                  <Button size="sm" variant="secondary" onClick={() => liveTeacher.revoke(s.id)}>
                    Retirer
                  </Button>
                </div>
              ))}
              {drawers.length > 1 && (
                <Button size="sm" variant="ghost" className="w-full" onClick={() => liveTeacher.revokeAll()}>
                  Retirer à tous
                </Button>
              )}
            </div>
          )}

          {tab === "questions" && (
            <div className="space-y-2">
              {live.questions.length === 0 && (
                <p className="text-xs text-[var(--sc-text-secondary)]">Aucune question pour l'instant.</p>
              )}
              {[...live.questions].reverse().map((q) => (
                <div
                  key={q.id}
                  className={`rounded-xl border border-[var(--sc-border)] p-2.5 space-y-1.5 ${q.answered ? "opacity-55" : ""}`}
                >
                  <div className="flex items-center gap-2 text-xs text-[var(--sc-text-secondary)]">
                    <MessageCircleQuestion className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-semibold text-[var(--sc-text)] truncate">{q.name}</span>
                    <span>{new Date(q.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  </div>
                  <p className="text-sm text-[var(--sc-text)] whitespace-pre-wrap break-words">{q.text}</p>
                  <div className="flex gap-1.5">
                    <Button size="sm" variant={q.answered ? "ghost" : "secondary"} onClick={() => liveTeacher.setAnswered(q.id, !q.answered)}>
                      {q.answered ? <Undo2 className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                      {q.answered ? "Rouvrir" : "Répondue"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => onPinQuestion(q.text, q.name)}>
                      <Pin className="w-3.5 h-3.5" /> Au tableau
                    </Button>
                  </div>
                </div>
              ))}
              {live.questions.length > 0 && (
                <Button size="sm" variant="ghost" className="w-full" onClick={() => liveTeacher.clearQuestions()}>
                  Effacer toutes les questions
                </Button>
              )}
            </div>
          )}

          {tab === "students" && (
            <div className="space-y-1.5">
              {live.students.length === 0 && (
                <p className="text-xs text-[var(--sc-text-secondary)]">Aucun élève connecté.</p>
              )}
              {live.students.map((s) => (
                <div key={s.id} className="flex items-center gap-2 text-sm text-[var(--sc-text)]">
                  <Users className="w-3.5 h-3.5 text-[var(--sc-text-secondary)] shrink-0" />
                  <span className="flex-1 truncate">{s.name}</span>
                  {s.canDraw && <StatusBadge tone="ok">écrit</StatusBadge>}
                  {s.handRaised && <StatusBadge tone="warning">main levée</StatusBadge>}
                </div>
              ))}
            </div>
          )}

          <Button variant="ghost" className="w-full" actionId="live:stop" onClick={() => liveTeacher.stop()}>
            Terminer la classe en direct
          </Button>
        </div>
      )}
    </FloatingWindow>
  );
};
