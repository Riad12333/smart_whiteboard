"""
Rôle : Moteur de dessin libre avec rastérisation Bresenham et historique Undo/Redo.
Entrée : Coordonnées tableau (u, v), état du stylo, couleur et épaisseur.
Sortie : Surface Pygame transparente et buffer NumPy (H, W, 3) mis à jour.
Étapes : État stylo -> rastérisation Bresenham -> tracé circulaire -> historique Undo/Redo.
"""

import math
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple, Union

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import numpy as np
import pygame

from config import settings


def bresenham_line(x0: int, y0: int, x1: int, y1: int) -> List[Tuple[int, int]]:
    """Génère les coordonnées entières entre (x0, y0) et (x1, y1) via l'algorithme de Bresenham."""
    points: List[Tuple[int, int]] = []
    dx = abs(x1 - x0)
    dy = -abs(y1 - y0)
    sx = 1 if x0 < x1 else -1
    sy = 1 if y0 < y1 else -1
    err = dx + dy

    x, y = x0, y0
    while True:
        points.append((x, y))
        if x == x1 and y == y1:
            break
        e2 = 2 * err
        if e2 >= dy:
            err += dy
            x += sx
        if e2 <= dx:
            err += dx
            y += sy

    return points


def draw_thick_segment_numpy(
    canvas: np.ndarray,
    x0: int,
    y0: int,
    x1: int,
    y1: int,
    color: Tuple[int, int, int],
    thickness: int = settings.PEN_MEDIUM_THICKNESS,
) -> None:
    """Dessine un segment épais circulaire sur le tableau NumPy (H, W, 3) via Bresenham."""
    h, w = canvas.shape[:2]
    pts = bresenham_line(x0, y0, x1, y1)
    r = max(1, thickness // 2)

    offsets = [
        (dy, dx)
        for dy in range(-r, r + 1)
        for dx in range(-r, r + 1)
        if (dx * dx + dy * dy) <= (r * r)
    ]
    for px, py in pts:
        for ody, odx in offsets:
            ny, nx = py + ody, px + odx
            if 0 <= ny < h and 0 <= nx < w:
                canvas[ny, nx] = color


# Alias de compatibilité pour les tests unitaires
draw_thick_segment_custom = draw_thick_segment_numpy


class Stroke:
    """Représente un trait continu (liste de points, couleur, épaisseur, mode gomme)."""

    def __init__(
        self,
        color: Tuple[int, int, int] = settings.COLOR_DRAW_BLACK,
        thickness: int = settings.PEN_MEDIUM_THICKNESS,
        is_eraser: bool = False,
    ):
        self.points: List[Tuple[int, int]] = []
        self.color = color
        self.thickness = thickness
        self.is_eraser = is_eraser

    def add_point(self, x: int, y: int) -> None:
        self.points.append((x, y))


class DrawingEngine:
    """Gère le canevas de dessin (Pygame + buffer NumPy), couleurs, gomme et Undo/Redo."""

    def __init__(
        self,
        width: int = settings.BOARD_WIDTH,
        height: int = settings.BOARD_HEIGHT,
        bg_color: Tuple[int, int, int] = settings.EXCALI_BG,
    ):
        self.width = width
        self.height = height
        self.bg_color = bg_color

        # Surface Pygame transparente pour superposition sur l'interface
        self.surface = pygame.Surface((self.width, self.height), pygame.SRCALPHA)
        self.surface.fill((0, 0, 0, 0))

        # Buffer NumPy interne (H, W, 3)
        self._canvas = np.full((self.height, self.width, 3), self.bg_color, dtype=np.uint8)

        # État du dessin
        self.is_pen_down: bool = False
        self.current_color: Tuple[int, int, int] = settings.COLOR_DRAW_PURPLE
        self.current_thickness: int = settings.PEN_MEDIUM_THICKNESS
        self.is_eraser: bool = False

        self.strokes: List[Stroke] = []
        self.redo_stack: List[Stroke] = []
        self._active_stroke: Optional[Stroke] = None

    @property
    def canvas(self) -> np.ndarray:
        """Représentation NumPy du canevas dessiné (H, W, 3)."""
        return self._canvas

    def set_pen_state(self, is_down: bool) -> None:
        """Passe le stylo en mode posé (dessin) ou levé (survol)."""
        if self.is_pen_down == is_down:
            return

        self.is_pen_down = is_down
        if not self.is_pen_down:
            if self._active_stroke is not None and len(self._active_stroke.points) > 0:
                self.strokes.append(self._active_stroke)
                self.redo_stack.clear()
            self._active_stroke = None

    def toggle_pen(self) -> bool:
        """Bascule Stylo posé <-> Stylo levé."""
        self.set_pen_state(not self.is_pen_down)
        return self.is_pen_down

    def add_point(self, u: float, v: float) -> None:
        """Ajoute un point au trait actif et trace le segment correspondant."""
        if not self.is_pen_down:
            return

        x = int(np.clip(round(u), 0, self.width - 1))
        y = int(np.clip(round(v), 0, self.height - 1))

        if self._active_stroke is None:
            brush_thickness = settings.ERASER_THICKNESS if self.is_eraser else self.current_thickness

            self._active_stroke = Stroke(
                color=self.current_color,
                thickness=brush_thickness,
                is_eraser=self.is_eraser,
            )
            self._active_stroke.add_point(x, y)

            if self.is_eraser:
                pygame.draw.circle(self.surface, (0, 0, 0, 0), (x, y), brush_thickness // 2)
                draw_thick_segment_numpy(self._canvas, x, y, x, y, self.bg_color, brush_thickness)
            else:
                pygame.draw.circle(self.surface, self.current_color, (x, y), max(1, brush_thickness // 2))
                draw_thick_segment_numpy(self._canvas, x, y, x, y, self.current_color, brush_thickness)
        else:
            prev_x, prev_y = self._active_stroke.points[-1]
            self._active_stroke.add_point(x, y)

            if self.is_eraser:
                pts = bresenham_line(prev_x, prev_y, x, y)
                for px, py in pts:
                    pygame.draw.circle(self.surface, (0, 0, 0, 0), (px, py), self._active_stroke.thickness // 2)
                draw_thick_segment_numpy(self._canvas, prev_x, prev_y, x, y, self.bg_color, self._active_stroke.thickness)
            else:
                # Rastérisation continue par Bresenham et brosse circulaire
                pts = bresenham_line(prev_x, prev_y, x, y)
                r = max(1, self._active_stroke.thickness // 2)
                for px, py in pts:
                    pygame.draw.circle(self.surface, self._active_stroke.color, (px, py), r)
                draw_thick_segment_numpy(self._canvas, prev_x, prev_y, x, y, self._active_stroke.color, self._active_stroke.thickness)

    def set_color(self, color: Tuple[int, int, int]) -> None:
        self.current_color = color
        self.is_eraser = False

    def set_thickness(self, thickness: int) -> None:
        self.current_thickness = thickness

    def toggle_eraser(self) -> bool:
        self.is_eraser = not self.is_eraser
        return self.is_eraser

    def undo(self) -> bool:
        if not self.strokes:
            return False
        self.redo_stack.append(self.strokes.pop())
        self.redraw_surface()
        return True

    def redo(self) -> bool:
        if not self.redo_stack:
            return False
        self.strokes.append(self.redo_stack.pop())
        self.redraw_surface()
        return True

    def clear(self) -> None:
        self.strokes.clear()
        self.redo_stack.clear()
        self._active_stroke = None
        self.surface.fill((0, 0, 0, 0))
        self._canvas[:] = self.bg_color

    def redraw_surface(self) -> None:
        """Redessine tous les traits sur la surface Pygame et le buffer NumPy."""
        self.surface.fill((0, 0, 0, 0))
        self._canvas[:] = self.bg_color
        for stroke in self.strokes:
            if stroke.is_eraser:
                # Segments de gomme
                if len(stroke.points) == 1:
                    pygame.draw.circle(self.surface, (0, 0, 0, 0), stroke.points[0], stroke.thickness // 2)
                    draw_thick_segment_numpy(self._canvas, stroke.points[0][0], stroke.points[0][1], stroke.points[0][0], stroke.points[0][1], self.bg_color, stroke.thickness)
                else:
                    for i in range(len(stroke.points) - 1):
                        p0, p1 = stroke.points[i], stroke.points[i + 1]
                        pts = bresenham_line(p0[0], p0[1], p1[0], p1[1])
                        for px, py in pts:
                            pygame.draw.circle(self.surface, (0, 0, 0, 0), (px, py), stroke.thickness // 2)
                        draw_thick_segment_numpy(self._canvas, p0[0], p0[1], p1[0], p1[1], self.bg_color, stroke.thickness)
            else:
                r = max(1, stroke.thickness // 2)
                if len(stroke.points) == 1:
                    pygame.draw.circle(self.surface, stroke.color, stroke.points[0], r)
                    draw_thick_segment_numpy(self._canvas, stroke.points[0][0], stroke.points[0][1], stroke.points[0][0], stroke.points[0][1], stroke.color, stroke.thickness)
                else:
                    for i in range(len(stroke.points) - 1):
                        p0, p1 = stroke.points[i], stroke.points[i + 1]
                        pts = bresenham_line(p0[0], p0[1], p1[0], p1[1])
                        for px, py in pts:
                            pygame.draw.circle(self.surface, stroke.color, (px, py), r)
                        draw_thick_segment_numpy(self._canvas, p0[0], p0[1], p1[0], p1[1], stroke.color, stroke.thickness)

    def get_surface(self) -> pygame.Surface:
        return self.surface
