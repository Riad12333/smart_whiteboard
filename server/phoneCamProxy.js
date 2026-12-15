// Phone camera proxy: serves the phone's MJPEG stream (e.g. "IP Camera" app on iOS) at /phonecam
// on OUR origin. Two reasons it cannot be read directly by the page:
//  - browsers do not send "user:pass@" credentials for images embedded in a page;
//  - pixels of a cross-origin image cannot be read from a canvas (detection needs them).
// The stream URL (with its login) is read from web/config/settings.json > camera.phone_stream_url
// at each request, so changing the phone address only needs a page reload.
import http from "node:http";
import fs from "node:fs";

/** camera.phone_stream_url from the settings file ("" when not set or unreadable). */
export function readPhoneStreamUrl(settingsPath) {
  try {
    const cfg = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    return String(cfg?.camera?.phone_stream_url || "").trim();
  } catch {
    return "";
  }
}

/** Pipe the phone stream to `res`, adding the Basic auth header from the URL credentials. */
export function proxyPhoneCamera(req, res, settingsPath) {
  const raw = readPhoneStreamUrl(settingsPath);
  if (!raw) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("camera.phone_stream_url is not set in web/config/settings.json");
    return;
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("camera.phone_stream_url is not a valid URL");
    return;
  }
  if (url.protocol !== "http:") {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Only http:// MJPEG streams are supported");
    return;
  }

  const headers = {};
  if (url.username) {
    const user = decodeURIComponent(url.username);
    const pass = decodeURIComponent(url.password);
    headers.Authorization = "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
  }

  const upstream = http.get(
    { hostname: url.hostname, port: url.port || 80, path: url.pathname + url.search, headers, timeout: 5000 },
    (up) => {
      res.writeHead(up.statusCode || 502, {
        "Content-Type": up.headers["content-type"] || "application/octet-stream",
        "Cache-Control": "no-cache, no-store",
        Connection: "close",
      });
      up.pipe(res);
    }
  );
  // The stream sends frames continuously: 5 s without data means the phone stopped.
  upstream.on("timeout", () => upstream.destroy(new Error("no data from the phone for 5 s")));
  upstream.on("error", (err) => {
    if (!res.headersSent) res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(`Phone camera unreachable: ${err.message}`);
  });
  // Page closed or camera stopped: stop pulling the stream from the phone.
  res.on("close", () => upstream.destroy());
}
