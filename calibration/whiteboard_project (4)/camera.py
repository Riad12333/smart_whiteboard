"""camera.py -- Acquisition video (flux RTSP d'IP Camera Lite) dans un thread.

Le thread lit en continu et ne garde que la DERNIERE image : on evite ainsi
le retard cumule (latence) typique des flux RTSP lus trop lentement.
IMPORTANT : ce module doit etre importe AVANT cv2 (variable d'environnement FFMPEG).
"""
import os

import config

# TCP = pas de paquets perdus (images grises) ; UDP = souvent moins de latence.
# nobuffer/low_delay = latence minimale. Reglable via "rtsp_transport" dans config.json.
_transport = config.load().get("rtsp_transport", "tcp")
os.environ.setdefault(
    "OPENCV_FFMPEG_CAPTURE_OPTIONS",
    "rtsp_transport;%s|fflags;nobuffer|flags;low_delay" % _transport)

import threading
import time

import cv2


class Camera:
    def __init__(self, url, fallback=None):
        self.url = url
        self.fallback = fallback
        self.cap = None
        self.frame = None
        self.count = 0
        self.status = "starting..."
        self.running = False
        self.fps = 0.0
        self._n = 0
        self._t0 = time.time()
        self.lock = threading.Lock()

    # -- ouverture : flux IP d'abord, puis webcam de secours -----------------
    def _open(self):
        for src in (self.url, self.fallback):
            if src is None or src == "":
                continue
            if isinstance(src, str):
                cap = cv2.VideoCapture(src, cv2.CAP_FFMPEG)
            else:
                cap = cv2.VideoCapture(int(src))
            if cap.isOpened():
                try:
                    cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
                except Exception:
                    pass
                self.status = "IP camera OK" if isinstance(src, str) else "webcam %d" % src
                return cap
            cap.release()
        return None

    def start(self):
        self.running = True
        threading.Thread(target=self._loop, daemon=True).start()
        return self

    def _loop(self):
        fails = 0
        while self.running:
            if self.cap is None:
                self.cap = self._open()
                if self.cap is None:
                    self.status = "camera unavailable (retry)..."
                    time.sleep(2.0)
                    continue
            ok, f = self.cap.read()
            if not ok or f is None:
                fails += 1
                if fails > 30:                       # flux perdu -> reconnexion
                    self.cap.release()
                    self.cap = None
                    fails = 0
                    self.status = "reconnecting..."
                time.sleep(0.01)
                continue
            fails = 0
            with self.lock:
                self.frame = f
                self.count += 1
            # mesure des images/s RECUES (diagnostic de lenteur : camera/reseau ou application ?)
            self._n += 1
            now = time.time()
            if now - self._t0 >= 1.0:
                self.fps = self._n / (now - self._t0)
                self._n, self._t0 = 0, now

    def read(self):
        """Retourne (derniere_image, numero). Ne pas modifier l'image retournee."""
        with self.lock:
            return self.frame, self.count

    def stop(self):
        self.running = False
        time.sleep(0.05)
        if self.cap is not None:
            self.cap.release()
