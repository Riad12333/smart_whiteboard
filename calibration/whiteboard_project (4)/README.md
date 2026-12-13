# Smart Interactive Whiteboard (USTHB 2026-2027)

## Installation
    pip install opencv-python numpy pillow      (Linux: sudo apt install python3-tk)

## IMPORTANT : config.json
Si un config.json existe deja (cree par une ancienne version), SUPPRIMEZ-LE ou mettez
"calib_mode": "printed" et "calib_frames": 8. Mesurez et renseignez :
  - "square_mm"     : cote d'une case du damier imprime (mm)
  - "board_size_mm" : [largeur, hauteur] du tableau (mm)
  - "corner_margin_mm" : decalage entre le bord du damier (cases) et le bord du tableau (0 si colle)
Le damier imprime est (5 colonnes x 7 lignes de coins internes) = 6 x 8 cases, comme le TP4.

## Etapes
1. Diagnostic camera : `python camera_test.py` (ou `python camera_test.py udp`) -> fps recus.
2. Intrinseques (TP4) : `python calibrate_intrinsics.py` (ESPACE = vue, q = fin, >= 10 vues) -> calib.npz
3. Lancer : `python main.py --geometry 1920x1080+1920+0` (projecteur 2e ecran) ou `--fullscreen`
   Test sans camera : `python main.py --mouse --no-camera`
4. Settings > Calibrate : poser le damier dans les 4 coins (haut-gauche, haut-droit, bas-droit, bas-gauche),
   meme orientation, bord exterieur sur le coin du tableau ; NEXT (ou ESPACE) valide chaque coin.
   Settings > Marker color ; Settings > Learn remote keys.
   L'interface projetee doit couvrir exactement le tableau (coordonnees tableau = mm * pixels/mm).

## Camera lente : que regler
- IP Camera Lite : baisser resolution (640x480 ou 1280x720) et images/s, couper l'audio.
- config.json : "rtsp_transport": "udp" (moins de retard) ou "tcp" (plus fiable).
- Le statut en bas de l'ecran affiche les fps recus et le temps de detection (ms).

## Raccourcis
c calibration | l touches telecommande | m couleur marqueur | d apercu camera | o mode souris | r reset | h menu | Esc retour | espace = clic gauche | q quitter

## Telecommande
NEXT -> clic gauche, PREVIOUS -> clic droit (codes lus et sauvegardes dans config.json).
