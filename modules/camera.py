"""
Rôle : Acquisition vidéo, redimensionnement, calcul du FPS et enregistrement de clips.
Entrée : Index de caméra, flux IP ou fichier vidéo défini dans config/settings.py.
Sortie : Images BGR uint8 uniformes (FRAME_HEIGHT x FRAME_WIDTH x 3) et FPS lissé.
Étapes : Ouverture du flux -> lecture de frame -> redimensionnement -> moyenne glissante du FPS.
"""

import os
import sys
import time
from collections import deque
from pathlib import Path
from typing import Optional, Tuple, Union

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import cv2
import numpy as np

from config import settings


class CameraManager:
    """Gère l'acquisition vidéo depuis une webcam, un flux IP ou un fichier vidéo."""

    def __init__(
        self,
        source: Optional[Union[int, str]] = None,
        target_width: Optional[int] = None,
        target_height: Optional[int] = None,
        loop_video: bool = True,
    ):
        self.source = settings.CAMERA_SOURCE if source is None else source
        self.target_width = settings.FRAME_WIDTH if target_width is None else target_width
        self.target_height = settings.FRAME_HEIGHT if target_height is None else target_height
        self.loop_video = loop_video

        self.cap: Optional[cv2.VideoCapture] = None
        self.is_opened: bool = False
        self.is_file_source: bool = isinstance(self.source, str) and os.path.isfile(self.source)

        self._frame_times: deque = deque(maxlen=settings.FPS_CALC_WINDOW)
        self._last_time: float = time.perf_counter()
        self.current_fps: float = 0.0

    def open(self) -> bool:
        """Ouvre le flux vidéo via cv2.VideoCapture (accès matériel/fichier)."""
        if self.is_opened and self.cap is not None:
            return True

        self.cap = cv2.VideoCapture(self.source)
        if not self.cap.isOpened():
            print(f"[CameraManager] Error: Unable to open source '{self.source}'")
            self.is_opened = False
            return False

        # Demande la résolution cible uniquement sur un périphérique matériel
        if isinstance(self.source, int):
            self.cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.target_width)
            self.cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.target_height)

        self.is_opened = True
        self._frame_times.clear()
        self._last_time = time.perf_counter()
        print(f"[CameraManager] Stream opened successfully: source={self.source}")
        return True

    def read_frame(self) -> Tuple[bool, Optional[np.ndarray]]:
        """Lit la frame suivante, redimensionne (cv2.resize) et met à jour le FPS."""
        if not self.is_opened or self.cap is None:
            return False, None

        ret, frame = self.cap.read()
        if not ret:
            if self.is_file_source and self.loop_video:
                self.cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                ret, frame = self.cap.read()
                if not ret:
                    return False, None
            else:
                return False, None

        h, w = frame.shape[:2]
        if w != self.target_width or h != self.target_height:
            # INTER_AREA évite l'aliasing en réduction ; INTER_LINEAR pour l'agrandissement
            frame = cv2.resize(
                frame,
                (self.target_width, self.target_height),
                interpolation=cv2.INTER_AREA if (w > self.target_width) else cv2.INTER_LINEAR,
            )

        # Moyenne glissante sur fenêtre : FPS = 1 / moyenne(dt)
        now = time.perf_counter()
        dt = now - self._last_time
        self._last_time = now
        if dt > 0.0:
            self._frame_times.append(dt)
            mean_dt = sum(self._frame_times) / len(self._frame_times)
            self.current_fps = 1.0 / mean_dt if mean_dt > 0.0 else 0.0

        return True, frame

    def get_fps(self) -> float:
        """Retourne la fréquence d'images lissée."""
        return self.current_fps

    def record_clip(
        self,
        output_path: str = settings.VIDEO_TEST_PATH,
        duration_sec: int = settings.RECORD_DURATION_SEC,
    ) -> bool:
        """Enregistre un clip de test de durée fixe sur disque via cv2.VideoWriter."""
        if not self.is_opened or self.cap is None:
            print("[CameraManager] Cannot record: camera is not opened.")
            return False

        out_dir = os.path.dirname(output_path)
        if out_dir:
            os.makedirs(out_dir, exist_ok=True)

        fourcc = cv2.VideoWriter_fourcc(*settings.RECORD_FOURCC)
        # Repli sur FPS_TARGET si le flux n'est pas encore stabilisé (< 5 FPS)
        fps = settings.FPS_TARGET if self.current_fps < 5.0 else self.current_fps
        writer = cv2.VideoWriter(
            output_path, fourcc, float(fps), (self.target_width, self.target_height)
        )

        if not writer.isOpened():
            print(f"[CameraManager] Error: Could not initialize VideoWriter for '{output_path}'")
            return False

        print(f"[CameraManager] Recording {duration_sec}s clip to '{output_path}'...")
        total_frames = int(fps * duration_sec)
        frames_written = 0

        for _ in range(total_frames):
            success, frame = self.read_frame()
            if not success or frame is None:
                break
            writer.write(frame)
            frames_written += 1

        writer.release()
        print(f"[CameraManager] Recording complete: {frames_written} frames saved to '{output_path}'.")
        return True

    def release(self) -> None:
        """Libère le périphérique de capture via cap.release()."""
        if self.cap is not None:
            self.cap.release()
            self.cap = None
        self.is_opened = False
        print("[CameraManager] Stream released.")
