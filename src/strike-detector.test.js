import { describe, expect, it } from 'vitest';
import { HANDPAN_NOTES } from './notes.js';
import { HandStrikeDetector, sensitivityToParams } from './strike-detector.js';

const VIDEO = { width: 640, height: 480 };
const STAGE = { width: 800, height: 600 };
const DRUM = { left: 130, top: 30, width: 540, height: 540 };

/**
 * Converts drum-local percentage coordinates (x%, y%) into raw unmirrored
 * MediaPipe video landmark coordinates ({ x: 0..1, y: 0..1 }).
 */
function drumPercentToLandmark(localX, localY) {
  const stageX = DRUM.left + (localX / 100) * DRUM.width;
  const stageY = DRUM.top + (localY / 100) * DRUM.height;
  return {
    x: 1 - stageX / STAGE.width,
    y: stageY / STAGE.height,
  };
}

/**
 * Builds an anatomically proportional 21-point hand in drum percentage space.
 * Default palm length is ~16% of drum height (~86px on 540px drum), matching a real webcam hand.
 *
 * @param {{
 *   palmX: number,
 *   palmY: number,
 *   scale?: number,
 *   wristOffsetY?: number,
 *   fingerOffsets?: Record<number, { dx?: number, dy?: number }>,
 *   fingerTargets?: Record<number, { x: number, y: number }>,
 * }} cfg
 */
function makeAnatomicalHand(cfg) {
  const scale = cfg.scale ?? 16; // palm length in drum-% units
  const palmX = cfg.palmX;
  const palmY = cfg.palmY;
  const wristY = palmY + (cfg.wristOffsetY ?? -scale * 0.65);

  const localPts = new Array(21);
  // Wrist & MCP knuckles
  localPts[0] = { x: palmX, y: wristY };
  localPts[1] = { x: palmX - scale * 0.35, y: palmY - scale * 0.35 };
  localPts[2] = { x: palmX - scale * 0.5, y: palmY - scale * 0.1 };
  localPts[3] = { x: palmX - scale * 0.6, y: palmY + scale * 0.15 };
  localPts[4] = { x: palmX - scale * 0.68, y: palmY + scale * 0.32 };

  const mcpBases = [
    [5, -0.4, 0.25],
    [9, -0.1, 0.32],
    [13, 0.2, 0.28],
    [17, 0.45, 0.18],
  ];

  for (const [mcpIdx, xOff, yOff] of mcpBases) {
    const mx = palmX + scale * xOff;
    const my = palmY + scale * yOff;
    localPts[mcpIdx] = { x: mx, y: my };
    localPts[mcpIdx + 1] = { x: mx, y: my + scale * 0.28 };
    localPts[mcpIdx + 2] = { x: mx, y: my + scale * 0.52 };
    localPts[mcpIdx + 3] = { x: mx, y: my + scale * 0.72 };
  }

  // Apply relative fingertip offsets or absolute fingertip target positions
  for (const [idxStr, off] of Object.entries(cfg.fingerOffsets ?? {})) {
    const idx = Number(idxStr);
    localPts[idx] = {
      x: localPts[idx].x + (off.dx ?? 0),
      y: localPts[idx].y + (off.dy ?? 0),
    };
  }
  for (const [idxStr, pos] of Object.entries(cfg.fingerTargets ?? {})) {
    const idx = Number(idxStr);
    localPts[idx] = { x: pos.x, y: pos.y };
  }

  return localPts.map((pt) => drumPercentToLandmark(pt.x, pt.y));
}

function step(detector, time, hands, handedness) {
  return detector.processFrame(
    {
      landmarks: hands,
      handedness: handedness.map((label) => [{ categoryName: label }]),
    },
    { time, videoSize: VIDEO, stageSize: STAGE, drumRect: DRUM },
  );
}

describe('HandStrikeDetector air-play kinematics', () => {
  it('detects soft and firm finger taps immediately on impact and scales dynamics', () => {
    const ding = HANDPAN_NOTES[0]; // D3 at (50, 61)
    const handBase = { palmX: ding.x + 6, palmY: ding.y - 16, scale: 16 };

    // Soft tap: short gentle dip (~2.4% drum height = ~0.14 hand-lengths over 2 frames)
    const softDetector = new HandStrikeDetector({ notes: HANDPAN_NOTES, sensitivity: 65 });
    step(softDetector, 0, [makeAnatomicalHand({ ...handBase, fingerTargets: { 8: { x: ding.x, y: ding.y - 1.5 } } })], ['Right']);
    const hover = step(softDetector, 33, [makeAnatomicalHand({ ...handBase, fingerTargets: { 8: { x: ding.x, y: ding.y - 1.5 } } })], ['Right']);
    expect(hover.hoveredNotes).toContain(0);
    expect(hover.hits).toHaveLength(0);

    const s1 = step(softDetector, 66, [makeAnatomicalHand({ ...handBase, fingerTargets: { 8: { x: ding.x, y: ding.y - 0.1 } } })], ['Right']);
    const s2 = step(softDetector, 99, [makeAnatomicalHand({ ...handBase, fingerTargets: { 8: { x: ding.x, y: ding.y + 1.4 } } })], ['Right']);
    const softHits = [...s1.hits, ...s2.hits];
    expect(softHits).toHaveLength(1);
    expect(softHits[0].noteIndex).toBe(0);

    // Firm tap: brisk downward articulation (~4.5% drum height in 33ms) -> fires immediately on first impact frame with higher velocity
    const firmDetector = new HandStrikeDetector({ notes: HANDPAN_NOTES, sensitivity: 65 });
    step(firmDetector, 0, [makeAnatomicalHand({ ...handBase, fingerTargets: { 8: { x: ding.x, y: ding.y - 3.0 } } })], ['Right']);
    step(firmDetector, 33, [makeAnatomicalHand({ ...handBase, fingerTargets: { 8: { x: ding.x, y: ding.y - 3.0 } } })], ['Right']);
    const firmImpact = step(firmDetector, 66, [makeAnatomicalHand({ ...handBase, fingerTargets: { 8: { x: ding.x, y: ding.y + 2.2 } } })], ['Right']);

    expect(firmImpact.hits).toHaveLength(1);
    expect(firmImpact.hits[0].noteIndex).toBe(0);
    expect(firmImpact.hits[0].velocity).toBeGreaterThan(softHits[0].velocity + 0.1);
  });

  it('supports natural wrist-assisted taps while rejecting whole-hand vertical translation', () => {
    const ding = HANDPAN_NOTES[0];

    // 1. Wrist-assisted tap: wrist stays anchored while palm and fingertip pitch down together
    const wristTapDetector = new HandStrikeDetector({ notes: HANDPAN_NOTES, sensitivity: 60 });
    step(wristTapDetector, 0, [makeAnatomicalHand({ palmX: ding.x + 6, palmY: ding.y - 16, wristOffsetY: -10, fingerTargets: { 8: { x: ding.x, y: ding.y - 3 } } })], ['Right']);
    step(wristTapDetector, 33, [makeAnatomicalHand({ palmX: ding.x + 6, palmY: ding.y - 16, wristOffsetY: -10, fingerTargets: { 8: { x: ding.x, y: ding.y - 3 } } })], ['Right']);
    // Wrist stays at y = (ding.y - 26), palm pitches +1.8, fingertip snaps +4.2
    const wristHit = step(
      wristTapDetector,
      66,
      [makeAnatomicalHand({ palmX: ding.x + 6, palmY: ding.y - 14.2, wristOffsetY: -11.8, fingerTargets: { 8: { x: ding.x, y: ding.y + 1.2 } } })],
      ['Right'],
    );
    expect(wristHit.hits).toHaveLength(1);
    expect(wristHit.hits[0].noteIndex).toBe(0);

    // 2. Whole-hand translation (passing hand downward across the drum with NO finger/wrist tap)
    const translateDetector = new HandStrikeDetector({ notes: HANDPAN_NOTES, sensitivity: 75 });
    const hits = [];
    for (let i = 0; i < 6; i += 1) {
      const shiftY = i * 4.2; // fast downward movement of the ENTIRE rigid hand
      const res = step(
        translateDetector,
        i * 33,
        [makeAnatomicalHand({ palmX: ding.x + 6, palmY: ding.y - 22 + shiftY, scale: 16 })],
        ['Right'],
      );
      hits.push(...res.hits);
    }
    expect(hits).toHaveLength(0);
  });

  it('rejects stationary landmark jitter and lateral glides across neighboring pads', () => {
    const ding = HANDPAN_NOTES[0];
    const detector = new HandStrikeDetector({ notes: HANDPAN_NOTES, sensitivity: 75 });

    // Stationary jitter over Ding (+-0.35% random-like tremor for 10 frames)
    const jitterOffsets = [0, 0.35, -0.25, 0.3, -0.35, 0.28, -0.2, 0.32, -0.3, 0.25];
    const jitterHits = [];
    for (let i = 0; i < jitterOffsets.length; i += 1) {
      const res = step(
        detector,
        i * 33,
        [
          makeAnatomicalHand({
            palmX: ding.x + 6,
            palmY: ding.y - 16,
            fingerTargets: { 8: { x: ding.x, y: ding.y + jitterOffsets[i] } },
          }),
        ],
        ['Right'],
      );
      jitterHits.push(...res.hits);
    }
    expect(jitterHits).toHaveLength(0);

    // Fast lateral glide from F3 (38.2, 39) across to G3 (61.8, 39) with mild downward drift
    detector.reset();
    const glideHits = [];
    for (let i = 0; i < 7; i += 1) {
      const x = 36 + i * 4.5;
      const y = 37 + i * 0.6;
      const res = step(
        detector,
        i * 33,
        [makeAnatomicalHand({ palmX: x + 2, palmY: y - 16, fingerTargets: { 8: { x, y } } })],
        ['Right'],
      );
      glideHits.push(...res.hits);
    }
    expect(glideHits).toHaveLength(0);
  });

  it('rearams after a small upward release so rapid single-finger repetitions register cleanly', () => {
    const detector = new HandStrikeDetector({ notes: HANDPAN_NOTES, sensitivity: 65 });
    const ding = HANDPAN_NOTES[0];
    const base = { palmX: ding.x + 6, palmY: ding.y - 16, scale: 16 };

    // Warm-up frames (absorb initial pose)
    step(detector, 0, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y - 2.5 } } })], ['Right']);
    step(detector, 33, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y - 2.5 } } })], ['Right']);

    // Tap 1 at t=66ms
    const hit1 = step(detector, 66, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y + 1.5 } } })], ['Right']);
    expect(hit1.hits).toHaveLength(1);

    // Small upward rebound (~1.4% = ~0.09 hand-lengths) by t=120ms rearms the finger
    step(detector, 99, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y + 0.4 } } })], ['Right']);
    step(detector, 132, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y - 1.2 } } })], ['Right']);

    // Tap 2 at t=165ms (~99ms after tap 1 -> ~10 taps/sec!)
    const hit2 = step(detector, 165, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y + 2.4 } } })], ['Right']);
    expect(hit2.hits).toHaveLength(1);
    expect(hit2.hits[0].noteIndex).toBe(0);
  });

  it('suppresses duplicate same-pad hits from adjacent fingers on ONE hand while allowing neighboring pad rolls', () => {
    const detector = new HandStrikeDetector({ notes: HANDPAN_NOTES, sensitivity: 65 });
    const ding = HANDPAN_NOTES[0];
    const base = { palmX: ding.x + 2, palmY: ding.y - 16, scale: 16 };

    // Both index (8) and middle (12) on the SAME hand strike the Ding 1 frame apart
    step(detector, 0, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x - 1, y: ding.y - 3 }, 12: { x: ding.x + 1, y: ding.y - 4 } } })], ['Right']);
    step(detector, 33, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x - 1, y: ding.y - 3 }, 12: { x: ding.x + 1, y: ding.y - 4 } } })], ['Right']);
    const f2 = step(detector, 66, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x - 1, y: ding.y + 1.5 }, 12: { x: ding.x + 1, y: ding.y - 1 } } })], ['Right']);
    const f3 = step(detector, 99, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x - 1, y: ding.y + 2.0 }, 12: { x: ding.x + 1, y: ding.y + 3.0 } } })], ['Right']);
    expect([...f2.hits, ...f3.hits]).toHaveLength(1);

    // Neighboring pad transition: strike F3 (index 1) then quickly shift to G3 (index 2) and strike
    detector.reset();
    const f3Note = HANDPAN_NOTES[1];
    const g3Note = HANDPAN_NOTES[2];
    step(detector, 0, [makeAnatomicalHand({ palmX: f3Note.x + 4, palmY: f3Note.y - 16, fingerTargets: { 8: { x: f3Note.x, y: f3Note.y - 3 } } })], ['Right']);
    step(detector, 33, [makeAnatomicalHand({ palmX: f3Note.x + 4, palmY: f3Note.y - 16, fingerTargets: { 8: { x: f3Note.x, y: f3Note.y - 3 } } })], ['Right']);
    const hitF3 = step(detector, 66, [makeAnatomicalHand({ palmX: f3Note.x + 4, palmY: f3Note.y - 16, fingerTargets: { 8: { x: f3Note.x, y: f3Note.y + 1.5 } } })], ['Right']);
    expect(hitF3.hits.map((h) => h.noteIndex)).toEqual([1]);

    // Move hand smoothly over to G3 and lift finger, then tap G3
    step(detector, 115, [makeAnatomicalHand({ palmX: g3Note.x + 4, palmY: g3Note.y - 16, fingerTargets: { 8: { x: g3Note.x, y: g3Note.y - 3 } } })], ['Right']);
    step(detector, 150, [makeAnatomicalHand({ palmX: g3Note.x + 4, palmY: g3Note.y - 16, fingerTargets: { 8: { x: g3Note.x, y: g3Note.y - 3 } } })], ['Right']);
    const hitG3 = step(detector, 183, [makeAnatomicalHand({ palmX: g3Note.x + 4, palmY: g3Note.y - 16, fingerTargets: { 8: { x: g3Note.x, y: g3Note.y + 1.5 } } })], ['Right']);
    expect(hitG3.hits.map((h) => h.noteIndex)).toEqual([2]);
  });

  it('supports simultaneous two-hand chords and fast alternating two-hand rolls on the same pad', () => {
    const detector = new HandStrikeDetector({ notes: HANDPAN_NOTES, sensitivity: 65 });
    const leftPad = HANDPAN_NOTES[7]; // F4
    const rightPad = HANDPAN_NOTES[8]; // G4

    // Simultaneous two-hand chord on F4 + G4
    step(
      detector,
      0,
      [
        makeAnatomicalHand({ palmX: leftPad.x - 4, palmY: leftPad.y - 16, fingerTargets: { 8: { x: leftPad.x, y: leftPad.y - 3 } } }),
        makeAnatomicalHand({ palmX: rightPad.x + 4, palmY: rightPad.y - 16, fingerTargets: { 8: { x: rightPad.x, y: rightPad.y - 3 } } }),
      ],
      ['Left', 'Right'],
    );
    step(
      detector,
      33,
      [
        makeAnatomicalHand({ palmX: leftPad.x - 4, palmY: leftPad.y - 16, fingerTargets: { 8: { x: leftPad.x, y: leftPad.y - 3 } } }),
        makeAnatomicalHand({ palmX: rightPad.x + 4, palmY: rightPad.y - 16, fingerTargets: { 8: { x: rightPad.x, y: rightPad.y - 3 } } }),
      ],
      ['Left', 'Right'],
    );
    const chord = step(
      detector,
      66,
      [
        makeAnatomicalHand({ palmX: leftPad.x - 4, palmY: leftPad.y - 16, fingerTargets: { 8: { x: leftPad.x, y: leftPad.y + 1.5 } } }),
        makeAnatomicalHand({ palmX: rightPad.x + 4, palmY: rightPad.y - 16, fingerTargets: { 8: { x: rightPad.x, y: rightPad.y + 1.5 } } }),
      ],
      ['Left', 'Right'],
    );
    expect(chord.hits.map((h) => h.noteIndex).sort()).toEqual([7, 8]);

    // Fast alternating two-hand roll on Ding (Left at t=366ms, Right at t=432ms)
    detector.reset();
    const ding = HANDPAN_NOTES[0];
    const leftBase = { palmX: ding.x - 14, palmY: ding.y - 16, scale: 16 };
    const rightBase = { palmX: ding.x + 14, palmY: ding.y - 16, scale: 16 };

    step(
      detector,
      300,
      [
        makeAnatomicalHand({ ...leftBase, fingerTargets: { 8: { x: ding.x - 2, y: ding.y - 3 } } }),
        makeAnatomicalHand({ ...rightBase, fingerTargets: { 8: { x: ding.x + 2, y: ding.y - 3 } } }),
      ],
      ['Left', 'Right'],
    );
    step(
      detector,
      333,
      [
        makeAnatomicalHand({ ...leftBase, fingerTargets: { 8: { x: ding.x - 2, y: ding.y - 3 } } }),
        makeAnatomicalHand({ ...rightBase, fingerTargets: { 8: { x: ding.x + 2, y: ding.y - 3 } } }),
      ],
      ['Left', 'Right'],
    );
    const roll1 = step(
      detector,
      366,
      [
        makeAnatomicalHand({ ...leftBase, fingerTargets: { 8: { x: ding.x - 2, y: ding.y + 1.5 } } }),
        makeAnatomicalHand({ ...rightBase, fingerTargets: { 8: { x: ding.x + 2, y: ding.y - 3 } } }),
      ],
      ['Left', 'Right'],
    );
    step(
      detector,
      399,
      [
        makeAnatomicalHand({ ...leftBase, fingerTargets: { 8: { x: ding.x - 2, y: ding.y - 1 } } }),
        makeAnatomicalHand({ ...rightBase, fingerTargets: { 8: { x: ding.x + 2, y: ding.y - 2.5 } } }),
      ],
      ['Left', 'Right'],
    );
    const roll2 = step(
      detector,
      432,
      [
        makeAnatomicalHand({ ...leftBase, fingerTargets: { 8: { x: ding.x - 2, y: ding.y - 3 } } }),
        makeAnatomicalHand({ ...rightBase, fingerTargets: { 8: { x: ding.x + 2, y: ding.y + 2.0 } } }),
      ],
      ['Left', 'Right'],
    );

    expect(roll1.hits).toHaveLength(1);
    expect(roll2.hits).toHaveLength(1);
    expect(roll1.hits[0].noteIndex).toBe(0);
    expect(roll2.hits[0].noteIndex).toBe(0);
    expect(roll1.hits[0].handId).not.toBe(roll2.hits[0].handId);
  });

  it('survives dropped frames and rejects spurious jumps on tracking reacquisition', () => {
    const detector = new HandStrikeDetector({ notes: HANDPAN_NOTES, sensitivity: 65 });
    const ding = HANDPAN_NOTES[0];
    const base = { palmX: ding.x + 6, palmY: ding.y - 16, scale: 16 };

    step(detector, 0, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y - 3 } } })], ['Right']);
    step(detector, 33, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y - 3 } } })], ['Right']);
    const firstHit = step(detector, 66, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y + 1.5 } } })], ['Right']);
    expect(firstHit.hits).toHaveLength(1);

    // 1 dropped frame at t=99ms
    const dropped = step(detector, 99, [], []);
    expect(dropped.handCount).toBe(0);

    // Hand returns still down at t=132ms -> must NOT double-fire
    const returned = step(detector, 132, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y + 2.2 } } })], ['Right']);
    expect(returned.hits).toHaveLength(0);

    // Prolonged tracking loss (> 240ms) followed by sudden reappearance jump over another pad -> must NOT fire
    step(detector, 450, [], []);
    const reacquired = step(detector, 483, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y + 2.0 } } })], ['Right']);
    const nextFrameJump = step(detector, 516, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y + 24.0 } } })], ['Right']);
    expect(reacquired.hits).toHaveLength(0);
    expect(nextFrameJump.hits).toHaveLength(0);
  });

  it('keeps sensitivity meaningful: higher sensitivity triggers on lighter taps', () => {
    const firmParams = sensitivityToParams(10);
    const balancedParams = sensitivityToParams(60);
    const lightParams = sensitivityToParams(95);

    expect(firmParams.strikeVelocity).toBeGreaterThan(balancedParams.strikeVelocity);
    expect(balancedParams.strikeVelocity).toBeGreaterThan(lightParams.strikeVelocity);
    expect(firmParams.minDownwardTravel).toBeGreaterThan(lightParams.minDownwardTravel);

    // Verify a gentle tap triggers at sensitivity 90 but does NOT trigger at sensitivity 15
    const ding = HANDPAN_NOTES[0];
    const base = { palmX: ding.x + 6, palmY: ding.y - 16, scale: 16 };
    const runGentleTap = (sens) => {
      const det = new HandStrikeDetector({ notes: HANDPAN_NOTES, sensitivity: sens });
      step(det, 0, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y - 1.0 } } })], ['Right']);
      step(det, 33, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y - 1.0 } } })], ['Right']);
      const a = step(det, 66, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y - 0.1 } } })], ['Right']);
      const b = step(det, 99, [makeAnatomicalHand({ ...base, fingerTargets: { 8: { x: ding.x, y: ding.y + 0.8 } } })], ['Right']);
      return [...a.hits, ...b.hits];
    };

    expect(runGentleTap(90)).toHaveLength(1);
    expect(runGentleTap(15)).toHaveLength(0);
  });
});
