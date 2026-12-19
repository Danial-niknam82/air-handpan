import {
  DEFAULT_HIT_RADIUS_SCALE,
  mapVideoPointToStage,
  resolveTargetNoteWithHysteresis,
  stagePointToDrumPercent,
} from './geometry.js';

/** MediaPipe fingertip landmark indices: thumb, index, middle, ring, pinky. */
export const FINGERTIP_INDICES = Object.freeze([4, 8, 12, 16, 20]);

/** Maps each fingertip landmark to its base knuckle (MCP) landmark index. */
const FINGER_TO_MCP = Object.freeze({
  4: 2,
  8: 5,
  12: 9,
  16: 13,
  20: 17,
});

/** Palm anchor landmarks (wrist + 4 finger MCP knuckles). */
const PALM_ANCHOR_INDICES = Object.freeze([0, 5, 9, 13, 17]);

/** Primary striking fingers (index/middle) get full responsiveness; thumb/pinky slightly damped. */
const FINGER_THRESHOLD_FACTOR = Object.freeze({
  4: 1.18,
  8: 1.0,
  12: 1.0,
  16: 1.06,
  20: 1.12,
});

/**
 * Maps an intuitive 0..100 sensitivity value (higher = lighter taps trigger)
 * into hand-size-normalized kinematic thresholds (units: hand-lengths & hand-lengths/sec).
 *
 * @param {number} sensitivity 0..100
 */
export function sensitivityToParams(sensitivity) {
  const clamped = Math.max(0, Math.min(100, Number(sensitivity) || 0));
  const t = clamped / 100;
  return {
    // Downward articulation velocity threshold (hand-lengths / second): 3.2 (firm) -> 0.85 (very light)
    strikeVelocity: 3.2 - t * 2.35,
    // Minimum cumulative hand-relative downward travel (fraction of hand scale): 0.135 -> 0.045
    minDownwardTravel: 0.135 - t * 0.09,
    // Upward hand-relative speed that actively rearms the finger
    rearmVelocity: 0.65 - t * 0.25,
    // Small upward rebound (fraction of hand scale) from peak depth that rearms the finger
    rearmLift: 0.068 - t * 0.026,
    // Minimum dwell after a hit before the same finger can rearm (allows fast repeated taps)
    minRearmMs: 42,
    // Minimum interval for repeated taps by the SAME finger on the SAME pad
    sameFingerRepeatMs: 68,
    // Suppresses adjacent fingers of the SAME hand hitting the SAME pad in one swipe/tap
    sameHandMultiFingerDebounceMs: 105,
    // Minimal anti-glitch guard if the OTHER hand hits the exact same pad within one frame
    crossHandPadGuardMs: 18,
    // Rearm quickly if finger moves cleanly to another pad
    padChangeRearmMs: 45,
    // Rearm if finger leaves all pads briefly
    padExitRearmMs: 65,
    // Brief tracking dropout grace period (ms) so 1-2 dropped frames do not double-trigger
    trackingGraceMs: 240,
    // Max lateral/downward velocity ratio allowed during a strike (rejects horizontal glides)
    maxLateralToStrikeRatio: 1.25,
    // Max whole-palm speed relative to strike speed (rejects whole-hand swipes/passes)
    maxPalmToStrikeRatio: 1.55,
    // Forgiving pad hit-radius multiplier
    hitRadiusScale: DEFAULT_HIT_RADIUS_SCALE,
  };
}

/**
 * Computes a musical velocity (0.26..1.0) from measured hand-normalized downward strike speed.
 */
export function computeStrikeMusicalVelocity(downwardSpeed, strikeThreshold) {
  const safeThreshold = Math.max(0.25, strikeThreshold);
  const ratio = Math.max(1, downwardSpeed / safeThreshold);
  const curved = 0.28 + Math.log2(ratio) * 0.34 + (ratio - 1) * 0.12;
  return Math.max(0.26, Math.min(1, curved));
}

/**
 * Computes palm center, wrist point, and hand size (in stage pixels) from 21 MediaPipe landmarks.
 */
function measureHandFrame(landmarks, videoSize, stageSize) {
  const wrist = mapVideoPointToStage(landmarks[0] ?? landmarks[9] ?? landmarks[8], videoSize, stageSize, true);
  const indexMcp = mapVideoPointToStage(landmarks[5] ?? landmarks[0], videoSize, stageSize, true);
  const middleMcp = mapVideoPointToStage(landmarks[9] ?? landmarks[0], videoSize, stageSize, true);
  const pinkyMcp = mapVideoPointToStage(landmarks[17] ?? landmarks[0], videoSize, stageSize, true);

  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (const idx of PALM_ANCHOR_INDICES) {
    if (!landmarks[idx]) continue;
    const pt = mapVideoPointToStage(landmarks[idx], videoSize, stageSize, true);
    sumX += pt.x;
    sumY += pt.y;
    count += 1;
  }

  const palm = count > 0 ? { x: sumX / count, y: sumY / count } : { x: wrist.x, y: wrist.y };
  const palmLength = Math.hypot(middleMcp.x - wrist.x, middleMcp.y - wrist.y);
  const palmWidth = Math.hypot(indexMcp.x - pinkyMcp.x, indexMcp.y - pinkyMcp.y);

  // Measure hand scale from anatomical palm dimensions (invariant to finger curl);
  // keep a safe floor so degenerate/partial landmarks remain stable.
  const minScale = Math.max(24, stageSize.height * 0.11);
  const rawScale = Math.max(palmLength, palmWidth * 1.15, minScale);

  return { wrist, palm, rawScale };
}

/**
 * Stateful two-hand air-handpan strike detector:
 * - Hand-size-normalized finger motion relative to MCP knuckle, palm, and wrist pivot
 * - Separates finger taps and wrist-assisted taps from whole-hand translation & lateral glides
 * - Zero extra smoothing lag on strike onset (fires on the impact frame, not on release)
 * - Forgiving hit areas with deterministic nearest-note selection and non-sticky border hysteresis
 * - Subtle pre-hit hovered-note tracking for aiming feedback
 * - Small-release per-finger rearm for soft taps and rapid rolls
 * - Same-hand multi-finger duplicate suppression with preserved two-hand rolls & chords
 */
export class HandStrikeDetector {
  constructor(options = {}) {
    this.notes = options.notes;
    this.sensitivity = options.sensitivity ?? 60;
    this.hands = new Map(); // handId -> { id, label, cx, cy, wristX, wristY, palmX, palmY, handScale, lastSeen, justReacquired }
    this.fingers = new Map(); // `${handId}:${finger}` -> finger state
    this.lastHandPadHit = new Map(); // `${handId}:${noteIndex}` -> { time, finger }
    this.lastPadHit = new Map(); // noteIndex -> { time, handId }
    this.nextHandSeq = 1;
    this.lastActiveHandCount = 0;
  }

  setSensitivity(value) {
    this.sensitivity = Math.max(0, Math.min(100, Number(value) || 0));
  }

  reset() {
    this.hands.clear();
    this.fingers.clear();
    this.lastHandPadHit.clear();
    this.lastPadHit.clear();
    this.lastActiveHandCount = 0;
  }

  /**
   * Matches detected hands to stable internal hand IDs using nearest palm position
   * and measures hand-scale + wrist/palm translation kinematics.
   */
  #updateHands(landmarksList, handednessList, stageSize, videoSize, time, graceMs) {
    // Prune hands missing longer than graceMs
    for (const [handId, hand] of this.hands.entries()) {
      if (time - hand.lastSeen > graceMs) {
        this.hands.delete(handId);
        for (const fKey of this.fingers.keys()) {
          if (fKey.startsWith(`${handId}:`)) {
            this.fingers.delete(fKey);
          }
        }
        for (const pKey of this.lastHandPadHit.keys()) {
          if (pKey.startsWith(`${handId}:`)) {
            this.lastHandPadHit.delete(pKey);
          }
        }
      }
    }

    const candidates = landmarksList.map((landmarks, idx) => {
      const measured = measureHandFrame(landmarks, videoSize, stageSize);
      const rawLabel = handednessList?.[idx]?.[0]?.categoryName ?? `Hand${idx + 1}`;
      return {
        idx,
        landmarks,
        cx: measured.palm.x,
        cy: measured.palm.y,
        wrist: measured.wrist,
        palm: measured.palm,
        rawScale: measured.rawScale,
        rawLabel,
      };
    });

    const assigned = new Array(candidates.length);
    const usedIds = new Set();
    const maxMatchDist = Math.hypot(stageSize.width, stageSize.height) * 0.34;

    const pairs = [];
    for (let c = 0; c < candidates.length; c += 1) {
      for (const [handId, prevHand] of this.hands.entries()) {
        const dist = Math.hypot(candidates[c].cx - prevHand.cx, candidates[c].cy - prevHand.cy);
        if (dist <= maxMatchDist) {
          pairs.push({ c, handId, dist });
        }
      }
    }
    pairs.sort((a, b) => a.dist - b.dist);

    for (const pair of pairs) {
      if (assigned[pair.c] || usedIds.has(pair.handId)) continue;
      assigned[pair.c] = pair.handId;
      usedIds.add(pair.handId);
    }

    const matched = [];
    for (let c = 0; c < candidates.length; c += 1) {
      const cand = candidates[c];
      let handId = assigned[c];
      const prevHand = handId ? this.hands.get(handId) : null;

      if (!handId) {
        handId = `h${this.nextHandSeq++}`;
        assigned[c] = handId;
      }

      const dt = prevHand ? (time - prevHand.lastSeen) / 1000 : 0;
      const handScale = prevHand
        ? prevHand.handScale * 0.55 + cand.rawScale * 0.45
        : cand.rawScale;

      let wristVy = 0;
      let palmSpeed = 0;
      let handJumped = false;

      if (prevHand && dt > 0 && dt <= 0.14) {
        const palmJump = Math.hypot(cand.palm.x - prevHand.palmX, cand.palm.y - prevHand.palmY) / handScale;
        if (palmJump > 1.35) {
          handJumped = true;
        } else {
          wristVy = (cand.wrist.y - prevHand.wristY) / handScale / dt;
          palmSpeed = palmJump / dt;
        }
      }

      const handState = {
        id: handId,
        label: cand.rawLabel,
        cx: cand.cx,
        cy: cand.cy,
        wristX: cand.wrist.x,
        wristY: cand.wrist.y,
        palmX: cand.palm.x,
        palmY: cand.palm.y,
        handScale,
        lastSeen: time,
      };
      this.hands.set(handId, handState);

      matched.push({
        handId,
        rawLabel: cand.rawLabel,
        landmarks: cand.landmarks,
        wrist: cand.wrist,
        palm: cand.palm,
        handScale,
        wristVy,
        palmSpeed,
        isNewOrReset: !prevHand || dt > 0.14 || handJumped,
      });
    }

    return matched;
  }

  /**
   * Processes one video frame of MediaPipe HandLandmarker output.
   *
   * @param {{ landmarks?: Array<Array<{ x: number, y: number, z?: number }>>, handedness?: Array<Array<{ categoryName: string }>> }} result
   * @param {{ time: number, videoSize: { width: number, height: number }, stageSize: { width: number, height: number }, drumRect: { left: number, top: number, width: number, height: number } }} frame
   * @returns {{
   *   hits: Array<{ noteIndex: number, velocity: number, handId: string, handLabel: string, finger: number, x: number, y: number }>,
   *   markers: Array<{ handId: string, handLabel: string, finger: number, x: number, y: number, active: boolean, overNote: number }>,
   *   hoveredNotes: number[],
   *   handCount: number,
   * }}
   */
  processFrame(result, frame) {
    const { time, videoSize, stageSize, drumRect } = frame;
    const params = sensitivityToParams(this.sensitivity);
    const landmarksList = result?.landmarks ?? [];
    const handednessList = result?.handedness ?? [];

    const matchedHands = this.#updateHands(
      landmarksList,
      handednessList,
      stageSize,
      videoSize,
      time,
      params.trackingGraceMs,
    );

    const hits = [];
    const markers = [];
    const hoveredSet = new Set();

    for (const hand of matchedHands) {
      const scale = hand.handScale;

      for (const finger of FINGERTIP_INDICES) {
        const tipLandmark = hand.landmarks[finger];
        if (!tipLandmark) continue;

        const mcpIndex = FINGER_TO_MCP[finger];
        const mcpLandmark = hand.landmarks[mcpIndex] ?? hand.landmarks[0] ?? tipLandmark;

        const mappedTip = mapVideoPointToStage(tipLandmark, videoSize, stageSize, true);
        const mappedMcp = mapVideoPointToStage(mcpLandmark, videoSize, stageSize, true);

        // Hand-scale-normalized vertical offsets relative to knuckle, palm, and wrist
        const relYKnuckle = (mappedTip.y - mappedMcp.y) / scale;
        const relYPalm = (mappedTip.y - hand.palm.y) / scale;
        const relYWrist = (mappedTip.y - hand.wrist.y) / scale;
        const relMetric = relYKnuckle * 0.6 + relYPalm * 0.25 + relYWrist * 0.15;

        const key = `${hand.handId}:${finger}`;
        const prev = this.fingers.get(key);
        const dt = prev ? (time - prev.time) / 1000 : 0;

        let lateralSpeed = 0;
        let effectiveStrikeVy = 0;
        let relVy = 0;
        let downwardTravel = 0;
        let ready = prev ? prev.ready : true;
        let lastHitTime = prev ? prev.lastHitTime : -Infinity;
        let lastHitNote = prev ? prev.lastHitNote : -1;
        let peakStrikeMetric = prev ? prev.peakStrikeMetric : relMetric;
        let outsideSince = prev ? prev.outsideSince : null;
        let changedPadSince = prev ? prev.changedPadSince : null;
        let reacquireLockFrames = prev ? prev.reacquireLockFrames : 0;
        let struckThisFrame = false;

        if (!prev) {
          // Brand-new finger: absorb initial pose, block 1 frame against reacquisition spike
          ready = true;
          reacquireLockFrames = 1;
        } else if (hand.isNewOrReset || dt <= 0 || dt > 0.14) {
          // Recovered from tracking gap or hand teleport: preserve disarmed state if recently struck,
          // zero velocities, and absorb jump without triggering.
          reacquireLockFrames = 1;
          downwardTravel = 0;
        } else {
          const tipJump = Math.hypot(mappedTip.x - prev.tipX, mappedTip.y - prev.tipY) / scale;
          if (tipJump > 1.25) {
            // Sudden single-frame landmark teleport jump: reject spike
            reacquireLockFrames = 1;
            downwardTravel = 0;
          } else {
            if (reacquireLockFrames > 0) {
              reacquireLockFrames -= 1;
            }

            // Instantaneous velocities (zero multi-frame smoothing lag on strike onset)
            const tipDx = (mappedTip.x - prev.tipX) / scale;
            const tipDy = (mappedTip.y - prev.tipY) / scale;
            const tipVy = tipDy / dt;
            lateralSpeed = Math.abs(tipDx) / dt;

            const dKnuckle = relYKnuckle - prev.relYKnuckle;
            const dPalm = relYPalm - prev.relYPalm;
            const dWrist = relYWrist - prev.relYWrist;

            const vKnuckle = dKnuckle / dt;
            const vPalm = dPalm / dt;
            const vWristRel = dWrist / dt;

            // Finger articulation velocity (knuckle + palm relative; immune to whole-hand translation)
            const articulationVy = vKnuckle * 0.65 + vPalm * 0.35;

            // Wrist-assisted tap component: active only when fingertip drops markedly faster than the wrist
            // and the wrist is relatively anchored (not whole-arm vertical translation).
            const wristRatio =
              tipVy > 0.05 ? Math.abs(hand.wristVy) / Math.max(0.05, tipVy) : 1.0;
            const wristAssistVy =
              vWristRel > 0 && wristRatio < 0.62 ? vWristRel * (1 - wristRatio * 0.55) : 0;

            effectiveStrikeVy = Math.max(articulationVy, wristAssistVy * 0.94);

            // Signed hand-relative velocity (used for release/rearm detection as well)
            relVy =
              effectiveStrikeVy > 0 ? effectiveStrikeVy : Math.min(articulationVy, vWristRel);

            // Accumulate short-window hand-relative downward travel (reset cleanly on reversal)
            const stepDown = Math.max(
              dKnuckle * 0.65 + dPalm * 0.35,
              wristRatio < 0.62 ? dWrist * (1 - wristRatio * 0.55) * 0.94 : 0,
            );
            if (stepDown > 0.008) {
              downwardTravel = prev.downwardTravel + stepDown;
            } else if (relVy < -0.15) {
              downwardTravel = 0;
            } else {
              // Gentle decay when pausing between frames
              downwardTravel = prev.downwardTravel * 0.5;
            }
          }
        }

        // Resolve target pad in mirrored stage coordinates with forgiving radius & non-sticky hysteresis
        const { localX, localY } = stagePointToDrumPercent(mappedTip.x, mappedTip.y, drumRect);
        const noteIndex = resolveTargetNoteWithHysteresis(localX, localY, this.notes, {
          previousNoteIndex: prev ? prev.targetNote : -1,
          lateralSpeedHandLengths: lateralSpeed,
          radiusScale: params.hitRadiusScale,
        });

        if (noteIndex !== -1) {
          hoveredSet.add(noteIndex);
        }

        // Track peak strike depth while disarmed so a small natural upward release rearms cleanly
        if (!ready) {
          if (relMetric > peakStrikeMetric) {
            peakStrikeMetric = relMetric;
          }

          const elapsedSinceHit = time - lastHitTime;
          const liftedFromPeak = peakStrikeMetric - relMetric;
          const movedUpward =
            liftedFromPeak >= params.rearmLift || relVy <= -params.rearmVelocity;

          if (noteIndex === -1) {
            outsideSince = outsideSince ?? time;
          } else {
            outsideSince = null;
          }

          if (noteIndex !== -1 && noteIndex !== lastHitNote) {
            changedPadSince = changedPadSince ?? time;
          } else {
            changedPadSince = null;
          }

          const exitedAllPads =
            outsideSince !== null && time - outsideSince >= params.padExitRearmMs;
          const movedToNewPad =
            changedPadSince !== null && time - changedPadSince >= params.padChangeRearmMs;

          if (
            elapsedSinceHit >= params.minRearmMs &&
            (movedUpward || exitedAllPads || movedToNewPad)
          ) {
            ready = true;
            outsideSince = null;
            changedPadSince = null;
          }
        }

        // Evaluate intentional strike immediately on impact frame (no release wait)
        const fingerThreshold = params.strikeVelocity * (FINGER_THRESHOLD_FACTOR[finger] ?? 1);
        const isLateralGlide =
          effectiveStrikeVy > 0 &&
          lateralSpeed > Math.max(0.9, effectiveStrikeVy * params.maxLateralToStrikeRatio);
        const isWholeHandPass =
          effectiveStrikeVy > 0 &&
          hand.palmSpeed > Math.max(1.8, effectiveStrikeVy * params.maxPalmToStrikeRatio);

        const meetsStrikeKinematics =
          ready &&
          reacquireLockFrames === 0 &&
          noteIndex !== -1 &&
          effectiveStrikeVy >= fingerThreshold &&
          downwardTravel >= params.minDownwardTravel &&
          !isLateralGlide &&
          !isWholeHandPass;

        if (meetsStrikeKinematics) {
          const handPadKey = `${hand.handId}:${noteIndex}`;
          const prevSameHandPad = this.lastHandPadHit.get(handPadKey);
          const prevAnyPad = this.lastPadHit.get(noteIndex);

          let blockedBySameHand = false;
          if (prevSameHandPad) {
            const sinceSameHand = time - prevSameHandPad.time;
            if (prevSameHandPad.finger === finger) {
              // Same finger already lifted & rearmed -> allow fast deliberate repeated taps
              blockedBySameHand = sinceSameHand < params.sameFingerRepeatMs;
            } else {
              // Different finger on the SAME hand -> suppress duplicate from a single hand motion
              blockedBySameHand = sinceSameHand < params.sameHandMultiFingerDebounceMs;
            }
          }

          const blockedByCrossHandGlitch =
            prevAnyPad &&
            prevAnyPad.handId !== hand.handId &&
            time - prevAnyPad.time < params.crossHandPadGuardMs;

          if (!blockedBySameHand && !blockedByCrossHandGlitch) {
            const velocity = computeStrikeMusicalVelocity(effectiveStrikeVy, fingerThreshold);
            hits.push({
              noteIndex,
              velocity,
              handId: hand.handId,
              handLabel: hand.label,
              finger,
              x: mappedTip.x,
              y: mappedTip.y,
            });
            ready = false;
            lastHitTime = time;
            lastHitNote = noteIndex;
            peakStrikeMetric = relMetric;
            downwardTravel = 0;
            outsideSince = null;
            changedPadSince = null;
            struckThisFrame = true;
            this.lastHandPadHit.set(handPadKey, { time, finger });
            this.lastPadHit.set(noteIndex, { time, handId: hand.handId });
          } else if (blockedBySameHand) {
            // Suppress duplicate finger in the same motion and disarm until release
            ready = false;
            lastHitTime = time;
            lastHitNote = noteIndex;
            peakStrikeMetric = relMetric;
            downwardTravel = 0;
          }
        }

        this.fingers.set(key, {
          tipX: mappedTip.x,
          tipY: mappedTip.y,
          relYKnuckle,
          relYPalm,
          relYWrist,
          targetNote: noteIndex,
          downwardTravel,
          time,
          ready,
          lastHitTime,
          lastHitNote,
          peakStrikeMetric,
          outsideSince,
          changedPadSince,
          reacquireLockFrames,
        });

        markers.push({
          handId: hand.handId,
          handLabel: hand.label,
          finger,
          x: mappedTip.x,
          y: mappedTip.y,
          active: struckThisFrame,
          overNote: noteIndex,
        });
      }
    }

    this.lastActiveHandCount = matchedHands.length;
    return {
      hits,
      markers,
      hoveredNotes: Array.from(hoveredSet),
      handCount: matchedHands.length,
    };
  }
}
