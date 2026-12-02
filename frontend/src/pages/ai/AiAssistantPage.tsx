import React, { useState } from "react";
import { Copy, Plus, Send, Sparkles } from "lucide-react";
import { Button, Card, Input, Select, StatusBadge, Toast } from "@/components/ui/DesignSystem";
import { AiService, LibraryService } from "@/services/mock/services";
import { AiMessage } from "@/services/mock/types";

const SUGGESTIONS = [
  "Explain",
  "Summarize",
  "Generate Examples",
  "Generate Exercises",
  "Generate Quiz",
  "Improve Notes",
  "Translate",
  "Mind Map",
  "Explain Equation",
  "Ask My Document",
];

export const AiAssistantPage: React.FC = () => {
  const docs = LibraryService.list();
  const [selectedDocId, setSelectedDocId] = useState(docs[0]?.id ?? "");
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2000);
  };

  const selectedDoc = docs.find((d) => d.id === selectedDocId);

  const sendPrompt = async (action: string, text?: string) => {
    const q = (text ?? prompt).trim() || action;
    const userMsg: AiMessage = {
      id: `m-${Date.now()}-u`,
      role: "user",
      content: `[${action}] ${q}`,
      actionType: action,
      docRef: selectedDoc?.name,
      timestamp: new Date().toLocaleTimeString("fr-FR"),
    };
    setMessages((prev) => [...prev, userMsg]);
    setPrompt("");
    setLoading(true);

    const answer = await AiService.generate(action, q, selectedDoc?.name);
    const assistantMsg: AiMessage = {
      id: `m-${Date.now()}-a`,
      role: "assistant",
      content: answer,
      timestamp: new Date().toLocaleTimeString("fr-FR"),
    };
    setMessages((prev) => [...prev, assistantMsg]);
    setLoading(false);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-3xl font-bold">Assistant Pédagogique IA</h1>
            <StatusBadge tone="simulation">Simulation (Réponses préparées)</StatusBadge>
          </div>
          <p className="text-[var(--sc-text-secondary)]">
            Générez des explications, résumés, QCM et exercices à insérer dans vos cours.
          </p>
        </div>
        <Button variant="secondary" onClick={() => setMessages([])} actionId="ai:new-chat">
          <Plus className="w-4 h-4" /> Nouveau chat
        </Button>
      </div>

      <Card>
        <div className="grid md:grid-cols-2 gap-4 mb-4">
          <Select
            label="Document de référence"
            value={selectedDocId}
            onChange={(e) => setSelectedDocId(e.target.value)}
            options={[{ value: "", label: "Aucun document" }, ...docs.map((d) => ({ value: d.id, label: d.name }))]}
          />
          <div className="flex items-end gap-2">
            <Input
              label="Votre demande"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ex : Explique l'homographie DLT 8x8..."
            />
            <Button variant="primary" onClick={() => sendPrompt("Ask My Document")} disabled={loading}>
              <Send className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 sc-action-group">
          {SUGGESTIONS.map((s) => (
            <Button key={s} size="sm" variant="secondary" onClick={() => sendPrompt(s, prompt || s)}>
              <Sparkles className="w-3.5 h-3.5 text-[var(--sc-accent)]" /> {s}
            </Button>
          ))}
        </div>
      </Card>

      <Card title="Conversation">
        {messages.length === 0 ? (
          <p className="text-sm text-[var(--sc-text-secondary)]">
            Choisissez une suggestion ci-dessus ou posez une question pour démarrer.
          </p>
        ) : (
          <div className="space-y-4">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`p-4 rounded-xl border ${
                  m.role === "user"
                    ? "bg-[var(--sc-bg)] border-[var(--sc-border)] ml-8"
                    : "bg-[var(--sc-surface)] border-[var(--sc-accent)] mr-8"
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--sc-text-meta)] mb-1">
                  <span className="font-semibold uppercase">{m.role === "user" ? "Professeur" : "Assistant IA (Simulation)"}</span>
                  <span>{m.timestamp}</span>
                </div>
                <p className="text-sm whitespace-pre-wrap">{m.content}</p>
                {m.role === "assistant" && (
                  <div className="mt-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        navigator.clipboard?.writeText(m.content);
                        showToast("Réponse copiée");
                      }}
                    >
                      <Copy className="w-3.5 h-3.5" /> Copier
                    </Button>
                  </div>
                )}
              </div>
            ))}
            {loading && <p className="text-sm text-[var(--sc-text-meta)]">Génération de la réponse...</p>}
          </div>
        )}
      </Card>

      <Toast message={toast} />
    </div>
  );
};
