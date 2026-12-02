declare module "@vision/camera.js" {
  export class WebCamera {
    video: HTMLVideoElement;
    stream: MediaStream | null;
    hasCamera: boolean;
    statusMessage: string;
    errorReason: string | null;
    fps: number;
    open(targetWidth?: number, targetHeight?: number): Promise<{ success: boolean; mode: string; message: string }>;
    stop(): void;
    updateFps(): number;
  }
}

declare module "@vision/detection_ml.js" {
  export class WebHandMLDetector {
    isReady: boolean;
    initError: string | null;
    init(wasmPath?: string, modelPath?: string): Promise<boolean>;
    detect(videoElement: HTMLVideoElement, timestampMs?: number): VisionPointerRaw;
    setBoardPolygon(polygon: number[][] | null): void;
  }
}

declare module "@vision/detection_marker.js" {
  export class WebMarkerDetector {
    constructor(downscale?: number);
    detect(videoElement: HTMLVideoElement): VisionPointerRaw;
  }
}

declare module "@vision/calibration.js" {
  export class BoardCalibrator {
    boardWidth: number;
    boardHeight: number;
    srcCorners: number[][];
    dstCorners: number[][];
    H: number[][] | null;
    isCalibrated: boolean;
    lastMetrics: {
      meanValidationErrorPx: number;
      maxValidationErrorPx?: number;
      validationPointsCount: number;
      timestamp: number | null;
    };
    constructor(boardWidth?: number, boardHeight?: number);
    calibrate(srcCorners: number[][], dstCorners?: number[][] | null): boolean;
    validate(pairs: Array<{ camera: number[]; board: number[] }>): { meanValidationErrorPx: number };
    reset(): void;
  }
}

declare module "@vision/mapping.js" {
  import type { BoardCalibrator } from "@vision/calibration.js";
  export class CoordinateMapper {
    calibrator: BoardCalibrator;
    readonly isCalibrated: boolean;
    constructor(calibrator?: BoardCalibrator | null);
    mapPoint(x: number, y: number): [number, number];
    mapPointer(pointerData: VisionPointerRaw): VisionPointerRaw;
  }
}

declare module "@vision/remote.js" {
  export interface RemoteEventPayload {
    event: "LEFT_CLICK" | "RIGHT_CLICK" | null;
    timestamp: number;
    source: string;
    raw_key: string;
    raw_code: string;
  }
  export class RemoteHandler {
    lastEvent: "LEFT_CLICK" | "RIGHT_CLICK" | null;
    lastRawKey: string | null;
    lastRawCode: string | null;
    constructor(debounceSec?: number);
    processKeyEvent(e: KeyboardEvent): RemoteEventPayload | null;
    addListener(callback: (payload: RemoteEventPayload) => void): void;
  }
}

declare module "@vision/settings.js" {
  export const DEFAULT_SETTINGS: Record<string, any>;
  export function loadSettings(jsonUrl?: string): Promise<Record<string, any>>;
  export function getSettings(): Record<string, any>;
}

declare module "@vision/interaction.js" {
  export function cameraToViewport(
    camX: number,
    camY: number,
    camW: number,
    camH: number,
    viewW: number,
    viewH: number,
    mirror?: boolean,
    edgeMarginPct?: number
  ): [number, number];

  export function viewportToCanvas(
    clientX: number,
    clientY: number,
    canvasRect: DOMRect,
    canvasWidth: number,
    canvasHeight: number
  ): { insideCanvas: boolean; u: number; v: number };

  export function hitTest(clientX: number, clientY: number): HTMLElement | null;

  export function findMagneticTarget(
    clientX: number,
    clientY: number,
    targets: NodeListOf<Element> | Element[],
    magnetRadiusPx?: number
  ): { target: HTMLElement; snapX: number; snapY: number; distance: number } | null;

  export function resolveHandPointer(
    clientX: number,
    clientY: number,
    options?: { magnetRadiusPx?: number }
  ): { clientX: number; clientY: number; hoveredTarget: HTMLElement | null; snapped: boolean };
}

declare module "@vision/drawing.js" {
  export const VISION_SAFE_PALETTE: {
    BLACK: [number, number, number];
    BLUE: [number, number, number];
    RED: [number, number, number];
    PURPLE: [number, number, number];
  };
}

interface VisionPointerRaw {
  detected: boolean;
  x: number;
  y: number;
  raw_x: number;
  raw_y: number;
  area: number;
  u: number;
  v: number;
  score: number;
  pointing: boolean;
  pinching?: boolean;
  box: number[] | null;
  landmarks: number[][] | null;
  inference_time_ms: number;
}
