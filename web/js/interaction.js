/**
 * Rôle : Interaction globale viewport, test de collision (hit-test) et aimantation magnétique.
 * Entrée : Coordonnées caméra/viewport, cibles HTML ([data-hand-target]) et état pincement.
 * Sortie : Coordonnées écran/canevas (clientX, clientY, u, v) et cible survolée.
 * Étapes : Caméra->viewport (miroir + marge) -> hit-test/aimantation -> dwell-click/pincement.
 */

/**
 * Convertit les coordonnées caméra lissées en coordonnées fenêtre (clientX, clientY).
 * Applique un miroir horizontal (webcam selfie) et une marge de sécurité aux bords.
 */
export function cameraToViewport(
  camX,
  camY,
  camW,
  camH,
  viewW,
  viewH,
  mirror = true,
  edgeMarginPct = 0.14,
  bottomMarginPct = 0.24,
  rightMarginPct = 0.18,
  topMarginPct = 0.08
) {
  let nx = camX / Math.max(1, camW);
  let ny = camY / Math.max(1, camH);

  if (mirror) {
    nx = 1.0 - nx;
  }

  // Remap [mLeft, 1 - mRight] horizontally and [mTop, 1 - mBottom] vertically -> [0, 1]
  // Larger right & bottom margins let the user reach extreme right and bottom of the UI
  // before the hand exits the webcam frame.
  const mLeft = Math.max(0.0, Math.min(0.4, edgeMarginPct));
  const mRight = Math.max(mLeft, Math.min(0.45, rightMarginPct ?? 0.18));
  const mTop = Math.max(0.0, Math.min(0.4, topMarginPct ?? 0.08));
  const mBottom = Math.max(mTop, Math.min(0.45, bottomMarginPct ?? 0.24));
  const spanX = Math.max(0.1, 1.0 - mLeft - mRight);
  const spanY = Math.max(0.1, 1.0 - mTop - mBottom);
  const rx = (nx - mLeft) / spanX;
  const ry = (ny - mTop) / spanY;

  const clientX = Math.max(0, Math.min(viewW, rx * viewW));
  const clientY = Math.max(0, Math.min(viewH, ry * viewH));

  return [clientX, clientY];
}

/**
 * Convertit les coordonnées viewport (clientX, clientY) en coordonnées canevas (u, v).
 */
export function viewportToCanvas(clientX, clientY, canvasRect, canvasWidth, canvasHeight) {
  if (!canvasRect || canvasRect.width <= 0 || canvasRect.height <= 0) {
    return { insideCanvas: false, u: 0, v: 0 };
  }

  const insideCanvas =
    clientX >= canvasRect.left &&
    clientX <= canvasRect.right &&
    clientY >= canvasRect.top &&
    clientY <= canvasRect.bottom;

  const u = ((clientX - canvasRect.left) / canvasRect.width) * canvasWidth;
  const v = ((clientY - canvasRect.top) / canvasRect.height) * canvasHeight;

  return {
    insideCanvas,
    u: Math.max(0, Math.min(canvasWidth, u)),
    v: Math.max(0, Math.min(canvasHeight, v))
  };
}

/**
 * Test de collision sous (clientX, clientY) via document.elementFromPoint.
 * Retourne l'élément interactif ([data-hand-target] ou [data-action]) ou null.
 */
export function hitTest(clientX, clientY, elementFromPointFn = null) {
  const fn = elementFromPointFn || (typeof document !== "undefined" ? (x, y) => document.elementFromPoint(x, y) : null);
  if (!fn) return null;

  const el = fn(clientX, clientY);
  if (!el) return null;

  if (typeof el.closest === "function") {
    return el.closest("[data-hand-target], [data-action]");
  }
  // Support lightweight mock elements in Node unit tests
  if (el.dataset && (el.dataset.handTarget !== undefined || el.dataset.action !== undefined)) {
    return el;
  }
  return null;
}

/**
 * Trouve la cible interactive la plus proche dans un rayon magnetRadiusPx et aimante vers son centre.
 */
export function findMagneticTarget(clientX, clientY, targets, magnetRadiusPx = 75.0) {
  let bestTarget = null;
  let bestEdgeDist = magnetRadiusPx;
  let bestCenterDist = Infinity;
  let snapX = clientX;
  let snapY = clientY;

  for (const el of targets) {
    // Skip hidden elements in browser
    if (typeof window !== "undefined" && el.offsetParent === null) continue;

    const rect = el.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) continue;

    const dx = Math.max(rect.left - clientX, 0, clientX - rect.right);
    const dy = Math.max(rect.top - clientY, 0, clientY - rect.bottom);
    const edgeDist = Math.hypot(dx, dy);

    if (edgeDist <= magnetRadiusPx) {
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const centerDist = Math.hypot(clientX - cx, clientY - cy);

      if (edgeDist < bestEdgeDist || (edgeDist === bestEdgeDist && centerDist < bestCenterDist)) {
        bestEdgeDist = edgeDist;
        bestCenterDist = centerDist;
        bestTarget = el;
        snapX = cx;
        snapY = cy;
      }
    }
  }

  if (!bestTarget) return null;
  return {
    target: bestTarget,
    snapX,
    snapY,
    distance: bestEdgeDist
  };
}

/**
 * Résout la position finale du pointeur, la cible survolée et l'état d'aimantation.
 */
export function resolveHandPointer(clientX, clientY, options = {}) {
  const {
    elementFromPointFn = null,
    targets = null,
    magnetRadiusPx = 75.0
  } = options;

  // 1. Direct hit test under cursor
  const directHit = hitTest(clientX, clientY, elementFromPointFn);
  if (directHit) {
    return {
      clientX,
      clientY,
      hoveredTarget: directHit,
      snapped: false
    };
  }

  // 2. Magnetic attraction if no direct hit
  const targetList = targets || (typeof document !== "undefined" ? document.querySelectorAll("[data-hand-target]") : []);
  const magnet = findMagneticTarget(clientX, clientY, targetList, magnetRadiusPx);
  if (magnet) {
    return {
      clientX: magnet.snapX,
      clientY: magnet.snapY,
      hoveredTarget: magnet.target,
      snapped: true
    };
  }

  // 3. Free space
  return {
    clientX,
    clientY,
    hoveredTarget: null,
    snapped: false
  };
}

export class InteractionManager {
  constructor(canvas, uiInterface, drawingEngine, magnetRadiusPx = 75.0, dwellClickMs = 900) {
    this.canvas = canvas;
    this.ui = uiInterface;
    this.drawing = drawingEngine;
    this.magnetRadiusPx = magnetRadiusPx;
    this.dwellClickMs = dwellClickMs;
    this.hoveredTarget = null;

    // Dwell-click state
    this.dwellTarget = null;
    this.dwellStartTime = 0;
    this.dwellCooldownUntil = 0;
    this.dwellProgress = 0.0;

    // Pinch state
    this.prevPinching = false;
    this.pinchDrawing = false;
    this.pinchClickCooldownUntil = 0;
  }

  /**
   * Met à jour le pointeur global, la classe .hand-hover, le dwell-click et le pincement.
   */
  updateGlobalPointer(rawClientX, rawClientY, isPinching = false, nowMs = null) {
    const now = nowMs !== null ? nowMs : performance.now();
    const resolved = resolveHandPointer(rawClientX, rawClientY, {
      magnetRadiusPx: this.magnetRadiusPx
    });

    // Update .hand-hover class
    if (this.hoveredTarget && this.hoveredTarget !== resolved.hoveredTarget) {
      this.hoveredTarget.classList.remove("hand-hover");
    }
    if (resolved.hoveredTarget) {
      resolved.hoveredTarget.classList.add("hand-hover");
    }
    this.hoveredTarget = resolved.hoveredTarget;

    // Map viewport coordinates to canvas coordinates
    const rect = this.canvas.getBoundingClientRect();
    const canvasPos = viewportToCanvas(
      resolved.clientX,
      resolved.clientY,
      rect,
      this.canvas.width,
      this.canvas.height
    );

    // 1. Dwell-click (hovering a button for dwellClickMs clicks automatically)
    if (this.hoveredTarget) {
      if (this.hoveredTarget !== this.dwellTarget) {
        this.dwellTarget = this.hoveredTarget;
        this.dwellStartTime = now;
        this.dwellProgress = 0.0;
      } else if (now >= this.dwellCooldownUntil) {
        this.dwellProgress = Math.min(1.0, (now - this.dwellStartTime) / this.dwellClickMs);
        if (this.dwellProgress >= 1.0) {
          this.hoveredTarget.click();
          this.ui.addRipple(canvasPos.u, canvasPos.v);
          this.dwellCooldownUntil = now + 1200;
          this.dwellStartTime = now + 1200;
          this.dwellProgress = 0.0;
        }
      } else {
        this.dwellProgress = 0.0;
      }
    } else {
      this.dwellTarget = null;
      this.dwellProgress = 0.0;
    }

    // 2. Pinch-to-Click / Pinch-to-Draw (Thumb tip L4 + Index tip L8)
    if (isPinching && !this.prevPinching) {
      if (this.hoveredTarget && now >= this.pinchClickCooldownUntil) {
        this.hoveredTarget.click();
        this.pinchClickCooldownUntil = now + 500;
        this.dwellCooldownUntil = now + 1000;
      } else if (canvasPos.insideCanvas && this.ui.activeView !== "HOME") {
        this.pinchDrawing = true;
        this.ui.addRipple(canvasPos.u, canvasPos.v);
        this.drawing.startStroke(canvasPos.u, canvasPos.v);
      }
    } else if (isPinching && this.prevPinching) {
      if (this.pinchDrawing && canvasPos.insideCanvas && this.ui.activeView !== "HOME") {
        this.drawing.continueStroke(canvasPos.u, canvasPos.v);
      }
    } else if (!isPinching && this.prevPinching) {
      if (this.pinchDrawing) {
        this.drawing.endStroke();
        this.pinchDrawing = false;
      }
    }
    this.prevPinching = isPinching;

    return {
      clientX: resolved.clientX,
      clientY: resolved.clientY,
      hoveredTarget: resolved.hoveredTarget,
      snapped: resolved.snapped,
      dwellProgress: this.dwellProgress,
      pinching: isPinching,
      insideCanvas: canvasPos.insideCanvas,
      u: canvasPos.u,
      v: canvasPos.v
    };
  }

  clearHover() {
    if (this.hoveredTarget) {
      this.hoveredTarget.classList.remove("hand-hover");
      this.hoveredTarget = null;
    }
    this.dwellTarget = null;
    this.dwellProgress = 0.0;
    if (this.pinchDrawing) {
      this.drawing.endStroke();
      this.pinchDrawing = false;
    }
    this.prevPinching = false;
  }

  /**
   * Traite un clic discret de télécommande (LEFT_CLICK / RIGHT_CLICK) à la position courante.
   */
  handleRemoteEvent(eventName, pointerState) {
    if (!eventName) return;

    if (eventName === "LEFT_CLICK") {
      // 1. If hovering a UI button, trigger its click!
      if (this.hoveredTarget) {
        this.hoveredTarget.click();
        return;
      }

      // 2. If over the canvas (and not on HOME screen), toggle pen down/up
      if (pointerState.insideCanvas && this.ui.activeView !== "HOME") {
        this.ui.addRipple(pointerState.u, pointerState.v);
        if (!this.drawing.isDrawing) {
          this.drawing.startStroke(pointerState.u, pointerState.v);
        } else {
          this.drawing.endStroke();
        }
      }
    } else if (eventName === "RIGHT_CLICK") {
      if (this.drawing.isDrawing) {
        this.drawing.endStroke();
      }
      if (this.ui.activeView !== "HOME" && this.drawing.strokeHistory.length > 0) {
        this.drawing.undo();
        this.ui.showToast("Trait annulé (Undo)");
      } else {
        const homeBtn = document.getElementById("btn-nav-home");
        if (homeBtn) homeBtn.click();
        else this.ui.setView("HOME");
      }
    }
  }
}
