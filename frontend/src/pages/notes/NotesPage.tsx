import React, { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, Card, ConfirmDialog, EmptyState, Input, StatusBadge, Toast } from "@/components/ui/DesignSystem";
import { NotesService } from "@/services/mock/services";
import { TeacherNote } from "@/services/mock/types";

export const NotesPage: React.FC = () => {
  const [notes, setNotes] = useState<TeacherNote[]>(() => NotesService.list());
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<TeacherNote | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2000);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    const item: TeacherNote = {
      id: `note-${Date.now()}`,
      title: title.trim(),
      content: content.trim(),
      updatedAt: new Date().toISOString(),
    };
    const next = [item, ...notes];
    NotesService.saveAll(next);
    setNotes(next);
    setTitle("");
    setContent("");
    showToast("Note enregistrée");
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center gap-2">
        <h1 className="text-3xl font-bold">Mes notes</h1>
        <StatusBadge tone="ok">Sauvegarde locale</StatusBadge>
      </div>

      <Card title="Nouvelle note pédagogique">
        <form onSubmit={handleCreate} className="space-y-3">
          <Input label="Titre" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titre de la note..." />
          <textarea
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Contenu de la note..."
            className="w-full px-3.5 py-2.5 rounded-lg bg-[var(--sc-surface)] border border-[var(--sc-border)] text-[var(--sc-text)]"
          />
          <Button type="submit" variant="primary" actionId="notes:add">
            <Plus className="w-4 h-4" /> Enregistrer la note
          </Button>
        </form>
      </Card>

      {notes.length === 0 ? (
        <EmptyState title="Aucune note" description="Rédigez vos mémos de cours ci-dessus." />
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {notes.map((n) => (
            <Card
              key={n.id}
              title={n.title}
              subtitle={new Date(n.updatedAt).toLocaleString("fr-FR")}
              actions={
                <Button size="sm" variant="ghost" aria-label="Supprimer" onClick={() => setDeleteTarget(n)}>
                  <Trash2 className="w-4 h-4 text-[var(--sc-danger)]" />
                </Button>
              }
            >
              <p className="text-sm text-[var(--sc-text-secondary)] whitespace-pre-wrap">{n.content}</p>
            </Card>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer cette note ?"
        message={`La note « ${deleteTarget?.title ?? ""} » sera supprimée.`}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            const next = notes.filter((x) => x.id !== deleteTarget.id);
            NotesService.saveAll(next);
            setNotes(next);
            setDeleteTarget(null);
            showToast("Note supprimée");
          }
        }}
      />

      <Toast message={toast} />
    </div>
  );
};
