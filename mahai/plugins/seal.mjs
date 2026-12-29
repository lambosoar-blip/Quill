// After a change to a plugin: raise its version in list.json, then `node mahai/plugins/seal.mjs`. MahAi refuses a plugin that doesn't match its seal.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const here = new URL('./', import.meta.url), list = JSON.parse(readFileSync(new URL('list.json', here), 'utf8'));
for (const p of list.plugins) p.seal = createHash('sha256').update(readFileSync(new URL(p.file, here))).digest('hex');
writeFileSync(new URL('list.json', here), `${JSON.stringify(list, null, 1)}\n`);
