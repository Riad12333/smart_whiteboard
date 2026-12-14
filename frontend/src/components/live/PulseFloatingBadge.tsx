import React, { useRef, useState } from "react";
import { AlertTriangle, EyeOff, GripVertical } from "lucide-react";
import { useTeacherLive } from "@/components/live/TeacherLivePanel";

export const PulseFloatingBadge: React.FC<{
  visible: boolean;
  onHide: () => void;
}> = ({ visible, onHide }) => {
  const live = useTeacherLive();
  const [pos, setPos] = useState({ x: 24, y: 84 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  if (live.status !== "open" || !visible) return null;

  const { ok, half, lost, total } = live.pulseStats;
  const okPct = total > 0 ? Math.round((ok / total) * 100) : 0;
  const halfPct = total > 0 ? Math.round((half / total) * 100) : 0;
  const lostPct = total > 0 ? Math.round((lost / total) * 100) : 0;
  const highLost = total > 0 && lost / total > 0.3;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };
    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      setPos({
        x: Math.max(8, Math.min(window.innerWidth - 220, dragRef.current.origX + (ev.clientX - dragRef.current.startX))),
        y: Math.max(8, Math.min(window.innerHeight - 90, dragRef.current.origY + (ev.clientY - dragRef.current.startY))),
      });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <div
      onPointerDown={onPointerDown}
      style={{ left: pos.x, top: pos.y }}
      className="fixed z-30 w-[210px] rounded-2xl border border-[var(--sc-border)] bg-[var(--sc-surface)]/95 backdrop-blur shadow-lg px-3 py-2 text-xs text-[var(--sc-text)] select-none cursor-grab active:cursor-grabbing"
    >
      <div className="flex items-center gap-1.5 mb-1.5">
        <GripVertical className="w-3.5 h-3.5 text-[var(--sc-text-secondary)] shrink-0" />
        <span className="font-semibold flex-1 truncate">
          {total > 0 ? `${okPct} % compris` : "Compréhension : 0 vote"}
        </span>
        {highLost && (
          <span
            title="Plus de 30 % des élèves sont perdus"
            className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/20 text-amber-600 dark:text-amber-300 px-1.5 py-0.5 text-[10px] font-bold"
          >
            <AlertTriangle className="w-3 h-3" /> {lostPct}%
          </span>
        )}
        <button
          type="button"
          aria-label="Masquer la pastille pouls"
          onClick={onHide}
          className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
        >
          <EyeOff className="w-3.5 h-3.5 text-[var(--sc-text-secondary)]" />
        </button>
      </div>
      <div className="h-2 w-full rounded-full bg-[var(--sc-bg)] overflow-hidden flex">
        {total > 0 && (
          <>
            <div className="bg-emerald-500 h-full transition-all" style={{ width: `${okPct}%` }} />
            <div className="bg-amber-400 h-full transition-all" style={{ width: `${halfPct}%` }} />
            <div className="bg-rose-500 h-full transition-all" style={{ width: `${lostPct}%` }} />
          </>
        )}
      </div>
    </div>
  );
};

