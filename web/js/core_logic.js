/**
 * Rôle : Primitives mathématiques pures (portage 1-pour-1 de modules/core_logic.py).
 * Entrée : Paires de points, coordonnées 2D et historiques de traits.
 * Sortie : Matrice H 3x3, points projetés/filtrés, pixels Bresenham et états Undo/Redo.
 * Étapes : Pivot de Gauss (DLT) -> projection homogène -> zone morte -> Bresenham -> traits.
 */

/**
 * Résout le système linéaire Ax = b par élimination de Gauss-Jordan avec pivot partiel.
 * @param {number[][]} A - Matrice n x n
 * @param {number[]} b - Vecteur de taille n
 * @returns {number[]} Vecteur solution x
 */
//Le système 8×8 (DLT = Direct Linear Transform)
export function solveLinearSystem(A, b) {
  const n = b.length;
  // Matrice augmentée [A | b]
  const M = A.map((row, i) => [...row, b[i]]);

  for (let i = 0; i < n; i++) {
    // Pivot partiel : recherche du maximum absolu dans la colonne i
    let maxRow = i;
    for (let k = i + 1; k < n; k++) {
      if (Math.abs(M[k][i]) > Math.abs(M[maxRow][i])) {
        maxRow = k;
      }
    }

    if (maxRow !== i) {
      const temp = M[i];
      M[i] = M[maxRow];
      M[maxRow] = temp;
    }

    const pivot = M[i][i];
    if (Math.abs(pivot) < 1e-12) {
      throw new Error(`Degenerate matrix: pivot is near-zero at index ${i}.`);
    }

    // Normalisation de la ligne pivot
    for (let j = i; j <= n; j++) {
      M[i][j] /= pivot;
    }

    // Élimination des autres lignes
    for (let k = 0; k < n; k++) {
      if (k !== i) {
        const factor = M[k][i];
        if (Math.abs(factor) > 1e-15) {
          for (let j = i; j <= n; j++) {
            M[k][j] -= factor * M[i][j];
          }
        }
      }
    }
  }

  return M.map(row => row[n]);
}

/**
 * Calcule l'homographie 3x3 H depuis 4 paires de points (DLT, h33 = 1).
 * @param {number[][]} srcPoints - 4 x 2 points caméra
 * @param {number[][]} dstPoints - 4 x 2 points tableau
 * @returns {number[][]} Matrice 3 x 3 avec H[2][2] = 1.0
 */
export function compute_homography_dlt(srcPoints, dstPoints) {
  if (srcPoints.length !== 4 || dstPoints.length !== 4) {
    throw new Error(`DLT requires exactly 4 point correspondences. Got ${srcPoints.length} and ${dstPoints.length}.`);
  }

  const A = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const b = new Array(8).fill(0);

  for (let i = 0; i < 4; i++) {
    const x = srcPoints[i][0];
    const y = srcPoints[i][1];
    const u = dstPoints[i][0];
    const v = dstPoints[i][1];

    // Équation pour u : h11*x + h12*y + h13 - u*h31*x - u*h32*y = u
    A[2 * i] = [x, y, 1.0, 0.0, 0.0, 0.0, -u * x, -u * y];
    b[2 * i] = u;

    // Équation pour v : h21*x + h22*y + h23 - v*h31*x - v*h32*y = v
    A[2 * i + 1] = [0.0, 0.0, 0.0, x, y, 1.0, -v * x, -v * y];
    b[2 * i + 1] = v;
  }

  const h = solveLinearSystem(A, b);

  return [
    [h[0], h[1], h[2]],
    [h[3], h[4], h[5]],
    [h[6], h[7], 1.0]
  ];
}

/**
 * Projette un point caméra (x, y) en coordonnées tableau (u, v) via H.
 * @param {number} x
 * @param {number} y
 * @param {number[][]} H - Matrice d'homographie 3x3
 * @param {number[]|null} clampBounds - Bornes optionnelles [max_u, max_v]
 * @returns {number[]} [u, v]
 */
export function transform_point_homography(x, y, H, clampBounds = null) {
  let denom = H[2][0] * x + H[2][1] * y + H[2][2];
  if (Math.abs(denom) < 1e-8) {
    denom = 1e-8;
  }

  let u = (H[0][0] * x + H[0][1] * y + H[0][2]) / denom;
  let v = (H[1][0] * x + H[1][1] * y + H[1][2]) / denom;

  if (clampBounds && clampBounds.length === 2) {
    const [maxU, maxV] = clampBounds;
    u = Math.max(0.0, Math.min(Number(maxU), u));
    v = Math.max(0.0, Math.min(Number(maxV), v));
  }

  return [u, v];
}

/**
 * Filtre zone morte circulaire autour du point précédent pour supprimer le tremblement.
 * @returns {[number, number, boolean]} [x, y, figé]
 */
export function apply_deadzone(currX, currY, prevX, prevY, deadzoneRadius) {
  if (prevX === null || prevY === null || prevX === undefined || prevY === undefined) {
    return [currX, currY, false];
  }

  const dist = Math.hypot(currX - prevX, currY - prevY);
  if (dist < deadzoneRadius) {
    return [prevX, prevY, true];
  }
  return [currX, currY, false];
}

/**
 * Calcule le facteur de lissage alpha du filtre passe-bas 1-Euro depuis la fréquence de coupure.
 */
export function compute_one_euro_alpha(cutoffHz, dtSec) {
  const tau = 1.0 / (2.0 * Math.PI * cutoffHz);
  const dt = Math.max(1e-4, dtSec);
  return 1.0 / (1.0 + tau / dt);
}

/**
 * Algorithme entier de Bresenham générant une ligne 8-connexe sans division flottante.
 */
export function bresenham_line(x0, y0, x1, y1) {
  const points = [];
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  let currX = Math.round(x0);
  let currY = Math.round(y0);
  const targetX = Math.round(x1);
  const targetY = Math.round(y1);

  while (true) {
    points.push([currX, currY]);
    if (currX === targetX && currY === targetY) {
      break;
    }
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      currX += sx;
    }
    if (e2 < dx) {
      err += dx;
      currY += sy;
    }
  }

  return points;
}

/**
 * Crée un nouvel enregistrement de trait.
 */
export function create_stroke(tool, colorRgb, thickness) {
  return {
    tool: String(tool),
    color: [...colorRgb],
    thickness: Number(thickness),
    points: []
  };
}

/**
 * Ajoute un point [x, y] de façon immuable à un trait.
 */
export function add_point_to_stroke(stroke, x, y) {
  return {
    ...stroke,
    points: [...stroke.points, [Math.round(x * 100) / 100, Math.round(y * 100) / 100]]
  };
}

/**
 * Opération Undo pure : déplace le dernier trait de history vers redoStack.
 */
export function undo_stroke(history, redoStack) {
  if (!history || history.length === 0) {
    return [history, redoStack];
  }
  const newHistory = history.slice(0, -1);
  const popped = history[history.length - 1];
  const newRedo = [...redoStack, popped];
  return [newHistory, newRedo];
}

/**
 * Opération Redo pure : restaure le dernier trait de redoStack dans history.
 */
export function redo_stroke(history, redoStack) {
  if (!redoStack || redoStack.length === 0) {
    return [history, redoStack];
  }
  const popped = redoStack[redoStack.length - 1];
  const newRedo = redoStack.slice(0, -1);
  const newHistory = [...history, popped];
  return [newHistory, newRedo];
}
