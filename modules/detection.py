"""
Rôle : Détection classique du pointeur en NumPy pur, filtrage morphologique et stabilisation.
Entrée : Image BGR uint8 et instances optionnelles SkinColorCalibrator / PointerStabilizer.
Sortie : Dictionnaire pointeur (detected, x, y, raw_x, raw_y, area) et masque binaire.
Étapes : Conversion couleur -> seuillage -> ouverture -> composante connexe -> centroïde/doigt -> stabilisation.
"""

import sys
from collections import deque
from pathlib import Path
from typing import Dict, List, Optional, Tuple, Union

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import numpy as np

from config import settings


# ==============================================================================
# 1. Conversions d'espaces couleur (NumPy pur)
# ==============================================================================

def bgr_to_ycrcb_custom(bgr: np.ndarray) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Convertit BGR vers YCrCb selon la norme ITU-R BT.601 :
      Y  =  0.2990*R + 0.5870*G + 0.1140*B
      Cr =  0.5000*R - 0.4187*G - 0.0813*B + 128
      Cb = -0.1687*R - 0.3313*G + 0.5000*B + 128
    """
    b = bgr[:, :, 0].astype(np.float32)
    g = bgr[:, :, 1].astype(np.float32)
    r = bgr[:, :, 2].astype(np.float32)

    y = 0.2990 * r + 0.5870 * g + 0.1140 * b
    cr = 0.5000 * r - 0.4187 * g - 0.0813 * b + 128.0
    cb = -0.1687 * r - 0.3313 * g + 0.5000 * b + 128.0

    y_uint8 = np.clip(np.round(y), 0, 255).astype(np.uint8)
    cr_uint8 = np.clip(np.round(cr), 0, 255).astype(np.uint8)
    cb_uint8 = np.clip(np.round(cb), 0, 255).astype(np.uint8)
    return y_uint8, cr_uint8, cb_uint8


def bgr_to_hsv_custom(bgr: np.ndarray) -> np.ndarray:
    """
    Convertit BGR vers HSV au format OpenCV uint8 : H dans [0, 179], S et V dans [0, 255].
    La teinte est divisée par 2 depuis [0, 360) pour tenir sur un octet uint8.
    """
    b = bgr[:, :, 0].astype(np.float32) / 255.0
    g = bgr[:, :, 1].astype(np.float32) / 255.0
    r = bgr[:, :, 2].astype(np.float32) / 255.0

    v = np.maximum(np.maximum(r, g), b)
    m = np.minimum(np.minimum(r, g), b)
    delta = v - m

    s = np.where(v > 0.0, (delta / np.where(v > 0.0, v, 1.0)) * 255.0, 0.0)

    h = np.zeros_like(v)
    mask_delta = delta > 1e-6
    mask_r = mask_delta & (v == r)
    mask_g = mask_delta & (v == g) & (~mask_r)
    mask_b = mask_delta & (v == b) & (~mask_r) & (~mask_g)

    h[mask_r] = (60.0 * ((g[mask_r] - b[mask_r]) / delta[mask_r])) % 360.0
    h[mask_g] = 60.0 * ((b[mask_g] - r[mask_g]) / delta[mask_g] + 2.0)
    h[mask_b] = 60.0 * ((r[mask_b] - g[mask_b]) / delta[mask_b] + 4.0)

    h_scaled = np.round(h / 2.0)
    return np.stack(
        [
            np.clip(h_scaled, 0, 179).astype(np.uint8),
            np.clip(np.round(s), 0, 255).astype(np.uint8),
            np.clip(np.round(v * 255.0), 0, 255).astype(np.uint8),
        ],
        axis=-1,
    )


# ==============================================================================
# 2. Seuillage couleur et calibration adaptative
# ==============================================================================

def segment_skin_custom(
    bgr: np.ndarray,
    cr_min: int = settings.SKIN_CR_MIN,
    cr_max: int = settings.SKIN_CR_MAX,
    cb_min: int = settings.SKIN_CB_MIN,
    cb_max: int = settings.SKIN_CB_MAX,
) -> np.ndarray:
    """
    Seuille la peau dans les chrominances YCrCb (ignorer Y réduit la sensibilité à l'éclairage).
    Limite : les arrière-plans chauds (bois, mur orangé) chevauchent les plages Cr/Cb de la peau.
    """
    _, cr, cb = bgr_to_ycrcb_custom(bgr)
    skin_mask = (cr >= cr_min) & (cr <= cr_max) & (cb >= cb_min) & (cb <= cb_max)
    return (skin_mask * 255).astype(np.uint8)


def segment_marker_custom(
    bgr: np.ndarray,
    h_min: int = settings.MARKER_H_MIN,
    h_max: int = settings.MARKER_H_MAX,
    s_min: int = settings.MARKER_S_MIN,
    s_max: int = settings.MARKER_S_MAX,
    v_min: int = settings.MARKER_V_MIN,
    v_max: int = settings.MARKER_V_MAX,
) -> np.ndarray:
    """Seuille un marqueur coloré en HSV ; gère le bouclage de teinte si h_min > h_max."""
    hsv = bgr_to_hsv_custom(bgr)
    h, s, v = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]

    if h_min <= h_max:
        h_mask = (h >= h_min) & (h <= h_max)
    else:
        h_mask = (h >= h_min) | (h <= h_max)

    marker_mask = h_mask & (s >= s_min) & (s <= s_max) & (v >= v_min) & (v <= v_max)
    return (marker_mask * 255).astype(np.uint8)


class SkinColorCalibrator:
    """Calibrateur adaptatif de peau par bornes gaussiennes (moyenne +- max(k*std, 8))."""

    def __init__(self, k_std: float = settings.CALIB_K_STD):
        self.k_std = k_std
        self.is_calibrated: bool = False
        self.cr_min: int = settings.SKIN_CR_MIN
        self.cr_max: int = settings.SKIN_CR_MAX
        self.cb_min: int = settings.SKIN_CB_MIN
        self.cb_max: int = settings.SKIN_CB_MAX
        self.mean_cr = self.std_cr = self.mean_cb = self.std_cb = 0.0

    def calibrate_from_roi(self, roi_bgr: np.ndarray) -> Dict[str, float]:
        """Estime les seuils Cr/Cb depuis une ROI peau ; impose une demi-largeur >= 8."""
        if roi_bgr.size == 0:
            return {}

        _, cr, cb = bgr_to_ycrcb_custom(roi_bgr)
        self.mean_cr = float(np.mean(cr))
        self.std_cr = float(np.std(cr))
        self.mean_cb = float(np.mean(cb))
        self.std_cb = float(np.std(cb))

        # Marge minimale de 8 unités pour éviter des seuils trop étroits sur une ROI uniforme
        margin_cr = max(self.k_std * self.std_cr, 8.0)
        margin_cb = max(self.k_std * self.std_cb, 8.0)

        self.cr_min = int(max(0, np.floor(self.mean_cr - margin_cr)))
        self.cr_max = int(min(255, np.ceil(self.mean_cr + margin_cr)))
        self.cb_min = int(max(0, np.floor(self.mean_cb - margin_cb)))
        self.cb_max = int(min(255, np.ceil(self.mean_cb + margin_cb)))
        self.is_calibrated = True

        stats = {
            "mean_cr": self.mean_cr, "std_cr": self.std_cr,
            "mean_cb": self.mean_cb, "std_cb": self.std_cb,
            "cr_min": self.cr_min, "cr_max": self.cr_max,
            "cb_min": self.cb_min, "cb_max": self.cb_max,
        }
        print(f"[SkinCalibrator] Calibrated: Cr=[{self.cr_min}, {self.cr_max}] Cb=[{self.cb_min}, {self.cb_max}]")
        return stats

    def reset_to_defaults(self) -> None:
        self.cr_min = settings.SKIN_CR_MIN
        self.cr_max = settings.SKIN_CR_MAX
        self.cb_min = settings.SKIN_CB_MIN
        self.cb_max = settings.SKIN_CB_MAX
        self.is_calibrated = False

    def get_thresholds(self) -> Tuple[int, int, int, int]:
        return self.cr_min, self.cr_max, self.cb_min, self.cb_max


# ==============================================================================
# 3. Ouverture morphologique (élément structurant 3x3 en NumPy pur)
# ==============================================================================

def erode_custom(binary_mask: np.ndarray, iterations: int = 1) -> np.ndarray:
    """Érosion binaire 3x3 : le pixel vaut 255 ssi ses 8 voisins valent 255."""
    res = binary_mask
    h, w = binary_mask.shape[:2]
    for _ in range(iterations):
        pad = np.pad(res, 1, mode="constant", constant_values=0)
        shifted = [pad[1 + dy : h + 1 + dy, 1 + dx : w + 1 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1)]
        res = np.bitwise_and.reduce(shifted)
    return res


def dilate_custom(binary_mask: np.ndarray, iterations: int = 1) -> np.ndarray:
    """Dilatation binaire 3x3 : le pixel vaut 255 ssi au moins un des 8 voisins vaut 255."""
    res = binary_mask
    h, w = binary_mask.shape[:2]
    for _ in range(iterations):
        pad = np.pad(res, 1, mode="constant", constant_values=0)
        shifted = [pad[1 + dy : h + 1 + dy, 1 + dx : w + 1 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1)]
        res = np.bitwise_or.reduce(shifted)
    return res


def morph_open_custom(binary_mask: np.ndarray, iterations: int = 1) -> np.ndarray:
    """Ouverture morphologique (érosion puis dilatation) pour supprimer le bruit isolé."""
    return dilate_custom(erode_custom(binary_mask, iterations=iterations), iterations=iterations)


# ==============================================================================
# 4. Composante connexe (BFS sur grille décimée)
# ==============================================================================

def find_largest_connected_component(
    binary_mask: np.ndarray,
    downscale: int = settings.CCL_DOWNSCALE,
) -> Tuple[np.ndarray, np.ndarray, int]:
    """
    Extrait la plus grande composante 4-connexe par parcours BFS sur grille décimée.
    Limite : la décimation par `downscale` réduit la précision spatiale au profit du temps réel.
    """
    sub_mask = binary_mask[::downscale, ::downscale]
    sh, sw = sub_mask.shape

    visited = np.zeros((sh, sw), dtype=bool)
    active_indices = np.argwhere(sub_mask > 0)
    if len(active_indices) == 0:
        return np.array([], dtype=int), np.array([], dtype=int), 0

    largest_points: List[Tuple[int, int]] = []

    for r, c in active_indices:
        if not visited[r, c]:
            component = []
            queue = [(r, c)]
            visited[r, c] = True

            while queue:
                cr, cc = queue.pop()
                component.append((cr, cc))

                for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    nr, nc = cr + dr, cc + dc
                    if 0 <= nr < sh and 0 <= nc < sw and not visited[nr, nc] and sub_mask[nr, nc] > 0:
                        visited[nr, nc] = True
                        queue.append((nr, nc))

            if len(component) > len(largest_points):
                largest_points = component

    if not largest_points:
        return np.array([], dtype=int), np.array([], dtype=int), 0

    sub_pts = np.array(largest_points, dtype=np.int32)
    y_full = sub_pts[:, 0] * downscale
    x_full = sub_pts[:, 1] * downscale
    estimated_area = int(len(largest_points) * (downscale**2))
    return y_full, x_full, estimated_area


# ==============================================================================
# 5. Centroïde et bout du doigt
# ==============================================================================

def compute_centroid(x_coords: np.ndarray, y_coords: np.ndarray) -> Tuple[float, float]:
    """Calcule la moyenne arithmétique (cx, cy) des pixels de la composante."""
    if len(x_coords) == 0:
        return 0.0, 0.0
    return float(np.mean(x_coords)), float(np.mean(y_coords))


def find_fingertip(
    x_coords: np.ndarray,
    y_coords: np.ndarray,
    cx: float,
    cy: float,
    method: str = settings.FINGERTIP_METHOD,
) -> Tuple[float, float]:
    """
    Estime le bout du doigt via 'HIGHEST' (y min) ou 'FARTHEST' (dist^2 max au centroïde).
    Limite : 'FARTHEST' peut sauter vers le poignet si l'avant-bras entre dans le masque.
    """
    if len(x_coords) == 0:
        return 0.0, 0.0

    if method == "HIGHEST":
        idx = int(np.argmin(y_coords))
        return float(x_coords[idx]), float(y_coords[idx])

    dist_sq = (x_coords - cx) ** 2 + (y_coords - cy) ** 2
    idx = int(np.argmax(dist_sq))
    return float(x_coords[idx]), float(y_coords[idx])


# ==============================================================================
# 6. Stabilisation temporelle (Zone morte + EMA)
# ==============================================================================

class PointerStabilizer:
    """
    Supprime le tremblement de la main et les courtes pertes de détection via :
      1. Zone morte circulaire (déplacement < deadzone fige la sortie).
      2. Moyenne mobile exponentielle (EMA) : P_lissé = alpha * P_brut + (1 - alpha) * P_préc.
      3. Hystérésis sur max_lost_frames avant réinitialisation.
    """

    def __init__(
        self,
        alpha: float = settings.SMOOTHING_ALPHA,
        deadzone: float = settings.DEADZONE_RADIUS,
        max_lost_frames: int = settings.MAX_LOST_FRAMES,
    ):
        self.alpha = alpha
        self.deadzone = deadzone
        self.max_lost_frames = max_lost_frames

        self.smooth_x: float = 0.0
        self.smooth_y: float = 0.0
        self.is_active: bool = False
        self.consecutive_lost_frames: int = 0

        self.raw_history_x: deque = deque(maxlen=100)
        self.raw_history_y: deque = deque(maxlen=100)
        self.smooth_history_x: deque = deque(maxlen=100)
        self.smooth_history_y: deque = deque(maxlen=100)

        self.total_frames: int = 0
        self.detected_frames: int = 0

    def update(
        self, raw_pointer: Dict[str, Union[bool, float, int]]
    ) -> Dict[str, Union[bool, float, int]]:
        """Filtre la détection brute et retourne le dictionnaire d'échange stabilisé."""
        self.total_frames += 1

        if not raw_pointer["detected"]:
            self.consecutive_lost_frames += 1
            if self.consecutive_lost_frames >= self.max_lost_frames:
                self.is_active = False

            return {
                "detected": False,
                "x": self.smooth_x if self.is_active else 0.0,
                "y": self.smooth_y if self.is_active else 0.0,
                "raw_x": 0.0,
                "raw_y": 0.0,
                "area": 0,
            }

        self.detected_frames += 1
        rx = float(raw_pointer["raw_x"])
        ry = float(raw_pointer["raw_y"])
        area = int(raw_pointer["area"])

        if not self.is_active:
            # Accrochage immédiat à la première détection pour éviter une traînée depuis (0, 0)
            self.smooth_x = rx
            self.smooth_y = ry
            self.is_active = True
            self.consecutive_lost_frames = 0
        else:
            self.consecutive_lost_frames = 0
            displacement = float(np.hypot(rx - self.smooth_x, ry - self.smooth_y))
            if displacement >= self.deadzone:
                self.smooth_x = self.alpha * rx + (1.0 - self.alpha) * self.smooth_x
                self.smooth_y = self.alpha * ry + (1.0 - self.alpha) * self.smooth_y

        self.raw_history_x.append(rx)
        self.raw_history_y.append(ry)
        self.smooth_history_x.append(self.smooth_x)
        self.smooth_history_y.append(self.smooth_y)

        result: Dict[str, Union[bool, float, int]] = {
            "detected": True,
            "x": float(self.smooth_x),
            "y": float(self.smooth_y),
            "raw_x": float(rx),
            "raw_y": float(ry),
            "area": area,
        }

        if "cx" in raw_pointer and "cy" in raw_pointer:
            result["cx"] = float(raw_pointer["cx"])
            result["cy"] = float(raw_pointer["cy"])

        return result

    def get_stability_metrics(self) -> Dict[str, float]:
        """Calcule l'écart-type du tremblement (px), la réduction (%) et le taux de détection (%)."""
        if len(self.raw_history_x) < 5:
            return {
                "std_raw": 0.0,
                "std_smooth": 0.0,
                "jitter_reduction_pct": 0.0,
                "detection_rate_pct": (
                    (self.detected_frames / self.total_frames * 100.0)
                    if self.total_frames > 0
                    else 0.0
                ),
            }

        rx_arr = np.array(self.raw_history_x)
        ry_arr = np.array(self.raw_history_y)
        sx_arr = np.array(self.smooth_history_x)
        sy_arr = np.array(self.smooth_history_y)

        std_raw = float(np.hypot(np.std(rx_arr), np.std(ry_arr)))
        std_smooth = float(np.hypot(np.std(sx_arr), np.std(sy_arr)))
        reduction = ((std_raw - std_smooth) / std_raw * 100.0) if std_raw > 1e-4 else 0.0
        det_rate = (self.detected_frames / self.total_frames * 100.0) if self.total_frames > 0 else 0.0

        return {
            "std_raw": std_raw,
            "std_smooth": std_smooth,
            "jitter_reduction_pct": max(0.0, reduction),
            "detection_rate_pct": det_rate,
        }

    def reset(self) -> None:
        """Réinitialise l'état du filtre et les historiques."""
        self.smooth_x = 0.0
        self.smooth_y = 0.0
        self.is_active = False
        self.consecutive_lost_frames = 0
        self.raw_history_x.clear()
        self.raw_history_y.clear()
        self.smooth_history_x.clear()
        self.smooth_history_y.clear()


# ==============================================================================
# 7. Pipeline complet de détection
# ==============================================================================

def detect_pointer(
    frame_bgr: np.ndarray,
    calibrator: Optional[SkinColorCalibrator] = None,
    mode: str = "SKIN",
    fingertip_method: str = settings.FINGERTIP_METHOD,
    stabilizer: Optional[PointerStabilizer] = None,
) -> Tuple[Dict[str, Union[bool, float, int]], np.ndarray]:
    """Exécute le pipeline complet : couleur -> ouverture -> CCL -> bout du doigt -> stabilisation."""
    if mode == "SKIN":
        if calibrator is not None:
            cr_min, cr_max, cb_min, cb_max = calibrator.get_thresholds()
        else:
            cr_min, cr_max, cb_min, cb_max = (
                settings.SKIN_CR_MIN,
                settings.SKIN_CR_MAX,
                settings.SKIN_CB_MIN,
                settings.SKIN_CB_MAX,
            )
        raw_mask = segment_skin_custom(frame_bgr, cr_min, cr_max, cb_min, cb_max)
    else:
        raw_mask = segment_marker_custom(frame_bgr)

    clean_mask = morph_open_custom(raw_mask, iterations=settings.MORPH_ITERATIONS)
    y_pts, x_pts, area = find_largest_connected_component(
        clean_mask, downscale=settings.CCL_DOWNSCALE
    )

    if area < settings.MIN_CONTOUR_AREA or len(x_pts) == 0:
        raw_pointer = {
            "detected": False,
            "x": 0.0,
            "y": 0.0,
            "raw_x": 0.0,
            "raw_y": 0.0,
            "area": area,
        }
    else:
        cx, cy = compute_centroid(x_pts, y_pts)
        fx, fy = find_fingertip(x_pts, y_pts, cx, cy, method=fingertip_method)
        raw_pointer = {
            "detected": True,
            "x": float(fx),
            "y": float(fy),
            "raw_x": float(fx),
            "raw_y": float(fy),
            "area": int(area),
            "cx": float(cx),
            "cy": float(cy),
        }

    pointer = stabilizer.update(raw_pointer) if stabilizer is not None else raw_pointer
    return pointer, clean_mask
