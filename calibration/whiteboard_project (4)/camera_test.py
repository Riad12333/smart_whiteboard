"""camera_test.py -- Diagnostic de lenteur du flux IP Camera Lite.

Usage : python camera_test.py [tcp|udp] [url]
Affiche les images/s RECUES, la resolution et un chronometre dans l'image : agitez la main devant
un chrono (telephone) pour estimer le retard. Comparez tcp / udp et les reglages de l'application.
Touche q = quitter.
"""
import os
import sys

transport = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] in ("tcp", "udp") else None
if transport:
    os.environ["OPENCV_FFMPEG_CAPTURE_OPTIONS"] = "rtsp_transport;%s|fflags;nobuffer|flags;low_delay" % transport
import time

import camera                      # noqa: E402  (apres la variable d'environnement)
import cv2                         # noqa: E402
import config                      # noqa: E402

url = sys.argv[-1] if len(sys.argv) > 1 and "://" in sys.argv[-1] else config.load()["camera_url"]
cam = camera.Camera(url, None).start()
t0 = time.time()
while True:
    f, n = cam.read()
    if f is None:
        cv2.waitKey(30)
        continue
    vis = f.copy()
    h, w = vis.shape[:2]
    txt = "%dx%d  %.1f fps  transport=%s" % (w, h, cam.fps, transport or config.load()["rtsp_transport"])
    cv2.putText(vis, txt, (20, 50), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0, 255, 255), 3)
    cv2.putText(vis, "%.2f s" % (time.time() - t0), (20, 110), cv2.FONT_HERSHEY_SIMPLEX, 1.5, (0, 255, 0), 3)
    k = 640.0 / w
    cv2.imshow("camera test", cv2.resize(vis, None, fx=k, fy=k))
    if cv2.waitKey(1) & 0xFF == ord("q"):
        break
cam.stop()
cv2.destroyAllWindows()
