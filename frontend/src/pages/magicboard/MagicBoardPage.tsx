import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Stage,
  Layer,
  Line,
  Rect,
  Circle,
  RegularPolygon,
  Arrow,
  Text as KonvaText,
  Group,
  Image as KonvaImage,
  Transformer,
} from "react-konva";
import type Konva from "konva";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle as CircleIcon,
  Columns2,
  Copy,
  Dices,
  Download,
  Eraser,
  EyeOff,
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
  Play,
  Plus,
  QrCode,
  Radio,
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
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { RadialMenu, RadialPanelId } from "@/components/magicboard/RadialMenu";
import { viewportToCanvas } from "@vision/interaction.js";
import {
  Button,
  ConfirmDialog,
  IconButton,
  Input,
  Modal,
  StatusBadge,
  Tabs,
  Toast,
} from "@/components/ui/DesignSystem";
import { LiveDocPreview, PdfViewerPanel } from "@/components/documents/PdfViewerPanel";
import { SpotlightOverlay } from "@/components/whiteboard/SpotlightOverlay";
import {
  CanvasObject,
  LessonToolObject,
  MagicPenMode,
  StudioPage,
  StudioTool,
} from "@/components/whiteboard/studioTypes";
import { processMagicStroke } from "@/utils/magicPen";
import { RICH_DEFAULT_PAGES } from "@/components/magicboard/RichDefaultLesson";
import { LessonStudioPanel } from "@/components/magicboard/LessonStudioPanel";
import type { LessonTemplate } from "@/components/magicboard/LessonStudioPanel";
import {
  FloatingLessonTool,
  LessonCanvasObjectView,
} from "@/components/magicboard/LessonCanvasObjects";
import {
  AiFloatingPanel,
  AttendanceFloatingPanel,
  CameraStatusFloatingPanel,
  LibraryFloatingPanel,
  PickerFloatingPanel,
  RecordingTimerFloatingPanel,
} from "@/components/magicboard/FloatingModules";
import { useAppConfig } from "@/contexts/AppProviders";
import {
  AiService,
  CourseService,
  LibraryService,
  RecordingService,
} from "@/services/mock/services";
import { idbGetKV, idbPutFile, idbSetKV } from "@/services/storage";
import {
  visionBridge,
  VisionMode,
  VisionSnapshot,
} from "@/services/visionBridge";
import { useVoiceWakeWord } from "@/hooks/useVoiceWakeWord";
import { VoiceStatusIndicator } from "@/components/ai/VoiceStatusIndicator";
import { estimateNoteHeight, formatMarkdownForBoardNote } from "@/utils/aiStructured";
import { TeacherLivePanel, useTeacherLive } from "@/components/live/TeacherLivePanel";
import { LiveInbox } from "@/components/live/LiveInbox";
import { PulseFloatingBadge } from "@/components/live/PulseFloatingBadge";
import { QuickQuizModal } from "@/components/live/QuickQuizModal";
import { liveTeacher } from "@/services/liveClass";

function rgbToHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function isPointerInsideLessonStudio(
  clientX: number,
  clientY: number,
): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document
      .elementFromPoint(clientX, clientY)
      ?.closest("[data-lesson-studio]"),
  );
}

function isTwoFingerVGesture(lms: number[][] | null): boolean {
  if (!lms || lms.length !== 21) return false;
  const wrist = lms[0];
  const d = (idx: number) =>
    Math.hypot(lms[idx][0] - wrist[0], lms[idx][1] - wrist[1]);
  const indexExtended = d(8) > d(6) * 1.08;
  const middleExtended = d(12) > d(10) * 1.08;
  const ringFolded = d(16) < d(14);
  const pinkyFolded = d(20) < d(18);
  return indexExtended && middleExtended && ringFolded && pinkyFolded;
}

const readableCanvasTextFill = (fill: string, darkMode: boolean) => {
  if (!darkMode) return fill;
  const hex = fill.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return fill;
  const channels = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const luminance = channels
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
  return luminance < 0.28 ? "#F8FAFC" : fill;
};

const VISION_SAFE_PALETTE: Record<"BLACK" | "BLUE" | "RED" | "PURPLE", [number, number, number]> = {
  BLACK: [30, 30, 30],     // #1e1e1e
  BLUE: [25, 113, 194],    // #1971c2
  RED: [224, 49, 49],      // #e03131
  PURPLE: [103, 65, 217],  // #6741d9
};

const PEN_COLORS = [
  {
    id: "BLACK",
    label: "Noir",
    hex: rgbToHex(VISION_SAFE_PALETTE.BLACK),
    dark: "#020617",
  },
  {
    id: "BLUE",
    label: "Bleu",
    hex: rgbToHex(VISION_SAFE_PALETTE.BLUE),
    dark: "#1E3A8A",
  },
  {
    id: "RED",
    label: "Rouge",
    hex: rgbToHex(VISION_SAFE_PALETTE.RED),
    dark: "#7F1D1D",
  },
  {
    id: "PURPLE",
    label: "Violet",
    hex: rgbToHex(VISION_SAFE_PALETTE.PURPLE),
    dark: "#4C1D95",
  },
  { id: "EMERALD", label: "Emerald", hex: "#059669", dark: "#064E3B" },
  { id: "AMBER", label: "Ambre", hex: "#D97706", dark: "#78350F" },
];

const CanvasImageNode: React.FC<{
  obj: Extract<CanvasObject, { kind: "image" }>;
  draggable: boolean;
  listening?: boolean;
  onSelect: () => void;
  onDblSelect?: () => void;
  onImageLoaded?: () => void;
  onDragStart?: () => void;
  onDragMove?: (e: Konva.KonvaEventObject<DragEvent>) => void;
  onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => void;
  onTransformEnd?: (e: Konva.KonvaEventObject<Event>) => void;
}> = ({
  obj,
  draggable,
  listening = true,
  onSelect,
  onDblSelect,
  onImageLoaded,
  onDragStart,
  onDragMove,
  onDragEnd,
  onTransformEnd,
}) => {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    const el = new window.Image();
    el.crossOrigin = "anonymous";
    el.onload = () => {
      setImg(el);
      onImageLoaded?.();
    };
    el.src = obj.src;
  }, [obj.src]);
  if (!img) return null;
  return (
    <KonvaImage
      id={obj.id}
      image={img}
      listening={listening}
      x={obj.x}
      y={obj.y}
      width={obj.width}
      height={obj.height}
      rotation={obj.rotation ?? 0}
      draggable={draggable && !obj.locked}
      onMouseDown={onSelect}
      onTouchStart={onSelect}
      onClick={onSelect}
      onTap={onSelect}
      onDblClick={onDblSelect}
      onDblTap={onDblSelect}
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
  const { resolvedTheme, setTheme, density, setDensity, setAccent } =
    useAppConfig();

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
    () =>
      courses.find((c) => c.id === searchParams.get("course")) ?? courses[0],
    [courses, searchParams],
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
  const [textFontFamily, setTextFontFamily] =
    useState<string>("Inter, sans-serif");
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
  const [openRecTimer, setOpenRecTimer] = useState<"rec" | "timer" | null>(
    null,
  );
  const [openCameraPanel, setOpenCameraPanel] = useState(false);
  const [openLive, setOpenLive] = useState(false);
  const live = useTeacherLive();
  const [openLessonStudio, setOpenLessonStudio] = useState(false);
  const [floatingLessonTools, setFloatingLessonTools] = useState<
    LessonToolObject[]
  >([]);

  // Split View PDF
  const [splitView, setSplitView] = useState(Boolean(searchParams.get("doc")));
  const [splitRatio, setSplitRatio] = useState<30 | 50 | 70>(50);
  const [pdfFocusMode, setPdfFocusMode] = useState(false);
  const [activeDocId, setActiveDocId] = useState<string | null>(
    searchParams.get("doc") || docs[0]?.id || null,
  );
  const [pdfPageText, setPdfPageText] = useState("");

  // Spotlight
  const [spotlightOn, setSpotlightOn] = useState(false);
  const [spotlightMagnifier, setSpotlightMagnifier] = useState(false);
  const [spotlightPos, setSpotlightPos] = useState({ x: 520, y: 360 });

  // Vision
  const [vision, setVision] = useState<VisionSnapshot>(
    visionBridge.getSnapshot(),
  );
  const handPenDownRef = useRef(false);
  const handPanLastRef = useRef<{ x: number; y: number } | null>(null);
  const remotePanLastRef = useRef<{ x: number; y: number } | null>(null);
  const remoteActionStateRef = useRef<"idle" | "armed" | "drawing">("idle");
  const handLessonControlActiveRef = useRef(false);
  const prevPinchRef = useRef(false);
  // true only while a stroke STARTED by the current hand pinch is being drawn:
  // a pinch that started on a button must never extend an older stroke.
  const handStrokeRef = useRef(false);
  // Last hand point added to the current stroke (canvas pixels), for the step / jump filter.
  const lastHandPointRef = useRef<{ x: number; y: number } | null>(null);
  const vGestureStartRef = useRef<number | null>(null);
  const vGestureTriggeredRef = useRef(false);

  // Modals & AI
  const [textModalOpen, setTextModalOpen] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [renamePageModal, setRenamePageModal] = useState(false);
  const [renamePageVal, setRenamePageVal] = useState("");
  const [deletePageConfirm, setDeletePageConfirm] = useState(false);
  const [lessonDeleteConfirmId, setLessonDeleteConfirmId] = useState<
    string | null
  >(null);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiReply, setAiReply] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Recording
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [radialOpen, setRadialOpen] = useState(false);
  const [radialInitialPanel, setRadialInitialPanel] =
    useState<RadialPanelId | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [leftDockHidden, setLeftDockHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem("sc_ml_left_hidden") === "1";
    } catch {
      return false;
    }
  });
  const [bottomBarHidden, setBottomBarHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem("sc_ml_bottom_hidden") === "1";
    } catch {
      return false;
    }
  });
  const [headerHidden, setHeaderHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem("sc_ml_header_hidden") === "1";
    } catch {
      return false;
    }
  });
  const [imageLoadTick, setImageLoadTick] = useState(0);
  const [selectedScreenPos, setSelectedScreenPos] = useState<{
    x: number;
    y: number;
  } | null>(null);
  // Fixed MagicOrb placement: slightly inset from the lower-right edge.
  // Deliberately ignore any older saved drag position so every launch uses this layout.
  const [orbPos, setOrbPos] = useState<{ x: number; y: number }>(() => {
    try {
      const raw = localStorage.getItem("sc_ml_orb_pos");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.x === "number" && typeof parsed?.y === "number")
          return parsed;
      }
    } catch {}
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 720;
    return { x: Math.max(16, vw - 190), y: Math.max(16, vh - 210) };
  });
  const [radialPos, setRadialPos] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [draggingOrb, setDraggingOrb] = useState(false);
  const orbDragRef = useRef<{
    px: number;
    py: number;
    ox: number;
    oy: number;
    moved: boolean;
  } | null>(null);
  const ignoreOrbClickRef = useRef(false);
  const [magicPenEnabled, setMagicPenEnabled] = useState(false);
  const [magicPenMode, setMagicPenMode] = useState<MagicPenMode>("clean");
  const [recentColors, setRecentColors] = useState<string[]>([
    "#6d4df2",
    "#3b82f6",
    "#ec4899",
    "#f59e0b",
    "#10b981",
  ]);
  const [presIdle, setPresIdle] = useState(false);
  const [openQuickQuiz, setOpenQuickQuiz] = useState(false);
  const [pulseBadgeVisible, setPulseBadgeVisible] = useState(true);
  const [resetPulseOnPage, setResetPulseOnPage] = useState(false);
  const [liveDocPreview, setLiveDocPreview] = useState<LiveDocPreview | null>(null);
  const [wakeGreetingTick, setWakeGreetingTick] = useState(0);
  const [openSettingsTick, setOpenSettingsTick] = useState(0);
  const [wakeCommand, setWakeCommand] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const [dictationText, setDictationText] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  const globalVoice = useVoiceWakeWord({
    autoStart: true,
    onTranscript: (text) => setDictationText({ id: Date.now(), text }),
    onWakeDetected: () => {
      setOpenAi(true);
      setWakeGreetingTick((t) => t + 1);
    },
    onWakeCommand: (command) => {
      setOpenAi(true);
      setWakeCommand({ id: Date.now(), text: command });
    },
  });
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

  // Live class starts only when the teacher clicks "Démarrer la classe en direct".

  // Live class: stream the current page and the teacher's viewport to students.
  useEffect(() => {
    liveTeacher.publishBoard({
      page: currentPage,
      pageIdx,
      pageCount: pages.length,
      view: { width: stageSize.width, height: stageSize.height, scale: stageScale, x: stagePos.x, y: stagePos.y },
      docPreview: splitView ? liveDocPreview : null,
    });
  }, [currentPage, pageIdx, pages.length, stageSize, stageScale, stagePos, live.status, splitView, liveDocPreview]);

  // Reset student comprehension pulse when switching pages (if enabled)
  useEffect(() => {
    if (resetPulseOnPage && live.status === "open") {
      liveTeacher.resetPulse();
    }
  }, [pageIdx, resetPulseOnPage, live.status]);

  // Live class: strokes drawn by a student who was granted permission.
  const pageIdxRef = useRef(pageIdx);
  pageIdxRef.current = pageIdx;
  useEffect(
    () =>
      liveTeacher.onStudentDraw((pageId, obj) => {
        setPages((prev) => {
          const target = prev.findIndex((p) => p.id === pageId);
          const idx = target >= 0 ? target : pageIdxRef.current;
          return prev.map((p, i) => (i === idx ? { ...p, objects: [...p.objects, obj] } : p));
        });
      }),
    []
  );

  const lessonCanvasObjects = currentPage.objects.filter(
    (obj): obj is LessonToolObject => obj.kind === "lessonTool",
  );
  const hasLessonCanvasObjects = lessonCanvasObjects.length > 0;
  const activeDoc = useMemo(
    () => docs.find((d) => d.id === activeDocId) ?? null,
    [docs, activeDocId],
  );

  useEffect(() => {
    idbGetKV<StudioPage[]>("magic_board_pages_clean_v1").then((saved) => {
      if (saved && saved.length > 0) setPages(saved);
    });
  }, []);

  useEffect(() => {
    setSaveState("saving");
    const timer = setTimeout(() => {
      idbSetKV("magic_board_pages_clean_v1", pages).then(() =>
        setSaveState("saved"),
      );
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
        setStageSize({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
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
  }, [splitView, splitRatio, pdfFocusMode, presentationMode, overviewMode]);

  const commitObjects = useCallback(
    (nextObjects: CanvasObject[], pushHistory = true) => {
      if (pushHistory) {
        setUndoStack((prev) => [...prev.slice(-29), currentPage.objects]);
        setRedoStack([]);
      }
      setPages((prev) =>
        prev.map((p, i) =>
          i === pageIdx ? { ...p, objects: nextObjects } : p,
        ),
      );
    },
    [currentPage.objects, pageIdx],
  );

  const addLessonToCanvas = (lesson: LessonTemplate) => {
    const now = Date.now();
    const heading: CanvasObject = {
      id: `lesson-heading-${now}`,
      kind: "text",
      x: 90,
      y: 55,
      text: `${lesson.title}  ·  ${lesson.subject}`,
      fontSize: 30,
      fontFamily: "Inter, sans-serif",
      fontStyle: "bold",
      fill: "#334155",
    };
    const widgets: LessonToolObject[] = lesson.blocks.map((block, index) => ({
      id: `lesson-tool-${now}-${index}-${block.id}`,
      kind: "lessonTool",
      x: 90 + (index % 2) * 570,
      y: 125 + Math.floor(index / 2) * 500,
      width: 540,
      height: 470,
      lessonId: lesson.id,
      lessonTitle: lesson.title,
      block: { ...block },
    }));
    commitObjects([...currentPage.objects, heading, ...widgets]);
    setStageScale((scale) => Math.min(scale, 0.8));
    setTool("select");
    setSelectedId(widgets[0]?.id ?? heading.id);
    setOpenLessonStudio(false);
    showToast(
      `« ${lesson.title} » ajouté au tableau — déplacez les outils en mode Sélection`,
    );
  };

  const updateLessonCanvasObject = (
    id: string,
    patch: Partial<Pick<LessonToolObject, "x" | "y" | "width" | "height">>,
  ) => {
    commitObjects(
      currentPage.objects.map((obj) =>
        obj.id === id && obj.kind === "lessonTool" ? { ...obj, ...patch } : obj,
      ),
    );
  };

  const deleteLessonCanvasObject = (id: string) => {
    commitObjects(currentPage.objects.filter((obj) => obj.id !== id));
    setFloatingLessonTools((items) => items.filter((item) => item.id !== id));
    setSelectedId((selected) => (selected === id ? null : selected));
    showToast("Tool removed from the board");
  };

  // Lesson tools are now canvas objects, so keep their internal scroll regions
  // reachable from the same hand pinch and remote navigation controls.
  useEffect(() => {
    let wasPinching = false;
    let lastY = 0;
    let lastRemoteScroll = 0;
    const scrollAreaAt = (x: number, y: number): HTMLElement | null => {
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest("[data-hand-target]")) return null;
      if (!hit.closest("[data-lesson-canvas-object], [data-lesson-studio]"))
        return null;
      const area = hit.closest("[data-lesson-scroll]") as HTMLElement | null;
      return area && area.scrollHeight > area.clientHeight + 2 ? area : null;
    };
    const unsubscribeSnapshot = visionBridge.subscribe((snapshot) => {
      const pointer = snapshot.pointer;
      const pinching =
        snapshot.mode === "HAND_ML" && pointer.detected && pointer.pinching;
      if (pinching) {
        const area = scrollAreaAt(pointer.clientX, pointer.clientY);
        if (area && wasPinching) {
          const deltaY = pointer.clientY - lastY;
          if (Math.abs(deltaY) > 1.5) area.scrollTop -= deltaY * 1.35;
        }
        lastY = pointer.clientY;
      }
      wasPinching = pinching;
    });
    const unsubscribeRemote = visionBridge.onRemoteAction((event, snapshot) => {
      if (snapshot.mode !== "REMOTE" || !snapshot.pointer.detected) return;
      const area = scrollAreaAt(
        snapshot.pointer.clientX,
        snapshot.pointer.clientY,
      );
      if (!area) return;
      const now = performance.now();
      if (now - lastRemoteScroll < 120) return;
      lastRemoteScroll = now;
      area.scrollBy({
        top: event === "LEFT_CLICK" ? 300 : -300,
        behavior: "auto",
      });
    });
    return () => {
      unsubscribeSnapshot();
      unsubscribeRemote();
    };
  }, [hasLessonCanvasObjects, floatingLessonTools.length]);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prevObjs = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, currentPage.objects]);
    setUndoStack((u) => u.slice(0, -1));
    setPages((prev) =>
      prev.map((p, i) => (i === pageIdx ? { ...p, objects: prevObjs } : p)),
    );
    showToast("Undone");
  }, [undoStack, currentPage.objects, pageIdx, showToast]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const nextObjs = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, currentPage.objects]);
    setRedoStack((r) => r.slice(0, -1));
    setPages((prev) =>
      prev.map((p, i) => (i === pageIdx ? { ...p, objects: nextObjs } : p)),
    );
    showToast("Redone");
  }, [redoStack, currentPage.objects, pageIdx, showToast]);

  const toWorldPoint = useCallback(
    (u: number, v: number) => ({
      x: (u - stagePos.x) / stageScale,
      y: (v - stagePos.y) / stageScale,
    }),
    [stagePos.x, stagePos.y, stageScale],
  );

  const beginStrokeAt = useCallback(
    (wx: number, wy: number) => {
      const strokeTool =
        tool === "highlighter"
          ? "highlighter"
          : tool === "eraser"
            ? "eraser"
            : "pen";
      const obj: CanvasObject = {
        id: `obj-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        kind: "stroke",
        tool: strokeTool,
        points: [wx, wy],
        color: strokeTool === "eraser" ? "#FFFFFF" : penColor,
        strokeWidth:
          strokeTool === "highlighter"
            ? Math.max(16, strokeWidth * 2.5)
            : strokeTool === "eraser"
              ? 28
              : strokeWidth,
        opacity: strokeTool === "highlighter" ? 0.35 : 1,
        dash:
          strokeTool === "pen" && penDashed
            ? [strokeWidth * 2.4, strokeWidth * 1.6]
            : undefined,
        magicEffect:
          magicPenEnabled &&
          strokeTool === "pen" &&
          (magicPenMode === "glow" || magicPenMode === "rainbow")
            ? magicPenMode
            : undefined,
      };
      setUndoStack((prev) => [...prev.slice(-29), currentPage.objects]);
      setRedoStack([]);
      setPages((prev) =>
        prev.map((p, i) =>
          i === pageIdx ? { ...p, objects: [...p.objects, obj] } : p,
        ),
      );
      setIsDrawing(true);
    },
    [
      tool,
      penColor,
      strokeWidth,
      penDashed,
      magicPenEnabled,
      magicPenMode,
      currentPage.objects,
      pageIdx,
    ],
  );

  const updateSelectedScreenPos = useCallback(() => {
    const layer = layerRef.current;
    const wrap = canvasWrapRef.current;
    if (!layer || !wrap || !selectedId || tool !== "select") {
      setSelectedScreenPos(null);
      return;
    }
    const node = layer.findOne(`#${selectedId}`);
    if (!node) {
      setSelectedScreenPos(null);
      return;
    }
    const nodeRect = node.getClientRect({
      relativeTo: layer.getStage() ?? undefined,
    });
    const wrapRect = wrap.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rawX = wrapRect.left + nodeRect.x + nodeRect.width / 2;
    const rawY = wrapRect.top + nodeRect.y - 52;
    const clampedX = Math.max(84, Math.min(vw - 84, rawX));
    const clampedY =
      rawY < 86
        ? Math.min(vh - 80, wrapRect.top + nodeRect.y + nodeRect.height + 16)
        : Math.max(86, rawY);
    setSelectedScreenPos({ x: clampedX, y: clampedY });
  }, [selectedId, tool]);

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
    updateSelectedScreenPos();
  }, [
    selectedId,
    tool,
    currentPage.objects,
    imageLoadTick,
    stageScale,
    stagePos,
    updateSelectedScreenPos,
  ]);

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
    return (
      cx >= rect.left - pad &&
      cx <= rect.right + pad &&
      cy >= rect.top - pad &&
      cy <= rect.bottom + pad
    );
  };

  const handleObjectDragStart = (objId: string) => {
    setSelectedId(objId);
    setIsDraggingObj(true);
  };

  const handleObjectDragMove = (e: Konva.KonvaEventObject<DragEvent>) => {
    setTrashHover(isEventOverTrash(e.evt));
    updateSelectedScreenPos();
  };

  const handleObjectDragEnd = (
    objId: string,
    e: Konva.KonvaEventObject<DragEvent>,
  ) => {
    const overTrash = isEventOverTrash(e.evt);
    setIsDraggingObj(false);
    setTrashHover(false);
    if (overTrash) {
      commitObjects(currentPage.objects.filter((o) => o.id !== objId));
      setSelectedId(null);
      showToast("Item deleted");
      return;
    }
    commitObjects(
      currentPage.objects.map((o) =>
        o.id === objId ? { ...o, x: e.target.x(), y: e.target.y() } : o,
      ),
      false,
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
            : o,
        ),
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
            : o,
        ),
      );
    } else if (obj.kind === "text") {
      commitObjects(
        currentPage.objects.map((o) =>
          o.id === obj.id && o.kind === "text"
            ? {
                ...o,
                x: node.x(),
                y: node.y(),
                fontSize: Math.max(
                  12,
                  Math.round(o.fontSize * Math.max(scaleX, scaleY)),
                ),
                rotation: rot,
              }
            : o,
        ),
      );
    } else if (obj.kind === "stroke") {
      const scaledPts = obj.points.map((v, idx) =>
        idx % 2 === 0 ? v * scaleX : v * scaleY,
      );
      commitObjects(
        currentPage.objects.map((o) =>
          o.id === obj.id && o.kind === "stroke"
            ? {
                ...o,
                x: node.x(),
                y: node.y(),
                rotation: rot,
                points: scaledPts,
              }
            : o,
        ),
      );
    }
    updateSelectedScreenPos();
  };

  const extendStrokeAt = useCallback(
    (wx: number, wy: number) => {
      setPages((prev) =>
        prev.map((p, i) => {
          if (i !== pageIdx || p.objects.length === 0) return p;
          const last = p.objects[p.objects.length - 1];
          if (last.kind !== "stroke") return p;
          const updated: CanvasObject = {
            ...last,
            points: [...last.points, wx, wy],
          };
          return { ...p, objects: [...p.objects.slice(0, -1), updated] };
        }),
      );
    },
    [pageIdx],
  );

  // VisionBridge integration (Pinch mode, Remote mode, Spotlight)
  useEffect(() => {
    /**
     * Add a hand point to the current stroke with two filters (settings > interaction):
     *  - min step: skip the point if the hand did not move (the board refreshes at 60 Hz but
     *    the camera gives fewer new positions; repeated points made sharp corners in the curve);
     *  - max jump: a jump larger than this between two points is a tracking glitch (hand lost
     *    then found again, pointer passing over a button): start a new stroke there instead
     *    of drawing a long straight line.
     */
    const addHandPoint = (u: number, v: number, wx: number, wy: number) => {
      const ia = visionBridge.getSettingsReadOnly().interaction ?? {};
      const minStep = Number(ia.draw_min_step_px ?? 2);
      const maxJump = Number(ia.draw_max_jump_px ?? 80);
      const last = lastHandPointRef.current;
      const d = last ? Math.hypot(u - last.x, v - last.y) : Infinity;
      if (last && d < minStep) return;
      if (!last || d > maxJump) beginStrokeAt(wx, wy);
      else extendStrokeAt(wx, wy);
      lastHandPointRef.current = { x: u, y: v };
    };

    const unsubSnap = visionBridge.subscribe((snap) => {
      setVision(snap);
      const overLessonStudio =
        snap.pointer.detected &&
        isPointerInsideLessonStudio(snap.pointer.clientX, snap.pointer.clientY);
      const overLessonCanvas =
        snap.pointer.detected &&
        Boolean(
          document
            .elementFromPoint(snap.pointer.clientX, snap.pointer.clientY)
            ?.closest("[data-lesson-canvas-object]"),
        );

      // Two-finger "V" gesture (400 ms hold) in HAND_ML mode toggles Eraser <-> Pen
      const vActive =
        snap.mode === "HAND_ML" &&
        snap.pointer.detected &&
        !snap.pointer.pinching &&
        !radialOpen &&
        isTwoFingerVGesture(snap.pointer.landmarks);
      if (vActive) {
        const nowTs = performance.now();
        if (vGestureStartRef.current === null) {
          vGestureStartRef.current = nowTs;
        } else if (
          !vGestureTriggeredRef.current &&
          nowTs - vGestureStartRef.current >= 400
        ) {
          vGestureTriggeredRef.current = true;
          setTool((prev) => {
            const next = prev === "eraser" ? "pen" : "eraser";
            showToast(
              next === "eraser"
                ? "Eraser enabled (✌️ gesture)"
                : "Pen enabled (✌️ gesture)",
            );
            return next;
          });
        }
      } else {
        vGestureStartRef.current = null;
        vGestureTriggeredRef.current = false;
      }

      // MagicOrb is intentionally fixed in place. Pinch the centre button to close it.
      if (
        radialOpen &&
        snap.mode === "HAND_ML" &&
        snap.pointer.pinching &&
        snap.pointer.hoveredTarget?.dataset.action === "radial-close" &&
        !prevPinchRef.current
      ) {
        setRadialOpen(false);
      }

      if (snap.mode !== "MOUSE" && snap.pointer.detected) {
        setSpotlightPos({ x: snap.pointer.clientX, y: snap.pointer.clientY });
        const container = canvasWrapRef.current;
        // Keep the pinch edge state in sync even while the hand is over UI.
        // Otherwise opening MagicOrb can leave the canvas handler out of sync.
        const wasPinching = prevPinchRef.current;
        prevPinchRef.current = snap.pointer.pinching;

        // Hand pinches may activate lesson controls in Select mode, but never
        // move lesson widgets. In drawing tools the widget layer is non-interactive,
        // so the normal whiteboard pinch-to-draw path remains uninterrupted.
        let handLessonGesture = false;
        if (snap.mode === "HAND_ML" && container) {
          if (handLessonControlActiveRef.current) {
            handLessonGesture = true;
            if (!snap.pointer.pinching)
              handLessonControlActiveRef.current = false;
          } else if (snap.pointer.pinching && !wasPinching) {
            const hit = document.elementFromPoint(
              snap.pointer.clientX,
              snap.pointer.clientY,
            ) as HTMLElement | null;
            const lessonRegion = hit?.closest<HTMLElement>(
              "[data-lesson-canvas-object], [data-lesson-studio]",
            );
            const control = hit?.closest<HTMLElement>(
              "button, [role='button'], input, select, textarea, summary, label",
            );
            if (
              tool === "select" &&
              lessonRegion &&
              control &&
              !control.hasAttribute("disabled")
            ) {
              if (
                control instanceof HTMLInputElement ||
                control instanceof HTMLTextAreaElement ||
                control instanceof HTMLSelectElement
              ) {
                control.focus();
                control.click();
              } else {
                control.click();
              }
              handLessonControlActiveRef.current = true;
              handLessonGesture = true;
              showToast("Command activated");
            }
          }
        }

        // Never start or extend a canvas stroke while MagicOrb is open.
        if (
          !handLessonGesture &&
          container &&
          !radialOpen &&
          !snap.pointer.hoveredTarget &&
          !overLessonStudio &&
          !(overLessonCanvas && tool === "select")
        ) {
          const rect = container.getBoundingClientRect();
          const pos = viewportToCanvas(
            snap.pointer.clientX,
            snap.pointer.clientY,
            rect,
            rect.width,
            rect.height,
          );
          const world = toWorldPoint(pos.u, pos.v);

          if (snap.mode === "REMOTE") {
            // The remote's upper button toggles pen-down on the empty canvas.
            // While pen-down, moving the hand extends the stroke continuously.
            if (handPenDownRef.current && pos.insideCanvas) {
              if (
                tool === "pen" ||
                tool === "highlighter" ||
                tool === "eraser"
              ) {
                addHandPoint(pos.u, pos.v, world.x, world.y);
              } else if (tool === "pan" && remotePanLastRef.current) {
                const dx = pos.u - remotePanLastRef.current.x;
                const dy = pos.v - remotePanLastRef.current.y;
                setStagePos((current) => ({
                  x: current.x + dx,
                  y: current.y + dy,
                }));
                remotePanLastRef.current = { x: pos.u, y: pos.v };
              }
            }
          } else if (
            snap.mode === "HAND_ML" &&
            snap.pointer.pinching &&
            !wasPinching &&
            pos.insideCanvas
          ) {
            // Main Mode routes a pinch according to the selected tool. Previously
            // every pinch started a pen stroke, making shapes and Move unusable.
            if (tool === "pen" || tool === "highlighter" || tool === "eraser") {
              beginStrokeAt(world.x, world.y);
              handStrokeRef.current = true;
              lastHandPointRef.current = { x: pos.u, y: pos.v };
            } else if (tool === "pan") {
              handPanLastRef.current = { x: pos.u, y: pos.v };
            } else if (["rect", "circle", "triangle", "line", "arrow"].includes(tool)) {
              const shape: CanvasObject = {
                id: `shp-${Date.now()}`,
                kind: "shape",
                shapeType: tool as "rect" | "circle" | "triangle" | "line" | "arrow",
                x: world.x,
                y: world.y,
                width: 140,
                height: 90,
                stroke: penColor,
                strokeWidth,
              };
              commitObjects([...currentPage.objects, shape]);
              setTool("select");
              setSelectedId(shape.id);
            } else if (tool === "select") {
              const layer = layerRef.current;
              const hit = layer?.getIntersection({ x: pos.u, y: pos.v });
              let node: Konva.Node | null = hit ?? null;
              while (node && !node.id()) node = node.getParent();
              setSelectedId(node?.id() || null);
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
          } else if (
            snap.mode === "HAND_ML" &&
            snap.pointer.pinching &&
            pos.insideCanvas
          ) {
            if (
              (tool === "pen" || tool === "highlighter" || tool === "eraser") &&
              handStrokeRef.current
            ) {
              addHandPoint(pos.u, pos.v, world.x, world.y);
            } else if (tool === "pan" && handPanLastRef.current) {
              const dx = pos.u - handPanLastRef.current.x;
              const dy = pos.v - handPanLastRef.current.y;
              setStagePos((current) => ({ x: current.x + dx, y: current.y + dy }));
              handPanLastRef.current = { x: pos.u, y: pos.v };
            }
          } else if (!snap.pointer.pinching && wasPinching) {
            handPanLastRef.current = null;
            handStrokeRef.current = false;
            lastHandPointRef.current = null;
            setIsDrawing(false);
          }
        } else if (!snap.pointer.pinching && wasPinching) {
          handPanLastRef.current = null;
          handStrokeRef.current = false;
            lastHandPointRef.current = null;
          setIsDrawing(false);
        }
      } else if (snap.mode !== "MOUSE" && prevPinchRef.current) {
        // Hand lost while pinching: end the stroke now. Otherwise, when the hand came back
        // still pinching, the old stroke was continued with a long straight line.
        prevPinchRef.current = false;
        handStrokeRef.current = false;
            lastHandPointRef.current = null;
        handPanLastRef.current = null;
        setIsDrawing(false);
      }
    });

    // Finish a remote drawing or panning action and apply Magic Pen processing.
    const releaseRemotePen = () => {
      if (!handPenDownRef.current) {
        remoteActionStateRef.current = "idle";
        remotePanLastRef.current = null;
        return;
      }

      handPenDownRef.current = false;
      remotePanLastRef.current = null;
      lastHandPointRef.current = null;
      remoteActionStateRef.current = "idle";
      setIsDrawing(false);

      if (
        magicPenEnabled &&
        tool === "pen" &&
        (magicPenMode === "clean" || magicPenMode === "complete")
      ) {
        const last = currentPage.objects[currentPage.objects.length - 1];
        if (
          last &&
          last.kind === "stroke" &&
          last.tool === "pen" &&
          last.points.length >= 6
        ) {
          const { obj: converted, label } = processMagicStroke(
            last,
            magicPenMode,
          );
          setPages((prev) =>
            prev.map((page, i) =>
              i === pageIdx
                ? {
                    ...page,
                    objects: [...page.objects.slice(0, -1), converted],
                  }
                : page,
            ),
          );
          if (converted.kind === "shape") showToast(label);
        }
      }
    };

    const unsubRemote = visionBridge.onRemoteAction((event, snap) => {
      const overLessonStudio =
        snap.pointer.detected &&
        isPointerInsideLessonStudio(snap.pointer.clientX, snap.pointer.clientY);
      const overLessonCanvas =
        snap.pointer.detected &&
        Boolean(
          document
            .elementFromPoint(snap.pointer.clientX, snap.pointer.clientY)
            ?.closest("[data-lesson-canvas-object]"),
        );
      // Remote clicks on lesson controls must be forwarded to the actual DOM control.
      // Actionable lesson controls receive a normal click/focus. Widget movement
      // is intentionally left to the existing mouse/Select workflow.
      if (
        snap.mode === "REMOTE" &&
        event === "LEFT_CLICK" &&
        snap.pointer.detected &&
        (overLessonCanvas || overLessonStudio)
      ) {
        const hit = document.elementFromPoint(
          snap.pointer.clientX,
          snap.pointer.clientY,
        ) as HTMLElement | null;
        const control = hit?.closest<HTMLElement>(
          "button, [role='button'], input, select, textarea, summary, label",
        );
        if (control && !control.hasAttribute("disabled")) {
          if (
            control instanceof HTMLInputElement ||
            control instanceof HTMLTextAreaElement ||
            control instanceof HTMLSelectElement
          ) {
            control.focus();
            control.click();
          } else {
            control.click();
          }
        }
        return;
      }
      // Remote clicks inside lesson content must never fall through to canvas drawing.
      if (
        overLessonStudio ||
        (openLessonStudio && !snap.pointer.detected) ||
        (overLessonCanvas && tool === "select")
      )
        return;

      if (presentationMode) {
        if (event === "LEFT_CLICK")
          setPageIdx((i) => Math.min(pages.length - 1, i + 1));
        else if (event === "RIGHT_CLICK") setPageIdx((i) => Math.max(0, i - 1));
        return;
      }

      if (event === "LEFT_CLICK") {
        // Hovered interface targets and the Magic Orb are handled by visionBridge.
        if (snap.pointer.hoveredTarget || radialOpen) return;

        const container = canvasWrapRef.current;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        const cx = snap.pointer.detected
          ? snap.pointer.clientX
          : rect.left + rect.width / 2;
        const cy = snap.pointer.detected
          ? snap.pointer.clientY
          : rect.top + rect.height / 2;
        const pos = viewportToCanvas(cx, cy, rect, rect.width, rect.height);
        if (!pos.insideCanvas) return;

        const world = toWorldPoint(pos.u, pos.v);
        const continuousTool =
          tool === "pen" ||
          tool === "highlighter" ||
          tool === "eraser" ||
          tool === "pan";

        // Continuous tools: first press arms, second starts, third stops.
        if (continuousTool) {
          if (remoteActionStateRef.current === "idle") {
            remoteActionStateRef.current = "armed";
            showToast("Positionnez le pointeur, puis appuyez pour commencer");
            return;
          }

          if (remoteActionStateRef.current === "armed") {
            remoteActionStateRef.current = "drawing";
            handPenDownRef.current = true;
            if (tool === "pan") {
              remotePanLastRef.current = { x: pos.u, y: pos.v };
            } else {
              beginStrokeAt(world.x, world.y);
              lastHandPointRef.current = { x: pos.u, y: pos.v };
            }
            showToast("Action started — press again to stop");
            return;
          }

          releaseRemotePen();
          showToast("Action stopped");
          return;
        }

        // One-shot tools: first press arms, second executes at the current pointer.
        if (remoteActionStateRef.current === "idle") {
          remoteActionStateRef.current = "armed";
          showToast("Point to the desired location, then confirm");
          return;
        }
        remoteActionStateRef.current = "idle";

        if (["rect", "circle", "triangle", "line", "arrow"].includes(tool)) {
          const shape: CanvasObject = {
            id: `shp-${Date.now()}`,
            kind: "shape",
            shapeType: tool as
              | "rect"
              | "circle"
              | "triangle"
              | "line"
              | "arrow",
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
        } else if (tool === "select") {
          const layer = layerRef.current;
          const hit = layer?.getIntersection({ x: pos.u, y: pos.v });
          let node: Konva.Node | null = hit ?? null;
          while (node && !node.id()) node = node.getParent();
          setSelectedId(node?.id() || null);
        } else if (tool === "spotlight") {
          setSpotlightOn((value) => !value);
        }
      } else if (event === "RIGHT_CLICK") {
        // In split view, remote actions belong to whichever workspace half
        // currently contains the hand pointer. Never let a PDF-side action
        // trigger whiteboard Undo (or stop a whiteboard stroke).
        const container = canvasWrapRef.current;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        const cx = snap.pointer.detected
          ? snap.pointer.clientX
          : rect.left + rect.width / 2;
        const cy = snap.pointer.detected
          ? snap.pointer.clientY
          : rect.top + rect.height / 2;
        const pos = viewportToCanvas(cx, cy, rect, rect.width, rect.height);
        if (!pos.insideCanvas) return;

        // Lower remote button remains Undo on the whiteboard.
        if (handPenDownRef.current) releaseRemotePen();
        else remoteActionStateRef.current = "idle";
        handleUndo();
      }
    });

    // Safety stop if the browser loses focus; key-up no longer ends drawing.
    window.addEventListener("blur", releaseRemotePen);

    return () => {
      unsubSnap();
      unsubRemote();
      window.removeEventListener("blur", releaseRemotePen);
    };
  }, [
    beginStrokeAt,
    commitObjects,
    currentPage.objects,
    extendStrokeAt,
    handleUndo,
    magicPenEnabled,
    magicPenMode,
    pageIdx,
    pages.length,
    penColor,
    presentationMode,
    radialOpen,
    showToast,
    strokeWidth,
    splitView,
    activeDoc?.type,
    toWorldPoint,
    tool,
    openLessonStudio,
  ]);

  const handleStageMouseDown = (
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent>,
  ) => {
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
    } else if (
      tool === "rect" ||
      tool === "circle" ||
      tool === "triangle" ||
      tool === "line" ||
      tool === "arrow"
    ) {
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

  const handleStageMouseMove = (
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent>,
  ) => {
    const pointer = e.target.getStage()?.getPointerPosition();
    if (!pointer) return;
    if (spotlightOn && vision.mode === "MOUSE") {
      const rect = canvasWrapRef.current?.getBoundingClientRect();
      if (rect)
        setSpotlightPos({ x: rect.left + pointer.x, y: rect.top + pointer.y });
    }
    if (!isDrawing) return;
    const world = toWorldPoint(pointer.x, pointer.y);
    extendStrokeAt(world.x, world.y);
  };

  const handleStageMouseUp = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    if (
      magicPenEnabled &&
      tool === "pen" &&
      (magicPenMode === "clean" || magicPenMode === "complete")
    ) {
      const last = currentPage.objects[currentPage.objects.length - 1];
      if (
        last &&
        last.kind === "stroke" &&
        last.tool === "pen" &&
        last.points.length >= 6
      ) {
        const { obj: converted, label } = processMagicStroke(
          last,
          magicPenMode,
        );
        setPages((prev) =>
          prev.map((p, i) =>
            i === pageIdx
              ? { ...p, objects: [...p.objects.slice(0, -1), converted] }
              : p,
          ),
        );
        if (converted.kind === "shape") showToast(label);
      }
    }
  };

  const insertImageToCanvas = (src: string) => {
    const id = `img-${Date.now()}`;
    commitObjects([
      ...currentPage.objects,
      { id, kind: "image", x: 100, y: 80, width: 320, height: 220, src },
    ]);
    setTool("select");
    setSelectedId(id);
    showToast("Image added and selected");
  };

  const toggleRecording = () => {
    if (isRecording) {
      if (recRafRef.current) {
        cancelAnimationFrame(recRafRef.current);
        recRafRef.current = null;
      }
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      showToast("Recording saved");
      return;
    }
    const canvasEl = canvasWrapRef.current?.querySelector("canvas");
    setRecSeconds(0);
    recStartRef.current = Date.now();
    if (!canvasEl || typeof MediaRecorder === "undefined") {
      setIsRecording(true);
      showToast("Capture started (Simulation)");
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
          if (
            compCanvas.width !== canvasEl.width ||
            compCanvas.height !== canvasEl.height
          ) {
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
        const durationSec = Math.max(
          1,
          Math.round((Date.now() - recStartRef.current) / 1000),
        );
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
      showToast("Recording started (REC)");
    } catch {
      setIsRecording(true);
      showToast("Capture started (Simulation)");
    }
  };

  const handleVisionModeChange = async (nextMode: VisionMode) => {
    const res = await visionBridge.setMode(nextMode);
    if (nextMode === "REMOTE") setAccent("blue");
    else setAccent("emerald");
    showToast(res.message);
  };

  const runAiAction = async (action: string) => {
    setAiLoading(true);
    try {
      const reply = await AiService.chat(
        [
          {
            role: "user",
            content: `Action demandée : ${action}\n\nQuestion / Sujet : ${aiPrompt || currentPage.title}`,
          },
        ],
        { context: { action, docName: activeDoc?.name } },
      );
      setAiReply(reply);
    } catch (err: any) {
      setAiReply(err?.message ?? "Erreur IA.");
    } finally {
      setAiLoading(false);
    }
  };

  const gridLines = useMemo(() => {
    if (!showGrid) return null;
    const dots: React.ReactNode[] = [];
    for (let x = 0; x <= 1600; x += 36) {
      for (let y = 0; y <= 1000; y += 36) {
        dots.push(
          <Circle
            key={`d-${x}-${y}`}
            x={x}
            y={y}
            radius={1.2}
            fill="#CBD5E1"
          />,
        );
      }
    }
    return dots;
  }, [showGrid]);

  const handleSelectColor = useCallback(
    (hex: string) => {
      setPenColor(hex);
      setRecentColors((prev) =>
        [
          hex,
          ...prev.filter((c) => c.toLowerCase() !== hex.toLowerCase()),
        ].slice(0, 5),
      );
      if (tool === "eraser" || tool === "select" || tool === "pan") {
        setTool("pen");
      }
    },
    [tool],
  );

  // Keyboard shortcuts: M for Magic Radial Menu, Escape to close or exit presentation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Escape") {
        if (presentationMode) {
          setPresentationMode(false);
          if (document.fullscreenElement)
            document.exitFullscreen?.().catch(() => {});
        } else if (radialOpen) {
          setRadialOpen(false);
        }
      } else if (e.key.toLowerCase() === "m") {
        setRadialInitialPanel(null);
        setRadialOpen((o) => !o);
      } else if (e.key.toLowerCase() === "h" && !presentationMode) {
        const allHidden = headerHidden && leftDockHidden && bottomBarHidden;
        setHeaderHidden(!allHidden);
        setLeftDockHidden(!allHidden);
        setBottomBarHidden(!allHidden);
        showToast(
          allHidden ? "Toolbars shown" : "Zen Mode enabled (H key)",
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    presentationMode,
    radialOpen,
    headerHidden,
    leftDockHidden,
    bottomBarHidden,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem("sc_ml_header_hidden", headerHidden ? "1" : "0");
    } catch {}
  }, [headerHidden]);

  useEffect(() => {
    try {
      localStorage.setItem("sc_ml_left_hidden", leftDockHidden ? "1" : "0");
    } catch {}
  }, [leftDockHidden]);

  useEffect(() => {
    try {
      localStorage.setItem("sc_ml_bottom_hidden", bottomBarHidden ? "1" : "0");
    } catch {}
  }, [bottomBarHidden]);

  // Auto-hide presentation controls after 3s of pointer inactivity
  useEffect(() => {
    if (!presentationMode) {
      setPresIdle(false);
      return;
    }
    let timer = window.setTimeout(() => setPresIdle(true), 3000);
    const wake = () => {
      setPresIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setPresIdle(true), 3000);
    };
    window.addEventListener("pointermove", wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
    };
  }, [presentationMode]);

  return (
    <div className="relative h-screen w-screen overflow-hidden text-[var(--ml-text)]">
      {/* Hidden Image Upload Input */}
      <input
        ref={fileImgInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) insertImageToCanvas(URL.createObjectURL(f));
          e.target.value = "";
        }}
      />

      {/* ==================== TOP FLOATING MAGIC LIGHT HEADER ==================== */}
      {!presentationMode && (
        <>
          <header
            className={`ml-glass ml-3d-top fixed left-4 right-4 top-3 z-30 flex h-[60px] items-center justify-between rounded-[30px] px-3.5 ${
              headerHidden ? "ml-hidden" : ""
            }`}
          >
            {/* Left: Logo + Status */}
            <div className="flex items-center gap-2.5">
              <div className="flex items-center gap-2.5">
                <GraduationCap className="h-8 w-8 text-[var(--ml-primary)]" />
                <div className="hidden leading-tight sm:block">
                  <b className="block text-sm font-bold text-[var(--ml-text)]">
                    Smart Classroom
                  </b>
                  <small className="text-[11px] text-[var(--ml-muted)]">
                    Interactive Whiteboard
                  </small>
                </div>
              </div>
              <button
                type="button"
                data-hand-target=""
                data-action="top:camera"
                onClick={() => setOpenCameraPanel(!openCameraPanel)}
                className="flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--ml-border)] bg-[var(--ml-surface)]/80 px-2.5 py-1 text-xs font-medium text-[var(--ml-muted)] transition hover:border-[var(--ml-primary)]"
                title="Camera & tracking status"
              >
                <span className="h-2 w-2 rounded-full bg-[#22c55e]" />
                <span className="hidden md:inline">
                  {vision.hasCamera
                    ? "Online · Camera"
                    : `En ligne · ${vision.mode}`}
                </span>
              </button>
              <VoiceStatusIndicator
                wakeState={globalVoice.wakeState}
                wakeDetail={globalVoice.wakeDetail}
                wakePhrase={globalVoice.settings.wakePhrase}
                voiceOutputEnabled={globalVoice.settings.voiceOutputEnabled}
                onTogglePause={() => void globalVoice.togglePauseWake()}
                onToggleMute={globalVoice.toggleMuteOutput}
                onOpenSettings={() => {
                  setOpenAi(true);
                  setOpenSettingsTick((t) => t + 1);
                }}
              />
            </div>

            {/* Center: SegmentedSwitch (Édition / Presentation) */}
            <div className="relative hidden rounded-[26px] border border-[var(--ml-border)] bg-[var(--ml-surface)] p-1 sm:flex">
              <div
                className="ml-gradient-bg absolute bottom-1 left-1 top-1 w-[calc(50%-4px)] rounded-[22px] transition-transform duration-300"
                style={{
                  transitionTimingFunction: "var(--ease-spring)",
                  transform: presentationMode
                    ? "translateX(100%)"
                    : "translateX(0%)",
                }}
              />
              <button
                type="button"
                data-hand-target=""
                data-action="top:tableau"
                onClick={() => {
                  setPresentationMode(false);
                  setOpenLibrary(false);
                }}
                className={`relative z-10 flex h-[36px] w-[112px] cursor-pointer items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
                  !presentationMode ? "text-white" : "text-[var(--ml-muted)]"
                }`}
              >
                <Pen className="h-3.5 w-3.5" /> Édition
              </button>
              <button
                type="button"
                data-hand-target=""
                data-action="top:presentation"
                onClick={() => {
                  setRadialOpen(false);
                  setOpenLibrary(false);
                  setPresentationMode(true);
                  document.documentElement
                    .requestFullscreen?.()
                    .catch(() => {});
                }}
                className={`relative z-10 flex h-[36px] w-[112px] cursor-pointer items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
                  presentationMode ? "text-white" : "text-[var(--ml-muted)]"
                }`}
              >
                <Play className="h-3.5 w-3.5" /> Presentation
              </button>
            </div>

            {/* Right: Undo, Redo, Fullscreen, Theme, Avatar, Hide */}
            <div className="flex items-center gap-1.5 sc-action-group">
              <button
                type="button"
                data-hand-target=""
                data-action="top:undo"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Annuler (Ctrl+Z)"
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[14px] border border-[var(--ml-border)] bg-[var(--ml-surface)] text-[var(--ml-text)] transition hover:-translate-y-0.5 hover:shadow-[var(--ml-shadow-sm)] disabled:opacity-40"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                data-hand-target=""
                data-action="top:redo"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redoner (Ctrl+Y)"
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[14px] border border-[var(--ml-border)] bg-[var(--ml-surface)] text-[var(--ml-text)] transition hover:-translate-y-0.5 hover:shadow-[var(--ml-shadow-sm)] disabled:opacity-40"
              >
                <Redo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                data-hand-target=""
                data-action="top:download"
                onClick={() => {
                  const stage = stageRef.current;
                  if (!stage) return;
                  const dataUrl = stage.toDataURL({ pixelRatio: 2 });
                  const img = new window.Image();
                  img.onload = () => {
                    const off = document.createElement("canvas");
                    off.width = img.width;
                    off.height = img.height;
                    const ctx = off.getContext("2d");
                    if (ctx) {
                      ctx.fillStyle =
                        resolvedTheme === "dark" ? "#101128" : "#ffffff";
                      ctx.fillRect(0, 0, off.width, off.height);
                      ctx.drawImage(img, 0, 0);
                    }
                    const a = document.createElement("a");
                    a.href = off.toDataURL("image/png");
                    a.download = `${(currentPage.title || "tableau").replace(/\s+/g, "_")}.png`;
                    a.click();
                    showToast("Whiteboard page downloaded (PNG)");
                  };
                  img.src = dataUrl;
                }}
                title="Download whiteboard page (PNG)"
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[14px] border border-[var(--ml-border)] bg-[var(--ml-surface)] text-[var(--ml-text)] transition hover:-translate-y-0.5 hover:shadow-[var(--ml-shadow-sm)]"
              >
                <Download className="h-4 w-4" />
              </button>
              <button
                type="button"
                data-hand-target=""
                data-action="top:fullscreen"
                onClick={() => {
                  if (document.fullscreenElement) {
                    document.exitFullscreen?.().catch(() => {});
                  } else {
                    document.documentElement
                      .requestFullscreen?.()
                      .catch(() => showToast("Fullscreen is unavailable here"));
                  }
                }}
                title="Fullscreen"
                className="hidden h-10 w-10 cursor-pointer items-center justify-center rounded-[14px] border border-[var(--ml-border)] bg-[var(--ml-surface)] text-[var(--ml-text)] transition hover:-translate-y-0.5 hover:shadow-[var(--ml-shadow-sm)] md:flex"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                data-hand-target=""
                data-action="top:theme"
                onClick={() =>
                  setTheme(resolvedTheme === "dark" ? "light" : "dark")
                }
                title="Light / dark theme"
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[14px] border border-[var(--ml-border)] bg-[var(--ml-surface)] text-[var(--ml-text)] transition hover:-translate-y-0.5 hover:shadow-[var(--ml-shadow-sm)]"
              >
                {resolvedTheme === "dark" ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </button>
              <div className="ml-gradient-bg hidden h-10 w-10 items-center justify-center rounded-full text-sm font-bold sm:flex">
                R
              </div>
              <button
                type="button"
                data-hand-target=""
                data-action="top:hide-header"
                onClick={() => setHeaderHidden(true)}
                title="Masquer le header (H)"
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[14px] border border-[var(--ml-border)] bg-[var(--ml-surface)] text-[var(--ml-text)] transition hover:-translate-y-0.5 hover:text-[var(--ml-primary)]"
              >
                <ChevronUp className="h-4 w-4" />
              </button>
            </div>
          </header>

          {/* 3D Crystal Top Pill to summon Header */}
          {headerHidden && (
            <button
              type="button"
              data-hand-target=""
              data-action="top:show-header"
              onClick={() => setHeaderHidden(false)}
              title="Afficher le header (H)"
              className="ml-edge-pill ml-animate-up fixed left-1/2 top-0 z-30 flex h-9 -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-b-[20px] border-t-0 px-5 text-xs font-semibold text-[var(--ml-primary)]"
            >
              <ChevronDown className="h-4 w-4" />
              <span>Menu</span>
            </button>
          )}
        </>
      )}

      {/* ==================== MAIN FULL-SCREEN STAGE ==================== */}
      <div className="relative flex h-full w-full">
        {/* Floating Left Library Panel (when opened) */}
        {openLibrary && !presentationMode && (
          <div className="fixed bottom-20 left-4 top-[88px] z-40 ml-animate-up">
            <LibraryFloatingPanel
              onClose={() => setOpenLibrary(false)}
              onToast={showToast}
              onOpenDocument={(docId) => {
                setDocsVersion((v) => v + 1);
                setActiveDocId(docId);
                setPdfFocusMode(false);
                setSplitView(true);
                setOpenLibrary(false);
                showToast("Document ouvert en Mode Double");
              }}
            />
          </div>
        )}

        {/* Full-screen Whiteboard Area */}
        <div className="relative flex h-full w-full min-w-0 flex-1 overflow-hidden">
          {/* LEFT FLOATING DOCK (IA + Attendance + Tirage + Record + Repli + Masquer 3D) */}
          {!presentationMode && (
            <>
              <nav
                aria-label="Teaching tools"
                className={`ml-glass ml-3d-left fixed left-4 top-[92px] z-30 flex flex-col gap-1.5 rounded-[26px] p-2 ${
                  dockCollapsed ? "w-[60px]" : "w-[76px]"
                } ${leftDockHidden ? "ml-hidden" : ""}`}
              >
                {(
                  [
                    {
                      id: "ai",
                      label: "IA",
                      icon: <Sparkles className="h-5 w-5" />,
                      active: openAi,
                      onClick: () => setOpenAi(!openAi),
                      actionId: "dock:ai",
                    },
                    {
                      id: "lesson",
                      label: "Lessons",
                      icon: <BookOpen className="h-5 w-5" />,
                      active: openLessonStudio,
                      onClick: () => {
                        setOpenLessonStudio((value) => !value);
                        setRadialOpen(false);
                        remoteActionStateRef.current = "idle";
                        if (handPenDownRef.current) {
                          handPenDownRef.current = false;
                          setIsDrawing(false);
                        }
                      },
                      actionId: "dock:lesson",
                    },
                    {
                      id: "qr",
                      label: "Attendance",
                      icon: <QrCode className="h-5 w-5" />,
                      active: openAttendance,
                      onClick: () => setOpenAttendance(!openAttendance),
                      actionId: "dock:qr",
                    },
                    {
                      id: "live",
                      label: live.status === "open" ? `Direct · ${live.students.length}` : "Direct",
                      icon: <Radio className="h-5 w-5" />,
                      active: openLive || live.status === "open",
                      danger: live.students.some((st) => st.handRaised),
                      onClick: () => setOpenLive(!openLive),
                      actionId: "dock:live",
                    },
                    {
                      id: "picker",
                      label: "Tirage",
                      icon: <Dices className="h-5 w-5" />,
                      active: openPicker,
                      onClick: () => setOpenPicker(!openPicker),
                      actionId: "dock:picker",
                    },
                    {
                      id: "rec",
                      label: isRecording ? "REC" : "Record",
                      icon: <Video className="h-5 w-5" />,
                      active: isRecording || Boolean(openRecTimer),
                      danger: isRecording,
                      onClick: () =>
                        setOpenRecTimer(openRecTimer ? null : "rec"),
                      actionId: "dock:rec",
                    },
                    {
                      id: "magicpen",
                      label: "Magic Pen",
                      icon: <Wand2 className="h-5 w-5" />,
                      active: magicPenEnabled,
                      onClick: () => {
                        const next = !magicPenEnabled;
                        setMagicPenEnabled(next);
                        if (next) setTool("pen");
                        showToast(
                          next ? "Magic Pen activé ✨" : "Magic Pen désactivé",
                        );
                      },
                      actionId: "dock:magicpen",
                    },
                  ] as Array<{
                    id: string;
                    label: string;
                    icon: React.ReactNode;
                    active: boolean;
                    danger?: boolean;
                    onClick: () => void;
                    actionId: string;
                  }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-hand-target=""
                    data-action={item.actionId}
                    onClick={item.onClick}
                    title={item.label}
                    className={`sc-transition flex w-full cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[18px] ${
                      dockCollapsed ? "h-[46px]" : "h-[60px]"
                    } ${
                      item.danger
                        ? "bg-rose-600 text-white shadow-[0_8px_20px_rgba(225,29,72,0.45)] animate-pulse"
                        : item.active
                          ? "ml-gradient-bg"
                          : "text-[var(--ml-muted)] hover:bg-[var(--ml-border)]/40 hover:text-[var(--ml-text)]"
                    }`}
                  >
                    {item.icon}
                    {!dockCollapsed && (
                      <span className="text-[11px] font-medium leading-tight">
                        {item.label}
                      </span>
                    )}
                  </button>
                ))}
                <div className="flex items-center gap-1 pt-0.5">
                  <button
                    type="button"
                    data-hand-target=""
                    data-action="dock:collapse"
                    onClick={() => setDockCollapsed((c) => !c)}
                    title={dockCollapsed ? "Expand" : "Compact"}
                    className="flex h-[34px] flex-1 cursor-pointer items-center justify-center rounded-[12px] text-[var(--ml-muted)] transition hover:bg-[var(--ml-border)]/40 hover:text-[var(--ml-text)]"
                  >
                    <ChevronLeft
                      className={`h-4 w-4 transition-transform duration-300 ${dockCollapsed ? "rotate-180" : ""}`}
                    />
                  </button>
                  <button
                    type="button"
                    data-hand-target=""
                    data-action="dock:hide-left"
                    onClick={() => setLeftDockHidden(true)}
                    title="Masquer la barre gauche (H)"
                    className="flex h-[34px] flex-1 cursor-pointer items-center justify-center rounded-[12px] text-[var(--ml-muted)] transition hover:bg-[var(--ml-border)]/40 hover:text-[var(--ml-primary)]"
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                  </button>
                </div>
              </nav>

              {/* 3D Magic Pen Categories Floating Capsule (when Magic Pen is active) */}
              {magicPenEnabled && !leftDockHidden && (
                <div
                  className={`ml-glass ml-animate-pop fixed top-[92px] z-30 flex flex-col gap-1.5 rounded-[22px] p-2 ${
                    dockCollapsed ? "left-[86px]" : "left-[102px]"
                  }`}
                >
                  <span className="px-2 pt-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--ml-primary)]">
                    Magic Pen
                  </span>
                  {(
                    [
                      {
                        id: "clean",
                        label: "Magic Clean",
                        desc: "Nettoie & redresse",
                      },
                      {
                        id: "complete",
                        label: "Magic Complete",
                        desc: "Complete the shapes",
                      },
                      {
                        id: "glow",
                        label: "Magic Glow",
                        desc: "Glowing neon",
                      },
                      {
                        id: "rainbow",
                        label: "Magic Rainbow",
                        desc: "Arc-en-ciel",
                      },
                    ] as { id: MagicPenMode; label: string; desc: string }[]
                  ).map((mp) => (
                    <button
                      key={mp.id}
                      type="button"
                      data-hand-target=""
                      data-action={`magicpen:${mp.id}`}
                      onClick={() => {
                        setMagicPenMode(mp.id);
                        setTool("pen");
                        showToast(`${mp.label} activé`);
                      }}
                      className={`sc-transition flex cursor-pointer flex-col items-start rounded-[14px] px-3 py-1.5 text-left ${
                        magicPenMode === mp.id
                          ? "ml-gradient-bg"
                          : "text-[var(--ml-text)] hover:bg-[var(--ml-border)]/40"
                      }`}
                    >
                      <span className="text-xs font-semibold leading-tight">
                        {mp.label}
                      </span>
                      <span
                        className={`text-[10px] ${magicPenMode === mp.id ? "text-white/80" : "text-[var(--ml-muted)]"}`}
                      >
                        {mp.desc}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* 3D Crystal Edge Pill to summon Left Dock */}
              {leftDockHidden && (
                <button
                  type="button"
                  data-hand-target=""
                  data-action="dock:show-left"
                  onClick={() => setLeftDockHidden(false)}
                  title="Afficher la barre gauche (H)"
                  className="ml-edge-pill ml-animate-pop fixed left-0 top-[156px] z-30 flex h-14 w-9 cursor-pointer items-center justify-center rounded-r-[20px] border-l-0 text-[var(--ml-primary)]"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}
            </>
          )}

          {/* Split View PDF Reader */}
          {splitView && !presentationMode && (
            <div
              style={{ width: pdfFocusMode ? "100%" : `${splitRatio}%` }}
              className={`h-full shrink-0 min-w-0 flex flex-col ${headerHidden ? "pt-0" : "pt-[84px]"} ${bottomBarHidden ? "pb-0" : "pb-[76px]"} bg-[var(--ml-surface)] ${pdfFocusMode ? "border-0" : "border-r border-[var(--ml-border)]"} ${dockCollapsed ? "pl-[88px]" : "pl-[104px]"}`}
            >
              {!pdfFocusMode && (
                <div className="bg-[var(--ml-bg)] px-2.5 py-1.5 border-b border-[var(--ml-border)] flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-[var(--ml-muted)]">
                      Mode Double :
                    </span>
                    {([30, 50, 70] as const).map((r) => (
                      <Button
                        key={r}
                        size="sm"
                        variant={splitRatio === r ? "primary" : "secondary"}
                        onClick={() => setSplitRatio(r)}
                      >
                        {r}%
                      </Button>
                    ))}
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setPdfFocusMode(false);
                      setSplitView(false);
                    }}
                    aria-label="Fermer le mode double"
                  >
                    <PanelRightClose className="w-4 h-4" />
                  </Button>
                </div>
              )}
              <div className="flex-1 min-h-0">
                <PdfViewerPanel
                  doc={activeDoc}
                  onExtractImageToCanvas={insertImageToCanvas}
                  onPageTextExtracted={setPdfPageText}
                  onPagePreviewChange={setLiveDocPreview}
                  focusMode={pdfFocusMode}
                  onFocusModeChange={setPdfFocusMode}
                />
              </div>
            </div>
          )}

          {/* CENTRAL INFINITE KONVA CANVAS */}
          <div
            ref={canvasWrapRef}
            className={`ml-stage-dots flex-1 min-w-0 h-full relative overflow-hidden ${pdfFocusMode ? "hidden" : ""}`}
          >
            {/* Magic Light Empty State Hero */}
            {currentPage.objects.length === 0 &&
              !presentationMode &&
              !splitView &&
              !openLibrary && (
                <div className="pointer-events-none absolute left-1/2 top-[44%] z-10 w-[min(440px,86%)] -translate-x-1/2 -translate-y-1/2 text-center transition-opacity duration-300">
                  <GraduationCap
                    className="mx-auto h-[108px] w-[108px] text-[var(--ml-primary)] opacity-90"
                    strokeWidth={1.2}
                  />
                  <h1 className="my-2 text-[clamp(22px,4vw,32px)] font-extrabold text-[var(--ml-text)]">
                    Bienvenue dans Smart Classroom{" "}
                    <em className="not-italic bg-[var(--ml-gradient)] bg-clip-text text-transparent">
                      Smart Classroom
                    </em>
                  </h1>
                </div>
              )}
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
                if (tool === "pan")
                  setStagePos({ x: e.target.x(), y: e.target.y() });
              }}
              onMouseDown={handleStageMouseDown}
              onMouseMove={handleStageMouseMove}
              onMouseUp={handleStageMouseUp}
              onTouchStart={handleStageMouseDown}
              onTouchMove={handleStageMouseMove}
              onTouchEnd={handleStageMouseUp}
            >
              <Layer ref={layerRef}>
                {gridLines}
                {currentPage.objects.map((obj) => {
                  if (obj.kind === "stroke") {
                    if (hasLessonCanvasObjects) return null; // strokes are drawn on the transparent annotation layer above lesson widgets
                    const isGlow = obj.magicEffect === "glow";
                    const isRainbow = obj.magicEffect === "rainbow";
                    return (
                      <Line
                        key={obj.id}
                        id={obj.id}
                        points={obj.points}
                        stroke={isRainbow ? undefined : obj.color}
                        strokeLinearGradientStartPoint={
                          isRainbow
                            ? { x: obj.points[0] ?? 0, y: obj.points[1] ?? 0 }
                            : undefined
                        }
                        strokeLinearGradientEndPoint={
                          isRainbow
                            ? {
                                x: obj.points[obj.points.length - 2] ?? 200,
                                y: obj.points[obj.points.length - 1] ?? 200,
                              }
                            : undefined
                        }
                        strokeLinearGradientColorStops={
                          isRainbow
                            ? [
                                0,
                                "#6d4df2",
                                0.25,
                                "#3b82f6",
                                0.5,
                                "#10b981",
                                0.75,
                                "#f59e0b",
                                1,
                                "#ec4899",
                              ]
                            : undefined
                        }
                        shadowColor={isGlow ? obj.color : undefined}
                        shadowBlur={isGlow ? 18 : 0}
                        shadowOpacity={isGlow ? 0.85 : 0}
                        strokeWidth={obj.strokeWidth}
                        opacity={obj.opacity}
                        dash={obj.dash}
                        tension={0.4}
                        lineCap="round"
                        lineJoin="round"
                        x={obj.x ?? 0}
                        y={obj.y ?? 0}
                        rotation={obj.rotation ?? 0}
                        hitStrokeWidth={18}
                        draggable={tool === "select" && !obj.locked}
                        globalCompositeOperation={
                          obj.tool === "eraser"
                            ? "destination-out"
                            : "source-over"
                        }
                        onMouseDown={() => {
                          if (tool === "select") setSelectedId(obj.id);
                        }}
                        onTouchStart={() => {
                          if (tool === "select") setSelectedId(obj.id);
                        }}
                        onDblClick={() => {
                          setTool("select");
                          setSelectedId(obj.id);
                        }}
                        onDblTap={() => {
                          setTool("select");
                          setSelectedId(obj.id);
                        }}
                        onClick={() => {
                          if (tool === "eraser") {
                            commitObjects(
                              currentPage.objects.filter(
                                (o) => o.id !== obj.id,
                              ),
                            );
                          } else if (tool === "select") {
                            setSelectedId(obj.id);
                          }
                        }}
                        onDragStart={() => handleObjectDragStart(obj.id)}
                        onDragMove={handleObjectDragMove}
                        onDragEnd={(e) => handleObjectDragEnd(obj.id, e)}
                      />
                    );
                  }
                  if (obj.kind === "shape") {
                    const selectObj = () => {
                      if (tool === "select") setSelectedId(obj.id);
                    };
                    const quickSelect = () => {
                      setTool("select");
                      setSelectedId(obj.id);
                    };
                    const common = {
                      id: obj.id,
                      x: obj.x,
                      y: obj.y,
                      rotation: obj.rotation ?? 0,
                      stroke: obj.stroke,
                      strokeWidth: obj.strokeWidth,
                      draggable: tool === "select" && !obj.locked,
                      onMouseDown: selectObj,
                      onTouchStart: selectObj,
                      onClick: selectObj,
                      onTap: selectObj,
                      onDblClick: quickSelect,
                      onDblTap: quickSelect,
                      onDragStart: () => handleObjectDragStart(obj.id),
                      onDragMove: handleObjectDragMove,
                      onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) =>
                        handleObjectDragEnd(obj.id, e),
                      onTransformEnd: (e: Konva.KonvaEventObject<Event>) =>
                        handleObjectTransformEnd(obj, e.target),
                    };
                    if (obj.shapeType === "rect")
                      return (
                        <Rect
                          key={obj.id}
                          {...common}
                          width={obj.width}
                          height={obj.height}
                          cornerRadius={10}
                        />
                      );
                    if (obj.shapeType === "circle")
                      return (
                        <Circle
                          key={obj.id}
                          {...common}
                          radius={obj.width / 2}
                        />
                      );
                    if (obj.shapeType === "triangle")
                      return (
                        <RegularPolygon
                          key={obj.id}
                          {...common}
                          sides={3}
                          radius={obj.width / 2}
                        />
                      );
                    if (obj.shapeType === "line")
                      return (
                        <Line
                          key={obj.id}
                          {...common}
                          points={[0, 0, obj.width, obj.height]}
                          lineCap="round"
                        />
                      );
                    return (
                      <Arrow
                        key={obj.id}
                        {...common}
                        points={[0, 0, obj.width, obj.height]}
                        fill={obj.stroke}
                      />
                    );
                  }
                  if (obj.kind === "text") {
                    const selectObj = () => {
                      if (tool === "select") setSelectedId(obj.id);
                    };
                    const quickSelect = () => {
                      setTool("select");
                      setSelectedId(obj.id);
                    };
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
                        fill={readableCanvasTextFill(obj.fill, resolvedTheme === "dark")}
                        draggable={tool === "select"}
                        onMouseDown={selectObj}
                        onTouchStart={selectObj}
                        onClick={selectObj}
                        onTap={selectObj}
                        onDblClick={quickSelect}
                        onDblTap={quickSelect}
                        onDragStart={() => handleObjectDragStart(obj.id)}
                        onDragMove={handleObjectDragMove}
                        onDragEnd={(e) => handleObjectDragEnd(obj.id, e)}
                        onTransformEnd={(e) =>
                          handleObjectTransformEnd(obj, e.target)
                        }
                      />
                    );
                  }
                  if (obj.kind === "sticky") {
                    const selectObj = () => {
                      if (tool === "select") setSelectedId(obj.id);
                    };
                    const quickSelect = () => {
                      setTool("select");
                      setSelectedId(obj.id);
                    };
                    return (
                      <Group
                        key={obj.id}
                        id={obj.id}
                        x={obj.x}
                        y={obj.y}
                        rotation={obj.rotation ?? 0}
                        draggable={tool === "select"}
                        onMouseDown={selectObj}
                        onTouchStart={selectObj}
                        onClick={selectObj}
                        onTap={selectObj}
                        onDblClick={quickSelect}
                        onDblTap={quickSelect}
                        onDragStart={() => handleObjectDragStart(obj.id)}
                        onDragMove={handleObjectDragMove}
                        onDragEnd={(e) => handleObjectDragEnd(obj.id, e)}
                        onTransformEnd={(e) =>
                          handleObjectTransformEnd(obj, e.target)
                        }
                      >
                        <Rect
                          width={obj.width}
                          height={obj.height}
                          fill={obj.bgColor}
                          cornerRadius={12}
                          shadowBlur={10}
                          shadowOpacity={0.12}
                        />
                        <KonvaText
                          text={obj.text}
                          x={14}
                          y={14}
                          width={obj.width - 28}
                          fontSize={15}
                          lineHeight={1.35}
                          fill="#0F172A"
                        />
                      </Group>
                    );
                  }
                  if (obj.kind === "image") {
                    return (
                      <CanvasImageNode
                        key={obj.id}
                        obj={obj}
                        draggable={tool === "select"}
                        onSelect={() => {
                          if (tool === "select") setSelectedId(obj.id);
                        }}
                        onDblSelect={() => {
                          setTool("select");
                          setSelectedId(obj.id);
                        }}
                        onImageLoaded={() => setImageLoadTick((t) => t + 1)}
                        onDragStart={() => handleObjectDragStart(obj.id)}
                        onDragMove={handleObjectDragMove}
                        onDragEnd={(e) => handleObjectDragEnd(obj.id, e)}
                        onTransformEnd={(e) =>
                          handleObjectTransformEnd(obj, e.target)
                        }
                      />
                    );
                  }
                  return null;
                })}
                <Transformer
                  ref={trRef}
                  rotateEnabled
                  keepRatio={false}
                  padding={6}
                  onTransform={updateSelectedScreenPos}
                  borderStroke="#6d4df2"
                  borderStrokeWidth={2}
                  anchorStroke="#6d4df2"
                  anchorFill="#FFFFFF"
                  anchorSize={10}
                  anchorCornerRadius={3}
                  boundBoxFunc={(oldBox, newBox) =>
                    newBox.width < 20 || newBox.height < 20 ? oldBox : newBox
                  }
                />
              </Layer>
            </Stage>

            {hasLessonCanvasObjects && (
              <>
                <div className="pointer-events-none absolute inset-0 z-[8] overflow-hidden">
                  <div
                    style={{
                      position: "absolute",
                      left: stagePos.x,
                      top: stagePos.y,
                      width: stageSize.width,
                      height: stageSize.height,
                      transform: `scale(${stageScale})`,
                      transformOrigin: "top left",
                      pointerEvents: "none",
                    }}
                  >
                    {lessonCanvasObjects.map((object) => (
                      <LessonCanvasObjectView
                        key={object.id}
                        object={object}
                        scale={stageScale}
                        interactive={tool === "select"}
                        selected={selectedId === object.id}
                        onSelect={() => setSelectedId(object.id)}
                        onUpdate={updateLessonCanvasObject}
                        onDelete={(id) => setLessonDeleteConfirmId(id)}
                        onFloat={(item) =>
                          setFloatingLessonTools((current) => [
                            ...current,
                            item,
                          ])
                        }
                      />
                    ))}
                  </div>
                </div>
                {/* Transparent ink layer: annotations remain visible over embedded lesson tools. */}
                <Stage
                  width={stageSize.width}
                  height={stageSize.height}
                  scaleX={stageScale}
                  scaleY={stageScale}
                  x={stagePos.x}
                  y={stagePos.y}
                  listening={false}
                  style={{
                    position: "absolute",
                    inset: 0,
                    pointerEvents: "none",
                    zIndex: 15,
                  }}
                >
                  <Layer listening={false}>
                    {currentPage.objects.map((obj) => {
                      if (obj.kind === "stroke") {
                        const isGlow = obj.magicEffect === "glow";
                        const isRainbow = obj.magicEffect === "rainbow";
                        return (
                          <Line
                            key={`annotation-${obj.id}`}
                            points={obj.points}
                            stroke={isRainbow ? undefined : obj.color}
                            strokeLinearGradientStartPoint={
                              isRainbow
                                ? {
                                    x: obj.points[0] ?? 0,
                                    y: obj.points[1] ?? 0,
                                  }
                                : undefined
                            }
                            strokeLinearGradientEndPoint={
                              isRainbow
                                ? {
                                    x: obj.points[obj.points.length - 2] ?? 200,
                                    y: obj.points[obj.points.length - 1] ?? 200,
                                  }
                                : undefined
                            }
                            strokeLinearGradientColorStops={
                              isRainbow
                                ? [
                                    0,
                                    "#6d4df2",
                                    0.25,
                                    "#3b82f6",
                                    0.5,
                                    "#10b981",
                                    0.75,
                                    "#f59e0b",
                                    1,
                                    "#ec4899",
                                  ]
                                : undefined
                            }
                            shadowColor={isGlow ? obj.color : undefined}
                            shadowBlur={isGlow ? 18 : 0}
                            shadowOpacity={isGlow ? 0.85 : 0}
                            strokeWidth={obj.strokeWidth}
                            opacity={obj.opacity}
                            dash={obj.dash}
                            tension={0.4}
                            lineCap="round"
                            lineJoin="round"
                            x={obj.x ?? 0}
                            y={obj.y ?? 0}
                            rotation={obj.rotation ?? 0}
                            globalCompositeOperation={
                              obj.tool === "eraser"
                                ? "destination-out"
                                : "source-over"
                            }
                          />
                        );
                      }
                      if (obj.kind === "shape") {
                        const common = {
                          id: `annotation-${obj.id}`,
                          x: obj.x,
                          y: obj.y,
                          rotation: obj.rotation ?? 0,
                          stroke: obj.stroke,
                          strokeWidth: obj.strokeWidth,
                          listening: false,
                        };
                        if (obj.shapeType === "rect")
                          return (
                            <Rect
                              key={`annotation-${obj.id}`}
                              {...common}
                              width={obj.width}
                              height={obj.height}
                              cornerRadius={10}
                              fill={obj.fill}
                            />
                          );
                        if (obj.shapeType === "circle")
                          return (
                            <Circle
                              key={`annotation-${obj.id}`}
                              {...common}
                              radius={obj.width / 2}
                              fill={obj.fill}
                            />
                          );
                        if (obj.shapeType === "triangle")
                          return (
                            <RegularPolygon
                              key={`annotation-${obj.id}`}
                              {...common}
                              sides={3}
                              radius={obj.width / 2}
                              fill={obj.fill}
                            />
                          );
                        if (obj.shapeType === "line")
                          return (
                            <Line
                              key={`annotation-${obj.id}`}
                              {...common}
                              points={[0, 0, obj.width, obj.height]}
                              lineCap="round"
                            />
                          );
                        return (
                          <Arrow
                            key={`annotation-${obj.id}`}
                            {...common}
                            points={[0, 0, obj.width, obj.height]}
                            fill={obj.stroke}
                          />
                        );
                      }
                      if (obj.kind === "text")
                        return (
                          <KonvaText
                            key={`annotation-${obj.id}`}
                            id={`annotation-${obj.id}`}
                            x={obj.x}
                            y={obj.y}
                            rotation={obj.rotation ?? 0}
                            text={obj.text}
                            fontSize={obj.fontSize}
                            fontFamily={obj.fontFamily ?? "Inter, sans-serif"}
                            fontStyle={obj.fontStyle}
                            fill={readableCanvasTextFill(obj.fill, resolvedTheme === "dark")}
                            listening={false}
                          />
                        );
                      if (obj.kind === "sticky")
                        return (
                          <Group
                            key={`annotation-${obj.id}`}
                            x={obj.x}
                            y={obj.y}
                            rotation={obj.rotation ?? 0}
                            listening={false}
                          >
                            <Rect
                              width={obj.width}
                              height={obj.height}
                              fill={obj.bgColor}
                              cornerRadius={12}
                            />
                            <KonvaText
                              text={obj.text}
                              x={14}
                              y={14}
                              width={obj.width - 28}
                              fontSize={15}
                              lineHeight={1.35}
                              fill="#0F172A"
                            />
                          </Group>
                        );
                      if (obj.kind === "image")
                        return (
                          <CanvasImageNode
                            key={`annotation-${obj.id}`}
                            obj={obj}
                            draggable={false}
                            listening={false}
                            onSelect={() => {}}
                            onDragEnd={() => {}}
                          />
                        );
                      return null;
                    })}
                  </Layer>
                </Stage>
              </>
            )}

            {/* BOUTON SUPPRIMER 3D FLOTTANT QUI SUIT L'ÉLÉMENT SÉLECTIONNÉ */}
            {!presentationMode && (selectedId || isDraggingObj) && (
              <button
                ref={trashRef}
                type="button"
                data-hand-target=""
                data-action="canvas:trash"
                aria-label="Delete selected item"
                onClick={() => {
                  if (!selectedId) return;
                  commitObjects(
                    currentPage.objects.filter((o) => o.id !== selectedId),
                  );
                  setSelectedId(null);
                  setSelectedScreenPos(null);
                  showToast("Item deleted");
                }}
                style={{
                  transform: selectedScreenPos
                    ? `translate3d(${selectedScreenPos.x}px, ${selectedScreenPos.y}px, 0) translateX(-50%) ${
                        trashHover
                          ? "scale(1.18)"
                          : isDraggingObj
                            ? "scale(1.06)"
                            : "scale(1)"
                      }`
                    : "translate3d(calc(100vw - 170px), calc(100vh - 120px), 0)",
                  transition: isDraggingObj
                    ? "box-shadow 180ms ease, filter 180ms ease"
                    : "transform 340ms var(--ease-spring), box-shadow 220ms ease",
                  boxShadow: trashHover
                    ? "0 14px 32px rgba(225, 29, 72, 0.58), inset 0 2px 0 rgba(255, 255, 255, 0.45)"
                    : "0 12px 28px rgba(225, 29, 72, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.4)",
                }}
                className={`fixed left-0 top-0 z-40 flex cursor-pointer select-none items-center gap-2 rounded-full border border-white/35 bg-gradient-to-br from-rose-500 via-red-500 to-rose-700 px-4 py-2.5 text-xs font-bold text-white backdrop-blur-md ${
                  trashHover ? "animate-pulse" : "hover:brightness-110"
                }`}
              >
                <Trash2 className="h-4 w-4" />
                <span>{isDraggingObj ? "Release here" : "Supprimer"}</span>
              </button>
            )}
          </div>

          {/* ==================== MAGIC LIGHT BOTTOM CAPSULE, CHIPS & MAGIC ORB ==================== */}
          {!presentationMode && (
            <>
              {/* PageChip (bottom-left) — hidden while the PDF is enlarged */}
              {!pdfFocusMode && (
                <div
                  className={`ml-surface fixed bottom-4 z-30 flex items-center gap-0.5 rounded-[18px] px-2 py-1 transition-all duration-200 ${
                    leftDockHidden
                      ? "left-4"
                      : dockCollapsed
                        ? "left-[88px]"
                        : "left-[104px]"
                  }`}
                >
                  <button
                    type="button"
                    data-hand-target=""
                    data-action="page:prev"
                    onClick={() => {
                      const next = Math.max(0, pageIdx - 1);
                      setPageIdx(next);
                      showToast(`Tableau : Page ${next + 1} / ${pages.length}`);
                    }}
                    disabled={pageIdx === 0}
                    aria-label="Page précédente"
                    className="flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-full text-[var(--ml-text)] transition hover:bg-[var(--ml-border)]/40 disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="px-1 text-[11px] font-bold tabular-nums text-[var(--ml-text)]">
                    {pageIdx + 1} / {pages.length}
                  </span>
                  <button
                    type="button"
                    data-hand-target=""
                    data-action="page:next"
                    onClick={() => {
                      const next = Math.min(pages.length - 1, pageIdx + 1);
                      setPageIdx(next);
                      showToast(`Tableau : Page ${next + 1} / ${pages.length}`);
                    }}
                    disabled={pageIdx === pages.length - 1}
                    aria-label="Page suivante"
                    className="flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-full text-[var(--ml-text)] transition hover:bg-[var(--ml-border)]/40 disabled:opacity-35"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    data-hand-target=""
                    data-action="page:add"
                    onClick={() => {
                      const nextIdx = pages.length;
                      setPages((p) => [
                        ...p,
                        {
                          id: `page-${Date.now()}`,
                          title: `Page ${p.length + 1}`,
                          objects: [],
                        },
                      ]);
                      setPageIdx(nextIdx);
                      setUndoStack([]);
                      setRedoStack([]);
                      setSelectedId(null);
                      showToast(`Page ${nextIdx + 1} créée`);
                    }}
                    aria-label="Nouvelle page"
                    title="Nouvelle page"
                    className="flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-full text-[var(--ml-primary)] transition hover:bg-[var(--ml-border)]/40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    data-hand-target=""
                    data-action="page:delete"
                    onClick={() => setDeletePageConfirm(true)}
                    aria-label="Supprimer la page actuelle"
                    title="Supprimer la page actuelle"
                    className="flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-full text-red-500 transition hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* BottomCapsule (bottom-center: Documents, Mode Double, Spotlight, Presentation + Masquer 3D) */}
              <div
                className={`ml-glass ml-3d-bottom fixed bottom-4 left-1/2 z-30 flex max-w-[calc(100%-32px)] items-center gap-1.5 overflow-x-auto rounded-[30px] p-2 ${
                  bottomBarHidden ? "ml-hidden" : "ml-visible"
                }`}
              >
                <button
                  type="button"
                  data-hand-target=""
                  data-action="dock:documents"
                  onClick={() => setOpenLibrary(!openLibrary)}
                  title="Documents"
                  className={`sc-transition flex h-[46px] cursor-pointer items-center gap-2 rounded-full px-4 text-xs font-semibold ${
                    openLibrary
                      ? "ml-gradient-bg"
                      : "text-[var(--ml-text)] hover:bg-[var(--ml-border)]/40"
                  }`}
                >
                  <FolderOpen className="h-4 w-4" />
                  <span className="hidden sm:inline">Documents</span>
                </button>

                <button
                  type="button"
                  data-hand-target=""
                  data-action="dock:split"
                  onClick={() => {
                    setPdfFocusMode(false);
                    setSplitView(!splitView);
                  }}
                  title="Mode Double"
                  className={`sc-transition flex h-[46px] cursor-pointer items-center gap-2 rounded-full px-4 text-xs font-semibold ${
                    splitView
                      ? "ml-gradient-bg"
                      : "text-[var(--ml-text)] hover:bg-[var(--ml-border)]/40"
                  }`}
                >
                  <Columns2 className="h-4 w-4" />
                  <span className="hidden sm:inline">Mode Double</span>
                </button>

                <button
                  type="button"
                  data-hand-target=""
                  data-action="dock:spotlight"
                  onClick={() => setSpotlightOn(!spotlightOn)}
                  title="Spotlight"
                  className={`sc-transition flex h-[46px] cursor-pointer items-center gap-2 rounded-full px-4 text-xs font-semibold ${
                    spotlightOn
                      ? "ml-gradient-bg"
                      : "text-[var(--ml-text)] hover:bg-[var(--ml-border)]/40"
                  }`}
                >
                  <Focus className="h-4 w-4" />
                  <span className="hidden sm:inline">Spotlight</span>
                </button>

                <button
                  type="button"
                  data-hand-target=""
                  data-action="dock:presentation"
                  onClick={() => {
                    setRadialOpen(false);
                    setOpenLibrary(false);
                    setPresentationMode(true);
                    document.documentElement
                      .requestFullscreen?.()
                      .catch(() => {});
                  }}
                  title="Presentation"
                  className="ml-gradient-bg sc-transition flex h-[46px] cursor-pointer items-center gap-2 rounded-full px-4 text-xs font-semibold"
                >
                  <Play className="h-4 w-4" />
                  <span className="hidden sm:inline">Presentation</span>
                </button>

                <span className="mx-0.5 h-6 w-px bg-[var(--ml-border)]" />

                <button
                  type="button"
                  data-hand-target=""
                  data-action="dock:hide-bottom"
                  onClick={() => setBottomBarHidden(true)}
                  title="Masquer la barre du bas (H)"
                  className="flex h-[40px] w-[40px] shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ml-muted)] transition hover:bg-[var(--ml-border)]/40 hover:text-[var(--ml-primary)]"
                >
                  <ChevronDown className="h-4 w-4" />
                </button>
              </div>

              {/* 3D Crystal Bottom Pill to summon BottomCapsule */}
              {bottomBarHidden && (
                <button
                  type="button"
                  data-hand-target=""
                  data-action="dock:show-bottom"
                  onClick={() => setBottomBarHidden(false)}
                  title="Afficher la barre du bas (H)"
                  className="ml-edge-pill ml-animate-up fixed bottom-0 left-1/2 z-30 flex h-9 -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-t-[20px] border-b-0 px-5 text-xs font-semibold text-[var(--ml-primary)]"
                >
                  <ChevronUp className="h-4 w-4" />
                  <span>Outils</span>
                </button>
              )}

              {/* ZoomChip (bottom-right) — hidden while the PDF is enlarged */}
              {!pdfFocusMode && (
                <div className="ml-surface fixed bottom-4 right-[90px] z-30 hidden items-center gap-1 rounded-[22px] px-2.5 py-1.5 md:flex">
                  <button
                    type="button"
                    data-hand-target=""
                    data-action="zoom:out"
                    onClick={() =>
                      setStageScale((s) => Math.max(0.4, s - 0.15))
                    }
                    aria-label="Zoom -"
                    className="flex h-[34px] w-[34px] cursor-pointer items-center justify-center rounded-full text-[var(--ml-text)] transition hover:bg-[var(--ml-border)]/40"
                  >
                    <ZoomOut className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStageScale(1);
                      setStagePos({ x: 0, y: 0 });
                    }}
                    title="Reset zoom"
                    className="cursor-pointer px-1.5 text-xs font-bold tabular-nums text-[var(--ml-text)]"
                  >
                    {Math.round(stageScale * 100)}%
                  </button>
                  <button
                    type="button"
                    data-hand-target=""
                    data-action="zoom:in"
                    onClick={() =>
                      setStageScale((s) => Math.min(2.5, s + 0.15))
                    }
                    aria-label="Zoom +"
                    className="flex h-[34px] w-[34px] cursor-pointer items-center justify-center rounded-full text-[var(--ml-text)] transition hover:bg-[var(--ml-border)]/40"
                  >
                    <ZoomIn className="h-4 w-4" />
                  </button>
                </div>
              )}
            </>
          )}

          {/* MagicOrb (3D draggable anywhere on the board; available in Edition & Presentation) */}
          {!radialOpen && (
            <button
              type="button"
              data-hand-target=""
              data-action="magic:orb"
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                orbDragRef.current = {
                  px: e.clientX,
                  py: e.clientY,
                  ox: orbPos.x,
                  oy: orbPos.y,
                  moved: false,
                };
                setDraggingOrb(true);
              }}
              onPointerMove={(e) => {
                const st = orbDragRef.current;
                if (!st) return;
                const dx = e.clientX - st.px;
                const dy = e.clientY - st.py;
                if (Math.hypot(dx, dy) > 6) st.moved = true;
                if (st.moved) {
                  const vw = window.innerWidth;
                  const vh = window.innerHeight;
                  setOrbPos({
                    x: Math.max(12, Math.min(vw - 72, st.ox + dx)),
                    y: Math.max(12, Math.min(vh - 72, st.oy + dy)),
                  });
                }
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                const st = orbDragRef.current;
                orbDragRef.current = null;
                setDraggingOrb(false);
                if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
                if (st?.moved) {
                  ignoreOrbClickRef.current = true;
                  try {
                    localStorage.setItem(
                      "sc_ml_orb_pos",
                      JSON.stringify(orbPos),
                    );
                  } catch {}
                }
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (ignoreOrbClickRef.current) {
                  ignoreOrbClickRef.current = false;
                  return;
                }
                setRadialInitialPanel(null);
                setRadialPos({ x: orbPos.x + 30, y: orbPos.y + 30 });
                setRadialOpen(true);
              }}
              style={{
                left: `${orbPos.x}px`,
                top: `${orbPos.y}px`,
                transform: draggingOrb ? "scale(1.14)" : undefined,
                transition: draggingOrb
                  ? "box-shadow 180ms ease"
                  : "left 300ms var(--ease-spring), top 300ms var(--ease-spring), transform 220ms var(--ease-spring)",
              }}
              title="Magic menu (M) · Drag to move"
              className={`ml-orb fixed z-[61] flex h-[60px] w-[60px] items-center justify-center rounded-full text-white ${
                draggingOrb ? "cursor-grabbing" : "cursor-grab"
              }`}
            >
              <Wand2 className="h-6 w-6 drop-shadow" />
            </button>
          )}

          {/* Radial Magic Menu + ToolPanel */}
          <RadialMenu
            open={radialOpen}
            onClose={() => setRadialOpen(false)}
            position={radialPos}
            onMovePosition={(pos) => {
              setRadialPos(pos);
              const nextOrb = { x: pos.x - 30, y: pos.y - 30 };
              setOrbPos(nextOrb);
              try {
                localStorage.setItem("sc_ml_orb_pos", JSON.stringify(nextOrb));
              } catch {}
            }}
            activeTool={tool}
            onSelectTool={(t) => setTool(t)}
            penColor={penColor}
            onSelectColor={handleSelectColor}
            recentColors={recentColors}
            strokeWidth={strokeWidth}
            onChangeStrokeWidth={setStrokeWidth}
            penDashed={penDashed}
            onChangePenDashed={setPenDashed}
            textFontFamily={textFontFamily}
            onChangeTextFontFamily={setTextFontFamily}
            textFontSize={textFontSize}
            onChangeTextFontSize={setTextFontSize}
            textBold={textBold}
            onToggleTextBold={() => setTextBold((b) => !b)}
            textItalic={textItalic}
            onToggleTextItalic={() => setTextItalic((i) => !i)}
            onTriggerImageUpload={() => fileImgInputRef.current?.click()}
            onTriggerPdfUpload={() => setSplitView(true)}
            onAddPostIt={() => setTool("sticky")}
            onToast={showToast}
            initialPanel={radialInitialPanel}
          />
        </div>

        {/* ==================== FLOATING CONTEXTUAL WINDOWS ==================== */}
        {!presentationMode && (openAi || openAttendance || openPicker || openRecTimer || openCameraPanel || openLive) && (
          <div className="fixed right-4 top-[84px] z-40 flex flex-col gap-3 items-end max-h-[calc(100vh-105px)] overflow-y-auto pointer-events-none">
            <div className="pointer-events-auto flex flex-col gap-3 items-end">
              {openAi && (
                <AiFloatingPanel
                  contextTitle={activeDoc ? activeDoc.name : currentPage.title}
                  wakeGreetingTick={wakeGreetingTick}
                  openSettingsTick={openSettingsTick}
                  wakeCommand={wakeCommand}
                  externalVoice={{
                    supported: globalVoice.supported,
                    dictating: globalVoice.dictating,
                    speaking: globalVoice.speaking,
                    wakeEnabled: globalVoice.wakeEnabled,
                    wakeAwake: globalVoice.wakeAwake,
                    wakeState: globalVoice.wakeState,
                    wakeDetail: globalVoice.wakeDetail,
                    lastHeard: globalVoice.lastHeard,
                    voiceStatus: globalVoice.voiceStatus,
                    settings: globalVoice.settings,
                    updateSettings: globalVoice.updateSettings,
                    restartEngine: globalVoice.restartEngine,
                    togglePauseWake: globalVoice.togglePauseWake,
                    startDictation: globalVoice.startDictation,
                    toggleWakeMode: globalVoice.toggleWakeMode,
                    speakGreeting: globalVoice.speakGreeting,
                    stopSpeaking: globalVoice.stopSpeaking,
                    toggleMuteOutput: globalVoice.toggleMuteOutput,
                    dictationText,
                  }}
                  boardContext={[
                    pdfPageText ? `[Texte PDF affiché] : ${pdfPageText}` : "",
                    ...currentPage.objects
                      .filter((o): o is Extract<CanvasObject, { kind: "text" | "sticky" }> => o.kind === "text" || o.kind === "sticky")
                      .map((o) => o.text),
                  ]
                    .filter(Boolean)
                    .join("\n")}
                  onClose={() => setOpenAi(false)}
                  onInsertToBoard={(text, bgColor) => {
                    const cleanText = formatMarkdownForBoardNote(text);
                    const noteWidth = 420;
                    const noteHeight = estimateNoteHeight(cleanText, noteWidth);
                    const noteId = `ai-${Date.now()}`;
                    commitObjects([
                      ...currentPage.objects,
                      {
                        id: noteId,
                        kind: "sticky",
                        x: 140,
                        y: 120,
                        width: noteWidth,
                        height: noteHeight,
                        text: cleanText,
                        bgColor: bgColor ?? "#EEF2FF",
                      },
                    ]);
                    setTool("select");
                    setSelectedId(noteId);
                    showToast("Note de cours insérée");
                  }}
                  onInsertMindMap={(map) => {
                    const baseId = Date.now();
                    const centerX = 480;
                    const centerY = 160;
                    const nodes: CanvasObject[] = [
                      {
                        id: `mm-root-${baseId}`,
                        kind: "sticky",
                        x: centerX,
                        y: centerY,
                        width: 240,
                        height: 110,
                        text: map.root,
                        bgColor: "#DDD6FE",
                      },
                    ];
                    const palette = ["#DBEAFE", "#D1FAE5", "#FEF3C7", "#FCE7F3", "#E0E7FF"];
                    map.branches.forEach((b, idx) => {
                      const bx = 120 + idx * 270;
                      const by = 340;
                      const branchText = [b.label, ...b.children.map((c) => `• ${c}`)].join("\n");
                      nodes.push({
                        id: `mm-b-${baseId}-${idx}`,
                        kind: "sticky",
                        x: bx,
                        y: by,
                        width: 240,
                        height: 150,
                        text: branchText,
                        bgColor: palette[idx % palette.length],
                      });
                    });
                    commitObjects([...currentPage.objects, ...nodes]);
                    showToast(`Carte mentale ajoutée (${map.branches.length} branches)`);
                  }}
                />
              )}
              {openLive && (
                <TeacherLivePanel
                  onClose={() => setOpenLive(false)}
                  onToast={showToast}
                  onOpenQuiz={() => setOpenQuickQuiz(true)}
                  pulseBadgeVisible={pulseBadgeVisible}
                  onTogglePulseBadge={() => setPulseBadgeVisible((v) => !v)}
                  resetPulseOnPage={resetPulseOnPage}
                  onToggleResetPulseOnPage={setResetPulseOnPage}
                  onPinQuestion={(text, name) => {
                    commitObjects([
                      ...currentPage.objects,
                      {
                        id: `question-${Date.now()}`,
                        kind: "sticky",
                        x: 140,
                        y: 140,
                        width: 300,
                        height: 150,
                        text: `❓ ${name} : ${text}`,
                        bgColor: "#E0F2FE",
                      },
                    ]);
                    showToast("Question épinglée au tableau");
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

      {!presentationMode && openLessonStudio && (
        <LessonStudioPanel
          onClose={() => {
            setOpenLessonStudio(false);
            remoteActionStateRef.current = "idle";
            if (handPenDownRef.current) {
              handPenDownRef.current = false;
              setIsDrawing(false);
            }
          }}
          onToast={showToast}
          onAddToCanvas={addLessonToCanvas}
        />
      )}
      {floatingLessonTools.map((object, index) => (
        <FloatingLessonTool
          key={`${object.id}-${index}`}
          object={object}
          interactive={tool === "select"}
          onClose={() =>
            setFloatingLessonTools((items) =>
              items.filter((_, i) => i !== index),
            )
          }
        />
      ))}

      {/* ==================== PRESENTATION MODE OVERLAY CONTROLS ==================== */}
      {presentationMode && (
        <div
          className={`pointer-events-none fixed inset-0 z-50 transition-opacity duration-500 ${
            presIdle ? "opacity-0" : "opacity-100"
          }`}
        >
          {/* Top-left Logo */}
          <div className="ml-glass pointer-events-auto fixed left-4 top-4 flex items-center gap-2 rounded-[26px] px-3.5 py-2">
            <GraduationCap className="h-5 w-5 text-[var(--ml-primary)]" />
            <b className="text-sm font-bold text-[var(--ml-text)]">
              Smart Classroom
            </b>
          </div>

          {/* Top-center Mode Badge */}
          <div className="ml-glass pointer-events-auto fixed left-1/2 top-4 hidden -translate-x-1/2 items-center gap-2 rounded-[26px] px-4 py-2 text-xs font-medium text-[var(--ml-muted)] sm:flex">
            <span className="h-2 w-2 rounded-full bg-[#22c55e]" />
            <span>Mode Presentation · interface minimale</span>
          </div>

          {/* Top-right Close */}
          <button
            type="button"
            data-hand-target=""
            data-action="pres:exit"
            onClick={() => {
              setPresentationMode(false);
              if (document.fullscreenElement)
                document.exitFullscreen?.().catch(() => {});
            }}
            title="Exit presentation mode (Esc)"
            className="ml-glass pointer-events-auto fixed right-4 top-4 flex h-[46px] w-[46px] cursor-pointer items-center justify-center rounded-full text-[var(--ml-text)] transition hover:scale-105"
          >
            <X className="h-5 w-5" />
          </button>

          {/* Bottom-left Pagination */}
          <div className="ml-glass pointer-events-auto fixed bottom-4 left-4 flex items-center gap-2 rounded-[26px] px-3 py-1.5 sc-action-group">
            <button
              type="button"
              data-hand-target=""
              data-action="pres:prev"
              onClick={() => setPageIdx((i) => Math.max(0, i - 1))}
              disabled={pageIdx === 0}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[var(--ml-text)] hover:bg-[var(--ml-border)]/40 disabled:opacity-35"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <b className="px-1 text-sm font-bold tabular-nums text-[var(--ml-text)]">
              {pageIdx + 1} / {pages.length}
            </b>
            <button
              type="button"
              data-hand-target=""
              data-action="pres:next"
              onClick={() =>
                setPageIdx((i) => Math.min(pages.length - 1, i + 1))
              }
              disabled={pageIdx === pages.length - 1}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[var(--ml-text)] hover:bg-[var(--ml-border)]/40 disabled:opacity-35"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          {/* Bottom-center Spotlight + Exit */}
          <div className="ml-glass pointer-events-auto fixed bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-[26px] px-3.5 py-1.5 sc-action-group">
            <button
              type="button"
              data-hand-target=""
              data-action="pres:spotlight"
              onClick={() => setSpotlightOn(!spotlightOn)}
              className={`flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-semibold ${
                spotlightOn
                  ? "ml-gradient-bg"
                  : "text-[var(--ml-text)] hover:bg-[var(--ml-border)]/40"
              }`}
            >
              <Focus className="h-4 w-4" /> Spotlight
            </button>
            <button
              type="button"
              data-hand-target=""
              data-action="pres:exit-pill"
              onClick={() => {
                setPresentationMode(false);
                if (document.fullscreenElement)
                  document.exitFullscreen?.().catch(() => {});
              }}
              className="flex h-9 cursor-pointer items-center gap-2 rounded-full px-3 text-xs font-semibold text-[var(--ml-text)] hover:bg-[var(--ml-border)]/40"
            >
              <span>Quitter</span>
              <kbd className="rounded-md border border-[var(--ml-border)] bg-[var(--ml-surface)] px-1.5 py-0.5 text-[10px] font-bold">
                Échap
              </kbd>
            </button>
          </div>
        </div>
      )}

      {/* Spotlight Overlay */}
      <SpotlightOverlay
        active={spotlightOn}
        x={spotlightPos.x}
        y={spotlightPos.y}
        magnifier={spotlightMagnifier}
      />

      {/* Text Insert Modal */}
      <Modal
        open={textModalOpen}
        onClose={() => setTextModalOpen(false)}
        title="Add Text"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (textInput.trim()) {
              const styleStr =
                textBold && textItalic
                  ? "bold italic"
                  : textBold
                    ? "bold"
                    : textItalic
                      ? "italic"
                      : "normal";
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
                  fill: readableCanvasTextFill(penColor, resolvedTheme === "dark"),
                },
              ]);
            }
            setTextModalOpen(false);
          }}
          className="space-y-4"
        >
          <Input
            label="Text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setTextModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Insérer
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={lessonDeleteConfirmId !== null}
        title="Supprimer cet outil ?"
        message="This interactive tool will be removed from the board. Its floating window will also close, if open."
        confirmLabel="Supprimer"
        cancelLabel="Annuler"
        onCancel={() => setLessonDeleteConfirmId(null)}
        onConfirm={() => {
          if (lessonDeleteConfirmId)
            deleteLessonCanvasObject(lessonDeleteConfirmId);
          setLessonDeleteConfirmId(null);
        }}
      />

      <ConfirmDialog
        open={deletePageConfirm}
        title="Supprimer cette page ?"
        message={`La page « ${currentPage.title} » sera supprimée.`}
        onCancel={() => setDeletePageConfirm(false)}
        onConfirm={() => {
          setPages((prev) => {
            if (prev.length <= 1) {
              // Keep one usable canvas page even when the current last page is deleted.
              return [
                { id: `page-${Date.now()}`, title: "Page 1", objects: [] },
              ];
            }
            return prev.filter((_, i) => i !== pageIdx);
          });
          setPageIdx((current) =>
            Math.max(0, Math.min(current, pages.length - 2)),
          );
          setUndoStack([]);
          setRedoStack([]);
          setSelectedId(null);
          setIsDrawing(false);
          handPenDownRef.current = false;
          remoteActionStateRef.current = "idle";
          setDeletePageConfirm(false);
          showToast(
            pages.length <= 1 ? "The page has been cleared" : "Page deleted",
          );
        }}
      />

      <PulseFloatingBadge visible={pulseBadgeVisible} onHide={() => setPulseBadgeVisible(false)} />
      <QuickQuizModal
        open={openQuickQuiz}
        pageText={[
          currentPage.title,
          ...currentPage.objects.map((o) => ("text" in o && typeof o.text === "string" ? o.text : "")),
        ]
          .filter(Boolean)
          .join("\n")}
        onClose={() => setOpenQuickQuiz(false)}
        onInsertToBoard={(text) => {
          commitObjects([
            ...currentPage.objects,
            {
              id: `quiz-res-${Date.now()}`,
              kind: "sticky",
              x: 160,
              y: 140,
              width: 380,
              height: estimateNoteHeight(text, 220),
              text,
              bgColor: "#FEF3C7",
            },
          ]);
          showToast("Résultat du quiz ajouté au tableau");
        }}
      />
      <LiveInbox
        onInsertToBoard={(text) => {
          commitObjects([
            ...currentPage.objects,
            {
              id: `theme-exp-${Date.now()}`,
              kind: "sticky",
              x: 160,
              y: 140,
              width: 360,
              height: estimateNoteHeight(text, 180),
              text,
              bgColor: "#DCFCE7",
            },
          ]);
          showToast("Explication ajoutée au tableau");
        }}
      />
      <Toast message={toast} />
    </div>
  );
};
