/**
 * Pinned MediaPipe Hand Landmarker model URL (official float16 v1 release).
 * WASM runtime files are served from the same origin at ./mediapipe/wasm
 * from the pinned @mediapipe/tasks-vision package installed via npm.
 */
export const HAND_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export class CameraTrackerError extends Error {
  constructor(code, cause) {
    super(code);
    this.name = 'CameraTrackerError';
    this.code = code;
    this.cause = cause;
  }
}

export function classifyCameraError(error) {
  if (error instanceof CameraTrackerError) return error.code;
  const name = error?.name ?? '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'PERMISSION_DENIED';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return 'CAMERA_NOT_FOUND';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return 'CAMERA_IN_USE';
  }
  return 'MODEL_LOAD_FAILED';
}

export class HandCameraController {
  constructor(options = {}) {
    this.video = options.video;
    this.onFrame = options.onFrame;
    this.onStateChange = options.onStateChange ?? (() => {});
    this.onError = options.onError ?? (() => {});
    this.wasmBaseUrl =
      options.wasmBaseUrl ?? new URL('./mediapipe/wasm', window.location.href).href;
    this.modelUrl = options.modelUrl ?? HAND_LANDMARKER_MODEL_URL;

    this.landmarker = null;
    this.stream = null;
    this.rafId = 0;
    this.lastVideoTime = -1;
    this.running = false;
    this.starting = false;
  }

  get isActive() {
    return this.running || this.starting;
  }

  async #ensureLandmarker() {
    if (this.landmarker) return this.landmarker;
    try {
      const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
      const vision = await FilesetResolver.forVisionTasks(this.wasmBaseUrl);
      try {
        this.landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: this.modelUrl,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.52,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      } catch {
        // Graceful fallback to CPU delegate if WebGL/GPU delegate is unavailable
        this.landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: this.modelUrl,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.52,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      }
      return this.landmarker;
    } catch (error) {
      throw new CameraTrackerError('MODEL_LOAD_FAILED', error);
    }
  }

  async start() {
    if (this.starting || this.running) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      const err = new CameraTrackerError('INSECURE_CONTEXT');
      this.onError(err.code, err);
      throw err;
    }

    this.starting = true;
    this.onStateChange('loading-camera');

    let localStream = null;
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 60, min: 24 },
        },
        audio: false,
      });

      this.onStateChange('loading-model');
      await this.#ensureLandmarker();

      // If user clicked stop while camera/model was loading, clean up immediately
      if (!this.starting) {
        localStream.getTracks().forEach((track) => track.stop());
        return;
      }

      this.stream = localStream;
      for (const track of this.stream.getTracks()) {
        track.addEventListener('ended', () => {
          if (this.running) {
            this.stop('track-ended');
          }
        });
      }

      this.video.srcObject = this.stream;
      await this.video.play();

      this.starting = false;
      this.running = true;
      this.lastVideoTime = -1;
      this.onStateChange('live');
      this.rafId = requestAnimationFrame((time) => this.#tick(time));
    } catch (error) {
      if (localStream) {
        localStream.getTracks().forEach((track) => track.stop());
      }
      this.stop('error');
      const code = classifyCameraError(error);
      this.onError(code, error);
      throw new CameraTrackerError(code, error);
    }
  }

  #tick(time) {
    if (!this.running) return;
    try {
      if (
        this.video.readyState >= 2 &&
        this.video.videoWidth > 0 &&
        this.video.currentTime !== this.lastVideoTime
      ) {
        this.lastVideoTime = this.video.currentTime;
        const result = this.landmarker.detectForVideo(this.video, time);
        this.onFrame?.(result, time);
      }
      this.rafId = requestAnimationFrame((nextTime) => this.#tick(nextTime));
    } catch (error) {
      console.error('Hand tracking frame error:', error);
      this.stop('error');
      this.onError('TRACKING_RUNTIME_ERROR', error);
    }
  }

  stop(reason = 'user') {
    this.starting = false;
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.pause?.();
      this.video.srcObject = null;
    }
    this.lastVideoTime = -1;
    this.onStateChange(reason === 'track-ended' ? 'disconnected' : 'idle');
  }
}
