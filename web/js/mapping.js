/**
 * Rôle : Projection des coordonnées caméra (x, y) vers le repère tableau (u, v).
 * Entrée : Coordonnées caméra ou objet pointeur détecté.
 * Sortie : Coordonnées bornées [0, boardWidth] x [0, boardHeight] et objet pointeur enrichi.
 * Étapes : Vérifier calibration -> appliquer homographie H (ou repli linéaire) -> borner.
 */

import { transform_point_homography } from "./core_logic.js";
import { BoardCalibrator } from "./calibration.js";
import { getSettings } from "./settings.js";

export class CoordinateMapper {
  /**
   * @param {BoardCalibrator} [calibrator]
   */
  constructor(calibrator = null) {
    this.calibrator = calibrator || new BoardCalibrator();
  }

  get isCalibrated() {
    return this.calibrator && this.calibrator.isCalibrated && this.calibrator.H !== null;
  }

  /**
   * Projette un point caméra (x, y) en coordonnées tableau (u, v), bornées au canevas.
   * @param {number} x
   * @param {number} y
   * @returns {[number, number]} [u, v]
   */
  mapPoint(x, y) {
    const settings = getSettings();
    const bw = this.calibrator.boardWidth || settings.board.board_width;
    const bh = this.calibrator.boardHeight || settings.board.board_height;

    if (this.isCalibrated) {
      return transform_point_homography(x, y, this.calibrator.H, [bw, bh]);
    }

    // Repli linéaire si non calibré (ignore la distorsion perspective)
    const fw = settings.camera.frame_width || 640;
    const fh = settings.camera.frame_height || 480;

    let u = (x / fw) * bw;
    let v = (y / fh) * bh;

    u = Math.max(0.0, Math.min(bw, u));
    v = Math.max(0.0, Math.min(bh, v));

    return [u, v];
  }

  /**
   * Enrichit le dictionnaire pointeur avec les coordonnées tableau 'u' et 'v'.
   * @param {Object} pointerData
   * @returns {Object} Objet pointeur enrichi
   */
  mapPointer(pointerData) {
    const result = { ...pointerData };

    if (!pointerData || !pointerData.detected) {
      result.u = 0.0;
      result.v = 0.0;
      return result;
    }

    const [u, v] = this.mapPoint(Number(pointerData.x), Number(pointerData.y));
    result.u = Math.round(u * 100) / 100;
    result.v = Math.round(v * 100) / 100;

    return result;
  }
}
