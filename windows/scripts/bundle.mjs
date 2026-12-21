// Builds the page: the bridge to the app, the page itself, and the proofreader's worker.
import { build } from 'esbuild';
import fs from 'fs';
import path from 'path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const app = path.join(root, 'app');
const common = { bundle: true, target: 'chrome120', logLevel: 'warning', legalComments: 'none' };
await build({ ...common, entryPoints: [path.join(root, 'src/bridge-tauri.js')], format: 'iife', outfile: path.join(app, 'bridge.js') });
await build({ ...common, entryPoints: [path.join(root, 'src/index.js')], format: 'iife', outfile: path.join(app, 'renderer.js') });
await build({ ...common, entryPoints: [path.join(root, 'src/gector/worker.js')], format: 'esm', outfile: path.join(app, 'gector-worker.js') });
fs.mkdirSync(path.join(app, 'ort'), { recursive: true });
for (const f of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) {
  fs.copyFileSync(path.join(root, 'node_modules/onnxruntime-web/dist', f), path.join(app, 'ort', f));
}
console.log('bundled');
