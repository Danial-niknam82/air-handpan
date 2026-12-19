import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HIT_RADIUS_SCALE,
  findNoteAtDrumPercent,
  mapVideoPointToStage,
  resolveTargetNoteWithHysteresis,
  stagePointToDrumPercent,
} from './geometry.js';
import { HANDPAN_NOTES } from './notes.js';

describe('geometry coordinate mapping and aiming', () => {
  it('mirrors X coordinates and centers matched 4:3 video in a 4:3 stage', () => {
    const stageSize = { width: 800, height: 600 };
    const videoSize = { width: 640, height: 480 };

    const leftRaw = mapVideoPointToStage({ x: 0.25, y: 0.5 }, videoSize, stageSize, true);
    expect(leftRaw.x).toBeCloseTo(600, 3);
    expect(leftRaw.y).toBeCloseTo(300, 3);
    expect(leftRaw.inBounds).toBe(true);
  });

  it('normalizes horizontal object-fit:cover cropping on portrait/square mobile stage', () => {
    const stageSize = { width: 400, height: 400 };
    const videoSize = { width: 1280, height: 720 };

    const center = mapVideoPointToStage({ x: 0.5, y: 0.5 }, videoSize, stageSize, true);
    expect(center.x).toBeCloseTo(200, 3);
    expect(center.y).toBeCloseTo(200, 3);
    expect(center.inBounds).toBe(true);

    const edge = mapVideoPointToStage({ x: 0.05, y: 0.5 }, videoSize, stageSize, true);
    expect(edge.x).toBeGreaterThan(400);
    expect(edge.inBounds).toBe(false);
  });

  it('normalizes vertical object-fit:cover cropping on wide stage with 4:3 video', () => {
    const stageSize = { width: 960, height: 480 };
    const videoSize = { width: 640, height: 480 };
    const topMid = mapVideoPointToStage({ x: 0.5, y: 0.5 }, videoSize, stageSize, true);
    expect(topMid.x).toBeCloseTo(480, 3);
    expect(topMid.y).toBeCloseTo(240, 3);

    const quarterDown = mapVideoPointToStage({ x: 0.5, y: 0.25 }, videoSize, stageSize, true);
    expect(quarterDown.y).toBeCloseTo(60, 3);
  });

  it('maps stage points into drum percentage space and resolves every pad center accurately', () => {
    const drumRect = { left: 130, top: 30, width: 540, height: 540 };
    for (let i = 0; i < HANDPAN_NOTES.length; i += 1) {
      const note = HANDPAN_NOTES[i];
      const stageX = drumRect.left + (note.x / 100) * drumRect.width;
      const stageY = drumRect.top + (note.y / 100) * drumRect.height;
      const { localX, localY } = stagePointToDrumPercent(stageX, stageY, drumRect);
      expect(findNoteAtDrumPercent(localX, localY, HANDPAN_NOTES)).toBe(i);
    }

    // Far rim gap outside forgiving hit areas returns -1
    expect(findNoteAtDrumPercent(50, 97, HANDPAN_NOTES)).toBe(-1);
  });

  it('provides forgiving hit areas and deterministic nearest-note selection in overlaps', () => {
    const f3 = HANDPAN_NOTES[1]; // (38.2, 39.0, size 13.8 -> visual radius 6.9)
    // Slightly outside the visual rim (7.9% from center) still hits with forgiving radiusScale
    expect(findNoteAtDrumPercent(f3.x + 7.9, f3.y, HANDPAN_NOTES, DEFAULT_HIT_RADIUS_SCALE)).toBe(1);

    // Deterministic nearest-center selection between two overlapping synthetic pads
    const overlapping = [
      { x: 40, y: 50, size: 16 },
      { x: 52, y: 50, size: 16 },
    ];
    expect(findNoteAtDrumPercent(45.5, 50, overlapping, 1.3)).toBe(0);
    expect(findNoteAtDrumPercent(46.5, 50, overlapping, 1.3)).toBe(1);
    // Exact midpoint breaks ties deterministically to the lower index
    expect(findNoteAtDrumPercent(46.0, 50, overlapping, 1.3)).toBe(0);
  });

  it('stabilizes targets near borders during jitter without sticking during fast lateral rolls', () => {
    const overlapping = [
      { x: 40, y: 50, size: 16 },
      { x: 52, y: 50, size: 16 },
    ];

    // Tiny drift 0.3% across the midpoint while moving slowly -> stays on previous note 0
    const steady = resolveTargetNoteWithHysteresis(46.3, 50, overlapping, {
      previousNoteIndex: 0,
      lateralSpeedHandLengths: 0.2,
    });
    expect(steady).toBe(0);

    // Moving clearly into note 1 -> switches cleanly even at low speed
    const crossed = resolveTargetNoteWithHysteresis(47.8, 50, overlapping, {
      previousNoteIndex: 0,
      lateralSpeedHandLengths: 0.2,
    });
    expect(crossed).toBe(1);

    // Fast lateral roll across the midpoint -> switches immediately with zero stickiness
    const fastRoll = resolveTargetNoteWithHysteresis(46.3, 50, overlapping, {
      previousNoteIndex: 0,
      lateralSpeedHandLengths: 2.4,
    });
    expect(fastRoll).toBe(1);
  });
});
