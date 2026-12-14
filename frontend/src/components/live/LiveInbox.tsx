import React, { useState } from "react";
import { Check, ChevronDown, ChevronRight, Hand, MessageCircleQuestion, Pin, RefreshCw, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/DesignSystem";
import { liveTeacher } from "@/services/liveClass";
import { useTeacherLive } from "@/components/live/TeacherLivePanel";
import { explainThemeWithAi, groupQuestionsWithAi, QuestionTheme } from "@/utils/liveAi";

// Always-visible inbox on the teacher board: shows students' unanswered
// questions and raise-hand requests as soon as they arrive, plus optional
// AI thematic grouping when >= 3 questions are pending.

const MAX_VISIBLE_QUESTIONS = 3;

export const LiveInbox: React.FC<{
  onInsertToBoard?: (text: string) => void;
}> = ({ onInsertToBoard }) => {
  const live = useTeacherLive();
  const [themes, setThemes] = useState<QuestionTheme[] | null>(null);
  const [fallbackUsed, setFallbackUsed] = useState(false);
  const [grouping, setGrouping] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});
  const [explainingIdx, setExplainingIdx] = useState<number | null>(null);
  const [explanations, setExplanations] = useState<Record<number, string>>({});

  if (live.status !== "open") return null;

  const requests = live.students.filter((s) => s.handRaised);
  const openQuestions = live.questions.filter((q) => !q.answered);
  const shown = openQuestions.slice(-MAX_VISIBLE_QUESTIONS).reverse();
  const hidden = openQuestions.length - shown.length;

  if (requests.length === 0 && openQuestions.length === 0) return null;

  const card =
    "rounded-2xl border border-[var(--sc-border)] bg-[var(--sc-surface)] shadow-lg p-3 space-y-2 text-[var(--sc-text)]";

  const handleSortWithAi = async () => {
    setGrouping(true);
    setGroupError(null);
    try {
      const res = await groupQuestionsWithAi(openQuestions.map((q) => ({ id: q.id, text: q.text })));
      setThemes(res.themes);
      setFallbackUsed(res.fallbackUsed);
      setExplanations({});
    } catch (err) {
      setGroupError(err instanceof Error ? err.message : "Impossible de trier les questions.");
    } finally {
      setGrouping(false);
    }
  };

  const handleExplainTheme = async (idx: number, theme: QuestionTheme) => {
    setExplainingIdx(idx);
    try {
      const texts = theme.questionIds
        .map((id) => openQuestions.find((q) => q.id === id)?.text)
        .filter((t): t is string => Boolean(t));
      const ans = await explainThemeWithAi(theme.title, texts);
      setExplanations((prev) => ({ ...prev, [idx]: ans.trim() }));
    } catch {
      setExplanations((prev) => ({
        ...prev,
        [idx]: `Résumé (${theme.title}) : ${theme.summary || "Explication à compléter."}`,
      }));
    } finally {
      setExplainingIdx(null);
    }
  };

  const activeThemes = themes
    ? themes
        .map((t) => ({
          ...t,
          items: t.questionIds
            .map((id) => openQuestions.find((q) => q.id === id))
            .filter((q): q is NonNullable<typeof q> => Boolean(q)),
        }))
        .filter((t) => t.items.length > 0)
    : null;

  return (
    <div className="fixed top-4 right-4 z-40 w-[330px] max-h-[82vh] overflow-y-auto space-y-2 pr-0.5">
      {requests.map((s) => (
        <div key={s.id} className={card}>
          <div className="flex items-center gap-2 text-sm">
            <Hand className="w-4 h-4 text-amber-500 shrink-0" />
            <span className="flex-1 truncate">
              <b>{s.name}</b> demande à écrire
            </span>
          </div>
          <div className="flex gap-1.5">
            <Button size="sm" variant="primary" onClick={() => liveTeacher.grant(s.id)}>
              <Check className="w-3.5 h-3.5" /> Accepter
            </Button>
            <Button size="sm" variant="ghost" onClick={() => liveTeacher.deny(s.id)}>
              <X className="w-3.5 h-3.5" /> Refuser
            </Button>
          </div>
        </div>
      ))}

      {openQuestions.length >= 3 && (
        <div className={card}>
          <div className="flex items-center justify-between gap-2">
            <Button size="sm" variant="primary" disabled={grouping} onClick={handleSortWithAi} className="flex-1">
              {grouping ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {grouping ? "Tri en cours…" : activeThemes ? "Retrier avec l'IA" : "Trier avec l'IA"}
            </Button>
            {activeThemes && (
              <Button size="sm" variant="ghost" onClick={() => setThemes(null)}>
                Liste
              </Button>
            )}
          </div>
          {fallbackUsed && activeThemes && (
            <div className="text-[11px] rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2 py-1">
              Tri local (IA indisponible)
            </div>
          )}
          {groupError && (
            <div className="text-xs text-rose-500 flex items-center justify-between gap-2">
              <span>{groupError}</span>
              <Button size="sm" variant="secondary" onClick={handleSortWithAi}>
                Réessayer
              </Button>
            </div>
          )}
        </div>
      )}

      {activeThemes && activeThemes.length > 0 ? (
        activeThemes.map((theme, idx) => {
          const isCollapsed = Boolean(collapsed[idx]);
          const lead = theme.items[0];
          const explanation = explanations[idx];
          return (
            <div key={`${theme.title}-${idx}`} className={card}>
              <button
                type="button"
                onClick={() => setCollapsed((p) => ({ ...p, [idx]: !p[idx] }))}
                className="w-full flex items-center gap-1.5 text-left cursor-pointer"
              >
                {isCollapsed ? <ChevronRight className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
                <span className="font-bold text-sm flex-1 truncate">{theme.title}</span>
                <span className="text-[11px] rounded-full bg-[var(--sc-accent-light)] text-[var(--sc-accent)] px-2 py-0.5 font-semibold shrink-0">
                  {theme.items.length} question{theme.items.length > 1 ? "s" : ""}
                </span>
              </button>

              <p className="text-xs text-[var(--sc-text-secondary)]">
                {theme.items.length} personne{theme.items.length > 1 ? "s" : ""} demandent : « {lead.text} »
              </p>

              {!isCollapsed && (
                <div className="space-y-1.5 pl-2 border-l-2 border-[var(--sc-border)]">
                  {theme.items.map((q) => (
                    <div key={q.id} className="text-xs">
                      <span className="font-semibold">{q.name} :</span> {q.text}
                    </div>
                  ))}
                </div>
              )}

              {explanation !== undefined && (
                <div className="space-y-1.5 pt-1">
                  <textarea
                    rows={3}
                    value={explanation}
                    onChange={(e) => setExplanations((prev) => ({ ...prev, [idx]: e.target.value }))}
                    className="w-full rounded-lg border border-[var(--sc-border)] bg-[var(--sc-bg)] p-2 text-xs"
                  />
                  {onInsertToBoard && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => onInsertToBoard(`💡 ${theme.title}\n${explanation}`)}
                    >
                      <Pin className="w-3.5 h-3.5" /> Insérer sur le tableau
                    </Button>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => theme.items.forEach((q) => liveTeacher.setAnswered(q.id, true))}
                >
                  <Check className="w-3.5 h-3.5" /> Marquer traité
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={explainingIdx === idx}
                  onClick={() => handleExplainTheme(idx, theme)}
                >
                  {explainingIdx === idx ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  Expliquer ce thème
                </Button>
              </div>
            </div>
          );
        })
      ) : (
        <>
          {shown.map((q) => (
            <div key={q.id} className={card}>
              <div className="flex items-center gap-2 text-xs text-[var(--sc-text-secondary)]">
                <MessageCircleQuestion className="w-3.5 h-3.5 shrink-0" />
                <span className="font-semibold text-[var(--sc-text)] truncate">{q.name}</span>
                <span>{new Date(q.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
              </div>
              <p className="text-sm whitespace-pre-wrap break-words">{q.text}</p>
              <Button size="sm" variant="secondary" onClick={() => liveTeacher.setAnswered(q.id, true)}>
                <Check className="w-3.5 h-3.5" /> Répondue
              </Button>
            </div>
          ))}

          {hidden > 0 && (
            <p className="text-xs text-right text-[var(--sc-text-secondary)]">
              + {hidden} autre(s) question(s) dans « Direct »
            </p>
          )}
        </>
      )}
    </div>
  );
};
