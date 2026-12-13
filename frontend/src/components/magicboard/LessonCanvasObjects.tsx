import React, { useEffect, useRef, useState } from "react";
import { Maximize2, X } from "lucide-react";
import type { LessonToolObject } from "@/components/whiteboard/studioTypes";
import { LessonToolContent, LessonToolFrame } from "@/components/magicboard/LessonStudioPanel";

type CanvasPatch = Partial<Pick<LessonToolObject, "x" | "y" | "width" | "height">>;

export const LessonCanvasObjectView: React.FC<{
  object: LessonToolObject;
  scale: number;
  interactive: boolean;
  selected: boolean;
  onSelect: () => void;
  onUpdate: (id: string, patch: CanvasPatch) => void;
  onDelete: (id: string) => void;
  onFloat: (object: LessonToolObject) => void;
}> = ({ object, scale, interactive, selected, onSelect, onUpdate, onDelete, onFloat }) => {
  const [rect, setRect] = useState({ x: object.x, y: object.y, width: object.width, height: object.height });
  const gesture = useRef<{ kind: "move" | "resize"; clientX: number; clientY: number; rect: typeof rect } | null>(null);
  useEffect(() => setRect({ x: object.x, y: object.y, width: object.width, height: object.height }), [object.x, object.y, object.width, object.height]);

  const startGesture = (kind: "move" | "resize", event: React.PointerEvent<HTMLElement>) => {
    if (!interactive) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { kind, clientX: event.clientX, clientY: event.clientY, rect: { ...rect } };
  };
  const moveGesture = (event: React.PointerEvent<HTMLElement>) => {
    const active = gesture.current;
    if (!active) return;
    const dx = (event.clientX - active.clientX) / Math.max(scale, 0.01);
    const dy = (event.clientY - active.clientY) / Math.max(scale, 0.01);
    setRect(active.kind === "move"
      ? { ...active.rect, x: active.rect.x + dx, y: active.rect.y + dy }
      : { ...active.rect, width: Math.max(340, active.rect.width + dx), height: Math.max(260, active.rect.height + dy) });
  };
  const endGesture = () => {
    if (!gesture.current) return;
    gesture.current = null;
    onUpdate(object.id, rect);
  };

  return (
    <section
      data-lesson-canvas-object=""
      data-lesson-object-id={object.id}
      aria-label={object.block.title}
      onPointerDown={(event) => { if (interactive) { event.stopPropagation(); onSelect(); } }}
      onClick={(event) => { if (interactive) { event.stopPropagation(); onSelect(); } }}
      style={{ position: "absolute", left: rect.x, top: rect.y, width: rect.width, height: rect.height, pointerEvents: interactive ? "auto" : "none", zIndex: selected ? 12 : 8 }}
      className={`flex flex-col overflow-hidden rounded-2xl border bg-[var(--ml-surface)] shadow-xl ${selected ? "border-[var(--ml-primary)] ring-2 ring-[var(--ml-primary)]/25" : "border-[var(--ml-border)]"}`}
    >
      <header
        data-lesson-drag-handle=""
        // In drawing modes, let pointer input pass through the lesson panel,
        // while keeping its action buttons independently clickable.
        style={{ pointerEvents: interactive ? "auto" : "none" }}
        onPointerDown={(event) => startGesture("move", event)}
        onPointerMove={moveGesture}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
        className={`flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--ml-border)] bg-[var(--ml-bg)] px-3 ${interactive ? "cursor-grab active:cursor-grabbing" : ""}`}
      >
        <div className="min-w-0">
          <div className="truncate text-xs font-bold text-[var(--ml-text)]">{object.block.title}</div>
          <div className="text-[9px] text-[var(--ml-muted)]">{object.lessonTitle} · Outil interactif</div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" data-hand-target="" style={{ pointerEvents: "auto" }} title="Supprimer cet outil du tableau" aria-label="Supprimer cet outil du tableau" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onDelete(object.id); }} className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ml-muted)] hover:bg-red-500/10 hover:text-red-500"><X size={15}/></button>
          <button type="button" data-hand-target="" style={{ pointerEvents: "auto" }} title="Ouvrir dans une fenêtre flottante" aria-label="Ouvrir dans une fenêtre flottante" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onFloat(object); }} className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--ml-border)] text-[var(--ml-muted)] hover:text-[var(--ml-text)]"><Maximize2 size={13}/></button>
        </div>
      </header>
      <div data-lesson-scroll="" className="min-h-0 flex-1 overflow-auto p-3" onPointerDown={(e) => { if (interactive) e.stopPropagation(); }}>
        <LessonToolFrame block={object.block}><LessonToolContent block={object.block}/></LessonToolFrame>
      </div>
      {interactive && selected && <button type="button" aria-label="Redimensionner" onPointerDown={(event) => startGesture("resize", event)} onPointerMove={moveGesture} onPointerUp={endGesture} onPointerCancel={endGesture} className="absolute bottom-0 right-0 h-5 w-5 cursor-nwse-resize rounded-tl-lg border-l border-t border-[var(--ml-border)] bg-[var(--ml-primary)]/15" />}
    </section>
  );
};

export const FloatingLessonTool: React.FC<{ object: LessonToolObject; interactive: boolean; onClose: () => void }> = ({ object, interactive, onClose }) => {
  const [position, setPosition] = useState({ x: Math.max(24, window.innerWidth - 570), y: 120 });
  const drag = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);
  return (
    <section
      data-lesson-studio=""
      role="dialog"
      aria-label={`${object.block.title} — fenêtre flottante`}
      style={{ position: "fixed", left: position.x, top: position.y, width: 540, height: 560, minWidth: 360, minHeight: 300, maxWidth: "calc(100vw - 24px)", maxHeight: "calc(100vh - 24px)", resize: "both", overflow: "hidden", zIndex: 80, pointerEvents: interactive ? "auto" : "none" }}
      className="flex flex-col rounded-2xl border border-[var(--ml-border)] bg-[var(--ml-surface)] shadow-2xl"
    >
      <header
        onPointerDown={(event) => { if ((event.target as HTMLElement).closest("button")) return; event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: position.x, y: position.y, startX: event.clientX, startY: event.clientY }; }}
        onPointerMove={(event) => { if (!drag.current) return; setPosition({ x: Math.max(0, drag.current.x + event.clientX - drag.current.startX), y: Math.max(0, drag.current.y + event.clientY - drag.current.startY) }); }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        className={`flex h-11 shrink-0 items-center justify-between border-b border-[var(--ml-border)] bg-[var(--ml-bg)] px-3 ${interactive ? "cursor-grab active:cursor-grabbing" : ""}`}
      >
        <div className="min-w-0"><div className="truncate text-sm font-bold text-[var(--ml-text)]">{object.block.title}</div><div className="text-[10px] text-[var(--ml-muted)]">{object.lessonTitle} · Fenêtre flottante</div></div>
        <button type="button" data-hand-target="" onPointerDown={(e) => e.stopPropagation()} onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[var(--ml-border)]/50" aria-label="Fermer"><X size={16}/></button>
      </header>
      <div data-lesson-scroll="" className="min-h-0 flex-1 overflow-auto p-3"><LessonToolFrame block={object.block}><LessonToolContent block={object.block}/></LessonToolFrame></div>
    </section>
  );
};
