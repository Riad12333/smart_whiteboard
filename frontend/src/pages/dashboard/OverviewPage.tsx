import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  BookOpen,
  FileText,
  FolderPlus,
  Play,
  Plus,
  QrCode,
  Sparkles,
  Users,
  Video,
} from "lucide-react";
import { Button, Card, StatusBadge } from "@/components/ui/DesignSystem";
import { useAppConfig } from "@/contexts/AppProviders";
import {
  CourseService,
  LessonService,
  LibraryService,
  RecordingService,
  StudentService,
} from "@/services/mock/services";

export const OverviewPage: React.FC = () => {
  const { t } = useAppConfig();
  const navigate = useNavigate();
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);

  const courses = CourseService.list();
  const docs = LibraryService.list();
  const students = StudentService.list();
  const lessons = LessonService.list();
  const recordings = RecordingService.list();

  const formattedDate = now.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const formattedTime = now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Welcome Banner */}
      <div className="bg-[var(--sc-navy)] text-white rounded-2xl p-6 md:p-8 flex flex-wrap items-center justify-between gap-6 shadow-[var(--sc-shadow-md)]">
        <div>
          <div className="flex items-center gap-2 text-sm text-slate-300 mb-1">
            <span className="capitalize">{formattedDate}</span>
            <span>•</span>
            <span>{formattedTime}</span>
            <StatusBadge tone="simulation" className="ml-2">
              {t("simulationBadge")}
            </StatusBadge>
          </div>
          <h1 className="text-2xl md:text-3xl font-bold">Bienvenue, Professeur</h1>
          <p className="text-slate-200 mt-1 max-w-xl">
            Préparez vos séances, annotez vos documents PDF et pilotez votre tableau blanc interactif.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 sc-action-group">
          <Button variant="primary" size="lg" onClick={() => navigate("/studio")} actionId="overview:start-teaching">
            <Play className="w-5 h-5" />
            <span>{t("startTeaching")}</span>
          </Button>
          <Button
            variant="secondary"
            size="lg"
            onClick={() => navigate("/courses")}
            actionId="overview:new-course"
          >
            <Plus className="w-5 h-5" />
            <span>{t("createCourse")}</span>
          </Button>
        </div>
      </div>

      {/* KPI Counters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-[var(--sc-text-secondary)]">Cours actifs</p>
              <p className="text-3xl font-bold mt-1">{courses.length}</p>
            </div>
            <BookOpen className="w-8 h-8 text-[var(--sc-accent)]" />
          </div>
        </Card>
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-[var(--sc-text-secondary)]">Étudiants enregistrés</p>
              <p className="text-3xl font-bold mt-1">{students.length}</p>
            </div>
            <Users className="w-8 h-8 text-[var(--sc-accent)]" />
          </div>
        </Card>
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-[var(--sc-text-secondary)]">Séances planifiées</p>
              <p className="text-3xl font-bold mt-1">{lessons.length}</p>
            </div>
            <FileText className="w-8 h-8 text-[var(--sc-accent)]" />
          </div>
        </Card>
      </div>

      {/* Quick Actions */}
      <Card title="Actions rapides" subtitle="Accès direct aux outils de cours">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 sc-action-group">
          <Button variant="secondary" className="flex-col py-4 h-auto" onClick={() => navigate("/courses")}>
            <Plus className="w-5 h-5 text-[var(--sc-accent)]" />
            <span>Créer un cours</span>
          </Button>
          <Button variant="secondary" className="flex-col py-4 h-auto" onClick={() => navigate("/library")}>
            <FolderPlus className="w-5 h-5 text-[var(--sc-accent)]" />
            <span>Importer doc</span>
          </Button>
          <Button variant="secondary" className="flex-col py-4 h-auto" onClick={() => navigate("/studio")}>
            <Play className="w-5 h-5 text-[var(--sc-accent)]" />
            <span>Tableau blanc</span>
          </Button>
          <Button variant="secondary" className="flex-col py-4 h-auto" onClick={() => navigate("/recordings")}>
            <Video className="w-5 h-5 text-[var(--sc-accent)]" />
            <span>Enregistrer</span>
          </Button>
          <Button variant="secondary" className="flex-col py-4 h-auto" onClick={() => navigate("/attendance")}>
            <QrCode className="w-5 h-5 text-[var(--sc-accent)]" />
            <span>Présences QR</span>
          </Button>
          <Button variant="secondary" className="flex-col py-4 h-auto" onClick={() => navigate("/ai")}>
            <Sparkles className="w-5 h-5 text-[var(--sc-accent)]" />
            <span>Assistant IA</span>
          </Button>
        </div>
      </Card>

      {/* Recent Items */}
      <div className="grid lg:grid-cols-3 gap-6">
        <Card title="Derniers cours" actions={<Button variant="ghost" size="sm" onClick={() => navigate("/courses")}>Tout voir</Button>}>
          <div className="space-y-3">
            {courses.slice(0, 3).map((c) => (
              <div
                key={c.id}
                className="p-3 rounded-lg border border-[var(--sc-border)] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-semibold truncate">{c.name}</div>
                  <div className="text-xs text-[var(--sc-text-secondary)] truncate">{c.subject}</div>
                </div>
                <Button size="sm" variant="primary" onClick={() => navigate(`/studio?course=${c.id}`)}>
                  Ouvrir
                </Button>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Documents récents" actions={<Button variant="ghost" size="sm" onClick={() => navigate("/library")}>Bibliothèque</Button>}>
          <div className="space-y-3">
            {docs.slice(0, 3).map((d) => (
              <div key={d.id} className="p-3 rounded-lg border border-[var(--sc-border)] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium truncate">{d.name}</div>
                  <div className="text-xs text-[var(--sc-text-meta)] uppercase">{d.type} • {d.folder}</div>
                </div>
                <Button size="sm" variant="secondary" onClick={() => navigate(`/studio?doc=${d.id}`)}>
                  Studio
                </Button>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Dernières séances enregistrées" actions={<Button variant="ghost" size="sm" onClick={() => navigate("/recordings")}>Historique</Button>}>
          <div className="space-y-3">
            {recordings.slice(0, 3).map((r) => (
              <div key={r.id} className="p-3 rounded-lg border border-[var(--sc-border)] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium truncate">{r.title}</div>
                  <div className="text-xs text-[var(--sc-text-meta)]">
                    {Math.floor(r.durationSec / 60)}m {r.durationSec % 60}s • {r.courseName}
                  </div>
                </div>
                {r.isSimulated && <StatusBadge tone="simulation">Simulation</StatusBadge>}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
};
