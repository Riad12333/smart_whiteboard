# Phase 0 — Audit Technique et Plan de Protection (SMART CLASSROOM)

> **Date :** 2 décembre 2026  
> **Branche de travail :** `ui-smart-classroom`  
> **Tag de référence (Vision Baseline) :** `vision-baseline` sur le commit `428b5d7`  
> **Règle absolue :** Aucune modification du moteur Computer Vision (Python ou JS) ni de l'interface Web legacy (`web/index.html`).

---

## 1. Carte des Fichiers du Dépôt

### A. Fichiers Computer Vision Gelés (Intouchables)
- **Web (JS / Config / Modèles / Tests) :**
  - `web/js/camera.js` (`WebCamera`)
  - `web/js/detection_ml.js` (`WebHandMLDetector`, `OneEuroFilter`, `verifyPointingPosture`)
  - `web/js/detection_marker.js` (`WebMarkerDetector`, `rgbToHsv`)
  - `web/js/calibration.js` (`BoardCalibrator`)
  - `web/js/mapping.js` (`CoordinateMapper`)
  - `web/js/remote.js` (`RemoteHandler`)
  - `web/js/core_logic.js` (`compute_homography_dlt`, `transform_point_homography`, `apply_deadzone`, `bresenham_line`, `create_stroke`, `add_point_to_stroke`, `undo_stroke`, `redo_stroke`)
  - `web/js/settings.js` (`loadSettings`, `getSettings`, `DEFAULT_SETTINGS`)
  - `web/js/interaction.js` (`InteractionManager`, `hitTest`, `findMagneticTarget`, `resolveHandPointer`, `cameraToViewport`, `viewportToCanvas`)
  - `web/config/settings.json`
  - `web/models/` (`hand_landmarker.task`, `wasm/vision_wasm_internal.*`)
  - `web/tests/` (`test_core_logic.test.mjs`, `test_detection.test.mjs`, `test_interaction.test.mjs`, `test_remote.test.mjs`)
- **Python (Application notée du cours) :**
  - `main.py`, `modules/**`, `config/**`, `tools/**`, `tests/**`, `assets/models/**`

### B. Fichiers Legacy Web (Version de secours à conserver intacte)
- `web/index.html`
- `web/js/main.js`
- `web/js/interface.js`
- `web/js/drawing.js`
- `web/css/style.css`

### C. Zones Autorisées pour SMART CLASSROOM
- `frontend/` : Nouveau projet Vite + React + TypeScript + Tailwind CSS + shadcn/ui + Lucide Icons + Konva.js + PDF.js.
- `web/app/` : Sortie de build statique publiable sur `gh-pages` (accessible sous `/app/`).
- `docs/`, `scripts/`, `.github/`.

---

## 2. Séquence Exacte d'Orchestration (`web/js/main.js`)

### A. Initialisation (`WebWhiteboardApplication.init()`)
1. `loadSettings("config/settings.json")` $\rightarrow$ charge les paramètres dans `settings.js`.
2. `new WebCamera()` $\rightarrow$ crée un `<video autoplay muted playsinline>` masqué dans `document.body`.
3. `new BoardCalibrator(boardWidth, boardHeight)` $\rightarrow$ restaure `localStorage` ou calcule la matrice DLT par défaut (`DEFAULT_CAMERA_CORNERS`).
4. `new CoordinateMapper(calibrator)` $\rightarrow$ prépare `mapPoint(x, y)` et `mapPointer(ptr)`.
5. `new WebHandMLDetector()` $\rightarrow$ `mlDetector.init("./models/wasm", "./models/hand_landmarker.task")` (GPU avec repli CPU automatique).
6. `new WebMarkerDetector(4)` $\rightarrow$ détecteur HSV sur image décimée ($\div 4$).
7. `new RemoteHandler(debounceSec)` $\rightarrow$ écoute `window.addEventListener("keydown", ...)` avec `processKeyEvent(e)` et `addListener(cb)`.
8. `new InteractionManager(canvas, ui, drawing, magnetRadius, dwellMs)` $\rightarrow$ gère `hitTest`, magnétisme (`75 px`), dwell (`900 ms`) et pincement.
9. `camera.open(frameWidth, frameHeight)` $\rightarrow$ tente `getUserMedia`; si refusé ou hors HTTPS/localhost, bascule en mode `MOUSE`.
10. Lance `requestAnimationFrame(renderLoop)`.

### B. Boucle Temps Réel (`renderLoop(now)`)
1. **Acquisition & Détection** (si `camera.hasCamera` et mode `HAND_ML` ou `MARKER`) :
   - `HAND_ML` : `rawPtr = mlDetector.detect(camera.video, now)` $\rightarrow$ retourne `{ detected, x, y, raw_x, raw_y, area, score, pointing, pinching, box, landmarks, inference_time_ms }`.
   - `MARKER` : `rawPtr = markerDetector.detect(camera.video)` $\rightarrow$ même format sans `landmarks`.
2. **Projection Fenêtre Globale** :
   - `cameraToViewport(rawPtr.x, rawPtr.y, camW, camH, innerWidth, innerHeight, mirror, edgeMarginPct)` $\rightarrow$ `[rawClientX, rawClientY]`.
3. **Hit-Test, Magnétisme, Dwell & Pincement** :
   - `resolveHandPointer(rawClientX, rawClientY, { magnetRadiusPx: 75 })` via `hitTest(x, y)` (`document.elementFromPoint`) et `findMagneticTarget(...)`.
   - Applique/retire la classe `.hand-hover` sur la cible survolée.
   - Met à jour le timer Dwell (`900 ms` $\rightarrow$ `.click()`).
   - Met à jour l'état Pinch (`L4` pouce + `L8` index : ratio `< 0.46` engage, `< 0.58` maintient).
   - `viewportToCanvas(clientX, clientY, canvasRect, width, height)` $\rightarrow$ `{ insideCanvas, u, v }`.
4. **Rendu Curseur Global (`#hand-cursor`)** :
   - Canvas `position: fixed; inset: 0; pointer-events: none; z-index: 9999`.
   - Dessine le point central (bleu si stylo posé/pincement, rouge sinon), l'anneau (violet si aimanté, vert sinon) et l'arc de progression de dwell.
5. **Télécommande (`RemoteHandler`)** :
   - `LEFT_CLICK` (Next : `PageDown`, `ArrowRight`, `n`, `d`, `Space`) : si cible survolée $\rightarrow$ `target.click()`, sinon si sur canvas $\rightarrow$ bascule stylo posé/levé.
   - `RIGHT_CLICK` (Previous : `PageUp`, `ArrowLeft`, `p`, `g`, `Backspace`) : lève le stylo / annule (Undo) / retour accueil.

---

## 3. Signatures des Constructeurs & Contrat d'Intégration (`visionBridge.ts`)

| Classe / Fonction (`web/js/`) | Signature | Rôle dans `SMART CLASSROOM` |
| :--- | :--- | :--- |
| `WebCamera` | `new WebCamera()` / `open(w, h)` / `stop()` | Flux vidéo local `getUserMedia` + FPS |
| `WebHandMLDetector` | `new WebHandMLDetector()` / `init(wasm, model)` / `detect(video, ts)` | Détection 21 landmarks, 1€ filter, pinch |
| `WebMarkerDetector` | `new WebMarkerDetector(downscale = 4)` / `detect(video)` | Détection marqueur vert HSV |
| `BoardCalibrator` | `new BoardCalibrator(bw, bh)` / `calibrate(src, dst)` / `validate(pairs)` | Homographie DLT 8×8 + `localStorage` |
| `CoordinateMapper` | `new CoordinateMapper(calibrator)` / `mapPoint(x, y)` / `mapPointer(ptr)` | Projection caméra $\rightarrow$ tableau |
| `RemoteHandler` | `new RemoteHandler(debounceSec = 0.25)` / `processKeyEvent(e)` / `addListener(cb)` | Événements `LEFT_CLICK` / `RIGHT_CLICK` |
| `interaction.js` | `cameraToViewport`, `viewportToCanvas`, `hitTest`, `findMagneticTarget`, `resolveHandPointer` | Curseur global, magnétisme 75 px |

### Contrat HTML/CSS obligatoire pour la nouvelle UI React
- Tout bouton/contrôle activable à la main **doit** être un élément natif portant `data-hand-target` et/ou `data-action="..."`.
- En mode Projection (par défaut dans le Studio) : cibles $\ge 56 \times 56\text{ px}$, espacement $\ge 12\text{ px}$, classe `.hand-mode` sur `<html>` / `<body>`.
- Calque curseur global `#hand-cursor` (`position: fixed`, `pointer-events: none`, `z-index: 9999`) au-dessus de toute l'UI.
- Survol : classe `.hand-hover` gérée sur la cible active.

---

## 4. Réglages Exposés (`web/config/settings.json` & `web/js/settings.js`)

- `camera`: `frame_width` (640), `frame_height` (480), `fps_target` (60), `mirror` (true), `edge_margin_pct` (0.08).
- `board`: `board_width` (1280), `board_height` (720).
- `interaction`: `snap_radius` (75.0), `magnet_radius_px` (75.0), `dwell_click_ms` (900).
- `detection_ml`: `palm_score_thresh` (0.6), `hand_score_thresh` (0.7), `require_pointing` (false), `board_margin` (30.0), `filter_type` ("ONE_EURO"), `one_euro_min_cutoff` (1.0), `one_euro_beta` (0.007), `one_euro_d_cutoff` (1.0).
- `detection_marker`: `marker_h_min/max` (35..85), `marker_s_min/max` (80..255), `marker_v_min/max` (60..255).
- `stabilization`: `smoothing_alpha` (0.35), `deadzone_radius` (3.5), `max_lost_frames` (5).
- `remote`: `debounce_sec` (0.25), `next_keys`, `prev_keys`.

---

## 5. État de Référence Vérifié (Phase 0)

- `git tag vision-baseline 428b5d7` : créé.
- `bash scripts/guard-vision.sh` : **`GUARD OK`**.
- `node --test web/tests/*.test.mjs` : **16/16 tests passés**.
- Serveur local `http://localhost:8000` (legacy `web/index.html`) : démarré en local. Capture navigateur non prise automatiquement (Chrome remote debugging / Playwright non encore configurés sur la machine) — à capturer dans `docs/baseline/` dès que Playwright ou Chrome DevTools est activé.
