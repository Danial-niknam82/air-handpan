# Air Handpan · هنگ‌درام هوایی

A bilingual, 12-note D minor handpan you can play in your browser. Tap the notes with a mouse, touch, or keyboard, or turn on the webcam and play with your hands in the air.

## Run locally

Requires Node.js 22.12+.

```sh
npm ci
npm run dev
```

Open the Local URL printed by Vite. Select **Enable camera** to try air play. Move a fingertip over a note, tap down, then lift to play again. Adjust strike sensitivity for lighter or firmer gestures. Enable **Show keys** to see the keyboard mapping.

The webcam feed is processed on your device. The hand-tracking model is downloaded when needed. Camera access requires localhost or HTTPS.

## Development

```sh
npm test
npm run lint
npm run build
npm run preview
```

Deploy the generated `dist/` directory to a static host. The build uses relative asset paths for project subdirectories.

## Audio and artwork

Handpan recordings are adapted from [HandPan 1st model by GAMEDRIX974](https://freesound.org/people/GAMEDRIX974/packs/33041/) under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The overhead handpan artwork was created for this project.

## راه‌اندازی سریع

در پوشهٔ پروژه `npm ci` و سپس `npm run dev` را اجرا کن و آدرس Local را در مرورگر باز کن. برای نواختن روی نت‌ها کلیک کن یا کلیدهای نمایش‌داده‌شده را بزن. برای نواختن با دست، دوربین را روشن کن و نوک انگشت را روی نت پایین بزن. حساسیت ضربه از داخل صفحه تنظیم می‌شود.
