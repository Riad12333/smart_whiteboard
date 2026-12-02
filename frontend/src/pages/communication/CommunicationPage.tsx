import React, { useState } from "react";
import { Mail, Megaphone, Send, Trash2 } from "lucide-react";
import { Button, Card, Input, Modal, Select, StatusBadge, Toast } from "@/components/ui/DesignSystem";
import { CommunicationService } from "@/services/mock/services";
import { Announcement } from "@/services/mock/types";

export const CommunicationPage: React.FC = () => {
  const [announcements, setAnnouncements] = useState<Announcement[]>(() =>
    CommunicationService.listAnnouncements()
  );

  // Email composer (simulation)
  const [to, setTo] = useState("master2-vision@usthb.dz");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);

  // Announcement composer
  const [annTitle, setAnnTitle] = useState("");
  const [annCategory, setAnnCategory] = useState<Announcement["category"]>("cours");
  const [annBody, setAnnBody] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const addAnnouncement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim()) return;
    const item: Announcement = {
      id: `ann-${Date.now()}`,
      title: annTitle.trim(),
      category: annCategory,
      body: annBody.trim(),
      createdAt: new Date().toISOString(),
    };
    const next = [item, ...announcements];
    CommunicationService.saveAnnouncements(next);
    setAnnouncements(next);
    setAnnTitle("");
    setAnnBody("");
    showToast("Annonce préparée");
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex items-center gap-2">
        <h1 className="text-3xl font-bold">Communication Professeur</h1>
        <StatusBadge tone="simulation">Simulation (Aucun envoi réel)</StatusBadge>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card title="Assistant E-mail" subtitle="Préparation de messages (sans serveur SMTP)">
          <div className="space-y-3">
            <Input label="Destinataires" value={to} onChange={(e) => setTo(e.target.value)} />
            <Input label="Objet" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Support de cours disponible..." />
            <textarea
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Rédigez votre message..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-[var(--sc-surface)] border border-[var(--sc-border)] text-[var(--sc-text)]"
            />
            <Button variant="primary" onClick={() => setPreviewOpen(true)} actionId="comm:preview-email">
              <Mail className="w-4 h-4" /> Prévisualiser avant envoi
            </Button>
          </div>
        </Card>

        <Card title="Annonces préparées">
          <form onSubmit={addAnnouncement} className="space-y-3 mb-4">
            <Input label="Titre de l'annonce" value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} />
            <Select
              label="Catégorie"
              value={annCategory}
              onChange={(e) => setAnnCategory(e.target.value as any)}
              options={[
                { value: "cours", label: "Changement de cours" },
                { value: "examen", label: "Date d'examen" },
                { value: "document", label: "Document disponible" },
                { value: "info", label: "Information pédagogique" },
              ]}
            />
            <Input label="Message" value={annBody} onChange={(e) => setAnnBody(e.target.value)} />
            <Button type="submit" variant="primary">
              <Megaphone className="w-4 h-4" /> Ajouter l'annonce
            </Button>
          </form>

          <div className="space-y-2 max-h-60 overflow-y-auto">
            {announcements.map((a) => (
              <div key={a.id} className="p-3 rounded-lg border border-[var(--sc-border)] flex justify-between gap-2">
                <div>
                  <div className="font-semibold text-sm">{a.title}</div>
                  <div className="text-xs text-[var(--sc-text-secondary)]">{a.body}</div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Supprimer"
                  onClick={() => {
                    const next = announcements.filter((x) => x.id !== a.id);
                    CommunicationService.saveAnnouncements(next);
                    setAnnouncements(next);
                  }}
                >
                  <Trash2 className="w-4 h-4 text-[var(--sc-danger)]" />
                </Button>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Modal open={previewOpen} onClose={() => setPreviewOpen(false)} title="Prévisualisation de l'e-mail (Simulation)">
        <div className="space-y-3 text-sm">
          <div>
            <strong>À :</strong> {to}
          </div>
          <div>
            <strong>Objet :</strong> {subject || "(Sans objet)"}
          </div>
          <div className="p-3 rounded-lg bg-[var(--sc-bg)] border border-[var(--sc-border)] whitespace-pre-wrap">
            {body || "(Message vide)"}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPreviewOpen(false)}>
              Modifier
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setPreviewOpen(false);
                showToast("Envoi simulé enregistré (aucun e-mail réel envoyé)");
              }}
            >
              <Send className="w-4 h-4" /> Simuler l'envoi
            </Button>
          </div>
        </div>
      </Modal>

      <Toast message={toast} />
    </div>
  );
};
