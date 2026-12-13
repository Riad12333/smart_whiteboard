"""main.py -- Application "Smart Interactive Whiteboard".

Pipeline (boucle ~100 Hz) :
  image camera -> detection du pointeur (marqueur couleur) -> correction de distorsion
  -> homographie image->tableau -> pointeur affiche
  evenement clavier de la telecommande -> clic gauche/droit a la position du pointeur
  -> l'ecran courant traite le clic -> mise a jour de l'interface projetee.

Lancement :
  python main.py --fullscreen
  python main.py --geometry 1920x1080+1920+0     (videoprojecteur = 2e ecran a droite)
  python main.py --mouse                         (test sans camera : la souris sert de pointeur)
"""
import camera  # noqa: F401  (doit etre importe avant cv2 : options FFMPEG)
import argparse
import time
import traceback

import cv2
import numpy as np
import tkinter as tk
from PIL import Image, ImageTk

import config
import ui
from calibration import Mapper
from camera import Camera
from detection import PointerDetector, bgr_to_hsv
from remote import RemoteInput


class App:
    def __init__(self, args):
        self.cfg = config.load()
        if args.url:
            self.cfg["camera_url"] = args.url
        if args.mouse:
            self.cfg["use_mouse"] = True
        self.use_mouse = bool(self.cfg["use_mouse"])
        self.os_click = args.os_click

        # ---------- fenetre ----------
        self.root = tk.Tk()
        self.root.title("Smart Interactive Whiteboard")
        self.root.configure(bg=ui.BG)
        if args.geometry:
            self.root.overrideredirect(True)
            self.root.geometry(args.geometry)
        elif args.fullscreen:
            self.root.attributes("-fullscreen", True)
        else:
            self.root.geometry("1280x720+60+40")
        self.canvas = tk.Canvas(self.root, bg=ui.BG, highlightthickness=0,
                                cursor="" if self.use_mouse else "none")
        self.canvas.pack(fill="both", expand=True)
        self.root.update()
        self.W, self.H = max(self.canvas.winfo_width(), 320), max(self.canvas.winfo_height(), 240)
        self.root.focus_force()
        self.canvas.focus_set()

        # ---------- modules ----------
        self.camera = None if args.no_camera else Camera(self.cfg["camera_url"], self.cfg["camera_fallback"]).start()
        self.mapper = Mapper()
        self.has_intrinsics = self.mapper.load_intrinsics(config.path(self.cfg["intrinsics_file"]))
        self.mapper.load_homography(config.path(self.cfg["homography_file"]))
        self.mapper.set_ui_size(self.W, self.H)
        self.detector = PointerDetector(self.cfg)
        self.remote = RemoteInput(self.cfg)

        # ---------- etat ----------
        self.pointer = None
        self.last_key = "-"
        self.last_count = -1
        self.dirty = True
        self.last_draw = 0.0
        self.toast = None
        self.preview = False
        self.pv_win = None
        self.pv_label = None
        self.pv_img = None
        self.loop_ms = 0.0
        self.det_mask = None
        self.det_pt = None
        self.det_ms = 0.0
        self.last_preview = 0.0
        self.stack = []
        self.cur = None
        self.cur_name = None
        self.running = True

        # ---------- pointeur (anneau rouge + point) ----------
        self.ring = self.canvas.create_oval(0, 0, 0, 0, outline="#ff3b30", width=4, tags="pointer", state="hidden")
        self.dot = self.canvas.create_oval(0, 0, 0, 0, fill="#ff3b30", outline="", tags="pointer", state="hidden")

        # ---------- ecrans ----------
        self.screens = {"menu": ui.MainMenu(self), "lesson": ui.LessonScreen(self), "draw": ui.DrawScreen(self),
                        "images": ui.ImageScreen(self), "objects": ui.ObjectsScreen(self),
                        "settings": ui.SettingsScreen(self), "calib": ui.CalibrationScreen(self),
                        "remote": ui.RemoteScreen(self), "marker": ui.MarkerScreen(self)}

        # ---------- evenements ----------
        self.root.bind("<KeyPress>", self.on_key)
        self.canvas.bind("<Button-1>", lambda e: self.dispatch("left", e.x, e.y))
        self.canvas.bind("<Button-3>", lambda e: self.dispatch("right", e.x, e.y))
        self.canvas.bind("<Button-2>", lambda e: self.dispatch("right", e.x, e.y))
        self.canvas.bind("<Motion>", self.on_mouse_move)
        self.canvas.bind("<Configure>", self.on_resize)
        self.root.protocol("WM_DELETE_WINDOW", self.quit)

        self.home()
        if not self.mapper.ready:
            self.flash("Not calibrated: Settings > Calibrate (checkerboard)", 5)
        elif not self.has_intrinsics:
            self.flash("calib.npz missing: lens distortion ignored", 5)

    # ================================================================ navigation
    def _enter(self, name):
        if self.cur is not None:
            self.cur.leave()
        self.cur_name, self.cur = name, self.screens[name]
        self.cur.enter()

    def goto(self, name):
        if self.cur_name is not None and name != self.cur_name:
            self.stack.append(self.cur_name)
        self._enter(name)

    def back(self):
        if self.stack:
            self._enter(self.stack.pop())

    def home(self):
        self.stack = []
        self._enter("menu")

    def reset(self):
        for s in self.screens.values():
            s.reset()
        self.home()
        self.flash("Application reset")

    def quit(self):
        self.running = False

    # ================================================================ services
    def calib_pattern(self):
        key = "pattern_projected" if self.cfg["calib_mode"] == "projected" else "pattern_printed"
        return tuple(self.cfg[key])

    def flash(self, msg, secs=2.5):
        self.toast = (msg, time.time() + secs)
        self.dirty = True

    def toggle_mouse(self):
        self.use_mouse = not self.use_mouse
        self.cfg["use_mouse"] = self.use_mouse
        self.canvas.configure(cursor="" if self.use_mouse else "none")
        self.cur.build_all()

    def set_preview(self, on):
        """Apercu camera dans une fenetre Tk (ecran du PC) : pas de fenetre OpenCV (HighGUI),
        donc pas de conflit de boucle d'evenements ni de vol de focus clavier."""
        self.preview = on
        if on and self.pv_win is None:
            win = tk.Toplevel(self.root)
            win.title("Camera preview (PC)")
            win.geometry("+20+20")
            self.pv_label = tk.Label(win, bg="black")
            self.pv_label.pack()
            win.bind("<KeyPress>", self.on_key)          # NEXT/PREVIOUS/Espace marchent aussi ici
            win.protocol("WM_DELETE_WINDOW", lambda: self.set_preview(False))
            self.pv_win = win
        elif not on and self.pv_win is not None:
            self.pv_win.destroy()
            self.pv_win, self.pv_label, self.pv_img = None, None, None
        if self.cur is not None:
            self.cur.build_all()

    def learn_marker(self):
        """Echantillonne la couleur au centre de l'image camera -> plage HSV du marqueur."""
        frame, _ = self.camera.read() if self.camera else (None, 0)
        if frame is None:
            self.flash("No camera image")
            return False
        h, w = frame.shape[:2]
        patch = frame[h // 2 - 8:h // 2 + 8, w // 2 - 8:w // 2 + 8]
        med = np.median(bgr_to_hsv(patch).reshape(-1, 3), axis=0)
        lo = np.clip(med - np.array([12, 70, 70]), 0, 255)
        hi = np.clip(med + np.array([12, 70, 70]), 0, 255)
        lo[0], hi[0] = med[0] - 12, med[0] + 12
        if lo[0] < 0:
            lo[0] += 180            # teinte qui boucle (rouge) : lo > hi, gere par le detecteur
        if hi[0] > 179:
            hi[0] -= 180
        self.detector.set_range(lo, hi)
        self.cfg["marker_hsv"] = {"lo": [float(v) for v in lo], "hi": [float(v) for v in hi]}
        config.save(self.cfg)
        self.flash("Marker color saved (H=%d S=%d V=%d)" % tuple(med))
        return True

    # ================================================================ pointeur & clics
    def set_pointer(self, p):
        cv = self.canvas
        if p is not None and getattr(self.cur, "hide_pointer", False):
            p = None
        if p is not None:
            x, y = float(p[0]), float(p[1])
            m = 0.05                                   # tolerance hors tableau
            if -m * self.W <= x <= (1 + m) * self.W and -m * self.H <= y <= (1 + m) * self.H:
                x, y = min(max(x, 0), self.W - 1), min(max(y, 0), self.H - 1)
            else:
                p = None
        if p is None:
            if self.pointer is not None:
                self.pointer = None
                cv.itemconfigure("pointer", state="hidden")
                self.dirty = True
            return
        if self.pointer is None:
            self.dirty = True
        self.pointer = (x, y)
        r = max(10, int(0.022 * self.H))
        cv.coords(self.ring, x - r, y - r, x + r, y + r)
        cv.coords(self.dot, x - r / 4, y - r / 4, x + r / 4, y + r / 4)
        cv.itemconfigure("pointer", state="normal")
        cv.tag_raise("pointer")
        self.cur.on_move(x, y)

    def on_mouse_move(self, e):
        if self.use_mouse:
            self.set_pointer((e.x, e.y))

    def click(self, side):
        """Remote -> clic a la position du pointeur."""
        if self.pointer is not None:
            x, y = int(self.pointer[0]), int(self.pointer[1])
        elif getattr(self.cur, "blind_click", False):
            x, y = self.W // 2, self.H // 2
        else:
            self.flash("Pointer not detected")
            return
        if self.os_click:
            try:
                import pyautogui
                pyautogui.click(self.canvas.winfo_rootx() + x, self.canvas.winfo_rooty() + y,
                                button="left" if side == "left" else "right")
                return
            except Exception as e:
                print("pyautogui:", e)
        # evenement Tk synthetique, identique a un vrai clic souris
        self.canvas.event_generate("<Button-1>" if side == "left" else "<Button-3>", x=x, y=y)

    def dispatch(self, side, x, y):
        if self.cur is None:
            return
        self.click_fx(x, y, side)
        (self.cur.on_left if side == "left" else self.cur.on_right)(x, y)

    def click_fx(self, x, y, side):
        r = max(14, int(0.04 * self.H))
        item = self.canvas.create_oval(x - r, y - r, x + r, y + r, width=5,
                                       outline="#ffffff" if side == "left" else "#ff9f1c", tags="fx")
        self.canvas.after(250, lambda: self.canvas.delete(item))

    def on_key(self, e):
        ks, kc = e.keysym, e.keycode
        self.last_key = "%s (code %s)" % (ks, kc)
        self.dirty = True
        if self.remote.learning:
            if ks == "Escape":
                self.remote.cancel()
                self.back()
                return
            self.remote.feed(ks, kc)
            if not self.remote.learning:
                config.save(self.cfg)
            return
        side = self.remote.classify(ks, kc)
        if side is not None:
            if side:
                self.click(side)
            return
        k = ks.lower()
        if k == "escape":
            self.back()
        elif k == "space":
            self.click("left")
        elif k == "q":
            self.quit()
        elif k == "f11":
            self.root.attributes("-fullscreen", not self.root.attributes("-fullscreen"))
        elif k == "c":
            self.goto("calib")
        elif k == "l":
            self.goto("remote")
        elif k == "m":
            self.goto("marker")
        elif k == "d":
            self.set_preview(not self.preview)
        elif k == "o":
            self.toggle_mouse()
        elif k == "r":
            self.reset()
        elif k == "h":
            self.home()

    def on_resize(self, e):
        if e.widget is not self.canvas or (e.width, e.height) == (self.W, self.H) or e.width < 50:
            return
        self.W, self.H = e.width, e.height
        self.mapper.set_ui_size(self.W, self.H)
        if self.cur is not None:
            self.cur.build_all()

    # ================================================================ dessin
    def draw_status(self, cv):
        cam = self.camera.status if self.camera else "no camera"
        fps = self.camera.fps if self.camera else 0.0
        txt = "%s %.0f fps | detect %.0f ms | loop %.0f ms | %s | pointer: %s | key: %s" % (
            cam, fps, self.det_ms, self.loop_ms, "calibrated" if self.mapper.ready else "NOT calibrated",
            "ok" if self.pointer else "-", self.last_key)
        cv.create_text(8, self.H - 6, anchor="sw", text=txt, fill=ui.MUTED, font=ui.fnt(self, 0.02, False), tags="screen")
        if self.toast:
            cv.create_rectangle(self.W * 0.15, self.H * 0.80, self.W * 0.85, self.H * 0.87,
                                fill="#000000", outline=ui.YELLOW, width=2, tags="screen")
            cv.create_text(self.W / 2, self.H * 0.835, text=self.toast[0], fill=ui.YELLOW,
                           font=ui.fnt(self, 0.03), tags="screen")

    def redraw(self):
        cv = self.canvas
        cv.delete("screen")
        self.cur.draw(cv)
        if self.cur.show_status:
            self.draw_status(cv)
        cv.tag_raise("pointer")
        cv.tag_raise("fx")
        self.dirty = False
        self.last_draw = time.time()

    # ================================================================ apercu de controle
    def show_preview(self, frame):
        vis = frame.copy()
        h, w = vis.shape[:2]
        cv2.drawMarker(vis, (w // 2, h // 2), (255, 255, 255), cv2.MARKER_CROSS, 40, 2)
        if self.mapper.ready:                         # zone du tableau vue par la camera
            poly = self.mapper.ui_corners_in_image(self.W, self.H).astype(np.int32)
            cv2.polylines(vis, [poly], True, (0, 255, 255), 3)
        ov = getattr(self.cur, "overlay", None)          # coins du damier detectes (calibration)
        if ov is not None:
            cv2.drawChessboardCorners(vis, self.calib_pattern(), ov.reshape(-1, 1, 2).astype(np.float32), True)
        if self.det_pt is not None:
            cv2.circle(vis, (int(self.det_pt[0]), int(self.det_pt[1])), 18, (0, 0, 255), 3)
        k = 640.0 / w
        vis = cv2.resize(vis, (640, max(1, int(h * k))), interpolation=cv2.INTER_AREA)
        if self.det_mask is not None:                    # masque du marqueur en incrustation (coin haut-droit)
            m = cv2.resize(self.det_mask.astype(np.uint8) * 255, (160, 90), interpolation=cv2.INTER_NEAREST)
            vis[0:90, -160:] = cv2.cvtColor(m, cv2.COLOR_GRAY2BGR)
        self.pv_img = ImageTk.PhotoImage(Image.fromarray(cv2.cvtColor(vis, cv2.COLOR_BGR2RGB)))
        self.pv_label.configure(image=self.pv_img)

    # ================================================================ boucle
    def _step(self):
        now = time.time()
        frame, count = self.camera.read() if self.camera else (None, 0)
        if frame is not None and count != self.last_count:
            self.last_count = count
            self.mapper.ensure_intrinsics(frame.shape)
            t_det = time.time()
            pt, mask = self.detector.detect(frame)
            self.det_ms = 0.8 * self.det_ms + 0.2 * (time.time() - t_det) * 1000.0
            self.det_pt, self.det_mask = pt, mask
            if not self.use_mouse:
                if pt is not None and self.mapper.ready:
                    self.set_pointer(self.mapper.img_to_ui(pt))
                else:
                    self.set_pointer(None)
            if self.preview and self.pv_win is not None and now - self.last_preview > 0.1:     # apercu limite a ~10 Hz
                self.last_preview = now
                self.show_preview(frame)
        self.cur.tick(frame, count)
        if self.toast and now > self.toast[1]:
            self.toast = None
            self.dirty = True
        if self.dirty and now - self.last_draw > 0.03:
            self.redraw()

    def loop(self):
        if not self.running:
            self.root.destroy()
            return
        t = time.time()
        try:
            self._step()
        except Exception:
            traceback.print_exc()
        self.loop_ms = 0.9 * self.loop_ms + 0.1 * (time.time() - t) * 1000.0
        self.root.after(8, self.loop)

    def run(self):
        self.root.after(50, self.loop)
        self.root.mainloop()
        config.save(self.cfg)
        if self.camera:
            self.camera.stop()
        cv2.destroyAllWindows()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Smart Interactive Whiteboard")
    ap.add_argument("--fullscreen", action="store_true")
    ap.add_argument("--geometry", help="ex: 1920x1080+1920+0 (fenetre sans bordure sur le videoprojecteur)")
    ap.add_argument("--url", help="URL du flux (defaut: config.json)")
    ap.add_argument("--mouse", action="store_true", help="la souris sert de pointeur (test)")
    ap.add_argument("--no-camera", action="store_true")
    ap.add_argument("--os-click", action="store_true", help="vrai clic OS via pyautogui (optionnel)")
    App(ap.parse_args()).run()
