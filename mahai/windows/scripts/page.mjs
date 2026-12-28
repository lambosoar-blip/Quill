// The Windows app shows the same page as the iPhone. This puts a copy of it where Tauri looks.
import { cpSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const from = fileURLToPath(new URL('../../', import.meta.url)), to = fileURLToPath(new URL('../page/', import.meta.url));
rmSync(to, { recursive: true, force: true }); mkdirSync(to);
for (const name of ['index.html', 'manifest.webmanifest', 'src', 'icons']) cpSync(from + name, to + name, { recursive: true });
