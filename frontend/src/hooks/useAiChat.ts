import { useCallback, useEffect, useRef, useState } from "react";
import { AiAttachment, AiChatMessage, AiService } from "@/services/mock/services";
import { MINDMAP_JSON_INSTRUCTION, QUIZ_JSON_INSTRUCTION } from "@/utils/aiStructured";

export interface ChatUiMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  attachments?: AiAttachment[];
  actionType?: string;
  docRef?: string;
  timestamp: string;
  isError?: boolean;
  isStreaming?: boolean;
  retryPayload?: SendAiRequest;
}

export interface SendAiRequest {
  action: string;
  query: string;
  displayLabel?: string;
  docName?: string;
  boardContext?: string;
  attachments?: AiAttachment[];
}

export interface AiChatSession {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatUiMessage[];
}

const SESSIONS_KEY = "sc_ai_sessions";
const MAX_SESSIONS = 25;

function readSessions(): AiChatSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSessions(sessions: AiChatSession[]): void {
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions.slice(0, MAX_SESSIONS)));
  } catch {
    // Ignore storage quota errors when attachments are large
  }
}

function buildUserContent(action: string, query: string): string {
  const base = [`Action demandée : ${action}`, `Question / Sujet : ${query || action}`].join("\n\n");
  if (action === "Generate Quiz") return `${base}\n\n${QUIZ_JSON_INSTRUCTION}`;
  if (action === "Mind Map") return `${base}\n\n${MINDMAP_JSON_INSTRUCTION}`;
  return base;
}

export function useAiChat() {
  const [sessions, setSessions] = useState<AiChatSession[]>(() => readSessions());
  const [activeSessionId, setActiveSessionId] = useState<string>(() => `sess-${Date.now()}`);
  const [messages, setMessages] = useState<ChatUiMessage[]>([]);
  const [loading, setLoading] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const rafRef = useRef<number | null>(null);
  const latestMessagesRef = useRef<ChatUiMessage[]>([]);
  latestMessagesRef.current = messages;

  const cancelRaf = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      cancelRaf();
    };
  }, []);

  // Save completed turns to localStorage session history
  useEffect(() => {
    if (messages.length === 0) return;
    if (messages.some((m) => m.isStreaming)) return;

    const firstUser = messages.find((m) => m.role === "user");
    const rawTitle = firstUser?.text?.trim() || "Conversation IA";
    const title = rawTitle.length > 44 ? `${rawTitle.slice(0, 44)}…` : rawTitle;

    // Strip large base64 dataUrls when persisting history to avoid QuotaExceededError
    const compactMessages: ChatUiMessage[] = messages.map((m) => ({
      ...m,
      attachments: m.attachments?.map((a) => ({
        ...a,
        dataUrl: undefined,
      })),
    }));

    setSessions((prev) => {
      const filtered = prev.filter((s) => s.id !== activeSessionId);
      const next: AiChatSession[] = [
        { id: activeSessionId, title, updatedAt: Date.now(), messages: compactMessages },
        ...filtered,
      ].slice(0, MAX_SESSIONS);
      writeSessions(next);
      return next;
    });
  }, [messages, activeSessionId]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const clear = useCallback(() => {
    abortRef.current?.abort();
    cancelRaf();
    setLoading(false);
    setMessages([]);
    setActiveSessionId(`sess-${Date.now()}`);
  }, []);

  const loadSession = useCallback((sessionId: string) => {
    abortRef.current?.abort();
    cancelRaf();
    setLoading(false);
    const found = readSessions().find((s) => s.id === sessionId);
    if (!found) return;
    setActiveSessionId(found.id);
    setMessages(found.messages);
  }, []);

  const deleteSession = useCallback(
    (sessionId: string) => {
      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== sessionId);
        writeSessions(next);
        return next;
      });
      if (sessionId === activeSessionId) {
        setMessages([]);
        setActiveSessionId(`sess-${Date.now()}`);
      }
    },
    [activeSessionId]
  );

  const runRequest = useCallback(
    async (req: SendAiRequest, historySource: ChatUiMessage[], assistantId: string) => {
      abortRef.current?.abort();
      cancelRaf();

      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);

      const apiHistory: AiChatMessage[] = historySource
        .filter((m) => !m.isError && m.text.trim().length > 0)
        .map((m) => ({ role: m.role, content: m.text, attachments: m.attachments }));

      apiHistory.push({
        role: "user",
        content: buildUserContent(req.action, req.query),
        attachments: req.attachments,
      });

      let pendingText = "";
      const flushAssistantText = (text: string, streaming: boolean) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, text, isStreaming: streaming } : m))
        );
      };

      try {
        const finalText = await AiService.chat(apiHistory, {
          signal: controller.signal,
          context: {
            action: req.action,
            docName: req.docName,
            boardContext: req.boardContext,
          },
          onToken: (_delta, fullText) => {
            pendingText = fullText;
            if (rafRef.current === null) {
              rafRef.current = requestAnimationFrame(() => {
                rafRef.current = null;
                flushAssistantText(pendingText, true);
              });
            }
          },
        });

        cancelRaf();
        if (controller.signal.aborted) {
          if (finalText.trim()) {
            flushAssistantText(finalText, false);
          } else {
            setMessages((prev) => prev.filter((m) => m.id !== assistantId));
          }
        } else {
          flushAssistantText(finalText, false);
        }
      } catch (err: any) {
        cancelRaf();
        const errMsg = err?.message || "Connexion impossible au service IA.";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  text: errMsg,
                  isError: true,
                  isStreaming: false,
                  retryPayload: req,
                }
              : m
          )
        );
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        setLoading(false);
      }
    },
    []
  );

  const sendMessage = useCallback(
    async (req: SendAiRequest) => {
      const now = new Date().toLocaleTimeString("fr-FR");
      const userId = `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const assistantId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const userMsg: ChatUiMessage = {
        id: userId,
        role: "user",
        text: req.displayLabel ?? req.query,
        attachments: req.attachments,
        actionType: req.action,
        docRef: req.docName,
        timestamp: now,
        retryPayload: req,
      };
      const assistantPlaceholder: ChatUiMessage = {
        id: assistantId,
        role: "assistant",
        text: "",
        actionType: req.action,
        docRef: req.docName,
        timestamp: now,
        isStreaming: true,
        retryPayload: req,
      };

      const prevHistory = latestMessagesRef.current;
      setMessages([...prevHistory, userMsg, assistantPlaceholder]);
      await runRequest(req, prevHistory, assistantId);
    },
    [runRequest]
  );

  const retry = useCallback(
    async (errorMsgId: string) => {
      const current = latestMessagesRef.current;
      const errIdx = current.findIndex((m) => m.id === errorMsgId);
      if (errIdx === -1) return;
      const errMsg = current[errIdx];
      if (!errMsg.retryPayload) return;

      const historyBefore = current
        .slice(0, errIdx)
        .filter((m) => m.role !== "user" || current[errIdx - 1]?.id !== m.id);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === errorMsgId ? { ...m, text: "", isError: false, isStreaming: true } : m
        )
      );
      await runRequest(errMsg.retryPayload, historyBefore, errorMsgId);
    },
    [runRequest]
  );

  const regenerate = useCallback(
    async (assistantMsgId: string) => {
      const current = latestMessagesRef.current;
      const idx = current.findIndex((m) => m.id === assistantMsgId);
      if (idx === -1) return;
      const target = current[idx];
      const req = target.retryPayload ?? current[idx - 1]?.retryPayload;
      if (!req) return;

      const historyBefore = current.slice(0, Math.max(0, idx - 1));
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId ? { ...m, text: "", isError: false, isStreaming: true } : m
        )
      );
      await runRequest(req, historyBefore, assistantMsgId);
    },
    [runRequest]
  );

  return {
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
  };
}
