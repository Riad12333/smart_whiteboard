# Camera calibration and image-to-board mapping

*Implementation: `calibration/whiteboard_project (4)/`. The files involved are `calibration.py`, `calibrate_intrinsics.py`, the `CalibrationScreen` class in `ui.py`, `main.py` and `config.py`.*

## 1. Goal

The camera sees the board in perspective, and its lens adds some distortion. To show the pointer at the right place on the interface, every camera pixel is converted into a **board coordinate**. Two coordinate systems are used:

- **Image:** camera pixels (u, v), origin at the top-left of the image.
- **Board:** pixels of the projected interface (x, y). The origin is the **top-left corner of the board**, X points right and Y points down. The projected interface covers exactly the board, so board coordinates = millimetres × pixels per millimetre.

The conversion has two levels, as required by the project:

1. **Intrinsic calibration (TP4):** camera matrix K and distortion coefficients, used to correct lens distortion. It is done once per camera.
2. **Board geometry:** a homography H (3 × 3) from the image to the board, estimated from a checkerboard placed at a known position on the board. It is redone whenever the camera or the board moves.

```
camera pixel ──undistortPoints (K, dist)──> undistorted pixel ──H──> board / interface pixel
```

## 2. Level 1: Intrinsic calibration (`calibrate_intrinsics.py`)

This script is the TP4 calibration code adapted to the camera stream. A printed checkerboard (`pattern_printed` = 5 × 7 inner corners, so 6 × 8 squares, with square side `square_mm`) is shown to the camera:

- **SPACE** saves a view, but only if the checkerboard is detected, and at most once every 0.5 s. The user changes the board's position and tilt between views. At least 10 views are recommended and 5 are required. The original TP4 code kept every frame, which produced many nearly identical images and biased the calibration.
- **q** ends the capture.

In each view, the inner corners are found with `cv2.findChessboardCorners` and refined with `cv2.cornerSubPix`. Their 3D positions in the checkerboard plane are known: a grid with spacing `square_mm` and Z = 0. `cv2.calibrateCamera` (Zhang's method) then estimates K and the distortion coefficients. The script prints the RMS and the mean reprojection error, computed with `cv2.projectPoints`. The results are saved to **`calib.npz`**: `mtx`, `dist`, `rvecs`, `tvecs`, and `size` (the image resolution).

**Resolution change.** If the camera stream later runs at a different resolution, `Mapper.ensure_intrinsics` rescales K. fx and cx are multiplied by the width ratio, and fy and cy by the height ratio.

**At run time,** only the pointer point is undistorted, not the whole image: `cv2.undistortPoints(pt, K, dist, P=K)`. The cost per frame is negligible. If `calib.npz` is missing, the application warns "lens distortion ignored" and uses the raw pixels.

## 3. Level 2: Board homography (`calibration.py`)

### 3.1 Model

The board is a plane, so the image plane and the board plane are related by a **homography**: a 3 × 3 matrix H defined up to scale, with 8 degrees of freedom.

```
[s·x]       [u]            x = (h11 u + h12 v + h13) / (h31 u + h32 v + h33)
[s·y] = H · [v]     ⇒      y = (h21 u + h22 v + h23) / (h31 u + h32 v + h33)
[ s ]       [1]
```

`apply_h` implements this: points are converted to homogeneous coordinates, multiplied by Hᵀ, then divided by the third coordinate w.

### 3.2 Estimation: normalized DLT (own NumPy implementation)

Each correspondence (u, v) → (x, y) gives two linear equations in the 9 entries h of H:

```
[ -u  -v  -1   0   0   0   x·u  x·v  x ] · h = 0
[  0   0   0  -u  -v  -1   y·u  y·v  y ]
```

With N ≥ 4 pairs, this gives a 2N × 9 system **A h = 0**. The solution is the last row of Vᵀ from the SVD of A (`np.linalg.svd`). That is the least-squares solution when there are more than 4 points.

**Hartley normalization** (`_normalize`): raw pixel coordinates make A badly conditioned. Before building A, each point set is moved so that its centroid is at the origin, then scaled so that its mean distance to the origin is √2 (matrices T_src and T_dst). After solving:

```
H = T_dst⁻¹ · H_n · T_src ,   then H ← H / h33
```

No `cv2.findHomography` or `cv2.warpPerspective` is used.

### 3.3 Getting the correspondences: checkerboard with a known position

The mode is set by `calib_mode` in `config.json`.

**a) `"printed"` mode (default): one printed checkerboard placed in each of the 4 corners**

The user places **the same printed checkerboard** successively in the top-left, top-right, bottom-right and bottom-left corners of the board. It keeps **the same orientation** each time: it is moved, never rotated. Its outer edge sits on the board corner, possibly offset by `corner_margin_mm`.

- *Board reference points:* the checkerboard measures (cols+1)·s × (rows+1)·s mm, where s = `square_mm` (`footprint_mm`). Its top-left corner in the board frame is (`corner_origin_mm`):
  - x0 = m for the TL and BL corners, and board_width − m − width for TR and BR;
  - y0 = m for TL and TR, and board_height − m − height for BR and BL.

  The inner corner (i, j) is at (x0 + (i+1)·s, y0 + (j+1)·s) mm. It is converted to interface pixels by multiplying by (W / board_width_mm, H / board_height_mm) (`corner_reference_points`).
- *Image points:* see section 3.4. With a 5 × 7 pattern, each placement gives 35 corners, so **140 correspondences** in total.
- H is estimated from all 140 pairs (`compute_corner_homography`).

**b) `"projected"` mode (variant): checkerboard displayed by the projector**

The interface draws a 9 × 6 checkerboard (`checkerboard_image`). It is centred, fills 84% of the screen and has a white margin around it (`layout`). The board position of each inner corner is known exactly, because the software draws it (`reference_points`). This gives **54 correspondences** (`compute_board_homography`).

### 3.4 Detecting the checkerboard in the image

`detect_checkerboard`:

1. The image is reduced to at most 960 px wide. `cv2.findChessboardCorners` runs on it with `ADAPTIVE_THRESH + NORMALIZE_IMAGE + FAST_CHECK`. FAST_CHECK quickly rejects images that contain no checkerboard; on 1080p, a full search could block for several seconds.
2. The corners are scaled back to full resolution, then refined with `cv2.cornerSubPix` (11 × 11 window, 30 iterations, ε = 0.001).

`AsyncDetector` runs this detection in a **separate thread**. OpenCV releases the Python GIL while it computes, so the interface never freezes.

`orient_corners`: the checkerboard is symmetric under a 180° rotation, so the corner order is ambiguous. The list is reversed if the first corner is not the top-left one, that is, if the first corner has a larger u + v than the last one.

**Robustness:** `calib_frames` detections (8 by default) are collected for each placement and combined with the **median**, which rejects outlier frames. The median points are then undistorted with K before H is estimated.

### 3.5 Calibration procedure on screen (`CalibrationScreen`)

The user opens **Settings > Calibrate (checkerboard)**, or presses the `c` key. A camera preview opens automatically and shows the detected corners.

*Printed mode*, for each of the 4 steps:

1. The interface shows a white background and a **dashed red frame** where the checkerboard should be placed, with the instruction "Step k/4: place the checkerboard in the … corner". It also shows live status: "Checkerboard detected – press NEXT" or "not detected yet".
2. The user presses **NEXT** on the remote (left click) or SPACE. Capture starts after a **1.2 s delay**, so the user has time to move their hand out of view. Any detection from a frame taken before that delay is ignored.
3. The 8 detections are collected, then the median is stored and the screen moves to the next corner. If the checkerboard is lost for more than 15 s, the screen returns to waiting with "Checkerboard LOST – check position / lighting".
4. After the 4th corner, H is computed, validated and saved.

*Projected mode:* the checkerboard is displayed, detection starts after **1.5 s** to let the projected image settle, and the 8 detections are collected automatically. If nothing is found within 40 s, the calibration fails with a message.

PREVIOUS (right click) or Esc cancels at any time.

## 4. Validation

Two errors are computed, in interface pixels:

1. **Reprojection error** (`mean`, `max`): ‖H(pᵢ) − qᵢ‖ over all correspondences used for the fit. It reflects detection noise and how well the plane model fits. It is optimistic, because these points were used to estimate H.
2. **Independent check** (`mean4`):
   - **Printed mode, leave-one-corner-out:** for each corner k, H_k is estimated from the 3 other placements and tested on the 35 points of placement k. The mean over the 4 corners is reported. It measures how well H **extrapolates** to a region it was not fitted on, which is the accuracy that actually matters for the pointer.
   - **Projected mode:** H₄ is estimated from the 4 **extreme** corners of the checkerboard only and tested on all 54 corners.

The result screen shows "Calibration OK" if the mean error is below 4 px and "POOR – repeat" otherwise, together with the mean, the maximum and the leave-one-out error. Visual check: the camera preview draws the 4 interface corners projected into the image with H⁻¹ (`ui_corners_in_image`, yellow outline). That outline must match the edges of the board.

**Measured results** (fill in with real measurements):

| Setup (camera, resolution, distance) | Mode | Points | Mean (px) | Max (px) | Leave-one-out / 4-corner check (px) |
|---|---|---|---|---|---|
| Phone (IP Camera Lite, 640×480, 27.8 FPS) filming a PC screen, no intrinsics, run 1 | projected | 54 | 0.66 | 1.42 | 0.75 |
| Same setup, run 2 | projected | 54 | 1.14 | 3.66 | 2.07 |
| Same setup, run 3 | projected | 54 | 0.56 | 1.33 | 0.84 |
| TO FILL | printed | 140 | | | |

Over the 3 automatic (projected) runs, the mean reprojection error stayed between 0.56 and 1.14 px and the
independent 4-corner check between 0.75 and 2.07 px (interface of 1280 × 720 px). Run 2 was clearly worse
than runs 1 and 3, which shows the sensitivity of the method to the set-up conditions (size of the
checkerboard in the image, camera position, screen glare). Lens distortion was not corrected in these runs
(`calib.npz` not yet produced).

## 5. Storage and use at run time (`Mapper`)

- `homography.npz` stores **H**, the interface size it was computed for (`size`) and the mean error (`err`). It is reloaded at start-up. If it is missing, the application shows "Not calibrated: Settings > Calibrate".
- **Window resize:** H maps the image to interface pixels, so if the window size changes from (W₀, H₀) to (W, H), H is rescaled instead of recalibrated: H ← diag(W/W₀, H/H₀, 1) · H₀ (`set_ui_size`). H⁻¹ is recomputed at the same time.
- **For each frame:** the detector returns the marker position in the image. `img_to_ui(pt) = apply_h(H, undistort(pt))` gives its position on the interface, where the pointer (red ring and dot) is drawn. The status bar shows "calibrated" or "NOT calibrated".

## 6. Settings (`config.json`, no code change needed)

| Key | Default | Meaning |
|---|---|---|
| `calib_mode` | `"printed"` | `"printed"` (4 corners) or `"projected"` |
| `pattern_printed` | `[5, 7]` | inner corners (columns, rows) of the printed checkerboard (as in TP4) |
| `pattern_projected` | `[9, 6]` | inner corners of the projected checkerboard |
| `square_mm` | `30.0` | **measure:** side of one printed square (mm) |
| `board_size_mm` | `[1200, 900]` | **measure:** board width × height (mm) |
| `corner_margin_mm` | `0.0` | distance between the checkerboard edge and the board edge |
| `calib_frames` | `8` | detections combined with the median, per corner |
| `intrinsics_file` | `calib.npz` | output of `calibrate_intrinsics.py` |
| `homography_file` | `homography.npz` | output of the board calibration |

## 7. OpenCV functions used and justification

| Function | Justification |
|---|---|
| `findChessboardCorners`, `cornerSubPix` | Robust, sub-pixel checkerboard corner detection. |
| `calibrateCamera`, `projectPoints` | Intrinsic calibration (Zhang's method, TP4) and its reprojection error. |
| `undistortPoints` | Inverts the non-linear distortion model for the pointer point. |
| `resize`, `cvtColor` | Reduced image for fast detection; conversion to grey levels. |
| `drawChessboardCorners`, `polylines`, `drawMarker` | Debug overlays in the camera preview. |

The homography estimation (normalized DLT and SVD), the projection of points, the validation errors, the reference-point geometry and the rescaling of H when the window size changes are implemented with NumPy.

## 8. Limitations

- **Flat board assumed:** a homography is only exact for a plane. A warped board or a curved screen adds error.
- **Fixed camera:** if the camera or the board moves, the calibration must be redone.
- **Physical measurements:** an error in `square_mm`, `board_size_mm` or in how the checkerboard is placed against the corners shifts the reference points. The leave-one-corner-out error is designed to reveal this.
- **Orientation:** the checkerboard must keep the same orientation in all 4 corners, and the camera must not be mirrored or upside down, because `orient_corners` assumes the first corner is at the top-left.
- **Parallax:** H maps the board plane. A marker held a few centimetres in front of the board appears slightly offset, and more so when the camera views the board at a steep angle.
- **Detection conditions:** glare, low contrast, a partly hidden checkerboard or a hand in the image can prevent detection. This is handled by the 1.2 s delay, the median over 8 frames and the 15 s / 40 s timeouts.
