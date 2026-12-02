import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Download, Play, QrCode, RefreshCw, Square, UserCheck } from "lucide-react";
import {
  Button,
  Card,
  EmptyState,
  Input,
  Select,
  StatusBadge,
  Toast,
} from "@/components/ui/DesignSystem";
import { AttendanceService, CourseService, StudentService } from "@/services/mock/services";
import { AttendanceSession } from "@/services/mock/types";

export const AttendancePage: React.FC = () => {
  const courses = CourseService.list();
  const students = StudentService.list();
  const [sessions, setSessions] = useState<AttendanceSession[]>(() => AttendanceService.list());

  const [courseId, setCourseId] = useState(courses[0]?.id ?? "");
  const [lessonTitle, setLessonTitle] = useState("Séance du jour");
  const [baseUrl, setBaseUrl] = useState("https://smart-classroom.usthb.dz/checkin");
  const [activeSession, setActiveSession] = useState<AttendanceSession | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const generateQr = async (session: AttendanceSession) => {
    const payload = `${baseUrl}?session=${session.id}&token=${session.token}`;
    const url = await QRCode.toDataURL(payload, { width: 280, margin: 2 });
    setQrDataUrl(url);
  };

  useEffect(() => {
    if (!activeSession || !activeSession.active) return;
    const id = setInterval(() => {
      const rem = Math.max(0, Math.floor((activeSession.expiresAt - Date.now()) / 1000));
      setSecondsLeft(rem);
      if (rem === 0) {
        showToast("QR expiré — régénérez le code");
      }
    }, 1000);
    return () => clearInterval(id);
  }, [activeSession]);

  const startSession = async () => {
    const token = Math.random().toString(36).slice(2, 10).toUpperCase();
    const created: AttendanceSession = {
      id: `att-${Date.now()}`,
      courseId,
      lessonTitle: lessonTitle.trim() || "Séance",
      token,
      expiresAt: Date.now() + 180_000, // 3 minutes validity
      active: true,
      confirmations: [],
      createdAt: new Date().toISOString(),
    };
    setActiveSession(created);
    setSecondsLeft(180);
    await generateQr(created);
    showToast("Session de présence démarrée");
  };

  const regenerateQr = async () => {
    if (!activeSession) return;
    const updated = {
      ...activeSession,
      token: Math.random().toString(36).slice(2, 10).toUpperCase(),
      expiresAt: Date.now() + 180_000,
    };
    setActiveSession(updated);
    setSecondsLeft(180);
    await generateQr(updated);
    showToast("QR Code régénéré");
  };

  const simulateStudentScan = () => {
    if (!activeSession || !activeSession.active) return;
    if (secondsLeft <= 0) {
      showToast("QR expiré : impossible de valider");
      return;
    }
    const alreadyIds = new Set(activeSession.confirmations.map((c) => c.studentId));
    const candidate = students.find((s) => !alreadyIds.has(s.id));
    if (!candidate) {
      showToast("Tous les étudiants enregistrés ont déjà validé !");
      return;
    }
    const next: AttendanceSession = {
      ...activeSession,
      confirmations: [
        {
          studentId: candidate.id,
          studentName: candidate.fullName,
          group: candidate.group,
          timestamp: new Date().toLocaleTimeString("fr-FR"),
        },
        ...activeSession.confirmations,
      ],
    };
    setActiveSession(next);
    showToast(`Présence simulée : ${candidate.fullName}`);
  };

  const closeSession = () => {
    if (!activeSession) return;
    const closed = { ...activeSession, active: false };
    const next = [closed, ...sessions];
    AttendanceService.saveAll(next);
    setSessions(next);
    setActiveSession(null);
    setQrDataUrl("");
    showToast("Session clôturée et archivée");
  };

  const exportCsv = (sess: AttendanceSession) => {
    const rows = [
      "Etudiant,Groupe,Heure",
      ...sess.confirmations.map((c) => `"${c.studentName}","${c.group}","${c.timestamp}"`),
    ].join("\n");
    const blob = new Blob([rows], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `presences_${sess.lessonTitle.replace(/\s+/g, "_")}.csv`;
    a.click();
  };

  const presentCount = activeSession?.confirmations.length ?? 0;
  const absentCount = Math.max(0, students.length - presentCount);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-3xl font-bold">Présences par QR Code</h1>
            <StatusBadge tone="simulation">Simulation (sans backend)</StatusBadge>
          </div>
          <p className="text-[var(--sc-text-secondary)]">
            Générez un QR temporaire côté client et suivez les validations en direct.
          </p>
        </div>
      </div>

      {!activeSession ? (
        <Card title="Nouvelle séance d'appel">
          <div className="grid md:grid-cols-3 gap-4 mb-4">
            <Select
              label="Cours"
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
              options={courses.map((c) => ({ value: c.id, label: c.name }))}
            />
            <Input label="Séance" value={lessonTitle} onChange={(e) => setLessonTitle(e.target.value)} />
            <Input label="URL cible du QR" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          </div>
          <Button variant="primary" size="lg" onClick={startSession} actionId="attendance:start">
            <Play className="w-5 h-5" /> Start Attendance
          </Button>
        </Card>
      ) : (
        <div className="grid lg:grid-cols-2 gap-6">
          <Card title={activeSession.lessonTitle} subtitle={`Token session : ${activeSession.token}`}>
            <div className="flex flex-col items-center text-center space-y-4">
              {qrDataUrl && <img src={qrDataUrl} alt="QR Code Présence" className="rounded-xl border border-[var(--sc-border)] bg-white p-2" />}
              <div className="text-lg font-bold">
                Validité : {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
              </div>
              <div className="flex flex-wrap gap-2 justify-center sc-action-group">
                <Button variant="secondary" onClick={regenerateQr} actionId="attendance:regen">
                  <RefreshCw className="w-4 h-4" /> Regenerate QR
                </Button>
                <Button variant="primary" onClick={simulateStudentScan} actionId="attendance:sim-scan">
                  <UserCheck className="w-4 h-4" /> Simuler un scan (Démo)
                </Button>
                <Button variant="danger" onClick={closeSession} actionId="attendance:close">
                  <Square className="w-4 h-4" /> Close Session
                </Button>
              </div>
            </div>
          </Card>

          <Card title="Suivi en temps réel">
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="p-3 rounded-xl bg-[var(--sc-accent-light)] text-[var(--sc-accent)] text-center">
                <div className="text-2xl font-bold">{presentCount}</div>
                <div className="text-xs font-semibold uppercase">Présents</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--sc-bg)] text-[var(--sc-text-secondary)] text-center border border-[var(--sc-border)]">
                <div className="text-2xl font-bold">{absentCount}</div>
                <div className="text-xs font-semibold uppercase">Absents</div>
              </div>
            </div>

            {activeSession.confirmations.length === 0 ? (
              <EmptyState title="En attente de scans" description="Utilisez « Simuler un scan (Démo) » pour tester." />
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {activeSession.confirmations.map((c) => (
                  <div key={c.studentId} className="p-2.5 rounded-lg border border-[var(--sc-border)] flex justify-between text-sm">
                    <span className="font-medium">
                      {c.studentName} ({c.group})
                    </span>
                    <span className="text-[var(--sc-text-meta)]">{c.timestamp}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Session History */}
      <Card title="Historique des appels">
        {sessions.length === 0 ? (
          <p className="text-sm text-[var(--sc-text-secondary)]">Aucune session archivée.</p>
        ) : (
          <div className="space-y-2">
            {sessions.map((s) => (
              <div key={s.id} className="p-3 rounded-lg border border-[var(--sc-border)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-[var(--sc-accent)]" /> {s.lessonTitle}
                  </div>
                  <div className="text-xs text-[var(--sc-text-meta)]">
                    {new Date(s.createdAt).toLocaleString("fr-FR")} • {s.confirmations.length} présent(s)
                  </div>
                </div>
                <Button size="sm" variant="secondary" onClick={() => exportCsv(s)}>
                  <Download className="w-4 h-4" /> Export CSV
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Toast message={toast} />
    </div>
  );
};
