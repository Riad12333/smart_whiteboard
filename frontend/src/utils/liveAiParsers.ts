// Pure TypeScript parsers and local fallback clustering for live classroom AI features.
// Zero external imports so it runs directly under `node --experimental-strip-types --test`.

export interface QuickQuizDraft {
  question: string;
  choices: [string, string, string, string];
  correctIndex: number;
  explanation: string;
}

export interface QuestionTheme {
  title: string;
  questionIds: string[];
  summary: string;
}

export interface ParsedThemesResult {
  themes: QuestionTheme[];
}

export function repairAndExtractJson(raw: string): string {
  let text = (raw || "").trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) {
    text = fenced[1].trim();
  } else {
    const firstBrace = text.indexOf("{");
    const lastBrace = text.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      text = text.slice(firstBrace, lastBrace + 1);
    }
  }
  // Repair smart quotes and trailing commas
  text = text
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/,\s*([}\]])/g, "$1");
  return text;
}

export function parseLiveQuizJson(raw: string): QuickQuizDraft | null {
  const list = parseLiveQuizListJson(raw);
  return list && list.length > 0 ? list[0] : null;
}

export function parseLiveQuizListJson(raw: string): QuickQuizDraft[] | null {
  try {
    const parsed = JSON.parse(repairAndExtractJson(raw));
    const items = Array.isArray(parsed?.questions)
      ? parsed.questions
      : Array.isArray(parsed)
      ? parsed
      : [parsed];
    const valid: QuickQuizDraft[] = [];
    for (const item of items) {
      if (!item || typeof item.question !== "string" || !item.question.trim()) continue;
      const rawChoices = Array.isArray(item.choices) ? item.choices : item.options;
      if (!Array.isArray(rawChoices) || rawChoices.length !== 4) continue;
      const choices = rawChoices.map((c: unknown) => (typeof c === "string" ? c.trim() : ""));
      if (choices.some((c: string) => !c)) continue;
      const correctIndex = Number(item.correctIndex);
      if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) continue;
      valid.push({
        question: item.question.trim(),
        choices: [choices[0], choices[1], choices[2], choices[3]],
        correctIndex,
        explanation: typeof item.explanation === "string" ? item.explanation.trim() : "",
      });
    }
    return valid.length > 0 ? valid : null;
  } catch {
    return null;
  }
}

export function parseQuestionThemesJson(
  raw: string,
  validQuestionIds: string[]
): ParsedThemesResult | null {
  try {
    const parsed = JSON.parse(repairAndExtractJson(raw));
    if (!parsed || !Array.isArray(parsed.themes)) return null;

    const validSet = new Set(validQuestionIds.map(String));
    const assigned = new Set<string>();
    const themes: QuestionTheme[] = [];

    for (const t of parsed.themes) {
      if (!t || typeof t.title !== "string" || !t.title.trim()) continue;
      const rawIds = Array.isArray(t.questionIds) ? t.questionIds : [];
      const uniqueIds: string[] = [];
      for (const idVal of rawIds) {
        const idStr = String(idVal);
        if (validSet.has(idStr) && !assigned.has(idStr)) {
          assigned.add(idStr);
          uniqueIds.push(idStr);
        }
      }
      if (uniqueIds.length > 0) {
        themes.push({
          title: t.title.trim().slice(0, 80),
          questionIds: uniqueIds,
          summary: typeof t.summary === "string" ? t.summary.trim().slice(0, 220) : "",
        });
      }
    }

    const remaining = validQuestionIds.filter((id) => !assigned.has(id));
    if (remaining.length > 0) {
      themes.push({
        title: "Autres",
        questionIds: remaining,
        summary: "Questions diverses non rattachées à un thème principal.",
      });
    }

    return themes.length > 0 ? { themes } : null;
  } catch {
    return null;
  }
}

const STOPWORDS = new Set([
  "les", "des", "une", "est", "que", "qui", "pour", "dans", "avec", "sur", "pas", "plus",
  "vous", "nous", "mais", "donc", "comment", "pourquoi", "quand", "quel", "quelle", "quels",
  "quelles", "quoi", "estce", "cest", "etre", "avoir", "faire", "peut", "faut", "the", "and",
  "for", "with", "that", "this", "what", "how", "why", "are", "from",
]);

export function tokenizeQuestion(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

export function clusterQuestionsLocally(
  questions: Array<{ id: string; text: string }>
): ParsedThemesResult {
  const tokenized = questions.map((q) => ({
    id: q.id,
    text: q.text,
    tokens: new Set(tokenizeQuestion(q.text)),
  }));

  const used = new Set<string>();
  const themes: QuestionTheme[] = [];
  const singles: string[] = [];

  for (let i = 0; i < tokenized.length; i++) {
    const seed = tokenized[i];
    if (used.has(seed.id)) continue;

    const group = [seed];
    const sharedCounts = new Map<string, number>();

    for (let j = i + 1; j < tokenized.length; j++) {
      const cand = tokenized[j];
      if (used.has(cand.id)) continue;

      let overlap = 0;
      for (const tok of seed.tokens) {
        if (cand.tokens.has(tok)) {
          overlap++;
          sharedCounts.set(tok, (sharedCounts.get(tok) || 0) + 1);
        }
      }
      const unionSize = new Set([...seed.tokens, ...cand.tokens]).size || 1;
      const jaccard = overlap / unionSize;
      if (overlap >= 1 && (jaccard >= 0.2 || overlap >= 2)) {
        group.push(cand);
      }
    }

    if (group.length >= 2) {
      group.forEach((g) => used.add(g.id));
      const topKeyword =
        [...sharedCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "Thème";
      themes.push({
        title: topKeyword.charAt(0).toUpperCase() + topKeyword.slice(1),
        questionIds: group.map((g) => g.id),
        summary: `${group.length} question(s) autour de « ${topKeyword} ».`,
      });
    } else {
      used.add(seed.id);
      singles.push(seed.id);
    }
  }

  if (singles.length > 0) {
    themes.push({
      title: themes.length === 0 ? "Questions des étudiants" : "Autres",
      questionIds: singles,
      summary: "Questions individuelles.",
    });
  }

  return { themes };
}

