/**
 * Phone camera source (MJPEG stream from a phone app, proxied by our server at /phonecam).
 * Same interface as WebCamera (web/js/camera.js): video, hasCamera, statusMessage, open(), stop().
 *
 * How: the MJPEG stream is shown in a hidden <img> (browsers decode MJPEG natively); every
 * 1/fps second the current image is drawn into a canvas, and canvas.captureStream() turns the
 * canvas into a normal MediaStream played by a <video>. Detection, calibration and previews
 * therefore read a regular HTMLVideoElement, exactly as with the laptop webcam.
 */
export class PhoneCamera {
  video: HTMLVideoElement;
  stream: MediaStream | null = null;
  hasCamera = false;
  statusMessage = "Non initialisé";
  errorReason: string | null = null;
  fps = 0;

  private img: HTMLImageElement | null = null;
  private canvas: HTMLCanvasElement = document.createElement("canvas");
  private timer: number | null = null;

  constructor(private src = "/phonecam", private targetFps = 30) {
    this.video = document.createElement("video");
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.autoplay = true;
  }

  async open(targetWidth = 640, _targetHeight = 480): Promise<{ success: boolean; mode: string; message: string }> {
    this.stop();
    try {
      // Hidden image receiving the MJPEG stream. It is kept in the DOM (1 px, invisible):
      // some browsers stop updating a detached multipart image.
      const img = document.createElement("img");
      img.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none;";
      img.src = `${this.src}?t=${Date.now()}`;      // no cache: always a fresh stream
      document.body.appendChild(img);
      this.img = img;

      // Wait for the first frame (naturalWidth > 0), at most 8 s.
      await new Promise<void>((resolve, reject) => {
        const t0 = performance.now();
        const check = () => {
          if (img.naturalWidth > 0) return resolve();
          if (performance.now() - t0 > 8000) return reject(new Error("aucune image reçue en 8 s"));
          setTimeout(check, 100);
        };
        img.onerror = () => reject(new Error("flux inaccessible (vérifiez l'URL et que l'app du téléphone tourne)"));
        check();
      });

      // Canvas at the target width (same as the webcam: 640 by default), aspect ratio kept.
      const scale = Math.min(1, targetWidth / img.naturalWidth);
      this.canvas.width = Math.round(img.naturalWidth * scale);
      this.canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = this.canvas.getContext("2d");
      if (!ctx) throw new Error("canvas 2D indisponible");
      const draw = () => ctx.drawImage(img, 0, 0, this.canvas.width, this.canvas.height);
      draw();
      this.timer = window.setInterval(draw, 1000 / this.targetFps);

      // Canvas -> MediaStream -> <video>
      this.stream = this.canvas.captureStream(this.targetFps);
      this.video.srcObject = this.stream;
      await this.video.play();
      await new Promise<void>((resolve) => {
        if (this.video.readyState >= 2) return resolve();
        this.video.onloadeddata = () => resolve();
      });

      this.hasCamera = true;
      this.errorReason = null;
      this.statusMessage = `Caméra téléphone active (${this.canvas.width}x${this.canvas.height})`;
      return { success: true, mode: "CAMERA", message: this.statusMessage };
    } catch (err) {
      this.stop();
      this.errorReason = "PHONE_STREAM";
      this.statusMessage = `Caméra téléphone : ${(err as Error).message}. Mode SOURIS activé.`;
      return { success: false, mode: "MOUSE", message: this.statusMessage };
    }
  }

  stop() {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    if (this.img) {
      this.img.src = "";                         // closes the HTTP stream (proxy stops pulling)
      this.img.remove();
      this.img = null;
    }
    this.hasCamera = false;
    this.statusMessage = "Caméra arrêtée.";
  }
}
