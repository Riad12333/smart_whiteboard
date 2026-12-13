"""
Camera-to-Board Geometric Calibration module (Step 5).
Ported from calibration/whiteboard_project (4)/calibration.py.
Part of the Smart Interactive Whiteboard project (USTHB 2026-2027).

Two levels:
 1) Intrinsics (TP4): calib.npz (K, dist) -> lens distortion correction of the pointer.
    Produced by: python modules/calibration.py --intrinsics
 2) Board geometry: a checkerboard whose position on the board is KNOWN gives
    many image <-> board point correspondences. The homography H (3x3, image -> board)
    is estimated by a NORMALIZED DLT solved with SVD (NumPy, our own implementation).
    The calibration runs INSIDE the application (Settings > "Recalibrer Camera" or key 'k'),
    without blocking the interface (checkerboard detection in a background thread):
      - AUTOMATIC: checkerboard displayed full screen on the board (projector / TV),
                   corners collected with no action ("projected" method)
      - MANUAL   : ONE printed checkerboard placed successively in the 4 board corners,
                   NEXT validates each corner ("printed" method)
    calibration.mode in config/settings.json: "ask" (choice screen), "auto" or "manual".

Coordinate systems:
 - image : camera pixels (x, y), origin top-left;
 - board : interface pixels (u, v) in [0, BOARD_WIDTH] x [0, BOARD_HEIGHT],
           origin = top-left corner of the board, U to the right, V downwards.

Validation: reprojection error on all checkerboard corners + "leave-one-corner-out" error
(H estimated with 3 corners, tested on the 4th: measures how well H extrapolates).

OpenCV calls (justified): findChessboardCorners / cornerSubPix (sub-pixel checkerboard
corner detection), calibrateCamera / projectPoints (intrinsics, TP4), undistortPoints
(lens distortion), VideoCapture / imshow / waitKey / drawing (capture, windows, debug overlays).
No cv2.findHomography / cv2.warpPerspective: H is computed by us.
"""

import argparse
import json
import os
import sys
import threading
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import cv2
import numpy as np

from config import settings


def _abs(path: str) -> str:
    """Resolve a project-relative path."""
    return path if os.path.isabs(path) else str(PROJECT_ROOT / path)


# ==============================================================================
# Homography: normalized DLT (own implementation)
# ==============================================================================
def _normalize(p: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    """Hartley normalization: centroid -> origin, mean distance -> sqrt(2)."""
    c = p.mean(axis=0)
    s = np.sqrt(2.0) / max(np.mean(np.linalg.norm(p - c, axis=1)), 1e-12)
    T = np.array([[s, 0, -s * c[0]], [0, s, -s * c[1]], [0, 0, 1.0]])
    ph = np.c_[p, np.ones(len(p))] @ T.T
    return ph, T


def compute_homography_dlt(src_pts, dst_pts) -> np.ndarray:
    """
    Estimate H such that dst ~ H * src from N >= 4 point pairs.

    Each pair (x, y) -> (u, v) gives 2 rows of A (A h = 0, h = 9 entries of H):
      [-x, -y, -1,  0,  0,  0, u*x, u*y, u]
      [ 0,  0,  0, -x, -y, -1, v*x, v*y, v]
    h = right singular vector of A for the smallest singular value (least squares
    when N > 4, exact when N = 4). Points are normalized first (Hartley) for
    numerical stability, then H is de-normalized and scaled so that H[2,2] = 1.
    """
    src = np.asarray(src_pts, np.float64).reshape(-1, 2)
    dst = np.asarray(dst_pts, np.float64).reshape(-1, 2)
    if len(src) < 4 or len(src) != len(dst):
        raise ValueError("DLT requires at least 4 corresponding point pairs.")
    sn, Ts = _normalize(src)
    dn, Td = _normalize(dst)
    A = []
    for (x, y, _), (u, v, _) in zip(sn, dn):
        A.append([-x, -y, -1, 0, 0, 0, u * x, u * y, u])
        A.append([0, 0, 0, -x, -y, -1, v * x, v * y, v])
    _, _, Vt = np.linalg.svd(np.array(A))
    Hn = Vt[-1].reshape(3, 3)
    H = np.linalg.inv(Td) @ Hn @ Ts          # de-normalization
    return H / H[2, 2]


def apply_h(H: np.ndarray, pts) -> np.ndarray:
    """Apply H to Nx2 points (homogeneous coordinates, then division by w)."""
    pts = np.atleast_2d(np.asarray(pts, np.float64))
    ph = np.c_[pts, np.ones(len(pts))] @ H.T
    return ph[:, :2] / ph[:, 2:3]


def transform_point_homography(x: float, y: float, H: np.ndarray) -> Tuple[float, float]:
    """
    Map one point: [s*u, s*v, s]^T = H [x, y, 1]^T, then u = su/s, v = sv/s.
    """
    s = H[2, 0] * x + H[2, 1] * y + H[2, 2]
    if abs(s) < 1e-9:
        s = 1e-9  # prevent division by zero
    u = (H[0, 0] * x + H[0, 1] * y + H[0, 2]) / s
    v = (H[1, 0] * x + H[1, 1] * y + H[1, 2]) / s
    return float(u), float(v)


def evaluate_calibration_error(src_pts, dst_pts, H, validation_pairs=None) -> Dict[str, float]:
    """Reprojection error (px) on the fitting points and, optionally, on validation pairs."""
    src = np.asarray(src_pts, np.float64).reshape(-1, 2)
    dst = np.asarray(dst_pts, np.float64).reshape(-1, 2)
    err = np.linalg.norm(apply_h(H, src) - dst, axis=1)
    results = {"mean_corner_error_px": float(err.mean()), "max_corner_error_px": float(err.max())}
    if validation_pairs:
        vs = np.array([p[0] for p in validation_pairs], np.float64)
        vd = np.array([p[1] for p in validation_pairs], np.float64)
        verr = np.linalg.norm(apply_h(H, vs) - vd, axis=1)
        results["mean_validation_error_px"] = float(verr.mean())
        results["max_validation_error_px"] = float(verr.max())
    return results


# ==============================================================================
# Checkerboard geometry
# ==============================================================================
CORNERS = [("tl", "TOP-LEFT"), ("tr", "TOP-RIGHT"), ("br", "BOTTOM-RIGHT"), ("bl", "BOTTOM-LEFT")]


def layout(cols: int, rows: int, W: int, H: int, fill: float = 0.84) -> Tuple[int, int, int]:
    """Position of the projected checkerboard: (x0, y0, square size). White margin around."""
    nx, ny = cols + 1, rows + 1                  # squares = inner corners + 1
    sq = int(min(fill * W / nx, fill * H / ny))
    return (W - nx * sq) // 2, (H - ny * sq) // 2, sq


def checkerboard_image(cols: int, rows: int, W: int, H: int) -> np.ndarray:
    """uint8 image (HxW) of the checkerboard to project, white background (quiet zone)."""
    x0, y0, sq = layout(cols, rows, W, H)
    img = np.full((H, W), 255, np.uint8)
    for j in range(rows + 1):
        for i in range(cols + 1):
            if (i + j) % 2 == 0:
                img[y0 + j * sq:y0 + (j + 1) * sq, x0 + i * sq:x0 + (i + 1) * sq] = 0
    return img


def reference_points(cols: int, rows: int, W: int, H: int) -> np.ndarray:
    """BOARD coordinates of the inner corners of the projected checkerboard, row by row."""
    x0, y0, sq = layout(cols, rows, W, H)
    return np.array([[x0 + (i + 1) * sq, y0 + (j + 1) * sq]
                     for j in range(rows) for i in range(cols)], np.float64)


def footprint_mm(cols: int, rows: int) -> Tuple[float, float]:
    """Size of the printed checkerboard (squares = inner corners + 1) in mm."""
    s = settings.CALIB_SQUARE_MM
    return (cols + 1) * s, (rows + 1) * s


def corner_origin_mm(cols: int, rows: int, corner: str) -> Tuple[float, float]:
    """Top-left of the printed checkerboard placed in a board corner, in mm (board frame)."""
    bw, bh = settings.CALIB_BOARD_SIZE_MM
    m = settings.CALIB_CORNER_MARGIN_MM
    pw, ph = footprint_mm(cols, rows)
    x0 = m if corner in ("tl", "bl") else bw - m - pw
    y0 = m if corner in ("tl", "tr") else bh - m - ph
    return x0, y0


def corner_reference_points(cols: int, rows: int, W: int, H: int, corner: str) -> np.ndarray:
    """Inner corners of the checkerboard placed in `corner`: mm -> board pixels.
    The checkerboard keeps the SAME orientation in the 4 corners (moved, not rotated)."""
    s = settings.CALIB_SQUARE_MM
    bw, bh = settings.CALIB_BOARD_SIZE_MM
    x0, y0 = corner_origin_mm(cols, rows, corner)
    mm = np.array([[x0 + (i + 1) * s, y0 + (j + 1) * s] for j in range(rows) for i in range(cols)], np.float64)
    return mm * np.array([W / bw, H / bh])


def detect_checkerboard(gray: np.ndarray, pattern: Tuple[int, int], max_width: int = 960) -> Optional[np.ndarray]:
    """Inner corners (N,2) with sub-pixel precision, or None.
    Detection on a REDUCED image with FAST_CHECK (fast reject), then cornerSubPix at full
    resolution (on 1080p, a full findChessboardCorners can block for seconds).
    OpenCV: findChessboardCorners + cornerSubPix (justified: robust sub-pixel corners)."""
    h, w = gray.shape[:2]
    k = min(1.0, max_width / float(w))
    small = cv2.resize(gray, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1.0 else gray
    flags = cv2.CALIB_CB_ADAPTIVE_THRESH + cv2.CALIB_CB_NORMALIZE_IMAGE + cv2.CALIB_CB_FAST_CHECK
    ok, corners = cv2.findChessboardCorners(small, pattern, flags)
    if not ok:
        return None
    if k < 1.0:                                   # back to full-resolution coordinates
        corners = ((corners + 0.5) / k - 0.5).astype(np.float32)
    # Refinement window adapted to the square size seen in the image: a fixed 11x11 window
    # (23 px wide) is larger than a small checkerboard square (e.g. 30 mm squares on a 1.2 m
    # board at 640x480 are ~13 px) and makes neighbouring corners collapse onto each other.
    grid = corners.reshape(pattern[1], pattern[0], 2)
    spacing = min(np.linalg.norm(np.diff(grid, axis=1), axis=2).min(),
                  np.linalg.norm(np.diff(grid, axis=0), axis=2).min())
    win = int(np.clip(0.4 * spacing, 2, 11))
    crit = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 0.001)
    corners = cv2.cornerSubPix(gray, corners, (win, win), (-1, -1), crit)
    return corners.reshape(-1, 2)


def orient_corners(c) -> np.ndarray:
    """Corner order is ambiguous (180 deg rotation): force the 1st corner to be top-left
    (camera facing the board, image not mirrored)."""
    c = np.asarray(c, np.float64).reshape(-1, 2)
    if c[0].sum() > c[-1].sum():
        c = c[::-1]
    return c


# ==============================================================================
# Calibrator: intrinsics + homography, persistence
# ==============================================================================
class BoardCalibrator:
    """Holds intrinsics (K, dist) and the image -> board homography H, with validation metrics."""

    def __init__(self, save_path: str = settings.CALIBRATION_DATA_PATH):
        self.save_path = _abs(save_path)
        self.W, self.Hh = int(settings.BOARD_WIDTH), int(settings.BOARD_HEIGHT)
        self.dst_corners: List[List[float]] = [[0.0, 0.0], [float(self.W), 0.0],
                                               [float(self.W), float(self.Hh)], [0.0, float(self.Hh)]]
        self.src_corners: List[List[float]] = []   # board corners seen in the camera image
        self.H: Optional[np.ndarray] = None
        self.is_calibrated: bool = False
        self.last_metrics: Dict[str, float] = {}
        self.method: str = ""
        # intrinsics (TP4)
        self.mtx0 = self.mtx = self.dist = None
        self.cal_size = None
        self._scaled_for = None
        self.load_intrinsics()
        self.load()

    # ---------------- intrinsics ----------------
    def load_intrinsics(self, path: str = settings.CALIB_INTRINSICS_PATH) -> bool:
        path = _abs(path)
        if not os.path.exists(path):
            return False
        d = np.load(path)
        self.mtx0 = d["mtx"].astype(np.float64)
        self.dist = d["dist"].astype(np.float64)
        self.cal_size = tuple(int(v) for v in d["size"]) if "size" in d.files else None
        self.mtx = self.mtx0.copy()
        print(f"[BoardCalibrator] Intrinsics loaded from '{path}'.")
        return True

    def ensure_intrinsics(self, shape) -> None:
        """Rescale K if the stream resolution differs from the calibration resolution."""
        if self.mtx0 is None:
            return
        h, w = shape[:2]
        if self._scaled_for == (w, h):
            return
        self._scaled_for = (w, h)
        m = self.mtx0.copy()
        if self.cal_size and self.cal_size != (w, h):
            sx, sy = w / self.cal_size[0], h / self.cal_size[1]
            m[0, 0] *= sx; m[0, 2] *= sx
            m[1, 1] *= sy; m[1, 2] *= sy
        self.mtx = m

    def undistort(self, pts) -> np.ndarray:
        """Pixel points (N,2) -> undistorted points in the same pixels (P=K).
        OpenCV: undistortPoints (justified: inverse of the non-linear distortion model)."""
        pts = np.asarray(pts, np.float64).reshape(-1, 2)
        if self.mtx is None:
            return pts
        if self._scaled_for is None:            # default: frames resized to FRAME_WIDTH x FRAME_HEIGHT
            self.ensure_intrinsics((settings.FRAME_HEIGHT, settings.FRAME_WIDTH))
        return cv2.undistortPoints(pts.reshape(-1, 1, 2), self.mtx, self.dist, P=self.mtx).reshape(-1, 2)

    def map_point(self, x: float, y: float) -> Tuple[float, float]:
        """Camera pixel -> board pixel (undistort, then H). Requires is_calibrated."""
        ux, uy = self.undistort([[x, y]])[0]
        return transform_point_homography(ux, uy, self.H)

    # ---------------- homography ----------------
    def snapshot(self) -> Dict:
        """Copy of the current calibration, to restore it if a new one is worse."""
        return {"H": None if self.H is None else self.H.copy(), "metrics": dict(self.last_metrics),
                "method": self.method, "src": [list(p) for p in self.src_corners],
                "ok": self.is_calibrated}

    def restore(self, snap: Dict) -> None:
        self.H, self.last_metrics, self.method = snap["H"], snap["metrics"], snap["method"]
        self.src_corners, self.is_calibrated = snap["src"], snap["ok"]

    def _set_result(self, H: np.ndarray, metrics: Dict[str, float], method: str) -> None:
        self.H = H
        self.last_metrics = metrics
        self.method = method
        self.is_calibrated = True
        # board corners as seen in the (undistorted) image, for overlays / ML board polygon
        self.src_corners = apply_h(np.linalg.inv(H), self.dst_corners).tolist()
        print(f"[BoardCalibrator] H estimated ({method}): mean {metrics['mean_corner_error_px']:.3f} px, "
              f"max {metrics['max_corner_error_px']:.3f} px, "
              f"validation {metrics.get('mean_validation_error_px', float('nan')):.3f} px")

    def set_camera_corners(self, corners) -> bool:
        """Manual mode: 4 clicked camera corners (TL, TR, BR, BL) -> H.
        With only 4 points the fit is exact, so the validation error stays 0:
        prefer a checkerboard mode for a real measurement."""
        if len(corners) != 4:
            return False
        src = self.undistort(corners)
        try:
            H = compute_homography_dlt(src, self.dst_corners)
        except Exception as e:
            print(f"[BoardCalibrator] Error computing homography: {e}")
            return False
        m = evaluate_calibration_error(src, self.dst_corners, H)
        m["mean_validation_error_px"] = m["mean_corner_error_px"]
        self._set_result(H, m, "manual")
        return True

    def calibrate_projected(self, samples: List[np.ndarray], pattern: Tuple[int, int]) -> Dict[str, float]:
        """Projected checkerboard: median of detections -> H.
        Validation: H estimated from the 4 EXTREME corners only, tested on all corners."""
        cols, rows = pattern
        img = self.undistort(np.median(np.stack(samples), axis=0))
        ref = reference_points(cols, rows, self.W, self.Hh)
        H = compute_homography_dlt(img, ref)
        m = evaluate_calibration_error(img, ref, H)
        idx = [0, cols - 1, (rows - 1) * cols, rows * cols - 1]
        H4 = compute_homography_dlt(img[idx], ref[idx])
        err4 = np.linalg.norm(apply_h(H4, img) - ref, axis=1)
        m["mean_validation_error_px"] = float(err4.mean())
        m["max_validation_error_px"] = float(err4.max())
        self._set_result(H, m, "projected")
        return m

    def calibrate_corners(self, items: List[Tuple[str, np.ndarray]], pattern: Tuple[int, int]) -> Dict[str, float]:
        """Printed checkerboard in the 4 corners: items = [(corner, median image corners (N,2)), ...].
        H fitted on all 4 x cols*rows correspondences. Validation = leave-one-corner-out."""
        cols, rows = pattern
        per = [(self.undistort(pts), corner_reference_points(cols, rows, self.W, self.Hh, c)) for c, pts in items]
        src = np.vstack([p[0] for p in per])
        dst = np.vstack([p[1] for p in per])
        H = compute_homography_dlt(src, dst)
        m = evaluate_calibration_error(src, dst, H)
        loo = []
        for k in range(len(per)):
            s = np.vstack([p[0] for i, p in enumerate(per) if i != k])
            d = np.vstack([p[1] for i, p in enumerate(per) if i != k])
            Hk = compute_homography_dlt(s, d)
            loo.append(np.linalg.norm(apply_h(Hk, per[k][0]) - per[k][1], axis=1))
        loo = np.concatenate(loo)
        m["mean_validation_error_px"] = float(loo.mean())
        m["max_validation_error_px"] = float(loo.max())
        self._set_result(H, m, "printed")
        return m

    # ---------------- persistence ----------------
    def save(self) -> bool:
        if not self.is_calibrated or self.H is None:
            print("[BoardCalibrator] Cannot save: not calibrated.")
            return False
        data = {
            "method": self.method,
            "board_width": self.W,
            "board_height": self.Hh,
            "intrinsics_used": self.mtx is not None,
            "src_camera_corners": self.src_corners,
            "dst_board_corners": self.dst_corners,
            "homography_matrix": self.H.tolist(),
            "metrics": self.last_metrics,
        }
        try:
            os.makedirs(os.path.dirname(self.save_path) or ".", exist_ok=True)
            with open(self.save_path, "w", encoding="utf-8") as f:
                json.dump(data, f, indent=4)
            print(f"[BoardCalibrator] Calibration saved to '{self.save_path}'.")
            return True
        except Exception as e:
            print(f"[BoardCalibrator] Error saving calibration: {e}")
            return False

    def load(self) -> bool:
        if not os.path.exists(self.save_path):
            return False
        try:
            with open(self.save_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            self.H = np.array(data["homography_matrix"], dtype=np.float64)
            self.src_corners = data["src_camera_corners"]
            self.last_metrics = data.get("metrics", {})
            self.method = data.get("method", "manual")
            self.is_calibrated = True
            print(f"[BoardCalibrator] Loaded existing calibration from '{self.save_path}'.")
            return True
        except Exception as e:
            print(f"[BoardCalibrator] Failed to load calibration: {e}")
            self.is_calibrated, self.H = False, None
            return False


# ==============================================================================
# In-app calibration (non-blocking), same method as calibration/whiteboard_project (4)
# ==============================================================================
def _put(img, text, y, color=(0, 255, 255), scale=0.6):
    """Debug text overlay on the camera preview (OpenCV: putText, display only)."""
    cv2.putText(img, text, (12, y), cv2.FONT_HERSHEY_SIMPLEX, scale, (0, 0, 0), 4, cv2.LINE_AA)
    cv2.putText(img, text, (12, y), cv2.FONT_HERSHEY_SIMPLEX, scale, color, 1, cv2.LINE_AA)


def _text_center(img, lines, cy, color, scale=1.0, thick=2):
    """Centered multi-line text on the board canvas (OpenCV: getTextSize/putText, display only)."""
    if isinstance(lines, str):
        lines = lines.split("\n")
    step = int(42 * scale)
    y = int(cy - step * (len(lines) - 1) / 2)
    for line in lines:
        (tw, _), _ = cv2.getTextSize(line, cv2.FONT_HERSHEY_SIMPLEX, scale, thick)
        cv2.putText(img, line, ((img.shape[1] - tw) // 2, y), cv2.FONT_HERSHEY_SIMPLEX,
                    scale, color, thick, cv2.LINE_AA)
        y += step


def _dashed_rect(img, p0, p1, color, thick=4, dash=14, gap=10):
    """Dashed rectangle drawn with short line segments (where to put the checkerboard)."""
    (x0, y0), (x1, y1) = p0, p1
    for a, b in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
        length = float(np.hypot(b[0] - a[0], b[1] - a[1]))
        n = max(1, int(length // (dash + gap)))
        for k in range(n + 1):
            t0 = min(1.0, k * (dash + gap) / max(length, 1.0))
            t1 = min(1.0, (k * (dash + gap) + dash) / max(length, 1.0))
            q0 = (int(a[0] + (b[0] - a[0]) * t0), int(a[1] + (b[1] - a[1]) * t0))
            q1 = (int(a[0] + (b[0] - a[0]) * t1), int(a[1] + (b[1] - a[1]) * t1))
            cv2.line(img, q0, q1, color, thick, cv2.LINE_AA)


class AsyncDetector:
    """Checkerboard detection in a background thread: the interface never freezes
    (OpenCV releases the GIL while it computes)."""

    def __init__(self):
        self.busy = False
        self.ready = False
        self.result = None

    def submit(self, frame: np.ndarray, pattern: Tuple[int, int]) -> bool:
        if self.busy:
            return False
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        self.busy, self.ready = True, False
        threading.Thread(target=self._run, args=(gray, pattern), daemon=True).start()
        return True

    def _run(self, gray, pattern):
        try:
            self.result = detect_checkerboard(gray, pattern)
        except Exception:
            self.result = None
        self.ready = True
        self.busy = False

    def poll(self):
        """(True, corners or None) when a new result is available."""
        if self.ready:
            self.ready = False
            return True, self.result
        return False, None


WHITE, BLACK = (255, 255, 255), (0, 0, 0)
CORNER_FR = {"tl": "HAUT-GAUCHE", "tr": "HAUT-DROIT", "br": "BAS-DROIT", "bl": "BAS-GAUCHE"}
GREEN, RED, DARK = (47, 122, 10), (32, 0, 176), (40, 40, 40)


class CalibrationSession:
    """
    Board calibration screen run INSIDE the application, one step per main-loop frame.
      - AUTOMATIC: the checkerboard is shown full screen on the board (projector / TV);
        detection starts after CALIB_SETTLE_DELAY_S and CALIB_FRAMES detections are
        collected without any action ("projected" method).
      - MANUAL: one printed checkerboard placed in the 4 corners (TL, TR, BR, BL), same
        orientation; NEXT starts the capture of each corner ("printed" method).
      - CLICK (fallback): the operator clicks the 4 board corners in the camera preview.
        Exact fit with 4 points, so no independent validation: last resort only.
    The checkerboard modes end with the normalized DLT and the validation errors. A result
    above CALIB_MAX_ERROR_PX does NOT replace a previous good calibration.
    Controls: NEXT (left click) = choose / validate, PREVIOUS (right click) or Esc = cancel.
    """

    def __init__(self, calibrator: BoardCalibrator, has_camera: bool = True, mode: Optional[str] = None):
        self.cal = calibrator
        self.W, self.H = calibrator.W, calibrator.Hh
        self.det = AsyncDetector()
        self.active = True
        self.overlay = None              # last detected corners (camera preview)
        self.found = False
        self.msg = ""
        self.ok = False
        self.mode = None
        self.state = "choose"
        self.done_t = 0.0
        if not has_camera:
            self._finish("Pas de camera : calibration impossible.", ok=False)
            return
        mode = mode or settings.CALIB_MODE
        if mode in ("auto", "manual", "click"):
            self._start(mode)

    # ---------------------------------------------------------------- state
    def _start(self, mode: str) -> None:
        self.mode = mode
        if mode == "click":
            self.state, self.clicks, self.msg = "click", [], ""
            self.pattern = tuple(settings.CALIB_PATTERN_PRINTED)
            return
        auto = mode == "auto"
        self.pattern = tuple(settings.CALIB_PATTERN_PROJECTED if auto else settings.CALIB_PATTERN_PRINTED)
        self.samples: List[np.ndarray] = []
        self.items: List[Tuple[str, np.ndarray]] = []
        self.step = 0
        self.t0 = time.time()
        self.cap_t = 0.0
        self.sub_t = 0.0
        self.state = "run" if auto else "wait"
        self.msg = "En attente de la camera..."
        if auto:
            gray = checkerboard_image(self.pattern[0], self.pattern[1], self.W, self.H)
            self.board_img = cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)

    def _finish(self, text: str, ok: bool) -> None:
        self.state, self.msg, self.ok, self.done_t = "done", text, ok, time.time()

    def cancel(self) -> None:
        """Leave without touching the current calibration."""
        self.active = False

    def _compute(self, fn, *args) -> None:
        """Run a calibration method, then keep or reject its result."""
        snap = self.cal.snapshot()
        try:
            metrics = fn(*args)
        except Exception as e:
            self.cal.restore(snap)
            self._finish("Echec du calcul : %s" % e, ok=False)
            return
        self._apply(metrics, snap)

    def _apply(self, m: Dict[str, float], snap: Dict) -> None:
        """Save a good result. A bad one (mean error >= CALIB_MAX_ERROR_PX) is rejected if a
        previous calibration exists; with no previous one it is kept (better than nothing)."""
        ok = m["mean_corner_error_px"] < settings.CALIB_MAX_ERROR_PX
        check = "leave-one-corner-out" if self.mode == "manual" else "controle 4 coins"
        errors = ("erreur moyenne %.2f px   max %.2f px\n(%s : %.2f px)"
                  % (m["mean_corner_error_px"], m["max_corner_error_px"], check, m["mean_validation_error_px"]))
        if ok:
            self.cal.save()
            self._finish("Calibration OK\n" + errors, ok=True)
        elif snap["ok"]:
            self.cal.restore(snap)
            print("[Calibration] Resultat rejete : ancienne calibration conservee.")
            self._finish("Calibration MAUVAISE - recommencez\n" + errors
                         + "\nAncienne calibration conservee", ok=False)
        else:
            self.cal.save()
            self._finish("Calibration MAUVAISE - recommencez\n" + errors
                         + "\n(gardee faute de mieux : aucune calibration precedente)", ok=False)

    # ---------------------------------------------------------------- update
    def update(self, frame: Optional[np.ndarray], event: Optional[str], key: int = -1,
               click_xy: Optional[Tuple[int, int]] = None,
               preview_xy: Optional[Tuple[int, int]] = None) -> bool:
        """Advance one frame. event = "LEFT_CLICK" | "RIGHT_CLICK" | None.
        click_xy = mouse click on the board canvas; preview_xy = mouse click on the camera
        preview (camera pixels, used by the CLICK mode). Returns self.active."""
        now = time.time()
        if key == 27 or event == "RIGHT_CLICK":
            if self.state == "done":
                self.active = False
            else:
                self.cancel()
            return self.active

        if self.state == "choose":
            third = None if click_xy is None else min(2, int(3 * click_xy[0] / self.W))
            if key == ord("1") or (event == "LEFT_CLICK" and third in (None, 0)):
                self._start("auto")
            elif key == ord("2") or (event == "LEFT_CLICK" and third == 1):
                self._start("manual")
            elif key == ord("3") or (event == "LEFT_CLICK" and third == 2):
                self._start("click")
            return self.active

        if self.state == "click":
            if key in (ord("r"), ord("R")):
                self.clicks = []
            elif preview_xy is not None and len(self.clicks) < 4:
                self.clicks.append((int(preview_xy[0]), int(preview_xy[1])))
                if len(self.clicks) == 4:
                    if self.cal.set_camera_corners(self.clicks):
                        self.cal.save()
                        self._finish("Calibration par 4 clics enregistree\n"
                                     "(4 points : ajustement exact,\npas de validation independante)", ok=True)
                    else:
                        self.clicks = []
                        self.msg = "Points invalides - recommencez"
            return self.active

        if self.state == "done":
            if event == "LEFT_CLICK" or now - self.done_t > settings.CALIB_RESULT_DISPLAY_S:
                self.active = False
            return self.active

        if self.state == "wait" and event == "LEFT_CLICK":
            self.state, self.samples = "capture", []
            self.cap_t = now
            self.msg = ""

        ok, c = self.det.poll()                       # result of the detection thread
        if ok:
            self._handle(c, now)
            if self.state == "done":
                return self.active
        if frame is None:
            self.msg = "Pas d'image camera"
            return self.active
        if self.det.busy:
            return self.active
        if self.state == "capture" and now - self.cap_t < settings.CALIB_CAPTURE_DELAY_S:
            return self.active                        # time to move the hand away
        if self.mode == "auto" and now - self.t0 < settings.CALIB_SETTLE_DELAY_S:
            return self.active                        # let the displayed checkerboard settle
        self.sub_t = now
        self.det.submit(frame, self.pattern)
        return self.active

    def _handle(self, c: Optional[np.ndarray], now: float) -> None:
        N = settings.CALIB_FRAMES
        self.overlay = c
        self.found = c is not None
        if self.mode == "manual":
            if self.state == "wait":
                self.msg = ("Damier detecte - appuyez sur NEXT" if self.found
                            else "Damier pas encore detecte (voir l'apercu camera)")
                return
            if self.sub_t < self.cap_t + settings.CALIB_CAPTURE_DELAY_S:
                return                                # frame taken before the capture delay
            if c is None:
                if now - self.cap_t > settings.CALIB_LOST_TIMEOUT_S:
                    self.state, self.msg = "wait", "Damier PERDU - verifiez position / eclairage"
                return
            self.samples.append(orient_corners(c))
            if len(self.samples) >= N:
                self.items.append((CORNERS[self.step][0], np.median(np.stack(self.samples), axis=0)))
                self.step += 1
                self.samples = []
                if self.step == 4:
                    self._compute(self.cal.calibrate_corners, self.items, self.pattern)
                else:
                    self.state, self.msg = "wait", ""
            return
        # ---- automatic (projected checkerboard) ----
        if c is None:
            self.msg = "Damier NON detecte (verifiez l'apercu camera)"
            if now - self.t0 > settings.CALIB_AUTO_TIMEOUT_S:
                self._finish("Echec : damier introuvable.\nVerifiez le cadrage camera / l'eclairage.", ok=False)
            return
        self.msg = "Damier detecte"
        self.samples.append(orient_corners(c))
        if len(self.samples) >= N:
            self._compute(self.cal.calibrate_projected, self.samples, self.pattern)

    # ---------------------------------------------------------------- drawing
    def render(self) -> np.ndarray:
        """BGR canvas (BOARD_HEIGHT x BOARD_WIDTH) shown on the board window."""
        W, H = self.W, self.H
        N = settings.CALIB_FRAMES
        if self.state == "choose":
            img = np.full((H, W, 3), 245, np.uint8)
            _text_center(img, "Calibration camera -> tableau", int(0.14 * H), DARK, 1.2, 3)
            for i, (title, sub) in enumerate((("1. AUTOMATIQUE", "damier affiche\na l'ecran,\naucune action"),
                                              ("2. MANUEL", "damier imprime\npose dans\nles 4 coins"),
                                              ("3. CLIC 4 COINS", "secours :\ncliquer les coins\ndans l'apercu"))):
                x0 = int(W * (0.04 + 0.32 * i))
                x1 = x0 + int(W * 0.28)
                cv2.rectangle(img, (x0, int(0.28 * H)), (x1, int(0.78 * H)), (255, 255, 255), -1)
                cv2.rectangle(img, (x0, int(0.28 * H)), (x1, int(0.78 * H)), GREEN if i == 0 else DARK, 3)
                panel = img[int(0.28 * H):int(0.78 * H), x0:x1]
                _text_center(panel, title, int(0.15 * H), GREEN if i == 0 else DARK, 0.9, 2)
                _text_center(panel, sub, int(0.33 * H), DARK, 0.8, 2)
            _text_center(img, "NEXT = automatique | clic / touches 1-2-3 = choisir | PREVIOUS / Echap = annuler",
                         int(0.88 * H), DARK, 0.6, 1)
            return img

        if self.state == "done":
            img = np.full((H, W, 3), 30, np.uint8)
            _text_center(img, self.msg, H // 2, (120, 230, 120) if self.ok else (90, 90, 255), 1.0, 2)
            _text_center(img, "NEXT / clic = retour", int(0.85 * H), (200, 200, 200), 0.6, 1)
            return img

        if self.mode == "click":
            # big numbered markers in the board corners, easy to see and click in the preview
            img = np.full((H, W, 3), 255, np.uint8)
            for i, (x, y) in enumerate(((0, 0), (W - 1, 0), (W - 1, H - 1), (0, H - 1))):
                done = i < len(self.clicks)
                cv2.circle(img, (x, y), 60, GREEN if done else (48, 59, 255), -1)
                cv2.putText(img, str(i + 1), (min(max(x, 18), W - 40), min(max(y + 10, 40), H - 14)),
                            cv2.FONT_HERSHEY_SIMPLEX, 1.1, WHITE, 3, cv2.LINE_AA)
            nxt = CORNER_FR[CORNERS[min(len(self.clicks), 3)][0]]
            _text_center(img, "Mode secours : cliquez les 4 coins de l'ecran\n"
                              "dans la fenetre CAMERA (1 -> 4)\n\nProchain : coin %d %s\n\n"
                              "r = recommencer  -  PREVIOUS / Echap = annuler"
                         % (len(self.clicks) + 1, nxt), H // 2, BLACK, 0.85, 2)
            _text_center(img, self.msg or "4 points = ajustement exact : erreur non mesurable",
                         int(0.9 * H), RED, 0.6, 1)
            return img

        if self.mode == "auto":
            img = self.board_img.copy()           # white quiet zone around the checkerboard
            cv2.putText(img, "%s   (%d/%d)   Ecartez-vous - PREVIOUS / Echap = annuler"
                        % (self.msg, len(self.samples), N), (10, 26), cv2.FONT_HERSHEY_SIMPLEX,
                        0.6, BLACK, 1, cv2.LINE_AA)
            return img

        img = np.full((H, W, 3), 255, np.uint8)   # white background = good contrast
        key = CORNERS[min(self.step, 3)][0]
        name = CORNER_FR[key]
        if self.state == "wait":
            # dashed frame: where to put the checkerboard (removed during capture)
            cols, rows = self.pattern
            bw, bh = settings.CALIB_BOARD_SIZE_MM
            x0, y0 = corner_origin_mm(cols, rows, key)
            pw, ph = footprint_mm(cols, rows)
            sx, sy = W / bw, H / bh
            _dashed_rect(img, (int(x0 * sx), int(y0 * sy)),
                         (int((x0 + pw) * sx) - 1, int((y0 + ph) * sy) - 1), (48, 59, 255))
            txt = ("Etape %d/4 : posez le damier dans le coin %s\n"
                   "(coin exterieur du damier sur le coin du tableau,\nmeme orientation dans les 4 coins)\n\n"
                   "puis appuyez sur NEXT  -  PREVIOUS / Echap = annuler" % (self.step + 1, name))
        else:
            txt = "Capture du coin %s...  %d/%d\nNe bougez pas, retirez la main" % (name, len(self.samples), N)
        _text_center(img, txt, H // 2, BLACK, 0.85, 2)
        _text_center(img, self.msg, int(0.9 * H), GREEN if self.found else RED, 0.7, 2)
        return img

    def preview(self, frame: Optional[np.ndarray]) -> Optional[np.ndarray]:
        """Camera preview with the detected corners, to check the checkerboard is visible."""
        if frame is None:
            return None
        vis = frame.copy()
        if self.overlay is not None and self.state != "choose":
            cv2.drawChessboardCorners(vis, self.pattern, self.overlay.reshape(-1, 1, 2).astype(np.float32), True)
        if self.state == "click":
            for i, p in enumerate(self.clicks):
                cv2.circle(vis, p, 6, (0, 255, 0), -1)
                if i:
                    cv2.line(vis, self.clicks[i - 1], p, (0, 255, 0), 2)
            if len(self.clicks) < 4:
                _put(vis, "Cliquez ici : coin %d %s" % (len(self.clicks) + 1,
                     CORNER_FR[CORNERS[len(self.clicks)][0]]), 80, (255, 255, 0))
        if self.state == "done" and self.cal.is_calibrated:
            cv2.polylines(vis, [np.array(self.cal.src_corners, np.int32).reshape(-1, 1, 2)], True, (0, 255, 255), 2)
        label = {"choose": "Choisissez le mode", "done": "Termine"}.get(
            self.state, "Calibration %s" % {"auto": "automatique", "manual": "manuelle",
                                            "click": "par clics (secours)"}.get(self.mode, ""))
        _put(vis, label, 28)
        if self.mode in ("auto", "manual"):
            _put(vis, "Damier detecte" if self.found else "Damier non detecte", 54,
                 (0, 255, 0) if self.found else (0, 0, 255))
        return vis


def run_interactive_calibration(mode: Optional[str] = None) -> None:
    """Standalone version of the in-app calibration (same CalibrationSession)."""
    from modules.camera import CameraManager

    cam = CameraManager()
    has_cam = cam.open()
    cal = BoardCalibrator()
    session = CalibrationSession(cal, has_cam, mode)
    win, pv = "Board", "Camera preview"
    cv2.namedWindow(win, cv2.WINDOW_NORMAL)
    click = {"xy": None}

    def on_mouse(event, x, y, flags, param):
        if event == cv2.EVENT_LBUTTONDOWN:
            click["xy"] = (x, y)
        elif event == cv2.EVENT_RBUTTONDOWN:
            click["xy"] = "right"

    def on_preview(event, x, y, flags, param):
        if event == cv2.EVENT_LBUTTONDOWN:
            click["pv"] = (x, y)

    cv2.setMouseCallback(win, on_mouse)
    cv2.namedWindow(pv, cv2.WINDOW_AUTOSIZE)
    cv2.setMouseCallback(pv, on_preview)
    try:
        while session.active:
            frame = None
            if has_cam:
                ret, frame = cam.read_frame()
                if ret and frame is not None:
                    cal.ensure_intrinsics(frame.shape)
                else:
                    frame = None
            key = cv2.waitKeyEx(15)
            event, xy = None, None
            if click["xy"] == "right":
                event = "RIGHT_CLICK"
            elif click["xy"] is not None:
                event, xy = "LEFT_CLICK", click["xy"]
            elif key in (ord(" "), 65363, 2555904, 65366, 2228224):   # space / right arrow / page down
                event = "LEFT_CLICK"
            pv_xy = click.pop("pv", None)
            click["xy"] = None
            session.update(frame, event, key, xy, pv_xy)
            cv2.imshow(win, session.render())
            vis = session.preview(frame)
            if vis is not None:
                cv2.imshow(pv, vis)
    finally:
        if has_cam:
            cam.release()
        cv2.destroyAllWindows()


def run_intrinsics_calibration() -> None:
    """TP4 intrinsics: SPACE = save a view (vary position/tilt), q = finish (>= 10 views).
    Saves K, dist and the image size to settings.CALIB_INTRINSICS_PATH."""
    from modules.camera import CameraManager

    pattern = tuple(settings.CALIB_PATTERN_PRINTED)
    objp = np.zeros((pattern[0] * pattern[1], 3), np.float32)
    objp[:, :2] = np.mgrid[0:pattern[0], 0:pattern[1]].T.reshape(-1, 2) * settings.CALIB_SQUARE_MM
    objpoints, imgpoints = [], []
    cam = CameraManager()
    if not cam.open():
        print("[Intrinsics] Failed to open camera.")
        return
    gray, last = None, 0.0
    print("SPACE = save a view | q = finish")
    try:
        while True:
            ret, img = cam.read_frame()
            if not ret or img is None:
                break
            gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            corners = detect_checkerboard(gray, pattern)
            vis = img.copy()
            if corners is not None:
                cv2.drawChessboardCorners(vis, pattern, corners.reshape(-1, 1, 2).astype(np.float32), True)
            _put(vis, f"views: {len(objpoints)}  (SPACE=save, q=finish)", 28)
            cv2.imshow("Intrinsics", vis)
            key = cv2.waitKey(1) & 0xFF
            if key == ord(" ") and corners is not None and time.time() - last > 0.5:
                objpoints.append(objp)
                imgpoints.append(corners.reshape(-1, 1, 2).astype(np.float32))
                last = time.time()
                print("view saved:", len(objpoints))
            elif key in (ord("q"), 27):
                break
    finally:
        cam.release()
        cv2.destroyAllWindows()
    if len(objpoints) < 5 or gray is None:
        print(f"Not enough views ({len(objpoints)}): calibration cancelled.")
        return
    h, w = gray.shape[:2]
    # OpenCV: calibrateCamera (Zhang's method, TP4) and projectPoints for the reprojection error
    rms, mtx, dist, rvecs, tvecs = cv2.calibrateCamera(objpoints, imgpoints, (w, h), None, None)
    tot = 0.0
    for i in range(len(objpoints)):
        proj, _ = cv2.projectPoints(objpoints[i], rvecs[i], tvecs[i], mtx, dist)
        tot += cv2.norm(imgpoints[i], proj, cv2.NORM_L2) / len(proj)
    out = _abs(settings.CALIB_INTRINSICS_PATH)
    np.savez(out, mtx=mtx, dist=dist, size=np.array([w, h]))
    print(f"Intrinsics saved to {out} ({w}x{h})")
    print(f"RMS = {rms:.4f} | mean reprojection error = {tot / len(objpoints):.4f} px")
    print("K:\n", mtx, "\ndist:\n", dist)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Whiteboard calibration")
    ap.add_argument("--intrinsics", action="store_true", help="run the TP4 intrinsics calibration")
    ap.add_argument("--mode", choices=["auto", "manual", "click"], help="skip the mode choice screen")
    args = ap.parse_args()
    if args.intrinsics:
        run_intrinsics_calibration()
    else:
        run_interactive_calibration(args.mode)
