"""
Rôle : Primitives mathématiques pures partagées pour le portage JS 1-pour-1 et les tests.
Entrée : Coordonnées 2D, paires de coins et historiques immuables de traits.
Sortie : Coordonnées filtrées, matrices H 3x3, pixels rastérisés et états Undo/Redo.
Étapes : Zone morte -> homographie DLT & projection -> Bresenham -> transitions de traits.
"""

import math
from typing import Dict, List, Optional, Tuple, Union
import numpy as np


# ==============================================================================
# 1. Stabilisation (Zone morte)
# ==============================================================================

def apply_deadzone(
    curr_x: float, curr_y: float, prev_x: Optional[float], prev_y: Optional[float], deadzone_radius: float
) -> Tuple[float, float, bool]:
    """Fige la coordonnée si le déplacement euclidien est inférieur à deadzone_radius."""
    if prev_x is None or prev_y is None:
        return curr_x, curr_y, False

    dist = math.hypot(curr_x - prev_x, curr_y - prev_y)
    if dist < deadzone_radius:
        return prev_x, prev_y, True
    return curr_x, curr_y, False


# ==============================================================================
# 2. Homographie (Solveur DLT 8x8 et projection)
# ==============================================================================

def compute_homography_dlt(
    src_points: Union[np.ndarray, List[List[float]]],
    dst_points: Union[np.ndarray, List[List[float]]]
) -> np.ndarray:
    """
    Calcule l'homographie 3x3 H ([u, v, 1]^T ~ H * [x, y, 1]^T) depuis 4 paires de points.
    Fixe h33 = 1 et résout le système linéaire exact 8x8 Ah = b.
    """
    src = np.array(src_points, dtype=np.float64)
    dst = np.array(dst_points, dtype=np.float64)

    if src.shape != (4, 2) or dst.shape != (4, 2):
        raise ValueError(f"DLT requires exactly 4 point pairs. Got src {src.shape}, dst {dst.shape}.")

    A = np.zeros((8, 8), dtype=np.float64)
    b = np.zeros((8,), dtype=np.float64)

    for i in range(4):
        x, y = src[i, 0], src[i, 1]
        u, v = dst[i, 0], dst[i, 1]

        A[2 * i] = [x, y, 1.0, 0.0, 0.0, 0.0, -u * x, -u * y]
        b[2 * i] = u

        A[2 * i + 1] = [0.0, 0.0, 0.0, x, y, 1.0, -v * x, -v * y]
        b[2 * i + 1] = v

    try:
        h = np.linalg.solve(A, b)
    except np.linalg.LinAlgError as e:
        raise ValueError(f"Degenerate point configuration: collinear or overlapping points ({e}).")

    return np.array([
        [h[0], h[1], h[2]],
        [h[3], h[4], h[5]],
        [h[6], h[7], 1.0]
    ], dtype=np.float64)


def transform_point_homography(
    x: float, y: float, H: np.ndarray, clamp_bounds: Optional[Tuple[float, float]] = None
) -> Tuple[float, float]:
    """Applique la division homogène H * [x, y, 1]^T avec bornage optionnel [0, max]."""
    denom = H[2, 0] * x + H[2, 1] * y + H[2, 2]
    if abs(denom) < 1e-8:
        denom = 1e-8  # Évite la division par zéro près de la ligne d'horizon

    u = (H[0, 0] * x + H[0, 1] * y + H[0, 2]) / denom
    v = (H[1, 0] * x + H[1, 1] * y + H[1, 2]) / denom

    if clamp_bounds is not None:
        max_u, max_v = clamp_bounds
        u = max(0.0, min(float(max_u), float(u)))
        v = max(0.0, min(float(max_v), float(v)))

    return float(u), float(v)


# ==============================================================================
# 3. Rastérisation et historique immuable des traits
# ==============================================================================

def bresenham_line(x0: int, y0: int, x1: int, y1: int) -> List[Tuple[int, int]]:
    """Algorithme entier de Bresenham générant une ligne 8-connexe sans division flottante."""
    points = []
    dx = abs(x1 - x0)
    dy = abs(y1 - y0)
    sx = 1 if x0 < x1 else -1
    sy = 1 if y0 < y1 else -1
    err = dx - dy

    curr_x, curr_y = x0, y0
    while True:
        points.append((curr_x, curr_y))
        if curr_x == x1 and curr_y == y1:
            break
        e2 = 2 * err
        if e2 > -dy:
            err -= dy
            curr_x += sx
        if e2 < dx:
            err += dx
            curr_y += sy

    return points


def create_stroke(tool: str, color_rgb: Tuple[int, int, int], thickness: int) -> Dict:
    """Crée un nouvel enregistrement de trait immuable."""
    return {
        "tool": tool,
        "color": list(color_rgb),
        "thickness": int(thickness),
        "points": []
    }


def add_point_to_stroke(stroke: Dict, x: float, y: float) -> Dict:
    """Retourne un nouveau dictionnaire de trait avec le point (x, y) ajouté."""
    updated = dict(stroke)
    updated["points"] = list(stroke.get("points", [])) + [[round(float(x), 2), round(float(y), 2)]]
    return updated


def undo_stroke(
    history: List[Dict], redo_stack: List[Dict]
) -> Tuple[List[Dict], List[Dict]]:
    """Déplace le dernier trait de history vers redo_stack sans modifier les listes d'entrée."""
    if not history:
        return history, redo_stack
    new_history = list(history)
    new_redo = list(redo_stack)
    new_redo.append(new_history.pop())
    return new_history, new_redo


def redo_stroke(
    history: List[Dict], redo_stack: List[Dict]
) -> Tuple[List[Dict], List[Dict]]:
    """Restaure le dernier trait de redo_stack vers history sans modifier les listes d'entrée."""
    if not redo_stack:
        return history, redo_stack
    new_history = list(history)
    new_redo = list(redo_stack)
    new_history.append(new_redo.pop())
    return new_history, new_redo
