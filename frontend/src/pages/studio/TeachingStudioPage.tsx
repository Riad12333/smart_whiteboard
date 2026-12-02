import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Stage, Layer, Line, Rect, Circle, RegularPolygon, Arrow, Text as KonvaText, Group, Image as KonvaImage } from "react-konva";
import type Konva from "konva";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileText,
  Focus,
  Grid,
  Hand,
  Highlighter,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Minimize2,
  MousePointer,
  Pen,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Settings,
  Shapes,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  Triangle,
  Type,
  Undo2,
  Video,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { VISION_SAFE_PALETTE } from "@vision/drawing.js";
import { viewportToCanvas } from "@vision/interaction.js";
import { Button, ConfirmDialog, IconButton, Input, Modal, StatusBadge, Tabs, Toast } from "@/components/ui/DesignSystem";
import { PdfViewerPanel } from "@/components/documents/PdfViewerPanel";
import { SpotlightOverlay } from "@/components/whiteboard/SpotlightOverlay";
import { CanvasObject, StudioPage, StudioTool } from "@/components/whiteboard/studioTypes";
import { useAppConfig } from "@/contexts/AppProviders";
import { AiService, CourseService, LibraryService, RecordingService } from "@/services/mock/services";
import { idbGetKV, idbSetKV } from "@/services/storage";
import { visionBridge, VisionMode, VisionSnapshot } from "@/services/visionBridge";

function rgbToHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

const PEN_COLORS = [
  { id: "BLACK", label: "Noir", hex: rgbToHex(VISION_SAFE_PALETTE.BLACK) },
  { id: "BLUE", label: "Bleu", hex: rgbToHex(VISION_SAFE_PALETTE.BLUE) },
  { id: "RED", label: "Rouge", hex: rgbToHex(VISION_SAFE_PALETTE.RED) },
  { id: "PURPLE", label: "Violet", hex: rgbToHex(VISION_SAFE_PALETTE.PURPLE) },
];

const DEFAULT_PAGES: StudioPage[] = [
  { id: "page-1", title: "Page 1 — Tableau principal", objects: [] },
];

/* Helper component for Konva Image loading */
const CanvasImageNode: React.FC<{
  obj: Extract<CanvasObject, { kind: "image" }>;
  draggable: boolean;
  onSelect: () => void;
  onDragEnd: (x: number, y: number) => void;
}> = ({ obj, draggable, onSelect, onDragEnd }) => {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    const el = new window.Image();
    el.crossOrigin = "anonymous";
    el.onload = () => setImg(el);
    el.src = obj.src;
  }, [obj.src]);

  if (!img) return null;
  return (
    <KonvaImage
      image={img}
      x={obj.x}
      y={obj.y}
      width={obj.width}
      height={obj.height}
      draggable={draggable && !obj.locked}
      onClick={onSelect}
      onTap={onSelect}
      onDragEnd={(e) => onDragEnd(e.target.x(), e.target.y())}
    />
  );
};

export const TeachingStudioPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { setAccent } = useAppConfig();

  const stageRef = useRef<Konva.Stage | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const fileImgInputRef = useRef<HTMLInputElement | null>(null);

  // Course & Document context
  const courses = CourseService.list();
  const docs = LibraryService.list();
  const activeCourse = courses.find((c) => c.id === searchParams.get("course")) ?? courses[0];
  const sessionTitle = searchParams.get("lesson") || "Séance interactive";

  // Pages & Undo/Redo stacks
  const [pages, setPages] = useState<StudioPage[]>(DEFAULT_PAGES);
  const [pageIdx, setPageIdx] = useState(0);
  const [undoStack, setUndoStack] = useState<CanvasObject[][]>([]);
  const [redoStack, setRedoStack] = useState<CanvasObject[][]>([]);
  const [saveState, setSaveState] = useState<"saved" | "saving">("saved");

  // Tools & Properties
  const [tool, setTool] = useState<StudioTool>("pen");
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0].hex);
  const [strokeWidth, setStrokeWidth] = useState<number>(5);
  const [showGrid, setShowGrid] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Stage Transform (Infinite Canvas)
  const [stageSize, setStageSize] = useState({ width: 960, height: 600 });
  const [stageScale, setStageScale] = useState(1);
  const [stagePos, setStagePos] = useState({ x: 0, y: 0 });
  const [isDrawing, setIsDrawing] = useState(false);

  // Panels & Modes
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [rightTab, setRightTab] = useState("pages");
  const [presentationMode, setPresentationMode] = useState(false);

  // Split View & PDF
  const [splitView, setSplitView] = useState(Boolean(searchParams.get("doc")));
  const [splitRatio, setSplitRatio] = useState<30 | 50 | 70>(50);
  const [activeDocId, setActiveDocId] = useState<string | null>(searchParams.get("doc") || docs[0]?.id || null);

  // Spotlight
  const [spotlightOn, setSpotlightOn] = useState(false);
  const [spotlightMagnifier, setSpotlightMagnifier] = useState(false);
  const [spotlightPos, setSpotlightPos] = useState({ x: 500, y: 350 });

  // Vision & Hand Drawing State
  const [vision, setVision] = useState<VisionSnapshot>(visionBridge.getSnapshot());
  const handPenDownRef = useRef(false);
  const prevPinchRef = useRef(false);

  // Modals & AI
  const [textModalOpen, setTextModalOpen] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [renamePageModal, setRenamePageModal] = useState(false);
  const [renamePageVal, setRenamePageVal] = useState("");
  const [deletePageConfirm, setDeletePageConfirm] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiReply, setAiReply] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Recording State (MediaRecorder on Konva canvas)
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recStartRef = useRef<number>(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  }, []);

  const currentPage = pages[pageIdx] ?? pages[0];
  const activeDoc = docs.find((d) => d.id === activeDocId) ?? null;

  // Load autosaved pages from IndexedDB
  useEffect(() => {
    idbGetKV<StudioPage[]>("studio_pages").then((saved) => {
      if (saved && saved.length > 0) setPages(saved);
    });
  }, []);

  // Autosave pages to IndexedDB
  useEffect(() => {
    setSaveState("saving");
    const timer = setTimeout(() => {
      idbSetKV("studio_pages", pages).then(() => setSaveState("saved"));
    }, 500);
    return () => clearTimeout(timer);
  }, [pages]);

  // Measure canvas wrapper size
  useEffect(() => {
    const updateSize = () => {
      if (!canvasWrapRef.current) return;
      const rect = canvasWrapRef.current.getBoundingClientRect();
      if (rect.width > 50 && rect.height > 50) {
        setStageSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    if (canvasWrapRef.current) ro.observe(canvasWrapRef.current);
    window.addEventListener("resize", updateSize);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateSize);
    };
  }, [leftOpen, rightOpen, splitView, splitRatio, presentationMode]);

  const commitObjects = useCallback(
    (nextObjects: CanvasObject[], pushHistory = true) => {
      if (pushHistory) {
        setUndoStack((prev) => [...prev.slice(-29), currentPage.objects]);
        setRedoStack([]);
      }
      setPages((prev) => prev.map((p, i) => (i === pageIdx ? { ...p, objects: nextObjects } : p)));
    },
    [currentPage.objects, pageIdx]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prevObjs = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, currentPage.objects]);
    setUndoStack((u) => u.slice(0, -1));
    setPages((prev) => prev.map((p, i) => (i === pageIdx ? { ...p, objects: prevObjs } : p)));
    showToast("Annulé");
  }, [undoStack, currentPage.objects, pageIdx, showToast]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const nextObjs = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, currentPage.objects]);
    setRedoStack((r) => r.slice(0, -1));
    setPages((prev) => prev.map((p, i) => (i === pageIdx ? { ...p, objects: nextObjs } : p)));
    showToast("Rétabli");
  }, [redoStack, currentPage.objects, pageIdx, showToast]);

  // Convert screen coordinates to Konva world coordinates
  const toWorldPoint = useCallback(
    (u: number, v: number) => ({
      x: (u - stagePos.x) / stageScale,
      y: (v - stagePos.y) / stageScale,
    }),
    [stagePos.x, stagePos.y, stageScale]
  );

  // Start / Continue / End freehand stroke
  const beginStrokeAt = useCallback(
    (wx: number, wy: number) => {
      const strokeTool = tool === "highlighter" ? "highlighter" : tool === "eraser" ? "eraser" : "pen";
      const obj: CanvasObject = {
        id: `obj-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        kind: "stroke",
        tool: strokeTool,
        points: [wx, wy],
        color: strokeTool === "eraser" ? "#FFFFFF" : penColor,
        strokeWidth: strokeTool === "highlighter" ? 22 : strokeTool === "eraser" ? 28 : strokeWidth,
        opacity: strokeTool === "highlighter" ? 0.35 : 1,
      };
      setUndoStack((prev) => [...prev.slice(-29), currentPage.objects]);
      setRedoStack([]);
      setPages((prev) =>
        prev.map((p, i) => (i === pageIdx ? { ...p, objects: [...p.objects, obj] } : p))
      );
      setIsDrawing(true);
    },
    [tool, penColor, strokeWidth, currentPage.objects, pageIdx]
  );

  const extendStrokeAt = useCallback(
    (wx: number, wy: number) => {
      setPages((prev) =>
        prev.map((p, i) => {
          if (i !== pageIdx || p.objects.length === 0) return p;
          const last = p.objects[p.objects.length - 1];
          if (last.kind !== "stroke") return p;
          const updated: CanvasObject = { ...last, points: [...last.points, wx, wy] };
          return { ...p, objects: [...p.objects.slice(0, -1), updated] };
        })
      );
    },
    [pageIdx]
  );

  // Subscribe to VisionBridge (Pinch drawing, Spotlight follow, Remote events)
  useEffect(() => {
    const unsubSnap = visionBridge.subscribe((snap) => {
      setVision(snap);

      if (snap.mode !== "MOUSE" && snap.pointer.detected) {
        setSpotlightPos({ x: snap.pointer.clientX, y: snap.pointer.clientY });

        // Pinch-to-draw on Konva canvas
        const container = canvasWrapRef.current;
        if (container && !snap.pointer.hoveredTarget) {
          const rect = container.getBoundingClientRect();
          const pos = viewportToCanvas(snap.pointer.clientX, snap.pointer.clientY, rect, rect.width, rect.height);
          const world = toWorldPoint(pos.u, pos.v);

          if (snap.pointer.pinching && !prevPinchRef.current && pos.insideCanvas) {
            beginStrokeAt(world.x, world.y);
          } else if ((snap.pointer.pinching || handPenDownRef.current) && pos.insideCanvas) {
            extendStrokeAt(world.x, world.y);
          } else if (!snap.pointer.pinching && prevPinchRef.current) {
            setIsDrawing(false);
          }
          prevPinchRef.current = snap.pointer.pinching;
        }
      }
    });

    const unsubRemote = visionBridge.onRemoteAction((event, snap) => {
      if (presentationMode) {
        if (event === "LEFT_CLICK") {
          setPageIdx((i) => Math.min(pages.length - 1, i + 1));
        } else if (event === "RIGHT_CLICK") {
          setPageIdx((i) => Math.max(0, i - 1));
        }
        return;
      }

      if (event === "LEFT_CLICK") {
        const container = canvasWrapRef.current;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        const cx = snap.pointer.detected ? snap.pointer.clientX : rect.left + rect.width / 2;
        const cy = snap.pointer.detected ? snap.pointer.clientY : rect.top + rect.height / 2;
        const pos = viewportToCanvas(cx, cy, rect, rect.width, rect.height);
        if (!pos.insideCanvas) return;

        if (!handPenDownRef.current) {
          handPenDownRef.current = true;
          const world = toWorldPoint(pos.u, pos.v);
          beginStrokeAt(world.x, world.y);
          showToast("Stylo posé (Télécommande)");
        } else {
          handPenDownRef.current = false;
          setIsDrawing(false);
          showToast("Stylo levé");
        }
      } else if (event === "RIGHT_CLICK") {
        if (handPenDownRef.current) {
          handPenDownRef.current = false;
          setIsDrawing(false);
          showToast("Stylo levé");
        } else {
          handleUndo();
        }
      }
    });

    return () => {
      unsubSnap();
      unsubRemote();
    };
  }, [beginStrokeAt, extendStrokeAt, handleUndo, pages.length, presentationMode, showToast, toWorldPoint]);

  // Mouse / Touch handlers on Konva Stage
  const handleStageMouseDown = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    const stage = e.target.getStage();
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    if (tool === "select") {
      if (e.target === stage) setSelectedId(null);
      return;
    }
    if (tool === "pan") return;

    const world = toWorldPoint(pointer.x, pointer.y);

    if (tool === "pen" || tool === "highlighter" || tool === "eraser") {
      beginStrokeAt(world.x, world.y);
    } else if (tool === "rect" || tool === "circle" || tool === "triangle" || tool === "line" || tool === "arrow") {
      const shape: CanvasObject = {
        id: `shp-${Date.now()}`,
        kind: "shape",
        shapeType: tool,
        x: world.x,
        y: world.y,
        width: 140,
        height: 90,
        stroke: penColor,
        strokeWidth: 3,
      };
      commitObjects([...currentPage.objects, shape]);
      setTool("select");
      setSelectedId(shape.id);
    } else if (tool === "sticky") {
      const sticky: CanvasObject = {
        id: `stk-${Date.now()}`,
        kind: "sticky",
        x: world.x,
        y: world.y,
        width: 180,
        height: 130,
        text: "Note de cours...",
        bgColor: "#FEF3C7",
      };
      commitObjects([...currentPage.objects, sticky]);
      setTool("select");
      setSelectedId(sticky.id);
    } else if (tool === "text") {
      setTextInput("");
      setTextModalOpen(true);
    }
  };

  const handleStageMouseMove = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    const stage = e.target.getStage();
    const pointer = stage?.getPointerPosition();
    if (!pointer) return;

    if (spotlightOn && vision.mode === "MOUSE") {
      const rect = canvasWrapRef.current?.getBoundingClientRect();
      if (rect) setSpotlightPos({ x: rect.left + pointer.x, y: rect.top + pointer.y });
    }

    if (!isDrawing) return;
    const world = toWorldPoint(pointer.x, pointer.y);
    extendStrokeAt(world.x, world.y);
  };

  const handleStageMouseUp = () => {
    if (isDrawing) setIsDrawing(false);
  };

  const insertImageToCanvas = (src: string) => {
    const imgObj: CanvasObject = {
      id: `img-${Date.now()}`,
      kind: "image",
      x: 100,
      y: 80,
      width: 320,
      height: 220,
      src,
    };
    commitObjects([...currentPage.objects, imgObj]);
    showToast("Image ajoutée au tableau");
  };

  const handleExportPng = () => {
    if (!stageRef.current) return;
    const uri = stageRef.current.toDataURL({ pixelRatio: 2 });
    const a = document.createElement("a");
    a.href = uri;
    a.download = `${currentPage.title.replace(/\s+/g, "_")}.png`;
    a.click();
    showToast("Export PNG téléchargé");
  };

  const toggleRecording = () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      showToast("Enregistrement sauvegardé");
      return;
    }
    const canvasEl = canvasWrapRef.current?.querySelector("canvas");
    if (!canvasEl || typeof MediaRecorder === "undefined") {
      showToast("MediaRecorder non supporté (voir Recording Studio)");
      return;
    }
    try {
      const stream = canvasEl.captureStream(30);
      const mr = new MediaRecorder(stream);
      recChunksRef.current = [];
      recStartRef.current = Date.now();
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        const durationSec = Math.max(1, Math.round((Date.now() - recStartRef.current) / 1000));
        const list = RecordingService.list();
        RecordingService.saveAll([
          {
            id: `rec-${Date.now()}`,
            title: `Capture Studio — ${currentPage.title}`,
            courseName: activeCourse?.name ?? "Cours",
            durationSec,
            createdAt: new Date().toISOString(),
            markers: [{ timeSec: 0, label: currentPage.title }],
            isSimulated: false,
          },
          ...list,
        ]);
      };
      mr.start(500);
      mediaRecorderRef.current = mr;
      setIsRecording(true);
      showToast("Enregistrement démarré (REC)");
    } catch {
      showToast("Impossible de démarrer MediaRecorder");
    }
  };

  const handleVisionModeChange = async (nextMode: VisionMode) => {
    const res = await visionBridge.setMode(nextMode);
    if (nextMode === "MARKER") setAccent("blue");
    else setAccent("emerald");
    showToast(res.message);
  };

  const runAiAction = async (action: string) => {
    setAiLoading(true);
    const reply = await AiService.generate(action, aiPrompt || currentPage.title, activeDoc?.name);
    setAiReply(reply);
    setAiLoading(false);
  };

  // Page management helpers (buttons only, no drag required)
  const addPage = () => {
    const next: StudioPage = { id: `page-${Date.now()}`, title: `Page ${pages.length + 1}`, objects: [] };
    setPages((p) => [...p, next]);
    setPageIdx(pages.length);
  };
  const duplicatePage = () => {
    const copy: StudioPage = {
      id: `page-${Date.now()}`,
      title: `${currentPage.title} (copie)`,
      objects: JSON.parse(JSON.stringify(currentPage.objects)),
    };
    const next = [...pages];
    next.splice(pageIdx + 1, 0, copy);
    setPages(next);
    setPageIdx(pageIdx + 1);
  };
  const movePage = (dir: -1 | 1) => {
    const target = pageIdx + dir;
    if (target < 0 || target >= pages.length) return;
    const next = [...pages];
    [next[pageIdx], next[target]] = [next[target], next[pageIdx]];
    setPages(next);
    setPageIdx(target);
  };

  const gridLines = useMemo(() => {
    if (!showGrid) return null;
    const lines: React.ReactNode[] = [];
    const step = 40;
    for (let x = -400; x <= 2000; x += step) {
      lines.push(<Line key={`gx-${x}`} points={[x, -400, x, 1400]} stroke="#CBD5E1" strokeWidth={0.6} opacity={0.45} />);
    }
    for (let y = -400; y <= 1400; y += step) {
      lines.push(<Line key={`gy-${y}`} points={[-400, y, 2000, y]} stroke="#CBD5E1" strokeWidth={0.6} opacity={0.45} />);
    }
    return lines;
  }, [showGrid]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--sc-bg)] text-[var(--sc-text)] overflow-hidden">
      {/* Topbar */}
      {!presentationMode && (
        <header className="bg-[var(--sc-surface)] border-b border-[var(--sc-border)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 z-30">
          <div className="flex items-center gap-2 sc-action-group">
            <Button variant="ghost" size="sm" onClick={() => navigate("/")} actionId="studio:back">
              <ArrowLeft className="w-4 h-4" />
              <span>Dashboard</span>
            </Button>
            <div className="hidden sm:block border-l border-[var(--sc-border)] pl-3">
              <div className="font-bold text-sm leading-tight">SMART CLASSROOM</div>
              <div className="text-xs text-[var(--sc-text-secondary)] truncate max-w-[220px]">
                {activeCourse?.name} — {sessionTitle}
              </div>
            </div>
            <StatusBadge tone={saveState === "saved" ? "ok" : "warning"}>
              <Save className="w-3.5 h-3.5" />
              {saveState === "saved" ? "Sauvegardé" : "Enregistrement..."}
            </StatusBadge>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sc-action-group">
            <IconButton label="Annuler" onClick={handleUndo} disabled={undoStack.length === 0} actionId="studio:undo">
              <Undo2 className="w-4 h-4" />
            </IconButton>
            <IconButton label="Rétablir" onClick={handleRedo} disabled={redoStack.length === 0} actionId="studio:redo">
              <Redo2 className="w-4 h-4" />
            </IconButton>
            <Button
              variant={splitView ? "primary" : "secondary"}
              size="sm"
              onClick={() => setSplitView(!splitView)}
              actionId="studio:splitview"
            >
              <Columns2 className="w-4 h-4" />
              <span>Vue partagée</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportPng} actionId="studio:export">
              <Download className="w-4 h-4" />
              <span>PNG</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setPresentationMode(true);
                document.documentElement.requestFullscreen?.().catch(() => {});
              }}
              actionId="studio:presentation"
            >
              <Maximize2 className="w-4 h-4" />
              <span>Présentation</span>
            </Button>
            <IconButton label="Réglages" onClick={() => navigate("/settings")} actionId="studio:settings">
              <Settings className="w-4 h-4" />
            </IconButton>
          </div>
        </header>
      )}

      {/* Presentation Mode Floating Exit Button */}
      {presentationMode && (
        <div className="fixed top-4 right-4 z-50 flex gap-2 sc-action-group">
          <Button variant="secondary" onClick={() => setPageIdx((i) => Math.max(0, i - 1))} actionId="pres:prev">
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <Button variant="secondary" onClick={() => setPageIdx((i) => Math.min(pages.length - 1, i + 1))} actionId="pres:next">
            <ChevronRight className="w-5 h-5" />
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setPresentationMode(false);
              if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
            }}
            actionId="pres:exit"
          >
            <Minimize2 className="w-5 h-5" /> Quitter Présentation
          </Button>
        </div>
      )}

      {/* Middle Workspace */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Left Retractable Toolbar */}
        {!presentationMode && (
          <aside className="bg-[var(--sc-surface)] border-r border-[var(--sc-border)] p-2 flex flex-col gap-1.5 overflow-y-auto z-20">
            <Button variant="ghost" size="sm" onClick={() => setLeftOpen(!leftOpen)} actionId="studio:toggle-left">
              {leftOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </Button>

            {leftOpen && (
              <>
                <div className="flex flex-col gap-1.5 sc-action-group">
                  {(
                    [
                      { id: "select", label: "Sélection", icon: <MousePointer className="w-4 h-4" /> },
                      { id: "pan", label: "Main", icon: <Hand className="w-4 h-4" /> },
                      { id: "pen", label: "Stylo", icon: <Pen className="w-4 h-4" /> },
                      { id: "highlighter", label: "Surligneur", icon: <Highlighter className="w-4 h-4" /> },
                      { id: "eraser", label: "Gomme", icon: <Eraser className="w-4 h-4" /> },
                      { id: "text", label: "Texte", icon: <Type className="w-4 h-4" /> },
                      { id: "rect", label: "Rectangle", icon: <Square className="w-4 h-4" /> },
                      { id: "circle", label: "Cercle", icon: <Shapes className="w-4 h-4" /> },
                      { id: "triangle", label: "Triangle", icon: <Triangle className="w-4 h-4" /> },
                      { id: "arrow", label: "Flèche", icon: <ArrowRight className="w-4 h-4" /> },
                      { id: "sticky", label: "Post-it", icon: <StickyNote className="w-4 h-4" /> },
                    ] as Array<{ id: StudioTool; label: string; icon: React.ReactNode }>
                  ).map((item) => (
                    <Button
                      key={item.id}
                      variant={tool === item.id ? "primary" : "ghost"}
                      size="sm"
                      className="justify-start"
                      onClick={() => setTool(item.id)}
                      actionId={`tool:${item.id}`}
                    >
                      {item.icon}
                      <span className="hidden md:inline">{item.label}</span>
                    </Button>
                  ))}

                  <input
                    ref={fileImgInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) insertImageToCanvas(URL.createObjectURL(f));
                    }}
                  />
                  <Button variant="ghost" size="sm" className="justify-start" onClick={() => fileImgInputRef.current?.click()} actionId="tool:image">
                    <ImageIcon className="w-4 h-4" />
                    <span className="hidden md:inline">Image</span>
                  </Button>
                </div>

                {/* Vision-Safe Color Swatches */}
                <div className="border-t border-[var(--sc-border)] pt-2 mt-1 flex flex-wrap gap-1.5 justify-center">
                  {PEN_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      data-hand-target=""
                      data-action={`color:${c.id}`}
                      aria-label={`Couleur ${c.label}`}
                      onClick={() => {
                        setPenColor(c.hex);
                        if (tool === "eraser" || tool === "select") setTool("pen");
                      }}
                      className={`w-8 h-8 rounded-full border-2 cursor-pointer ${
                        penColor === c.hex ? "border-[var(--sc-accent)] scale-110" : "border-transparent"
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>

                {/* Thickness */}
                <div className="flex gap-1 justify-center">
                  {[3, 6, 12].map((w) => (
                    <Button
                      key={w}
                      size="sm"
                      variant={strokeWidth === w ? "primary" : "secondary"}
                      onClick={() => setStrokeWidth(w)}
                      actionId={`width:${w}`}
                    >
                      {w}
                    </Button>
                  ))}
                </div>

                {/* Spotlight & Grid */}
                <div className="border-t border-[var(--sc-border)] pt-2 flex flex-col gap-1.5">
                  <Button
                    size="sm"
                    variant={spotlightOn ? "primary" : "secondary"}
                    onClick={() => setSpotlightOn(!spotlightOn)}
                    actionId="tool:spotlight"
                  >
                    <Focus className="w-4 h-4" />
                    <span className="hidden md:inline">Spotlight</span>
                  </Button>
                  {spotlightOn && (
                    <Button
                      size="sm"
                      variant={spotlightMagnifier ? "primary" : "secondary"}
                      onClick={() => setSpotlightMagnifier(!spotlightMagnifier)}
                    >
                      Loupe x2
                    </Button>
                  )}
                  <Button size="sm" variant={showGrid ? "primary" : "ghost"} onClick={() => setShowGrid(!showGrid)} actionId="tool:grid">
                    <Grid className="w-4 h-4" />
                    <span className="hidden md:inline">Grille</span>
                  </Button>
                  {selectedId && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        commitObjects(currentPage.objects.filter((o) => o.id !== selectedId));
                        setSelectedId(null);
                      }}
                    >
                      <Trash2 className="w-4 h-4" /> Suppr. objet
                    </Button>
                  )}
                </div>
              </>
            )}
          </aside>
        )}

        {/* Split View PDF Panel */}
        {splitView && !presentationMode && (
          <div style={{ width: `${splitRatio}%` }} className="h-full shrink-0 flex flex-col">
            <div className="bg-[var(--sc-bg)] px-2 py-1 border-b border-[var(--sc-border)] flex items-center gap-1.5">
              <span className="text-xs font-medium text-[var(--sc-text-meta)]">Séparateur :</span>
              {([30, 50, 70] as const).map((r) => (
                <Button key={r} size="sm" variant={splitRatio === r ? "primary" : "secondary"} onClick={() => setSplitRatio(r)}>
                  {r}%
                </Button>
              ))}
            </div>
            <div className="flex-1 min-h-0">
              <PdfViewerPanel doc={activeDoc} onExtractImageToCanvas={insertImageToCanvas} />
            </div>
          </div>
        )}

        {/* Konva Infinite Canvas */}
        <div ref={canvasWrapRef} className="flex-1 h-full relative bg-[#F8FAFC] overflow-hidden">
          <Stage
            ref={stageRef}
            width={stageSize.width}
            height={stageSize.height}
            scaleX={stageScale}
            scaleY={stageScale}
            x={stagePos.x}
            y={stagePos.y}
            draggable={tool === "pan"}
            onDragEnd={(e) => {
              if (tool === "pan") setStagePos({ x: e.target.x(), y: e.target.y() });
            }}
            onMouseDown={handleStageMouseDown}
            onMouseMove={handleStageMouseMove}
            onMouseUp={handleStageMouseUp}
            onTouchStart={handleStageMouseDown}
            onTouchMove={handleStageMouseMove}
            onTouchEnd={handleStageMouseUp}
          >
            <Layer>
              {gridLines}
              {currentPage.objects.map((obj) => {
                if (obj.kind === "stroke") {
                  return (
                    <Line
                      key={obj.id}
                      points={obj.points}
                      stroke={obj.color}
                      strokeWidth={obj.strokeWidth}
                      opacity={obj.opacity}
                      tension={0.4}
                      lineCap="round"
                      lineJoin="round"
                      globalCompositeOperation={obj.tool === "eraser" ? "destination-out" : "source-over"}
                      onClick={() => tool === "eraser" && commitObjects(currentPage.objects.filter((o) => o.id !== obj.id))}
                    />
                  );
                }
                if (obj.kind === "shape") {
                  const common = {
                    x: obj.x,
                    y: obj.y,
                    stroke: obj.stroke,
                    strokeWidth: obj.strokeWidth,
                    draggable: tool === "select" && !obj.locked,
                    onClick: () => setSelectedId(obj.id),
                    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) =>
                      commitObjects(
                        currentPage.objects.map((o) =>
                          o.id === obj.id ? { ...o, x: e.target.x(), y: e.target.y() } : o
                        ),
                        false
                      ),
                  };
                  if (obj.shapeType === "rect") return <Rect key={obj.id} {...common} width={obj.width} height={obj.height} />;
                  if (obj.shapeType === "circle") return <Circle key={obj.id} {...common} radius={obj.width / 2} />;
                  if (obj.shapeType === "triangle") return <RegularPolygon key={obj.id} {...common} sides={3} radius={obj.width / 2} />;
                  return <Arrow key={obj.id} {...common} points={[0, 0, obj.width, obj.height]} fill={obj.stroke} />;
                }
                if (obj.kind === "text") {
                  return (
                    <KonvaText
                      key={obj.id}
                      x={obj.x}
                      y={obj.y}
                      text={obj.text}
                      fontSize={obj.fontSize}
                      fontStyle={obj.fontStyle}
                      fill={obj.fill}
                      draggable={tool === "select"}
                      onClick={() => setSelectedId(obj.id)}
                    />
                  );
                }
                if (obj.kind === "sticky") {
                  return (
                    <Group
                      key={obj.id}
                      x={obj.x}
                      y={obj.y}
                      draggable={tool === "select"}
                      onClick={() => setSelectedId(obj.id)}
                    >
                      <Rect width={obj.width} height={obj.height} fill={obj.bgColor} cornerRadius={8} shadowBlur={6} shadowOpacity={0.15} />
                      <KonvaText text={obj.text} x={12} y={12} width={obj.width - 24} fontSize={16} fill="#0F172A" />
                    </Group>
                  );
                }
                if (obj.kind === "image") {
                  return (
                    <CanvasImageNode
                      key={obj.id}
                      obj={obj}
                      draggable={tool === "select"}
                      onSelect={() => setSelectedId(obj.id)}
                      onDragEnd={(nx, ny) =>
                        commitObjects(
                          currentPage.objects.map((o) => (o.id === obj.id ? { ...o, x: nx, y: ny } : o)),
                          false
                        )
                      }
                    />
                  );
                }
                return null;
              })}
            </Layer>
          </Stage>
        </div>

        {/* Right Retractable Sidebar (Pages, Documents, AI Assistant) */}
        {!presentationMode && (
          <aside className="bg-[var(--sc-surface)] border-l border-[var(--sc-border)] flex flex-col z-20">
            <div className="p-2 border-b border-[var(--sc-border)] flex items-center justify-between gap-2">
              <Button variant="ghost" size="sm" onClick={() => setRightOpen(!rightOpen)} actionId="studio:toggle-right">
                {rightOpen ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              </Button>
              {rightOpen && <span className="font-semibold text-sm pr-2">Panneau Studio</span>}
            </div>

            {rightOpen && (
              <div className="w-80 flex-1 flex flex-col min-h-0 p-3 space-y-3 overflow-y-auto">
                <Tabs
                  tabs={[
                    { id: "pages", label: "Pages", icon: <Layers className="w-4 h-4" /> },
                    { id: "docs", label: "Docs", icon: <FileText className="w-4 h-4" /> },
                    { id: "ai", label: "IA", icon: <Sparkles className="w-4 h-4" /> },
                  ]}
                  activeTab={rightTab}
                  onChange={setRightTab}
                />

                {rightTab === "pages" && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-1.5 sc-action-group">
                      <Button size="sm" variant="primary" onClick={addPage} actionId="pages:add">
                        <Plus className="w-4 h-4" /> Page
                      </Button>
                      <Button size="sm" variant="secondary" onClick={duplicatePage} aria-label="Dupliquer">
                        <Copy className="w-4 h-4" />
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => movePage(-1)} aria-label="Monter">
                        <ArrowUp className="w-4 h-4" />
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => movePage(1)} aria-label="Descendre">
                        <ArrowDown className="w-4 h-4" />
                      </Button>
                    </div>

                    <div className="space-y-2">
                      {pages.map((p, idx) => (
                        <div
                          key={p.id}
                          className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                            idx === pageIdx
                              ? "border-[var(--sc-accent)] bg-[var(--sc-accent-light)]"
                              : "border-[var(--sc-border)]"
                          }`}
                        >
                          <Button variant="ghost" size="sm" className="flex-1 justify-start" onClick={() => setPageIdx(idx)}>
                            <span className="truncate">{p.title}</span>
                          </Button>
                          {idx === pageIdx && (
                            <div className="flex gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setRenamePageVal(p.title);
                                  setRenamePageModal(true);
                                }}
                              >
                                Ren.
                              </Button>
                              {pages.length > 1 && (
                                <Button size="sm" variant="ghost" onClick={() => setDeletePageConfirm(true)}>
                                  <Trash2 className="w-4 h-4 text-[var(--sc-danger)]" />
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {rightTab === "docs" && (
                  <div className="space-y-2">
                    {docs.map((d) => (
                      <div key={d.id} className="p-2.5 rounded-lg border border-[var(--sc-border)] space-y-2">
                        <div className="font-medium text-sm truncate">{d.name}</div>
                        <Button
                          size="sm"
                          variant={activeDocId === d.id && splitView ? "primary" : "secondary"}
                          className="w-full"
                          onClick={() => {
                            setActiveDocId(d.id);
                            setSplitView(true);
                          }}
                        >
                          Ouvrir en vue partagée
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                {rightTab === "ai" && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold">Assistant Pédagogique</span>
                      <StatusBadge tone="simulation">Simulation</StatusBadge>
                    </div>
                    <Input placeholder="Question ou notion..." value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} />
                    <div className="flex flex-wrap gap-1.5">
                      {["Explain", "Summarize", "Generate Quiz", "Explain Equation"].map((act) => (
                        <Button key={act} size="sm" variant="secondary" onClick={() => runAiAction(act)}>
                          {act}
                        </Button>
                      ))}
                    </div>
                    {aiLoading && <p className="text-xs text-[var(--sc-text-meta)]">Génération en cours...</p>}
                    {aiReply && (
                      <div className="p-3 rounded-lg bg-[var(--sc-bg)] border border-[var(--sc-border)] text-xs whitespace-pre-wrap space-y-2">
                        <div>{aiReply}</div>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => {
                            commitObjects([
                              ...currentPage.objects,
                              {
                                id: `ai-${Date.now()}`,
                                kind: "sticky",
                                x: 140,
                                y: 120,
                                width: 320,
                                height: 180,
                                text: aiReply,
                                bgColor: "#D1FAE5",
                              },
                            ]);
                            showToast("Inséré dans le tableau");
                          }}
                        >
                          Insérer dans le Canvas
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Bottom Vision & System Status Bar */}
      {!presentationMode && (
        <footer className="bg-[var(--sc-surface)] border-t border-[var(--sc-border)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs z-30">
          {/* Zoom & Pages */}
          <div className="flex items-center gap-1.5 sc-action-group">
            <Button size="sm" variant="secondary" onClick={() => setStageScale((s) => Math.max(0.3, s - 0.15))} aria-label="Zoom -">
              <ZoomOut className="w-4 h-4" />
            </Button>
            <span className="font-semibold px-1.5">{Math.round(stageScale * 100)}%</span>
            <Button size="sm" variant="secondary" onClick={() => setStageScale((s) => Math.min(3, s + 0.15))} aria-label="Zoom +">
              <ZoomIn className="w-4 h-4" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setStageScale(1);
                setStagePos({ x: 0, y: 0 });
              }}
              aria-label="Réinitialiser la vue"
            >
              <RotateCcw className="w-4 h-4" />
            </Button>
            <span className="text-[var(--sc-text-meta)] ml-2">
              Page {pageIdx + 1}/{pages.length}
            </span>
          </div>

          {/* Read-only Vision Status & Mode Switcher */}
          <div className="flex flex-wrap items-center gap-2 sc-action-group">
            {(["HAND_ML", "MARKER", "MOUSE"] as VisionMode[]).map((m) => (
              <Button
                key={m}
                size="sm"
                variant={vision.mode === m ? "primary" : "secondary"}
                onClick={() => handleVisionModeChange(m)}
                actionId={`vision:mode:${m}`}
              >
                {m === "HAND_ML" ? "Main ML" : m === "MARKER" ? "Marqueur" : "Souris"}
              </Button>
            ))}

            <StatusBadge tone={vision.hasCamera ? "ok" : "neutral"}>
              {vision.fps} FPS • {vision.calibrated ? `Calib OK (${vision.calibrationErrorPx}px)` : "Calib Défaut"}
            </StatusBadge>
            {vision.lastRemoteEvent && <StatusBadge tone="neutral">Remote: {vision.lastRemoteEvent}</StatusBadge>}

            <a
              href="../index.html"
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1.5 rounded-lg border border-[var(--sc-border)] text-[var(--sc-text)] hover:bg-[var(--sc-bg)]"
            >
              Calibration (Legacy)
            </a>

            <Button size="sm" variant={isRecording ? "danger" : "secondary"} onClick={toggleRecording} actionId="studio:rec">
              <Video className="w-4 h-4" />
              <span>{isRecording ? "REC • Stop" : "Enregistrer"}</span>
            </Button>
          </div>
        </footer>
      )}

      {/* Spotlight Overlay */}
      <SpotlightOverlay active={spotlightOn} x={spotlightPos.x} y={spotlightPos.y} magnifier={spotlightMagnifier} />

      {/* Text Insert Modal */}
      <Modal open={textModalOpen} onClose={() => setTextModalOpen(false)} title="Ajouter un texte">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (textInput.trim()) {
              commitObjects([
                ...currentPage.objects,
                {
                  id: `txt-${Date.now()}`,
                  kind: "text",
                  x: 160,
                  y: 140,
                  text: textInput.trim(),
                  fontSize: 24,
                  fontStyle: "bold",
                  fill: penColor,
                },
              ]);
            }
            setTextModalOpen(false);
          }}
          className="space-y-4"
        >
          <Input label="Texte à afficher" value={textInput} onChange={(e) => setTextInput(e.target.value)} autoFocus />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setTextModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" variant="primary">
              Insérer
            </Button>
          </div>
        </form>
      </Modal>

      {/* Rename Page Modal */}
      <Modal open={renamePageModal} onClose={() => setRenamePageModal(false)} title="Renommer la page">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (renamePageVal.trim()) {
              setPages((prev) => prev.map((p, i) => (i === pageIdx ? { ...p, title: renamePageVal.trim() } : p)));
              setRenamePageModal(false);
            }
          }}
          className="space-y-4"
        >
          <Input label="Nom de la page" value={renamePageVal} onChange={(e) => setRenamePageVal(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRenamePageModal(false)}>
              Annuler
            </Button>
            <Button type="submit" variant="primary">
              Enregistrer
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deletePageConfirm}
        title="Supprimer cette page ?"
        message={`La page « ${currentPage.title} » et ses annotations seront supprimées.`}
        onCancel={() => setDeletePageConfirm(false)}
        onConfirm={() => {
          setPages((prev) => prev.filter((_, i) => i !== pageIdx));
          setPageIdx((i) => Math.max(0, i - 1));
          setDeletePageConfirm(false);
        }}
      />

      <Toast message={toast} />
    </div>
  );
};
