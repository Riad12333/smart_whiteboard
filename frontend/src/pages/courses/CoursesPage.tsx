import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpen, Edit3, FolderOpen, Layers, Play, Plus, Trash2 } from "lucide-react";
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
import { CourseService } from "@/services/mock/services";
import { Course } from "@/services/mock/types";

export const CoursesPage: React.FC = () => {
  const navigate = useNavigate();
  const [courses, setCourses] = useState<Course[]>(() => CourseService.list());
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Course | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Course | null>(null);
  const [chapterModalCourse, setChapterModalCourse] = useState<Course | null>(null);

  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [chapterTitle, setChapterTitle] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const openCreate = () => {
    setEditing(null);
    setName("");
    setSubject("");
    setDescription("");
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (c: Course) => {
    setEditing(c);
    setName(c.name);
    setSubject(c.subject);
    setDescription(c.description);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !subject.trim()) {
      setFormError("Le nom du cours et la matière sont obligatoires.");
      return;
    }
    if (editing) {
      const next = CourseService.update(editing.id, {
        name: name.trim(),
        subject: subject.trim(),
        description: description.trim(),
      });
      setCourses(next);
      showToast("Cours mis à jour");
    } else {
      CourseService.create({
        name: name.trim(),
        subject: subject.trim(),
        description: description.trim(),
      });
      setCourses(CourseService.list());
      showToast("Cours créé");
    }
    setModalOpen(false);
  };

  const handleAddChapter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chapterModalCourse || !chapterTitle.trim()) return;
    const nextChapters = [
      ...chapterModalCourse.chapters,
      { id: `ch-${Date.now()}`, title: chapterTitle.trim(), durationMin: 60 },
    ];
    const nextCourses = CourseService.update(chapterModalCourse.id, { chapters: nextChapters });
    setCourses(nextCourses);
    setChapterModalCourse(nextCourses.find((c) => c.id === chapterModalCourse.id) ?? null);
    setChapterTitle("");
    showToast("Chapitre ajouté");
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-3xl font-bold">Mes cours</h1>
            <StatusBadge tone="simulation">Simulation</StatusBadge>
          </div>
          <p className="text-[var(--sc-text-secondary)]">
            Gérez vos matières, chapitres et ouvrez directement le Teaching Studio.
          </p>
        </div>
        <Button variant="primary" size="lg" onClick={openCreate} actionId="courses:create">
          <Plus className="w-5 h-5" />
          <span>Créer un cours</span>
        </Button>
      </div>

      {courses.length === 0 ? (
        <EmptyState
          title="Aucun cours enregistré"
          description="Créez votre premier cours pour organiser vos chapitres et documents."
          action={
            <Button variant="primary" onClick={openCreate}>
              Créer un cours
            </Button>
          }
        />
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {courses.map((course) => (
            <Card
              key={course.id}
              title={course.name}
              subtitle={course.subject}
              actions={
                <div className="flex gap-1.5">
                  <Button size="sm" variant="ghost" onClick={() => openEdit(course)} aria-label="Modifier">
                    <Edit3 className="w-4 h-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDeleteTarget(course)}
                    aria-label="Supprimer"
                  >
                    <Trash2 className="w-4 h-4 text-[var(--sc-danger)]" />
                  </Button>
                </div>
              }
            >
              <p className="text-sm text-[var(--sc-text-secondary)] line-clamp-2 mb-4 min-h-[40px]">
                {course.description || "Aucune description."}
              </p>

              <div className="flex flex-wrap gap-3 text-xs text-[var(--sc-text-meta)] mb-4">
                <span className="inline-flex items-center gap-1">
                  <Layers className="w-4 h-4" /> {course.chapters.length} chapitres
                </span>
                <span className="inline-flex items-center gap-1">
                  <FolderOpen className="w-4 h-4" /> {course.documentIds.length} documents
                </span>
                <span>Maj : {new Date(course.updatedAt).toLocaleDateString("fr-FR")}</span>
              </div>

              <div className="flex flex-wrap gap-2 sc-action-group">
                <Button
                  variant="primary"
                  className="flex-1"
                  onClick={() => navigate(`/studio?course=${course.id}`)}
                  actionId={`course:open:${course.id}`}
                >
                  <Play className="w-4 h-4" />
                  <span>Ouvrir le cours</span>
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setChapterModalCourse(course)}
                  actionId={`course:chapters:${course.id}`}
                >
                  <BookOpen className="w-4 h-4" />
                  <span>Chapitres</span>
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Course Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Modifier le cours" : "Nouveau cours"}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <Input label="Nom du cours *" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex : Vision par Ordinateur" />
          <Input label="Matière / Niveau *" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Ex : Master 2 Informatique" />
          <label className="block">
            <span className="block text-sm font-medium text-[var(--sc-text-secondary)] mb-1.5">Description</span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[var(--sc-surface)] border border-[var(--sc-border)] text-[var(--sc-text)]"
            />
          </label>
          {formError && <p className="text-sm text-[var(--sc-danger)]">{formError}</p>}
          <div className="flex justify-end gap-3 pt-2 sc-action-group">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" variant="primary">
              Enregistrer
            </Button>
          </div>
        </form>
      </Modal>

      {/* Chapters Modal */}
      <Modal
        open={Boolean(chapterModalCourse)}
        onClose={() => setChapterModalCourse(null)}
        title={`Chapitres — ${chapterModalCourse?.name ?? ""}`}
      >
        <div className="space-y-4">
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {chapterModalCourse?.chapters.length === 0 && (
              <p className="text-sm text-[var(--sc-text-secondary)]">Aucun chapitre pour le moment.</p>
            )}
            {chapterModalCourse?.chapters.map((ch, idx) => (
              <div
                key={ch.id}
                className="p-3 rounded-lg border border-[var(--sc-border)] flex items-center justify-between"
              >
                <span className="font-medium text-sm">
                  {idx + 1}. {ch.title}
                </span>
                <span className="text-xs text-[var(--sc-text-meta)]">{ch.durationMin} min</span>
              </div>
            ))}
          </div>
          <form onSubmit={handleAddChapter} className="flex gap-2">
            <Input
              placeholder="Titre du nouveau chapitre..."
              value={chapterTitle}
              onChange={(e) => setChapterTitle(e.target.value)}
            />
            <Button type="submit" variant="primary">
              Ajouter
            </Button>
          </form>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer ce cours ?"
        message={`Le cours « ${deleteTarget?.name ?? ""} » sera définitivement supprimé.`}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            setCourses(CourseService.remove(deleteTarget.id));
            setDeleteTarget(null);
            showToast("Cours supprimé");
          }
        }}
      />

      <Toast message={toast} />
    </div>
  );
};
