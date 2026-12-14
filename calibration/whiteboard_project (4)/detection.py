"""detection.py -- Detection du pointeur par segmentation couleur (marqueur colore).

Tout est reimplemente avec NumPy : sous-echantillonnage, flou moyenneur 3x3,
conversion BGR->HSV, seuillage, ouverture morphologique (erosion+dilatation),
rejet des valeurs aberrantes (mediane) et centroide, puis lissage exponentiel.

Pourquoi un marqueur colore (ex. bouchon de feutre vert/rouge vif) ?
 - rapide (pas de reseau de neurones) et precis (centroide sub-pixel) ;
 - la teinte (H) est peu sensible a l'intensite lumineuse, contrairement au RGB.
Limites : eclairage/reflets du videoprojecteur, objets de meme couleur dans la
scene, marqueur cache par la main -> d'ou persistance (hold) + lissage.
"""
import numpy as np


# ----------------------------------------------------------------- primitives
def box_blur3(img):
    """Flou moyenneur 3x3 (reduction du bruit). img: HxWx3 -> float32."""
    p = np.pad(img.astype(np.float32), ((1, 1), (1, 1), (0, 0)), mode="edge")
    h, w = img.shape[:2]
    acc = np.zeros((h, w, img.shape[2]), np.float32)
    for dy in range(3):
        for dx in range(3):
            acc += p[dy:dy + h, dx:dx + w]
    return acc / 9.0


def bgr_to_hsv(img):
    """BGR -> HSV avec l'echelle OpenCV (H 0-179, S 0-255, V 0-255)."""
    img = img.astype(np.float32)
    b, g, r = img[..., 0], img[..., 1], img[..., 2]
    v = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    d = v - mn
    s = np.where(v > 0, d / np.maximum(v, 1e-6) * 255.0, 0.0)
    dd = np.maximum(d, 1e-6)
    h = np.zeros_like(v)
    mr = (d > 0) & (v == r)
    mg = (d > 0) & (v == g) & ~mr
    mb = (d > 0) & ~mr & ~mg
    h[mr] = ((g - b) / dd * 60.0)[mr] % 360.0
    h[mg] = ((b - r) / dd * 60.0 + 120.0)[mg]
    h[mb] = ((r - g) / dd * 60.0 + 240.0)[mb]
    return np.stack([h / 2.0, s, v], axis=-1)


def _morph(mask, op):
    p = np.pad(mask, 1, constant_values=False)
    h, w = mask.shape
    res = p[0:h, 0:w].copy()
    for dy in range(3):
        for dx in range(3):
            res = op(res, p[dy:dy + h, dx:dx + w])
    return res


def erode3(mask):
    return _morph(mask, np.logical_and)


def dilate3(mask):
    return _morph(mask, np.logical_or)


# ------------------------------------------------------------------ detecteur
class PointerDetector:
    def __init__(self, cfg):
        self.proc_width = 320        # on traite une image reduite (vitesse)
        self.min_pixels = 6          # surface minimale (pixels de l'image reduite)
        self.alpha = cfg.get("smoothing", 0.6)
        self.hold = 8                # images pendant lesquelles on garde la derniere position
        self.pos = None
        self.lost = 0
        self.set_range(cfg["marker_hsv"]["lo"], cfg["marker_hsv"]["hi"])

    def set_range(self, lo, hi):
        self.lo = np.array(lo, np.float32)
        self.hi = np.array(hi, np.float32)

    def _in_range(self, hsv):
        h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
        if self.lo[0] <= self.hi[0]:
            hm = (h >= self.lo[0]) & (h <= self.hi[0])
        else:                                   # teinte "qui boucle" (rouge)
            hm = (h >= self.lo[0]) | (h <= self.hi[0])
        return hm & (s >= self.lo[1]) & (s <= self.hi[1]) & (v >= self.lo[2]) & (v <= self.hi[2])

    def detect(self, frame):
        """Retourne (position (x,y) en pixels de l'image complete ou None, masque reduit)."""
        h, w = frame.shape[:2]
        step = max(1, int(round(w / self.proc_width)))
        small = frame[::step, ::step]                  # sous-echantillonnage
        hsv = bgr_to_hsv(box_blur3(small))
        mask = dilate3(erode3(self._in_range(hsv)))    # ouverture morphologique
        ys, xs = np.nonzero(mask)
        if xs.size >= self.min_pixels:
            # rejet des pixels isoles : on garde ceux proches de la mediane
            mx, my = np.median(xs), np.median(ys)
            d = np.hypot(xs - mx, ys - my)
            keep = d <= max(3.0 * np.median(d), 6.0)
            raw = np.array([xs[keep].mean() * step,
                            ys[keep].mean() * step])
            if self.pos is None or self.lost > 0:
                self.pos = raw
            else:                                       # lissage exponentiel
                self.pos = self.alpha * raw + (1 - self.alpha) * self.pos
            self.lost = 0
        else:
            self.lost += 1
            if self.lost > self.hold:
                self.pos = None
        return (None if self.pos is None else self.pos.copy()), mask
