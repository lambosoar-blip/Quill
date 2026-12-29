// The Windows app shows the same page as the iPhone. This puts a copy of it where Tauri looks.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const from = fileURLToPath(new URL('../../', import.meta.url)), to = fileURLToPath(new URL('../page/', import.meta.url));
rmSync(to, { recursive: true, force: true }); mkdirSync(to);
for (const name of ['index.html', 'manifest.webmanifest', 'src', 'icons']) cpSync(from + name, to + name, { recursive: true });
// The security policy is Tauri's own there (tauri.conf.json); two would get in each other's way.
const page = readFileSync(`${to}index.html`, 'utf8'), less = page.replace(/<!-- What this page may load[^]*?-->\s*<meta http-equiv="Content-Security-Policy"[^>]*>\s*/, '');
if (less === page) throw new Error('The security policy was not found in index.html');
writeFileSync(`${to}index.html`, less);
