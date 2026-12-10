import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Circle,
  Eraser,
  Hand,
  Image as ImageIcon,
  Minus,
  MousePointer2,
  Palette,
  PenLine,
  Shapes,
  StickyNote,
  Triangle,
  Type,
  Upload,
  Wand2,
  Square as SquareIcon,
} from "lucide-react";
import { StudioTool } from "@/components/whiteboard/studioTypes";

export type RadialPanelId = "color" | "text" | "shape" | "draw" | "erase" | "media";

export interface RadialMenuProps {
  open: boolean;
  onClose: () => void;
  position?: { x: number; y: number } | null;
  onMovePosition?: (pos: { x: number; y: number }) => void;
  activeTool: StudioTool;
  onSelectTool: (tool: StudioTool) => void;
  penColor: string;
  onSelectColor: (hex: string) => void;
  recentColors: string[];
  strokeWidth: number;
  onChangeStrokeWidth: (w: number) => void;
  penDashed: boolean;
  onChangePenDashed: (dashed: boolean) => void;
  textFontFamily: string;
  onChangeTextFontFamily: (font: string) => void;
  textFontSize: number;
  onChangeTextFontSize: (size: number) => void;
  textBold: boolean;
  onToggleTextBold: () => void;
  textItalic: boolean;
  onToggleTextItalic: () => void;
  onTriggerImageUpload: () => void;
  onTriggerPdfUpload: () => void;
  onAddPostIt: () => void;
  onToast: (msg: string) => void;
  initialPanel?: RadialPanelId | null;
}

const DEFAULT_SWATCHES = [
  "#6d4df2",
  "#3b82f6",
  "#06b6d4",
  "#10b981",
  "#eab308",
  "#f97316",
  "#ef4444",
  "#ec4899",
  "#1b1f3b",
  "#ffffff",
];

const SECTORS: { id: RadialPanelId; label: string; icon: React.ReactNode }[] = [
  { id: "color", label: "Couleurs", icon: <Palette className="h-6 w-6" /> },
  { id: "text", label: "Texte", icon: <Type className="h-6 w-6" /> },
  { id: "shape", label: "Formes", icon: <Shapes className="h-6 w-6" /> },
  { id: "draw", label: "Dessin", icon: <PenLine className="h-6 w-6" /> },
  { id: "erase", label: "Gomme", icon: <Eraser className="h-6 w-6" /> },
  { id: "media", label: "Images", icon: <ImageIcon className="h-6 w-6" /> },
];

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return [f(5), f(3), f(1)];
}

function rgbArrayToHex(rgb: [number, number, number]): string {
  return "#" + rgb.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("");
}

function hexToRgbArray(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [109, 77, 242];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

export const RadialMenu: React.FC<RadialMenuProps> = ({
  open,
  onClose,
  position = null,
  onMovePosition,
  activeTool,
  onSelectTool,
  penColor,
  onSelectColor,
  recentColors,
  strokeWidth,
  onChangeStrokeWidth,
  penDashed,
  onChangePenDashed,
  textFontFamily,
  onChangeTextFontFamily,
  textFontSize,
  onChangeTextFontSize,
  textBold,
  onToggleTextBold,
  textItalic,
  onToggleTextItalic,
  onTriggerImageUpload,
  onTriggerPdfUpload,
  onAddPostIt,
  onToast,
  initialPanel = null,
}) => {
  const [activePanel, setActivePanel] = useState<RadialPanelId | null>(initialPanel);
  const [brightness, setBrightness] = useState<number>(1);
  const [baseRgb, setBaseRgb] = useState<[number, number, number]>(() => hexToRgbArray(penColor));
  const wheelRef = useRef<HTMLCanvasElement | null>(null);
  const draggingWheelRef = useRef(false);
  const [draggingMenu, setDraggingMenu] = useState(false);
  const dragStartRef = useRef<{ px: number; py: number; ox: number; oy: number; moved: boolean } | null>(null);
  const ignoreNextClickRef = useRef(false);

  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 720;
  const centerX = position ? Math.max(160, Math.min(vw - 160, position.x)) : vw / 2;
  const centerY = position ? Math.max(160, Math.min(vh - 160, position.y)) : vh / 2;
  const flipPanelLeft = centerX + 460 > vw;

  useEffect(() => {
    if (open) {
      setActivePanel(initialPanel);
    } else {
      setActivePanel(null);
    }
  }, [open, initialPanel]);

  // Draw the 150x150 HSV Color Wheel when the color panel is open
  useEffect(() => {
    if (!open || activePanel !== "color") return;
    const canvas = wheelRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const n = 150;
    const r = 75;
    const img = ctx.createImageData(n, n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dx = x - r;
        const dy = y - r;
        const d = Math.hypot(dx, dy);
        if (d > r) continue;
        const hue = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
        const [rr, gg, bb] = hsvToRgb(hue, d / r, 1);
        const idx = (y * n + x) * 4;
        img.data[idx] = rr;
        img.data[idx + 1] = gg;
        img.data[idx + 2] = bb;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [open, activePanel]);

  const pickWheelAt = (clientX: number, clientY: number) => {
    const canvas = wheelRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const px = Math.max(0, Math.min(149, Math.round(((clientX - rect.left) * 150) / rect.width)));
    const py = Math.max(0, Math.min(149, Math.round(((clientY - rect.top) * 150) / rect.height)));
    const data = ctx.getImageData(px, py, 1, 1).data;
    if (data[3] > 0) {
      const rgb: [number, number, number] = [data[0], data[1], data[2]];
      setBaseRgb(rgb);
      const shaded: [number, number, number] = [
        Math.round(rgb[0] * brightness),
        Math.round(rgb[1] * brightness),
        Math.round(rgb[2] * brightness),
      ];
      onSelectColor(rgbArrayToHex(shaded));
    }
  };

  const handleSectorClick = (id: RadialPanelId) => {
    if (id === "erase") {
      onSelectTool("eraser");
      onToast("Gomme activée");
      onClose();
      return;
    }
    setActivePanel(id);
    if (id === "text") {
      onSelectTool("text");
    } else if (id === "draw") {
      if (["eraser", "select", "pan", "text"].includes(activeTool)) {
        onSelectTool("pen");
      }
    }
  };

  const shapeItems: { id: StudioTool; label: string; icon: React.ReactNode }[] = [
    { id: "rect", label: "Rectangle", icon: <SquareIcon className="h-4 w-4" /> },
    { id: "circle", label: "Cercle", icon: <Circle className="h-4 w-4" /> },
    { id: "triangle", label: "Triangle", icon: <Triangle className="h-4 w-4" /> },
    { id: "line", label: "Ligne", icon: <Minus className="h-4 w-4 -rotate-45" /> },
    { id: "arrow", label: "Flèche", icon: <ArrowUpRight className="h-4 w-4" /> },
  ];

  return (
    <div
      id="rw"
      style={{
        left: `${centerX}px`,
        top: `${centerY}px`,
        transition: draggingMenu
          ? "opacity 200ms ease"
          : "left 260ms var(--ease-spring), top 260ms var(--ease-spring), opacity 200ms ease",
      }}
      className={`fixed z-[60] -ml-[150px] -mt-[150px] h-[300px] w-[300px] ${open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        }`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* SVG 6-sector Radial Ring */}
      <svg id="ring" viewBox="0 0 300 300" className="absolute inset-0 h-[300px] w-[300px] overflow-visible">
        <defs>
          <linearGradient id="ml-gw" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#8b6bff" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#4f9bff" stopOpacity="0.55" />
          </linearGradient>
        </defs>
        {SECTORS.map((sec, k) => {
          const a0 = ((-90 + k * 60 + 2) * Math.PI) / 180;
          const a1 = ((-90 + (k + 1) * 60 - 2) * Math.PI) / 180;
          const pt = (R: number, a: number) =>
            `${(150 + R * Math.cos(a)).toFixed(1)} ${(150 + R * Math.sin(a)).toFixed(1)}`;
          const d = `M${pt(142, a0)} A142 142 0 0 1 ${pt(142, a1)} L${pt(66, a1)} A66 66 0 0 0 ${pt(66, a0)}Z`;
          const isActive = activePanel === sec.id;
          return (
            <path
              key={sec.id}
              d={d}
              data-hand-target=""
              data-action={`radial-${sec.id}`}
              onClick={() => handleSectorClick(sec.id)}
              style={{
                transformOrigin: "150px 150px",
                transform: open ? "none" : "scale(0.3) rotate(-40deg)",
                opacity: open ? 1 : 0,
                transition: `transform 450ms var(--ease-spring) ${k * 45}ms, opacity 250ms ease ${k * 45}ms, fill 180ms ease`,
                filter: "drop-shadow(0 8px 14px rgba(109, 77, 242, 0.22))",
              }}
              className={`cursor-pointer stroke-[1.2] ${isActive ? "fill-[url(#ml-gw)]" : "fill-[var(--ml-glass)] hover:fill-[url(#ml-gw)]"
                }`}
              stroke="var(--ml-border)"
            >
              <title>{sec.label}</title>
            </path>
          );
        })}
      </svg>

      {/* Sector Icons */}
      <div className="pointer-events-none absolute inset-0">
        {SECTORS.map((sec, k) => {
          const a0 = ((-90 + k * 60 + 2) * Math.PI) / 180;
          const a1 = ((-90 + (k + 1) * 60 - 2) * Math.PI) / 180;
          const am = (a0 + a1) / 2;
          const left = 150 + 104 * Math.cos(am);
          const top = 150 + 104 * Math.sin(am);
          const isActive = activePanel === sec.id;
          return (
            <div
              key={sec.id}
              style={{
                left: `${left}px`,
                top: `${top}px`,
                opacity: open ? 1 : 0,
                transition: "opacity 280ms ease 200ms",
              }}
              className={`absolute -ml-[15px] -mt-[15px] flex h-[30px] w-[30px] items-center justify-center ${isActive ? "text-white" : "text-[var(--ml-primary)]"
                }`}
            >
              {sec.icon}
            </div>
          );
        })}
      </div>

      {/* Central 92px Magic Button (click to close, drag to move the 3D circle anywhere) */}
      <button
        type="button"
        data-hand-target=""
        data-action="radial-close"
        onPointerDown={(e) => {
          if (!onMovePosition) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          dragStartRef.current = {
            px: e.clientX,
            py: e.clientY,
            ox: centerX,
            oy: centerY,
            moved: false,
          };
          setDraggingMenu(true);
        }}
        onPointerMove={(e) => {
          const st = dragStartRef.current;
          if (!st || !onMovePosition) return;
          const dx = e.clientX - st.px;
          const dy = e.clientY - st.py;
          if (Math.hypot(dx, dy) > 6) st.moved = true;
          if (st.moved) {
            onMovePosition({
              x: Math.max(160, Math.min(vw - 160, st.ox + dx)),
              y: Math.max(160, Math.min(vh - 160, st.oy + dy)),
            });
          }
        }}
        onPointerUp={(e) => {
          const st = dragStartRef.current;
          dragStartRef.current = null;
          setDraggingMenu(false);
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          if (st?.moved) {
            ignoreNextClickRef.current = true;
          }
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (ignoreNextClickRef.current) {
            ignoreNextClickRef.current = false;
            return;
          }
          onClose();
        }}
        title="Glisser pour déplacer · Cliquer pour fermer"
        style={{
          transform: open ? (draggingMenu ? "scale(1.08)" : "scale(1)") : "scale(0)",
          transition: draggingMenu ? "none" : "transform 400ms var(--ease-spring)",
          background: "radial-gradient(circle at 35% 25%, #c7b8ff, #6d4df2 60%, #3b6cf5)",
          boxShadow: draggingMenu
            ? "0 18px 42px rgba(109, 77, 242, 0.72), inset 0 4px 10px rgba(255,255,255,0.5)"
            : "0 10px 30px rgba(109, 77, 242, 0.48)",
        }}
        className={`absolute left-[104px] top-[104px] flex h-[92px] w-[92px] items-center justify-center rounded-full text-white hover:scale-105 ${
          draggingMenu ? "cursor-grabbing" : "cursor-grab"
        }`}
      >
        <Wand2 className="h-8 w-8" />
      </button>

      {/* Contextual ToolPanel (272px floating panel to the right or left, or bottom sheet on <= 900px) */}
      {open && activePanel && activePanel !== "erase" && (
        <div
          className={`ml-glass ml-animate-pop fixed bottom-3 left-3 right-3 z-[65] flex flex-col gap-3 rounded-[22px] p-4 md:absolute md:bottom-auto md:-top-[10px] md:w-[272px] ${flipPanelLeft ? "md:left-auto md:right-[316px]" : "md:left-[316px] md:right-auto"
            }`}
        >
          {activePanel === "color" && (
            <>
              <h4 className="m-0 flex items-center gap-2 text-sm font-bold text-[var(--ml-primary)]">
                <Palette className="h-4 w-4" /> Couleurs
              </h4>
              <div className="flex flex-wrap gap-2">
                {DEFAULT_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    data-hand-target=""
                    data-action={`color-${c}`}
                    onClick={() => {
                      setBaseRgb(hexToRgbArray(c));
                      setBrightness(1);
                      onSelectColor(c);
                    }}
                    style={{ backgroundColor: c }}
                    className={`h-7 w-7 cursor-pointer rounded-full border-2 border-[var(--ml-surface)] shadow-[0_0_0_1px_var(--ml-border)] transition hover:scale-110 ${penColor.toLowerCase() === c.toLowerCase() ? "ring-2 ring-[var(--ml-primary)] ring-offset-1" : ""
                      }`}
                    title={c}
                  />
                ))}
              </div>
              <canvas data-hand-target=""
                ref={wheelRef}
                width={150}
                height={150}
                onPointerDown={(e) => {
                  draggingWheelRef.current = true;
                  pickWheelAt(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (draggingWheelRef.current) pickWheelAt(e.clientX, e.clientY);
                }}
                onPointerUp={() => {
                  draggingWheelRef.current = false;
                }}
                onPointerLeave={() => {
                  draggingWheelRef.current = false;
                }}
                className="h-[150px] w-[150px] cursor-crosshair self-center rounded-full shadow-[0_8px_24px_rgba(109,77,242,0.22)]"
              />
              <label className="flex flex-col gap-1 text-xs text-[var(--ml-muted)]">
                Luminosité ({Math.round(brightness * 100)}%)
                <input data-hand-target=""
                  type="range"
                  min={20}
                  max={100}
                  value={Math.round(brightness * 100)}
                  onChange={(e) => {
                    const b = Number(e.target.value) / 100;
                    setBrightness(b);
                    onSelectColor(
                      rgbArrayToHex([
                        Math.round(baseRgb[0] * b),
                        Math.round(baseRgb[1] * b),
                        Math.round(baseRgb[2] * b),
                      ])
                    );
                  }}
                  className="accent-[var(--ml-primary)]"
                />
              </label>
              {recentColors.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-[var(--ml-muted)]">Récentes :</span>
                  {recentColors.map((c) => (
                    <button data-hand-target=""
                      key={c}
                      type="button"
                      onClick={() => onSelectColor(c)}
                      style={{ backgroundColor: c }}
                      className="h-5 w-5 cursor-pointer rounded-full border border-[var(--ml-surface)] shadow-[0_0_0_1px_var(--ml-border)]"
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {activePanel === "text" && (
            <>
              <h4 className="m-0 flex items-center gap-2 text-sm font-bold text-[var(--ml-primary)]">
                <Type className="h-4 w-4" /> Typographie
              </h4>
              <select data-hand-target=""
                value={textFontFamily}
                onChange={(e) => onChangeTextFontFamily(e.target.value)}
                className="h-9 rounded-xl border border-[var(--ml-border)] bg-[var(--ml-surface)] px-2 text-xs text-[var(--ml-text)]"
              >
                <option value="Inter, sans-serif">Inter</option>
                <option value="Georgia, serif">Georgia</option>
                <option value="Courier New, monospace">Courier New</option>
                <option value="Trebuchet MS, sans-serif">Trebuchet MS</option>
                <option value="Patrick Hand, cursive">Patrick Hand</option>
              </select>
              <div className="flex flex-wrap gap-1.5">
                {[14, 18, 24, 32].map((sz) => (
                  <button data-hand-target=""
                    key={sz}
                    type="button"
                    onClick={() => onChangeTextFontSize(sz)}
                    className={`h-9 min-w-[38px] cursor-pointer rounded-xl border px-2.5 text-xs font-semibold ${textFontSize === sz
                        ? "ml-gradient-bg border-transparent"
                        : "border-[var(--ml-border)] bg-[var(--ml-surface)] text-[var(--ml-text)]"
                      }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button data-hand-target=""
                  type="button"
                  onClick={onToggleTextBold}
                  className={`h-9 min-w-[38px] cursor-pointer rounded-xl border px-3 text-xs font-bold ${textBold
                      ? "ml-gradient-bg border-transparent"
                      : "border-[var(--ml-border)] bg-[var(--ml-surface)] text-[var(--ml-text)]"
                    }`}
                >
                  B
                </button>
                <button data-hand-target=""
                  type="button"
                  onClick={onToggleTextItalic}
                  className={`h-9 min-w-[38px] cursor-pointer rounded-xl border px-3 text-xs italic ${textItalic
                      ? "ml-gradient-bg border-transparent"
                      : "border-[var(--ml-border)] bg-[var(--ml-surface)] text-[var(--ml-text)]"
                    }`}
                >
                  I
                </button>
                <button data-hand-target=""
                  type="button"
                  onClick={() => {
                    onAddPostIt();
                    onClose();
                  }}
                  className="flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--ml-border)] bg-[var(--ml-surface)] px-3 text-xs font-semibold text-[var(--ml-text)] hover:border-[var(--ml-primary)]"
                >
                  <StickyNote className="h-3.5 w-3.5 text-amber-500" /> Post-it
                </button>
              </div>
              <p className="m-0 text-xs text-[var(--ml-muted)]">Cliquez sur le tableau pour écrire.</p>
            </>
          )}

          {activePanel === "shape" && (
            <>
              <h4 className="m-0 flex items-center gap-2 text-sm font-bold text-[var(--ml-primary)]">
                <Shapes className="h-4 w-4" /> Formes
              </h4>
              <div className="grid grid-cols-3 gap-2">
                {shapeItems.map((sh) => (
                  <button
                    key={sh.id}
                    type="button"
                    data-hand-target=""
                    data-action={`shape-${sh.id}`}
                    onClick={() => {
                      onSelectTool(sh.id);
                      onToast(`Forme : ${sh.label}`);
                      onClose();
                    }}
                    className={`flex h-10 cursor-pointer items-center justify-center gap-1 rounded-xl border text-xs font-semibold ${activeTool === sh.id
                        ? "ml-gradient-bg border-transparent"
                        : "border-[var(--ml-border)] bg-[var(--ml-surface)] text-[var(--ml-text)] hover:border-[var(--ml-primary)]"
                      }`}
                    title={sh.label}
                  >
                    {sh.icon}
                  </button>
                ))}
              </div>
              <p className="m-0 text-xs text-[var(--ml-muted)]">Glissez sur le tableau pour tracer la forme.</p>
            </>
          )}

          {activePanel === "draw" && (
            <>
              <h4 className="m-0 flex items-center gap-2 text-sm font-bold text-[var(--ml-primary)]">
                <PenLine className="h-4 w-4" /> Dessin & Outils
              </h4>
              <div className="flex flex-wrap gap-1.5">
                <button data-hand-target=""
                  type="button"
                  onClick={() => {
                    onSelectTool("pen");
                    onChangeStrokeWidth(5);
                  }}
                  className={`h-9 cursor-pointer rounded-xl border px-3 text-xs font-semibold ${activeTool === "pen" && strokeWidth <= 8
                      ? "ml-gradient-bg border-transparent"
                      : "border-[var(--ml-border)] bg-[var(--ml-surface)]"
                    }`}
                >
                  Crayon
                </button>
                <button data-hand-target=""
                  type="button"
                  onClick={() => {
                    onSelectTool("highlighter");
                    onChangeStrokeWidth(18);
                  }}
                  className={`h-9 cursor-pointer rounded-xl border px-3 text-xs font-semibold ${activeTool === "highlighter"
                      ? "ml-gradient-bg border-transparent"
                      : "border-[var(--ml-border)] bg-[var(--ml-surface)]"
                    }`}
                >
                  Surligneur
                </button>
                <button data-hand-target=""
                  type="button"
                  onClick={() => {
                    onSelectTool("pen");
                    onChangeStrokeWidth(2);
                  }}
                  className={`h-9 cursor-pointer rounded-xl border px-3 text-xs font-semibold ${activeTool === "pen" && strokeWidth <= 3
                      ? "ml-gradient-bg border-transparent"
                      : "border-[var(--ml-border)] bg-[var(--ml-surface)]"
                    }`}
                >
                  Fin
                </button>
              </div>
              <div className="flex flex-col gap-2 text-xs text-[var(--ml-muted)]">
                <span>Épaisseur du trait</span>
                <div className="flex items-center gap-2">
                  <button data-hand-target="" type="button" aria-label="Diminuer l'épaisseur"
                    onClick={() => onChangeStrokeWidth(Math.max(1, strokeWidth - 1))}
                    className="h-9 w-10 rounded-lg border border-[var(--ml-border)] bg-[var(--ml-surface)] text-lg font-bold text-[var(--ml-text)]">−</button>
                  <div className="flex h-9 flex-1 items-center justify-center rounded-lg border border-[var(--ml-border)] bg-[var(--ml-surface)]">
                    <span className="rounded-full bg-[var(--ml-text)]" style={{ width: Math.max(5, Math.min(30, strokeWidth)), height: Math.max(2, Math.min(12, strokeWidth / 2)) }} />
                  </div>
                  <button data-hand-target="" type="button" aria-label="Augmenter l'épaisseur"
                    onClick={() => onChangeStrokeWidth(Math.min(40, strokeWidth + 1))}
                    className="h-9 w-10 rounded-lg border border-[var(--ml-border)] bg-[var(--ml-surface)] text-lg font-bold text-[var(--ml-text)]">+</button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button data-hand-target=""
                  type="button"
                  onClick={() => onChangePenDashed(!penDashed)}
                  className={`h-8 cursor-pointer rounded-xl border px-2.5 text-xs font-semibold ${penDashed ? "ml-gradient-bg border-transparent" : "border-[var(--ml-border)] bg-[var(--ml-surface)]"
                    }`}
                >
                  {penDashed ? "Pointillé" : "Trait plein"}
                </button>
                <button data-hand-target=""
                  type="button"
                  onClick={() => {
                    onSelectTool("select");
                    onClose();
                  }}
                  className={`flex h-8 cursor-pointer items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold ${activeTool === "select" ? "ml-gradient-bg border-transparent" : "border-[var(--ml-border)] bg-[var(--ml-surface)]"
                    }`}
                >
                  <MousePointer2 className="h-3.5 w-3.5" /> Sélection
                </button>
                <button data-hand-target=""
                  type="button"
                  onClick={() => {
                    onSelectTool("pan");
                    onClose();
                  }}
                  className={`flex h-8 cursor-pointer items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold ${activeTool === "pan" ? "ml-gradient-bg border-transparent" : "border-[var(--ml-border)] bg-[var(--ml-surface)]"
                    }`}
                >
                  <Hand className="h-3.5 w-3.5" /> Déplacer
                </button>
              </div>
            </>
          )}

          {activePanel === "media" && (
            <>
              <h4 className="m-0 flex items-center gap-2 text-sm font-bold text-[var(--ml-primary)]">
                <ImageIcon className="h-4 w-4" /> Images & Médias
              </h4>
              <p className="m-0 text-xs text-[var(--ml-muted)]">
                Importez une image ou un PDF. Pour une image, vous pouvez aussi la glisser-déposer directement sur le tableau.
              </p>
              <button data-hand-target=""
                type="button"
                onClick={(e) => {
                  // Browsers only allow the native file picker from a trusted
                  // user gesture. Hand-pinches are synthetic DOM clicks.
                  if (!e.nativeEvent.isTrusted) {
                    onToast("Le navigateur exige un clic souris pour ouvrir les fichiers. Vous pouvez aussi glisser-déposer une image directement sur le tableau.");
                    return;
                  }
                  onTriggerImageUpload();
                  onClose();
                }}
                className="ml-gradient-bg flex h-10 cursor-pointer items-center justify-center gap-2 rounded-[14px] px-4 text-xs font-semibold"
              >
                <Upload className="h-4 w-4" /> Importer une image
              </button>
              <button data-hand-target=""
                type="button"
                onClick={() => {
                  onTriggerPdfUpload();
                  onClose();
                }}
                className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-[var(--ml-border)] bg-[var(--ml-surface)] px-4 text-xs font-semibold text-[var(--ml-text)] hover:border-[var(--ml-primary)]"
              >
                <Upload className="h-4 w-4 text-[var(--ml-primary)]" /> Importer un PDF
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};