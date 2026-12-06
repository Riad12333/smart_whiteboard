import React from "react";
import { Check, Hand, MessageCircleQuestion, X } from "lucide-react";
import { Button } from "@/components/ui/DesignSystem";
import { liveTeacher } from "@/services/liveClass";
import { useTeacherLive } from "@/components/live/TeacherLivePanel";

// Always-visible inbox on the teacher board: shows students' unanswered
// questions and raise-hand requests as soon as they arrive, so the teacher
// does not have to open the "Direct" panel to see them.

const MAX_VISIBLE_QUESTIONS = 3;

export const LiveInbox: React.FC = () => {
  const live = useTeacherLive();
  if (live.status !== "open") return null;

  const requests = live.students.filter((s) => s.handRaised);
  const openQuestions = live.questions.filter((q) => !q.answered);
  // Newest first; older ones are still listed in the "Direct" panel.
  const shown = openQuestions.slice(-MAX_VISIBLE_QUESTIONS).reverse();
  const hidden = openQuestions.length - shown.length;
  if (requests.length === 0 && shown.length === 0) return null;

  const card =
    "rounded-2xl border border-[var(--sc-border)] bg-[var(--sc-surface)] shadow-lg p-3 space-y-2 text-[var(--sc-text)]";

  return (
    <div className="fixed top-4 right-4 z-40 w-[320px] space-y-2">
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
    </div>
  );
};
