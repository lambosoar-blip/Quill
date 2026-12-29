// The planning as one file that opens from anywhere, also from the Downloads folder: node mahai/calendar/single.mjs "MahAi Planning.html"
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const here = new URL('./', import.meta.url), { buildSync } = createRequire(new URL('../../sync-service/package.json', here))('esbuild');
const read = name => readFileSync(new URL(name, here), 'utf8'), seal = text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const script = buildSync({ entryPoints: [new URL('calendar.js', here).pathname], bundle: true, format: 'iife', minify: true, write: false, charset: 'ascii', target: 'es2022' }).outputFiles[0].text.replace(/<\/script/gi, '<\\/script'), style = read('../src/planning.css') + read('calendar.css');
// It may run only this script, and speak only with the sync service.
const policy = `default-src 'none'; script-src ${seal(script)}; style-src ${seal(style)}; connect-src https://quill.lambosoar.workers.dev${process.argv[3] ? ` ${process.argv[3]}` : ''}; form-action 'none'; base-uri 'none'`;
writeFileSync(process.argv[2], read('index.html').replace('<!-- policy -->', () => `<meta http-equiv="Content-Security-Policy" content="${policy}">\n<meta name="referrer" content="no-referrer">`)
  .replace(/<link rel="stylesheet" href="..\/src\/planning.css">\s*<link rel="stylesheet" href="calendar.css">/, () => `<style>${style}</style>`).replace('<script type="module" src="calendar.js"></script>', () => `<script>${script}</script>`));
