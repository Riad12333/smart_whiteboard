"""calibration.py -- Calibration par damier et transformation image -> tableau.

Deux niveaux (comme demande dans le sujet) :
 1) Intrinsiques (TP4) : calib.npz (mtx, dist) -> correction de la distorsion.
 2) Geometrie du tableau : un damier (projete ou imprime) dont la position sur le
    tableau est CONNUE fournit des correspondances points-image <-> points-tableau.
    On en deduit l'homographie H (3x3) image -> tableau par DLT normalise (numpy).

Reperes :
 - image  : pixels de la camera (u,v), origine en haut a gauche ;
 - tableau: pixels de l'interface projetee (x,y), origine = coin haut-gauche
            du tableau, X vers la droite, Y vers le bas.
"""
import os
import threading

import cv2
import numpy as np


# ======================================================================
# Homographie : DLT normalise (implementation personnelle)
# ======================================================================
def _normalize(p):
    """Normalisation de Hartley : centre = origine, distance moyenne = sqrt(2)."""
    c = p.mean(axis=0)
    s = np.sqrt(2.0) / max(np.mean(np.linalg.norm(p - c, axis=1)), 1e-12)
    T = np.array([[s, 0, -s * c[0]], [0, s, -s * c[1]], [0, 0, 1.0]])
    ph = np.c_[p, np.ones(len(p))] @ T.T
    return ph, T


def estimate_homography(src, dst):
    """H telle que dst ~ H * src (>= 4 paires). Resolution par SVD."""
    src = np.asarray(src, np.float64)
    dst = np.asarray(dst, np.float64)
    sn, Ts = _normalize(src)
    dn, Td = _normalize(dst)
    A = []
    for (x, y, _), (u, v, _) in zip(sn, dn):
        A.append([-x, -y, -1, 0, 0, 0, u * x, u * y, u])
        A.append([0, 0, 0, -x, -y, -1, v * x, v * y, v])
    _, _, Vt = np.linalg.svd(np.array(A))
    Hn = Vt[-1].reshape(3, 3)
    H = np.linalg.inv(Td) @ Hn @ Ts          # denormalisation
    return H / H[2, 2]


def apply_h(H, pts):
    """Applique H a des points Nx2 (coordonnees homogenes puis division par w)."""
    pts = np.atleast_2d(np.asarray(pts, np.float64))
    ph = np.c_[pts, np.ones(len(pts))] @ H.T
    return ph[:, :2] / ph[:, 2:3]


# ======================================================================
# Damier
# ======================================================================
def layout(cols, rows, W, H, fill=0.84):
    """Position du damier projete : (x0, y0, cote_case). Marge blanche autour."""
    nx, ny = cols + 1, rows + 1                  # cases = coins internes + 1
    sq = int(min(fill * W / nx, fill * H / ny))
    return (W - nx * sq) // 2, (H - ny * sq) // 2, sq


def checkerboard_image(cols, rows, W, H):
    """Image uint8 (HxW) du damier a projeter, fond blanc (zone de silence)."""
    x0, y0, sq = layout(cols, rows, W, H)
    img = np.full((H, W), 255, np.uint8)
    for j in range(rows + 1):
        for i in range(cols + 1):
            if (i + j) % 2 == 0:
                img[y0 + j * sq:y0 + (j + 1) * sq, x0 + i * sq:x0 + (i + 1) * sq] = 0
    return img


def reference_points(cfg, cols, rows, W, H):
    """Coordonnees TABLEAU (pixels de l'interface) des coins internes, ordre ligne par ligne."""
    x0, y0, sq = layout(cols, rows, W, H)        # mode "projected"
    return np.array([[x0 + (i + 1) * sq, y0 + (j + 1) * sq]
                     for j in range(rows) for i in range(cols)], np.float64)


CORNERS = [("tl", "TOP-LEFT"), ("tr", "TOP-RIGHT"), ("br", "BOTTOM-RIGHT"), ("bl", "BOTTOM-LEFT")]


def footprint_mm(cfg, cols, rows):
    """Taille du damier imprime (cases = coins internes + 1) en mm."""
    s = cfg["square_mm"]
    return (cols + 1) * s, (rows + 1) * s


def corner_origin_mm(cfg, cols, rows, corner):
    """Coin haut-gauche du damier pose dans un coin du tableau, en mm.
    Repere MONDE : origine = coin haut-gauche du tableau, X a droite, Y vers le bas."""
    bw, bh = cfg["board_size_mm"]
    m = cfg["corner_margin_mm"]
    pw, ph = footprint_mm(cfg, cols, rows)
    x0 = m if corner in ("tl", "bl") else bw - m - pw
    y0 = m if corner in ("tl", "tr") else bh - m - ph
    return x0, y0


def corner_reference_points(cfg, cols, rows, W, H, corner):
    """Coins internes du damier pose dans `corner` : mm (repere tableau) -> pixels de l'interface.
    Le damier garde la MEME orientation dans les 4 coins (on le deplace, on ne le tourne pas)."""
    s = cfg["square_mm"]
    bw, bh = cfg["board_size_mm"]
    x0, y0 = corner_origin_mm(cfg, cols, rows, corner)
    mm = np.array([[x0 + (i + 1) * s, y0 + (j + 1) * s] for j in range(rows) for i in range(cols)], np.float64)
    return mm * np.array([W / bw, H / bh])


def detect_checkerboard(gray, pattern, max_width=960):
    """Coins internes (N,2) en precision sous-pixel (repere de l'image complete), ou None.
    Detection sur une image REDUITE (rapide) avec FAST_CHECK (rejet rapide si pas de damier),
    puis raffinement cornerSubPix sur l'image pleine resolution.
    (Sur du 1080p, findChessboardCorners complet peut bloquer plusieurs secondes.)"""
    h, w = gray.shape[:2]
    k = min(1.0, max_width / float(w))
    small = cv2.resize(gray, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1.0 else gray
    flags = cv2.CALIB_CB_ADAPTIVE_THRESH + cv2.CALIB_CB_NORMALIZE_IMAGE + cv2.CALIB_CB_FAST_CHECK
    ok, corners = cv2.findChessboardCorners(small, pattern, flags)
    if not ok:
        return None
    if k < 1.0:                                   # retour aux coordonnees pleine resolution
        corners = ((corners + 0.5) / k - 0.5).astype(np.float32)
    crit = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 0.001)
    corners = cv2.cornerSubPix(gray, corners, (11, 11), (-1, -1), crit)
    return corners.reshape(-1, 2)


class AsyncDetector:
    """Detection du damier dans un thread : l'interface ne se fige jamais
    (les fonctions OpenCV liberent le GIL pendant le calcul)."""

    def __init__(self):
        self.busy = False
        self.ready = False
        self.result = None

    def submit(self, frame, pattern):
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
        """(True, coins ou None) quand un nouveau resultat est disponible."""
        if self.ready:
            self.ready = False
            return True, self.result
        return False, None


def orient_corners(c):
    """Le damier a un ordre ambigu (rotation 180 deg) : on impose que le 1er coin
    soit en haut a gauche (camera en face du tableau, image non retournee)."""
    c = np.asarray(c, np.float64).reshape(-1, 2)
    if c[0].sum() > c[-1].sum():
        c = c[::-1]
    return c


def compute_board_homography(samples, pattern, ui_size, cfg, mapper):
    """Moyenne (mediane) des detections -> H image->tableau + mesures de validation."""
    cols, rows = pattern
    W, H = ui_size
    img = mapper.undistort(np.median(np.stack(samples), axis=0))
    ref = reference_points(cfg, cols, rows, W, H)
    Hm = estimate_homography(img, ref)
    err = np.linalg.norm(apply_h(Hm, img) - ref, axis=1)
    # validation : H estimee avec les 4 coins EXTREMES seulement, testee sur tous les coins
    idx = [0, cols - 1, (rows - 1) * cols, rows * cols - 1]
    H4 = estimate_homography(img[idx], ref[idx])
    err4 = np.linalg.norm(apply_h(H4, img) - ref, axis=1)
    return {"H": Hm, "mean": float(err.mean()), "max": float(err.max()), "mean4": float(err4.mean())}


def compute_corner_homography(items, pattern, ui_size, cfg, mapper):
    """items: [(corner, coins_image_moyennes (N,2)), ...] pour les 4 coins du tableau.
    H image->tableau estimee sur toutes les correspondances (4 x cols*rows points).
    Validation : erreur de reprojection + erreur 'leave-one-corner-out' (H estimee avec 3 coins,
    testee sur le 4e : mesure la capacite de H a extrapoler, donc la vraie precision)."""
    cols, rows = pattern
    W, H = ui_size
    per = []
    for corner, pts in items:
        per.append((mapper.undistort(pts), corner_reference_points(cfg, cols, rows, W, H, corner)))
    src = np.vstack([p[0] for p in per])
    dst = np.vstack([p[1] for p in per])
    Hm = estimate_homography(src, dst)
    err = np.linalg.norm(apply_h(Hm, src) - dst, axis=1)
    loo = []
    if len(per) >= 3:
        for k in range(len(per)):
            s = np.vstack([p[0] for i, p in enumerate(per) if i != k])
            d = np.vstack([p[1] for i, p in enumerate(per) if i != k])
            Hk = estimate_homography(s, d)
            loo.append(np.linalg.norm(apply_h(Hk, per[k][0]) - per[k][1], axis=1).mean())
    return {"H": Hm, "mean": float(err.mean()), "max": float(err.max()),
            "mean4": float(np.mean(loo)) if loo else float("nan")}


# ======================================================================
# Mapper : intrinseques + homographie
# ======================================================================
class Mapper:
    def __init__(self):
        self.mtx0 = None
        self.mtx = None
        self.dist = None
        self.cal_size = None
        self._scaled_for = None
        self.H0 = None
        self.size0 = None
        self.H = None
        self.Hinv = None
        self.err = None

    # ---- intrinseques (TP4) ----
    def load_intrinsics(self, path):
        if not os.path.exists(path):
            return False
        d = np.load(path)
        self.mtx0 = d["mtx"].astype(np.float64)
        self.dist = d["dist"].astype(np.float64)
        self.cal_size = tuple(int(v) for v in d["size"]) if "size" in d.files else None
        self.mtx = self.mtx0.copy()
        return True

    def ensure_intrinsics(self, shape):
        """Adapte K si la resolution du flux differe de celle de la calibration."""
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

    def undistort(self, pts):
        """Points pixels (N,2) -> points sans distorsion, exprimes dans les memes pixels (P=K)."""
        pts = np.asarray(pts, np.float64).reshape(-1, 2)
        if self.mtx is None:
            return pts
        return cv2.undistortPoints(pts.reshape(-1, 1, 2), self.mtx, self.dist, P=self.mtx).reshape(-1, 2)

    # ---- homographie ----
    def set_homography(self, H, ui_size, err=None):
        self.H0, self.size0, self.err = H, (int(ui_size[0]), int(ui_size[1])), err
        self.set_ui_size(*self.size0)

    def set_ui_size(self, W, Hh):
        """Si la fenetre change de taille, on remet H a l'echelle."""
        if self.H0 is None:
            return
        S = np.diag([W / self.size0[0], Hh / self.size0[1], 1.0])
        self.H = S @ self.H0
        self.Hinv = np.linalg.inv(self.H)

    @property
    def ready(self):
        return self.H is not None

    def img_to_ui(self, pt):
        """Pixel camera -> pixel de l'interface (repere tableau)."""
        return apply_h(self.H, self.undistort(pt))[0]

    def ui_corners_in_image(self, W, Hh):
        """Les 4 coins de l'interface vus dans l'image (pour l'apercu de controle)."""
        return apply_h(self.Hinv, [[0, 0], [W, 0], [W, Hh], [0, Hh]])

    def save_homography(self, path):
        np.savez(path, H=self.H0, size=np.array(self.size0), err=np.array(self.err or 0.0))

    def load_homography(self, path):
        if not os.path.exists(path):
            return False
        d = np.load(path)
        self.set_homography(d["H"], tuple(d["size"]), float(d["err"]))
        return True
