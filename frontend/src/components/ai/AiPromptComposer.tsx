import React, { useRef, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  Eye,
  EyeOff,
  FileText,
  History,
  KeyRound,
  Mic,
  MicOff,
  Plus,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { AiAttachment, AiProvider } from "@/services/mock/services";
import { AiChatSession } from "@/hooks/useAiChat";

export const PROVIDER_META: Record<
  AiProvider,
  { label: string; modelLabel: string; needsKey: boolean; placeholder: string; hint: string }
> = {
  pollinations: {
    label: "Pollinations",
    modelLabel: "Pollinations · OpenAI",
    needsKey: false,
    placeholder: "",
    hint: "Gratuit, aucune clé requise",
  },
  groq: {
    label: "Groq",
    modelLabel: "Groq · Llama 3.3 70B",
    needsKey: true,
    placeholder: "gsk_...",
    hint: "console.groq.com",
  },
  gemini: {
    label: "Gemini",
    modelLabel: "Gemini · 2.5 Flash",
    needsKey: true,
    placeholder: "AIza...",
    hint: "aistudio.google.com",
  },
  openrouter: {
    label: "OpenRouter",
    modelLabel: "OpenRouter · Free",
    needsKey: true,
    placeholder: "sk-or-...",
    hint: "openrouter.ai/keys",
  },
};

export async function readFilesToAttachments(files: FileList | null): Promise<AiAttachment[]> {
  if (!files || files.length === 0) return [];
  const results: AiAttachment[] = [];

  for (const file of Array.from(files).slice(0, 4)) {
    const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (file.type.startsWith("image/")) {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => resolve("");
        reader.readAsDataURL(file);
      });
      if (dataUrl) {
        results.push({ id, name: file.name, kind: "image", mimeType: file.type, dataUrl });
      }
    } else {
      const textContent = await file.text().catch(() => "");
      if (textContent.trim()) {
        results.push({
          id,
          name: file.name,
          kind: "text",
          mimeType: file.type || "text/plain",
          textContent: textContent.slice(0, 12000),
        });
      }
    }
  }
  return results;
}

/* ==================== Prompt Composer (Style Image 1) ==================== */
export const AiPromptComposer: React.FC<{
  value: string;
  onChange: (val: string) => void;
  onSend: () => void;
  onStop: () => void;
  loading: boolean;
  provider: AiProvider;
  apiKeys: Partial<Record<AiProvider, string>>;
  onSelectProvider: (p: AiProvider) => void;
  onOpenKeys: () => void;
  attachments: AiAttachment[];
  onAddAttachments: (files: AiAttachment[]) => void;
  onRemoveAttachment: (id: string) => void;
  voiceSupported: boolean;
  dictating: boolean;
  wakeEnabled: boolean;
  wakeAwake: boolean;
  voiceStatus: string | null;
  onStartDictation: () => void;
  onToggleWake: () => void;
  placeholder?: string;
}> = ({
  value,
  onChange,
  onSend,
  onStop,
  loading,
  provider,
  apiKeys,
  onSelectProvider,
  onOpenKeys,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  voiceSupported,
  dictating,
  wakeEnabled,
  wakeAwake,
  voiceStatus,
  onStartDictation,
  onToggleWake,
  placeholder = "Posez une question, @ contexte, / pour une action...",
}) => {
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const meta = PROVIDER_META[provider];

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const parsed = await readFilesToAttachments(e.target.files);
    if (parsed.length > 0) onAddAttachments(parsed);
    e.target.value = "";
  };

  return (
    <div className="relative rounded-2xl border border-[var(--sc-border)] bg-[var(--sc-surface)] shadow-sm p-2.5 space-y-2 focus-within:border-[var(--sc-accent)] transition-colors">
      {/* Voice / Wake-word status pill */}
      {voiceStatus && (
        <div
          className={`flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg text-[11px] font-medium ${
            wakeAwake
              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : "bg-[var(--sc-accent-light)] text-[var(--sc-accent)]"
          }`}
        >
          <span className="truncate">{voiceStatus}</span>
          {wakeEnabled && (
            <button
              type="button"
              onClick={onToggleWake}
              className="text-[10px] underline shrink-0 cursor-pointer"
            >
              Désactiver
            </button>
          )}
        </div>
      )}

      {/* Imported file / image chips */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="inline-flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-bg)] text-[11px] text-[var(--sc-text)] max-w-[180px]"
            >
              {att.kind === "image" && att.dataUrl ? (
                <img
                  src={att.dataUrl}
                  alt={att.name}
                  className="w-5 h-5 rounded object-cover shrink-0"
                />
              ) : (
                <FileText className="w-3.5 h-3.5 text-[var(--sc-accent)] shrink-0" />
              )}
              <span className="truncate">{att.name}</span>
              <button
                type="button"
                onClick={() => onRemoveAttachment(att.id)}
                className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                aria-label={`Retirer ${att.name}`}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Textarea */}
      <textarea
        rows={1}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (!loading && (value.trim() || attachments.length > 0)) {
              onSend();
            }
          }
        }}
        placeholder={placeholder}
        className="w-full resize-none bg-transparent text-sm text-[var(--sc-text)] placeholder:text-[var(--sc-text-meta)] focus:outline-none leading-relaxed min-h-[28px] max-h-32 px-1"
      />

      {/* Bottom toolbar inside composer (matches Image 1) */}
      <div className="sc-compact-controls flex items-center justify-between gap-1.5 pt-0.5">
        <div className="flex items-center gap-1 min-w-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.txt,.md,.csv,.json"
            multiple
            className="hidden"
            onChange={handleFiles}
          />
          <button
            type="button"
            data-hand-target=""
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center w-8 h-8 rounded-full hover:bg-[var(--sc-bg)] text-[var(--sc-text-secondary)] hover:text-[var(--sc-text)] cursor-pointer shrink-0"
            title="Importer des images ou fichiers"
            aria-label="Importer des images ou fichiers"
          >
            <Plus className="w-4 h-4" />
          </button>

          {/* Model selector dropdown */}
          <div className="relative min-w-0">
            <button
              type="button"
              data-hand-target=""
              onClick={() => setModelMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full hover:bg-[var(--sc-bg)] text-xs font-medium text-[var(--sc-text)] cursor-pointer max-w-[190px]"
              title="Changer de modèle IA"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--sc-accent)] shrink-0" />
              <span className="truncate">{meta.modelLabel}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[var(--sc-text-meta)] shrink-0" />
            </button>

            {modelMenuOpen && (
              <div className="absolute left-0 bottom-10 z-50 w-60 rounded-2xl border border-[var(--sc-border)] bg-[var(--sc-surface)] shadow-xl p-1.5 space-y-1">
                {(Object.keys(PROVIDER_META) as AiProvider[]).map((p) => {
                  const info = PROVIDER_META[p];
                  const hasKey = !info.needsKey || Boolean(apiKeys[p]?.trim());
                  const active = provider === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        onSelectProvider(p);
                        setModelMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs cursor-pointer ${
                        active
                          ? "bg-[var(--sc-accent-light)] text-[var(--sc-accent)] font-semibold"
                          : "hover:bg-[var(--sc-bg)] text-[var(--sc-text)]"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate">{info.modelLabel}</div>
                        <div className="text-[10px] text-[var(--sc-text-meta)] truncate">{info.hint}</div>
                      </div>
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          hasKey ? "bg-emerald-400" : "bg-amber-400"
                        }`}
                        title={hasKey ? "Prêt" : "Clé API requise"}
                      />
                    </button>
                  );
                })}
                <div className="pt-1 border-t border-[var(--sc-border)]">
                  <button
                    type="button"
                    onClick={() => {
                      setModelMenuOpen(false);
                      onOpenKeys();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-medium text-[var(--sc-accent)] hover:bg-[var(--sc-accent-light)] cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" /> Gérer les clés API
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {voiceSupported && (
            <button
              type="button"
              data-hand-target=""
              onClick={onStartDictation}
              className={`inline-flex items-center justify-center w-8 h-8 rounded-full cursor-pointer ${
                dictating
                  ? "bg-rose-500 text-white animate-pulse"
                  : "hover:bg-[var(--sc-bg)] text-[var(--sc-text-secondary)] hover:text-[var(--sc-text)]"
              }`}
              title="Dictée vocale"
              aria-label="Dictée vocale"
            >
              {dictating ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          )}

          {loading ? (
            <button
              type="button"
              data-hand-target=""
              onClick={onStop}
              className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-rose-500 hover:bg-rose-600 text-white cursor-pointer"
              title="Arrêter la génération"
              aria-label="Arrêter"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              data-hand-target=""
              disabled={!value.trim() && attachments.length === 0}
              onClick={onSend}
              className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[var(--sc-accent)] hover:bg-[var(--sc-accent-hover)] disabled:opacity-40 text-white cursor-pointer"
              title="Envoyer"
              aria-label="Envoyer"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

/* ==================== Improved Per-Provider API Keys Vault ==================== */
export const AiKeyVault: React.FC<{
  activeProvider: AiProvider;
  apiKeys: Partial<Record<AiProvider, string>>;
  onSelectProvider: (p: AiProvider) => void;
  onUpdateKey: (provider: AiProvider, key: string) => void;
  onClose?: () => void;
}> = ({ activeProvider, apiKeys, onSelectProvider, onUpdateKey, onClose }) => {
  const [revealed, setRevealed] = useState<Partial<Record<AiProvider, boolean>>>({});

  return (
    <div className="p-3 rounded-2xl border border-[var(--sc-border)] bg-[var(--sc-bg)] space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--sc-text)]">
          <KeyRound className="w-3.5 h-3.5 text-[var(--sc-accent)]" />
          <span>Coffre des clés API (isolées par modèle)</span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
            aria-label="Fermer les réglages"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="grid gap-2">
        {(Object.keys(PROVIDER_META) as AiProvider[]).map((p) => {
          const info = PROVIDER_META[p];
          const keyVal = apiKeys[p] ?? "";
          const isConfigured = !info.needsKey || keyVal.trim().length > 0;
          const isActive = activeProvider === p;
          const isShown = Boolean(revealed[p]);

          return (
            <div
              key={p}
              className={`p-2.5 rounded-xl border transition-colors ${
                isActive
                  ? "border-[var(--sc-accent)] bg-[var(--sc-surface)] shadow-sm"
                  : "border-[var(--sc-border)] bg-[var(--sc-surface)]/60"
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <button
                  type="button"
                  onClick={() => onSelectProvider(p)}
                  className="flex items-center gap-2 text-left cursor-pointer"
                >
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      isActive ? "bg-[var(--sc-accent)]" : "bg-slate-400/40"
                    }`}
                  />
                  <span className="font-semibold text-[var(--sc-text)]">{info.label}</span>
                  <span className="text-[10px] text-[var(--sc-text-meta)]">{info.hint}</span>
                </button>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    isConfigured
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                      : "bg-amber-500/15 text-amber-600 dark:text-amber-300"
                  }`}
                >
                  {!info.needsKey ? "Sans clé" : isConfigured ? "Clé OK" : "Requise"}
                </span>
              </div>

              {info.needsKey && (
                <div className="flex items-center gap-1.5">
                  <input
                    type={isShown ? "text" : "password"}
                    value={keyVal}
                    onChange={(e) => onUpdateKey(p, e.target.value)}
                    placeholder={`Clé ${info.label} (${info.placeholder})`}
                    className="flex-1 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-bg)] px-2.5 py-1.5 text-xs text-[var(--sc-text)] focus:outline-none focus:border-[var(--sc-accent)] font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setRevealed((prev) => ({ ...prev, [p]: !prev[p] }))}
                    className="p-1.5 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-bg)] text-[var(--sc-text-secondary)] hover:text-[var(--sc-text)] cursor-pointer"
                    aria-label={isShown ? "Masquer" : "Afficher"}
                  >
                    {isShown ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  {keyVal && (
                    <button
                      type="button"
                      onClick={() => onUpdateKey(p, "")}
                      className="p-1.5 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-bg)] text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                      title="Effacer cette clé"
                      aria-label="Effacer la clé"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ==================== Chat History Drawer ==================== */
export const AiHistoryDrawer: React.FC<{
  sessions: AiChatSession[];
  activeSessionId: string;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}> = ({ sessions, activeSessionId, onSelect, onDelete, onClose }) => {
  return (
    <div className="p-3 rounded-2xl border border-[var(--sc-border)] bg-[var(--sc-bg)] space-y-2 text-xs">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--sc-text)]">
          <History className="w-3.5 h-3.5 text-[var(--sc-accent)]" /> Historique des chats ({sessions.length})
        </span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
          aria-label="Fermer l'historique"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {sessions.length === 0 ? (
        <p className="text-[11px] text-[var(--sc-text-meta)] py-2">
          Aucune conversation enregistrée pour le moment.
        </p>
      ) : (
        <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
          {sessions.map((s) => {
            const active = s.id === activeSessionId;
            return (
              <div
                key={s.id}
                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border ${
                  active
                    ? "border-[var(--sc-accent)] bg-[var(--sc-accent-light)]"
                    : "border-[var(--sc-border)] bg-[var(--sc-surface)]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelect(s.id);
                    onClose();
                  }}
                  className="flex-1 text-left min-w-0 cursor-pointer"
                >
                  <div className="font-medium text-[var(--sc-text)] truncate">{s.title}</div>
                  <div className="text-[10px] text-[var(--sc-text-meta)]">
                    {s.messages.length} msg · {new Date(s.updatedAt).toLocaleString("fr-FR", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(s.id)}
                  className="p-1 rounded-lg text-[var(--sc-text-meta)] hover:text-rose-500 cursor-pointer"
                  aria-label="Supprimer la conversation"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
