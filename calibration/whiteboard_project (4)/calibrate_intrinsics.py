"""calibrate_intrinsics.py -- Calibration intrinseque (TP4) avec le flux IP Camera Lite.

Reprend le code du TP4 en corrigeant :
  - on ne garde plus CHAQUE image (images quasi identiques -> calibration biaisee) :
    on appuie sur ESPACE pour enregistrer une vue (variez position/inclinaison du damier) ;
  - lecture RTSP via la classe Camera (derniere image, faible latence) ;
  - cap.isOpened etait appele sans parentheses ; la valeur ret de cap.read() n'etait pas testee ;
  - la taille de l'image est sauvegardee (calib.npz) pour adapter K si la resolution change.

Utilisation : damier IMPRIME (coins internes dans config.json -> pattern_printed, 5x7 par defaut).
  ESPACE = enregistrer la vue (si le damier est detecte)   |   q = terminer (>= 10 vues conseillees)
"""
import camera  # noqa: F401  (options FFMPEG avant cv2)
import time

import cv2
import numpy as np

import config
from camera import Camera

cfg = config.load()
CHECKERBOARD = tuple(cfg["pattern_printed"])          # (5, 7) comme dans le TP4
SQUARE = cfg["square_mm"]
criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 0.001)

objpoints, imgpoints = [], []
objp = np.zeros((1, CHECKERBOARD[0] * CHECKERBOARD[1], 3), np.float32)
objp[0, :, :2] = np.mgrid[0:CHECKERBOARD[0], 0:CHECKERBOARD[1]].T.reshape(-1, 2) * SQUARE

cam = Camera(cfg["camera_url"], cfg["camera_fallback"]).start()
gray = None
last = 0.0
print("ESPACE = enregistrer une vue | q = terminer")

while True:
    img, _ = cam.read()
    if img is None:                                   # flux pas encore pret
        cv2.waitKey(30)
        continue
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    ret, corners = cv2.findChessboardCorners(
        gray, CHECKERBOARD,
        cv2.CALIB_CB_ADAPTIVE_THRESH + cv2.CALIB_CB_FAST_CHECK + cv2.CALIB_CB_NORMALIZE_IMAGE)
    vis = img.copy()
    if ret:
        corners2 = cv2.cornerSubPix(gray, corners, (11, 11), (-1, -1), criteria)
        cv2.drawChessboardCorners(vis, CHECKERBOARD, corners2, ret)
    cv2.putText(vis, "views: %d  (SPACE=save, q=finish)" % len(objpoints), (20, 40),
                cv2.FONT_HERSHEY_SIMPLEX, 1.0, (0, 255, 255), 2)
    cv2.imshow("img", cv2.resize(vis, None, fx=640.0 / vis.shape[1], fy=640.0 / vis.shape[1]))
    key = cv2.waitKey(1) & 0xFF
    if key == ord(" ") and ret and time.time() - last > 0.5:
        objpoints.append(objp)
        imgpoints.append(corners2)
        last = time.time()
        print("vue enregistree:", len(objpoints))
    elif key == ord("q"):
        break

cv2.destroyAllWindows()
cam.stop()
if len(objpoints) < 5 or gray is None:
    raise SystemExit("Pas assez de vues (%d) : calibration annulee." % len(objpoints))

h, w = gray.shape[:2]
rms, mtx, dist, rvecs, tvecs = cv2.calibrateCamera(objpoints, imgpoints, (w, h), None, None)

# erreur de reprojection moyenne
tot = 0.0
for i in range(len(objpoints)):
    proj, _ = cv2.projectPoints(objpoints[i], rvecs[i], tvecs[i], mtx, dist)
    tot += cv2.norm(imgpoints[i], proj, cv2.NORM_L2) / len(proj)

out = config.path(cfg["intrinsics_file"])
np.savez(out, mtx=mtx, dist=dist, rvecs=rvecs, tvecs=tvecs, size=np.array([w, h]))
print("calibration sauvegardee dans", out, "(resolution %dx%d)" % (w, h))
print("RMS =", rms, "| erreur de reprojection moyenne =", tot / len(objpoints), "px")
print("mtx:\n", mtx)
print("dist:\n", dist)
