import React, { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  AlertCircle,
  BookOpen,
  Camera,
  Check,
  Copy,
  Dices,
  Download,
  FileText,
  Folder,
  FolderOpen,
  GitBranch,
  HelpCircle,
  History,
  Image as ImageIcon,
  Lightbulb,
  Pause,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Square,
  Timer as TimerIcon,
  Trash2,
  Upload,
  UserCheck,
  Video,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Button, Input, StatusBadge } from "@/components/ui/DesignSystem";
import { FloatingWindow } from "@/components/magicboard/FloatingWindow";
import { AiAttachment, AiProvider, AiService, CourseService, LibraryService, RecordingService, StudentService } from "@/services/mock/services";
import { Course, LibraryDocument, RecordingItem, Student } from "@/services/mock/types";
import { idbDeleteFile, idbGetFile } from "@/services/storage";
import { parseStudentsFile } from "@/utils/studentImport";
import {
  deriveRoomPin,
  deriveSlotToken,
  getNtfyTopic,
  getSlotSecondsRemaining,
  getTimeSlot,
} from "@/utils/attendanceCrypto";
import { visionBridge, VisionMode, VisionSnapshot } from "@/services/visionBridge";
import { CalibrationModal } from "@/components/shared/CalibrationModal";
import { useAiChat } from "@/hooks/useAiChat";
import { useVoiceWakeWord } from "@/hooks/useVoiceWakeWord";
import { AiAssistantContent, resolveCopyableText } from "@/components/ai/AiMarkdownRenderer";
import { AiHistoryDrawer, AiKeyVault, AiPromptComposer, PROVIDER_META } from "@/components/ai/AiPromptComposer";
import { VoiceAssistantSettings } from "@/components/ai/VoiceAssistantSettings";
import { MADJID_GREETING_TEXT, VoiceSettings, WakeWordState } from "@/services/voice/wakeWordTypes";
import { AiMindMapData } from "@/utils/aiStructured";

/* ==================== 1. Bibliothèque de cours ==================== */
const cleanCourseTitle = (filename: string) =>
  filename
    .replace(/\.[^/.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim() || "Nouveau cours";

export const LibraryFloatingPanel: React.FC<{
  onClose: () => void;
  onOpenDocument: (docId: string) => void;
  onToast: (msg: string) => void;
}> = ({ onClose, onOpenDocument, onToast }) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const didSyncRef = useRef(false);
  const [docs, setDocs] = useState<LibraryDocument[]>(() => LibraryService.list());
  const [courses, setCourses] = useState<Course[]>(() => CourseService.list());
  const [search, setSearch] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const [selectedCourseId, setSelectedCourseId] = useState<string>(() => CourseService.list()[0]?.id ?? "");

  // Nettoyage des doublons éventuels et rattachement unique à l'ouverture
  useEffect(() => {
    if (didSyncRef.current) return;
    didSyncRef.current = true;

    const currentDocs = LibraryService.list();
    let currentCourses = CourseService.list();

    // Dédupliquer les cours ayant exactement le même nom
    const seenNames = new Set<string>();
    const dedupedCourses: Course[] = [];
    let removedDupes = false;
    for (const c of currentCourses) {
      const key = c.name.trim().toLowerCase();
      if (seenNames.has(key)) {
        removedDupes = true;
        continue;
      }
      seenNames.add(key);
      dedupedCourses.push(c);
    }
    if (removedDupes) {
      CourseService.saveAll(dedupedCourses);
      currentCourses = dedupedCourses;
    }

    // Rattacher une seule fois les PDF/PPTX orphelins à un cours unique
    const unlinkedCourseDocs = currentDocs.filter(
      (d) => (d.type === "pdf" || d.type === "pptx") && (!d.courseId || !currentCourses.some((c) => c.id === d.courseId))
    );
    if (unlinkedCourseDocs.length > 0) {
      for (const d of unlinkedCourseDocs) {
        const title = cleanCourseTitle(d.name);
        let existing = currentCourses.find((c) => c.name.trim().toLowerCase() === title.toLowerCase());
        if (!existing) {
          existing = CourseService.create({
            name: title,
            subject: d.type.toUpperCase(),
            description: `Cours importé (${d.name})`,
          });
          currentCourses = CourseService.list();
        }
        CourseService.update(existing.id, {
          documentIds: Array.from(new Set([...existing.documentIds, d.id])),
        });
        LibraryService.update(d.id, { courseId: existing.id, folder: "Mes cours" });
      }
    }

    const finalCourses = CourseService.list();
    setCourses(finalCourses);
    setDocs(LibraryService.list());
    if (finalCourses[0]) setSelectedCourseId(finalCourses[0].id);
  }, []);

  const refreshAll = () => {
    setCourses(CourseService.list());
    setDocs(LibraryService.list());
  };

  const handleImport = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    let lastCourseId = selectedCourseId;
    let courseCount = 0;

    for (const f of Array.from(files)) {
      const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
      const isCourseDoc = ext === "pdf" || ext === "pptx" || ext === "ppt";

      let targetCourseId = selectedCourseId || undefined;
      if (isCourseDoc && !targetCourseId) {
        const title = cleanCourseTitle(f.name);
        const existing = CourseService.list().find((c) => c.name.trim().toLowerCase() === title.toLowerCase());
        const target =
          existing ??
          CourseService.create({
            name: title,
            subject: ext.toUpperCase(),
            description: `Cours importé (${f.name})`,
          });
        targetCourseId = target.id;
        lastCourseId = target.id;
        courseCount++;
      }

      const imported = await LibraryService.importFile(f, isCourseDoc ? "Mes cours" : "Images", targetCourseId);
      if (targetCourseId) {
        const target = CourseService.list().find((c) => c.id === targetCourseId);
        if (target) {
          CourseService.update(targetCourseId, {
            documentIds: Array.from(new Set([...target.documentIds, imported.id])),
          });
        }
      }
    }

    if (lastCourseId) setSelectedCourseId(lastCourseId);
    refreshAll();
    onToast(
      courseCount > 0
        ? `${files.length} fichier(s) enregistré(s) dans Mes cours`
        : `${files.length} document(s) importé(s)`
    );
  };

  const handleDeleteCourse = async (courseId: string) => {
    const linkedDocs = LibraryService.list().filter((d) => d.courseId === courseId);
    for (const d of linkedDocs) {
      await LibraryService.remove(d.id);
    }
    CourseService.remove(courseId);
    if (selectedCourseId === courseId) setSelectedCourseId("");
    refreshAll();
    onToast("Cours supprimé");
  };

  const handleDeleteAllCourses = async () => {
    const allCourses = CourseService.list();
    for (const c of allCourses) {
      const linkedDocs = LibraryService.list().filter((d) => d.courseId === c.id);
      for (const d of linkedDocs) {
        await LibraryService.remove(d.id);
      }
    }
    CourseService.saveAll([]);
    setSelectedCourseId("");
    refreshAll();
    onToast("Tous les cours ont été supprimés");
  };

  const handleDeleteDoc = async (docId: string) => {
    await LibraryService.remove(docId);
    refreshAll();
    onToast("Document supprimé");
  };

  const q = search.trim().toLowerCase();
  const filteredCourses = useMemo(
    () =>
      courses.filter((c) => {
        if (!q) return true;
        const courseDocs = docs.filter((d) => d.courseId === c.id || c.documentIds.includes(d.id));
        return c.name.toLowerCase().includes(q) || courseDocs.some((d) => d.name.toLowerCase().includes(q));
      }),
    [courses, docs, q]
  );

  const resourceDocs = useMemo(
    () =>
      docs.filter(
        (d) =>
          (d.type === "image" || !d.courseId) &&
          (!q || d.name.toLowerCase().includes(q))
      ),
    [docs, q]
  );

  return (
    <FloatingWindow
      title="Bibliothèque de cours"
      icon={<FolderOpen className="w-4 h-4" />}
      onClose={onClose}
      className="w-[340px] max-h-[78vh]"
    >
      <div className="space-y-3">
        <input
          ref={fileRef}
          type="file"
          multiple
          accept=".pdf,.png,.jpg,.jpeg,.webp,.ppt,.pptx"
          className="hidden"
          onChange={(e) => handleImport(e.target.files)}
        />

        {showSearch && (
          <div className="flex items-center gap-1.5">
            <Input
              autoFocus
              placeholder="Rechercher un cours, un PDF..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <Button size="sm" variant="ghost" onClick={() => setSearch("")}>
                Effacer
              </Button>
            )}
          </div>
        )}

        {/* Section MES COURS */}
        <div className="rounded-xl border border-[var(--sc-border)] p-2.5 bg-[var(--sc-bg)]/60 space-y-2">
          <div className="flex items-center justify-between gap-1">
            <div className="text-xs font-bold text-[var(--sc-text-primary)] flex items-center gap-1.5">
              <Folder className="w-3.5 h-3.5 text-amber-500" />
              <span>Mes cours</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-[var(--sc-accent-soft)] text-[var(--sc-accent)] font-semibold">
                {courses.length}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                data-hand-target=""
                onClick={() => {
                  setShowSearch((v) => !v);
                  if (showSearch) setSearch("");
                }}
                className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                  showSearch
                    ? "bg-[var(--sc-accent)] text-white"
                    : "text-[var(--sc-text-secondary)] hover:bg-[var(--sc-surface)]"
                }`}
                title="Rechercher un cours"
                aria-label="Rechercher un cours"
              >
                <Search className="w-3.5 h-3.5" />
              </button>
              {courses.length > 0 && (
                <button
                  type="button"
                  data-hand-target=""
                  onClick={handleDeleteAllCourses}
                  className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer transition-colors"
                  title="Tout supprimer"
                  aria-label="Supprimer tous les cours"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <Button size="sm" variant="primary" className="!h-7 !px-2 text-[11px]" onClick={() => fileRef.current?.click()}>
                <Upload className="w-3 h-3" /> Importer
              </Button>
            </div>
          </div>

          {filteredCourses.length === 0 ? (
            <p className="text-[11px] text-[var(--sc-text-meta)] py-2 text-center">
              Importez un PDF pour l&apos;enregistrer automatiquement dans Mes cours.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
              {filteredCourses.map((c) => {
                const courseDocs = docs.filter((d) => d.courseId === c.id || c.documentIds.includes(d.id));
                const isSelected = selectedCourseId === c.id;
                return (
                  <div
                    key={c.id}
                    className={`rounded-xl border transition-colors ${
                      isSelected
                        ? "border-[var(--sc-accent)]/50 bg-[var(--sc-surface)] shadow-sm"
                        : "border-transparent bg-[var(--sc-surface)]/70 hover:border-[var(--sc-border)]"
                    }`}
                  >
                    <div className="flex items-center gap-1 p-1.5">
                      <button
                        type="button"
                        data-hand-target=""
                        onClick={() => {
                          setSelectedCourseId(isSelected ? "" : c.id);
                          if (courseDocs.length === 1) onOpenDocument(courseDocs[0].id);
                        }}
                        className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer px-1 py-0.5"
                      >
                        <BookOpen className="w-3.5 h-3.5 text-[var(--sc-accent)] shrink-0" />
                        <span className="text-xs font-semibold truncate text-[var(--sc-text-primary)]">{c.name}</span>
                        <span className="ml-auto text-[10px] font-medium px-1.5 py-0.5 rounded bg-[var(--sc-bg)] text-[var(--sc-text-meta)] shrink-0">
                          {courseDocs.length}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCourse(c.id)}
                        className="p-1 rounded-lg text-[var(--sc-text-meta)] hover:text-rose-500 cursor-pointer"
                        aria-label={`Supprimer ${c.name}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>

                    {isSelected && courseDocs.length > 0 && (
                      <div className="px-2 pb-2 space-y-1 border-t border-[var(--sc-border)]/60 pt-1.5">
                        {courseDocs.map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            data-hand-target=""
                            data-action={`lib:open:${d.id}`}
                            onClick={() => onOpenDocument(d.id)}
                            className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[var(--sc-bg)] hover:bg-[var(--sc-accent-soft)] text-left cursor-pointer transition-colors"
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              <FileText className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                              <span className="text-xs truncate text-[var(--sc-text-primary)]">{d.name}</span>
                            </span>
                            <span className="text-[10px] font-semibold text-[var(--sc-accent)] shrink-0">Ouvrir</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Section IMAGES & RESSOURCES */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--sc-text-meta)] uppercase tracking-wider">
              Images &amp; Ressources ({resourceDocs.length})
            </span>
          </div>

          <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
            {resourceDocs.map((d) => (
              <div key={d.id} className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="secondary"
                  className="flex-1 min-w-0 justify-between text-xs"
                  onClick={() => onOpenDocument(d.id)}
                  actionId={`lib:open:${d.id}`}
                >
                  <span className="flex items-center gap-2 truncate">
                    {d.type === "image" ? (
                      <ImageIcon className="w-3.5 h-3.5 text-[var(--sc-accent)] shrink-0" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    )}
                    <span className="truncate">{d.name}</span>
                  </span>
                  <span className="text-[10px] text-[var(--sc-text-meta)] uppercase shrink-0">{d.type}</span>
                </Button>
                <button
                  type="button"
                  onClick={() => handleDeleteDoc(d.id)}
                  className="p-1.5 rounded-lg text-[var(--sc-text-meta)] hover:text-rose-500 cursor-pointer"
                  aria-label={`Supprimer ${d.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </FloatingWindow>
  );
};

/* ==================== 2. Présence (QR Code Anti-Triche) ==================== */
interface PresentEntry {
  id: string;
  matricule: string;
  fullName: string;
  time: string;
}

export const AttendanceFloatingPanel: React.FC<{
  onClose: () => void;
  onToast: (msg: string) => void;
}> = ({ onClose, onToast }) => {
  const [sessionId] = useState(() => `S${Date.now().toString(36).slice(-5).toUpperCase()}`);
  const [secret, setSecret] = useState(() => Math.random().toString(36).slice(2, 10).toUpperCase());
  const [slot, setSlot] = useState(() => getTimeSlot());
  const [slotSec, setSlotSec] = useState(() => getSlotSecondsRemaining());
  const [qrUrl, setQrUrl] = useState("");
  const [geoLock, setGeoLock] = useState<string | null>(null);
  const [presentList, setPresentList] = useState<PresentEntry[]>([]);

  const sig = deriveSlotToken(sessionId, secret, slot);
  const roomPin = deriveRoomPin(sessionId, secret, slot);

  const baseAppUrl = `${window.location.origin}${window.location.pathname}`;
  const checkInUrl = `${baseAppUrl}#/checkin?s=${encodeURIComponent(sessionId)}&k=${encodeURIComponent(secret)}&t=${slot}&sig=${sig}${
    geoLock ? `&g=${encodeURIComponent(geoLock)}` : ""
  }`;

  // Rotation automatique toutes les 15 secondes
  useEffect(() => {
    const id = setInterval(() => {
      setSlot(getTimeSlot());
      setSlotSec(getSlotSecondsRemaining());
    }, 500);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    QRCode.toDataURL(checkInUrl, { width: 180, margin: 1 }).then(setQrUrl);
  }, [checkInUrl]);

  // Écoute temps réel des validations étudiantes via ntfy.sh (sans backend)
  useEffect(() => {
    const topic = getNtfyTopic(sessionId, secret);
    const es = new EventSource(`https://ntfy.sh/${topic}/sse`);
    es.onmessage = (ev) => {
      try {
        const outer = JSON.parse(ev.data);
        if (outer.event !== "message" || !outer.message) return;
        const entry = JSON.parse(outer.message) as PresentEntry;
        if (!entry?.matricule) return;
        setPresentList((prev) => {
          if (prev.some((p) => p.matricule === entry.matricule)) return prev;
          onToast(`Présence reçue : ${entry.fullName}`);
          return [entry, ...prev];
        });
      } catch {
        // ignore non-json heartbeat
      }
    };
    return () => es.close();
  }, [sessionId, secret, onToast]);

  const toggleGeoLock = () => {
    if (geoLock) {
      setGeoLock(null);
      onToast("Vérification GPS désactivée");
      return;
    }
    if (!("geolocation" in navigator)) {
      onToast("Géolocalisation non disponible");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoLock(`${pos.coords.latitude.toFixed(5)},${pos.coords.longitude.toFixed(5)}`);
        onToast("Rayon GPS salle activé (120m)");
      },
      () => onToast("Autorisation GPS refusée")
    );
  };

  const exportCsv = () => {
    const rows = ["Matricule,Nom,Heure", ...presentList.map((p) => `${p.matricule},"${p.fullName}",${p.time}`)];
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `presences_${sessionId}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <FloatingWindow
      title="Présence Anti-Triche"
      icon={<QrCode className="w-4 h-4" />}
      badgeText="3 min"
      onClose={onClose}
      className="w-[370px] max-h-[80vh]"
    >
      <div className="space-y-3">
        <div className="flex items-center gap-3.5">
          {qrUrl && (
            <img src={qrUrl} alt="QR Code Présence" className="w-32 h-32 rounded-xl border border-[var(--sc-border)] bg-white p-1 shrink-0" />
          )}
          <div className="flex-1 space-y-2">
            <div className="p-2 rounded-xl bg-[#0F1F38] text-white text-center">
              <div className="text-[10px] uppercase tracking-wider text-slate-300">Code Salle (3 min)</div>
              <div className="text-3xl font-mono font-extrabold tracking-widest text-emerald-400">{roomPin}</div>
            </div>
            <div>
              <div className="flex justify-between text-[11px] text-[var(--sc-text-meta)] mb-1">
                <span>Temps restant</span>
                <span className="font-mono font-bold">
                  {String(Math.floor(slotSec / 60)).padStart(2, "0")}:{String(slotSec % 60).padStart(2, "0")}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[var(--sc-border)] overflow-hidden">
                <div
                  className="h-full bg-[var(--sc-accent)] transition-all duration-300"
                  style={{ width: `${(slotSec / 180) * 100}%` }}
                />
              </div>
            </div>
            <div className="text-xs font-semibold text-[var(--sc-text-primary)]">
              Présents : <span className="text-[var(--sc-accent)] font-bold">{presentList.length}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 sc-action-group">
          <Button
            size="sm"
            variant={geoLock ? "primary" : "secondary"}
            onClick={toggleGeoLock}
            actionId="qr:geo"
          >
            {geoLock ? "GPS Actif (120m)" : "Activer GPS Salle"}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              navigator.clipboard?.writeText(checkInUrl);
              onToast("Lien copié");
            }}
          >
            <Copy className="w-3.5 h-3.5" /> Lien
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setSecret(Math.random().toString(36).slice(2, 10).toUpperCase());
              onToast("Session régénérée");
            }}
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </Button>
          {presentList.length > 0 && (
            <Button size="sm" variant="primary" onClick={exportCsv}>
              <Download className="w-3.5 h-3.5" /> CSV
            </Button>
          )}
        </div>

        {presentList.length > 0 && (
          <div className="space-y-1 max-h-32 overflow-y-auto border-t border-[var(--sc-border)] pt-2">
            {presentList.map((p) => (
              <div key={p.id} className="flex items-center justify-between text-xs px-2 py-1 rounded-lg bg-[var(--sc-bg)]">
                <span className="font-medium truncate">
                  {p.fullName} <span className="text-[var(--sc-text-meta)]">({p.matricule})</span>
                </span>
                <span className="text-[10px] font-mono text-emerald-600 shrink-0">{p.time}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </FloatingWindow>
  );
};

/* ==================== 3. Tirage au sort ==================== */
const WHEEL_COLORS = ["#0B1F3A", "#059669", "#0284C7", "#D97706", "#7C3AED", "#E11D48"];

function cryptoRandomInt(max: number): number {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return arr[0] % max;
}

export const PickerFloatingPanel: React.FC<{
  onClose: () => void;
  onToast?: (msg: string) => void;
}> = ({ onClose, onToast }) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [students, setStudents] = useState<Student[]>(() => StudentService.list());
  const [nameInput, setNameInput] = useState("");
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [selected, setSelected] = useState<Student | null>(null);

  const addNames = (e: React.FormEvent) => {
    e.preventDefault();
    const parts = nameInput
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;

    const added: Student[] = parts.map((fullName, i) => ({
      id: `stu-${Date.now()}-${i}`,
      matricule: `ETU-${students.length + i + 1}`,
      fullName,
      group: "G1",
      email: "",
    }));
    const next = [...students, ...added];
    StudentService.saveAll(next);
    setStudents(next);
    setNameInput("");
    onToast?.(`${added.length} étudiant(s) ajouté(s)`);
  };

  const handleExcelImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = await parseStudentsFile(file);
      if (parsed.length === 0) {
        onToast?.("Aucun nom trouvé dans le fichier");
        return;
      }
      const next = [...students, ...parsed];
      StudentService.saveAll(next);
      setStudents(next);
      onToast?.(`${parsed.length} étudiant(s) importé(s)`);
    } catch {
      onToast?.("Erreur lors de la lecture du fichier Excel/CSV");
    }
  };

  const spin = () => {
    if (spinning || students.length === 0) return;
    setSpinning(true);
    const idx = cryptoRandomInt(students.length);
    const slice = 360 / students.length;
    const target = idx * slice + slice / 2;
    setRotation((r) => r + 4 * 360 + (360 - (r % 360)) + (360 - target));
    setTimeout(() => {
      setSpinning(false);
      setSelected(students[idx]);
    }, 2800);
  };

  return (
    <FloatingWindow title="Tirage au sort" icon={<Dices className="w-4 h-4" />} onClose={onClose} className="w-[380px] max-h-[75vh]">
      <div className="space-y-3">
        {/* Manual input + Excel/CSV import */}
        <form onSubmit={addNames} className="flex gap-1.5">
          <Input
            placeholder="Écrire nom(s) (ex: Amina, Yacine)"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
          />
          <Button type="submit" size="sm" variant="primary">
            Ajouter
          </Button>
        </form>

        <div className="flex items-center justify-between gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv,.txt"
            className="hidden"
            onChange={(e) => handleExcelImport(e.target.files?.[0])}
          />
          <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()} actionId="picker:import-excel">
            <Upload className="w-3.5 h-3.5" /> Importer Excel / CSV
          </Button>
          {students.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                StudentService.saveAll([]);
                setStudents([]);
                setSelected(null);
              }}
            >
              <Trash2 className="w-3.5 h-3.5 text-[var(--sc-danger)]" /> Vider ({students.length})
            </Button>
          )}
        </div>

        {/* Wheel + Result */}
        {students.length === 0 ? (
          <div className="p-4 text-center text-xs text-[var(--sc-text-secondary)] rounded-xl border border-dashed border-[var(--sc-border)]">
            Saisissez des noms ci-dessus ou importez un fichier Excel (`.xlsx`, `.csv`) pour lancer la roue.
          </div>
        ) : (
          <div className="flex items-center gap-4 pt-1">
            <div className="relative w-36 h-36 shrink-0">
              <div className="absolute -top-2 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[7px] border-r-[7px] border-t-[12px] border-l-transparent border-r-transparent border-t-red-600 z-10" />
              <svg
                viewBox="0 0 200 200"
                className="w-full h-full"
                style={{
                  transform: `rotate(${rotation}deg)`,
                  transition: spinning ? "transform 2.8s cubic-bezier(0.15, 0.85, 0.25, 1)" : "none",
                }}
              >
                {students.map((st, idx) => {
                  const angle = (2 * Math.PI) / students.length;
                  const start = idx * angle - Math.PI / 2;
                  const end = start + angle;
                  const x1 = 100 + 95 * Math.cos(start);
                  const y1 = 100 + 95 * Math.sin(start);
                  const x2 = 100 + 95 * Math.cos(end);
                  const y2 = 100 + 95 * Math.sin(end);
                  const mid = start + angle / 2;
                  const tx = 100 + 60 * Math.cos(mid);
                  const ty = 100 + 60 * Math.sin(mid);
                  return (
                    <g key={st.id}>
                      {students.length === 1 ? (
                        <circle cx="100" cy="100" r="95" fill={WHEEL_COLORS[0]} />
                      ) : (
                        <path
                          d={`M100,100 L${x1},${y1} A95,95 0 ${angle > Math.PI ? 1 : 0},1 ${x2},${y2} Z`}
                          fill={WHEEL_COLORS[idx % WHEEL_COLORS.length]}
                          stroke="#FFF"
                          strokeWidth="2"
                        />
                      )}
                      <text
                        x={students.length === 1 ? 100 : tx}
                        y={students.length === 1 ? 65 : ty}
                        fill="#FFF"
                        fontSize="11"
                        fontWeight="700"
                        textAnchor="middle"
                        dominantBaseline="middle"
                        transform={students.length === 1 ? undefined : `rotate(${(mid * 180) / Math.PI}, ${tx}, ${ty})`}
                      >
                        {st.fullName.split(" ")[0]}
                      </text>
                    </g>
                  );
                })}
                <circle cx="100" cy="100" r="14" fill="#FFF" stroke="#0B1F3A" strokeWidth="3" />
              </svg>
            </div>

            <div className="flex-1 space-y-2.5 text-center">
              <div className="text-xs text-[var(--sc-text-meta)]">Étudiant sélectionné</div>
              <div className="text-xl font-bold text-[var(--sc-accent)] truncate">{selected?.fullName ?? "—"}</div>
              <Button size="sm" variant="primary" className="w-full" onClick={spin} disabled={spinning} actionId="picker:spin">
                {spinning ? "Tirage..." : "Lancer le tirage"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </FloatingWindow>
  );
};

/* ==================== 4. Enregistrement & Minuteur ==================== */
export const RecordingTimerFloatingPanel: React.FC<{
  initialTab?: "rec" | "timer";
  isRecording: boolean;
  recSeconds: number;
  onToggleRecording: () => void;
  onClose: () => void;
}> = ({ initialTab = "rec", isRecording, recSeconds, onToggleRecording, onClose }) => {
  const [tab, setTab] = useState<"rec" | "timer">(initialTab);
  const [timerSec, setTimerSec] = useState(300);
  const [timerRunning, setTimerRunning] = useState(false);
  const [recordings, setRecordings] = useState<RecordingItem[]>(() => RecordingService.list());
  const [activeVideoUrl, setActiveVideoUrl] = useState<string | null>(null);
  const [activeRecTitle, setActiveRecTitle] = useState<string>("");

  useEffect(() => {
    const reload = () => setRecordings(RecordingService.list());
    window.addEventListener("sc-recording-saved", reload);
    return () => window.removeEventListener("sc-recording-saved", reload);
  }, []);

  useEffect(() => {
    return () => {
      if (activeVideoUrl) URL.revokeObjectURL(activeVideoUrl);
    };
  }, [activeVideoUrl]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => setTimerSec((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  const playRecording = async (rec: RecordingItem) => {
    const file = await idbGetFile(rec.id);
    if (!file) return;
    if (activeVideoUrl) URL.revokeObjectURL(activeVideoUrl);
    setActiveVideoUrl(URL.createObjectURL(file.blob));
    setActiveRecTitle(rec.title);
  };

  const downloadRecording = async (rec: RecordingItem) => {
    const file = await idbGetFile(rec.id);
    if (!file) return;
    const url = URL.createObjectURL(file.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${rec.title.replace(/[^a-zA-Z0-9_-]/g, "_")}.webm`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const deleteRecording = async (recId: string) => {
    await idbDeleteFile(recId).catch(() => {});
    const next = RecordingService.list().filter((r) => r.id !== recId);
    RecordingService.saveAll(next);
    setRecordings(next);
  };

  return (
    <FloatingWindow
      title={tab === "rec" ? "Studio d'enregistrement" : "Minuteur"}
      icon={tab === "rec" ? <Video className="w-4 h-4" /> : <TimerIcon className="w-4 h-4" />}
      onClose={onClose}
      className="w-[340px] max-h-[78vh]"
    >
      <div className="flex gap-1.5 mb-3">
        <Button size="sm" variant={tab === "rec" ? "primary" : "secondary"} className="flex-1" onClick={() => setTab("rec")}>
          REC &amp; Vidéos
        </Button>
        <Button size="sm" variant={tab === "timer" ? "primary" : "secondary"} className="flex-1" onClick={() => setTab("timer")}>
          Minuteur
        </Button>
      </div>

      {tab === "rec" ? (
        <div className="space-y-3">
          <div className="rounded-xl bg-[#0F1F38] text-white p-3 text-center space-y-2.5">
            <div className="flex items-center justify-center gap-2.5">
              <span className={`w-3 h-3 rounded-full ${isRecording ? "bg-red-500 animate-pulse shadow-[0_0_10px_#ef4444]" : "bg-slate-400"}`} />
              <span className="text-2xl font-mono font-bold tracking-wider">{fmt(recSeconds)}</span>
            </div>
            <Button
              variant={isRecording ? "danger" : "primary"}
              className="w-full"
              onClick={onToggleRecording}
              actionId="rec:toggle"
            >
              {isRecording ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{isRecording ? "Stop & Sauvegarder" : "Démarrer capture"}</span>
            </Button>
          </div>

          {/* Lecteur vidéo intégré */}
          {activeVideoUrl && (
            <div className="rounded-xl border border-[var(--sc-border)] bg-black overflow-hidden">
              <div className="px-2.5 py-1.5 bg-[#0F1F38] text-white text-[11px] font-semibold flex items-center justify-between">
                <span className="truncate">{activeRecTitle}</span>
                <button
                  type="button"
                  onClick={() => setActiveVideoUrl(null)}
                  className="text-slate-300 hover:text-white cursor-pointer text-xs"
                >
                  Fermer
                </button>
              </div>
              <video src={activeVideoUrl} controls autoPlay className="w-full max-h-44 bg-black" />
            </div>
          )}

          {/* Liste des vidéos enregistrées */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-[var(--sc-text-meta)] uppercase tracking-wider">
              Vidéos enregistrées ({recordings.length})
            </div>
            {recordings.length === 0 ? (
              <p className="text-xs text-[var(--sc-text-meta)] text-center py-2">
                Aucune capture enregistrée. Cliquez sur « Démarrer capture » pour filmer le tableau.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                {recordings.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-xl border border-[var(--sc-border)] bg-[var(--sc-bg)]/60"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate text-[var(--sc-text-primary)]">{r.title}</div>
                      <div className="text-[10px] text-[var(--sc-text-meta)]">
                        {fmt(r.durationSec)} • {new Date(r.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        data-hand-target=""
                        onClick={() => playRecording(r)}
                        className="p-1.5 rounded-lg bg-[var(--sc-accent)] text-white hover:opacity-90 cursor-pointer"
                        title="Lire la vidéo"
                        aria-label={`Lire ${r.title}`}
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadRecording(r)}
                        className="p-1.5 rounded-lg bg-[var(--sc-surface)] border border-[var(--sc-border)] text-[var(--sc-text-secondary)] hover:text-[var(--sc-text-primary)] cursor-pointer"
                        title="Télécharger (.webm)"
                        aria-label={`Télécharger ${r.title}`}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteRecording(r.id)}
                        className="p-1.5 rounded-lg text-[var(--sc-text-meta)] hover:text-rose-500 cursor-pointer"
                        title="Supprimer"
                        aria-label={`Supprimer ${r.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3 text-center">
          <div className="text-3xl font-mono font-bold">{fmt(timerSec)}</div>
          <div className="flex justify-center gap-1.5">
            {[60, 300, 600].map((p) => (
              <Button key={p} size="sm" variant="secondary" onClick={() => { setTimerRunning(false); setTimerSec(p); }}>
                {p / 60}m
              </Button>
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="primary" className="flex-1" onClick={() => setTimerRunning(!timerRunning)}>
              {timerRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{timerRunning ? "Pause" : "Start"}</span>
            </Button>
            <Button variant="secondary" onClick={() => { setTimerRunning(false); setTimerSec(300); }}>
              Reset
            </Button>
          </div>
        </div>
      )}
    </FloatingWindow>
  );
};

/* ==================== 5. Caméra & Suivi (Lecture seule) ==================== */
export const CameraStatusFloatingPanel: React.FC<{
  onModeChange: (m: VisionMode) => void;
  onClose: () => void;
}> = ({ onModeChange, onClose }) => {
  const [snap, setSnap] = useState<VisionSnapshot>(visionBridge.getSnapshot());
  const [calibOpen, setCalibOpen] = useState(false);
  const previewRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    return visionBridge.subscribe((s) => {
      setSnap(s);
      const canvas = previewRef.current;
      const video = visionBridge.getVideoElement();
      if (!canvas || !video || !s.hasCamera || video.readyState < 2) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.save();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (s.mappingMode !== "PROJECTOR") {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      if (s.pointer.detected && s.pointer.landmarks) {
        const sx = canvas.width / (video.videoWidth || 640);
        const sy = canvas.height / (video.videoHeight || 480);
        const tip = s.pointer.landmarks[8];
        if (tip) {
          ctx.fillStyle = "#10B981";
          ctx.beginPath();
          ctx.arc(tip[0] * sx, tip[1] * sy, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    });
  }, []);

  return (
    <FloatingWindow title="Caméra & Suivi" icon={<Camera className="w-4 h-4" />} onClose={onClose} className="w-80">
      <div className="space-y-3">
        <div className="flex gap-3 items-center">
          <canvas
            ref={previewRef}
            width={128}
            height={96}
            className="rounded-xl bg-slate-900 border border-[var(--sc-border)] shrink-0"
          />
          <div className="text-xs space-y-1.5 flex-1">
            <div className="flex justify-between">
              <span>Caméra</span>
              <StatusBadge tone={snap.hasCamera ? "ok" : "neutral"}>{snap.hasCamera ? "OK" : "OFF"}</StatusBadge>
            </div>
            <div className="flex justify-between">
              <span>Suivi main</span>
              <StatusBadge tone={snap.pointer.detected ? "ok" : "neutral"}>
                {snap.pointer.detected ? "OK" : "—"}
              </StatusBadge>
            </div>
            <div className="flex justify-between">
              <span>Latence</span>
              <span className="font-mono font-semibold">{snap.pointer.inferenceMs || 0} ms</span>
            </div>
          </div>
        </div>

        <div className="flex gap-1.5 sc-action-group">
          {(["HAND_ML", "REMOTE", "MOUSE"] as VisionMode[]).map((m) => (
            <Button
              key={m}
              size="sm"
              variant={snap.mode === m ? "primary" : "secondary"}
              className="flex-1 text-xs"
              onClick={() => onModeChange(m)}
            >
              {m === "HAND_ML" ? "Main" : m === "REMOTE" ? "Remote" : "Souris"}
            </Button>
          ))}
        </div>

        <div className="pt-2 border-t border-[var(--sc-border)] space-y-1.5">
          <div className="flex gap-1.5 sc-action-group">
            <Button
              size="sm"
              variant={snap.mappingMode === "SELFIE" ? "primary" : "secondary"}
              className="flex-1 text-[11px]"
              onClick={() => visionBridge.setMappingMode("SELFIE")}
            >
              Face (Cas 2)
            </Button>
            <Button
              size="sm"
              variant={snap.mappingMode === "PROJECTOR" ? "primary" : "secondary"}
              className="flex-1 text-[11px]"
              onClick={() => visionBridge.setMappingMode("PROJECTOR")}
            >
              Projecteur (Cas 1)
            </Button>
          </div>
          <Button
            size="sm"
            variant="secondary"
            className="w-full text-xs"
            onClick={() => setCalibOpen(true)}
          >
            Calibrer 4 coins (DLT)
          </Button>
        </div>
      </div>
      <CalibrationModal open={calibOpen} onClose={() => setCalibOpen(false)} />
    </FloatingWindow>
  );
};

/* ==================== 6. Assistant IA Flottant (Claude Code Style) ==================== */
const NOTE_PALETTE = [
  { hex: "#EEF2FF", label: "Indigo doux" },
  { hex: "#D1FAE5", label: "Vert sauge" },
  { hex: "#FEF3C7", label: "Ambre" },
  { hex: "#DBEAFE", label: "Bleu ciel" },
  { hex: "#FCE7F3", label: "Rose" },
];

export const AiFloatingPanel: React.FC<{
  contextTitle: string;
  boardContext?: string;
  onInsertToBoard: (text: string, bgColor?: string) => void;
  onInsertMindMap?: (map: AiMindMapData) => void;
  onClose: () => void;
  wakeGreetingTick?: number;
  openSettingsTick?: number;
  wakeCommand?: { id: number; text: string } | null;
  externalVoice?: {
    supported: boolean;
    dictating: boolean;
    speaking: boolean;
    wakeEnabled: boolean;
    wakeAwake: boolean;
    wakeState: WakeWordState;
    wakeDetail: string | null;
    lastHeard: string | null;
    voiceStatus: string | null;
    settings: VoiceSettings;
    updateSettings: (patch: Partial<VoiceSettings>) => void;
    restartEngine: () => Promise<void>;
    togglePauseWake: () => Promise<void>;
    startDictation: () => void;
    toggleWakeMode: () => void;
    speakGreeting: () => void;
    stopSpeaking: () => void;
    toggleMuteOutput: () => void;
    dictationText: { id: number; text: string } | null;
  };
}> = ({ contextTitle, boardContext = "", onInsertToBoard, onInsertMindMap, onClose, wakeGreetingTick = 0, openSettingsTick = 0, wakeCommand = null, externalVoice }) => {
  const [prompt, setPrompt] = useState("");
  const [attachments, setAttachments] = useState<AiAttachment[]>([]);
  const {
    messages,
    setMessages,
    loading,
    sessions,
    activeSessionId,
    loadSession,
    deleteSession,
    sendMessage,
    stop,
    retry,
    regenerate,
    clear,
  } = useAiChat();

  const [showConfig, setShowConfig] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [noteColor, setNoteColor] = useState<string>(NOTE_PALETTE[0].hex);
  const [provider, setProvider] = useState<AiProvider>(() => AiService.getConfig().provider);
  const [apiKeys, setApiKeys] = useState<Partial<Record<AiProvider, string>>>(
    () => AiService.getConfig().apiKeys ?? {}
  );

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const autoScrollRef = useRef(true);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && autoScrollRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    autoScrollRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };

  const selectProvider = (nextProvider: AiProvider) => {
    const saved = AiService.saveConfig({ provider: nextProvider });
    setProvider(saved.provider);
    setApiKeys(saved.apiKeys ?? {});
  };

  const updateProviderKey = (targetProvider: AiProvider, nextKey: string) => {
    const saved = AiService.saveConfig({ provider: targetProvider, apiKey: nextKey });
    setApiKeys(saved.apiKeys ?? {});
    if (targetProvider === provider) setProvider(saved.provider);
  };

  const runAction = async (action: string, customText?: string) => {
    const cleanPrompt = (customText ?? prompt).trim();
    if (!cleanPrompt && attachments.length === 0 && !boardContext.trim()) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          isError: true,
          timestamp: new Date().toLocaleTimeString("fr-FR"),
          text: "Écrivez une question, importez une image/un fichier ou ouvrez un PDF pour interroger l'assistant.",
        },
      ]);
      return;
    }
    const query = cleanPrompt || (attachments.length > 0 ? "Analyse les fichiers joints." : `${action} le contenu affiché`);
    const currentAttachments = attachments;
    autoScrollRef.current = true;
    if (!customText) {
      setPrompt("");
      setAttachments([]);
    }
    await sendMessage({
      action,
      query,
      displayLabel: cleanPrompt ? query : `${action} — ${contextTitle}`,
      docName: contextTitle,
      boardContext,
      attachments: currentAttachments,
    });
  };

  const localVoice = useVoiceWakeWord({
    onTranscript: (text) => setPrompt(text),
  });
  const voice = externalVoice ?? localVoice;

  const lastDictationIdRef = useRef<number | null>(null);
  useEffect(() => {
    const dt = externalVoice?.dictationText;
    if (!dt || dt.id === lastDictationIdRef.current) return;
    lastDictationIdRef.current = dt.id;
    setPrompt(dt.text);
  }, [externalVoice?.dictationText]);

  const lastGreetTickRef = useRef(0);
  useEffect(() => {
    if (!wakeGreetingTick || wakeGreetingTick === lastGreetTickRef.current) return;
    lastGreetTickRef.current = wakeGreetingTick;
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      if (last?.role === "assistant" && last.id.startsWith("wake-greet-")) return prev;
      return [
        ...prev,
        {
          id: `wake-greet-${Date.now()}`,
          role: "assistant",
          timestamp: new Date().toLocaleTimeString("fr-FR"),
          text: MADJID_GREETING_TEXT,
        },
      ];
    });
    voice.speakGreeting();
  }, [wakeGreetingTick, setMessages, voice]);

  const lastSettingsTickRef = useRef(0);
  useEffect(() => {
    if (!openSettingsTick || openSettingsTick === lastSettingsTickRef.current) return;
    lastSettingsTickRef.current = openSettingsTick;
    setShowConfig(true);
    setShowHistory(false);
  }, [openSettingsTick]);

  const handleClosePanel = () => {
    voice.stopSpeaking();
    onClose();
  };

  const lastWakeCmdIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (!wakeCommand || wakeCommand.id === lastWakeCmdIdRef.current) return;
    lastWakeCmdIdRef.current = wakeCommand.id;
    if (!loading) {
      runAction("Explain", wakeCommand.text);
    }
  }, [wakeCommand, loading]);

  const quickActions = [
    { id: "Explain", label: "Expliquer", icon: <Lightbulb className="w-3.5 h-3.5 text-amber-500" /> },
    { id: "Summarize", label: "Résumer", icon: <BookOpen className="w-3.5 h-3.5 text-sky-500" /> },
    { id: "Generate Quiz", label: "Quiz", icon: <HelpCircle className="w-3.5 h-3.5 text-emerald-500" /> },
    { id: "Mind Map", label: "Carte mentale", icon: <GitBranch className="w-3.5 h-3.5 text-indigo-400" /> },
  ];

  const hasBoardCtx = boardContext.trim().length > 0;
  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant" && !m.isError)?.id;

  return (
    <FloatingWindow
      title="Assistant IA"
      icon={<Sparkles className="w-4 h-4" />}
      onClose={handleClosePanel}
      expanded={expanded}
      onToggleExpand={() => setExpanded((v) => !v)}
      className={
        expanded
          ? "fixed inset-4 z-50 w-auto max-w-none max-h-none"
          : "w-[450px] max-w-[95vw] max-h-[calc(100vh-120px)]"
      }
    >
      <div className={`flex flex-col gap-2.5 ${expanded ? "flex-1 min-h-0 max-w-3xl mx-auto w-full" : ""}`}>
        {/* Slim Claude Code-inspired Context & Controls Bar */}
        <div className="sc-compact-controls flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--sc-bg)] border border-[var(--sc-border)] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${loading ? "bg-amber-400 animate-pulse" : "bg-emerald-500"}`} />
            <span className="truncate text-xs font-medium text-[var(--sc-text)]">{contextTitle}</span>
            <span className={`hidden sm:inline-block shrink-0 px-1.5 py-0.5 rounded text-[10px] font-mono ${hasBoardCtx ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300" : "bg-[var(--sc-surface)] text-[var(--sc-text-meta)] border border-[var(--sc-border)]"}`}>
              {hasBoardCtx ? "pdf+tableau" : "chat"}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-hand-target=""
              onClick={() => {
                setShowHistory((v) => !v);
                setShowConfig(false);
              }}
              className={`inline-flex items-center justify-center px-2 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer ${showHistory ? "bg-[var(--sc-accent)] text-white" : "hover:bg-[var(--sc-surface)] text-[var(--sc-text-secondary)]"}`}
              title="Historique des chats"
              aria-label="Historique des chats"
            >
              <History className="w-3.5 h-3.5" />
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                data-hand-target=""
                onClick={clear}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg hover:bg-[var(--sc-surface)] text-[11px] font-medium text-[var(--sc-text-secondary)] cursor-pointer"
                title="Nouvelle conversation"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Nouveau</span>
              </button>
            )}
            <button
              type="button"
              data-hand-target=""
              onClick={voice.toggleMuteOutput}
              className={`inline-flex items-center justify-center px-2 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer ${
                voice.settings.voiceOutputEnabled
                  ? "hover:bg-[var(--sc-surface)] text-[var(--sc-text-secondary)]"
                  : "bg-rose-500/12 text-rose-500"
              }`}
              title={voice.settings.voiceOutputEnabled ? "Couper la voix" : "Activer la voix"}
              aria-label={voice.settings.voiceOutputEnabled ? "Couper la voix" : "Activer la voix"}
            >
              {voice.settings.voiceOutputEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              data-hand-target=""
              onClick={() => {
                setShowConfig((v) => !v);
                setShowHistory(false);
              }}
              className={`inline-flex items-center justify-center px-2 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer ${showConfig ? "bg-[var(--sc-accent)] text-white" : "hover:bg-[var(--sc-surface)] text-[var(--sc-text-secondary)]"}`}
              title="Coffre des clés API"
              aria-label="Configurer les clés API"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* History Drawer */}
        {showHistory && (
          <AiHistoryDrawer
            sessions={sessions}
            activeSessionId={activeSessionId}
            onSelect={loadSession}
            onDelete={deleteSession}
            onClose={() => setShowHistory(false)}
          />
        )}

        {/* Improved API Key Vault & Voice Settings */}
        {showConfig && (
          <div className="space-y-2.5">
            <AiKeyVault
              activeProvider={provider}
              apiKeys={apiKeys}
              onSelectProvider={selectProvider}
              onUpdateKey={updateProviderKey}
              onClose={() => setShowConfig(false)}
            />
            <VoiceAssistantSettings
              settings={voice.settings}
              wakeState={voice.wakeState}
              wakeDetail={voice.wakeDetail}
              lastHeard={voice.lastHeard}
              onUpdate={voice.updateSettings}
              onRestart={() => void voice.restartEngine()}
              onTogglePause={() => void voice.togglePauseWake()}
            />
          </div>
        )}

        {/* Conversation Stream (no "Copilote Pédagogique" card) */}
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className={`overflow-y-auto space-y-3.5 pr-1 ${
            expanded ? "flex-1 min-h-0" : "min-h-[180px] max-h-[340px]"
          }`}
        >
          {messages.length === 0 && !loading && (
            <div className="py-6 text-center text-xs text-[var(--sc-text-meta)]">
              Posez une question ci-dessous ou choisissez une action rapide.
            </div>
          )}

          {messages.map((m) => {
            const copyText = resolveCopyableText(m.text, m.actionType);
            const isLastAssistant = m.id === lastAssistantId;

            if (m.role === "user") {
              return (
                <div
                  key={m.id}
                  className="rounded-xl px-3 py-2.5 bg-[var(--sc-bg)] border border-[var(--sc-border)] text-xs text-[var(--sc-text)] space-y-1.5"
                >
                  <div className="flex items-start gap-2">
                    <span className="font-mono font-bold text-[var(--sc-accent)] select-none">&gt;</span>
                    <div className="whitespace-pre-wrap font-medium flex-1">{m.text}</div>
                  </div>
                  {m.attachments && m.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pl-4">
                      {m.attachments.map((att) => (
                        <span
                          key={att.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--sc-surface)] border border-[var(--sc-border)] text-[10px]"
                        >
                          {att.kind === "image" ? <ImageIcon className="w-3 h-3" /> : <FileText className="w-3 h-3" />}
                          {att.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            }

            if (m.isError) {
              return (
                <div
                  key={m.id}
                  className="rounded-xl p-3 bg-rose-500/12 border border-rose-500/35 text-rose-700 dark:text-rose-200 text-xs space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                    <div className="whitespace-pre-wrap font-medium">{m.text}</div>
                  </div>
                  {m.retryPayload && (
                    <Button size="sm" variant="secondary" onClick={() => retry(m.id)}>
                      <RefreshCw className="w-3.5 h-3.5" /> Réessayer
                    </Button>
                  )}
                </div>
              );
            }

            return (
              <div
                key={m.id}
                className="border-l-2 border-[var(--sc-accent)] pl-3 py-0.5 text-xs leading-relaxed text-[var(--sc-text)]"
              >
                <div className="flex items-center justify-between gap-2 mb-1.5 text-[11px] text-[var(--sc-text-meta)] font-mono">
                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--sc-accent)]">
                    <Sparkles className="w-3 h-3" /> assistant
                  </span>
                  <span>{m.isStreaming ? "streaming..." : m.timestamp}</span>
                </div>

                <AiAssistantContent
                  text={m.text}
                  actionType={m.actionType}
                  isStreaming={m.isStreaming}
                  onRetry={() => retry(m.id)}
                  onInsertMindMap={onInsertMindMap}
                />

                {!m.isStreaming && m.text.trim().length > 0 && (
                  <div className="mt-2.5 pt-2 border-t border-[var(--sc-border)] flex flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="!text-[11px] !px-2"
                      onClick={() => {
                        navigator.clipboard?.writeText(copyText);
                        setCopiedId(m.id);
                        setTimeout(() => setCopiedId(null), 1500);
                      }}
                    >
                      {copiedId === m.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedId === m.id ? "Copié" : "Copier"}
                    </Button>
                    {isLastAssistant && (
                      <Button
                        size="sm"
                        variant="secondary"
                        className="!text-[11px] !px-2"
                        disabled={loading}
                        onClick={() => regenerate(m.id)}
                        title="Régénérer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </Button>
                    )}
                    <div className="flex items-center gap-1 ml-auto">
                      {NOTE_PALETTE.map((c) => (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => setNoteColor(c.hex)}
                          className={`w-4 h-4 rounded-full border cursor-pointer ${
                            noteColor === c.hex ? "border-[var(--sc-text)] scale-110" : "border-black/20"
                          }`}
                          style={{ backgroundColor: c.hex }}
                          title={`Couleur note : ${c.label}`}
                          aria-label={`Couleur ${c.label}`}
                        />
                      ))}
                      <Button
                        size="sm"
                        variant="primary"
                        className="!text-[11px] !px-2.5 ml-1"
                        onClick={() => onInsertToBoard(copyText, noteColor)}
                        actionId="ai:insert"
                      >
                        <Plus className="w-3.5 h-3.5" /> Note de cours
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Compact Quick-Action Pills (Claude Code slash bar) */}
        <div className="sc-compact-controls flex flex-wrap items-center gap-1.5 shrink-0">
          {quickActions.map((qa) => (
            <button
              key={qa.id}
              type="button"
              data-hand-target=""
              data-action={`ai:${qa.id}`}
              disabled={loading}
              onClick={() => runAction(qa.id, prompt)}
              className="sc-transition inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--sc-border)] bg-[var(--sc-surface)] hover:bg-[var(--sc-accent-light)] hover:border-[var(--sc-accent)] disabled:opacity-50 cursor-pointer text-[11px] font-semibold text-[var(--sc-text)]"
            >
              {qa.icon}
              <span>{qa.label}</span>
            </button>
          ))}
        </div>

        {/* Image-1-inspired Prompt Composer */}
        <div className="shrink-0">
          <AiPromptComposer
            value={prompt}
            onChange={setPrompt}
            onSend={() => runAction("Explain", prompt)}
            onStop={stop}
            loading={loading}
            provider={provider}
            apiKeys={apiKeys}
            onSelectProvider={selectProvider}
            onOpenKeys={() => {
              setShowConfig(true);
              setShowHistory(false);
            }}
            attachments={attachments}
            onAddAttachments={(files) => setAttachments((prev) => [...prev, ...files].slice(0, 4))}
            onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
            voiceSupported={voice.supported}
            dictating={voice.dictating}
            wakeEnabled={voice.wakeEnabled}
            wakeAwake={voice.wakeAwake}
            voiceStatus={voice.voiceStatus}
            onStartDictation={voice.startDictation}
            onToggleWake={voice.toggleWakeMode}
          />
        </div>
      </div>
    </FloatingWindow>
  );
};
