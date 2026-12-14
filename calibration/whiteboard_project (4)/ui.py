"""ui.py -- Interface projetee : widgets, ecrans, menus, dessin, images/zoom, objets.

Chaque ecran (Screen) recoit trois evenements du pointeur :
    on_move(x,y)   : le pointeur bouge (coordonnees TABLEAU = pixels du canvas)
    on_left(x,y)   : clic gauche  (bouton NEXT de la telecommande)
    on_right(x,y)  : clic droit   (bouton PREVIOUS) -> par defaut "retour"
"""
import math
import os
import time

import cv2
import numpy as np
import tkinter as tk
from PIL import Image, ImageDraw, ImageTk

import calibration
import config

BG = "#0b132b"        # fond sombre : le videoprojecteur n'eclaire presque pas le tableau
FG = "#f1f5f9"
BTN = "#1c2541"
HOVER = "#3a86ff"
MUTED = "#94a3b8"
YELLOW = "#ffd60a"
IMG_DIR = config.path("images")


def fnt(app, frac, bold=True):
    """Police dont la taille (en pixels) est une fraction de la hauteur de l'ecran."""
    return ("Arial", -max(8, int(app.H * frac)), "bold" if bold else "normal")


# ======================================================================
# Widgets
# ======================================================================
class Button:
    def __init__(self, rect, text, cmd, fill=BTN, on=False):
        self.rect, self.text, self.cmd, self.fill, self.on = rect, text, cmd, fill, on

    def contains(self, x, y):
        x0, y0, x1, y1 = self.rect
        return x0 <= x <= x1 and y0 <= y <= y1

    def draw(self, app, hover):
        cv = app.canvas
        x0, y0, x1, y1 = self.rect
        cv.create_rectangle(x0, y0, x1, y1, fill=HOVER if hover else self.fill,
                            outline="#ffffff" if self.on else MUTED,
                            width=5 if self.on else 2, tags="screen")
        if self.text:
            lines = self.text.split("\n")
            longest = max(len(t) for t in lines)
            size = int(min((y1 - y0) * 0.42 / len(lines), (x1 - x0) / (0.6 * longest + 1)))
            cv.create_text((x0 + x1) / 2, (y0 + y1) / 2, text=self.text, fill=FG,
                           font=("Arial", -max(8, size), "bold"), tags="screen", justify="center")


class InkLayer:
    """Couche de dessin : liste de traits. Clic gauche = pose/leve le stylo."""
    COLORS = ["#ffd60a", "#4cc9f0", "#ff595e", "#80ed99", "#ffffff"]
    ERASER = BG
    WIDTHS = [3, 8, 16]

    def __init__(self, app):
        self.app = app
        self.strokes = []
        self.down = False
        self.color = self.COLORS[0]
        self.width = self.WIDTHS[1]

    def click(self, x, y):
        if self.down:
            self.down = False
        else:
            self.down = True
            self.strokes.append({"color": self.color, "width": self.width, "pts": [(x, y)], "item": None})
        self.app.dirty = True

    def lift(self):
        if self.down:
            self.down = False
            self.app.dirty = True

    def undo(self):
        self.down = False
        if self.strokes:
            self.strokes.pop()
        self.app.dirty = True

    def clear(self):
        self.down = False
        self.strokes = []
        self.app.dirty = True

    def move(self, x, y):
        if not self.down:
            return
        s = self.strokes[-1]
        lx, ly = s["pts"][-1]
        if (x - lx) ** 2 + (y - ly) ** 2 < 4:
            return
        s["pts"].append((x, y))
        cv = self.app.canvas
        flat = [c for p in s["pts"] for c in p]
        item = s["item"]
        if item is not None and cv.type(item) == "line":
            cv.coords(item, *flat)                     # mise a jour incrementale (rapide)
        else:
            if item is not None:
                cv.delete(item)
            s["item"] = cv.create_line(*flat, fill=s["color"], width=s["width"],
                                       capstyle="round", joinstyle="round", tags="screen")
            cv.tag_raise("pointer")

    def draw(self, cv):
        for s in self.strokes:
            pts = s["pts"]
            if len(pts) == 1:
                r = s["width"] / 2
                s["item"] = cv.create_oval(pts[0][0] - r, pts[0][1] - r, pts[0][0] + r, pts[0][1] + r,
                                           fill=s["color"], outline=s["color"], tags="screen")
            else:
                flat = [c for p in pts for c in p]
                s["item"] = cv.create_line(*flat, fill=s["color"], width=s["width"],
                                           capstyle="round", joinstyle="round", tags="screen")


# ======================================================================
# Ecran de base
# ======================================================================
class Screen:
    show_home = True
    show_status = True
    hide_pointer = False
    blind_click = False      # accepte un clic meme si le pointeur n'est pas detecte

    def __init__(self, app):
        self.app = app
        self.buttons = []
        self.hover = None

    # -- cycle de vie --
    def enter(self):
        self.hover = None
        self.build_all()

    def leave(self):
        pass

    def reset(self):
        pass

    def build_all(self):
        W, H = self.app.W, self.app.H
        self.buttons = []
        if self.show_home:
            self.buttons.append(Button((8, 8, 8 + int(0.11 * W), 8 + int(0.07 * H)), "Menu", self.app.home))
        self.build()
        self.app.dirty = True

    def build(self):
        pass

    # -- aides de mise en page --
    def grid(self, items, cols, x0, y0, x1, y1, gap=14):
        """items: (texte, commande[, couleur[, actif]])"""
        rows = math.ceil(len(items) / cols)
        bw = (x1 - x0 - gap * (cols - 1)) / cols
        bh = (y1 - y0 - gap * (rows - 1)) / rows
        out = []
        for i, it in enumerate(items):
            r, c = divmod(i, cols)
            text, cmd = it[0], it[1]
            fill = it[2] if len(it) > 2 else BTN
            on = it[3] if len(it) > 3 else False
            x = x0 + c * (bw + gap)
            y = y0 + r * (bh + gap)
            out.append(Button((x, y, x + bw, y + bh), text, cmd, fill, on))
        return out

    def button_at(self, x, y):
        for b in reversed(self.buttons):
            if b.contains(x, y):
                return b
        return None

    # -- dessin --
    def draw(self, cv):
        self.draw_content(cv)
        for b in self.buttons:
            b.draw(self.app, b is self.hover)

    def draw_content(self, cv):
        pass

    # -- evenements --
    def on_move(self, x, y):
        h = self.button_at(x, y)
        if h is not self.hover:
            self.hover = h
            self.app.dirty = True

    def on_left(self, x, y):
        b = self.button_at(x, y)
        if b:
            b.cmd()
            return True
        return False

    def on_right(self, x, y):
        self.app.back()

    def tick(self, frame, count):
        pass


# ======================================================================
# Menu principal
# ======================================================================
class MainMenu(Screen):
    show_home = False

    def build(self):
        a = self.app
        W, H = a.W, a.H
        items = [("Lesson", lambda: a.goto("lesson")),
                 ("Free drawing", lambda: a.goto("draw")),
                 ("Images & zoom", lambda: a.goto("images")),
                 ("Drag & drop", lambda: a.goto("objects")),
                 ("Settings >", lambda: a.goto("settings")),
                 ("Quit", a.quit)]
        self.buttons += self.grid(items, 2, 0.12 * W, 0.27 * H, 0.88 * W, 0.88 * H, gap=int(0.025 * H))

    def draw_content(self, cv):
        a = self.app
        cv.create_text(a.W / 2, 0.10 * a.H, text="SMART INTERACTIVE WHITEBOARD", fill=YELLOW,
                       font=fnt(a, 0.07), tags="screen")
        cv.create_text(a.W / 2, 0.19 * a.H,
                       text="Left click = NEXT button   |   Right click = PREVIOUS button (back)",
                       fill=MUTED, font=fnt(a, 0.03, False), tags="screen")

    def on_right(self, x, y):
        pass


# ======================================================================
# Lecon (pages de cours + annotation)
# ======================================================================
PAGES = [
    {"title": "Camera-based interactive whiteboard",
     "lines": ["Goal: control projected content with a pointer and a 2-button remote",
               "Pipeline: camera -> pointer -> board coordinates -> click -> interface",
               "In this lesson: calibration, mapping, drawing"], "fig": None},
    {"title": "1. The pinhole camera model",
     "lines": ["s [u v 1]^T = K [R | t] [X Y Z 1]^T",
               "K = intrinsics (fx, fy, cx, cy)",
               "Lens distortion: radial (k1, k2, k3) and tangential (p1, p2)",
               "Estimated once from checkerboard views (Zhang's method)"], "fig": None},
    {"title": "2. Checkerboard corners",
     "lines": ["Inner corners are detected with sub-pixel accuracy",
               "Their position on the board is known -> point correspondences"], "fig": "checker"},
    {"title": "3. Homography: image -> board",
     "lines": ["p_board ~ H p_image   (3x3 matrix, 8 degrees of freedom)",
               "Estimated by DLT from all the checkerboard corners",
               "Validated with the reprojection error (pixels)"], "fig": "homography"},
    {"title": "4. Your turn!",
     "lines": ["Turn Annotate ON, then click to start / stop a stroke",
               "Draw the four corners of the board in the camera image"], "fig": "homography"},
]


class LessonScreen(Screen):
    def __init__(self, app):
        super().__init__(app)
        self.page = 0
        self.annotate = False
        self.inks = [InkLayer(app) for _ in PAGES]

    @property
    def ink(self):
        return self.inks[self.page]

    def reset(self):
        self.page, self.annotate = 0, False
        self.inks = [InkLayer(self.app) for _ in PAGES]

    def leave(self):
        self.ink.lift()

    def build(self):
        W, H = self.app.W, self.app.H
        items = [("< Prev", self.prev), ("Next >", self.next),
                 ("Annotate: ON" if self.annotate else "Annotate: OFF", self.toggle_annotate, BTN, self.annotate),
                 ("Color", self.cycle_color, self.ink.color), ("Undo", self.ink.undo), ("Clear", self.ink.clear)]
        self.buttons += self.grid(items, len(items), 0.02 * W, 0.90 * H, 0.98 * W, 0.985 * H, gap=8)

    def prev(self):
        self.ink.lift()
        self.page = max(0, self.page - 1)
        self.build_all()

    def next(self):
        self.ink.lift()
        self.page = min(len(PAGES) - 1, self.page + 1)
        self.build_all()

    def toggle_annotate(self):
        self.ink.lift()
        self.annotate = not self.annotate
        self.build_all()

    def cycle_color(self):
        cols = InkLayer.COLORS
        i = (cols.index(self.ink.color) + 1) % len(cols) if self.ink.color in cols else 0
        for ink in self.inks:
            ink.color = cols[i]
        self.build_all()

    # ---- contenu ----
    def draw_content(self, cv):
        a = self.app
        W, H = a.W, a.H
        pg = PAGES[self.page]
        cv.create_text(W / 2, 0.13 * H, text=pg["title"], fill=YELLOW, font=fnt(a, 0.06), tags="screen")
        cv.create_text(W - 12, 12, anchor="ne", text="%d / %d" % (self.page + 1, len(PAGES)),
                       fill=MUTED, font=fnt(a, 0.03), tags="screen")
        y = 0.24 * H
        for line in pg["lines"]:
            cv.create_text(0.07 * W, y, text="- " + line, anchor="w", fill=FG,
                           font=fnt(a, 0.036, False), tags="screen")
            y += 0.075 * H
        if pg["fig"] == "checker":
            self.fig_checker(cv)
        elif pg["fig"] == "homography":
            self.fig_homography(cv)
        self.ink.draw(cv)

    def fig_checker(self, cv):
        a = self.app
        W, H = a.W, a.H
        s = 0.07 * H
        x0, y0 = W / 2 - 4 * s, 0.56 * H
        for j in range(4):
            for i in range(8):
                cv.create_rectangle(x0 + i * s, y0 + j * s, x0 + (i + 1) * s, y0 + (j + 1) * s,
                                    fill="#ffffff" if (i + j) % 2 == 0 else "#111111", outline="", tags="screen")
        r = 0.009 * H
        for j in range(1, 4):
            for i in range(1, 8):
                cv.create_oval(x0 + i * s - r, y0 + j * s - r, x0 + i * s + r, y0 + j * s + r,
                               fill="#ff3b30", outline="", tags="screen")
        cv.create_text(W / 2, y0 + 4 * s + 0.025 * H, text="inner corners (red)", fill=MUTED,
                       font=fnt(a, 0.026, False), tags="screen")

    def fig_homography(self, cv):
        a = self.app
        W, H = a.W, a.H
        cv.create_polygon(0.12 * W, 0.62 * H, 0.40 * W, 0.57 * H, 0.44 * W, 0.83 * H, 0.10 * W, 0.80 * H,
                          outline="#4cc9f0", fill="", width=4, tags="screen")
        cv.create_text(0.26 * W, 0.87 * H, text="camera image", fill="#4cc9f0", font=fnt(a, 0.026, False), tags="screen")
        cv.create_line(0.47 * W, 0.71 * H, 0.56 * W, 0.71 * H, arrow="last", fill=FG, width=4, tags="screen")
        cv.create_text(0.515 * W, 0.67 * H, text="H", fill=FG, font=fnt(a, 0.04), tags="screen")
        cv.create_rectangle(0.60 * W, 0.59 * H, 0.90 * W, 0.83 * H, outline="#80ed99", width=4, tags="screen")
        cv.create_text(0.75 * W, 0.87 * H, text="board (projected interface)", fill="#80ed99",
                       font=fnt(a, 0.026, False), tags="screen")

    # ---- evenements ----
    def on_move(self, x, y):
        super().on_move(x, y)
        if self.annotate:
            self.ink.move(x, y)

    def on_left(self, x, y):
        if super().on_left(x, y):
            return True
        if self.annotate and y < 0.89 * self.app.H:
            self.ink.click(x, y)
        return False

    def on_right(self, x, y):
        if self.ink.down:
            self.ink.lift()
        else:
            self.app.back()


# ======================================================================
# Dessin libre
# ======================================================================
class DrawScreen(Screen):
    def __init__(self, app):
        super().__init__(app)
        self.ink = InkLayer(app)
        self.bar_bottom = 0

    def reset(self):
        self.ink.clear()

    def leave(self):
        self.ink.lift()

    def build(self):
        W, H = self.app.W, self.app.H
        ink = self.ink
        items = []
        for c in InkLayer.COLORS:
            items.append(("", (lambda c=c: self.set_color(c)), c, ink.color == c))
        items.append(("Erase", lambda: self.set_color(InkLayer.ERASER), "#222a44", ink.color == InkLayer.ERASER))
        for name, w in zip(("Thin", "Med", "Thick"), InkLayer.WIDTHS):
            items.append((name, (lambda w=w: self.set_width(w)), BTN, ink.width == w))
        items += [("Undo", ink.undo), ("Clear", ink.clear)]
        self.bar_bottom = 8 + int(0.08 * H)
        self.buttons += self.grid(items, len(items), 0.125 * W, 8, W - 8, self.bar_bottom, gap=8)

    def set_color(self, c):
        self.ink.color = c
        self.build_all()

    def set_width(self, w):
        self.ink.width = w
        self.build_all()

    def draw_content(self, cv):
        a = self.app
        self.ink.draw(cv)
        txt = "PEN DOWN - click to lift" if self.ink.down else "pen up - click to start drawing"
        cv.create_text(12, a.H - 34, anchor="sw", text=txt, fill=YELLOW if self.ink.down else MUTED,
                       font=fnt(a, 0.026), tags="screen")

    def on_move(self, x, y):
        super().on_move(x, y)
        self.ink.move(x, y)

    def on_left(self, x, y):
        b = self.button_at(x, y)
        if b:
            self.ink.lift()
            b.cmd()
            return True
        self.ink.click(x, y)
        return False

    def on_right(self, x, y):
        if self.ink.down:
            self.ink.lift()
        else:
            self.app.back()


# ======================================================================
# Images + zoom
# ======================================================================
def ensure_sample_image():
    """Cree une image de demonstration si le dossier images/ est vide."""
    os.makedirs(IMG_DIR, exist_ok=True)
    exts = (".png", ".jpg", ".jpeg", ".bmp")
    if any(f.lower().endswith(exts) for f in os.listdir(IMG_DIR)):
        return
    W, H = 1600, 1000
    y = np.linspace(0, 1, H)[:, None, None]
    sky = (np.array([40, 90, 200]) * (1 - y) + np.array([180, 220, 255]) * y)
    arr = np.broadcast_to(sky, (H, W, 3)).astype(np.uint8).copy()
    im = Image.fromarray(arr)
    d = ImageDraw.Draw(im)
    d.ellipse((1150, 100, 1350, 300), fill=(255, 220, 80))
    d.polygon([(0, 1000), (0, 650), (350, 380), (700, 650), (1000, 300), (1400, 700), (1600, 520), (1600, 1000)],
              fill=(60, 110, 70))
    for k in range(8):                               # details fins pour illustrer le zoom
        d.text((60 + k * 190, 900), "detail %d" % (k + 1), fill=(255, 255, 255))
    d.text((60, 40), "Sample image - use Zoom + and Pan", fill=(255, 255, 255))
    im.save(os.path.join(IMG_DIR, "sample_landscape.png"))


class ImageScreen(Screen):
    EXTS = (".png", ".jpg", ".jpeg", ".bmp")

    def __init__(self, app):
        super().__init__(app)
        self.mode = "list"
        self.img = None
        self.zoom = 1.0
        self.pan = [0.0, 0.0]
        self.panning = False
        self.grab = None
        self.tk = None

    def reset(self):
        self.mode, self.img, self.zoom, self.pan, self.grab = "list", None, 1.0, [0.0, 0.0], None

    def enter(self):
        ensure_sample_image()
        super().enter()

    def files(self):
        return sorted(f for f in os.listdir(IMG_DIR) if f.lower().endswith(self.EXTS))[:8]

    def build(self):
        W, H = self.app.W, self.app.H
        if self.mode == "list":
            items = [(f if len(f) < 26 else f[:23] + "...", (lambda f=f: self.open(f))) for f in self.files()]
            if items:
                self.buttons += self.grid(items, 2, 0.12 * W, 0.25 * H, 0.88 * W, 0.85 * H)
        else:
            items = [("Zoom +", lambda: self.zoom_by(1.5)), ("Zoom -", lambda: self.zoom_by(1 / 1.5)),
                     ("Reset view", self.reset_view),
                     ("Pan: ON" if self.panning else "Pan: OFF", self.toggle_pan, BTN, self.panning),
                     ("Image list", self.to_list)]
            self.buttons += self.grid(items, len(items), 0.02 * W, 0.90 * H, 0.98 * W, 0.985 * H, gap=8)

    def open(self, fname):
        try:
            self.img = Image.open(os.path.join(IMG_DIR, fname)).convert("RGB")
        except Exception as e:
            self.app.flash("Cannot open image: %s" % e)
            return
        self.mode, self.zoom, self.pan, self.panning, self.grab = "view", 1.0, [0.0, 0.0], False, None
        self.build_all()

    def to_list(self):
        self.mode, self.grab = "list", None
        self.build_all()

    def zoom_by(self, f):
        self.zoom = max(1.0, min(10.0, self.zoom * f))
        if self.zoom == 1.0:
            self.pan = [0.0, 0.0]
        self.app.dirty = True

    def reset_view(self):
        self.zoom, self.pan, self.grab = 1.0, [0.0, 0.0], None
        self.app.dirty = True

    def toggle_pan(self):
        self.panning = not self.panning
        self.grab = None
        self.build_all()

    def draw_content(self, cv):
        a = self.app
        W, H = a.W, a.H
        if self.mode == "list":
            cv.create_text(W / 2, 0.13 * H, text="Choose an image", fill=YELLOW, font=fnt(a, 0.06), tags="screen")
            if not self.files():
                cv.create_text(W / 2, 0.5 * H, text="Put .png/.jpg files in the 'images' folder", fill=MUTED,
                               font=fnt(a, 0.04), tags="screen")
            return
        vx, vy, vw, vh = 0, int(0.09 * H), W, int(0.80 * H) - int(0.09 * H) + int(0.09 * H)
        vh = int(0.89 * H) - vy
        iw, ih = self.img.size
        s = min(vw / iw, vh / ih) * self.zoom                  # echelle d'affichage
        dw, dh = iw * s, ih * s
        dx0 = vx + vw / 2 - dw / 2 + self.pan[0]
        dy0 = vy + vh / 2 - dh / 2 + self.pan[1]
        ix0, iy0 = max(dx0, vx), max(dy0, vy)                  # intersection avec la zone d'affichage
        ix1, iy1 = min(dx0 + dw, vx + vw), min(dy0 + dh, vy + vh)
        if ix1 - ix0 >= 2 and iy1 - iy0 >= 2:
            box = ((ix0 - dx0) / s, (iy0 - dy0) / s, (ix1 - dx0) / s, (iy1 - dy0) / s)
            tile = self.img.resize((int(ix1 - ix0), int(iy1 - iy0)), Image.BILINEAR, box=box)
            self.tk = ImageTk.PhotoImage(tile)
            cv.create_image(ix0, iy0, anchor="nw", image=self.tk, tags="screen")
        cv.create_text(W - 12, 12, anchor="ne", text="zoom x%.1f" % self.zoom, fill=YELLOW,
                       font=fnt(a, 0.035), tags="screen")
        if self.panning:
            msg = "PAN: click = grab / drop the image" + ("  (grabbed)" if self.grab else "")
            cv.create_text(12, a.H - 34, anchor="sw", text=msg, fill=YELLOW, font=fnt(a, 0.026), tags="screen")

    def on_move(self, x, y):
        super().on_move(x, y)
        if self.grab is not None:
            self.pan[0] += x - self.grab[0]
            self.pan[1] += y - self.grab[1]
            self.grab = (x, y)
            self.app.dirty = True

    def on_left(self, x, y):
        if super().on_left(x, y):
            return True
        if self.mode == "view" and self.panning and y < 0.89 * self.app.H:
            self.grab = None if self.grab is not None else (x, y)
            self.app.dirty = True
        return False

    def on_right(self, x, y):
        if self.mode == "view":
            self.to_list()
        else:
            self.app.back()


# ======================================================================
# Glisser-deposer (mini-exercice)
# ======================================================================
class ObjectsScreen(Screen):
    ZONES = [("square", 0.14), ("triangle", 0.44), ("circle", 0.74)]    # (forme, x/W)
    COLORS = {"circle": "#ff595e", "square": "#4cc9f0", "triangle": "#80ed99"}

    def __init__(self, app):
        super().__init__(app)
        self.reset_objects()

    def reset_objects(self):
        self.objs = [{"kind": "circle", "fx": 0.20, "fy": 0.30, "ok": False},
                     {"kind": "square", "fx": 0.50, "fy": 0.30, "ok": False},
                     {"kind": "triangle", "fx": 0.80, "fy": 0.30, "ok": False}]
        self.held = None

    def reset(self):
        self.reset_objects()

    def build(self):
        W, H = self.app.W, self.app.H
        self.buttons.append(Button((W - int(0.2 * W) - 8, 8, W - 8, 8 + int(0.07 * H)), "Restart", self.restart))

    def restart(self):
        self.reset_objects()
        self.app.dirty = True

    def zone_rect(self, fx):
        W, H = self.app.W, self.app.H
        return fx * W, 0.58 * H, fx * W + 0.22 * W, 0.86 * H

    def draw_shape(self, cv, kind, x, y, r, outline, width):
        col = self.COLORS[kind]
        if kind == "circle":
            cv.create_oval(x - r, y - r, x + r, y + r, fill=col, outline=outline, width=width, tags="screen")
        elif kind == "square":
            cv.create_rectangle(x - r, y - r, x + r, y + r, fill=col, outline=outline, width=width, tags="screen")
        else:
            cv.create_polygon(x, y - r, x + r, y + r, x - r, y + r, fill=col, outline=outline, width=width, tags="screen")

    def draw_content(self, cv):
        a = self.app
        W, H = a.W, a.H
        cv.create_text(W / 2, 0.11 * H, text="Drag each shape to its matching zone", fill=YELLOW,
                       font=fnt(a, 0.05), tags="screen")
        cv.create_text(W / 2, 0.18 * H, text="Click on a shape to grab it, click again to drop it",
                       fill=MUTED, font=fnt(a, 0.028, False), tags="screen")
        for kind, fx in self.ZONES:
            x0, y0, x1, y1 = self.zone_rect(fx)
            cv.create_rectangle(x0, y0, x1, y1, outline=MUTED, width=3, dash=(10, 8), tags="screen")
            cv.create_text((x0 + x1) / 2, y1 + 0.03 * H, text=kind, fill=MUTED, font=fnt(a, 0.03), tags="screen")
        r = 0.065 * H
        for o in self.objs:
            self.draw_shape(cv, o["kind"], o["fx"] * W, o["fy"] * H, r,
                            "#ffffff" if o is self.held else BG, 6 if o is self.held else 2)
        done = sum(o["ok"] for o in self.objs)
        msg = "Correct: %d / 3" % done + ("   Well done!" if done == 3 else "")
        cv.create_text(12, a.H - 34, anchor="sw", text=msg, fill=YELLOW, font=fnt(a, 0.03), tags="screen")

    def on_move(self, x, y):
        super().on_move(x, y)
        if self.held is not None:
            self.held["fx"], self.held["fy"] = x / self.app.W, y / self.app.H
            self.app.dirty = True

    def drop(self):
        o = self.held
        self.held = None
        if o is not None:
            for kind, fx in self.ZONES:
                x0, y0, x1, y1 = self.zone_rect(fx)
                px, py = o["fx"] * self.app.W, o["fy"] * self.app.H
                if x0 <= px <= x1 and y0 <= py <= y1 and kind == o["kind"]:
                    o["fx"], o["fy"] = (x0 + x1) / 2 / self.app.W, (y0 + y1) / 2 / self.app.H
                    o["ok"] = True
        self.app.dirty = True

    def on_left(self, x, y):
        if super().on_left(x, y):
            return True
        if self.held is not None:
            self.drop()
            return False
        W, H = self.app.W, self.app.H
        r = 0.065 * H
        for o in reversed(self.objs):
            if abs(o["fx"] * W - x) <= r and abs(o["fy"] * H - y) <= r and not o["ok"]:
                self.held = o
                self.app.dirty = True
                break
        return False

    def on_right(self, x, y):
        if self.held is not None:
            self.drop()
        else:
            self.app.back()


# ======================================================================
# Parametres (sous-menu)
# ======================================================================
class SettingsScreen(Screen):
    def build(self):
        a = self.app
        W, H = a.W, a.H
        items = [("Calibrate\n(checkerboard)", lambda: a.goto("calib")),
                 ("Learn remote keys", lambda: a.goto("remote")),
                 ("Marker color", lambda: a.goto("marker")),
                 ("Mouse test mode: %s" % ("ON" if a.use_mouse else "OFF"), a.toggle_mouse, BTN, a.use_mouse),
                 ("Camera preview: %s" % ("ON" if a.preview else "OFF"), lambda: a.set_preview(not a.preview), BTN, a.preview),
                 ("Reset application", a.reset),
                 ("Back", a.back)]
        self.buttons += self.grid(items, 2, 0.10 * W, 0.30 * H, 0.90 * W, 0.92 * H, gap=int(0.02 * H))

    def draw_content(self, cv):
        a = self.app
        cv.create_text(a.W / 2, 0.11 * a.H, text="Settings", fill=YELLOW, font=fnt(a, 0.06), tags="screen")
        if a.mapper.ready:
            st = "Board calibration: OK (mean error %.2f px)" % (a.mapper.err or 0)
            col = "#80ed99"
        else:
            st, col = "Board calibration: NOT DONE - run 'Calibrate'", "#ff595e"
        cv.create_text(a.W / 2, 0.21 * a.H, text=st, fill=col, font=fnt(a, 0.035), tags="screen")


# ======================================================================
# Calibration par damier
# ======================================================================
class CalibrationScreen(Screen):
    """Calibration du tableau par damier.
    - mode "printed"  : le damier IMPRIME est pose successivement dans les 4 coins du tableau
                        (haut-gauche, haut-droit, bas-droit, bas-gauche) ; NEXT valide chaque etape.
    - mode "projected": le damier est projete (variante, automatique)."""
    show_home = False
    show_status = False
    hide_pointer = True
    blind_click = True      # NEXT de la telecommande (ou ESPACE) valide l'etape meme sans pointeur

    def enter(self):
        a = self.app
        self.printed = a.cfg["calib_mode"] == "printed"
        self.t0 = time.time()
        self.samples = []
        self.items = []
        self.step = 0
        self.last_count = -1
        self.state = "wait" if self.printed else "run"
        self.msg = "Waiting for the camera..."
        self.found = False
        self.overlay = None              # coins detectes, dessines dans l'apercu camera
        self.det = calibration.AsyncDetector()
        self.sub_t = 0.0
        self.done_t = None
        self.cap_t = 0.0
        self.tkimg = None
        a.set_preview(True)          # apercu camera pour verifier que le damier est visible
        super().enter()

    def leave(self):
        self.overlay = None

    def build(self):
        a = self.app
        self.tkimg = None
        if not self.printed:
            cols, rows = a.calib_pattern()
            img = calibration.checkerboard_image(cols, rows, a.W, a.H)
            self.tkimg = ImageTk.PhotoImage(Image.fromarray(img))

    # ---------------------------------------------------------------- dessin
    def draw(self, cv):
        a = self.app
        W, H = a.W, a.H
        N = a.cfg["calib_frames"]
        if self.state == "done":
            cv.create_rectangle(0, 0, W, H, fill=BG, outline="", tags="screen")
            cv.create_text(W / 2, H / 2, text=self.msg, fill=FG, font=fnt(a, 0.045), tags="screen", justify="center")
            return
        cv.create_rectangle(0, 0, W, H, fill="#ffffff", outline="", tags="screen")   # fond blanc = bon contraste
        if not self.printed:
            if self.tkimg is not None:
                cv.create_image(0, 0, anchor="nw", image=self.tkimg, tags="screen")
            cv.create_text(10, 6, anchor="nw", fill="#000000", font=fnt(a, 0.028), tags="screen",
                           text="%s   (%d/%d)   Step aside - Esc/right-click to cancel" % (self.msg, len(self.samples), N))
            return
        cols, rows = a.calib_pattern()
        key, name = calibration.CORNERS[min(self.step, 3)]
        if self.state == "wait":
            # cadre pointille : ou poser le damier (retire pendant la capture pour ne pas le perturber)
            bw, bh = a.cfg["board_size_mm"]
            x0, y0 = calibration.corner_origin_mm(a.cfg, cols, rows, key)
            pw, ph = calibration.footprint_mm(a.cfg, cols, rows)
            sx, sy = W / bw, H / bh
            cv.create_rectangle(x0 * sx, y0 * sy, (x0 + pw) * sx, (y0 + ph) * sy,
                                outline="#ff3b30", width=4, dash=(12, 8), tags="screen")
            txt = ("Step %d/4:  place the checkerboard in the %s corner\n"
                   "(outer corner of the pattern on the corner of the board,\nsame orientation in all 4 corners)\n\n"
                   "then press NEXT   -   right click / Esc = cancel" % (self.step + 1, name))
        else:
            txt = "Capturing %s corner...  %d/%d\nKeep still and move your hand away" % (name, len(self.samples), N)
        cv.create_text(W / 2, H / 2, text=txt, fill="#000000", font=fnt(a, 0.04), tags="screen", justify="center")
        cv.create_text(W / 2, 0.9 * H, text=self.msg, fill="#0a7a2f" if self.found else "#b00020",
                       font=fnt(a, 0.03), tags="screen")

    # ---------------------------------------------------------------- evenements
    def on_left(self, x, y):
        if self.printed and self.state == "wait":
            self.state, self.samples, self.last_count = "capture", [], -1
            self.cap_t = time.time()
            self.msg = ""
            self.app.dirty = True
        return False

    def on_right(self, x, y):
        self.app.back()

    def finish(self, text):
        self.state, self.msg, self.done_t = "done", text, time.time()
        self.app.dirty = True

    def apply_result(self, res, a):
        a.mapper.set_homography(res["H"], (a.W, a.H), res["mean"])
        a.mapper.save_homography(config.path(a.cfg["homography_file"]))
        quality = "OK" if res["mean"] < 4 else "POOR - repeat"
        self.finish("Calibration %s\nmean error %.2f px   max %.2f px\n(leave-one-out check: %.2f px)"
                    % (quality, res["mean"], res["max"], res["mean4"]))

    def tick(self, frame, count):
        a = self.app
        now = time.time()
        if self.state == "done":
            if now - self.done_t > 3.0:
                a.back()
            return
        cols, rows = a.calib_pattern()
        ok, c = self.det.poll()                       # resultat du thread de detection
        if ok:
            self.handle(c, now, cols, rows)
            if self.state == "done":
                return
        if frame is None or self.det.busy or count == self.last_count:
            return
        if self.printed and self.state == "capture" and now - self.cap_t < 1.2:
            return                                    # le temps de retirer la main
        if not self.printed and now - self.t0 < 1.5:
            return                                    # stabilisation de la projection
        self.last_count = count
        self.sub_t = now
        self.det.submit(frame, (cols, rows))

    def handle(self, c, now, cols, rows):
        a = self.app
        N = a.cfg["calib_frames"]
        self.overlay = c
        self.found = c is not None
        a.dirty = True
        if self.printed:
            if self.state == "wait":
                self.msg = ("Checkerboard detected - press NEXT" if self.found
                            else "Checkerboard not detected yet (see the camera preview)")
                return
            if self.sub_t < self.cap_t + 1.2:         # resultat d'une image anterieure a la capture
                return
            if c is None:
                if now - self.cap_t > 15:
                    self.state, self.msg = "wait", "Checkerboard LOST - check position / lighting"
                return
            self.samples.append(calibration.orient_corners(c))
            if len(self.samples) >= N:
                key = calibration.CORNERS[self.step][0]
                self.items.append((key, np.median(np.stack(self.samples), axis=0)))
                self.step += 1
                self.samples = []
                if self.step == 4:
                    res = calibration.compute_corner_homography(self.items, (cols, rows), (a.W, a.H), a.cfg, a.mapper)
                    self.apply_result(res, a)
                else:
                    self.state, self.msg = "wait", ""
            return
        # ---- variante projetee ----
        if c is None:
            self.msg = "Checkerboard NOT detected (check the preview)"
            if now - self.t0 > 40:
                self.finish("Calibration failed: checkerboard not found.\nCheck the camera view / lighting.")
            return
        self.msg = "Checkerboard detected"
        self.samples.append(calibration.orient_corners(c))
        if len(self.samples) >= N:
            res = calibration.compute_board_homography(self.samples, (cols, rows), (a.W, a.H), a.cfg, a.mapper)
            self.apply_result(res, a)


# ======================================================================
# Apprentissage des touches de la telecommande
# ======================================================================
class RemoteScreen(Screen):
    show_home = False
    hide_pointer = True

    def enter(self):
        self.app.remote.start_learning()
        super().enter()

    def leave(self):
        self.app.remote.cancel()

    def draw_content(self, cv):
        a = self.app
        r = a.remote
        cv.create_text(a.W / 2, 0.12 * a.H, text="Learn remote keys", fill=YELLOW, font=fnt(a, 0.06), tags="screen")
        if r.learn_step == 0:
            msg = "Press the NEXT button on the remote"
        elif r.learn_step == 1:
            msg = "Press the PREVIOUS button on the remote"
        else:
            l1, l2 = r.summary()
            msg = "Saved!\n%s\n%s\n\nClick or press Esc to go back" % (l1, l2)
        cv.create_text(a.W / 2, 0.5 * a.H, text=msg, fill=FG, font=fnt(a, 0.04), tags="screen", justify="center")
        if r.error:
            cv.create_text(a.W / 2, 0.8 * a.H, text=r.error, fill="#ff595e", font=fnt(a, 0.035), tags="screen")
        cv.create_text(a.W / 2, 0.9 * a.H, text="Last key event: %s" % a.last_key, fill=MUTED,
                       font=fnt(a, 0.03, False), tags="screen")

    def on_left(self, x, y):
        if not self.app.remote.learning:
            self.app.back()
        return False

    def on_right(self, x, y):
        self.on_left(x, y)


# ======================================================================
# Apprentissage de la couleur du marqueur
# ======================================================================
class MarkerScreen(Screen):
    show_home = False
    blind_click = True

    def enter(self):
        self.app.set_preview(True)
        super().enter()

    def draw_content(self, cv):
        a = self.app
        cv.create_text(a.W / 2, 0.12 * a.H, text="Marker color", fill=YELLOW, font=fnt(a, 0.06), tags="screen")
        cv.create_text(a.W / 2, 0.5 * a.H, justify="center", fill=FG, font=fnt(a, 0.04), tags="screen",
                       text="Hold the marker tip at the CENTER of the\ncamera preview (white cross),\nthen press NEXT (left click).")
        cv.create_text(a.W / 2, 0.85 * a.H, text="Right click / Esc = cancel", fill=MUTED,
                       font=fnt(a, 0.03, False), tags="screen")

    def on_left(self, x, y):
        if self.app.learn_marker():
            self.app.back()
        return False
