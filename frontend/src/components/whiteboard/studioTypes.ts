export type StudioTool =
  | "select"
  | "pan"
  | "pen"
  | "highlighter"
  | "eraser"
  | "text"
  | "rect"
  | "circle"
  | "triangle"
  | "line"
  | "arrow"
  | "sticky"
  | "spotlight";

export type MagicPenMode = "clean" | "complete" | "glow" | "rainbow";

export interface BaseObject {
  id: string;
  locked?: boolean;
}

export interface StrokeObject extends BaseObject {
  kind: "stroke";
  tool: "pen" | "highlighter" | "eraser";
  points: number[]; // [x1, y1, x2, y2, ...]
  x?: number;
  y?: number;
  rotation?: number;
  color: string;
  strokeWidth: number;
  opacity: number;
  dash?: number[];
  magicEffect?: "glow" | "rainbow";
}

export interface ShapeObject extends BaseObject {
  kind: "shape";
  shapeType: "rect" | "circle" | "triangle" | "line" | "arrow";
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  stroke: string;
  strokeWidth: number;
  fill?: string;
}

export interface TextObject extends BaseObject {
  kind: "text";
  x: number;
  y: number;
  text: string;
  fontSize: number;
  fontFamily?: string;
  fontStyle: "normal" | "bold" | "italic" | "bold italic";
  fill: string;
  rotation?: number;
}

export interface StickyObject extends BaseObject {
  kind: "sticky";
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  bgColor: string;
  rotation?: number;
}

export interface ImageObject extends BaseObject {
  kind: "image";
  x: number;
  y: number;
  width: number;
  height: number;
  src: string;
  rotation?: number;
}

export type LessonToolId = "dataset" | "pathfinding" | "sorting" | "matrix" | "image" | "calculator" | "equation" | "sql" | "logic";
export type LessonMode = "demonstration" | "exploration" | "challenge";
export interface LessonToolBlock {
  id: string;
  toolId: LessonToolId;
  title: string;
  mode: LessonMode;
  difficulty: "beginner" | "intermediate" | "advanced";
  showHints: boolean;
  challenge: string;
}
export interface LessonToolObject extends BaseObject {
  kind: "lessonTool";
  x: number;
  y: number;
  width: number;
  height: number;
  lessonId: string;
  lessonTitle: string;
  block: LessonToolBlock;
}

export type CanvasObject = StrokeObject | ShapeObject | TextObject | StickyObject | ImageObject | LessonToolObject;

export interface StudioPage {
  id: string;
  title: string;
  objects: CanvasObject[];
}
