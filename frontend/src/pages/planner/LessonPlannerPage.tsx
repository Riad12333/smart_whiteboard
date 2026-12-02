import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarDays, CheckCircle2, Circle, Play, Plus, Trash2 } from "lucide-react";
import {
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  StatusBadge,
  Toast,
} from "@/components/ui/DesignSystem";
import { CourseService, LessonService, LibraryService } from "@/services/mock/services";
import { LessonPlan } from "@/services/mock/types";

export const LessonPlannerPage: React.FC = () => {
  const navigate = useNavigate();
  const courses = CourseService.list();
  const docs = LibraryService.list();
  const [lessons, setLessons] = useState<LessonPlan[]>(() => LessonService.list());

  const [modalOpen, setModalOpen] = useState(false);
  const [courseId, setCourseId] = useState(courses[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("2026-12-09");
  const [objectives, setObjectives] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedDocs, setSelectedDocs] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2000);
  };

  const toggleStep = (lessonId: string, stepId: string) => {
    const next = lessons.map((l) =>
      l.id !== lessonId
        ? l
        : {
            ...l,
            steps: l.steps.map((s) => (s.id === stepId ? { ...s, done: !s.done } : s)),
          }
    );
    LessonService.saveAll(next);
    setLessons(next);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const item: LessonPlan = {
      id: `les-${Date.now()}`,
      courseId,
      title: title.trim(),
      date,
      objectives: objectives.trim(),
      documentIds: selectedDocs,
      notes: notes.trim(),
      steps: [
        { id: `st-${Date.now()}-1`, title: "Introduction & Objectifs (15 min)", minutes: 15, done: false },
        { id: `st-${Date.now()}-2`, title: "Présentation & Démonstration (40 min)", minutes: 40, done: false },
        { id: `st-${Date.now()}-3`, title: "Questions & Synthèse (15 min)", minutes: 15, done: false },
      ],
    };
    const next = [item, ...lessons];
    LessonService.saveAll(next);
    setLessons(next);
    setModalOpen(false);
    setTitle("");
    setObjectives("");
    setNotes("");
    showToast("Séance planifiée");
  };

  const deleteLesson = (id: string) => {
    const next = lessons.filter((l) => l.id !== id);
    LessonService.saveAll(next);
    setLessons(next);
    showToast("Séance supprimée");
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-3xl font-bold">Planificateur de séances</h1>
            <StatusBadge tone="simulation">Simulation</StatusBadge>
          </div>
          <p className="text-[var(--sc-text-secondary)]">
            Préparez vos objectifs pédagogiques, documents associés et étapes du cours.
          </p>
        </div>
        <Button variant="primary" size="lg" onClick={() => setModalOpen(true)} actionId="planner:create">
          <Plus className="w-5 h-5" />
          <span>Nouvelle séance</span>
        </Button>
      </div>

      {lessons.length === 0 ? (
        <EmptyState title="Aucune séance planifiée" description="Créez une séance pour organiser votre prochain cours." />
      ) : (
        <div className="space-y-4">
          {lessons.map((les) => {
            const courseName = courses.find((c) => c.id === les.courseId)?.name ?? "Cours";
            return (
              <Card
                key={les.id}
                title={les.title}
                subtitle={`${courseName} • Date : ${les.date}`}
                actions={
                  <div className="flex gap-2 sc-action-group">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => navigate(`/studio?course=${les.courseId}&lesson=${encodeURIComponent(les.title)}`)}
                    >
                      <Play className="w-4 h-4" /> Lancer au Studio
                    </Button>
                    <Button variant="ghost" size="sm" aria-label="Supprimer" onClick={() => deleteLesson(les.id)}>
                      <Trash2 className="w-4 h-4 text-[var(--sc-danger)]" />
                    </Button>
                  </div>
                }
              >
                <p className="text-sm text-[var(--sc-text-secondary)] mb-3">
                  <strong>Objectifs :</strong> {les.objectives || "Non précisés"}
                </p>
                {les.notes && (
                  <p className="text-sm text-[var(--sc-text-meta)] mb-4 bg-[var(--sc-bg)] p-3 rounded-lg">
                    <strong>Notes :</strong> {les.notes}
                  </p>
                )}

                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase text-[var(--sc-text-meta)] flex items-center gap-1.5">
                    <CalendarDays className="w-4 h-4" /> Chronologie de préparation
                  </div>
                  <div className="flex flex-wrap gap-2 sc-action-group">
                    {les.steps.map((st) => (
                      <Button
                        key={st.id}
                        size="sm"
                        variant={st.done ? "primary" : "secondary"}
                        onClick={() => toggleStep(les.id, st.id)}
                      >
                        {st.done ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4" />}
                        <span>{st.title}</span>
                      </Button>
                    ))}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Planifier une séance">
        <form onSubmit={handleCreate} className="space-y-4">
          <Select
            label="Cours"
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            options={courses.map((c) => ({ value: c.id, label: c.name }))}
          />
          <Input label="Titre de la séance *" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex : Séance 6 — Suivi temps réel" />
          <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Input label="Objectifs pédagogiques" value={objectives} onChange={(e) => setObjectives(e.target.value)} />
          <Input label="Notes personnelles" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div>
            <span className="block text-sm font-medium text-[var(--sc-text-secondary)] mb-1.5">Documents associés</span>
            <div className="flex flex-wrap gap-2">
              {docs.map((d) => {
                const active = selectedDocs.includes(d.id);
                return (
                  <Button
                    key={d.id}
                    size="sm"
                    variant={active ? "primary" : "secondary"}
                    onClick={() =>
                      setSelectedDocs((prev) => (active ? prev.filter((x) => x !== d.id) : [...prev, d.id]))
                    }
                  >
                    {d.name}
                  </Button>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" variant="primary">
              Enregistrer
            </Button>
          </div>
        </form>
      </Modal>

      <Toast message={toast} />
    </div>
  );
};
