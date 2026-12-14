// Normalized DLT Homography & calibration persistence for Smart Whiteboard.
// Ports the Hartley-normalized DLT solver and validation metrics from
// calibration/whiteboard_project (4)/calibration.py to Node.js.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DATA_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "calibration_data.json"
);

/**
 * Hartley normalization: center at origin, average distance = sqrt(2).
 * @param {number[][]} pts Nx2 points
 * @returns {{ normalized: number[][], T: number[][] }}
 */
export function normalizePoints(pts) {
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

function matMul3(A, B) {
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

function invert3(M) {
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

/**
 * Jacobi eigenvalue decomposition for a small symmetric matrix (9x9).
 * Returns the eigenvector corresponding to the smallest eigenvalue.
 */
function smallestEigenvectorSymmetric(M) {
  const n = M.length;
  const A = M.map((row) => [...row]);
  const V = Array.from({ length: n }, (_, i) =>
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

/**
 * Estimates 3x3 homography H such that dst ~ H * src using Hartley-normalized DLT.
 * @param {number[][]} srcPoints Nx2 camera points (N >= 4)
 * @param {number[][]} dstPoints Nx2 board points (N >= 4)
 * @returns {number[][]} 3x3 homography matrix normalized with H[2][2] = 1
 */
export function estimateHomographyNormalizedDLT(srcPoints, dstPoints) {
  if (!Array.isArray(srcPoints) || !Array.isArray(dstPoints) || srcPoints.length < 4 || srcPoints.length !== dstPoints.length) {
    throw new Error("At least 4 matching point pairs are required.");
  }

  const { normalized: sn, T: Ts } = normalizePoints(srcPoints);
  const { normalized: dn, T: Td } = normalizePoints(dstPoints);

  // Build M = A^T A (9x9) directly
  const M = Array.from({ length: 9 }, () => new Array(9).fill(0));
  const addRow = (row) => {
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

export function applyHomography(H, pts) {
  return pts.map(([x, y]) => {
    const w = H[2][0] * x + H[2][1] * y + H[2][2];
    const denom = Math.abs(w) < 1e-12 ? 1e-12 : w;
    return [
      (H[0][0] * x + H[0][1] * y + H[0][2]) / denom,
      (H[1][0] * x + H[1][1] * y + H[1][2]) / denom,
    ];
  });
}

export function computeCalibrationMetrics(H, srcPoints, dstPoints, cornerGroups = null) {
  const projected = applyHomography(H, srcPoints);
  let sumErr = 0;
  let maxErr = 0;
  for (let i = 0; i < projected.length; i++) {
    const err = Math.hypot(projected[i][0] - dstPoints[i][0], projected[i][1] - dstPoints[i][1]);
    sumErr += err;
    if (err > maxErr) maxErr = err;
  }
  const meanErrorPx = Math.round((sumErr / projected.length) * 100) / 100;
  const maxErrorPx = Math.round(maxErr * 100) / 100;

  let looErrorPx = null;
  if (Array.isArray(cornerGroups) && cornerGroups.length >= 3) {
    const errs = [];
    for (let k = 0; k < cornerGroups.length; k++) {
      const trainSrc = [];
      const trainDst = [];
      for (let i = 0; i < cornerGroups.length; i++) {
        if (i === k) continue;
        trainSrc.push(...cornerGroups[i].src);
        trainDst.push(...cornerGroups[i].dst);
      }
      const Hk = estimateHomographyNormalizedDLT(trainSrc, trainDst);
      const testProj = applyHomography(Hk, cornerGroups[k].src);
      let gSum = 0;
      for (let j = 0; j < testProj.length; j++) {
        gSum += Math.hypot(testProj[j][0] - cornerGroups[k].dst[j][0], testProj[j][1] - cornerGroups[k].dst[j][1]);
      }
      errs.push(gSum / testProj.length);
    }
    looErrorPx = Math.round((errs.reduce((a, b) => a + b, 0) / errs.length) * 100) / 100;
  }

  return { meanErrorPx, maxErrorPx, looErrorPx };
}

export function loadSavedCalibration() {
  try {
    if (!fs.existsSync(DATA_FILE)) return null;
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveCalibration(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf8");
}

export function deleteSavedCalibration() {
  if (fs.existsSync(DATA_FILE)) {
    fs.unlinkSync(DATA_FILE);
  }
}

