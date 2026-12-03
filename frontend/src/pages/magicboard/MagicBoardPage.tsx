import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Stage, Layer, Line, Rect, Circle, RegularPolygon, Arrow, Text as KonvaText, Group, Image as KonvaImage, Transformer } from "react-konva";
import type Konva from "konva";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Camera,
  ChevronLeft,
  ChevronRight,
  Circle as CircleIcon,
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
  AiFloatingPanel,
  AttendanceFloatingPanel,
  CameraStatusFloatingPanel,
  LibraryFloatingPanel,
  PickerFloatingPanel,
  RecordingTimerFloatingPanel,
} from "@/components/magicboard/FloatingModules";
import { useAppConfig } from "@/contexts/AppProviders";
import { AiService, CourseService, LibraryService, RecordingService } from "@/services/mock/services";
import { idbGetKV, idbPutFile, idbSetKV } from "@/services/storage";
import { visionBridge, VisionMode, VisionSnapshot } from "@/services/visionBridge";

function rgbToHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

const PEN_COLORS = [
  { id: "BLACK", label: "Noir", hex: rgbToHex(VISION_SAFE_PALETTE.BLACK), dark: "#020617" },
  { id: "BLUE", label: "Bleu", hex: rgbToHex(VISION_SAFE_PALETTE.BLUE), dark: "#1E3A8A" },
  { id: "RED", label: "Rouge", hex: rgbToHex(VISION_SAFE_PALETTE.RED), dark: "#7F1D1D" },
  { id: "PURPLE", label: "Violet", hex: rgbToHex(VISION_SAFE_PALETTE.PURPLE), dark: "#4C1D95" },
  { id: "EMERALD", label: "Émeraude", hex: "#059669", dark: "#064E3B" },
  { id: "AMBER", label: "Ambre", hex: "#D97706", dark: "#78350F" },
];

const CanvasImageNode: React.FC<{
  obj: Extract<CanvasObject, { kind: "image" }>;
  draggable: boolean;
  onSelect: () => void;
  onDragStart?: () => void;
  onDragMove?: (e: Konva.KonvaEventObject<DragEvent>) => void;
  onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => void;
  onTransformEnd?: (e: Konva.KonvaEventObject<Event>) => void;
}> = ({ obj, draggable, onSelect, onDragStart, onDragMove, onDragEnd, onTransformEnd }) => {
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
      id={obj.id}
      image={img}
      x={obj.x}
      y={obj.y}
      width={obj.width}
      height={obj.height}
      rotation={obj.rotation ?? 0}
      draggable={draggable && !obj.locked}
      onClick={onSelect}
      onTap={onSelect}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      onTransformEnd={onTransformEnd}
    />
  );
};

export const MagicBoardPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { resolvedTheme, setTheme, density, setDensity, setAccent } = useAppConfig();

  const stageRef = useRef<Konva.Stage | null>(null);
  const layerRef = useRef<Konva.Layer | null>(null);
  const trRef = useRef<Konva.Transformer | null>(null);
  const trashRef = useRef<HTMLButtonElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const fileImgInputRef = useRef<HTMLInputElement | null>(null);

  const [openLibrary, setOpenLibrary] = useState(false);
  const [docsVersion, setDocsVersion] = useState(0);
  const courses = useMemo(() => CourseService.list(), [openLibrary]);
  const docs = useMemo(() => LibraryService.list(), [openLibrary, docsVersion]);
  const activeCourse = useMemo(
    () => courses.find((c) => c.id === searchParams.get("course")) ?? courses[0],
    [courses, searchParams]
  );

  // Pages & Undo/Redo
  const [pages, setPages] = useState<StudioPage[]>(RICH_DEFAULT_PAGES);
  const [pageIdx, setPageIdx] = useState(0);
  const [undoStack, setUndoStack] = useState<CanvasObject[][]>([]);
  const [redoStack, setRedoStack] = useState<CanvasObject[][]>([]);
  const [saveState, setSaveState] = useState<"saved" | "saving">("saved");

  // Tools & Transform
  const [tool, setTool] = useState<StudioTool>("pen");
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0].hex);
  const [strokeWidth, setStrokeWidth] = useState<number>(5);
  const [penDashed, setPenDashed] = useState<boolean>(false);
  const [textFontFamily, setTextFontFamily] = useState<string>("Inter, sans-serif");
  const [textFontSize, setTextFontSize] = useState<number>(24);
  const [textBold, setTextBold] = useState<boolean>(true);
  const [textItalic, setTextItalic] = useState<boolean>(false);
  const [showGrid, setShowGrid] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isDraggingObj, setIsDraggingObj] = useState(false);
  const [trashHover, setTrashHover] = useState(false);
  const [stageSize, setStageSize] = useState({ width: 960, height: 580 });
  const [stageScale, setStageScale] = useState(1);
  const [stagePos, setStagePos] = useState({ x: 0, y: 0 });
  const [isDrawing, setIsDrawing] = useState(false);

  // Floating Modules Visibility
  const [presentationMode, setPresentationMode] = useState(false);
  const [overviewMode, setOverviewMode] = useState(false);

  const [openAi, setOpenAi] = useState(false);
  const [openAttendance, setOpenAttendance] = useState(false);
  const [openPicker, setOpenPicker] = useState(false);
  const [openRecTimer, setOpenRecTimer] = useState<"rec" | "timer" | null>(null);
  const [openCameraPanel, setOpenCameraPanel] = useState(false);

  // Split View PDF
  const [splitView, setSplitView] = useState(Boolean(searchParams.get("doc")));
  const [splitRatio, setSplitRatio] = useState<30 | 50 | 70>(50);
  const [activeDocId, setActiveDocId] = useState<string | null>(searchParams.get("doc") || docs[0]?.id || null);
  const [pdfPageText, setPdfPageText] = useState("");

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
  const [aiReply, setAiReply] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Recording
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recStartRef = useRef<number>(Date.now());
  const recRafRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  }, []);

  const toggleOverview = () => {
    const next = !overviewMode;
    setOverviewMode(next);
    setOpenLibrary(next);
    setOpenAi(next);
    setOpenAttendance(next);
    setOpenPicker(next);
    setOpenRecTimer(next ? "rec" : null);
    setOpenCameraPanel(next);
  };

  const currentPage = pages[pageIdx] ?? pages[0];
  const activeDoc = useMemo(() => docs.find((d) => d.id === activeDocId) ?? null, [docs, activeDocId]);

  useEffect(() => {
    idbGetKV<StudioPage[]>("magic_board_pages_clean_v1").then((saved) => {
      if (saved && saved.length > 0) setPages(saved);
    });
  }, []);

  useEffect(() => {
    setSaveState("saving");
    const timer = setTimeout(() => {
      idbSetKV("magic_board_pages_clean_v1", pages).then(() => setSaveState("saved"));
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
  }, [splitView, splitRatio, presentationMode, overviewMode]);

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
        strokeWidth: strokeTool === "highlighter" ? Math.max(16, strokeWidth * 2.5) : strokeTool === "eraser" ? 28 : strokeWidth,
        opacity: strokeTool === "highlighter" ? 0.35 : 1,
        dash: strokeTool === "pen" && penDashed ? [strokeWidth * 2.4, strokeWidth * 1.6] : undefined,
      };
      setUndoStack((prev) => [...prev.slice(-29), currentPage.objects]);
      setRedoStack([]);
      setPages((prev) =>
        prev.map((p, i) => (i === pageIdx ? { ...p, objects: [...p.objects, obj] } : p))
      );
      setIsDrawing(true);
    },
    [tool, penColor, strokeWidth, penDashed, currentPage.objects, pageIdx]
  );

  // Attacher le Konva.Transformer à l'élément sélectionné en mode Sélection
  useEffect(() => {
    const tr = trRef.current;
    const layer = layerRef.current;
    if (!tr || !layer) return;
    if (tool === "select" && selectedId) {
      const node = layer.findOne(`#${selectedId}`);
      tr.nodes(node ? [node] : []);
    } else {
      tr.nodes([]);
    }
    tr.getLayer()?.batchDraw();
  }, [selectedId, tool, currentPage.objects]);

  const isEventOverTrash = (evt: MouseEvent | TouchEvent): boolean => {
    const trashEl = trashRef.current;
    if (!trashEl) return false;
    const rect = trashEl.getBoundingClientRect();
    let cx = 0;
    let cy = 0;
    if ("changedTouches" in evt && evt.changedTouches.length > 0) {
      cx = evt.changedTouches[0].clientX;
      cy = evt.changedTouches[0].clientY;
    } else if ("clientX" in evt) {
      cx = evt.clientX;
      cy = evt.clientY;
    } else {
      return false;
    }
    const pad = 22;
    return cx >= rect.left - pad && cx <= rect.right + pad && cy >= rect.top - pad && cy <= rect.bottom + pad;
  };

  const handleObjectDragStart = (objId: string) => {
    setSelectedId(objId);
    setIsDraggingObj(true);
  };

  const handleObjectDragMove = (e: Konva.KonvaEventObject<DragEvent>) => {
    setTrashHover(isEventOverTrash(e.evt));
  };

  const handleObjectDragEnd = (objId: string, e: Konva.KonvaEventObject<DragEvent>) => {
    const overTrash = isEventOverTrash(e.evt);
    setIsDraggingObj(false);
    setTrashHover(false);
    if (overTrash) {
      commitObjects(currentPage.objects.filter((o) => o.id !== objId));
      setSelectedId(null);
      showToast("Élément supprimé");
      return;
    }
    commitObjects(
      currentPage.objects.map((o) => (o.id === objId ? { ...o, x: e.target.x(), y: e.target.y() } : o)),
      false
    );
  };

  const handleObjectTransformEnd = (obj: CanvasObject, node: Konva.Node) => {
    const scaleX = node.scaleX();
    const scaleY = node.scaleY();
    const rot = node.rotation();
    node.scaleX(1);
    node.scaleY(1);

    if (obj.kind === "shape") {
      commitObjects(
        currentPage.objects.map((o) =>
          o.id === obj.id && o.kind === "shape"
            ? {
                ...o,
                x: node.x(),
                y: node.y(),
                width: Math.max(24, Math.round(o.width * scaleX)),
                height: Math.max(24, Math.round(o.height * scaleY)),
                rotation: rot,
              }
            : o
        )
      );
    } else if (obj.kind === "sticky" || obj.kind === "image") {
      commitObjects(
        currentPage.objects.map((o) =>
          o.id === obj.id && (o.kind === "sticky" || o.kind === "image")
            ? {
                ...o,
                x: node.x(),
                y: node.y(),
                width: Math.max(40, Math.round(o.width * scaleX)),
                height: Math.max(40, Math.round(o.height * scaleY)),
                rotation: rot,
              }
            : o
        )
      );
    } else if (obj.kind === "text") {
      commitObjects(
        currentPage.objects.map((o) =>
          o.id === obj.id && o.kind === "text"
            ? {
                ...o,
                x: node.x(),
                y: node.y(),
                fontSize: Math.max(12, Math.round(o.fontSize * Math.max(scaleX, scaleY))),
                rotation: rot,
              }
            : o
        )
      );
    }
  };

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
      if (recRafRef.current) {
        cancelAnimationFrame(recRafRef.current);
        recRafRef.current = null;
      }
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      showToast("Enregistrement sauvegardé");
      return;
    }
    const canvasEl = canvasWrapRef.current?.querySelector("canvas");
    setRecSeconds(0);
    recStartRef.current = Date.now();
    if (!canvasEl || typeof MediaRecorder === "undefined") {
      setIsRecording(true);
      showToast("Capture démarrée (Simulation)");
      return;
    }
    try {
      // Composite white background + Konva canvas so the recorded WebM has a clean white board
      const compCanvas = document.createElement("canvas");
      compCanvas.width = canvasEl.width || 1280;
      compCanvas.height = canvasEl.height || 720;
      const compCtx = compCanvas.getContext("2d");

      const pumpFrame = () => {
        if (compCtx && canvasEl.width > 0 && canvasEl.height > 0) {
          if (compCanvas.width !== canvasEl.width || compCanvas.height !== canvasEl.height) {
            compCanvas.width = canvasEl.width;
            compCanvas.height = canvasEl.height;
          }
          compCtx.fillStyle = "#FFFFFF";
          compCtx.fillRect(0, 0, compCanvas.width, compCanvas.height);
          compCtx.drawImage(canvasEl, 0, 0);
        }
        recRafRef.current = requestAnimationFrame(pumpFrame);
      };
      pumpFrame();

      const stream = compCanvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : MediaRecorder.isTypeSupported("video/webm;codecs=vp8")
          ? "video/webm;codecs=vp8"
          : "video/webm";
      const mr = new MediaRecorder(stream, { mimeType });
      const chunks: BlobPart[] = [];
      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      mr.onstop = async () => {
        const recId = `rec-${Date.now()}`;
        const durationSec = Math.max(1, Math.round((Date.now() - recStartRef.current) / 1000));
        const blob = new Blob(chunks, { type: mr.mimeType || "video/webm" });
        if (blob.size > 0) {
          await idbPutFile(recId, blob, blob.type).catch(() => {});
        }
        const list = RecordingService.list();
        RecordingService.saveAll([
          {
            id: recId,
            title: `Capture — ${currentPage.title}`,
            courseName: activeCourse?.name ?? "Tableau",
            durationSec,
            createdAt: new Date().toISOString(),
            markers: [{ timeSec: 0, label: currentPage.title }],
            isSimulated: blob.size === 0,
          },
          ...list,
        ]);
        window.dispatchEvent(new CustomEvent("sc-recording-saved"));
      };
      mr.start(400);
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
      {/* ==================== TOP FLOATING 3D GLASS BAR ==================== */}
      {!presentationMode && (
        <header className="bg-gradient-to-b from-[#162C4E] to-[#0A172C] text-white rounded-2xl px-4 py-2 flex flex-wrap items-center justify-between gap-3 border border-white/15 shadow-[0_10px_28px_rgba(6,15,30,0.38),inset_0_1px_0_rgba(255,255,255,0.2)] z-30 shrink-0">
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
                variant={!openLibrary ? "primary" : "ghost"}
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
                variant={openLibrary ? "primary" : "ghost"}
                className="!text-white hover:!bg-white/10"
                onClick={() => setOpenLibrary(!openLibrary)}
                actionId="top:documents"
              >
                <FolderOpen className="w-4 h-4" />
                <span>Documents</span>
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
                setDocsVersion((v) => v + 1);
                setActiveDocId(docId);
                setSplitView(true);
                showToast("Document ouvert en Mode Double");
              }}
            />
          </div>
        )}

        {/* Central Elevated Whiteboard Card */}
        <div className="flex-1 min-w-0 h-full bg-white dark:bg-[#0F172A] rounded-2xl border border-[var(--sc-border)] shadow-[var(--sc-shadow-md)] relative flex overflow-hidden">
          {/* LEFT FLOATING 3D GLASS TOOLBAR (2-colonnes compact pour s'adapter à tous les écrans sans coupure) */}
          {!presentationMode && (
            <aside className="absolute left-3 top-1/2 -translate-y-1/2 z-30 w-[124px] bg-gradient-to-b from-[#162C4E]/95 to-[#091527]/95 backdrop-blur-xl text-white rounded-2xl p-2 flex flex-col gap-2 border border-white/15 shadow-[0_14px_34px_rgba(6,15,30,0.48),inset_0_1px_0_rgba(255,255,255,0.2)]">
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: "select", label: "Sélection", icon: <MousePointer className="w-4 h-4" /> },
                    { id: "pan", label: "Déplacer", icon: <Hand className="w-4 h-4" /> },
                    { id: "pen", label: "Stylo", icon: <Pen className="w-4 h-4" /> },
                    { id: "highlighter", label: "Surlign.", icon: <Highlighter className="w-4 h-4" /> },
                    { id: "eraser", label: "Gomme", icon: <Eraser className="w-4 h-4" /> },
                    { id: "rect", label: "Formes", icon: <Shapes className="w-4 h-4" />, isShapes: true },
                    { id: "text", label: "Texte", icon: <Type className="w-4 h-4" /> },
                    { id: "sticky", label: "Post-it", icon: <StickyNote className="w-4 h-4" /> },
                  ] as Array<{ id: StudioTool; label: string; icon: React.ReactNode; isShapes?: boolean }>
                ).map((item) => {
                  const isShapeActive = item.isShapes && (tool === "rect" || tool === "circle" || tool === "triangle" || tool === "arrow");
                  const active = item.isShapes ? isShapeActive : tool === item.id;
                  return (
                    <div key={item.id} className="relative">
                      <button
                        type="button"
                        data-hand-target=""
                        data-action={`tool:${item.id}`}
                        aria-label={item.label}
                        title={item.label}
                        onClick={() => {
                          if (item.isShapes) {
                            setShapeMenuOpen((v) => !v);
                          } else {
                            setShapeMenuOpen(false);
                            setTool(item.id);
                          }
                        }}
                        className={`sc-transition w-full flex flex-col items-center justify-center px-1 py-1.5 rounded-xl text-[10px] font-medium cursor-pointer min-h-[42px] ${
                          active ? "bg-[#059669] text-white shadow" : "text-slate-300 hover:bg-white/10"
                        }`}
                      >
                        {item.icon}
                        <span className="mt-0.5 leading-none">{item.label}</span>
                      </button>

                      {/* 3D RADIAL DEMI-CERCLE POUR LES FORMES */}
                      {item.isShapes && shapeMenuOpen && (
                        <div
                          className="absolute left-full top-1/2 -translate-y-1/2 ml-2 z-50 pointer-events-none"
                          style={{ width: 150, height: 220 }}
                        >
                          <div
                            className="absolute left-0 top-1/2 -translate-y-1/2 w-[124px] h-[216px] rounded-r-full bg-gradient-to-br from-[#162C4E]/95 to-[#091527]/95 backdrop-blur-xl border border-l-0 border-white/20 shadow-[12px_0_30px_rgba(9,21,39,0.55),inset_0_1px_0_rgba(255,255,255,0.2)] pointer-events-auto"
                          />
                          {(
                            [
                              { id: "rect" as StudioTool, label: "Carré", icon: <Square className="w-4 h-4" />, angle: -56 },
                              { id: "circle" as StudioTool, label: "Cercle", icon: <CircleIcon className="w-4 h-4" />, angle: -19 },
                              { id: "triangle" as StudioTool, label: "Triangle", icon: <Triangle className="w-4 h-4" />, angle: 19 },
                              { id: "arrow" as StudioTool, label: "Flèche", icon: <ArrowRight className="w-4 h-4" />, angle: 56 },
                            ] as const
                          ).map((sh) => {
                            const rad = (sh.angle * Math.PI) / 180;
                            const radius = 84;
                            const x = Math.round(Math.cos(rad) * radius) - 18;
                            const y = Math.round(Math.sin(rad) * radius);
                            const isSelected = tool === sh.id;
                            return (
                              <button
                                key={sh.id}
                                type="button"
                                data-hand-target=""
                                data-action={`shape:${sh.id}`}
                                aria-label={sh.label}
                                title={sh.label}
                                onClick={() => {
                                  setTool(sh.id);
                                  setShapeMenuOpen(false);
                                  showToast(`Forme : ${sh.label}`);
                                }}
                                style={{
                                  transform: `translate(${x}px, calc(-50% + ${y}px))`,
                                }}
                                className={`sc-transition pointer-events-auto absolute left-2 top-1/2 w-12 h-12 rounded-2xl flex flex-col items-center justify-center text-[10px] font-semibold border-t border-white/35 cursor-pointer select-none active:translate-y-[2px] ${
                                  isSelected
                                    ? "bg-gradient-to-b from-emerald-400 to-emerald-700 text-white shadow-[0_5px_0_#064E3B,0_10px_20px_rgba(5,150,105,0.5)] scale-110"
                                    : "bg-gradient-to-b from-[#234372] to-[#0E203B] text-white shadow-[0_5px_0_#050C17,0_8px_16px_rgba(0,0,0,0.45)] hover:from-[#2D548D] hover:scale-105"
                                }`}
                              >
                                {sh.icon}
                                <span className="mt-0.5 leading-none">{sh.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}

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
                  className="w-full flex flex-col items-center justify-center px-1 py-1.5 rounded-xl text-[10px] text-slate-300 hover:bg-white/10 cursor-pointer min-h-[42px]"
                >
                  <ImageIcon className="w-4 h-4" />
                  <span className="mt-0.5 leading-none">Image</span>
                </button>
                <button
                  type="button"
                  data-hand-target=""
                  data-action="tool:pdf"
                  onClick={() => setSplitView(!splitView)}
                  className={`w-full flex flex-col items-center justify-center px-1 py-1.5 rounded-xl text-[10px] cursor-pointer min-h-[42px] ${
                    splitView ? "bg-[#059669] text-white" : "text-slate-300 hover:bg-white/10"
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  <span className="mt-0.5 leading-none">PDF</span>
                </button>
              </div>

              {/* 3D Glossy Jewel Colors (3x2) */}
              <div className="border-t border-white/15 pt-2 grid grid-cols-3 gap-2 justify-items-center">
                {PEN_COLORS.map((c) => {
                  const active = penColor === c.hex;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      data-hand-target=""
                      data-action={`color:${c.id}`}
                      aria-label={c.label}
                      title={c.label}
                      onClick={() => {
                        setPenColor(c.hex);
                        if (tool === "eraser" || tool === "select") setTool("pen");
                      }}
                      className={`sc-transition relative w-6 h-6 rounded-full cursor-pointer transition-transform ${
                        active
                          ? "scale-125 ring-2 ring-emerald-400 ring-offset-2 ring-offset-[#0F1F38]"
                          : "hover:scale-110 opacity-90 hover:opacity-100"
                      }`}
                      style={{
                        background: `radial-gradient(circle at 32% 28%, rgba(255,255,255,0.65) 0%, ${c.hex} 48%, ${c.dark} 100%)`,
                        boxShadow: active
                          ? `0 4px 12px ${c.hex}99, inset 0 -2px 4px rgba(0,0,0,0.45)`
                          : `0 3px 6px rgba(0,0,0,0.5), inset 0 -2px 3px rgba(0,0,0,0.4)`,
                      }}
                    />
                  );
                })}
              </div>
            </aside>
          )}

          {/* Split View PDF Reader */}
          {splitView && !presentationMode && (
            <div style={{ width: `${splitRatio}%` }} className="h-full shrink-0 min-w-0 flex flex-col pl-[140px] bg-[var(--sc-surface)] border-r border-[var(--sc-border)]">
              <div className="bg-[var(--sc-bg)] px-2.5 py-1.5 border-b border-[var(--sc-border)] flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-[var(--sc-text-meta)]">Mode Double :</span>
                  {([30, 50, 70] as const).map((r) => (
                    <Button key={r} size="sm" variant={splitRatio === r ? "primary" : "secondary"} onClick={() => setSplitRatio(r)}>
                      {r}%
                    </Button>
                  ))}
                </div>
                <Button size="sm" variant="ghost" onClick={() => setSplitView(false)} aria-label="Fermer le mode double">
                  <PanelRightClose className="w-4 h-4" />
                </Button>
              </div>
              <div className="flex-1 min-h-0">
                <PdfViewerPanel doc={activeDoc} onExtractImageToCanvas={insertImageToCanvas} onPageTextExtracted={setPdfPageText} />
              </div>
            </div>
          )}

          {/* CENTRAL INFINITE KONVA CANVAS */}
          <div ref={canvasWrapRef} className="flex-1 min-w-0 h-full relative overflow-hidden bg-[#FFFFFF]">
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
              <Layer ref={layerRef}>
                {gridLines}
                {currentPage.objects.map((obj) => {
                  if (obj.kind === "stroke") {
                    return (
                      <Line
                        key={obj.id}
                        id={obj.id}
                        points={obj.points}
                        stroke={obj.color}
                        strokeWidth={obj.strokeWidth}
                        opacity={obj.opacity}
                        dash={obj.dash}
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
                      id: obj.id,
                      x: obj.x,
                      y: obj.y,
                      rotation: obj.rotation ?? 0,
                      stroke: obj.stroke,
                      strokeWidth: obj.strokeWidth,
                      draggable: tool === "select" && !obj.locked,
                      onClick: () => setSelectedId(obj.id),
                      onTap: () => setSelectedId(obj.id),
                      onDragStart: () => handleObjectDragStart(obj.id),
                      onDragMove: handleObjectDragMove,
                      onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => handleObjectDragEnd(obj.id, e),
                      onTransformEnd: (e: Konva.KonvaEventObject<Event>) => handleObjectTransformEnd(obj, e.target),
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
                        id={obj.id}
                        x={obj.x}
                        y={obj.y}
                        rotation={obj.rotation ?? 0}
                        text={obj.text}
                        fontSize={obj.fontSize}
                        fontFamily={obj.fontFamily ?? "Inter, sans-serif"}
                        fontStyle={obj.fontStyle}
                        fill={obj.fill}
                        draggable={tool === "select"}
                        onClick={() => setSelectedId(obj.id)}
                        onTap={() => setSelectedId(obj.id)}
                        onDragStart={() => handleObjectDragStart(obj.id)}
                        onDragMove={handleObjectDragMove}
                        onDragEnd={(e) => handleObjectDragEnd(obj.id, e)}
                        onTransformEnd={(e) => handleObjectTransformEnd(obj, e.target)}
                      />
                    );
                  }
                  if (obj.kind === "sticky") {
                    return (
                      <Group
                        key={obj.id}
                        id={obj.id}
                        x={obj.x}
                        y={obj.y}
                        rotation={obj.rotation ?? 0}
                        draggable={tool === "select"}
                        onClick={() => setSelectedId(obj.id)}
                        onTap={() => setSelectedId(obj.id)}
                        onDragStart={() => handleObjectDragStart(obj.id)}
                        onDragMove={handleObjectDragMove}
                        onDragEnd={(e) => handleObjectDragEnd(obj.id, e)}
                        onTransformEnd={(e) => handleObjectTransformEnd(obj, e.target)}
                      >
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
                        onDragStart={() => handleObjectDragStart(obj.id)}
                        onDragMove={handleObjectDragMove}
                        onDragEnd={(e) => handleObjectDragEnd(obj.id, e)}
                        onTransformEnd={(e) => handleObjectTransformEnd(obj, e.target)}
                      />
                    );
                  }
                  return null;
                })}
                <Transformer
                  ref={trRef}
                  rotateEnabled
                  borderStroke="#059669"
                  borderStrokeWidth={2}
                  anchorStroke="#059669"
                  anchorFill="#FFFFFF"
                  anchorSize={10}
                  anchorCornerRadius={3}
                  boundBoxFunc={(oldBox, newBox) => (newBox.width < 20 || newBox.height < 20 ? oldBox : newBox)}
                />
              </Layer>
            </Stage>

            {/* BARRE CONTEXTUELLE STYLO / POLICE / ÉPAISSEUR */}
            {!presentationMode && (tool === "pen" || tool === "highlighter" || tool === "text") && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 bg-gradient-to-b from-[#162C4E]/95 to-[#0A172C]/95 backdrop-blur-xl text-white rounded-2xl px-3.5 py-2 flex flex-wrap items-center gap-2.5 border border-white/15 shadow-[0_12px_28px_rgba(6,15,30,0.42),inset_0_1px_0_rgba(255,255,255,0.2)]">
                {(tool === "pen" || tool === "highlighter") && (
                  <>
                    <span className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider">Épaisseur</span>
                    <div className="flex items-center gap-1.5">
                      {[2, 5, 9, 14].map((w) => (
                        <button
                          key={w}
                          type="button"
                          data-hand-target=""
                          onClick={() => setStrokeWidth(w)}
                          className={`w-7 h-7 rounded-xl flex items-center justify-center cursor-pointer transition-all ${
                            strokeWidth === w ? "bg-emerald-500 shadow-[0_3px_10px_rgba(16,185,129,0.5)] scale-110" : "bg-white/10 hover:bg-white/20"
                          }`}
                          title={`${w}px`}
                        >
                          <span className="rounded-full bg-white" style={{ width: Math.min(16, w + 2), height: Math.min(16, w + 2) }} />
                        </button>
                      ))}
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={24}
                      value={strokeWidth}
                      onChange={(e) => setStrokeWidth(Number(e.target.value))}
                      className="w-20 accent-emerald-400 cursor-pointer"
                      aria-label="Épaisseur du trait"
                    />
                    <span className="text-xs font-mono font-semibold w-8">{strokeWidth}px</span>
                    {tool === "pen" && (
                      <>
                        <span className="h-4 w-px bg-white/20" />
                        <button
                          type="button"
                          data-hand-target=""
                          onClick={() => setPenDashed((d) => !d)}
                          className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold cursor-pointer ${
                            penDashed ? "bg-emerald-500 text-white" : "bg-white/10 text-slate-200 hover:bg-white/20"
                          }`}
                        >
                          {penDashed ? "Pointillé" : "Plein"}
                        </button>
                      </>
                    )}
                  </>
                )}

                {tool === "text" && (
                  <>
                    <span className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider">Police</span>
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { label: "Sans", val: "Inter, sans-serif" },
                          { label: "Serif", val: "Georgia, serif" },
                          { label: "Mono", val: "monospace" },
                          { label: "Script", val: "'Comic Sans MS', cursive" },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.label}
                          type="button"
                          data-hand-target=""
                          onClick={() => setTextFontFamily(f.val)}
                          style={{ fontFamily: f.val }}
                          className={`px-2.5 py-1 rounded-xl text-xs font-semibold cursor-pointer ${
                            textFontFamily === f.val ? "bg-emerald-500 text-white" : "bg-white/10 text-slate-200 hover:bg-white/20"
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <span className="h-4 w-px bg-white/20" />
                    <div className="flex items-center gap-1">
                      {[18, 24, 32, 42].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          data-hand-target=""
                          onClick={() => setTextFontSize(sz)}
                          className={`px-2 py-1 rounded-xl text-xs font-semibold cursor-pointer ${
                            textFontSize === sz ? "bg-emerald-500 text-white" : "bg-white/10 text-slate-200 hover:bg-white/20"
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      data-hand-target=""
                      onClick={() => setTextBold((b) => !b)}
                      className={`w-7 h-7 rounded-xl font-bold text-xs cursor-pointer ${
                        textBold ? "bg-emerald-500 text-white" : "bg-white/10 text-slate-200 hover:bg-white/20"
                      }`}
                    >
                      G
                    </button>
                    <button
                      type="button"
                      data-hand-target=""
                      onClick={() => setTextItalic((i) => !i)}
                      className={`w-7 h-7 rounded-xl italic font-serif text-xs cursor-pointer ${
                        textItalic ? "bg-emerald-500 text-white" : "bg-white/10 text-slate-200 hover:bg-white/20"
                      }`}
                    >
                      I
                    </button>
                  </>
                )}
              </div>
            )}

            {/* ZONE CORBEILLE FLOTTANTE 3D (glisser-déposer ou clic pour supprimer l'élément sélectionné) */}
            {!presentationMode && (selectedId || isDraggingObj) && (
              <button
                ref={trashRef}
                type="button"
                data-hand-target=""
                data-action="canvas:trash"
                aria-label="Supprimer l'élément sélectionné"
                onClick={() => {
                  if (!selectedId) return;
                  commitObjects(currentPage.objects.filter((o) => o.id !== selectedId));
                  setSelectedId(null);
                  showToast("Élément supprimé");
                }}
                className={`sc-transition absolute bottom-20 right-28 z-40 flex items-center gap-2 px-4 py-3 rounded-2xl border-t border-white/30 text-white font-semibold text-xs cursor-pointer select-none ${
                  trashHover
                    ? "bg-gradient-to-b from-red-500 to-rose-700 scale-125 shadow-[0_8px_0_#881337,0_18px_36px_rgba(225,29,72,0.55)] animate-pulse"
                    : "bg-gradient-to-b from-rose-500 to-red-700 shadow-[0_6px_0_#881337,0_12px_24px_rgba(225,29,72,0.38)] hover:scale-105"
                }`}
              >
                <Trash2 className="w-5 h-5" />
                <span>{isDraggingObj ? "Déposer ici pour supprimer" : "Supprimer"}</span>
              </button>
            )}

            {/* RIGHT 3D FLOATING DOCK (4 Icônes 3D WOW) */}
            {!presentationMode && (
              <aside
                aria-label="Outils pédagogiques flottants"
                className="absolute right-3 top-1/2 -translate-y-1/2 z-30 flex flex-col gap-3 p-2 rounded-3xl bg-[#0B192E]/20 backdrop-blur-md border border-white/25 shadow-[0_16px_38px_rgba(6,15,30,0.28)] sc-action-group"
              >
                {(
                  [
                    {
                      id: "ai",
                      label: "Assistant IA",
                      icon: <Sparkles className="w-5 h-5" />,
                      active: openAi,
                      glow: "bg-emerald-400/25 text-emerald-300",
                      accent: "from-emerald-400 via-emerald-600 to-teal-800 shadow-[0_6px_0_#064e3b,0_14px_24px_rgba(5,150,105,0.48)]",
                      onClick: () => setOpenAi(!openAi),
                      actionId: "right3d:ai",
                    },
                    {
                      id: "qr",
                      label: "Présences",
                      icon: <QrCode className="w-5 h-5" />,
                      active: openAttendance,
                      glow: "bg-sky-400/25 text-sky-300",
                      accent: "from-sky-400 via-blue-600 to-indigo-800 shadow-[0_6px_0_#1e3a8a,0_14px_24px_rgba(37,99,235,0.48)]",
                      onClick: () => setOpenAttendance(!openAttendance),
                      actionId: "right3d:qr",
                    },
                    {
                      id: "picker",
                      label: "Tirage",
                      icon: <Dices className="w-5 h-5" />,
                      active: openPicker,
                      glow: "bg-amber-400/25 text-amber-300",
                      accent: "from-amber-400 via-orange-500 to-red-700 shadow-[0_6px_0_#9a3412,0_14px_24px_rgba(234,88,12,0.48)]",
                      onClick: () => setOpenPicker(!openPicker),
                      actionId: "right3d:picker",
                    },
                    {
                      id: "rec",
                      label: isRecording ? "REC" : "Enregistrer",
                      icon: <Video className="w-5 h-5" />,
                      active: isRecording || Boolean(openRecTimer),
                      glow: "bg-rose-400/25 text-rose-300",
                      accent: isRecording
                        ? "from-red-400 via-red-600 to-rose-800 shadow-[0_6px_0_#881337,0_14px_26px_rgba(225,29,72,0.55)] animate-pulse"
                        : "from-rose-400 via-rose-600 to-red-800 shadow-[0_6px_0_#881337,0_14px_24px_rgba(225,29,72,0.42)]",
                      onClick: () => setOpenRecTimer(openRecTimer ? null : "rec"),
                      actionId: "right3d:rec",
                    },
                  ] as const
                ).map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    data-hand-target=""
                    data-action={btn.actionId}
                    aria-label={btn.label}
                    onClick={btn.onClick}
                    className={`sc-transition group relative flex flex-col items-center justify-center w-[78px] min-h-[72px] px-2 py-2.5 rounded-2xl border-t border-white/35 text-white cursor-pointer select-none active:translate-y-[4px] active:shadow-none ${
                      btn.active
                        ? `bg-gradient-to-b ${btn.accent} -translate-y-0.5`
                        : "bg-gradient-to-b from-[#1E3860] via-[#132644] to-[#091527] shadow-[0_6px_0_#040A14,0_12px_20px_rgba(9,21,39,0.38)] hover:-translate-y-1 hover:from-[#264778]"
                    }`}
                  >
                    <span className={`w-9 h-9 rounded-xl flex items-center justify-center mb-1 transition-transform duration-150 group-hover:scale-110 ${btn.active ? "bg-white/20 text-white" : btn.glow}`}>
                      {btn.icon}
                    </span>
                    <span className="text-[11px] font-semibold tracking-tight leading-tight text-center">{btn.label}</span>
                  </button>
                ))}
              </aside>
            )}
          </div>

          {/* BOTTOM FLOATING 3D GLASS DOCK */}
          {!presentationMode && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 bg-gradient-to-b from-[#162C4E]/95 to-[#091527]/95 backdrop-blur-xl text-white rounded-2xl px-3 py-1.5 flex flex-nowrap items-center gap-1 shadow-[0_14px_34px_rgba(6,15,30,0.48),inset_0_1px_0_rgba(255,255,255,0.2)] border border-white/15 max-w-[calc(100%-24px)] overflow-x-auto">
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
                variant="ghost"
                className="!text-white hover:!bg-white/10"
                onClick={() => {
                  const next = Math.max(0, pageIdx - 1);
                  setPageIdx(next);
                  showToast(`Tableau : Page ${next + 1} / ${pages.length}`);
                }}
                disabled={pageIdx === 0}
                aria-label="Page précédente"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <span className="text-xs font-semibold px-1 tabular-nums">
                {pageIdx + 1} / {pages.length}
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="!text-white hover:!bg-white/10"
                onClick={() => {
                  const next = Math.min(pages.length - 1, pageIdx + 1);
                  setPageIdx(next);
                  showToast(`Tableau : Page ${next + 1} / ${pages.length}`);
                }}
                disabled={pageIdx === pages.length - 1}
                aria-label="Page suivante"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="!text-white hover:!bg-white/10"
                onClick={() => {
                  const nextIdx = pages.length;
                  setPages((p) => [...p, { id: `page-${Date.now()}`, title: `Page ${p.length + 1}`, objects: [] }]);
                  setPageIdx(nextIdx);
                  showToast(`Page ${nextIdx + 1} créée`);
                }}
                aria-label="Nouvelle page"
              >
                <Plus className="w-4 h-4" />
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

        {/* ==================== FLOATING CONTEXTUAL WINDOWS ==================== */}
        {!presentationMode && (openAi || openAttendance || openPicker || openRecTimer || openCameraPanel) && (
          <div className="fixed right-24 top-20 z-40 flex flex-col gap-3 items-end max-h-[82vh] overflow-y-auto pointer-events-none">
            <div className="pointer-events-auto flex flex-col gap-3 items-end">
              {openAi && (
                <AiFloatingPanel
                  contextTitle={activeDoc ? activeDoc.name : currentPage.title}
                  boardContext={[
                    pdfPageText ? `[Texte PDF affiché] : ${pdfPageText}` : "",
                    ...currentPage.objects
                      .filter((o): o is Extract<CanvasObject, { kind: "text" | "sticky" }> => o.kind === "text" || o.kind === "sticky")
                      .map((o) => o.text),
                  ]
                    .filter(Boolean)
                    .join("\n")}
                  onClose={() => setOpenAi(false)}
                  onInsertToBoard={(text) => {
                    commitObjects([
                      ...currentPage.objects,
                      {
                        id: `ai-${Date.now()}`,
                        kind: "sticky",
                        x: 120,
                        y: 120,
                        width: 320,
                        height: 170,
                        text,
                        bgColor: "#D1FAE5",
                      },
                    ]);
                    showToast("Inséré sur le tableau");
                  }}
                />
              )}
              {openAttendance && <AttendanceFloatingPanel onClose={() => setOpenAttendance(false)} onToast={showToast} />}
              {openPicker && <PickerFloatingPanel onClose={() => setOpenPicker(false)} onToast={showToast} />}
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
              const styleStr = textBold && textItalic ? "bold italic" : textBold ? "bold" : textItalic ? "italic" : "normal";
              commitObjects([
                ...currentPage.objects,
                {
                  id: `txt-${Date.now()}`,
                  kind: "text",
                  x: 160,
                  y: 140,
                  text: textInput.trim(),
                  fontSize: textFontSize,
                  fontFamily: textFontFamily,
                  fontStyle: styleStr,
                  fill: penColor,
                },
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
