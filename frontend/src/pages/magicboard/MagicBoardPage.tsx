import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Stage, Layer, Line, Rect, Circle, RegularPolygon, Arrow, Text as KonvaText, Group, Image as KonvaImage } from "react-konva";
import type Konva from "konva";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Camera,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Dices,
  Download,
  Eraser,
  FileText,
  Focus,
  FolderOpen,
  GraduationCap,
  Grid,
  Hand,
  Highlighter,
  Image as ImageIcon,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Moon,
  MousePointer,
  PanelRightClose,
  PanelRightOpen,
  Pen,
  Plus,
  QrCode,
  Redo2,
  RotateCcw,
  Save,
  Settings,
  Shapes,
  Sparkles,
  Square,
  StickyNote,
  Sun,
  Timer as TimerIcon,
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
import { RICH_DEFAULT_PAGES } from "@/components/magicboard/RichDefaultLesson";
import {
  AttendanceFloatingPanel,
  CameraStatusFloatingPanel,
  LibraryFloatingPanel,
  PickerFloatingPanel,
  RecordingTimerFloatingPanel,
} from "@/components/magicboard/FloatingModules";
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

export const MagicBoardPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { resolvedTheme, setTheme, density, setDensity, setAccent } = useAppConfig();

  const stageRef = useRef<Konva.Stage | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const fileImgInputRef = useRef<HTMLInputElement | null>(null);

  const courses = CourseService.list();
  const docs = LibraryService.list();
  const activeCourse = courses.find((c) => c.id === searchParams.get("course")) ?? courses[0];

  // Pages & Undo/Redo
  const [pages, setPages] = useState<StudioPage[]>(RICH_DEFAULT_PAGES);
  const [pageIdx, setPageIdx] = useState(0);
  const [undoStack, setUndoStack] = useState<CanvasObject[][]>([]);
  const [redoStack, setRedoStack] = useState<CanvasObject[][]>([]);
  const [saveState, setSaveState] = useState<"saved" | "saving">("saved");

  // Tools & Transform
  const [tool, setTool] = useState<StudioTool>("pen");
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0].hex);
  const [strokeWidth, setStrokeWidth] = useState<number>(5);
  const [showGrid, setShowGrid] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stageSize, setStageSize] = useState({ width: 960, height: 580 });
  const [stageScale, setStageScale] = useState(1);
  const [stagePos, setStagePos] = useState({ x: 0, y: 0 });
  const [isDrawing, setIsDrawing] = useState(false);

  // Panels & Floating Modules Visibility
  const [rightOpen, setRightOpen] = useState(true);
  const [rightTab, setRightTab] = useState("pages");
  const [presentationMode, setPresentationMode] = useState(false);
  const [overviewMode, setOverviewMode] = useState(false);

  const [openLibrary, setOpenLibrary] = useState(false);
  const [openAttendance, setOpenAttendance] = useState(false);
  const [openPicker, setOpenPicker] = useState(false);
  const [openRecTimer, setOpenRecTimer] = useState<"rec" | "timer" | null>(null);
  const [openCameraPanel, setOpenCameraPanel] = useState(false);

  // Split View PDF
  const [splitView, setSplitView] = useState(Boolean(searchParams.get("doc")));
  const [splitRatio, setSplitRatio] = useState<30 | 50 | 70>(45 as any);
  const [activeDocId, setActiveDocId] = useState<string | null>(searchParams.get("doc") || docs[0]?.id || null);

  // Spotlight
  const [spotlightOn, setSpotlightOn] = useState(false);
  const [spotlightMagnifier, setSpotlightMagnifier] = useState(false);
  const [spotlightPos, setSpotlightPos] = useState({ x: 520, y: 360 });

  // Vision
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
  const [aiReply, setAiReply] = useState<string | null>(
    "L'homographie est une transformation projective 3×3 permettant de relier deux plans (caméra ↔ tableau) en conservant les alignements."
  );
  const [aiLoading, setAiLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Recording
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  }, []);

  const toggleOverview = () => {
    const next = !overviewMode;
    setOverviewMode(next);
    setOpenLibrary(next);
    setOpenAttendance(next);
    setOpenPicker(next);
    setOpenRecTimer(next ? "rec" : null);
    setOpenCameraPanel(next);
    if (next) {
      setRightOpen(true);
      setRightTab("ai");
    }
  };

  const currentPage = pages[pageIdx] ?? pages[0];
  const activeDoc = docs.find((d) => d.id === activeDocId) ?? null;

  useEffect(() => {
    idbGetKV<StudioPage[]>("magic_board_pages_v1").then((saved) => {
      if (saved && saved.length > 0) setPages(saved);
    });
  }, []);

  useEffect(() => {
    setSaveState("saving");
    const timer = setTimeout(() => {
      idbSetKV("magic_board_pages_v1", pages).then(() => setSaveState("saved"));
    }, 500);
    return () => clearTimeout(timer);
  }, [pages]);

  useEffect(() => {
    if (!isRecording) return;
    const id = setInterval(() => setRecSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [isRecording]);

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
  }, [rightOpen, splitView, splitRatio, presentationMode, overviewMode]);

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

  const toWorldPoint = useCallback(
    (u: number, v: number) => ({
      x: (u - stagePos.x) / stageScale,
      y: (v - stagePos.y) / stageScale,
    }),
    [stagePos.x, stagePos.y, stageScale]
  );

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

  // VisionBridge integration (Pinch, Spotlight, Remote LEFT_CLICK / RIGHT_CLICK)
  useEffect(() => {
    const unsubSnap = visionBridge.subscribe((snap) => {
      setVision(snap);
      if (snap.mode !== "MOUSE" && snap.pointer.detected) {
        setSpotlightPos({ x: snap.pointer.clientX, y: snap.pointer.clientY });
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
        if (event === "LEFT_CLICK") setPageIdx((i) => Math.min(pages.length - 1, i + 1));
        else if (event === "RIGHT_CLICK") setPageIdx((i) => Math.max(0, i - 1));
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

  const handleStageMouseDown = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    const stage = e.target.getStage();
    const pointer = stage?.getPointerPosition();
    if (!stage || !pointer) return;
    if (tool === "select") {
      if (e.target === stage) setSelectedId(null);
      return;
    }
    if (tool === "pan") return;

    const world = toWorldPoint(pointer.x, pointer.y);
    if (tool === "pen" || tool === "highlighter" || tool === "eraser") {
      beginStrokeAt(world.x, world.y);
    } else if (tool === "rect" || tool === "circle" || tool === "triangle" || tool === "arrow") {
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
        width: 210,
        height: 140,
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
    const pointer = e.target.getStage()?.getPointerPosition();
    if (!pointer) return;
    if (spotlightOn && vision.mode === "MOUSE") {
      const rect = canvasWrapRef.current?.getBoundingClientRect();
      if (rect) setSpotlightPos({ x: rect.left + pointer.x, y: rect.top + pointer.y });
    }
    if (!isDrawing) return;
    const world = toWorldPoint(pointer.x, pointer.y);
    extendStrokeAt(world.x, world.y);
  };

  const insertImageToCanvas = (src: string) => {
    commitObjects([
      ...currentPage.objects,
      { id: `img-${Date.now()}`, kind: "image", x: 100, y: 80, width: 320, height: 220, src },
    ]);
    showToast("Image ajoutée au tableau");
  };

  const toggleRecording = () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      showToast("Enregistrement sauvegardé");
      return;
    }
    const canvasEl = canvasWrapRef.current?.querySelector("canvas");
    setRecSeconds(0);
    if (!canvasEl || typeof MediaRecorder === "undefined") {
      setIsRecording(true);
      showToast("Capture démarrée (Simulation)");
      return;
    }
    try {
      const stream = canvasEl.captureStream(30);
      const mr = new MediaRecorder(stream);
      mr.onstop = () => {
        const list = RecordingService.list();
        RecordingService.saveAll([
          {
            id: `rec-${Date.now()}`,
            title: `Capture — ${currentPage.title}`,
            courseName: activeCourse?.name ?? "Cours",
            durationSec: Math.max(1, recSeconds),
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
      setIsRecording(true);
      showToast("Capture démarrée (Simulation)");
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

  const gridLines = useMemo(() => {
    if (!showGrid) return null;
    const dots: React.ReactNode[] = [];
    for (let x = 0; x <= 1600; x += 36) {
      for (let y = 0; y <= 1000; y += 36) {
        dots.push(<Circle key={`d-${x}-${y}`} x={x} y={y} radius={1.2} fill="#CBD5E1" />);
      }
    }
    return dots;
  }, [showGrid]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#E8EEF5] dark:bg-[#070C16] text-[var(--sc-text)] overflow-hidden p-2 md:p-3 gap-2.5">
      {/* ==================== TOP FLOATING NAVY BAR ==================== */}
      {!presentationMode && (
        <header className="bg-[#0F1F38] text-white rounded-2xl px-4 py-2 flex flex-wrap items-center justify-between gap-3 shadow-lg z-30 shrink-0">
          <div className="flex items-center gap-3 sc-action-group">
            <div className="flex items-center gap-2 pr-2">
              <div className="w-9 h-9 rounded-xl bg-[#059669] flex items-center justify-center">
                <GraduationCap className="w-5 h-5 text-white" />
              </div>
              <span className="font-bold tracking-tight text-base hidden sm:inline">SMART CLASSROOM</span>
            </div>

            <div className="flex items-center gap-1.5 sc-action-group">
              <Button
                size="sm"
                variant={!overviewMode && !openLibrary ? "primary" : "ghost"}
                className="!text-white hover:!bg-white/10"
                onClick={() => {
                  setOverviewMode(false);
                  setOpenLibrary(false);
                }}
                actionId="top:tableau"
              >
                <LayoutGrid className="w-4 h-4" />
                <span>Tableau</span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="!text-white hover:!bg-white/10"
                onClick={() => navigate("/courses")}
                actionId="top:cours"
              >
                <BookOpen className="w-4 h-4" />
                <span>Cours</span>
              </Button>
              <Button
                size="sm"
                variant={openLibrary ? "primary" : "ghost"}
                className="!text-white hover:!bg-white/10"
                onClick={() => setOpenLibrary(!openLibrary)}
                actionId="top:documents"
              >
                <FolderOpen className="w-4 h-4" />
                <span>Documents</span>
              </Button>
              <Button
                size="sm"
                variant={overviewMode ? "primary" : "ghost"}
                className="!text-white hover:!bg-white/10"
                onClick={toggleOverview}
                actionId="top:overview"
              >
                <Sparkles className="w-4 h-4" />
                <span>Vue d'ensemble</span>
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sc-action-group">
            <StatusBadge tone={saveState === "saved" ? "ok" : "warning"}>
              <Save className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{saveState === "saved" ? "Sauvegardé" : "Sync..."}</span>
            </StatusBadge>

            <IconButton label="Annuler" onClick={handleUndo} disabled={undoStack.length === 0} className="!bg-white/10 !text-white !border-white/15">
              <Undo2 className="w-4 h-4" />
            </IconButton>
            <IconButton label="Rétablir" onClick={handleRedo} disabled={redoStack.length === 0} className="!bg-white/10 !text-white !border-white/15">
              <Redo2 className="w-4 h-4" />
            </IconButton>

            <Button
              size="sm"
              variant="ghost"
              className="!text-white !bg-white/10 hover:!bg-white/20"
              onClick={() => setOpenCameraPanel(!openCameraPanel)}
              actionId="top:camera"
            >
              <span className={`w-2.5 h-2.5 rounded-full ${vision.hasCamera ? "bg-emerald-400" : "bg-amber-400"}`} />
              <span>{vision.hasCamera ? "Caméra: OK" : `Mode: ${vision.mode}`}</span>
            </Button>

            <Button
              size="sm"
              variant="ghost"
              className="!text-white !bg-white/10"
              onClick={() => setDensity(density === "projection" ? "bureau" : "projection")}
              actionId="top:density"
            >
              {density === "projection" ? "Projection" : "Bureau"}
            </Button>

            <IconButton
              label="Thème"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              className="!bg-white/10 !text-white !border-white/15"
            >
              {resolvedTheme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </IconButton>

            <IconButton
              label="Réglages"
              onClick={() => navigate("/settings")}
              className="!bg-white/10 !text-white !border-white/15"
              actionId="top:settings"
            >
              <Settings className="w-4 h-4" />
            </IconButton>
          </div>
        </header>
      )}

      {/* ==================== MAIN MAGIC BOARD AREA ==================== */}
      <div className="flex-1 min-h-0 relative flex gap-2.5">
        {/* Floating Left Library Panel (when opened) */}
        {openLibrary && !presentationMode && (
          <div className="shrink-0 z-30">
            <LibraryFloatingPanel
              onClose={() => setOpenLibrary(false)}
              onToast={showToast}
              onOpenDocument={(docId) => {
                setActiveDocId(docId);
                setSplitView(true);
                showToast("Document ouvert en Mode Double");
              }}
            />
          </div>
        )}

        {/* Central Elevated Whiteboard Card */}
        <div className="flex-1 min-w-0 h-full bg-white dark:bg-[#0F172A] rounded-2xl border border-[var(--sc-border)] shadow-[var(--sc-shadow-md)] relative flex overflow-hidden">
          {/* LEFT FLOATING DARK NAVY TOOLBAR */}
          {!presentationMode && (
            <aside className="absolute left-3 top-1/2 -translate-y-1/2 z-30 bg-[#0F1F38] text-white rounded-2xl p-2 flex flex-col gap-1.5 shadow-xl">
              {(
                [
                  { id: "select", label: "Sélection", icon: <MousePointer className="w-4 h-4" /> },
                  { id: "pan", label: "Déplacer", icon: <Hand className="w-4 h-4" /> },
                  { id: "pen", label: "Stylo", icon: <Pen className="w-4 h-4" /> },
                  { id: "highlighter", label: "Surligneur", icon: <Highlighter className="w-4 h-4" /> },
                  { id: "eraser", label: "Gomme", icon: <Eraser className="w-4 h-4" /> },
                  { id: "rect", label: "Formes", icon: <Shapes className="w-4 h-4" /> },
                  { id: "text", label: "Texte", icon: <Type className="w-4 h-4" /> },
                  { id: "sticky", label: "Post-it", icon: <StickyNote className="w-4 h-4" /> },
                ] as Array<{ id: StudioTool; label: string; icon: React.ReactNode }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-hand-target=""
                  data-action={`tool:${item.id}`}
                  aria-label={item.label}
                  title={item.label}
                  onClick={() => setTool(item.id)}
                  className={`sc-transition flex flex-col items-center justify-center px-2 py-2 rounded-xl text-[11px] font-medium cursor-pointer min-w-[54px] min-h-[46px] ${
                    tool === item.id ? "bg-[#059669] text-white shadow" : "text-slate-300 hover:bg-white/10"
                  }`}
                >
                  {item.icon}
                  <span className="mt-0.5">{item.label}</span>
                </button>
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
              <button
                type="button"
                data-hand-target=""
                data-action="tool:image"
                onClick={() => fileImgInputRef.current?.click()}
                className="flex flex-col items-center justify-center px-2 py-2 rounded-xl text-[11px] text-slate-300 hover:bg-white/10 cursor-pointer min-w-[54px] min-h-[44px]"
              >
                <ImageIcon className="w-4 h-4" />
                <span className="mt-0.5">Image</span>
              </button>
              <button
                type="button"
                data-hand-target=""
                data-action="tool:pdf"
                onClick={() => setSplitView(!splitView)}
                className={`flex flex-col items-center justify-center px-2 py-2 rounded-xl text-[11px] cursor-pointer min-w-[54px] min-h-[44px] ${
                  splitView ? "bg-[#059669] text-white" : "text-slate-300 hover:bg-white/10"
                }`}
              >
                <FileText className="w-4 h-4" />
                <span className="mt-0.5">PDF</span>
              </button>

              {/* Vision-Safe Colors */}
              <div className="border-t border-white/15 pt-1.5 mt-1 grid grid-cols-2 gap-1.5 justify-items-center">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    data-hand-target=""
                    data-action={`color:${c.id}`}
                    aria-label={c.label}
                    onClick={() => {
                      setPenColor(c.hex);
                      if (tool === "eraser" || tool === "select") setTool("pen");
                    }}
                    className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                      penColor === c.hex ? "border-emerald-400 scale-110" : "border-white/40"
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            </aside>
          )}

          {/* Split View PDF Reader */}
          {splitView && !presentationMode && (
            <div style={{ width: `${splitRatio}%` }} className="h-full shrink-0 flex flex-col pl-20 border-r border-[var(--sc-border)]">
              <div className="bg-[var(--sc-bg)] px-2 py-1 border-b border-[var(--sc-border)] flex items-center gap-1.5">
                <span className="text-xs font-medium text-[var(--sc-text-meta)]">Mode Double :</span>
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

          {/* CENTRAL INFINITE KONVA CANVAS */}
          <div ref={canvasWrapRef} className="flex-1 h-full relative bg-[#FFFFFF]">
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
              onMouseUp={() => isDrawing && setIsDrawing(false)}
              onTouchStart={handleStageMouseDown}
              onTouchMove={handleStageMouseMove}
              onTouchEnd={() => isDrawing && setIsDrawing(false)}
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
                          currentPage.objects.map((o) => (o.id === obj.id ? { ...o, x: e.target.x(), y: e.target.y() } : o)),
                          false
                        ),
                    };
                    if (obj.shapeType === "rect") return <Rect key={obj.id} {...common} width={obj.width} height={obj.height} cornerRadius={10} />;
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
                      <Group key={obj.id} x={obj.x} y={obj.y} draggable={tool === "select"} onClick={() => setSelectedId(obj.id)}>
                        <Rect width={obj.width} height={obj.height} fill={obj.bgColor} cornerRadius={12} shadowBlur={10} shadowOpacity={0.12} />
                        <KonvaText text={obj.text} x={14} y={14} width={obj.width - 28} fontSize={15} lineHeight={1.35} fill="#0F172A" />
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

            {/* Right Contextual Panel Toggle when closed */}
            {!presentationMode && !rightOpen && (
              <div className="absolute top-3 right-3 z-20">
                <Button size="sm" variant="secondary" onClick={() => setRightOpen(true)} actionId="right:open">
                  <PanelRightOpen className="w-4 h-4" /> Pages / IA
                </Button>
              </div>
            )}

            {/* BOTTOM FLOATING DARK NAVY DOCK */}
            {!presentationMode && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 bg-[#0F1F38] text-white rounded-2xl px-3 py-1.5 flex flex-wrap items-center gap-1.5 shadow-xl max-w-[92%]">
                <Button size="sm" variant="ghost" className="!text-white hover:!bg-white/10" onClick={() => setStageScale((s) => Math.max(0.4, s - 0.15))} aria-label="Zoom -">
                  <ZoomOut className="w-4 h-4" />
                </Button>
                <span className="text-xs font-semibold px-1">{Math.round(stageScale * 100)}%</span>
                <Button size="sm" variant="ghost" className="!text-white hover:!bg-white/10" onClick={() => setStageScale((s) => Math.min(2.5, s + 0.15))} aria-label="Zoom +">
                  <ZoomIn className="w-4 h-4" />
                </Button>
                <Button size="sm" variant="ghost" className="!text-white hover:!bg-white/10" onClick={() => { setStageScale(1); setStagePos({ x: 0, y: 0 }); }} aria-label="Réinitialiser la vue">
                  <RotateCcw className="w-4 h-4" />
                </Button>

                <span className="h-5 w-px bg-white/20 mx-1" />

                <Button
                  size="sm"
                  variant={splitView ? "primary" : "ghost"}
                  className="!text-white"
                  onClick={() => setSplitView(!splitView)}
                  actionId="dock:split"
                >
                  <Columns2 className="w-4 h-4" /> <span className="hidden md:inline">Mode Double</span>
                </Button>
                <Button
                  size="sm"
                  variant={spotlightOn ? "primary" : "ghost"}
                  className="!text-white"
                  onClick={() => setSpotlightOn(!spotlightOn)}
                  actionId="dock:spotlight"
                >
                  <Focus className="w-4 h-4" /> <span className="hidden md:inline">Spotlight</span>
                </Button>
                <Button
                  size="sm"
                  variant={openAttendance ? "primary" : "ghost"}
                  className="!text-white"
                  onClick={() => setOpenAttendance(!openAttendance)}
                  actionId="dock:qr"
                >
                  <QrCode className="w-4 h-4" /> <span className="hidden lg:inline">Présences</span>
                </Button>
                <Button
                  size="sm"
                  variant={openPicker ? "primary" : "ghost"}
                  className="!text-white"
                  onClick={() => setOpenPicker(!openPicker)}
                  actionId="dock:picker"
                >
                  <Dices className="w-4 h-4" /> <span className="hidden lg:inline">Tirage</span>
                </Button>
                <Button
                  size="sm"
                  variant={isRecording ? "danger" : openRecTimer ? "primary" : "ghost"}
                  className="!text-white"
                  onClick={() => setOpenRecTimer(openRecTimer ? null : "rec")}
                  actionId="dock:rec"
                >
                  <Video className="w-4 h-4" /> <span className="hidden md:inline">{isRecording ? "REC" : "Enregistrer"}</span>
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setPresentationMode(true);
                    document.documentElement.requestFullscreen?.().catch(() => {});
                  }}
                  actionId="dock:presentation"
                >
                  <Maximize2 className="w-4 h-4" /> <span className="hidden md:inline">Présentation</span>
                </Button>
              </div>
            )}
          </div>

          {/* RIGHT CONTEXTUAL PANEL (Pages | Documents | Assistant IA) */}
          {!presentationMode && rightOpen && (
            <aside className="w-80 shrink-0 bg-[var(--sc-surface)] border-l border-[var(--sc-border)] flex flex-col z-20">
              <div className="p-2.5 border-b border-[var(--sc-border)] flex items-center justify-between gap-2">
                <Tabs
                  tabs={[
                    { id: "pages", label: "Pages" },
                    { id: "docs", label: "Docs" },
                    { id: "ai", label: "IA" },
                  ]}
                  activeTab={rightTab}
                  onChange={setRightTab}
                />
                <IconButton label="Masquer panneau" onClick={() => setRightOpen(false)} className="!p-1.5 !min-h-[34px] !min-w-[34px]">
                  <PanelRightClose className="w-4 h-4" />
                </IconButton>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                {rightTab === "pages" && (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--sc-text-meta)]">Pages ({pages.length})</span>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          setPages((p) => [...p, { id: `page-${Date.now()}`, title: `Page ${p.length + 1}`, objects: [] }]);
                          setPageIdx(pages.length);
                        }}
                        actionId="pages:add"
                      >
                        <Plus className="w-4 h-4" /> Nouvelle page
                      </Button>
                    </div>

                    <div className="space-y-2">
                      {pages.map((p, idx) => (
                        <div
                          key={p.id}
                          className={`p-2.5 rounded-xl border sc-transition ${
                            idx === pageIdx
                              ? "border-[var(--sc-accent)] bg-[var(--sc-accent-light)]/50"
                              : "border-[var(--sc-border)]"
                          }`}
                        >
                          <Button variant="ghost" size="sm" className="w-full justify-start font-semibold" onClick={() => setPageIdx(idx)}>
                            <span className="truncate">{p.title}</span>
                          </Button>
                          {idx === pageIdx && (
                            <div className="flex flex-wrap gap-1 mt-2 pt-2 border-t border-[var(--sc-border)]">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  const copy = {
                                    id: `page-${Date.now()}`,
                                    title: `${p.title} (copie)`,
                                    objects: JSON.parse(JSON.stringify(p.objects)),
                                  };
                                  const next = [...pages];
                                  next.splice(idx + 1, 0, copy);
                                  setPages(next);
                                  setPageIdx(idx + 1);
                                }}
                                aria-label="Dupliquer"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  if (idx > 0) {
                                    const next = [...pages];
                                    [next[idx], next[idx - 1]] = [next[idx - 1], next[idx]];
                                    setPages(next);
                                    setPageIdx(idx - 1);
                                  }
                                }}
                                aria-label="Monter"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  if (idx < pages.length - 1) {
                                    const next = [...pages];
                                    [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                                    setPages(next);
                                    setPageIdx(idx + 1);
                                  }
                                }}
                                aria-label="Descendre"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </Button>
                              {pages.length > 1 && (
                                <Button size="sm" variant="ghost" onClick={() => setDeletePageConfirm(true)} aria-label="Supprimer">
                                  <Trash2 className="w-3.5 h-3.5 text-[var(--sc-danger)]" />
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {rightTab === "docs" && (
                  <div className="space-y-2">
                    {docs.map((d) => (
                      <div key={d.id} className="p-2.5 rounded-xl border border-[var(--sc-border)] space-y-2">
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
                          Ouvrir en Mode Double
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                {rightTab === "ai" && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4 text-[var(--sc-accent)]" /> Assistant IA
                      </span>
                      <StatusBadge tone="simulation">Simulation</StatusBadge>
                    </div>

                    <Input placeholder="Posez votre question..." value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} />

                    <div className="grid grid-cols-2 gap-1.5">
                      {["Explain", "Summarize", "Generate Quiz", "Explain Equation"].map((act) => (
                        <Button key={act} size="sm" variant="secondary" onClick={() => runAiAction(act)}>
                          {act}
                        </Button>
                      ))}
                    </div>

                    {aiLoading && <p className="text-xs text-[var(--sc-text-meta)]">Génération en cours...</p>}

                    {aiReply && (
                      <div className="p-3 rounded-xl bg-[var(--sc-bg)] border border-[var(--sc-border)] text-xs whitespace-pre-wrap space-y-2">
                        <div>{aiReply}</div>
                        <Button
                          size="sm"
                          variant="primary"
                          className="w-full"
                          onClick={() => {
                            commitObjects([
                              ...currentPage.objects,
                              {
                                id: `ai-${Date.now()}`,
                                kind: "sticky",
                                x: 120,
                                y: 120,
                                width: 320,
                                height: 170,
                                text: aiReply,
                                bgColor: "#D1FAE5",
                              },
                            ]);
                            showToast("Inséré sur le tableau");
                          }}
                          actionId="ai:insert"
                        >
                          Insérer sur le tableau
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>

        {/* ==================== FLOATING CONTEXTUAL WINDOWS ==================== */}
        {!presentationMode && (openAttendance || openPicker || openRecTimer || openCameraPanel) && (
          <div className="fixed right-5 top-20 z-40 flex flex-col gap-3 items-end max-h-[82vh] overflow-y-auto pointer-events-none">
            <div className="pointer-events-auto flex flex-col gap-3 items-end">
              {openAttendance && <AttendanceFloatingPanel onClose={() => setOpenAttendance(false)} onToast={showToast} />}
              {openPicker && <PickerFloatingPanel onClose={() => setOpenPicker(false)} />}
              {openRecTimer && (
                <RecordingTimerFloatingPanel
                  initialTab={openRecTimer}
                  isRecording={isRecording}
                  recSeconds={recSeconds}
                  onToggleRecording={toggleRecording}
                  onClose={() => setOpenRecTimer(null)}
                />
              )}
              {openCameraPanel && (
                <CameraStatusFloatingPanel onModeChange={handleVisionModeChange} onClose={() => setOpenCameraPanel(false)} />
              )}
            </div>
          </div>
        )}
      </div>

      {/* ==================== PRESENTATION MODE OVERLAY CONTROLS ==================== */}
      {presentationMode && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[#0F1F38]/95 text-white rounded-2xl px-4 py-2.5 flex items-center gap-3 shadow-2xl sc-action-group">
          <Button size="lg" variant="ghost" className="!text-white" onClick={() => setPageIdx((i) => Math.max(0, i - 1))} actionId="pres:prev">
            <ChevronLeft className="w-6 h-6" />
          </Button>
          <span className="font-semibold text-base px-2">
            {pageIdx + 1} / {pages.length}
          </span>
          <Button size="lg" variant="ghost" className="!text-white" onClick={() => setPageIdx((i) => Math.min(pages.length - 1, i + 1))} actionId="pres:next">
            <ChevronRight className="w-6 h-6" />
          </Button>
          <Button size="lg" variant={spotlightOn ? "primary" : "secondary"} onClick={() => setSpotlightOn(!spotlightOn)} actionId="pres:spotlight">
            <Focus className="w-5 h-5" /> Spotlight
          </Button>
          <Button
            size="lg"
            variant="danger"
            onClick={() => {
              setPresentationMode(false);
              if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
            }}
            actionId="pres:exit"
          >
            <Minimize2 className="w-5 h-5" /> Quitter
          </Button>
        </div>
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
                { id: `txt-${Date.now()}`, kind: "text", x: 160, y: 140, text: textInput.trim(), fontSize: 24, fontStyle: "bold", fill: penColor },
              ]);
            }
            setTextModalOpen(false);
          }}
          className="space-y-4"
        >
          <Input label="Texte" value={textInput} onChange={(e) => setTextInput(e.target.value)} autoFocus />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setTextModalOpen(false)}>Annuler</Button>
            <Button type="submit" variant="primary">Insérer</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deletePageConfirm}
        title="Supprimer cette page ?"
        message={`La page « ${currentPage.title} » sera supprimée.`}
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
