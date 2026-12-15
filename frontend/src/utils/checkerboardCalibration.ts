/**
 * Pure JS/Canvas Checkerboard Detector (5x7 internal corners = 6x8 squares)
 * and Hartley-Normalized DLT Homography Solver.
 * Ports calibration/whiteboard_project (4)/calibration.py to the browser.
 */

export type CornerId = "tl" | "tr" | "br" | "bl";

export interface PrintedBoardConfig {
  squareMm: number;
  boardWidthMm: number;
  boardHeightMm: number;
  cornerMarginMm: number;
}

export interface HomographyResult {
  H: number[][];
  meanErrorPx: number;
  maxErrorPx: number;
  looErrorPx?: number;
}

export const CHECKERBOARD_COLS = 5;
export const CHECKERBOARD_ROWS = 7;

/* ==================== Hartley-Normalized DLT ==================== */

export function normalizePoints(pts: number[][]): { normalized: number[][]; T: number[][] } {
  const n = pts.length;
  let mx = 0;
  let my = 0;
  for (const [x, y] of pts) {
    mx += x;
    my += y;
  }
  mx /= n;
  my /= n;

  let meanDist = 0;
  for (const [x, y] of pts) {
    meanDist += Math.hypot(x - mx, y - my);
  }
  meanDist = Math.max(meanDist / n, 1e-12);
  const s = Math.SQRT2 / meanDist;

  const T = [
    [s, 0, -s * mx],
    [0, s, -s * my],
    [0, 0, 1],
  ];
  const normalized = pts.map(([x, y]) => [s * (x - mx), s * (y - my), 1]);
  return { normalized, T };
}

function matMul3(A: number[][], B: number[][]): number[][] {
  const C = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      C[i][j] = A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j];
    }
  }
  return C;
}

export function invert3(M: number[][]): number[][] {
  const [[a, b, c], [d, e, f], [g, h, i]] = M;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const D = -(b * i - c * h);
  const E = a * i - c * g;
  const F = -(a * h - b * g);
  const G = b * f - c * e;
  const H = -(a * f - c * d);
  const I = a * e - b * d;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) {
    throw new Error("Singular normalization matrix");
  }
  const invDet = 1 / det;
  return [
    [A * invDet, D * invDet, G * invDet],
    [B * invDet, E * invDet, H * invDet],
    [C * invDet, F * invDet, I * invDet],
  ];
}

function smallestEigenvectorSymmetric(M: number[][]): number[] {
  const n = M.length;
  const A = M.map((row) => [...row]);
  const V: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (__, j) => (i === j ? 1 : 0))
  );

  for (let iter = 0; iter < 120; iter++) {
    let maxVal = 0;
    let p = 0;
    let q = 1;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const val = Math.abs(A[i][j]);
        if (val > maxVal) {
          maxVal = val;
          p = i;
          q = j;
        }
      }
    }
    if (maxVal < 1e-14) break;

    const app = A[p][p];
    const aqq = A[q][q];
    const apq = A[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t =
      tau >= 0
        ? 1 / (tau + Math.sqrt(1 + tau * tau))
        : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    A[p][p] = app - t * apq;
    A[q][q] = aqq + t * apq;
    A[p][q] = 0;
    A[q][p] = 0;

    for (let r = 0; r < n; r++) {
      if (r !== p && r !== q) {
        const arp = A[r][p];
        const arq = A[r][q];
        A[r][p] = c * arp - s * arq;
        A[p][r] = A[r][p];
        A[r][q] = s * arp + c * arq;
        A[q][r] = A[r][q];
      }
    }

    for (let r = 0; r < n; r++) {
      const vrp = V[r][p];
      const vrq = V[r][q];
      V[r][p] = c * vrp - s * vrq;
      V[r][q] = s * vrp + c * vrq;
    }
  }

  let minIdx = 0;
  let minVal = A[0][0];
  for (let i = 1; i < n; i++) {
    if (A[i][i] < minVal) {
      minVal = A[i][i];
      minIdx = i;
    }
  }
  return V.map((row) => row[minIdx]);
}

export function estimateHomographyNormalizedDLT(
  srcPoints: number[][],
  dstPoints: number[][]
): number[][] {
  if (srcPoints.length < 4 || srcPoints.length !== dstPoints.length) {
    throw new Error("At least 4 matching point pairs are required.");
  }

  const { normalized: sn, T: Ts } = normalizePoints(srcPoints);
  const { normalized: dn, T: Td } = normalizePoints(dstPoints);

  const M = Array.from({ length: 9 }, () => new Array(9).fill(0));
  const addRow = (row: number[]) => {
    for (let i = 0; i < 9; i++) {
      if (row[i] === 0) continue;
      for (let j = i; j < 9; j++) {
        M[i][j] += row[i] * row[j];
      }
    }
  };

  for (let k = 0; k < sn.length; k++) {
    const [x, y] = sn[k];
    const [u, v] = dn[k];
    addRow([-x, -y, -1, 0, 0, 0, u * x, u * y, u]);
    addRow([0, 0, 0, -x, -y, -1, v * x, v * y, v]);
  }

  for (let i = 0; i < 9; i++) {
    for (let j = 0; j < i; j++) {
      M[i][j] = M[j][i];
    }
  }

  const h = smallestEigenvectorSymmetric(M);
  const Hn = [
    [h[0], h[1], h[2]],
    [h[3], h[4], h[5]],
    [h[6], h[7], h[8]],
  ];

  const H = matMul3(invert3(Td), matMul3(Hn, Ts));
  const scale = Math.abs(H[2][2]) > 1e-12 ? H[2][2] : 1;
  return H.map((row) => row.map((v) => v / scale));
}

export function applyHomography(H: number[][], pts: number[][]): number[][] {
  return pts.map(([x, y]) => {
    const w = H[2][0] * x + H[2][1] * y + H[2][2];
    const denom = Math.abs(w) < 1e-12 ? 1e-12 : w;
    return [
      (H[0][0] * x + H[0][1] * y + H[0][2]) / denom,
      (H[1][0] * x + H[1][1] * y + H[1][2]) / denom,
    ];
  });
}

export function computeReprojectionError(
  H: number[][],
  srcPoints: number[][],
  dstPoints: number[][]
): { meanErrorPx: number; maxErrorPx: number } {
  const proj = applyHomography(H, srcPoints);
  let sum = 0;
  let maxErr = 0;
  for (let i = 0; i < proj.length; i++) {
    const err = Math.hypot(proj[i][0] - dstPoints[i][0], proj[i][1] - dstPoints[i][1]);
    sum += err;
    if (err > maxErr) maxErr = err;
  }
  return {
    meanErrorPx: Math.round((sum / proj.length) * 100) / 100,
    maxErrorPx: Math.round(maxErr * 100) / 100,
  };
}

/* ==================== Checkerboard Geometry ==================== */

export function projectedCheckerboardLayout(
  cols: number,
  rows: number,
  W: number,
  H: number,
  fill = 0.84
): { x0: number; y0: number; sq: number } {
  const nx = cols + 1;
  const ny = rows + 1;
  const sq = Math.floor(Math.min((fill * W) / nx, (fill * H) / ny));
  return {
    x0: Math.floor((W - nx * sq) / 2),
    y0: Math.floor((H - ny * sq) / 2),
    sq,
  };
}

export function projectedReferencePoints(
  cols: number,
  rows: number,
  W: number,
  H: number
): number[][] {
  const { x0, y0, sq } = projectedCheckerboardLayout(cols, rows, W, H);
  const pts: number[][] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      pts.push([x0 + (i + 1) * sq, y0 + (j + 1) * sq]);
    }
  }
  return pts;
}

export function cornerReferencePoints(
  cfg: PrintedBoardConfig,
  cols: number,
  rows: number,
  W: number,
  H: number,
  corner: CornerId
): number[][] {
  const pw = (cols + 1) * cfg.squareMm;
  const ph = (rows + 1) * cfg.squareMm;
  const x0 = corner === "tl" || corner === "bl" ? cfg.cornerMarginMm : cfg.boardWidthMm - cfg.cornerMarginMm - pw;
  const y0 = corner === "tl" || corner === "tr" ? cfg.cornerMarginMm : cfg.boardHeightMm - cfg.cornerMarginMm - ph;
  const sx = W / Math.max(1, cfg.boardWidthMm);
  const sy = H / Math.max(1, cfg.boardHeightMm);
  const pts: number[][] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      pts.push([
        (x0 + (i + 1) * cfg.squareMm) * sx,
        (y0 + (j + 1) * cfg.squareMm) * sy,
      ]);
    }
  }
  return pts;
}

export function orientCorners(corners: number[][]): number[][] {
  if (corners.length < 2) return corners;
  const first = corners[0];
  const last = corners[corners.length - 1];
  if (first[0] + first[1] > last[0] + last[1]) {
    return [...corners].reverse();
  }
  return corners;
}

/* ==================== Calibration methods + validation ====================
 * Same methods and metrics as modules/calibration.py (Python, commit c7c913b):
 *  - checkerboard displayed in the 4 screen corners: H on all 4 x cols*rows corners,
 *    validation = leave-one-corner-out (H from 3 corners, tested on the 4th);
 *  - 4 clicks: exact fit with 4 points, so no independent validation exists.
 */

export interface CalibrationMetrics {
  meanErrorPx: number;        // reprojection error on the fitting points (mean)
  maxErrorPx: number;         // reprojection error on the fitting points (max)
  validationMeanPx: number;   // error of the independent check (mean)
  validationMaxPx: number;    // error of the independent check (max)
  validationLabel: string;    // name of the check, shown in the result
}

/** Euclidean errors |H(src) - dst| in board pixels, one per point (not rounded). */
function pointErrors(H: number[][], src: number[][], dst: number[][]): number[] {
  return applyHomography(H, src).map(([u, v], i) => Math.hypot(u - dst[i][0], v - dst[i][1]));
}

function meanOf(v: number[]): number {
  return v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);
}

/** Point-wise median of several detections of the same corners (robust to one bad frame). */
export function medianPoints(samples: number[][][]): number[][] {
  const median = (v: number[]) => {
    const s = [...v].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  return samples[0].map((_, i) => [
    median(samples.map((smp) => smp[i][0])),
    median(samples.map((smp) => smp[i][1])),
  ]);
}

/**
 * Checkerboard DISPLAYED in one screen corner: (x0, y0) = top-left of the checkerboard, sq = square
 * side, in board (= interface) pixels. `size` = fraction of the screen the checkerboard may use.
 * A white margin of one square is kept between the checkerboard and the screen edge (quiet zone:
 * the detector needs white around the outer black squares).
 */
export function displayedCornerLayout(
  cols: number,
  rows: number,
  W: number,
  H: number,
  size: number,
  corner: CornerId
): { x0: number; y0: number; sq: number } {
  const nx = cols + 1;   // squares = inner corners + 1
  const ny = rows + 1;
  const sq = Math.floor(Math.min((size * W) / nx, (size * H) / ny));
  const left = corner === "tl" || corner === "bl";
  const top = corner === "tl" || corner === "tr";
  return {
    x0: left ? sq : W - sq - nx * sq,
    y0: top ? sq : H - sq - ny * sq,
    sq,
  };
}

/** Board pixels of the inner corners of the checkerboard displayed in `corner`, row by row. */
export function displayedCornerReferencePoints(
  cols: number,
  rows: number,
  W: number,
  H: number,
  size: number,
  corner: CornerId
): number[][] {
  const { x0, y0, sq } = displayedCornerLayout(cols, rows, W, H, size, corner);
  const pts: number[][] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      pts.push([x0 + (i + 1) * sq, y0 + (j + 1) * sq]);
    }
  }
  return pts;
}

/**
 * Checkerboard seen in the 4 board corners: items = per corner, camera points (src) and the
 * matching board points (dst). H fitted on all corners; validation = leave-one-corner-out
 * (H estimated with 3 corners, tested on the 4th, for each corner).
 */
export function calibrateCorners(
  items: Array<{ src: number[][]; dst: number[][] }>
): { H: number[][]; metrics: CalibrationMetrics } {
  const src = items.flatMap((p) => p.src);
  const dst = items.flatMap((p) => p.dst);
  const Hmat = estimateHomographyNormalizedDLT(src, dst);
  const fit = pointErrors(Hmat, src, dst);
  const loo: number[] = [];
  items.forEach((left, k) => {
    const others = items.filter((_, i) => i !== k);
    const Hk = estimateHomographyNormalizedDLT(
      others.flatMap((p) => p.src),
      others.flatMap((p) => p.dst)
    );
    loo.push(...pointErrors(Hk, left.src, left.dst));
  });
  return {
    H: Hmat,
    metrics: {
      meanErrorPx: meanOf(fit),
      maxErrorPx: Math.max(...fit),
      validationMeanPx: meanOf(loo),
      validationMaxPx: Math.max(...loo),
      validationLabel: "leave-one-corner-out",
    },
  };
}

/** 4 clicked board corners (TL, TR, BR, BL): exact fit, the "validation" is the fit error (~0). */
export function calibrateFourClicks(
  clicks: number[][],
  W: number,
  H: number
): { H: number[][]; metrics: CalibrationMetrics } {
  const dst = [[0, 0], [W, 0], [W, H], [0, H]];
  const Hmat = estimateHomographyNormalizedDLT(clicks, dst);
  const fit = pointErrors(Hmat, clicks, dst);
  return {
    H: Hmat,
    metrics: {
      meanErrorPx: meanOf(fit),
      maxErrorPx: Math.max(...fit),
      validationMeanPx: meanOf(fit),
      validationMaxPx: Math.max(...fit),
      validationLabel: "aucune (4 points : ajustement exact)",
    },
  };
}

/** Board corners seen in the camera image: H^-1 applied to (0,0), (W,0), (W,H), (0,H). */
export function boardCornersInCamera(H: number[][], W: number, Hh: number): number[][] {
  return applyHomography(invert3(H), [[0, 0], [W, 0], [W, Hh], [0, Hh]]);
}

/* ==================== Pure JS Checkerboard Detector ==================== */

function toGrayscale(data: Uint8ClampedArray, w: number, h: number): Float32Array {
  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }
  return gray;
}

function downsampleGray(
  gray: Float32Array,
  w: number,
  h: number,
  maxWidth = 360
): { small: Float32Array; sw: number; sh: number; scale: number } {
  const scale = Math.min(1, maxWidth / w);
  if (scale >= 1) return { small: gray, sw: w, sh: h, scale: 1 };
  const sw = Math.max(16, Math.round(w * scale));
  const sh = Math.max(16, Math.round(h * scale));
  const small = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    const sy = Math.min(h - 1, Math.floor(y / scale));
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(w - 1, Math.floor(x / scale));
      small[y * sw + x] = gray[sy * w + sx];
    }
  }
  return { small, sw, sh, scale };
}

/**
 * Computes ChESS-inspired saddle-point response for checkerboard X-corners.
 * At an X-corner, opposite samples along a circle have similar intensity while
 * adjacent 90-degree samples have high contrast.
 */
function detectXCandidates(gray: Float32Array, w: number, h: number): Array<{ x: number; y: number; score: number }> {
  const r = 4;
  const resp = new Float32Array(w * h);
  const dirs = [
    [r, 0],
    [Math.round(r * 0.7), Math.round(r * 0.7)],
    [0, r],
    [-Math.round(r * 0.7), Math.round(r * 0.7)],
    [-r, 0],
    [-Math.round(r * 0.7), -Math.round(r * 0.7)],
    [0, -r],
    [Math.round(r * 0.7), -Math.round(r * 0.7)],
  ];

  for (let y = r + 2; y < h - r - 2; y++) {
    for (let x = r + 2; x < w - r - 2; x++) {
      const s = dirs.map(([dx, dy]) => gray[(y + dy) * w + (x + dx)]);
      // Sum-response: opposite pairs should match, adjacent pairs should differ
      const sr0 = Math.abs(s[0] + s[4] - (s[2] + s[6])) - (Math.abs(s[0] - s[4]) + Math.abs(s[2] - s[6]));
      const sr1 = Math.abs(s[1] + s[5] - (s[3] + s[7])) - (Math.abs(s[1] - s[5]) + Math.abs(s[3] - s[7]));
      const val = Math.max(sr0, sr1);
      if (val > 35) {
        resp[y * w + x] = val;
      }
    }
  }

  // Non-maximum suppression in 7x7 window
  const candidates: Array<{ x: number; y: number; score: number }> = [];
  const nms = 3;
  for (let y = r + 3; y < h - r - 3; y++) {
    for (let x = r + 3; x < w - r - 3; x++) {
      const v = resp[y * w + x];
      if (v <= 0) continue;
      let isMax = true;
      for (let dy = -nms; dy <= nms && isMax; dy++) {
        for (let dx = -nms; dx <= nms; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (resp[(y + dy) * w + (x + dx)] > v) {
            isMax = false;
            break;
          }
        }
      }
      if (isMax) candidates.push({ x, y, score: v });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, 80);
}

/**
 * Sub-pixel corner refinement (gradient orthogonality, equivalent to cv2.cornerSubPix).
 */
function refineCornerSubPix(
  gray: Float32Array,
  w: number,
  h: number,
  initX: number,
  initY: number,
  win = 5
): [number, number] {
  let cx = initX;
  let cy = initY;
  for (let iter = 0; iter < 10; iter++) {
    let a = 0;
    let b = 0;
    let c = 0;
    let bx = 0;
    let by = 0;
    const ix0 = Math.max(1, Math.round(cx) - win);
    const ix1 = Math.min(w - 2, Math.round(cx) + win);
    const iy0 = Math.max(1, Math.round(cy) - win);
    const iy1 = Math.min(h - 2, Math.round(cy) + win);

    for (let y = iy0; y <= iy1; y++) {
      for (let x = ix0; x <= ix1; x++) {
        const gx = (gray[y * w + x + 1] - gray[y * w + x - 1]) * 0.5;
        const gy = (gray[(y + 1) * w + x] - gray[(y - 1) * w + x]) * 0.5;
        const gxx = gx * gx;
        const gxy = gx * gy;
        const gyy = gy * gy;
        a += gxx;
        b += gxy;
        c += gyy;
        bx += gxx * x + gxy * y;
        by += gxy * x + gyy * y;
      }
    }
    const det = a * c - b * b;
    if (Math.abs(det) < 1e-6) break;
    const nx = (c * bx - b * by) / det;
    const ny = (a * by - b * bx) / det;
    if (Math.hypot(nx - cx, ny - cy) > win * 1.5) break;
    const step = Math.hypot(nx - cx, ny - cy);
    cx = nx;
    cy = ny;
    if (step < 0.005) break;
  }
  return [cx, cy];
}

/**
 * Attempts to fit a regular (cols x rows) grid to detected X-corner candidates.
 */
function extractGridFromCandidates(
  candidates: Array<{ x: number; y: number; score: number }>,
  cols: number,
  rows: number
): number[][] | null {
  if (candidates.length < cols * rows) return null;

  // Estimate dominant horizontal & vertical step vectors from nearest neighbors
  const sample = candidates.slice(0, Math.min(50, candidates.length));
  let bestH: [number, number] | null = null;
  let bestV: [number, number] | null = null;
  let bestScore = -1;

  const findNearest = (px: number, py: number, maxDist: number) => {
    let best: { x: number; y: number } | null = null;
    let bd = maxDist;
    for (const c of candidates) {
      const d = Math.hypot(c.x - px, c.y - py);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  };

  for (let i = 0; i < Math.min(12, sample.length); i++) {
    const p = sample[i];
    // Find nearest neighbors to p
    const neighbors = sample
      .filter((q, idx) => idx !== i)
      .map((q) => ({ q, d: Math.hypot(q.x - p.x, q.y - p.y) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 6);

    for (let a = 0; a < neighbors.length; a++) {
      for (let b = a + 1; b < neighbors.length; b++) {
        const v1 = [neighbors[a].q.x - p.x, neighbors[a].q.y - p.y];
        const v2 = [neighbors[b].q.x - p.x, neighbors[b].q.y - p.y];
        const l1 = Math.hypot(v1[0], v1[1]);
        const l2 = Math.hypot(v2[0], v2[1]);
        if (l1 < 8 || l2 < 8) continue;
        const cos = Math.abs((v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2));
        if (cos > 0.35) continue; // must be roughly orthogonal

        // Determine which is horizontal (x-dominant) vs vertical (y-dominant)
        const vh = Math.abs(v1[0]) >= Math.abs(v2[0]) ? v1 : v2;
        const vv = vh === v1 ? v2 : v1;
        const hx = vh[0] < 0 ? [-vh[0], -vh[1]] : vh;
        const vy = vv[1] < 0 ? [-vv[0], -vv[1]] : vv;
        const tol = Math.min(l1, l2) * 0.35;

        // Walk backward to find top-left of grid
        let ox = p.x;
        let oy = p.y;
        while (findNearest(ox - hx[0], oy - hx[1], tol)) {
          const prev = findNearest(ox - hx[0], oy - hx[1], tol)!;
          ox = prev.x;
          oy = prev.y;
        }
        while (findNearest(ox - vy[0], oy - vy[1], tol)) {
          const prev = findNearest(ox - vy[0], oy - vy[1], tol)!;
          ox = prev.x;
          oy = prev.y;
        }

        // Count matched grid nodes
        let hits = 0;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const gx = ox + c * hx[0] + r * vy[0];
            const gy = oy + c * hx[1] + r * vy[1];
            if (findNearest(gx, gy, tol)) hits++;
          }
        }
        if (hits > bestScore) {
          bestScore = hits;
          bestH = [ox, oy];
          bestV = [hx[0], hx[1], vy[0], vy[1]] as unknown as [number, number];
        }
      }
    }
  }

  if (bestScore < Math.floor(cols * rows * 0.8) || !bestH || !bestV) {
    return null;
  }

  const [ox, oy] = bestH;
  const [hx0, hx1, vy0, vy1] = bestV as unknown as [number, number, number, number];
  const tol = Math.min(Math.hypot(hx0, hx1), Math.hypot(vy0, vy1)) * 0.38;
  const grid: number[][] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const gx = ox + c * hx0 + r * vy0;
      const gy = oy + c * hx1 + r * vy1;
      const found = findNearest(gx, gy, tol);
      grid.push(found ? [found.x, found.y] : [gx, gy]);
    }
  }
  return grid;
}

/**
 * Detects a 5x7 internal-corner checkerboard from an ImageData frame.
 * Returns 35 [x, y] corners in full-resolution pixel coordinates, or null if not found.
 */
export function detectCheckerboardFromImageData(
  imgData: ImageData,
  cols = CHECKERBOARD_COLS,
  rows = CHECKERBOARD_ROWS
): number[][] | null {
  const { width: w, height: h, data } = imgData;
  if (w < 64 || h < 64) return null;

  const gray = toGrayscale(data, w, h);
  const { small, sw, sh, scale } = downsampleGray(gray, w, h, 360);
  const candidates = detectXCandidates(small, sw, sh);
  const gridSmall = extractGridFromCandidates(candidates, cols, rows);
  if (!gridSmall) return null;

  // Map back to full-res and refine sub-pixel
  const refined = gridSmall.map(([sx, sy]) => {
    const fx = sx / scale;
    const fy = sy / scale;
    return refineCornerSubPix(gray, w, h, fx, fy, 5);
  });

  return orientCorners(refined);
}
