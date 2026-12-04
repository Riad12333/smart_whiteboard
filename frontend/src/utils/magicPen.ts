import { CanvasObject, MagicPenMode, StrokeObject } from "@/components/whiteboard/studioTypes";

/** Smooth a flat [x1, y1, x2, y2, ...] polyline using a 3-point weighted moving average. */
export function smoothPoints(pts: number[], passes = 2): number[] {
  if (pts.length <= 6) return pts;
  let curr = [...pts];
  for (let p = 0; p < passes; p++) {
    const next = [curr[0], curr[1]];
    for (let i = 2; i < curr.length - 2; i += 2) {
      next.push(0.25 * curr[i - 2] + 0.5 * curr[i] + 0.25 * curr[i + 2]);
      next.push(0.25 * curr[i - 1] + 0.5 * curr[i + 1] + 0.25 * curr[i + 3]);
    }
    next.push(curr[curr.length - 2], curr[curr.length - 1]);
    curr = next;
  }
  return curr;
}

/**
 * Analyze a freehand stroke and either clean/straighten it ("clean")
 * or auto-complete an open geometric shape ("complete").
 */
export function processMagicStroke(
  stroke: StrokeObject,
  mode: MagicPenMode
): { obj: CanvasObject; label: string } {
  const pts = stroke.points;
  if (pts.length < 6) return { obj: stroke, label: "Trait" };

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let totalLen = 0;

  const coords: { x: number; y: number }[] = [];
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i];
    const y = pts[i + 1];
    coords.push({ x, y });
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (i >= 2) {
      totalLen += Math.hypot(x - pts[i - 2], y - pts[i - 1]);
    }
  }

  const width = maxX - minX;
  const height = maxY - minY;
  const maxDim = Math.max(width, height);
  const start = coords[0];
  const end = coords[coords.length - 1];
  const directDist = Math.hypot(end.x - start.x, end.y - start.y);

  // 1. Straight line detection
  if (totalLen > 24 && directDist / totalLen > 0.91) {
    return {
      obj: {
        id: stroke.id,
        kind: "shape",
        shapeType: "line",
        x: start.x,
        y: start.y,
        width: end.x - start.x,
        height: end.y - start.y,
        stroke: stroke.color,
        strokeWidth: stroke.strokeWidth,
      },
      label: "Ligne redressée ✨",
    };
  }

  if (width > 26 && height > 26) {
    // 2. Circle detection (radial variance around bounding-box center)
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const radii = coords.map((p) => Math.hypot(p.x - cx, p.y - cy));
    const meanR = radii.reduce((a, b) => a + b, 0) / radii.length;
    const variance = radii.reduce((a, r) => a + (r - meanR) ** 2, 0) / radii.length;
    const cvR = Math.sqrt(variance) / Math.max(1, meanR);
    const aspectRatio = Math.min(width, height) / maxDim;

    const closureThreshold = mode === "complete" ? maxDim * 1.15 : maxDim * 0.55;
    if (cvR < 0.22 && aspectRatio > 0.65 && directDist < closureThreshold) {
      const diameter = Math.round((width + height) / 2);
      return {
        obj: {
          id: stroke.id,
          kind: "shape",
          shapeType: "circle",
          x: cx,
          y: cy,
          width: diameter,
          height: diameter,
          stroke: stroke.color,
          strokeWidth: stroke.strokeWidth,
        },
        label: mode === "complete" ? "Cercle complété 🧩" : "Cercle nettoyé ✨",
      };
    }

    // 3. Rectangle detection (points stay close to bounding box perimeter)
    let edgeDistSum = 0;
    for (const p of coords) {
      const dx = Math.min(Math.abs(p.x - minX), Math.abs(p.x - maxX));
      const dy = Math.min(Math.abs(p.y - minY), Math.abs(p.y - maxY));
      edgeDistSum += Math.min(dx, dy);
    }
    const avgEdgeDist = edgeDistSum / coords.length / maxDim;
    const rectClosure = mode === "complete" ? maxDim * 1.35 : maxDim * 0.55;

    if (avgEdgeDist < 0.14 && directDist < rectClosure) {
      return {
        obj: {
          id: stroke.id,
          kind: "shape",
          shapeType: "rect",
          x: minX,
          y: minY,
          width: Math.round(width),
          height: Math.round(height),
          stroke: stroke.color,
          strokeWidth: stroke.strokeWidth,
        },
        label: mode === "complete" ? "Rectangle complété 🧩" : "Rectangle nettoyé ✨",
      };
    }
  }

  // Fallback: smooth the hand-drawn stroke cleanly
  return {
    obj: {
      ...stroke,
      points: smoothPoints(pts, 2),
    },
    label: "Trait lissé ✨",
  };
}

