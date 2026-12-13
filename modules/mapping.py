"""
Rôle : Projection des coordonnées caméra vers le repère tableau via l'homographie 3x3.
Entrée : Dictionnaire pointeur stabilisé ou coordonnées caméra (x, y).
Sortie : Coordonnées tableau bornées (u, v) dans [0, BOARD_WIDTH] x [0, BOARD_HEIGHT].
Étapes : Vérifier calibration -> appliquer homographie (ou repli linéaire) -> borner.
"""

import sys
from pathlib import Path
from typing import Dict, Optional, Tuple, Union

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from config import settings
from modules.calibration import BoardCalibrator, transform_point_homography


class CoordinateMapper:
    """Transforme les coordonnées caméra (x, y) en coordonnées tableau bornées (u, v)."""

    def __init__(self, calibrator: Optional[BoardCalibrator] = None):
        self.calibrator = BoardCalibrator() if calibrator is None else calibrator

    @property
    def is_calibrated(self) -> bool:
        """Retourne True si une matrice d'homographie H valide est chargée."""
        return self.calibrator.is_calibrated and (self.calibrator.H is not None)

    def map_point(self, x: float, y: float) -> Tuple[float, float]:
        """Projette (x, y) caméra vers (u, v) tableau, avec mise à l'échelle linéaire en repli."""
        if self.is_calibrated:
            u, v = transform_point_homography(x, y, self.calibrator.H)
        else:
            # Repli linéaire : suppose les axes caméra/tableau alignés (ignore la perspective)
            u = (x / float(settings.FRAME_WIDTH)) * float(settings.BOARD_WIDTH)
            v = (y / float(settings.FRAME_HEIGHT)) * float(settings.BOARD_HEIGHT)

        u_clamped = max(0.0, min(float(settings.BOARD_WIDTH), float(u)))
        v_clamped = max(0.0, min(float(settings.BOARD_HEIGHT), float(v)))
        return u_clamped, v_clamped

    def map_pointer(
        self, pointer_data: Dict[str, Union[bool, float, int]]
    ) -> Dict[str, Union[bool, float, int]]:
        """Enrichit le dictionnaire pointeur avec les coordonnées tableau 'u' et 'v'."""
        result = dict(pointer_data)

        if not pointer_data["detected"]:
            result["u"] = 0.0
            result["v"] = 0.0
            return result

        u, v = self.map_point(float(pointer_data["x"]), float(pointer_data["y"]))
        result["u"] = round(u, 2)
        result["v"] = round(v, 2)
        return result
