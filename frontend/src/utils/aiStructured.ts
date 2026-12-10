export interface AiQuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation?: string;
}

export interface AiQuizData {
  title: string;
  questions: AiQuizQuestion[];
}

export interface AiMindMapBranch {
  label: string;
  children: string[];
}

export interface AiMindMapData {
  root: string;
  branches: AiMindMapBranch[];
}

export const QUIZ_JSON_INSTRUCTION = [
  "Réponds UNIQUEMENT avec un objet JSON valide (sans texte avant ni après), au format exact :",
  '{"title":"Titre du quiz","questions":[{"question":"...","options":["A","B","C","D"],"correctIndex":0,"explanation":"..."}]}',
  "Génère 3 à 4 questions pertinentes.",
].join("\n");

export const MINDMAP_JSON_INSTRUCTION = [
  "Réponds UNIQUEMENT avec un objet JSON valide (sans texte avant ni après), au format exact :",
  '{"root":"Idée centrale","branches":[{"label":"Branche 1","children":["Sous-idée 1","Sous-idée 2"]}]}',
  "Génère 3 à 5 branches avec 2 à 3 sous-idées chacune.",
].join("\n");

function extractJsonCandidate(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function parseAiQuiz(raw: string): AiQuizData | null {
  try {
    const parsed = JSON.parse(extractJsonCandidate(raw));
    if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      return null;
    }
    const questions: AiQuizQuestion[] = [];
    for (const q of parsed.questions) {
      if (
        !q ||
        typeof q.question !== "string" ||
        !Array.isArray(q.options) ||
        q.options.length < 2 ||
        !q.options.every((o: unknown) => typeof o === "string") ||
        typeof q.correctIndex !== "number" ||
        q.correctIndex < 0 ||
        q.correctIndex >= q.options.length
      ) {
        return null;
      }
      questions.push({
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: typeof q.explanation === "string" ? q.explanation : undefined,
      });
    }
    return {
      title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title : "Quiz",
      questions,
    };
  } catch {
    return null;
  }
}

export function parseAiMindMap(raw: string): AiMindMapData | null {
  try {
    const parsed = JSON.parse(extractJsonCandidate(raw));
    if (!parsed || typeof parsed.root !== "string" || !parsed.root.trim() || !Array.isArray(parsed.branches) || parsed.branches.length === 0) {
      return null;
    }
    const branches: AiMindMapBranch[] = [];
    for (const b of parsed.branches) {
      if (!b || typeof b.label !== "string" || !b.label.trim()) return null;
      const children = Array.isArray(b.children)
        ? b.children.filter((c: unknown): c is string => typeof c === "string" && c.trim().length > 0)
        : [];
      branches.push({ label: b.label.trim(), children });
    }
    return { root: parsed.root.trim(), branches };
  } catch {
    return null;
  }
}

export function formatQuizAsText(quiz: AiQuizData): string {
  return [
    `# ${quiz.title}`,
    ...quiz.questions.map(
      (q, i) =>
        `${i + 1}. ${q.question}\n` +
        q.options.map((o, j) => `   ${String.fromCharCode(65 + j)}) ${o}`).join("\n") +
        `\n   Réponse : ${String.fromCharCode(65 + q.correctIndex)}${q.explanation ? ` — ${q.explanation}` : ""}`
    ),
  ].join("\n\n");
}

export function formatMindMapAsText(map: AiMindMapData): string {
  return [
    `Carte mentale : ${map.root}`,
    ...map.branches.map(
      (b) => `• ${b.label}${b.children.length ? `\n  - ${b.children.join("\n  - ")}` : ""}`
    ),
  ].join("\n");
}

export function formatMarkdownForBoardNote(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g, (_m, code) => String(code).trim())
    .replace(/^#{1,6}\s+(.+)$/gm, (_m, title) => String(title).trim().toUpperCase())
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/\$\$([\s\S]*?)\$\$/g, (_m, expr) => String(expr).trim())
    .replace(/\$([^$]+)\$/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function estimateNoteHeight(text: string, width = 420): number {
  const charsPerLine = Math.max(24, Math.floor((width - 32) / 8.2));
  const lines = text.split("\n").reduce((acc, line) => {
    return acc + Math.max(1, Math.ceil(line.length / charsPerLine));
  }, 0);
  return Math.max(150, Math.min(540, lines * 22 + 44));
}

