import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const MEDIAPIPE_WASM_SRC = path.resolve(
  process.cwd(),
  'node_modules/@mediapipe/tasks-vision/wasm',
);
const MEDIAPIPE_WASM_FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
];

function mediaPipeWasmPlugin() {
  return {
    name: 'mediapipe-wasm-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0];
        const match = cleanUrl.match(/\/mediapipe\/wasm\/([^/]+)$/);
        if (!match) return next();
        const filename = match[1];
        if (!MEDIAPIPE_WASM_FILES.includes(filename)) return next();
        const filePath = path.join(MEDIAPIPE_WASM_SRC, filename);
        if (!fs.existsSync(filePath)) return next();
        res.setHeader(
          'Content-Type',
          filename.endsWith('.wasm') ? 'application/wasm' : 'application/javascript; charset=utf-8',
        );
        fs.createReadStream(filePath).pipe(res);
      });
    },
    writeBundle(options) {
      const outDir = options.dir || path.resolve(process.cwd(), 'dist');
      const targetDir = path.join(outDir, 'mediapipe', 'wasm');
      fs.mkdirSync(targetDir, { recursive: true });
      for (const filename of MEDIAPIPE_WASM_FILES) {
        const src = path.join(MEDIAPIPE_WASM_SRC, filename);
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(targetDir, filename));
        }
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [mediaPipeWasmPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.js'],
  },
});
