import { HANDPAN_NOTES } from './notes.js';

/**
 * Low-latency Web Audio handpan playback engine.
 * - Preloads and decodes authentic CC0 handpan recordings once from samples/manifest.json.
 * - Preserves soft and strong dynamics via velocity-sensitive gain & brightness shaping.
 * - Supports full polyphony (overlapping notes and fast two-hand rolls) through a master limiter.
 * - Falls back seamlessly to a resonant modal handpan synth if samples are unavailable or still loading.
 */
export class HandpanAudioEngine {
  constructor(options = {}) {
    this.notes = options.notes ?? HANDPAN_NOTES;
    this.manifestUrl = options.manifestUrl ?? './samples/manifest.json';
    this.samplesBaseUrl = options.samplesBaseUrl ?? './samples/';
    this.contextFactory = options.contextFactory ?? (() => new AudioContext());
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));

    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.buffers = new Map();
    this.loadPromise = null;
    this.loadedSampleCount = 0;
    this.sampleStatus = 'idle'; // 'idle' | 'loading' | 'samples' | 'partial' | 'synth'
    this.muted = false;
    this.volume = 0.9;
  }

  async ensureContext() {
    if (!this.ctx) {
      this.ctx = this.contextFactory();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -10;
      this.compressor.knee.value = 14;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.14;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  setVolume(value) {
    this.volume = Math.max(0, Math.min(1, Number(value) || 0));
    if (this.masterGain && !this.muted) {
      this.masterGain.gain.value = this.volume;
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain) {
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
    }
  }

  /**
   * Fetches and decodes all handpan recordings once. Safe to call repeatedly.
   */
  preloadSamples() {
    if (this.loadPromise) return this.loadPromise;
    this.sampleStatus = 'loading';

    this.loadPromise = (async () => {
      try {
        const ctx = await this.ensureContext();
        const manifestRes = await this.fetchImpl(this.manifestUrl);
        if (!manifestRes.ok) {
          this.sampleStatus = 'synth';
          return { status: this.sampleStatus, loaded: 0, total: this.notes.length };
        }
        const manifest = await manifestRes.json();
        const entries = Object.entries(manifest).filter(
          ([noteId, filename]) => typeof noteId === 'string' && typeof filename === 'string' && filename.length > 0,
        );
        if (entries.length === 0) {
          this.sampleStatus = 'synth';
          return { status: this.sampleStatus, loaded: 0, total: this.notes.length };
        }

        const results = await Promise.allSettled(
          entries.map(async ([noteId, filename]) => {
            const url = `${this.samplesBaseUrl}${encodeURIComponent(filename)}`;
            const res = await this.fetchImpl(url);
            if (!res.ok) throw new Error(`HTTP ${res.status} for ${filename}`);
            const arrayBuf = await res.arrayBuffer();
            const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
            this.buffers.set(noteId, audioBuf);
          }),
        );

        this.loadedSampleCount = results.filter((r) => r.status === 'fulfilled').length;
        if (this.loadedSampleCount === 0) {
          this.sampleStatus = 'synth';
        } else if (this.loadedSampleCount >= this.notes.length) {
          this.sampleStatus = 'samples';
        } else {
          this.sampleStatus = 'partial';
        }

        return {
          status: this.sampleStatus,
          loaded: this.loadedSampleCount,
          total: this.notes.length,
        };
      } catch (err) {
        console.warn('Handpan sample preload failed, using modal synth fallback:', err);
        this.sampleStatus = 'synth';
        return { status: this.sampleStatus, loaded: 0, total: this.notes.length };
      }
    })();

    return this.loadPromise;
  }

  /**
   * Plays a note immediately with velocity dynamics (0.15..1.0).
   */
  async playNote(noteIndex, velocity = 0.78) {
    const note = this.notes[noteIndex];
    if (!note) return false;

    const ctx = await this.ensureContext();
    const clampedVel = Math.max(0.15, Math.min(1, Number(velocity) || 0.78));
    const musicalGain = Math.pow(clampedVel, 1.35);
    const now = ctx.currentTime;

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(musicalGain, now);

    // Velocity-sensitive tone filter: soft touches stay warm; strong hits reveal metallic shimmer
    const toneFilter = ctx.createBiquadFilter();
    toneFilter.type = 'lowpass';
    toneFilter.frequency.setValueAtTime(1600 + Math.pow(clampedVel, 1.2) * 10500, now);
    toneFilter.Q.value = 0.6;

    toneFilter.connect(voiceGain);
    voiceGain.connect(this.compressor);

    const sampleBuffer = this.buffers.get(note.id);
    if (sampleBuffer) {
      const source = ctx.createBufferSource();
      source.buffer = sampleBuffer;
      // Micro pitch humanization (+-2 cents) keeps rapid rolls organic without phase phasing
      source.detune.value = (Math.random() - 0.5) * 4;
      source.connect(toneFilter);
      source.start(now);
      source.onended = () => {
        source.disconnect();
        toneFilter.disconnect();
        voiceGain.disconnect();
      };
      return true;
    }

    // Fallback: resonant modal handpan synthesis (fundamental + octave + compound fifth + subtle strike)
    const modes = note.isDing
      ? [
          [1.0, 0.42, 2.2],
          [2.0, 0.22, 1.3],
          [3.0, 0.14, 0.75],
          [4.04, 0.05, 0.22],
          [6.12, 0.025, 0.08],
        ]
      : [
          [1.0, 0.36, 1.7],
          [2.0, 0.19, 1.0],
          [3.0, 0.13, 0.55],
          [4.15, 0.04, 0.16],
          [7.02, 0.02, 0.06],
        ];

    let maxDecay = 0;
    for (const [ratio, modeGain, decay] of modes) {
      maxDecay = Math.max(maxDecay, decay);
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.frequency * ratio, now);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(modeGain, now + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      osc.connect(env);
      env.connect(toneFilter);
      osc.start(now);
      osc.stop(now + decay + 0.02);
    }

    setTimeout(() => {
      toneFilter.disconnect();
      voiceGain.disconnect();
    }, Math.ceil((maxDecay + 0.12) * 1000));

    return true;
  }
}
