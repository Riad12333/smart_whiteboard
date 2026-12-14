"""config.py -- Configuration partagee + sauvegarde JSON (config.json)."""
import copy
import json
import os

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CONFIG_PATH = os.path.join(BASE_DIR, "config.json")

DEFAULTS = {
    # --- Camera (IP Camera Lite) ---
    "camera_url": "rtsp://admin:admin@192.168.1.66:8554/live",
    "camera_fallback": 0,            # index webcam utilise si le flux IP echoue
    "rtsp_transport": "tcp",         # "tcp" (fiable) ou "udp" (souvent moins de latence)

    # --- Calibration ---
    "intrinsics_file": "calib.npz",      # produit par calibrate_intrinsics.py (TP4)
    "homography_file": "homography.npz",  # produit par la calibration du tableau
    # "projected": damier PROJETE par le videoprojecteur (le plus simple/precis)
    # "printed"  : damier IMPRIME colle sur le tableau, coin haut-gauche = origine monde
    # "printed" : UN damier imprime pose successivement dans les 4 coins du tableau
    # "projected": damier projete par le videoprojecteur (variante)
    "calib_mode": "printed",
    "pattern_projected": [9, 6],     # coins INTERNES (colonnes, lignes), paysage
    "pattern_printed": [5, 7],       # idem TP4 : 5 colonnes x 7 lignes de coins internes
    "square_mm": 30.0,               # MESURER : cote d'une case du damier imprime (mm)
    "board_size_mm": [1200.0, 900.0],      # MESURER : largeur x hauteur du tableau (mm)
    "corner_margin_mm": 0.0,         # distance entre le bord exterieur du damier et le bord du tableau
    "calib_frames": 8,               # nb de detections moyennees par coin

    # --- Detection du pointeur (marqueur couleur, HSV echelle OpenCV H:0-179) ---
    "marker_hsv": {"lo": [35, 90, 90], "hi": [85, 255, 255]},   # vert par defaut
    "smoothing": 0.6,

    # --- Telecommande (remplace par le mode "Learn remote keys") ---
    "remote": {
        "left": {"keysyms": ["Next", "Right"], "keycodes": []},   # bouton NEXT -> clic gauche
        "right": {"keysyms": ["Prior", "Left"], "keycodes": []},  # bouton PREVIOUS -> clic droit
    },
    "use_mouse": False,
}


def _merge(dst, src):
    for k, v in src.items():
        if isinstance(v, dict) and isinstance(dst.get(k), dict):
            _merge(dst[k], v)
        else:
            dst[k] = v


def load():
    cfg = copy.deepcopy(DEFAULTS)
    if os.path.exists(CONFIG_PATH):
        try:
            with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                _merge(cfg, json.load(f))
        except Exception as e:  # fichier corrompu -> valeurs par defaut
            print("config.json illisible:", e)
    return cfg


def save(cfg):
    with open(CONFIG_PATH, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2)


def path(name):
    """Chemin absolu d'un fichier du projet."""
    return os.path.join(BASE_DIR, name)
