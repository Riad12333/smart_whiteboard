import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  FileText,
  History,
  Image as ImageIcon,
  KeyRound,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
} from "lucide-react";
import { Button, Card, Select, StatusBadge, Toast } from "@/components/ui/DesignSystem";
import { AiAttachment, AiProvider, AiService, LibraryService } from "@/services/mock/services";
import { useAiChat } from "@/hooks/useAiChat";
import { useVoiceWakeWord } from "@/hooks/useVoiceWakeWord";
import { AiAssistantContent, resolveCopyableText } from "@/components/ai/AiMarkdownRenderer";
import {
  AiHistoryDrawer,
  AiKeyVault,
  AiPromptComposer,
  PROVIDER_META,
} from "@/components/ai/AiPromptComposer";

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
  const [attachments, setAttachments] = useState<AiAttachment[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [showKeys, setShowKeys] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [provider, setProvider] = useState<AiProvider>(() => AiService.getConfig().provider);
  const [apiKeys, setApiKeys] = useState<Partial<Record<AiProvider, string>>>(
    () => AiService.getConfig().apiKeys ?? {}
  );

  const {
    messages,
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
  const [copiedId, setCopiedId] = useState<string | null>(null);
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

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2000);
  };

  const selectedDoc = docs.find((d) => d.id === selectedDocId);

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

  const sendPrompt = async (action: string, text?: string) => {
    const q = (text ?? prompt).trim() || (attachments.length > 0 ? "Analyse les fichiers joints." : action);
    const currentAttachments = attachments;
    autoScrollRef.current = true;
    setPrompt("");
    setAttachments([]);
    await sendMessage({
      action,
      query: q,
      displayLabel: `[${action}] ${q}`,
      docName: selectedDoc?.name,
      attachments: currentAttachments,
    });
  };

  const voice = useVoiceWakeWord({
    onTranscript: (text) => setPrompt(text),
    onWakeCommand: (command) => {
      if (!loading) sendPrompt("Ask My Document", command);
    },
  });

  const providerLabel = PROVIDER_META[provider].modelLabel;

  return (
    <div
      className={
        expanded
          ? "fixed inset-4 z-50 rounded-3xl border border-[var(--sc-border)] bg-[var(--sc-surface)] shadow-2xl p-6 flex flex-col gap-4 overflow-hidden"
          : "max-w-5xl mx-auto space-y-6"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-bold">Assistant Pédagogique IA</h1>
            <StatusBadge tone="ok">{providerLabel}</StatusBadge>
          </div>
          <p className="text-sm text-[var(--sc-text-secondary)]">
            Streaming temps réel, mémoire de conversation, import d&apos;images/fichiers et commande vocale &laquo; Hey Madjid &raquo;.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {loading && (
            <Button variant="danger" onClick={stop} actionId="ai:stop">
              <Square className="w-4 h-4" /> Arrêter
            </Button>
          )}
          <Button
            variant={showHistory ? "primary" : "secondary"}
            onClick={() => {
              setShowHistory((v) => !v);
              setShowKeys(false);
            }}
            actionId="ai:history"
          >
            <History className="w-4 h-4" /> Historique ({sessions.length})
          </Button>
          <Button
            variant={showKeys ? "primary" : "secondary"}
            onClick={() => {
              setShowKeys((v) => !v);
              setShowHistory(false);
            }}
            actionId="ai:keys"
          >
            <KeyRound className="w-4 h-4" /> Clés API
          </Button>
          <Button variant="secondary" onClick={clear} actionId="ai:new-chat">
            <Plus className="w-4 h-4" /> Nouveau chat
          </Button>
          <Button
            variant="secondary"
            onClick={() => setExpanded((v) => !v)}
            actionId="ai:expand"
            aria-label={expanded ? "Réduire l'écran" : "Agrandir l'écran"}
          >
            {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            {expanded ? "Réduire" : "Agrandir"}
          </Button>
        </div>
      </div>

      {showHistory && (
        <div className="shrink-0">
          <AiHistoryDrawer
            sessions={sessions}
            activeSessionId={activeSessionId}
            onSelect={loadSession}
            onDelete={deleteSession}
            onClose={() => setShowHistory(false)}
          />
        </div>
      )}

      {showKeys && (
        <div className="shrink-0">
          <AiKeyVault
            activeProvider={provider}
            apiKeys={apiKeys}
            onSelectProvider={selectProvider}
            onUpdateKey={updateProviderKey}
            onClose={() => setShowKeys(false)}
          />
        </div>
      )}

      {!expanded && (
        <Card>
          <div className="grid md:grid-cols-2 gap-4 mb-4">
            <Select
              label="Document de référence"
              value={selectedDocId}
              onChange={(e) => setSelectedDocId(e.target.value)}
              options={[{ value: "", label: "Aucun document" }, ...docs.map((d) => ({ value: d.id, label: d.name }))]}
            />
            <div className="flex items-end">
              <div className="w-full text-xs text-[var(--sc-text-secondary)] p-2.5 rounded-xl bg-[var(--sc-bg)] border border-[var(--sc-border)]">
                Astuce : dites <strong>&laquo; Hey Madjid ... &raquo;</strong> après avoir activé le micro, ou importez une image/fichier avec <strong>+</strong>.
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 sc-action-group">
            {SUGGESTIONS.map((s) => (
              <Button
                key={s}
                size="sm"
                variant="secondary"
                disabled={loading}
                onClick={() => sendPrompt(s, prompt || s)}
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--sc-accent)]" /> {s}
              </Button>
            ))}
          </div>
        </Card>
      )}

      <div className={`flex flex-col gap-3 ${expanded ? "flex-1 min-h-0" : ""}`}>
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className={`rounded-2xl border border-[var(--sc-border)] bg-[var(--sc-surface)] p-4 overflow-y-auto space-y-4 ${
            expanded ? "flex-1 min-h-0" : "min-h-[240px] max-h-[52vh]"
          }`}
        >
          {messages.length === 0 ? (
            <p className="text-sm text-[var(--sc-text-secondary)]">
              Posez une question ci-dessous, importez une image/un document ou choisissez une action rapide.
            </p>
          ) : (
            messages.map((m) => {
              const copyText = resolveCopyableText(m.text, m.actionType);
              const lastAssistantId = [...messages].reverse().find((x) => x.role === "assistant" && !x.isError)?.id;
              return (
                <div
                  key={m.id}
                  className={
                    m.role === "user"
                      ? "p-3.5 rounded-xl bg-[var(--sc-bg)] border border-[var(--sc-border)] ml-6 space-y-2"
                      : m.isError
                        ? "p-4 rounded-xl bg-rose-500/12 border border-rose-500/35 text-rose-700 dark:text-rose-200 mr-6"
                        : "border-l-2 border-[var(--sc-accent)] pl-4 py-1 mr-6"
                  }
                >
                  <div className="flex items-center justify-between text-xs text-[var(--sc-text-meta)] mb-1.5 font-mono">
                    <span className="font-semibold text-[var(--sc-accent)]">
                      {m.role === "user" ? "> Professeur" : `assistant (${providerLabel})`}
                    </span>
                    <span>{m.isStreaming ? "streaming..." : m.timestamp}</span>
                  </div>

                  {m.role === "user" ? (
                    <>
                      <p className="text-sm whitespace-pre-wrap">{m.text}</p>
                      {m.attachments && m.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {m.attachments.map((att) => (
                            <span
                              key={att.id}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--sc-surface)] border border-[var(--sc-border)] text-xs"
                            >
                              {att.kind === "image" ? <ImageIcon className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
                              {att.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  ) : m.isError ? (
                    <div className="space-y-2">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                        <p className="text-sm whitespace-pre-wrap">{m.text}</p>
                      </div>
                      {m.retryPayload && (
                        <Button size="sm" variant="secondary" onClick={() => retry(m.id)}>
                          <RefreshCw className="w-3.5 h-3.5" /> Réessayer
                        </Button>
                      )}
                    </div>
                  ) : (
                    <>
                      <AiAssistantContent
                        text={m.text}
                        actionType={m.actionType}
                        isStreaming={m.isStreaming}
                        onRetry={() => retry(m.id)}
                      />
                      {!m.isStreaming && m.text.trim().length > 0 && (
                        <div className="mt-3 pt-2 border-t border-[var(--sc-border)] flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              navigator.clipboard?.writeText(copyText);
                              setCopiedId(m.id);
                              setTimeout(() => setCopiedId(null), 1500);
                              showToast("Réponse copiée");
                            }}
                          >
                            {copiedId === m.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            {copiedId === m.id ? "Copié" : "Copier"}
                          </Button>
                          {m.id === lastAssistantId && (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={loading}
                              onClick={() => regenerate(m.id)}
                            >
                              <RefreshCw className="w-3.5 h-3.5" /> Régénérer
                            </Button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="shrink-0">
          <AiPromptComposer
            value={prompt}
            onChange={setPrompt}
            onSend={() => sendPrompt("Ask My Document")}
            onStop={stop}
            loading={loading}
            provider={provider}
            apiKeys={apiKeys}
            onSelectProvider={selectProvider}
            onOpenKeys={() => {
              setShowKeys(true);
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

      <Toast message={toast} />
    </div>
  );
};
