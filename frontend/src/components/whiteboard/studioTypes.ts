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

export interface BaseObject {
  id: string;
  locked?: boolean;
}

export interface StrokeObject extends BaseObject {
  kind: "stroke";
  tool: "pen" | "highlighter" | "eraser";
  points: number[]; // [x1, y1, x2, y2, ...]
  color: string;
  strokeWidth: number;
  opacity: number;
}

export interface ShapeObject extends BaseObject {
  kind: "shape";
  shapeType: "rect" | "circle" | "triangle" | "line" | "arrow";
  x: number;
  y: number;
  width: number;
  height: number;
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
  fontStyle: "normal" | "bold" | "italic" | "bold italic";
  fill: string;
}

export interface StickyObject extends BaseObject {
  kind: "sticky";
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  bgColor: string;
}

export interface ImageObject extends BaseObject {
  kind: "image";
  x: number;
  y: number;
  width: number;
  height: number;
  src: string;
}

export type CanvasObject = StrokeObject | ShapeObject | TextObject | StickyObject | ImageObject;

export interface StudioPage {
  id: string;
  title: string;
  objects: CanvasObject[];
}
