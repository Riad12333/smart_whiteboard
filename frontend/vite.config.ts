import fs from "node:fs";
import path from "node:path";
import { defineConfig, Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const MIME_TYPES: Record<string, string> = {
  ".wasm": "application/wasm",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".task": "application/octet-stream",
};

function serveFrozenVisionAssets(): Plugin {
  const roots: Record<string, string> = {
    "/models/": path.resolve(__dirname, "../web/models"),
    "/config/": path.resolve(__dirname, "../web/config"),
  };

  return {
    name: "serve-frozen-vision-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const urlPath = (req.url || "").split("?")[0];
        for (const [prefix, dir] of Object.entries(roots)) {
          if (urlPath.startsWith(prefix)) {
            const rel = urlPath.slice(prefix.length).replace(/\.\./g, "");
            const filePath = path.join(dir, rel);
            if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
              const ext = path.extname(filePath).toLowerCase();
              res.setHeader("Content-Type", MIME_TYPES[ext] || "application/octet-stream");
              fs.createReadStream(filePath).pipe(res);
              return;
            }
          }
        }
        next();
      });
    },
    async load(id) {
      const cleanId = id.split("?")[0];
      if (cleanId.endsWith("vision_bundle.mjs")) {
        const raw = await fs.promises.readFile(cleanId, "utf-8");
        return raw
          .replace(/\/\/#\s*sourceMappingURL=.*$/gm, "")
          .replace(/\bimport\(/g, "import(/* @vite-ignore */ ");
      }
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), serveFrozenVisionAssets()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@vision": path.resolve(__dirname, "../web/js"),
    },
  },
  server: {
    port: 5173,
    fs: {
      allow: [path.resolve(__dirname, "..")],
    },
    proxy: {
      // Live class: forward the WebSocket to the local classroom server (server/index.js).
      "/live": { target: "ws://localhost:8080", ws: true },
      "/api/pollinations": {
        target: "https://text.pollinations.ai",
        changeOrigin: true,
        secure: false,
        rewrite: (p) => p.replace(/^\/api\/pollinations/, ""),
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq) => {
            proxyReq.removeHeader("origin");
            proxyReq.removeHeader("referer");
          });
        },
      },
    },
  },
  build: {
    outDir: "../web/app",
    emptyOutDir: true,
    chunkSizeWarningLimit: 2500,
  },
});
