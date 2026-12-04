import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { Check, CheckCircle2, Copy, GitBranch, RefreshCw, XCircle } from "lucide-react";
import {
  AiMindMapData,
  AiQuizData,
  formatMindMapAsText,
  formatQuizAsText,
  parseAiMindMap,
  parseAiQuiz,
} from "@/utils/aiStructured";

const CodeBlock: React.FC<{ className?: string; children?: React.ReactNode }> = ({
  className,
  children,
}) => {
  const [copied, setCopied] = useState(false);
  const raw = String(children ?? "").replace(/\n$/, "");
  const isBlock = Boolean(className?.includes("language-")) || raw.includes("\n");

  if (!isBlock) {
    return (
      <code className="px-1.5 py-0.5 rounded bg-[var(--sc-accent-light)] text-[var(--sc-text)] font-mono text-[0.9em]">
        {children}
      </code>
    );
  }

  const lang = className?.replace("language-", "") || "code";

  const handleCopy = () => {
    navigator.clipboard?.writeText(raw);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="my-2 rounded-xl overflow-hidden border border-[var(--sc-border)] bg-[#0f172a] text-slate-100">
      <div className="flex items-center justify-between px-3 py-1.5 bg-slate-900/90 border-b border-slate-700/70 text-[11px] text-slate-300">
        <span className="font-mono uppercase tracking-wide">{lang}</span>
        <button
          type="button"
          data-hand-target=""
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          aria-label="Copier le code"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? "Copié" : "Copier"}</span>
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-xs leading-relaxed font-mono m-0">
        <code>{raw}</code>
      </pre>
    </div>
  );
};

export const AiMarkdownRenderer: React.FC<{ content: string; className?: string }> = ({
  content,
  className = "",
}) => {
  return (
    <div className={`sc-ai-markdown ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          code: ({ className: codeClass, children }) => (
            <CodeBlock className={codeClass}>{children}</CodeBlock>
          ),
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto rounded-xl border border-[var(--sc-border)]">
              <table className="w-full border-collapse text-left">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="px-3 py-2 font-semibold bg-[var(--sc-accent-light)] border-b border-[var(--sc-border)]">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-3 py-2 border-b border-[var(--sc-border)] align-top">{children}</td>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-[var(--sc-accent)] underline hover:opacity-80"
            >
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};

export const AiQuizWidget: React.FC<{ quiz: AiQuizData }> = ({ quiz }) => {
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const answeredCount = Object.keys(answers).length;
  const score = quiz.questions.reduce(
    (acc, q, idx) => (answers[idx] === q.correctIndex ? acc + 1 : acc),
    0
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="font-bold text-sm text-[var(--sc-text)]">{quiz.title}</div>
        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[var(--sc-accent-light)] text-[var(--sc-accent)]">
          Score : {score}/{quiz.questions.length}
        </span>
      </div>

      {quiz.questions.map((q, qIdx) => {
        const picked = answers[qIdx];
        const isAnswered = picked !== undefined;
        return (
          <div
            key={qIdx}
            className="p-3 rounded-xl border border-[var(--sc-border)] bg-[var(--sc-surface)] space-y-2"
          >
            <div className="font-semibold text-sm text-[var(--sc-text)]">
              {qIdx + 1}. {q.question}
            </div>
            <div className="grid gap-1.5">
              {q.options.map((opt, oIdx) => {
                const isSelected = picked === oIdx;
                const isCorrect = q.correctIndex === oIdx;
                let style =
                  "border-[var(--sc-border)] bg-[var(--sc-bg)] hover:border-[var(--sc-accent)] text-[var(--sc-text)]";
                if (isAnswered) {
                  if (isCorrect) {
                    style =
                      "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold";
                  } else if (isSelected) {
                    style =
                      "border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300";
                  } else {
                    style = "border-[var(--sc-border)] bg-[var(--sc-bg)] opacity-70";
                  }
                }
                return (
                  <button
                    key={oIdx}
                    type="button"
                    data-hand-target=""
                    onClick={() => setAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                    className={`sc-transition w-full text-left px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 cursor-pointer ${style}`}
                  >
                    <span>
                      <strong>{String.fromCharCode(65 + oIdx)}.</strong> {opt}
                    </span>
                    {isAnswered && isCorrect && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    )}
                    {isAnswered && isSelected && !isCorrect && (
                      <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
            {isAnswered && q.explanation && (
              <p className="text-xs text-[var(--sc-text-secondary)] pt-1">{q.explanation}</p>
            )}
          </div>
        );
      })}

      {answeredCount === quiz.questions.length && (
        <div className="text-xs font-semibold text-center py-1.5 rounded-lg bg-[var(--sc-accent-light)] text-[var(--sc-accent)]">
          Quiz terminé : {score} / {quiz.questions.length} bonnes réponses
        </div>
      )}
    </div>
  );
};

export const AiMindMapCard: React.FC<{
  map: AiMindMapData;
  onSendToCanvas?: (map: AiMindMapData) => void;
}> = ({ map, onSendToCanvas }) => {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2 font-bold text-sm text-[var(--sc-text)]">
        <GitBranch className="w-4 h-4 text-[var(--sc-accent)] shrink-0" />
        <span>{map.root}</span>
      </div>
      <div className="grid gap-2">
        {map.branches.map((b, idx) => (
          <div
            key={idx}
            className="p-2.5 rounded-xl border border-[var(--sc-border)] bg-[var(--sc-surface)]"
          >
            <div className="font-semibold text-xs text-[var(--sc-accent)]">{b.label}</div>
            {b.children.length > 0 && (
              <ul className="mt-1 pl-4 list-disc text-xs text-[var(--sc-text-secondary)] space-y-0.5">
                {b.children.map((c, cIdx) => (
                  <li key={cIdx}>{c}</li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      {onSendToCanvas && (
        <button
          type="button"
          data-hand-target=""
          onClick={() => onSendToCanvas(map)}
          className="sc-transition w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--sc-accent)] hover:bg-[var(--sc-accent-hover)] text-white text-xs font-semibold cursor-pointer"
        >
          <GitBranch className="w-3.5 h-3.5" /> Envoyer les nœuds au tableau
        </button>
      )}
    </div>
  );
};

export function resolveCopyableText(text: string, actionType?: string): string {
  if (actionType === "Generate Quiz") {
    const quiz = parseAiQuiz(text);
    if (quiz) return formatQuizAsText(quiz);
  }
  if (actionType === "Mind Map") {
    const map = parseAiMindMap(text);
    if (map) return formatMindMapAsText(map);
  }
  return text;
}

export const AiAssistantContent: React.FC<{
  text: string;
  actionType?: string;
  isStreaming?: boolean;
  onRetry?: () => void;
  onInsertMindMap?: (map: AiMindMapData) => void;
}> = ({ text, actionType, isStreaming, onRetry, onInsertMindMap }) => {
  if (isStreaming && !text) {
    return (
      <div className="flex items-center gap-2 text-xs text-[var(--sc-text-meta)] py-1">
        <span className="w-2 h-2 rounded-full bg-[var(--sc-accent)] animate-bounce" />
        <span className="w-2 h-2 rounded-full bg-[var(--sc-accent)] animate-bounce [animation-delay:120ms]" />
        <span className="w-2 h-2 rounded-full bg-[var(--sc-accent)] animate-bounce [animation-delay:240ms]" />
        <span>Génération en direct...</span>
      </div>
    );
  }

  if (!isStreaming && actionType === "Generate Quiz") {
    const quiz = parseAiQuiz(text);
    if (quiz) return <AiQuizWidget quiz={quiz} />;
    return (
      <div className="space-y-2">
        <div className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
          Format QCM JSON invalide — affichage brut :
        </div>
        <div className="whitespace-pre-wrap text-xs">{text}</div>
        {onRetry && (
          <button
            type="button"
            data-hand-target=""
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-surface)] hover:border-[var(--sc-accent)] text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Réessayer
          </button>
        )}
      </div>
    );
  }

  if (!isStreaming && actionType === "Mind Map") {
    const map = parseAiMindMap(text);
    if (map) return <AiMindMapCard map={map} onSendToCanvas={onInsertMindMap} />;
    return (
      <div className="space-y-2">
        <div className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
          Format Carte mentale JSON invalide — affichage brut :
        </div>
        <div className="whitespace-pre-wrap text-xs">{text}</div>
        {onRetry && (
          <button
            type="button"
            data-hand-target=""
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--sc-border)] bg-[var(--sc-surface)] hover:border-[var(--sc-accent)] text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Réessayer
          </button>
        )}
      </div>
    );
  }

  return (
    <div>
      <AiMarkdownRenderer content={text} />
      {isStreaming && (
        <span
          className="inline-block w-2 h-4 ml-1 align-middle bg-[var(--sc-accent)] animate-pulse rounded-sm"
          aria-hidden="true"
        />
      )}
    </div>
  );
};
