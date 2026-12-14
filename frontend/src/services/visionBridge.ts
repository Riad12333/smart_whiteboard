/**
 * Vision Bridge Service — Read-only adapter over frozen web/js/* Computer Vision modules.
 * Orchestrates camera -> detection -> mapping -> global cursor -> physical mouse / remote click
 * without modifying any frozen file.
 */

import { WebCamera } from "@vision/camera.js";
import { WebHandMLDetector } from "@vision/detection_ml.js";
import { BoardCalibrator } from "@vision/calibration.js";
import { CoordinateMapper } from "@vision/mapping.js";
import { RemoteHandler, RemoteEventPayload } from "@vision/remote.js";
import { loadSettings, getSettings } from "@vision/settings.js";
import { cameraToViewport, resolveHandPointer } from "@vision/interaction.js";

export type VisionMode = "HAND_ML" | "REMOTE" | "MOUSE";
export type MappingMode = "SELFIE" | "PROJECTOR";
export type CalibrationMode =
  | "browser_auto"
  | "checkerboard_auto"
  | "checkerboard_corners"
  | "manual_4pt";

export interface VisionSnapshot {
  mode: VisionMode;
  mappingMode: MappingMode;
  calibrationMode: CalibrationMode;
  hasCamera: boolean;
  cameraStatus: string;
  mlReady: boolean;
  mlError: string | null;
  calibrated: boolean;
  calibrationErrorPx: number;
  boardCorners: number[][];
  fps: number;
  lastRemoteEvent: "LEFT_CLICK" | "RIGHT_CLICK" | null;
  lastRemoteKey: string | null;
  pointer: {
    detected: boolean;
    camX: number;
    camY: number;
    clientX: number;
    clientY: number;
    snapped: boolean;
    hoveredTarget: HTMLElement | null;
    dwellProgress: number;
    pinching: boolean;
    score: number;
    inferenceMs: number;
    landmarks: number[][] | null;
  };
}

type SnapshotListener = (snapshot: VisionSnapshot) => void;
type RemoteActionListener = (event: "LEFT_CLICK" | "RIGHT_CLICK", snapshot: VisionSnapshot) => void;

/**
 * Activate a hand target without assuming it is an HTMLElement.
 * The hand resolver can return SVG elements (for example RadialMenu sectors),
 * and SVGElement.click() is not consistently available. A bubbling MouseEvent
 * works for both HTML controls and SVG React onClick handlers.
 */
function activateHandTarget(target: Element | null): boolean {
  if (!target || !target.isConnected) return false;
  try {
    return target.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        view: window,
      })
    );
  } catch (error) {
    console.error("[VisionBridge] Could not activate hand target:", error);
    return false;
  }
}

class VisionBridge {
  private camera: WebCamera | null = null;
  private mlDetector: WebHandMLDetector | null = null;
  private calibrator: BoardCalibrator | null = null;
  private mapper: CoordinateMapper | null = null;
  private remote: RemoteHandler | null = null;

  private started = false;
  private rafId: number | null = null;
  private lastLoopTime = performance.now();
  private loopTimes: number[] = [];

  private dwellTarget: HTMLElement | null = null;
  private dwellStart = 0;
  private dwellCooldownUntil = 0;

  private prevPinching = false;
  private pinchCooldownUntil = 0;

  private smoothX = 0;
  private smoothY = 0;
  private hasSmooth = false;
  private lastDetectedAt = 0;

  private listeners = new Set<SnapshotListener>();
  private remoteListeners = new Set<RemoteActionListener>();

  private snapshot: VisionSnapshot = {
    mode: "MOUSE",
    mappingMode: "SELFIE",
    calibrationMode: "browser_auto",
    hasCamera: false,
    cameraStatus: "Non initialisé (Mode Souris)",
    mlReady: false,
    mlError: null,
    calibrated: false,
    calibrationErrorPx: 0,
    boardCorners: [],
    fps: 0,
    lastRemoteEvent: null,
    lastRemoteKey: null,
    pointer: {
      detected: false,
      camX: 0,
      camY: 0,
      clientX: 0,
      clientY: 0,
      snapped: false,
      hoveredTarget: null,
      dwellProgress: 0,
      pinching: false,
      score: 0,
      inferenceMs: 0,
      landmarks: null,
    },
  };

  async init() {
    if (this.started) return;
    this.started = true;

    await loadSettings("../config/settings.json").catch(() => { });
    const cfg = getSettings();

    this.camera = new WebCamera();
    this.calibrator = new BoardCalibrator(cfg.board?.board_width ?? 1280, cfg.board?.board_height ?? 720);
    this.mapper = new CoordinateMapper(this.calibrator);
    this.mlDetector = new WebHandMLDetector();
    this.remote = new RemoteHandler(cfg.remote?.debounce_sec ?? 0.25);

    this.snapshot.calibrated = this.calibrator.isCalibrated;
    this.snapshot.calibrationErrorPx = this.calibrator.lastMetrics?.meanValidationErrorPx ?? 0;
    this.snapshot.boardCorners = this.calibrator.srcCorners.map((pt) => [...pt]);

    // Listen to hardware presentation remote / keyboard.
    window.addEventListener("keydown", this.handleKeyDown);
    this.remote.addListener((payload: RemoteEventPayload) => {
      if (!payload.event) return;
      this.snapshot.lastRemoteEvent = payload.event;
      this.snapshot.lastRemoteKey = payload.raw_key;
      this.dispatchRemoteAction(payload.event);
      this.emit();
    });

    // Initialize local MediaPipe WASM (from ../models/ relative to /app/)
    this.mlDetector.init("../models/wasm", "../models/hand_landmarker.task").then((ok) => {
      this.snapshot.mlReady = ok;
      this.snapshot.mlError = ok ? null : this.mlDetector?.initError ?? "WASM non chargé";
      this.emit();
    });

    // Start animation loop
    this.rafId = requestAnimationFrame(this.loop);
    this.emit();
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    // Ignore typing inside text inputs/textareas
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (this.snapshot.mode === "REMOTE") this.remote?.processKeyEvent(e);
  };

  async setMode(mode: VisionMode): Promise<{ ok: boolean; message: string }> {
    if (mode === "MOUSE") {
      this.camera?.stop();
      this.snapshot.mode = "MOUSE";
      this.snapshot.hasCamera = false;
      this.snapshot.cameraStatus = "Mode Souris actif";
      this.clearHover();
      this.emit();
      return { ok: true, message: "Mode Souris activé" };
    }

    if (!this.camera) await this.init();
    if (!this.camera!.hasCamera) {
      const cfg = getSettings();
      const res = await this.camera!.open(cfg.camera?.frame_width ?? 640, cfg.camera?.frame_height ?? 480);
      this.snapshot.hasCamera = res.success;
      this.snapshot.cameraStatus = res.message;
      if (!res.success) {
        this.snapshot.mode = "MOUSE";
        this.emit();
        return { ok: false, message: res.message };
      }
    }

    this.snapshot.mode = mode;
    this.snapshot.hasCamera = true;
    this.snapshot.cameraStatus = this.camera!.statusMessage;
    this.emit();
    return { ok: true, message: `Mode ${mode} activé` };
  }

  setMappingMode(mappingMode: MappingMode) {
    this.snapshot.mappingMode = mappingMode;
    this.mlDetector?.setBoardPolygon(
      mappingMode === "PROJECTOR" && this.calibrator?.isCalibrated ? this.calibrator.srcCorners : null
    );
    this.hasSmooth = false;
    this.emit();
  }

  calibrateBoard(srcCorners: number[][]): { ok: boolean; meanErrorPx: number } {
    if (!this.calibrator || srcCorners.length !== 4) {
      return { ok: false, meanErrorPx: Infinity };
    }
    const ok = this.calibrator.calibrate(srcCorners);
    if (!ok) {
      this.snapshot.calibrated = false;
      this.emit();
      return { ok: false, meanErrorPx: Infinity };
    }
    const validationPairs = srcCorners.map((camPt, idx) => ({
      camera: camPt,
      board: this.calibrator!.dstCorners[idx],
    }));
    const metrics = this.calibrator.validate(validationPairs);
    this.snapshot.calibrated = true;
    this.snapshot.calibrationErrorPx = metrics.meanValidationErrorPx ?? 0;
    this.snapshot.boardCorners = this.calibrator.srcCorners.map((pt) => [...pt]);
    this.snapshot.mappingMode = "PROJECTOR";
    this.mlDetector?.setBoardPolygon(this.calibrator.srcCorners);
    this.hasSmooth = false;
    this.emit();
    return { ok: true, meanErrorPx: this.snapshot.calibrationErrorPx };
  }

  applyHomographyCalibration(
    H: number[][],
    uiSize: [number, number],
    meanErrorPx: number,
    mode: CalibrationMode = "checkerboard_auto",
    srcCorners?: number[][]
  ) {
    if (!this.calibrator || !this.mapper) return;
    this.calibrator.H = H;
    this.calibrator.boardWidth = uiSize[0] || 1280;
    this.calibrator.boardHeight = uiSize[1] || 720;
    this.calibrator.isCalibrated = true;
    this.calibrator.lastMetrics = {
      ...this.calibrator.lastMetrics,
      meanValidationErrorPx: meanErrorPx,
      timestamp: Date.now(),
    };
    if (srcCorners && srcCorners.length === 4) {
      this.calibrator.srcCorners = srcCorners.map((pt) => [...pt]);
    }
    this.calibrator.saveToLocalStorage?.();
    this.snapshot.calibrated = true;
    this.snapshot.calibrationErrorPx = meanErrorPx;
    this.snapshot.boardCorners = this.calibrator.srcCorners.map((pt) => [...pt]);
    this.snapshot.mappingMode = "PROJECTOR";
    this.snapshot.calibrationMode = mode;
    this.mlDetector?.setBoardPolygon(srcCorners && srcCorners.length === 4 ? srcCorners : null);
    this.hasSmooth = false;
    this.emit();
  }

  setBrowserAutoCalibration() {
    this.snapshot.mappingMode = "SELFIE";
    this.snapshot.calibrationMode = "browser_auto";
    this.mlDetector?.setBoardPolygon(null);
    this.hasSmooth = false;
    this.emit();
  }

  applyServerHomography(H: number[][], uiSize: [number, number], meanErrorPx: number, srcCorners?: number[][]) {
    this.applyHomographyCalibration(H, uiSize, meanErrorPx, "manual_4pt", srcCorners);
  }

  resetBoardCalibration() {
    if (!this.calibrator) return;
    this.calibrator.reset();
    this.snapshot.calibrated = this.calibrator.isCalibrated;
    this.snapshot.calibrationErrorPx = this.calibrator.lastMetrics?.meanValidationErrorPx ?? 0;
    this.snapshot.boardCorners = this.calibrator.srcCorners.map((pt) => [...pt]);
    this.snapshot.mappingMode = "SELFIE";
    this.snapshot.calibrationMode = "browser_auto";
    this.mlDetector?.setBoardPolygon(null);
    this.hasSmooth = false;
    this.emit();
  }

  private clearHover() {
    if (this.snapshot.pointer.hoveredTarget) {
      this.snapshot.pointer.hoveredTarget.classList.remove("hand-hover");
    }
    this.snapshot.pointer.hoveredTarget = null;
    this.snapshot.pointer.dwellProgress = 0;
    this.dwellTarget = null;
  }

  private dispatchRemoteAction(event: "LEFT_CLICK" | "RIGHT_CLICK") {
    const { clientX, clientY, detected, hoveredTarget } = this.snapshot.pointer;
    const elementAtPointer = detected ? document.elementFromPoint(clientX, clientY) : null;
    const lessonScrollArea = elementAtPointer?.closest("[data-lesson-scroll]");
    const lessonControl = elementAtPointer?.closest("[data-hand-target]");
    const isLessonScrollGesture = Boolean(lessonScrollArea && !lessonControl);

    // In the Lesson Studio, remote buttons scroll when the pointer is over
    // scrollable content, but still click controls when it is over a control.
    if (this.snapshot.mode === "REMOTE" && !isLessonScrollGesture && event === "LEFT_CLICK" && hoveredTarget) {
      activateHandTarget(hoveredTarget as unknown as Element);
      return;
    }
    for (const cb of this.remoteListeners) {
      cb(event, this.snapshot);
    }
  }

  private loop = (now: number) => {
    const dt = now - this.lastLoopTime;
    this.lastLoopTime = now;
    if (dt > 0) {
      this.loopTimes.push(1000 / dt);
      if (this.loopTimes.length > 20) this.loopTimes.shift();
      this.snapshot.fps = Math.round((this.loopTimes.reduce((a, b) => a + b, 0) / this.loopTimes.length) * 10) / 10;
    }

    const cfg = getSettings();

    if (this.camera?.hasCamera && (this.snapshot.mode === "HAND_ML" || this.snapshot.mode === "REMOTE")) {
      let raw: VisionPointerRaw | null = null;
      if (this.mlDetector?.isReady) {
        raw = this.mlDetector.detect(this.camera.video, now);
      }

      if (raw && raw.detected) {
        const vw = this.camera.video.videoWidth || 640;
        const vh = this.camera.video.videoHeight || 480;
        let rawCX: number;
        let rawCY: number;
        if (this.snapshot.mappingMode === "PROJECTOR" && this.mapper?.isCalibrated && this.calibrator) {
          const [u, v] = this.mapper.mapPoint(raw.x, raw.y);
          const bw = this.calibrator.boardWidth || cfg.board?.board_width || 1280;
          const bh = this.calibrator.boardHeight || cfg.board?.board_height || 720;
          rawCX = (u / bw) * window.innerWidth;
          rawCY = (v / bh) * window.innerHeight;
        } else {
          [rawCX, rawCY] = cameraToViewport(
            raw.x,
            raw.y,
            vw,
            vh,
            window.innerWidth,
            window.innerHeight,
            cfg.camera?.mirror ?? true,
            cfg.camera?.edge_margin_pct ?? 0.14,
            cfg.camera?.bottom_margin_pct ?? 0.24,
            cfg.camera?.right_margin_pct ?? 0.18,
            cfg.camera?.top_margin_pct ?? 0.08
          );
        }

        // Smooth camera jitter with a responsive EMA filter
        if (!this.hasSmooth) {
          this.smoothX = rawCX;
          this.smoothY = rawCY;
          this.hasSmooth = true;
        } else {
          const alpha = 0.55;
          this.smoothX = this.smoothX * (1 - alpha) + rawCX * alpha;
          this.smoothY = this.smoothY * (1 - alpha) + rawCY * alpha;
        }
        this.lastDetectedAt = now;

        // Keep magnetic snap tight (<= 18px) so buttons do not pull the cursor from far away
        const configuredRadius = cfg.interaction?.magnet_radius_px ?? 18;
        const magnetRadius = Math.min(configuredRadius, 18);
        const resolved = resolveHandPointer(this.smoothX, this.smoothY, { magnetRadiusPx: magnetRadius });

        if (this.snapshot.pointer.hoveredTarget && this.snapshot.pointer.hoveredTarget !== resolved.hoveredTarget) {
          this.snapshot.pointer.hoveredTarget.classList.remove("hand-hover");
        }
        if (resolved.hoveredTarget) {
          resolved.hoveredTarget.classList.add("hand-hover");
        }

        // Main mode uses pinch selection. Remote mode uses the hand only as a
        // cursor; the HP presenter buttons are the sole activation trigger.
        let dwellProgress = 0;
        const pinching = this.snapshot.mode === "HAND_ML" && Boolean(raw.pinching);

        if (this.snapshot.mode === "HAND_ML") {
          this.dwellTarget = null;
          const elementAtPointer = document.elementFromPoint(this.smoothX, this.smoothY);
          const overLessonScroll = Boolean(
            elementAtPointer?.closest("[data-lesson-scroll]") &&
            !elementAtPointer?.closest("[data-hand-target]")
          );
          if (
            pinching &&
            !this.prevPinching &&
            resolved.hoveredTarget &&
            !overLessonScroll &&
            resolved.hoveredTarget.dataset.action !== "radial-close" &&
            now >= this.pinchCooldownUntil
          ) {
            activateHandTarget(resolved.hoveredTarget as unknown as Element);
            this.pinchCooldownUntil = now + 550;
          }
          this.prevPinching = pinching;
        } else {
          // Remote mode: no dwell and no pinch. Hardware buttons trigger actions.
          this.dwellTarget = null;
          this.prevPinching = false;
        }

        this.snapshot.pointer = {
          detected: true,
          camX: raw.x,
          camY: raw.y,
          // Keep cursor anchored to the smoothed hand position without teleporting to button centers
          clientX: this.smoothX,
          clientY: this.smoothY,
          snapped: resolved.snapped,
          hoveredTarget: resolved.hoveredTarget,
          dwellProgress,
          pinching,
          score: raw.score,
          inferenceMs: raw.inference_time_ms,
          landmarks: raw.landmarks,
        };
      } else if (this.hasSmooth && now - this.lastDetectedAt < 250) {
        // Hold last smoothed pointer briefly across 1-2 dropped MediaPipe frames to avoid flicker
        this.snapshot.pointer.pinching = false;
      } else {
        this.hasSmooth = false;
        this.clearHover();
        this.snapshot.pointer.detected = false;
        this.snapshot.pointer.pinching = false;
        this.snapshot.pointer.landmarks = null;
      }
      this.emit();
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  getSnapshot(): VisionSnapshot {
    return this.snapshot;
  }

  getSettingsReadOnly() {
    return getSettings();
  }

  getVideoElement(): HTMLVideoElement | null {
    return this.camera?.video ?? null;
  }

  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  onRemoteAction(listener: RemoteActionListener): () => void {
    this.remoteListeners.add(listener);
    return () => this.remoteListeners.delete(listener);
  }

  private emit() {
    for (const l of this.listeners) {
      l(this.snapshot);
    }
  }
}

export const visionBridge = new VisionBridge();
