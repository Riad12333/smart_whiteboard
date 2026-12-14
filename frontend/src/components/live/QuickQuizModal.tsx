import React, { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { CheckCircle2, Clock, FileText, Paperclip, Pin, Plus, RefreshCw, Sparkles, Trash2, Trophy, X } from "lucide-react";
import { Button, StatusBadge } from "@/components/ui/DesignSystem";
import { liveTeacher } from "@/services/liveClass";
import { useTeacherLive } from "@/components/live/TeacherLivePanel";
import { generateQuickQuizFromPage, QuickQuizDraft } from "@/utils/liveAi";

const makeEmptyDraft = (): QuickQuizDraft => ({
  question: "",
  choices: ["", "", "", ""],
  correctIndex: 0,
  explanation: "",
});

export const QuickQuizModal: React.FC<{
  open: boolean;
  pageText: string;
  onClose: () => void;
  onInsertToBoard: (text: string) => void;
}> = ({ open, pageText, onClose, onInsertToBoard }) => {
  const live = useTeacherLive();
  const [drafts, setDrafts] = useState<QuickQuizDraft[]>([makeEmptyDraft()]);
  const [draftIdx, setDraftIdx] = useState(0);
  const [aiCountInput, setAiCountInput] = useState("1");
  const [durationSec, setDurationSec] = useState<15 | 30 | 60 | 120>(60);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attachedFile, setAttachedFile] = useState<{ name: string; text: string } | null>(null);
  const [readingFile, setReadingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());

  const currentDraft = drafts[draftIdx] ?? makeEmptyDraft();

  const updateCurrentDraft = (patch: Partial<QuickQuizDraft>) => {
    setDrafts((prev) => prev.map((d, i) => (i === draftIdx ? { ...d, ...patch } : d)));
  };

  const parsedCount = Math.max(1, Math.min(10, Number.parseInt(aiCountInput, 10) || 1));

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setReadingFile(true);
    setError(null);
    try {
      let extracted = "";
      if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
        const buf = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
        const maxPages = Math.min(pdf.numPages, 8);
        const parts: string[] = [];
        for (let p = 1; p <= maxPages; p++) {
          const page = await pdf.getPage(p);
          const tc = await page.getTextContent();
          const txt = tc.items
            .map((it: any) => ("str" in it ? it.str : ""))
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();
          if (txt) parts.push(txt);
        }
        extracted = parts.join("\n").slice(0, 5000);
      } else {
        extracted = (await file.text()).slice(0, 5000);
      }
      if (!extracted.trim()) {
        setError("Aucun texte exploitable trouvé dans ce fichier.");
      } else {
        setAttachedFile({ name: file.name, text: extracted.trim() });
      }
    } catch {
      setError("Impossible de lire ce fichier.");
    } finally {
      setReadingFile(false);
    }
  };

  const generateDrafts = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await generateQuickQuizFromPage(pageText, parsedCount, attachedFile?.text);
      setDrafts(list);
      setDraftIdx(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur de génération IA.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || !live.quiz || live.quiz.revealed) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [open, live.quiz]);

  if (!open || live.status !== "open") return null;

  const activeQuiz = live.quiz;
  const results = live.quizResults;
  const allValid =
    drafts.length > 0 &&
    drafts.every((d) => d.question.trim().length > 0 && d.choices.every((c) => c.trim().length > 0));

  const handleLaunchAll = () => {
    if (!allValid) return;
    liveTeacher.startQuiz({
      questions: drafts.map((d) => ({
        question: d.question.trim(),
        choices: d.choices.map((c) => c.trim()),
        explanation: d.explanation.trim(),
      })),
      durationSec,
      showLeaderboard,
    });
  };

  const handleReveal = () => {
    if (!activeQuiz) return;
    liveTeacher.revealQuiz(
      activeQuiz.id,
      drafts.map((d) => d.correctIndex),
      drafts.map((d) => d.explanation.trim())
    );
  };

  const handleInsertResult = () => {
    if (!activeQuiz || !results) return;
    const correctIndices = results.correctIndices ?? drafts.map((d) => d.correctIndex);
    const lines: string[] = [`📊 Résultats du quiz (${results.totalAnswers} participant(s))`];
    activeQuiz.questions.forEach((q, qIdx) => {
      const counts = results.questionCounts[qIdx] ?? [0, 0, 0, 0];
      const corr = correctIndices[qIdx] ?? 0;
      lines.push(`\n${qIdx + 1}. ${q.question}`);
      q.choices.forEach((c, cIdx) => {
        lines.push(
          `  ${cIdx === corr ? "✅" : "•"} ${String.fromCharCode(65 + cIdx)}) ${c} — ${counts[cIdx] ?? 0}`
        );
      });
      const exp = results.explanations?.[qIdx];
      if (exp) lines.push(`  💡 ${exp}`);
    });
    onInsertToBoard(lines.join("\n"));
    onClose();
  };

  const remainingSec = activeQuiz
    ? Math.max(0, Math.ceil((activeQuiz.endsAt - nowMs) / 1000))
    : 0;

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/55 p-4">
      <div className="w-full max-w-xl rounded-2xl border border-[var(--sc-border)] bg-[var(--sc-surface)] p-5 shadow-2xl space-y-4 text-[var(--sc-text)] max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[var(--sc-accent)]" />
            <h2 className="text-lg font-bold">Quiz éclair (en direct)</h2>
          </div>
          <Button size="sm" variant="ghost" aria-label="Fermer" onClick={onClose}>
            <X className="w-4 h-4" />
          </Button>
        </div>

        {!activeQuiz ? (
          <div className="space-y-3">
            {/* Génération IA : nombre de questions libre + pièce jointe optionnelle */}
            <div className="rounded-xl border border-[var(--sc-border)] bg-[var(--sc-bg)] p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold">
                  Nombre de questions (IA) :
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={aiCountInput}
                    onChange={(e) => setAiCountInput(e.target.value)}
                    className="w-16 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-surface)] px-2 py-1 text-sm text-center"
                  />
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.txt,.md,.csv"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={readingFile || loading}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                    {readingFile ? "Lecture…" : "Joindre un fichier"}
                  </Button>
                  <Button size="sm" variant="primary" disabled={loading || readingFile} onClick={generateDrafts}>
                    {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    {loading ? "Génération…" : "Générer"}
                  </Button>
                </div>
              </div>
              {attachedFile && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--sc-surface)] border border-[var(--sc-border)] px-2.5 py-1.5 text-xs">
                  <span className="flex items-center gap-1.5 truncate">
                    <FileText className="w-3.5 h-3.5 text-[var(--sc-accent)] shrink-0" />
                    <span className="font-semibold truncate">{attachedFile.name}</span>
                    <span className="text-[var(--sc-text-secondary)] shrink-0">
                      ({attachedFile.text.length} car.)
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label="Retirer le fichier"
                    onClick={() => setAttachedFile(null)}
                    className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {error && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-sm flex items-center justify-between gap-2">
                <span className="text-rose-600 dark:text-rose-300">{error}</span>
                <Button size="sm" variant="secondary" onClick={generateDrafts}>
                  Réessayer
                </Button>
              </div>
            )}

            {/* Onglets des questions rédigées */}
            <div className="flex flex-wrap items-center gap-1.5">
              {drafts.map((d, i) => {
                const ready = d.question.trim() && d.choices.every((c) => c.trim());
                return (
                  <Button
                    key={i}
                    size="sm"
                    variant={draftIdx === i ? "primary" : "secondary"}
                    onClick={() => setDraftIdx(i)}
                  >
                    Q{i + 1} {ready ? "✓" : ""}
                  </Button>
                );
              })}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setDrafts((prev) => [...prev, makeEmptyDraft()]);
                  setDraftIdx(drafts.length);
                }}
              >
                <Plus className="w-3.5 h-3.5" /> Ajouter une question
              </Button>
              {drafts.length > 1 && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Supprimer cette question"
                  onClick={() => {
                    setDrafts((prev) => prev.filter((_, i) => i !== draftIdx));
                    setDraftIdx((i) => Math.max(0, i - 1));
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                </Button>
              )}
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[var(--sc-text-secondary)]">
                Question {draftIdx + 1}/{drafts.length} (modifiable ou saisie manuelle)
              </label>
              <textarea
                rows={2}
                value={currentDraft.question}
                onChange={(e) => updateCurrentDraft({ question: e.target.value })}
                placeholder="Ex: Quelle méthode permet d'estimer la matrice H à partir de 4 coins ?"
                className="w-full rounded-xl border border-[var(--sc-border)] bg-[var(--sc-bg)] px-3 py-2 text-sm"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[var(--sc-text-secondary)]">
                4 choix de réponse (cochez la bonne réponse)
              </label>
              {currentDraft.choices.map((choice, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={`quiz-correct-${draftIdx}`}
                    checked={currentDraft.correctIndex === idx}
                    onChange={() => updateCurrentDraft({ correctIndex: idx })}
                    aria-label={`Bonne réponse ${String.fromCharCode(65 + idx)}`}
                    className="w-4 h-4 accent-[var(--sc-accent)] cursor-pointer"
                  />
                  <span className="text-xs font-bold w-5">{String.fromCharCode(65 + idx)}.</span>
                  <input
                    type="text"
                    value={choice}
                    onChange={(e) => {
                      const next: [string, string, string, string] = [...currentDraft.choices] as [string, string, string, string];
                      next[idx] = e.target.value;
                      updateCurrentDraft({ choices: next });
                    }}
                    placeholder={`Choix ${String.fromCharCode(65 + idx)}`}
                    className="flex-1 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-bg)] px-3 py-1.5 text-sm"
                  />
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[var(--sc-text-secondary)]">
                Explication courte (affichée après autorisation)
              </label>
              <input
                type="text"
                value={currentDraft.explanation}
                onChange={(e) => updateCurrentDraft({ explanation: e.target.value })}
                placeholder="Explication optionnelle…"
                className="w-full rounded-lg border border-[var(--sc-border)] bg-[var(--sc-bg)] px-3 py-1.5 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-1.5 text-xs">
                <span className="font-semibold">Durée totale :</span>
                {([15, 30, 60, 120] as const).map((sec) => (
                  <Button
                    key={sec}
                    size="sm"
                    variant={durationSec === sec ? "primary" : "secondary"}
                    onClick={() => setDurationSec(sec)}
                  >
                    {sec} s
                  </Button>
                ))}
              </div>

              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={showLeaderboard}
                  onChange={(e) => setShowLeaderboard(e.target.checked)}
                />
                Classement Top 3
              </label>
            </div>

            <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-[var(--sc-border)]">
              <Button size="sm" variant="ghost" onClick={onClose}>
                Annuler
              </Button>
              <Button variant="primary" disabled={!allValid || loading} onClick={handleLaunchAll}>
                Lancer tout le quiz ({drafts.length} question{drafts.length > 1 ? "s" : ""})
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <StatusBadge tone={activeQuiz.revealed ? "ok" : remainingSec === 0 ? "neutral" : "warning"}>
                {activeQuiz.revealed
                  ? "Résultats autorisés et affichés aux élèves"
                  : remainingSec === 0
                  ? "Temps écoulé — cliquez sur Autoriser les résultats"
                  : `En cours · ${remainingSec} s`}
              </StatusBadge>
              <span className="text-xs text-[var(--sc-text-secondary)] flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> {results?.totalAnswers ?? 0} copie(s) reçue(s)
              </span>
            </div>

            <div className="space-y-4">
              {activeQuiz.questions.map((q, qIdx) => {
                const counts = results?.questionCounts[qIdx] ?? [0, 0, 0, 0];
                const total = results?.totalAnswers || 0;
                const corrIdx = results?.correctIndices?.[qIdx] ?? drafts[qIdx]?.correctIndex ?? 0;
                return (
                  <div key={qIdx} className="rounded-xl border border-[var(--sc-border)] bg-[var(--sc-bg)] p-3 space-y-2">
                    <p className="font-semibold text-sm">
                      {qIdx + 1}. {q.question}
                    </p>
                    <div className="space-y-1.5">
                      {q.choices.map((c, cIdx) => {
                        const count = counts[cIdx] ?? 0;
                        const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                        const isCorrect = activeQuiz.revealed && corrIdx === cIdx;
                        return (
                          <div
                            key={cIdx}
                            className={`rounded-lg border p-2 space-y-1 ${
                              isCorrect
                                ? "border-emerald-500 bg-emerald-500/10"
                                : "border-[var(--sc-border)] bg-[var(--sc-surface)]"
                            }`}
                          >
                            <div className="flex items-center justify-between text-xs gap-2">
                              <span className="font-medium flex items-center gap-1.5">
                                {isCorrect && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                                <b>{String.fromCharCode(65 + cIdx)})</b> {c}
                              </span>
                              <span className="font-mono shrink-0">
                                {count} ({pct}%)
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                              <div
                                className={`h-full transition-all ${isCorrect ? "bg-emerald-500" : "bg-[var(--sc-accent)]"}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {activeQuiz.revealed && results?.leaderboard && results.leaderboard.length > 0 && (
              <div className="rounded-xl border border-[var(--sc-border)] bg-[var(--sc-bg)] p-3 space-y-1.5">
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-amber-500" /> Classement Top 3
                </div>
                {results.leaderboard.map((entry, idx) => (
                  <div key={`${entry.name}-${idx}`} className="flex justify-between text-xs">
                    <span>
                      {idx + 1}. <b>{entry.name}</b>
                    </span>
                    <span className="text-[var(--sc-text-secondary)]">
                      {entry.correctCount} bonne(s) · {(entry.totalTimeMs / 1000).toFixed(1)} s
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-[var(--sc-border)]">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  liveTeacher.clearQuiz();
                  setDrafts([makeEmptyDraft()]);
                  setDraftIdx(0);
                }}
              >
                Nouveau quiz
              </Button>
              {!activeQuiz.revealed ? (
                <Button variant="primary" onClick={handleReveal}>
                  Autoriser et révéler les résultats
                </Button>
              ) : (
                <Button variant="primary" onClick={handleInsertResult}>
                  <Pin className="w-4 h-4" /> Afficher sur le tableau
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
