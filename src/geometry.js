/**
 * Pure geometry helpers for normalizing webcam coordinates onto the stage
 * and mapping stage coordinates into the circular handpan's local percentage space.
 */

/** Default forgiving hit-radius multiplier relative to each pad's visual circle. */
export const DEFAULT_HIT_RADIUS_SCALE = 1.28;

/**
 * Maps a normalized MediaPipe landmark point ({ x: 0..1, y: 0..1 }) from the raw
 * video frame into stage pixel coordinates, matching CSS `object-fit: cover`
 * and horizontal mirroring (`transform: scaleX(-1)`).
 *
 * @param {{ x: number, y: number }} point
 * @param {{ width: number, height: number }} videoSize
 * @param {{ width: number, height: number }} stageSize
 * @param {boolean} [mirror=true]
 * @returns {{ x: number, y: number, inBounds: boolean }}
 */
export function mapVideoPointToStage(point, videoSize, stageSize, mirror = true) {
  if (
    !videoSize ||
    !stageSize ||
    videoSize.width <= 0 ||
    videoSize.height <= 0 ||
    stageSize.width <= 0 ||
    stageSize.height <= 0
  ) {
    return { x: 0, y: 0, inBounds: false };
  }

  const scale = Math.max(stageSize.width / videoSize.width, stageSize.height / videoSize.height);
  const renderedWidth = videoSize.width * scale;
  const renderedHeight = videoSize.height * scale;
  const offsetX = (stageSize.width - renderedWidth) / 2;
  const offsetY = (stageSize.height - renderedHeight) / 2;

  const normalizedX = mirror ? 1 - point.x : point.x;
  const x = normalizedX * renderedWidth + offsetX;
  const y = point.y * renderedHeight + offsetY;
  const inBounds = x >= 0 && x <= stageSize.width && y >= 0 && y <= stageSize.height;

  return { x, y, inBounds };
}

/**
 * Converts a point in stage pixel space into local percentage coordinates (0..100)
 * relative to the rendered drum container rectangle (whose left/top are relative to stage).
 *
 * @param {number} stageX
 * @param {number} stageY
 * @param {{ left: number, top: number, width: number, height: number }} drumRect
 * @returns {{ localX: number, localY: number }}
 */
export function stagePointToDrumPercent(stageX, stageY, drumRect) {
  if (!drumRect || drumRect.width <= 0 || drumRect.height <= 0) {
    return { localX: -100, localY: -100 };
  }
  const localX = ((stageX - drumRect.left) / drumRect.width) * 100;
  const localY = ((stageY - drumRect.top) / drumRect.height) * 100;
  return { localX, localY };
}

/**
 * Finds the best-matching note index for a point in drum percentage space (0..100).
 * Uses forgiving circular hit areas and deterministic nearest-center selection in overlaps
 * (ties broken strictly by raw Euclidean distance, then lowest note index).
 *
 * @param {number} localX
 * @param {number} localY
 * @param {ReadonlyArray<{ x: number, y: number, size: number }>} notes
 * @param {number} [radiusScale=DEFAULT_HIT_RADIUS_SCALE]
 * @returns {number} Note index, or -1 if outside all pads.
 */
export function findNoteAtDrumPercent(
  localX,
  localY,
  notes,
  radiusScale = DEFAULT_HIT_RADIUS_SCALE,
) {
  let bestIndex = -1;
  let bestDist = Infinity;
  let bestNormalized = Infinity;

  for (let i = 0; i < notes.length; i += 1) {
    const pad = notes[i];
    const radius = (pad.size / 2) * radiusScale;
    const dist = Math.hypot(localX - pad.x, localY - pad.y);
    if (dist <= radius) {
      const normalized = dist / radius;
      const isCloser =
        dist < bestDist - 1e-6 ||
        (Math.abs(dist - bestDist) <= 1e-6 && normalized < bestNormalized - 1e-6);
      if (isCloser) {
        bestDist = dist;
        bestNormalized = normalized;
        bestIndex = i;
      }
    }
  }

  return bestIndex;
}

/**
 * Resolves the active target note with light border hysteresis to prevent
 * edge jitter flickering while immediately releasing the old note during fast rolls.
 *
 * @param {number} localX
 * @param {number} localY
 * @param {ReadonlyArray<{ x: number, y: number, size: number }>} notes
 * @param {{
 *   previousNoteIndex?: number,
 *   lateralSpeedHandLengths?: number,
 *   radiusScale?: number,
 *   exitMarginScale?: number,
 *   switchMarginPct?: number,
 *   fastRollSpeed?: number,
 * }} [options]
 * @returns {number}
 */
export function resolveTargetNoteWithHysteresis(localX, localY, notes, options = {}) {
  const {
    previousNoteIndex = -1,
    lateralSpeedHandLengths = 0,
    radiusScale = DEFAULT_HIT_RADIUS_SCALE,
    exitMarginScale = 1.07,
    switchMarginPct = 1.25,
    fastRollSpeed = 1.6,
  } = options;

  const candidate = findNoteAtDrumPercent(localX, localY, notes, radiusScale);

  // If there was no previous target, or the finger is moving quickly across pads (fast roll),
  // switch immediately with zero stickiness.
  if (
    previousNoteIndex < 0 ||
    previousNoteIndex >= notes.length ||
    lateralSpeedHandLengths >= fastRollSpeed
  ) {
    return candidate;
  }

  if (candidate === previousNoteIndex) {
    return previousNoteIndex;
  }

  const prevPad = notes[previousNoteIndex];
  const prevDist = Math.hypot(localX - prevPad.x, localY - prevPad.y);
  const prevExitRadius = (prevPad.size / 2) * radiusScale * exitMarginScale;

  // Outside all pads: keep previous target only within a tiny outer hysteresis rim
  if (candidate === -1) {
    return prevDist <= prevExitRadius ? previousNoteIndex : -1;
  }

  // Border between two neighboring pads: keep previous only if still inside its exit rim
  // and the new pad is not meaningfully closer yet.
  const nextPad = notes[candidate];
  const nextDist = Math.hypot(localX - nextPad.x, localY - nextPad.y);
  if (prevDist <= prevExitRadius && prevDist - nextDist < switchMarginPct) {
    return previousNoteIndex;
  }

  return candidate;
}
