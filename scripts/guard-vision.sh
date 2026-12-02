#!/usr/bin/env bash
# Vérifie qu'aucun fichier du moteur Computer Vision n'a changé depuis l'état de référence.
# Référence : tag git "vision-baseline" (à créer en Phase 0 sur le commit actuel : git tag vision-baseline 428b5d7).
set -u
BASE="${VISION_BASELINE:-vision-baseline}"
PROTECTED=(
  web/js/camera.js web/js/detection_ml.js web/js/detection_marker.js web/js/calibration.js
  web/js/mapping.js web/js/remote.js web/js/core_logic.js web/js/settings.js web/js/interaction.js
  web/config web/models web/tests
  web/index.html web/js/main.js web/js/interface.js web/js/drawing.js web/css
  main.py modules config tools tests assets/models
)
if ! git rev-parse --verify "$BASE" >/dev/null 2>&1; then
  echo "GUARD FAIL: tag/commit de référence '$BASE' introuvable (git tag vision-baseline 428b5d7)"; exit 2
fi
CHANGED=$(git diff --name-only "$BASE" -- "${PROTECTED[@]}"; git diff --name-only --cached -- "${PROTECTED[@]}"; git ls-files --others --exclude-standard -- "${PROTECTED[@]}")
CHANGED=$(echo "$CHANGED" | sort -u | sed '/^$/d')
if [ -n "$CHANGED" ]; then
  echo "GUARD FAIL: fichiers protégés modifiés :"; echo "$CHANGED"; exit 1
fi
echo "GUARD OK"
