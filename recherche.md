
| Ce que le prof demande de voir      | Fichier à ouvrir          | Mot-clé (`Ctrl+F`) ou ligne                            |
| ----------------------------------- | -------------------------- | --------------------------------------------------------- |
| Ouverture webcam & repli souris     | web/js/camera.js           | `getUserMedia` (ligne 69)                               |
| Landmark 8 & pincement L4–L8       | web/js/detection_ml.js     | `tipX = pixelLms[8]` / `pinchRatio` (lignes 215, 296) |
| Filtre 1-Euro                       | web/js/detection_ml.js     | `class OneEuroFilter` (ligne 28)                        |
| Détection couleur RGB → HSV       | web/js/detection_marker.js | `rgbToHsv` (ligne 14)                                   |
| Zone morte & Gauss-Jordan DLT       | web/js/core_logic.js       | `compute_homography_dlt` (66), `apply_deadzone` (128) |
| Validation calibration              | web/js/calibration.js      | `validate(` (ligne 91)                                  |
| Miroir, marge 8 %, aimantation      | web/js/interaction.js      | `cameraToViewport` (12), `findMagneticTarget` (89)    |
| Télécommande Next/Prev & debounce | web/js/remote.js           | `processKeyEvent` (ligne 27)                            |
| Boucle principale Web (`loop`)    | visionBridge.ts            | `private loop` (ligne 226)                              |
| Dessin du curseur rouge/vert        | HandCursor.tsx             | `visionBridge.subscribe` (ligne 22)                     |
