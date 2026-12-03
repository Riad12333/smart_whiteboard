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

export type AiProvider = "pollinations" | "groq" | "gemini";

export interface AiConfig {
  provider: AiProvider;
  apiKey: string;
}

export const AiService = {
  getConfig(): AiConfig {
    return lsRead<AiConfig>("sc_ai_config", { provider: "pollinations", apiKey: "" });
  },
  saveConfig(cfg: AiConfig): void {
    lsWrite("sc_ai_config", cfg);
  },
  async generate(action: string, prompt: string, docName?: string, boardContext?: string): Promise<string> {
    const cfg = this.getConfig();
    const systemPrompt =
      "Tu es l'assistant pédagogique de Smart Classroom (tableau blanc universitaire). Réponds de façon claire, structurée, concise et directement projetable sur un tableau, en français sauf si on te demande une traduction.";
    const userPrompt = [
      `Action demandée : ${action}`,
      docName ? `Document / Page : ${docName}` : "",
      boardContext ? `Contenu extrait du tableau / PDF :\n${boardContext}` : "",
      `Question / Sujet : ${prompt || action}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    // 1. Groq (API gratuite avec clé utilisateur dans localStorage)
    if (cfg.provider === "groq" && cfg.apiKey.trim()) {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.apiKey.trim()}`,
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          temperature: 0.5,
          max_tokens: 700,
        }),
      });
      if (!res.ok) throw new Error(`Erreur Groq (${res.status})`);
      const data = await res.json();
      return data.choices?.[0]?.message?.content?.trim() || "Réponse vide.";
    }

    // 2. Gemini (API gratuite Google AI Studio avec clé utilisateur dans localStorage)
    if (cfg.provider === "gemini" && cfg.apiKey.trim()) {
      const key = cfg.apiKey.trim();
      const callGeminiModel = (model: string) =>
        fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ parts: [{ text: userPrompt }] }],
            }),
          }
        );

      let res = await callGeminiModel("gemini-2.5-flash");
      if (res.status === 404) {
        // Découvrir automatiquement le premier modèle Flash compatible generateContent pour cette clé
        const listRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
        if (listRes.ok) {
          const listData = await listRes.json();
          const candidates: any[] = listData.models ?? [];
          const picked =
            candidates.find(
              (m) =>
                Array.isArray(m.supportedGenerationMethods) &&
                m.supportedGenerationMethods.includes("generateContent") &&
                String(m.name).includes("flash")
            ) ??
            candidates.find(
              (m) =>
                Array.isArray(m.supportedGenerationMethods) &&
                m.supportedGenerationMethods.includes("generateContent")
            );
          if (picked?.name) {
            const modelId = String(picked.name).replace(/^models\//, "");
            res = await callGeminiModel(modelId);
          }
        }
      }
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        const detail = errJson?.error?.message ? ` — ${errJson.error.message}` : "";
        throw new Error(`Erreur Gemini (${res.status})${detail}`);
      }
      const data = await res.json();
      return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "Réponse vide.";
    }

    // 3. Pollinations AI (100% gratuit, sans clé API requise)
    const res = await fetch("https://text.pollinations.ai/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        model: "openai",
      }),
    });
    if (!res.ok) {
      throw new Error(`L'API IA gratuite a répondu avec le code ${res.status}.`);
    }
    const text = (await res.text()).trim();
    if (!text) throw new Error("Réponse vide de l'API IA.");
    return text;
  },
};
