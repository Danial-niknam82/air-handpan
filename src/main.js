import { HANDPAN_NOTES, KEY_CODE_TO_NOTE_INDEX } from './notes.js';
import { TRANSLATIONS, loadSavedLanguage, saveLanguage } from './i18n.js';
import { HandpanAudioEngine } from './audio-engine.js';
import { HandStrikeDetector } from './strike-detector.js';
import { HandCameraController } from './hand-tracker.js';

/**
 * Mounts the interactive Air Handpan application inside a root document/container.
 * Exported so unit and integration tests can mount cleanly in happy-dom.
 */
export function createAirHandpanApp(options = {}) {
  const doc = options.document ?? document;
  const win = options.window ?? window;

  const stage = doc.querySelector('#stage');
  const video = doc.querySelector('#video');
  const drum = doc.querySelector('#drum');
  const drumImage = doc.querySelector('#drum-image');
  const padsContainer = doc.querySelector('#pads');
  const fingersLayer = doc.querySelector('#fingers');
  const cameraBtn = doc.querySelector('#camera-btn');
  const cameraBtnText = doc.querySelector('#camera-btn-text');
  const langBtn = doc.querySelector('#lang-btn');
  const statusEl = doc.querySelector('#status');
  const alertEl = doc.querySelector('#error-banner');
  const trackingPill = doc.querySelector('#tracking-pill');
  const trackingPillText = doc.querySelector('#tracking-pill-text');
  const audioBadge = doc.querySelector('#audio-badge');
  const activeNoteBadge = doc.querySelector('#active-note-badge');
  const sensitivityInput = doc.querySelector('#sensitivity');
  const sensitivityValueEl = doc.querySelector('#sensitivity-value');
  const volumeInput = doc.querySelector('#volume');
  const muteBtn = doc.querySelector('#mute-btn');
  const keyHintsCheckbox = doc.querySelector('#show-keys');

  const audioEngine = options.audioEngine ?? new HandpanAudioEngine({ notes: HANDPAN_NOTES });
  const detector =
    options.detector ??
    new HandStrikeDetector({
      notes: HANDPAN_NOTES,
      sensitivity: Number(sensitivityInput?.value ?? 60),
    });

  let currentLang = options.initialLang ?? loadSavedLanguage();
  let cameraState = 'idle'; // 'idle' | 'loading-camera' | 'loading-model' | 'live' | 'disconnected'
  let lastErrorCode = null;
  let lastHandCount = 0;
  let noHandsSince = null;
  let trackingLostAnnounced = false;
  let lastPlayedNote = null;
  let sampleLoadStarted = false;
  const padAnimations = new Map();
  const activeKeyCodes = new Set();
  const aimedPads = new Set();

  const t = () => TRANSLATIONS[currentLang] ?? TRANSLATIONS.fa;

  function setStatus(message, isError = false) {
    if (isError && alertEl) {
      alertEl.textContent = message;
      alertEl.hidden = false;
    } else if (alertEl && !isError) {
      alertEl.hidden = true;
      alertEl.textContent = '';
    }
    if (statusEl && !isError) {
      statusEl.textContent = message;
    }
  }

  function updateAudioBadge() {
    if (!audioBadge) return;
    const dict = t();
    if (audioEngine.sampleStatus === 'samples' || audioEngine.sampleStatus === 'partial') {
      audioBadge.textContent = dict.audioSamplesReady;
      audioBadge.dataset.mode = 'samples';
    } else if (audioEngine.sampleStatus === 'loading') {
      audioBadge.textContent = dict.audioLoading;
      audioBadge.dataset.mode = 'loading';
    } else if (audioEngine.sampleStatus === 'synth') {
      audioBadge.textContent = dict.audioSynthFallback;
      audioBadge.dataset.mode = 'synth';
    } else {
      audioBadge.textContent = dict.audioSamplesReady;
      audioBadge.dataset.mode = 'ready';
    }
  }

  function updateRangeProgressFallback(input) {
    if (!input) return;
    const min = Number(input.min || 0);
    const max = Number(input.max || 100);
    const val = Number(input.value || 0);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    input.style.setProperty('--progress', `${pct}%`);
  }

  function updateSensitivityLabel() {
    if (!sensitivityInput || !sensitivityValueEl) return;
    const dict = t();
    const val = Number(sensitivityInput.value);
    const band =
      val < 34 ? dict.sensitivityLow : val > 67 ? dict.sensitivityHigh : dict.sensitivityMid;
    sensitivityValueEl.textContent = `${val}% · ${band}`;
    updateRangeProgressFallback(sensitivityInput);
  }

  function updateTrackingPill() {
    if (!trackingPill || !trackingPillText) return;
    const dict = t();
    const isLive = cameraState === 'live';
    trackingPill.hidden = !isLive;
    if (!isLive) return;
    trackingPill.dataset.hands = String(lastHandCount);
    trackingPillText.textContent = dict.trackingHands(lastHandCount);
  }

  function updateCameraButton() {
    if (!cameraBtn || !cameraBtnText) return;
    const dict = t();
    const loading = cameraState === 'loading-camera' || cameraState === 'loading-model';
    const live = cameraState === 'live';
    cameraBtn.disabled = loading;
    cameraBtn.setAttribute('aria-pressed', String(live));
    cameraBtn.dataset.state = cameraState;
    cameraBtnText.textContent = loading
      ? dict.cameraLoading
      : live
        ? dict.cameraStop
        : dict.cameraStart;
  }

  function updateActiveNoteBadge() {
    if (!activeNoteBadge) return;
    const dict = t();
    if (!lastPlayedNote) {
      activeNoteBadge.hidden = true;
      return;
    }
    activeNoteBadge.hidden = false;
    activeNoteBadge.innerHTML = `<span class="badge-prefix">${dict.lastNotePrefix}</span> <strong dir="ltr">${lastPlayedNote}</strong>`;
  }

  function updateMuteButton() {
    if (!muteBtn) return;
    const dict = t();
    muteBtn.setAttribute('aria-pressed', String(audioEngine.muted));
    muteBtn.setAttribute('aria-label', audioEngine.muted ? dict.muteAriaUnmute : dict.muteAriaMute);
    muteBtn.dataset.muted = String(audioEngine.muted);
  }

  // Build the 12 interactive tone field pads
  const padButtons = HANDPAN_NOTES.map((note, index) => {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = note.isDing ? 'pad pad-ding' : 'pad';
    button.dataset.note = note.id;
    button.dataset.index = String(index);
    button.style.left = `${note.x}%`;
    button.style.top = `${note.y}%`;
    button.style.setProperty('--pad-size', `${note.size}%`);

    const noteSpan = doc.createElement('span');
    noteSpan.className = 'pad-note';
    noteSpan.textContent = note.label;

    const keySpan = doc.createElement('span');
    keySpan.className = 'pad-key';
    keySpan.setAttribute('aria-hidden', 'true');
    keySpan.textContent = note.keyLabel;

    button.append(noteSpan, keySpan);

    // Use pointerdown for ultra-low-latency mouse & touch response, plus click fallback for keyboard Enter/Space on focused pad
    let lastPointerTrigger = -Infinity;
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== undefined && event.button !== 0 && event.pointerType === 'mouse') return;
      lastPointerTrigger = performance.now();
      const pressure = typeof event.pressure === 'number' && event.pressure > 0 ? event.pressure : 0.72;
      const velocity = Math.max(0.45, Math.min(1, 0.55 + pressure * 0.45));
      triggerNote(index, velocity);
    });

    button.addEventListener('click', () => {
      // Avoid double-trigger right after pointerdown; still handles keyboard Space/Enter and programmatic click()
      if (performance.now() - lastPointerTrigger < 320) return;
      triggerNote(index, 0.8);
    });

    padsContainer.append(button);
    return button;
  });

  function applyTranslations() {
    const dict = t();
    doc.documentElement.lang = dict.lang;
    doc.documentElement.dir = dict.dir;
    doc.title = dict.title;

    const textBindings = [
      ['#app-heading', dict.heading],
      ['#app-subtitle', dict.subtitle],
      ['#sensitivity-label', dict.sensitivityLabel],
      ['#sensitivity-hint', dict.sensitivityHint],
      ['#volume-label', dict.volumeLabel],
      ['#show-keys-label', dict.keyHintsToggle],
      ['#privacy-note', dict.privacyNote],
      ['#guide-summary', dict.guideSummary],
      ['#guide-camera-title', dict.guideCameraTitle],
      ['#guide-camera-body', dict.guideCameraBody],
      ['#guide-keyboard-title', dict.guideKeyboardTitle],
      ['#guide-keyboard-body', dict.guideKeyboardBody],
      ['#guide-credits-title', dict.guideCreditsTitle],
      ['#guide-credits-body', dict.guideCreditsBody],
      ['#footer-scale', dict.footerScale],
      ['#footer-privacy', dict.footerPrivacy],
    ];

    for (const [selector, value] of textBindings) {
      const el = doc.querySelector(selector);
      if (el) el.textContent = value;
    }

    if (drumImage) drumImage.alt = dict.handpanAlt;
    if (langBtn) {
      langBtn.textContent = dict.langSwitchLabel;
      langBtn.setAttribute('aria-label', dict.langSwitchAria);
    }

    padButtons.forEach((button, index) => {
      const note = HANDPAN_NOTES[index];
      button.setAttribute('aria-label', dict.padAriaLabel(note.label, note.keyLabel));
    });

    updateCameraButton();
    updateSensitivityLabel();
    updateTrackingPill();
    updateAudioBadge();
    updateActiveNoteBadge();
    updateMuteButton();

    if (lastErrorCode && dict.errors[lastErrorCode]) {
      setStatus(dict.errors[lastErrorCode], true);
    } else if (cameraState === 'live') {
      setStatus(trackingLostAnnounced ? dict.statusTrackingLost : dict.statusLive, false);
    } else if (cameraState === 'loading-camera') {
      setStatus(dict.statusLoadingCamera, false);
    } else if (cameraState === 'loading-model') {
      setStatus(dict.statusLoadingModel, false);
    } else if (cameraState === 'disconnected') {
      setStatus(dict.statusDisconnected, false);
    } else {
      setStatus(dict.statusReady, false);
    }
  }

  function startSamplePreload() {
    if (sampleLoadStarted) return;
    sampleLoadStarted = true;
    updateAudioBadge();
    audioEngine.preloadSamples().then(() => {
      updateAudioBadge();
    });
  }

  function animatePad(noteIndex, velocity) {
    const pad = padButtons[noteIndex];
    if (!pad) return;
    pad.style.setProperty('--hit-intensity', String(Math.max(0.35, Math.min(1, velocity))));
    pad.classList.remove('hit');
    // Force reflow so rapid rolls retrigger the ripple cleanly
    void pad.offsetWidth;
    pad.classList.add('hit');
    clearTimeout(padAnimations.get(noteIndex));
    padAnimations.set(
      noteIndex,
      setTimeout(() => {
        pad.classList.remove('hit');
      }, 240),
    );
  }

  async function triggerNote(noteIndex, velocity = 0.8) {
    const note = HANDPAN_NOTES[noteIndex];
    if (!note) return false;
    startSamplePreload();
    lastPlayedNote = note.label;
    updateActiveNoteBadge();
    animatePad(noteIndex, velocity);
    try {
      await audioEngine.playNote(noteIndex, velocity);
      return true;
    } catch (err) {
      console.warn('Audio playback error:', err);
      return false;
    }
  }

  function renderMarkers(markers) {
    if (!fingersLayer) return;
    if (!markers.length) {
      if (fingersLayer.childElementCount > 0) {
        fingersLayer.replaceChildren();
      }
      return;
    }
    const fragment = doc.createDocumentFragment();
    for (const marker of markers) {
      const dot = doc.createElement('span');
      const isRight = String(marker.handLabel).toLowerCase() === 'right';
      dot.className = `tip ${isRight ? 'tip-right' : 'tip-left'}${marker.active ? ' tip-strike' : ''}${marker.overNote !== -1 ? ' tip-over' : ''}`;
      dot.style.transform = `translate3d(${marker.x.toFixed(1)}px, ${marker.y.toFixed(1)}px, 0)`;
      fragment.append(dot);
    }
    fingersLayer.replaceChildren(fragment);
  }

  function renderAimedPads(hoveredNotes = []) {
    const nextAimed = new Set(hoveredNotes);
    for (const prevIndex of aimedPads) {
      if (!nextAimed.has(prevIndex)) {
        padButtons[prevIndex]?.classList.remove('pad-aimed');
        aimedPads.delete(prevIndex);
      }
    }
    for (const nextIndex of nextAimed) {
      if (!aimedPads.has(nextIndex)) {
        padButtons[nextIndex]?.classList.add('pad-aimed');
        aimedPads.add(nextIndex);
      }
    }
  }

  function processTrackingFrame(result, time, overrides = null) {
    if (!stage || !drum || !video) return null;
    const stageRect = overrides?.stageRect ?? stage.getBoundingClientRect();
    const drumAbsRect = overrides?.drumRect ?? drum.getBoundingClientRect();
    const drumRect = overrides?.drumRect
      ? drumAbsRect
      : {
          left: drumAbsRect.left - stageRect.left,
          top: drumAbsRect.top - stageRect.top,
          width: drumAbsRect.width,
          height: drumAbsRect.height,
        };
    const videoSize = overrides?.videoSize ?? {
      width: video.videoWidth,
      height: video.videoHeight,
    };

    const frameOutput = detector.processFrame(result, {
      time,
      videoSize,
      stageSize: { width: stageRect.width, height: stageRect.height },
      drumRect,
    });

    const { hits, markers, hoveredNotes, handCount } = frameOutput;
    renderMarkers(markers);
    renderAimedPads(hoveredNotes);

    if (handCount !== lastHandCount) {
      lastHandCount = handCount;
      updateTrackingPill();
    }

    if (handCount === 0) {
      noHandsSince = noHandsSince ?? time;
      if (!trackingLostAnnounced && time - noHandsSince > 1400) {
        trackingLostAnnounced = true;
        setStatus(t().statusTrackingLost, false);
      }
    } else {
      noHandsSince = null;
      if (trackingLostAnnounced) {
        trackingLostAnnounced = false;
        setStatus(t().statusLive, false);
      }
    }

    for (const hit of hits) {
      triggerNote(hit.noteIndex, hit.velocity);
    }

    return frameOutput;
  }

  const cameraController =
    options.cameraController ??
    new HandCameraController({
      video,
      onStateChange(nextState) {
        cameraState = nextState;
        const dict = t();
        if (nextState === 'live') {
          lastErrorCode = null;
          lastHandCount = 0;
          noHandsSince = performance.now();
          trackingLostAnnounced = false;
          stage?.classList.add('live');
          setStatus(dict.statusLive, false);
        } else {
          stage?.classList.remove('live');
          detector.reset();
          renderMarkers([]);
          renderAimedPads([]);
          lastHandCount = 0;
          noHandsSince = null;
          trackingLostAnnounced = false;
          if (nextState === 'loading-camera') {
            lastErrorCode = null;
            setStatus(dict.statusLoadingCamera, false);
          } else if (nextState === 'loading-model') {
            setStatus(dict.statusLoadingModel, false);
          } else if (nextState === 'disconnected') {
            setStatus(dict.statusDisconnected, false);
          }
        }
        updateCameraButton();
        updateTrackingPill();
      },
      onError(code) {
        lastErrorCode = code;
        const dict = t();
        setStatus(dict.errors[code] ?? dict.errors.MODEL_LOAD_FAILED, true);
        updateCameraButton();
        updateTrackingPill();
      },
      onFrame(result, time) {
        processTrackingFrame(result, time);
      },
    });

  // Event listeners
  cameraBtn?.addEventListener('click', async () => {
    if (cameraController.isActive) {
      cameraController.stop('user');
      lastErrorCode = null;
      setStatus(t().statusCameraOff, false);
      return;
    }
    startSamplePreload();
    try {
      await cameraController.start();
    } catch {
      // Handled gracefully through onError
    }
  });

  langBtn?.addEventListener('click', () => {
    currentLang = currentLang === 'fa' ? 'en' : 'fa';
    saveLanguage(currentLang);
    applyTranslations();
  });

  sensitivityInput?.addEventListener('input', () => {
    detector.setSensitivity(Number(sensitivityInput.value));
    updateSensitivityLabel();
  });

  volumeInput?.addEventListener('input', () => {
    const val = Number(volumeInput.value) / 100;
    audioEngine.setVolume(val);
    if (val > 0 && audioEngine.muted) {
      audioEngine.setMuted(false);
      updateMuteButton();
    }
    updateRangeProgressFallback(volumeInput);
  });

  muteBtn?.addEventListener('click', () => {
    audioEngine.setMuted(!audioEngine.muted);
    updateMuteButton();
  });

  keyHintsCheckbox?.addEventListener('change', () => {
    stage?.classList.toggle('hide-key-hints', !keyHintsCheckbox.checked);
  });

  // Keyboard fallback playback (uses physical KeyboardEvent.code so Persian keyboard layout works seamlessly)
  function onKeyDown(event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const noteIndex = KEY_CODE_TO_NOTE_INDEX[event.code];
    if (noteIndex === undefined) return;
    if (event.repeat || activeKeyCodes.has(event.code)) return;

    activeKeyCodes.add(event.code);
    event.preventDefault();
    const velocity = event.shiftKey ? 0.96 : 0.78;
    triggerNote(noteIndex, velocity);
  }

  function onKeyUp(event) {
    activeKeyCodes.delete(event.code);
  }

  function onPageHide() {
    cameraController.stop('pagehide');
  }

  function onVisibilityChange() {
    if (doc.visibilityState === 'hidden' && cameraController.isActive) {
      cameraController.stop('hidden');
    }
  }

  doc.addEventListener('keydown', onKeyDown);
  doc.addEventListener('keyup', onKeyUp);
  win.addEventListener('pagehide', onPageHide);
  doc.addEventListener('visibilitychange', onVisibilityChange);

  // First user interaction unlocks Web Audio and preloads CC0 samples immediately
  const unlockOnce = () => startSamplePreload();
  doc.addEventListener('pointerdown', unlockOnce, { once: true });
  doc.addEventListener('keydown', unlockOnce, { once: true });

  updateRangeProgressFallback(volumeInput);
  applyTranslations();

  return {
    audioEngine,
    detector,
    cameraController,
    padButtons,
    triggerNote,
    processTrackingFrame,
    setLanguage(lang) {
      if (lang === 'fa' || lang === 'en') {
        currentLang = lang;
        applyTranslations();
      }
    },
    destroy() {
      cameraController.stop('destroy');
      renderAimedPads([]);
      doc.removeEventListener('keydown', onKeyDown);
      doc.removeEventListener('keyup', onKeyUp);
      win.removeEventListener('pagehide', onPageHide);
      doc.removeEventListener('visibilitychange', onVisibilityChange);
      for (const timer of padAnimations.values()) clearTimeout(timer);
      padAnimations.clear();
    },
  };
}

// Auto-boot in browser runtime (skipped during unit tests where #stage is absent)
if (typeof document !== 'undefined' && document.querySelector('#stage')) {
  createAirHandpanApp();
}
