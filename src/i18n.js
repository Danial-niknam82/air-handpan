export const TRANSLATIONS = {
  fa: {
    lang: 'fa',
    dir: 'rtl',
    title: 'هنگ‌درام هوایی · Air Handpan',
    heading: 'هنگ‌درام هوایی',
    subtitle: 'گام ر مینور ۱۲ نتی · نواختن با دست مقابل دوربین، لمس، ماوس یا کیبورد',
    cameraStart: 'روشن کردن دوربین',
    cameraStop: 'خاموش کردن دوربین',
    cameraLoading: 'در حال آماده‌سازی دوربین…',
    langSwitchLabel: 'EN',
    langSwitchAria: 'تغییر زبان رابط کاربری به انگلیسی',
    handpanAlt: 'تصویر نمای بالای هنگ‌درام برنزی دوازده نتی در گام ر مینور',
    padAriaLabel: (note, key) => `نت ${note}، کلید کیبورد ${key}`,
    sensitivityLabel: 'حساسیت ضربه',
    sensitivityHint: 'مقدار بالاتر ضربه‌های آرام‌تر را تشخیص می‌دهد',
    sensitivityLow: 'محکم',
    sensitivityMid: 'متعادل',
    sensitivityHigh: 'بسیار حساس',
    volumeLabel: 'شدت صدا',
    muteAriaMute: 'قطع صدا',
    muteAriaUnmute: 'وصل صدا',
    keyHintsToggle: 'نمایش کلیدهای کیبورد',
    privacyNote: 'پردازش تصویر کاملاً روی دستگاه شما انجام می‌شود و هیچ ویدیویی ارسال نمی‌شود.',
    audioLoading: 'در حال بارگذاری صدای ضبط‌شده…',
    audioSamplesReady: 'صدای واقعی هنگ‌درام (CC0)',
    audioSynthFallback: 'حالت صدای سینت سایزر (پشتیبان)',
    statusReady: 'روی نت‌ها بزنید، از کلیدهای کیبورد استفاده کنید، یا دوربین را روشن کنید تا با ضربهٔ دست بنوازید.',
    statusLoadingCamera: 'در حال درخواست دسترسی به دوربین…',
    statusLoadingModel: 'در حال بارگذاری مدل تشخیص دست روی مرورگر…',
    statusLive: 'دوربین فعال است. انگشت را روی نت سریع پایین بیاورید و برای ضربهٔ بعدی بالا ببرید.',
    statusCameraOff: 'دوربین خاموش شد. همچنان می‌توانید با ماوس، لمس یا کیبورد بنوازید.',
    statusDisconnected: 'اتصال دوربین قطع شد. می‌توانید دوباره دوربین را روشن کنید یا با ماوس و کیبورد بنوازید.',
    statusTrackingLost: 'دستی در کادر دیده نمی‌شود — هر دو دست را مقابل دوربین قرار دهید.',
    trackingHands: (count) =>
      count === 1 ? '۱ دست شناسایی شد' : count >= 2 ? '۲ دست شناسایی شد' : 'دستی در کادر نیست',
    lastNotePrefix: 'نت فعال:',
    errors: {
      PERMISSION_DENIED:
        'دسترسی به دوربین رد شد. برای نواختن با دست، مجوز دوربین را در تنظیمات مرورگر فعال کنید؛ ساز با ماوس، لمس و کیبورد آماده است.',
      CAMERA_NOT_FOUND:
        'دوربینی روی این دستگاه پیدا نشد. همچنان می‌توانید با ماوس، لمس یا کیبورد بنوازید.',
      CAMERA_IN_USE:
        'دوربین توسط برنامهٔ دیگری در حال استفاده است. آن برنامه را ببندید و دوباره تلاش کنید.',
      INSECURE_CONTEXT:
        'مرورگر دسترسی به دوربین را فقط در آدرس امن (HTTPS یا localhost) مجاز می‌داند. نواختن با ماوس، لمس و کیبورد فعال است.',
      MODEL_LOAD_FAILED:
        'بارگذاری مدل تشخیص دست انجام نشد. اتصال اینترنت را بررسی کنید؛ ساز با ماوس، لمس و کیبورد همچنان کار می‌کند.',
      TRACKING_RUNTIME_ERROR:
        'خطایی در پردازش تصویر رخ داد و دوربین برای ایمنی متوقف شد. می‌توانید دوباره دوربین را روشن کنید.',
    },
    guideSummary: 'راهنمای نواختن، کلیدهای کیبورد و منابع صدا',
    guideCameraTitle: 'نواختن با دوربین',
    guideCameraBody:
      'دوربین را روشن کنید و در نور مناسب مقابل آن قرار بگیرید. برای زدن هر نت، نوک انگشت را با حرکت کوتاه و سریع به سمت پایین روی دایرهٔ نت ببرید و برای ضربهٔ بعدی کمی بالا بیاورید. از هر دو دست می‌توانید هم‌زمان برای آکورد یا ضربه‌های پیاپی سریع استفاده کنید.',
    guideKeyboardTitle: 'نقشهٔ کیبورد (حتی با کیبورد فارسی)',
    guideKeyboardBody:
      'چیدمان کلیدها مطابق دایرهٔ ساز است: ردیف بالا R (A4)، T (D5)، Y (C5) · ردیف میانی D (F4)، F (F3)، G (G3)، H (G4) · پایین‌تر S (D4)، J (E4) · ردیف پایین X (A3)، V یا B (دینگ D3)، N (C4).',
    guideCreditsTitle: 'منابع صوتی و بصری',
    guideCreditsBody:
      'نمونه‌های صوتی واقعی هنگ‌درام از مجموعهٔ HandPan 1st model اثر GAMEDRIX974 در Freesound با مجوز مالکیت عمومی (CC0 1.0) گرفته و بهینه‌سازی شده‌اند. تصویر هنگ‌درام اختصاصی و بدون نشان تجاری برای این پروژه تولید شده است.',
    footerScale: 'گام D Minor · ۱۲ نت',
    footerPrivacy: 'پردازش محلی روی دستگاه',
  },
  en: {
    lang: 'en',
    dir: 'ltr',
    title: 'Air Handpan · Virtual Camera Handpan',
    heading: 'Air Handpan',
    subtitle: '12-note D Minor scale · Play via mirrored webcam hand strikes, touch, mouse, or keyboard',
    cameraStart: 'Start Camera',
    cameraStop: 'Stop Camera',
    cameraLoading: 'Starting camera…',
    langSwitchLabel: 'فا',
    langSwitchAria: 'Switch interface language to Persian',
    handpanAlt: 'Overhead view of a 12-note bronze handpan tuned in D Minor',
    padAriaLabel: (note, key) => `Note ${note}, keyboard key ${key}`,
    sensitivityLabel: 'Strike sensitivity',
    sensitivityHint: 'Higher values trigger on lighter downward taps',
    sensitivityLow: 'Firm',
    sensitivityMid: 'Balanced',
    sensitivityHigh: 'Light',
    volumeLabel: 'Volume',
    muteAriaMute: 'Mute audio',
    muteAriaUnmute: 'Unmute audio',
    keyHintsToggle: 'Show keyboard keys',
    privacyNote: 'All camera frames stay on your device — no video is ever uploaded.',
    audioLoading: 'Loading recorded samples…',
    audioSamplesReady: 'Authentic handpan audio (CC0)',
    audioSynthFallback: 'Modal synth fallback audio',
    statusReady: 'Tap any tone field, use keyboard keys, or start the camera to strike notes in mid-air.',
    statusLoadingCamera: 'Requesting camera permission…',
    statusLoadingModel: 'Loading on-device hand tracking model…',
    statusLive: 'Camera live. Flick a fingertip quickly downward onto a tone field, then lift to rearm.',
    statusCameraOff: 'Camera stopped. Mouse, touch, and keyboard remain playable.',
    statusDisconnected: 'Camera stream ended. Restart the camera or keep playing with pointer, touch, or keyboard.',
    statusTrackingLost: 'No hands in view — hold one or both hands in front of the camera.',
    trackingHands: (count) =>
      count === 1 ? '1 hand tracked' : count >= 2 ? '2 hands tracked' : 'No hands in view',
    lastNotePrefix: 'Active note:',
    errors: {
      PERMISSION_DENIED:
        'Camera permission was denied. Enable camera access in your browser settings to play with hands; pointer, touch, and keyboard still work.',
      CAMERA_NOT_FOUND:
        'No camera was found on this device. You can still play with mouse, touch, or keyboard.',
      CAMERA_IN_USE:
        'Your camera appears to be in use by another app. Close it and try again.',
      INSECURE_CONTEXT:
        'Camera access requires a secure context (HTTPS or localhost). Pointer, touch, and keyboard remain playable.',
      MODEL_LOAD_FAILED:
        'Could not load the hand-tracking model. Check your network connection; pointer, touch, and keyboard still work.',
      TRACKING_RUNTIME_ERROR:
        'Hand tracking encountered a runtime error and the camera was stopped safely. Try starting the camera again.',
    },
    guideSummary: 'Playing guide, keyboard map & media credits',
    guideCameraTitle: 'Playing with your webcam',
    guideCameraBody:
      'Start the camera in good lighting. To strike a note, flick a fingertip briskly downward onto a tone field and lift slightly to rearm. Use both hands for chords and fast alternating rolls.',
    guideKeyboardTitle: 'Keyboard layout (physical key positions)',
    guideKeyboardBody:
      'Keys mirror the circular layout: top row R (A4), T (D5), Y (C5) · middle row D (F4), F (F3), G (G3), H (G4) · lower sides S (D4), J (E4) · bottom row X (A3), V or B (Ding D3), N (C4).',
    guideCreditsTitle: 'Audio & visual credits',
    guideCreditsBody:
      'Recorded handpan samples are adapted from the CC0 1.0 Public Domain "HandPan 1st model" pack by GAMEDRIX974 on Freesound. The unbranded overhead handpan artwork was created specifically for this project.',
    footerScale: 'D Minor · 12 notes',
    footerPrivacy: 'On-device processing',
  },
};

export function loadSavedLanguage() {
  try {
    const saved = localStorage.getItem('air-handpan-lang');
    if (saved === 'en' || saved === 'fa') return saved;
  } catch {
    // Ignore storage errors in private browsing
  }
  return 'fa';
}

export function saveLanguage(lang) {
  try {
    localStorage.setItem('air-handpan-lang', lang);
  } catch {
    // Ignore storage errors
  }
}
