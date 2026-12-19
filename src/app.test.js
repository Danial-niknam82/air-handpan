import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAirHandpanApp } from './main.js';
import { HANDPAN_NOTES } from './notes.js';
import { HandpanAudioEngine } from './audio-engine.js';
import { classifyCameraError, HandCameraController } from './hand-tracker.js';

const rawHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
// Strip external stylesheet and script tags so happy-dom tests stay self-contained without network fetches
const testBodyHtml = rawHtml
  .replace(/^<!doctype html>/i, '')
  .replace(/<link[^>]*>/gi, '')
  .replace(/<script[\s\S]*?<\/script>/gi, '');

function createFakeAudioContext() {
  const createNode = () => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    gain: {
      value: 1,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
    frequency: { value: 440, setValueAtTime: vi.fn() },
    Q: { value: 1 },
    detune: { value: 0 },
    threshold: { value: 0 },
    knee: { value: 0 },
    ratio: { value: 1 },
    attack: { value: 0 },
    release: { value: 0 },
    start: vi.fn(),
    stop: vi.fn(),
    type: 'sine',
    buffer: null,
    onended: null,
  });

  return {
    state: 'running',
    currentTime: 0,
    destination: {},
    resume: vi.fn(async () => {}),
    createGain: vi.fn(createNode),
    createBiquadFilter: vi.fn(createNode),
    createDynamicsCompressor: vi.fn(createNode),
    createOscillator: vi.fn(createNode),
    createBufferSource: vi.fn(createNode),
    decodeAudioData: vi.fn(async () => ({ duration: 2.5 })),
  };
}

describe('Air Handpan UI, playback fallbacks, and camera error handling', () => {
  beforeEach(() => {
    document.documentElement.innerHTML = testBodyHtml;
    document.documentElement.lang = 'fa';
    document.documentElement.dir = 'rtl';
    try {
      window.localStorage?.clear?.();
    } catch {
      // Ignore environments without localStorage
    }
  });

  it('defaults to Persian RTL, switches cleanly to English LTR, and renders all 12 pads', () => {
    const audio = new HandpanAudioEngine({
      contextFactory: createFakeAudioContext,
      fetchImpl: vi.fn(async () => ({ ok: false })),
    });
    const fakeCamera = { isActive: false, start: vi.fn(), stop: vi.fn() };
    const app = createAirHandpanApp({
      audioEngine: audio,
      cameraController: fakeCamera,
      initialLang: 'fa',
    });

    expect(document.documentElement.lang).toBe('fa');
    expect(document.documentElement.dir).toBe('rtl');
    expect(app.padButtons).toHaveLength(HANDPAN_NOTES.length);

    const langBtn = document.querySelector('#lang-btn');
    langBtn.click();
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.querySelector('#app-heading').textContent).toBe('Air Handpan');

    app.destroy();
  });

  it('plays notes via click and physical keyboard codes (even without camera) with synth fallback', async () => {
    const fakeCtx = createFakeAudioContext();
    const audio = new HandpanAudioEngine({
      contextFactory: () => fakeCtx,
      fetchImpl: vi.fn(async () => ({ ok: false })),
    });
    const playSpy = vi.spyOn(audio, 'playNote');
    const fakeCamera = { isActive: false, start: vi.fn(), stop: vi.fn() };
    const app = createAirHandpanApp({
      audioEngine: audio,
      cameraController: fakeCamera,
      initialLang: 'fa',
    });

    // Click Ding (D3)
    app.padButtons[0].click();
    expect(playSpy).toHaveBeenCalledWith(0, expect.any(Number));
    expect(app.padButtons[0].classList.contains('hit')).toBe(true);
    expect(document.querySelector('#active-note-badge').textContent).toContain('D3');

    // Keyboard shortcut KeyT -> D5 (index 11)
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', bubbles: true }));
    expect(playSpy).toHaveBeenCalledWith(11, expect.any(Number));
    expect(document.querySelector('#active-note-badge').textContent).toContain('D5');

    // Verify modal synth fallback created oscillators when manifest fetch failed
    await Promise.resolve();
    expect(fakeCtx.createOscillator).toHaveBeenCalled();

    app.destroy();
  });

  it('preloads and plays decoded sample buffers when manifest and samples succeed', async () => {
    const fakeCtx = createFakeAudioContext();
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).endsWith('manifest.json')) {
        return { ok: true, json: async () => ({ D3: 'D3.flac' }) };
      }
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) };
    });

    const audio = new HandpanAudioEngine({ contextFactory: () => fakeCtx, fetchImpl });
    const summary = await audio.preloadSamples();
    expect(summary.loaded).toBe(1);

    await audio.playNote(0, 0.85);
    expect(fakeCtx.createBufferSource).toHaveBeenCalledTimes(1);
    expect(fakeCtx.createOscillator).not.toHaveBeenCalled();
  });

  it('classifies camera failures accurately and shuts down camera tracks cleanly on stop/pagehide', async () => {
    expect(classifyCameraError({ name: 'NotAllowedError' })).toBe('PERMISSION_DENIED');
    expect(classifyCameraError({ name: 'NotFoundError' })).toBe('CAMERA_NOT_FOUND');
    expect(classifyCameraError({ name: 'NotReadableError' })).toBe('CAMERA_IN_USE');

    const stopTrack = vi.fn();
    const videoEl = document.querySelector('#video');
    videoEl.pause = vi.fn();
    const onError = vi.fn();
    const controller = new HandCameraController({ video: videoEl, onError });
    controller.stream = { getTracks: () => [{ stop: stopTrack }] };
    controller.running = true;

    controller.stop('user');
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(controller.running).toBe(false);
    expect(videoEl.srcObject).toBeNull();
  });

  it('keeps instrument playable after permission denial and stops camera on pagehide', async () => {
    const fakeCtx = createFakeAudioContext();
    const audio = new HandpanAudioEngine({
      contextFactory: () => fakeCtx,
      fetchImpl: vi.fn(async () => ({ ok: false })),
    });
    const playSpy = vi.spyOn(audio, 'playNote');

    const videoEl = document.querySelector('#video');
    videoEl.pause = vi.fn();
    const originalMediaDevices = navigator.mediaDevices;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => {
          const err = new Error('Denied');
          err.name = 'NotAllowedError';
          throw err;
        }),
      },
    });

    const app = createAirHandpanApp({ audioEngine: audio, initialLang: 'fa' });
    const stopSpy = vi.spyOn(app.cameraController, 'stop');

    document.querySelector('#camera-btn').click();
    await new Promise((resolve) => setTimeout(resolve, 10));

    const errorBanner = document.querySelector('#error-banner');
    expect(errorBanner.hidden).toBe(false);
    expect(errorBanner.textContent).toContain('دسترسی به دوربین رد شد');

    // Keyboard playback still works after camera failure
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', bubbles: true }));
    expect(playSpy).toHaveBeenCalledWith(1, expect.any(Number));

    // Pagehide triggers clean stop
    window.dispatchEvent(new Event('pagehide'));
    expect(stopSpy).toHaveBeenCalledWith('pagehide');

    app.destroy();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices,
    });
  });

  it('applies subtle pre-hit highlight on aimed pad and triggers audio on air strike', async () => {
    const fakeCtx = createFakeAudioContext();
    const audio = new HandpanAudioEngine({
      contextFactory: () => fakeCtx,
      fetchImpl: vi.fn(async () => ({ ok: false })),
    });
    const playSpy = vi.spyOn(audio, 'playNote');
    const fakeCamera = { isActive: true, start: vi.fn(), stop: vi.fn() };
    const app = createAirHandpanApp({
      audioEngine: audio,
      cameraController: fakeCamera,
      initialLang: 'fa',
    });

    const stageRect = { left: 0, top: 0, width: 800, height: 600 };
    const drumRect = { left: 130, top: 30, width: 540, height: 540 };
    const videoSize = { width: 640, height: 480 };
    const toLm = (lx, ly) => ({
      x: 1 - (drumRect.left + (lx / 100) * drumRect.width) / stageRect.width,
      y: (drumRect.top + (ly / 100) * drumRect.height) / stageRect.height,
    });

    const makeHandOver = (tipY) => {
      const ding = HANDPAN_NOTES[0];
      const palmX = ding.x + 6;
      const palmY = ding.y - 16;
      const pts = Array.from({ length: 21 }, () => toLm(palmX, palmY));
      pts[0] = toLm(palmX, palmY - 10);
      pts[5] = toLm(palmX - 6, palmY + 4);
      pts[9] = toLm(palmX - 1, palmY + 5);
      pts[17] = toLm(palmX + 7, palmY + 3);
      pts[8] = toLm(ding.x, tipY);
      return pts;
    };

    const overrides = { stageRect, drumRect, videoSize };

    // Hover over Ding -> pre-hit .pad-aimed class turns on without playing audio
    app.processTrackingFrame(
      { landmarks: [makeHandOver(58)], handedness: [[{ categoryName: 'Right' }]] },
      0,
      overrides,
    );
    app.processTrackingFrame(
      { landmarks: [makeHandOver(58)], handedness: [[{ categoryName: 'Right' }]] },
      33,
      overrides,
    );
    expect(app.padButtons[0].classList.contains('pad-aimed')).toBe(true);
    expect(playSpy).not.toHaveBeenCalled();

    // Brisk downward tap -> triggers Ding note with dynamics
    app.processTrackingFrame(
      { landmarks: [makeHandOver(62.5)], handedness: [[{ categoryName: 'Right' }]] },
      66,
      overrides,
    );
    expect(playSpy).toHaveBeenCalledWith(0, expect.any(Number));
    expect(app.padButtons[0].classList.contains('hit')).toBe(true);

    // No hands -> clears pre-hit highlight cleanly
    app.processTrackingFrame({ landmarks: [], handedness: [] }, 100, overrides);
    expect(app.padButtons[0].classList.contains('pad-aimed')).toBe(false);

    app.destroy();
  });
});
