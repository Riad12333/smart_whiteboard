import { lsRead, lsWrite, idbPutFile, idbDeleteFile } from "@/services/storage";
import {
  Announcement,
  AttendanceSession,
  Course,
  DocumentType,
  LessonPlan,
  LibraryDocument,
  RecordingItem,
  Student,
  TeacherNote,
} from "./types";

const SEED_COURSES: Course[] = [];

const SEED_DOCS: LibraryDocument[] = [];

const SEED_LESSONS: LessonPlan[] = [];

const SEED_STUDENTS: Student[] = [];

const SEED_NOTES: TeacherNote[] = [];

const SEED_RECORDINGS: RecordingItem[] = [];

const SEED_ANNOUNCEMENTS: Announcement[] = [];

export const CourseService = {
  list(): Course[] {
    return lsRead<Course[]>("sc_courses", SEED_COURSES);
  },
  saveAll(courses: Course[]): void {
    lsWrite("sc_courses", courses);
  },
  create(input: Omit<Course, "id" | "updatedAt" | "chapters" | "documentIds">): Course {
    const courses = this.list();
    const created: Course = {
      ...input,
      id: `crs-${Date.now()}`,
      chapters: [],
      documentIds: [],
      updatedAt: new Date().toISOString(),
    };
    this.saveAll([created, ...courses]);
    return created;
  },
  update(id: string, patch: Partial<Course>): Course[] {
    const next = this.list().map((c) =>
      c.id === id ? { ...c, ...patch, updatedAt: new Date().toISOString() } : c
    );
    this.saveAll(next);
    return next;
  },
  remove(id: string): Course[] {
    const next = this.list().filter((c) => c.id !== id);
    this.saveAll(next);
    return next;
  },
};

export const LibraryService = {
  list(): LibraryDocument[] {
    return lsRead<LibraryDocument[]>("sc_library", SEED_DOCS);
  },
  saveAll(docs: LibraryDocument[]): void {
    lsWrite("sc_library", docs);
  },
  async importFile(file: File, folder = "Général", courseId?: string): Promise<LibraryDocument> {
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    let type: DocumentType = "doc";
    if (ext === "pdf") type = "pdf";
    else if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) type = "image";
    else if (["ppt", "pptx"].includes(ext)) type = "pptx";

    const id = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await idbPutFile(id, file, file.type || "application/octet-stream");

    const doc: LibraryDocument = {
      id,
      name: file.name,
      type,
      folder,
      sizeBytes: file.size,
      favorite: false,
      courseId,
      createdAt: new Date().toISOString(),
      hasBinary: true,
    };
    const next = [doc, ...this.list()];
    this.saveAll(next);
    return doc;
  },
  update(id: string, patch: Partial<LibraryDocument>): LibraryDocument[] {
    const next = this.list().map((d) => (d.id === id ? { ...d, ...patch } : d));
    this.saveAll(next);
    return next;
  },
  async remove(id: string): Promise<LibraryDocument[]> {
    await idbDeleteFile(id).catch(() => {});
    const next = this.list().filter((d) => d.id !== id);
    this.saveAll(next);
    return next;
  },
};

export const LessonService = {
  list(): LessonPlan[] {
    return lsRead<LessonPlan[]>("sc_lessons", SEED_LESSONS);
  },
  saveAll(items: LessonPlan[]): void {
    lsWrite("sc_lessons", items);
  },
};

export const StudentService = {
  list(): Student[] {
    return lsRead<Student[]>("sc_students", SEED_STUDENTS);
  },
  saveAll(items: Student[]): void {
    lsWrite("sc_students", items);
  },
};

export const AttendanceService = {
  list(): AttendanceSession[] {
    return lsRead<AttendanceSession[]>("sc_attendance", []);
  },
  saveAll(items: AttendanceSession[]): void {
    lsWrite("sc_attendance", items);
  },
};

export const RecordingService = {
  list(): RecordingItem[] {
    return lsRead<RecordingItem[]>("sc_recordings", SEED_RECORDINGS);
  },
  saveAll(items: RecordingItem[]): void {
    lsWrite("sc_recordings", items);
  },
};

export const NotesService = {
  list(): TeacherNote[] {
    return lsRead<TeacherNote[]>("sc_notes", SEED_NOTES);
  },
  saveAll(items: TeacherNote[]): void {
    lsWrite("sc_notes", items);
  },
};

export const CommunicationService = {
  listAnnouncements(): Announcement[] {
    return lsRead<Announcement[]>("sc_announcements", SEED_ANNOUNCEMENTS);
  },
  saveAnnouncements(items: Announcement[]): void {
    lsWrite("sc_announcements", items);
  },
};

export type AiProvider = "pollinations" | "groq" | "gemini" | "openrouter";

export interface AiConfig {
  provider: AiProvider;
  apiKey: string;
  apiKeys?: Partial<Record<AiProvider, string>>;
}

export interface AiAttachment {
  id: string;
  name: string;
  kind: "image" | "text";
  mimeType: string;
  dataUrl?: string;
  textContent?: string;
}

export interface AiChatMessage {
  role: "user" | "assistant";
  content: string;
  attachments?: AiAttachment[];
}

export interface AiChatOptions {
  onToken?: (delta: string, fullText: string) => void;
  signal?: AbortSignal;
  context?: {
    action?: string;
    docName?: string;
    boardContext?: string;
  };
}

const BASE_SYSTEM_PROMPT =
  "Tu es l'assistant pédagogique de Smart Classroom (tableau blanc universitaire). Réponds de façon claire, structurée, concise et directement projetable sur un tableau, en français sauf si on te demande une traduction.";

function buildSystemPrompt(context?: AiChatOptions["context"]): string {
  const parts = [BASE_SYSTEM_PROMPT];
  if (context?.docName) parts.push(`Document / Page actif : ${context.docName}`);
  if (context?.boardContext?.trim()) {
    parts.push(`Contenu extrait du tableau / PDF :\n${context.boardContext.trim()}`);
  }
  return parts.join("\n\n");
}

function formatHttpError(providerLabel: string, status: number, detail = ""): Error {
  if (status === 401 || status === 403) {
    if (providerLabel === "Pollinations") {
      return new Error(
        `Accès refusé par Pollinations (${status}) depuis ce navigateur/origine. Essayez OpenRouter (gratuit), Groq ou Gemini avec votre clé dans ⚙️.`
      );
    }
    return new Error(`Clé API invalide ou refusée (${providerLabel}, ${status}). Vérifiez votre clé dans les réglages.`);
  }
  if (status === 429) {
    return new Error(`Quota dépassé (429) sur ${providerLabel}. Patientez un instant ou changez de fournisseur.`);
  }
  return new Error(`Erreur ${providerLabel} (${status})${detail ? ` — ${detail}` : ""}`);
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return err instanceof DOMException && err.name === "AbortError";
}

async function readSseStream(
  body: ReadableStream<Uint8Array>,
  extractDelta: (json: any) => string,
  onDelta: (delta: string) => void,
  signal?: AbortSignal
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  try {
    while (true) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") {
          if (payload === "[DONE]") return;
          continue;
        }
        try {
          const parsed = JSON.parse(payload);
          const delta = extractDelta(parsed);
          if (delta) onDelta(delta);
        } catch {
          // Ignore malformed keep-alive or partial SSE JSON frames
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

async function emitSimulatedStream(
  fullText: string,
  onDelta: (delta: string) => void,
  signal?: AbortSignal
): Promise<void> {
  const tokens = fullText.match(/\S+\s*/g) ?? [fullText];
  for (const token of tokens) {
    if (signal?.aborted) return;
    onDelta(token);
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 14);
      signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
    });
  }
}

function formatMessageTextWithAttachments(m: AiChatMessage): string {
  const textAtts = (m.attachments ?? []).filter((a) => a.kind === "text" && a.textContent);
  if (textAtts.length === 0) return m.content;
  const filesBlock = textAtts
    .map((a) => `[Fichier joint : ${a.name}]\n${a.textContent}`)
    .join("\n\n");
  return `${m.content}\n\n${filesBlock}`.trim();
}

function toOpenAiContent(m: AiChatMessage): string | Array<Record<string, any>> {
  const text = formatMessageTextWithAttachments(m);
  const images = (m.attachments ?? []).filter((a) => a.kind === "image" && a.dataUrl);
  if (images.length === 0) return text;
  return [
    { type: "text", text: text || "Analyse cette image." },
    ...images.map((img) => ({
      type: "image_url",
      image_url: { url: img.dataUrl },
    })),
  ];
}

async function streamOpenAiCompatible(params: {
  url: string;
  providerLabel: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  history: AiChatMessage[];
  maxTokens?: number;
  extraHeaders?: Record<string, string>;
  onDelta: (delta: string) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const { url, providerLabel, apiKey, model, systemPrompt, history, maxTokens = 2048, extraHeaders, onDelta, signal } = params;
  const openAiMessages = [
    { role: "system", content: systemPrompt },
    ...history.map((m) => ({
      role: m.role,
      content: toOpenAiContent(m),
    })),
  ];
  const res = await fetch(url, {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      ...extraHeaders,
    },
    body: JSON.stringify({
      model,
      messages: openAiMessages,
      temperature: 0.5,
      max_tokens: maxTokens,
      stream: true,
    }),
  });
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw formatHttpError(providerLabel, res.status, errJson?.error?.message ?? "");
  }
  if (res.body) {
    await readSseStream(
      res.body,
      (j) => j?.choices?.[0]?.delta?.content ?? "",
      onDelta,
      signal
    );
  } else {
    const data = await res.json();
    onDelta(data.choices?.[0]?.message?.content ?? "");
  }
}

function isTextGeminiModel(modelName: string): boolean {
  const lower = modelName.toLowerCase();
  const excluded = [
    "tts",
    "audio",
    "native-audio",
    "live",
    "image",
    "imagen",
    "veo",
    "embedding",
    "aqa",
    "robotics",
    "computer-use",
  ];
  return !excluded.some((kw) => lower.includes(kw));
}

export const AiService = {
  getConfig(): AiConfig {
    const raw = lsRead<AiConfig>("sc_ai_config", {
      provider: "pollinations",
      apiKey: "",
      apiKeys: {},
    });
    const provider: AiProvider = raw.provider ?? "pollinations";
    const apiKeys: Partial<Record<AiProvider, string>> = { ...(raw.apiKeys ?? {}) };
    // Migration douce de l'ancienne clé unique vers le dictionnaire par fournisseur
    if (raw.apiKey && !apiKeys[provider]) {
      apiKeys[provider] = raw.apiKey;
    }
    return {
      provider,
      apiKey: apiKeys[provider] ?? "",
      apiKeys,
    };
  },
  saveConfig(cfg: Partial<AiConfig> & { provider: AiProvider }): AiConfig {
    const current = this.getConfig();
    const nextKeys: Partial<Record<AiProvider, string>> = {
      ...(current.apiKeys ?? {}),
      ...(cfg.apiKeys ?? {}),
    };
    if (cfg.apiKey !== undefined && cfg.provider !== "pollinations") {
      nextKeys[cfg.provider] = cfg.apiKey;
    }
    const next: AiConfig = {
      provider: cfg.provider,
      apiKey: nextKeys[cfg.provider] ?? "",
      apiKeys: nextKeys,
    };
    lsWrite("sc_ai_config", next);
    return next;
  },
  getProviderKey(provider: AiProvider): string {
    return this.getConfig().apiKeys?.[provider] ?? "";
  },
  async chat(messages: AiChatMessage[], options: AiChatOptions = {}): Promise<string> {
    const { onToken, signal, context } = options;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      throw new Error("Mode hors ligne détecté. Vérifiez votre connexion internet.");
    }
    if (signal?.aborted) return "";

    const cfg = this.getConfig();
    const systemPrompt = buildSystemPrompt(context);
    const history = messages.slice(-20);

    let fullText = "";
    const pushDelta = (delta: string) => {
      if (!delta) return;
      fullText += delta;
      onToken?.(delta, fullText);
    };

    try {
      // 1. Groq (OpenAI-compatible SSE streaming, max_tokens 2048)
      if (cfg.provider === "groq") {
        const key = cfg.apiKey.trim();
        if (!key) {
          throw new Error("Clé API Groq manquante. Renseignez-la dans les réglages de l'assistant.");
        }
        const hasImages = history.some((m) => (m.attachments ?? []).some((a) => a.kind === "image" && a.dataUrl));
        await streamOpenAiCompatible({
          url: "https://api.groq.com/openai/v1/chat/completions",
          providerLabel: "Groq",
          apiKey: key,
          model: hasImages ? "meta-llama/llama-4-scout-17b-16e-instruct" : "llama-3.3-70b-versatile",
          systemPrompt,
          history,
          maxTokens: 2048,
          onDelta: pushDelta,
          signal,
        });
        return fullText.trim() || (signal?.aborted ? "" : "Réponse vide.");
      }

      // 2. OpenRouter Free Models Router (openrouter/free, OpenAI-compatible SSE)
      if (cfg.provider === "openrouter") {
        const key = cfg.apiKey.trim();
        if (!key) {
          throw new Error("Clé API OpenRouter manquante. Renseignez-la dans les réglages de l'assistant.");
        }
        await streamOpenAiCompatible({
          url: "https://openrouter.ai/api/v1/chat/completions",
          providerLabel: "OpenRouter",
          apiKey: key,
          model: "openrouter/free",
          systemPrompt,
          history,
          maxTokens: 2048,
          extraHeaders: {
            "HTTP-Referer": typeof window !== "undefined" ? window.location.origin : "http://localhost:5173",
            "X-Title": "Smart Classroom Whiteboard",
          },
          onDelta: pushDelta,
          signal,
        });
        return fullText.trim() || (signal?.aborted ? "" : "Réponse vide.");
      }

      // 3. Gemini (streamGenerateContent?alt=sse avec repli texte uniquement si 404/400)
      if (cfg.provider === "gemini") {
        const key = cfg.apiKey.trim();
        if (!key) {
          throw new Error("Clé API Gemini manquante. Renseignez-la dans les réglages de l'assistant.");
        }
        const geminiContents = history.map((m) => {
          const parts: Array<Record<string, any>> = [{ text: formatMessageTextWithAttachments(m) }];
          for (const att of m.attachments ?? []) {
            if (att.kind === "image" && att.dataUrl) {
              const base64 = att.dataUrl.split(",")[1];
              if (base64) {
                parts.push({ inlineData: { mimeType: att.mimeType || "image/png", data: base64 } });
              }
            }
          }
          return {
            role: m.role === "assistant" ? "model" : "user",
            parts,
          };
        });

        const callGeminiStream = (model: string) =>
          fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`,
            {
              method: "POST",
              signal,
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemPrompt }] },
                contents: geminiContents,
              }),
            }
          );

        let res = await callGeminiStream("gemini-2.5-flash");
        if (res.status === 404 || res.status === 400) {
          const listRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`,
            { signal }
          );
          if (listRes.ok) {
            const listData = await listRes.json();
            const candidates: any[] = (listData.models ?? []).filter(
              (m: any) =>
                Array.isArray(m.supportedGenerationMethods) &&
                m.supportedGenerationMethods.includes("generateContent") &&
                isTextGeminiModel(String(m.name ?? ""))
            );
            const preferredIds = [
              "gemini-2.5-flash",
              "gemini-2.5-flash-lite",
              "gemini-2.0-flash",
              "gemini-2.0-flash-lite",
              "gemini-1.5-flash",
            ];
            const picked =
              preferredIds
                .map((id) => candidates.find((m) => String(m.name).endsWith(`/${id}`)))
                .find(Boolean) ??
              candidates.find((m) => String(m.name).includes("flash")) ??
              candidates[0];
            if (picked?.name) {
              const modelId = String(picked.name).replace(/^models\//, "");
              res = await callGeminiStream(modelId);
            }
          }
        }
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw formatHttpError("Gemini", res.status, errJson?.error?.message ?? "");
        }
        if (res.body) {
          await readSseStream(
            res.body,
            (j) =>
              (j?.candidates?.[0]?.content?.parts ?? [])
                .map((p: any) => p?.text ?? "")
                .join(""),
            pushDelta,
            signal
          );
        } else {
          const data = await res.json();
          pushDelta(data.candidates?.[0]?.content?.parts?.[0]?.text ?? "");
        }
        return fullText.trim() || (signal?.aborted ? "" : "Réponse vide.");
      }

      // 3. Pollinations AI (gratuit, sans clé API requise)
      // En dev local (localhost), passe par le proxy Vite (/api/pollinations) car Pollinations bloque Origin: localhost avec 403.
      const isLocalDev =
        typeof window !== "undefined" &&
        (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
      const pollinationsUrl = isLocalDev ? "/api/pollinations/" : "https://text.pollinations.ai/";
      let res = await fetch(pollinationsUrl, {
        method: "POST",
        signal,
        referrerPolicy: "no-referrer",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream, text/plain, */*",
        },
        body: JSON.stringify({
          messages: [
            { role: "system", content: systemPrompt },
            ...history.map((m) => ({ role: m.role, content: toOpenAiContent(m) })),
          ],
          model: "openai",
          stream: true,
        }),
      });
      if (res.status === 403 && !isLocalDev) {
        const lastUser = [...history].reverse().find((m) => m.role === "user");
        const compactPrompt = `${BASE_SYSTEM_PROMPT}\n\n${lastUser ? formatMessageTextWithAttachments(lastUser) : ""}`.slice(0, 1200);
        res = await fetch(
          `https://text.pollinations.ai/${encodeURIComponent(compactPrompt)}?model=openai`,
          { method: "GET", signal, referrerPolicy: "no-referrer" }
        );
      }
      if (!res.ok) {
        throw formatHttpError("Pollinations", res.status);
      }

      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("text/event-stream") && res.body) {
        await readSseStream(
          res.body,
          (j) => j?.choices?.[0]?.delta?.content ?? "",
          pushDelta,
          signal
        );
      } else {
        // Repli sans streaming natif : lecture complète puis affichage progressif mot par mot
        const text = (await res.text()).trim();
        if (!text) throw new Error("Réponse vide de l'API Pollinations.");
        if (onToken) {
          await emitSimulatedStream(text, pushDelta, signal);
        } else {
          fullText = text;
        }
      }
      return fullText.trim() || (signal?.aborted ? "" : "Réponse vide.");
    } catch (err) {
      if (isAbortError(err, signal)) {
        return fullText.trim();
      }
      if (err instanceof TypeError) {
        throw new Error("Impossible de joindre le service IA. Vérifiez votre connexion internet.");
      }
      throw err;
    }
  },
  async generate(action: string, prompt: string, docName?: string, boardContext?: string): Promise<string> {
    const userPrompt = [
      `Action demandée : ${action}`,
      `Question / Sujet : ${prompt || action}`,
    ].join("\n\n");
    return this.chat([{ role: "user", content: userPrompt }], {
      context: { action, docName, boardContext },
    });
  },
};
