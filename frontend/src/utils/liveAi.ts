import { AiService } from "@/services/mock/services";
import {
  clusterQuestionsLocally,
  parseLiveQuizListJson,
  parseQuestionThemesJson,
  QuestionTheme,
  QuickQuizDraft,
} from "@/utils/liveAiParsers";

export * from "@/utils/liveAiParsers";

export async function generateQuickQuizFromPage(
  pageText: string,
  count = 1,
  attachedFileText?: string
): Promise<QuickQuizDraft[]> {
  const n = Math.max(1, Math.min(10, count));
  const sourceText = (attachedFileText && attachedFileText.trim())
    ? attachedFileText.trim().slice(0, 4500)
    : (pageText || "").trim().slice(0, 1500) || "Notions générales du cours en direct";
  const prompt = [
    `Génère ${n} question(s) QCM originales et variées (niveau étudiant, tirage #${Date.now() % 10000}) à partir du contenu ci-dessous.`,
    "Réponds UNIQUEMENT avec un objet JSON valide au format exact :",
    '{"questions":[{"question":"...","choices":["Choix A","Choix B","Choix C","Choix D"],"correctIndex":0,"explanation":"Explication courte"}]}',
    "",
    `Contenu source :\n${sourceText}`,
  ].join("\n");

  const raw = await AiService.chat([{ role: "user", content: prompt }], {
    context: { action: "Quiz éclair", boardContext: sourceText.slice(0, 1500) },
  });
  const parsed = parseLiveQuizListJson(raw);
  if (!parsed) {
    throw new Error("Réponse IA invalide pour le quiz. Vous pouvez réessayer ou saisir manuellement.");
  }
  return parsed;
}

export async function groupQuestionsWithAi(
  questions: Array<{ id: string; text: string }>
): Promise<{ themes: QuestionTheme[]; fallbackUsed: boolean }> {
  if (questions.length === 0) return { themes: [], fallbackUsed: false };

  // Privacy rule: send ONLY question id and text, NEVER student names.
  const payload = questions.map((q) => ({ id: q.id, text: q.text }));
  const prompt = [
    "Regroupe ces questions d'étudiants par thèmes similaires.",
    "Réponds UNIQUEMENT avec un JSON valide au format exact :",
    '{"themes":[{"title":"Titre court du thème","questionIds":["q1","q2"],"summary":"Résumé en 1 phrase"}]}',
    "",
    `Questions (anonymisées) :\n${JSON.stringify(payload)}`,
  ].join("\n");

  try {
    const raw = await AiService.chat([{ role: "user", content: prompt }], {
      context: { action: "Tri des questions" },
    });
    const parsed = parseQuestionThemesJson(
      raw,
      questions.map((q) => q.id)
    );
    if (parsed) {
      return { themes: parsed.themes, fallbackUsed: false };
    }
  } catch {
    // Fallback to local clustering below
  }

  const local = clusterQuestionsLocally(questions);
  return { themes: local.themes, fallbackUsed: true };
}

export async function explainThemeWithAi(
  themeTitle: string,
  questionTexts: string[]
): Promise<string> {
  const safeTexts = questionTexts.slice(0, 6).map((t) => `- ${t}`).join("\n");
  const prompt = [
    `Explique clairement en français (4 à 6 lignes maximum, prêt à afficher sur un tableau blanc) le thème suivant : "${themeTitle}".`,
    "Questions posées (anonymes) :",
    safeTexts,
  ].join("\n");

  return await AiService.chat([{ role: "user", content: prompt }], {
    context: { action: "Explication de thème" },
  });
}

