/**
 * Rôle : Calibration géométrique caméra-tableau (DLT 8x8), validation et persistance localStorage.
 * Entrée : 4 coins cliqués dans l'image caméra (HG, HD, BD, BG) et dimensions du tableau.
 * Sortie : Matrice d'homographie 3x3 H et erreurs de reprojection (px).
 * Étapes : Saisie des 4 coins -> solveur DLT -> validation sur points témoins -> localStorage.
 */

import { compute_homography_dlt, transform_point_homography } from "./core_logic.js";
import { getSettings } from "./settings.js";

export const LOCAL_STORAGE_KEY = "smart_whiteboard_calibration_data";

export class BoardCalibrator {
  constructor(boardWidth = 1280, boardHeight = 720) {
    const settings = getSettings();
    this.boardWidth = boardWidth || settings.board.board_width;
    this.boardHeight = boardHeight || settings.board.board_height;
    //Les 4 paires de coins
    this.srcCorners = settings.calibration.default_camera_corners.map(pt => [...pt]);
    this.dstCorners = [
      [0.0, 0.0],  // Coin supérieur gauche du tableau
      [Number(this.boardWidth), 0.0],  // Coin supérieur droit du tableau
      [Number(this.boardWidth), Number(this.boardHeight)],  // Coin inférieur droit du tableau
      [0.0, Number(this.boardHeight)]   // Coin inférieur gauche du tableau
    ];

    this.H = null;
    this.isCalibrated = false;
    this.lastMetrics = {
      meanValidationErrorPx: 0.0,
      validationPointsCount: 0,
      timestamp: null
    };

    // Tente de restaurer la calibration précédente depuis localStorage
    this.loadFromLocalStorage();

    if (!this.H) {
      this.computeDefaultHomography();
    }
  }

  /**
   * Calcule l'homographie initiale avec les coins caméra par défaut.
   */
  computeDefaultHomography() {
    try {
      this.H = compute_homography_dlt(this.srcCorners, this.dstCorners);
      this.isCalibrated = true;
    } catch (err) {
      console.warn("[BoardCalibrator] Default homography computation failed:", err.message);
      this.H = null;
      this.isCalibrated = false;
    }
  }

  /**
   * Calibre la matrice H à partir de 4 coins caméra fournis.
   * @param {number[][]} srcCorners - Tableau 4 x 2 des coordonnées pixels caméra
   * @param {number[][]} [dstCorners] - Tableau 4 x 2 des coordonnées cibles du tableau
   * @returns {boolean} Succès de la calibration
   */
  calibrate(srcCorners, dstCorners = null) {
    if (!srcCorners || srcCorners.length !== 4) {
      console.error("[BoardCalibrator] Exactly 4 camera corners are required.");
      return false;
    }

    this.srcCorners = srcCorners.map(pt => [Number(pt[0]), Number(pt[1])]);
    if (dstCorners && dstCorners.length === 4) {
      this.dstCorners = dstCorners.map(pt => [Number(pt[0]), Number(pt[1])]);
    }

    try {
      this.H = compute_homography_dlt(this.srcCorners, this.dstCorners);
      this.isCalibrated = true;
      this.saveToLocalStorage();
      return true;
    } catch (err) {
      console.error("[BoardCalibrator] Calibration failed:", err.message);
      this.isCalibrated = false;
      return false;
    }
  }

  /**
   * Valide l'homographie sur un jeu de paires connues (erreur euclidienne en pixels).
   * @param {Array<{camera: number[], board: number[]}>} validationPairs
   * @returns {{meanErrorPx: number, maxErrorPx: number}}
   */
  validate(validationPairs) {
    if (!this.isCalibrated || !this.H) {
      return { meanErrorPx: Infinity, maxErrorPx: Infinity };
    }

    let totalError = 0.0;
    let maxError = 0.0;

    for (const pair of validationPairs) {
      const [u, v] = transform_point_homography(pair.camera[0], pair.camera[1], this.H);
      const err = Math.hypot(u - pair.board[0], v - pair.board[1]);
      totalError += err;
      if (err > maxError) maxError = err;
    }

    const count = validationPairs.length || 1;
    const meanError = totalError / count;

    this.lastMetrics = {
      meanValidationErrorPx: Math.round(meanError * 100) / 100,
      maxValidationErrorPx: Math.round(maxError * 100) / 100,
      validationPointsCount: count,
      timestamp: Date.now()
    };

    this.saveToLocalStorage();
    return this.lastMetrics;
  }

  /**
   * Sauvegarde la calibration dans localStorage (protégé par try/catch).
   */
  saveToLocalStorage(key = LOCAL_STORAGE_KEY) {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const payload = {
          srcCorners: this.srcCorners,
          dstCorners: this.dstCorners,
          H: this.H,
          lastMetrics: this.lastMetrics,
          boardWidth: this.boardWidth,
          boardHeight: this.boardHeight
        };
        window.localStorage.setItem(key, JSON.stringify(payload));
        console.log("[BoardCalibrator] Calibration saved to localStorage.");
      }
    } catch (err) {
      console.warn("[BoardCalibrator] Could not save to localStorage (private browsing or quota):", err.message);
    }
  }

  /**
   * Charge une calibration sauvegardée depuis localStorage.
   */
  loadFromLocalStorage(key = LOCAL_STORAGE_KEY) {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const raw = window.localStorage.getItem(key);
        if (raw) {
          const data = JSON.parse(raw);
          if (data && data.srcCorners && data.dstCorners && data.H) {
            this.srcCorners = data.srcCorners;
            this.dstCorners = data.dstCorners;
            this.H = data.H;
            this.lastMetrics = data.lastMetrics || this.lastMetrics;
            this.isCalibrated = true;
            console.log("[BoardCalibrator] Restored calibration from localStorage.");
            return true;
          }
        }
      }
    } catch (err) {
      console.warn("[BoardCalibrator] Could not load from localStorage:", err.message);
    }
    return false;
  }

  /**
   * Efface la calibration sauvegardée et restaure les valeurs par défaut.
   */
  reset() {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.removeItem(LOCAL_STORAGE_KEY);
      }
    } catch (err) {
      // Ignored
    }
    const settings = getSettings();
    this.srcCorners = settings.calibration.default_camera_corners.map(pt => [...pt]);
    this.computeDefaultHomography();
  }
}
