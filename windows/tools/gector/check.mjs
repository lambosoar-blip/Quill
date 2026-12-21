// Checks Quill's JavaScript GECToR against the Python original, on the converted model.
//   node check.mjs GECTOR_DIR
import fs from 'fs';
import path from 'path';
import ort from 'onnxruntime-node';
import { Bpe } from '../../src/gector/bpe.js';
import { GectorEngine } from '../../src/gector/engine.js';
import { splitWords, fixesFrom } from '../../src/gector/words.js';

const dir = process.argv[2];
const read = (n) => fs.readFileSync(path.join(dir, n), 'utf8');
const meta = JSON.parse(read('meta.json'));
const labels = JSON.parse(read('labels.json'));
const verbs = JSON.parse(read('verbs.json'));
const bpe = new Bpe(JSON.parse(read('vocab.json')), read('merges.txt'), { $START: meta.startId });
const session = await ort.InferenceSession.create(path.join(dir, 'gector.onnx'));
const run = async (ids, mask, B, T) => {
  const out = await session.run({ input_ids: new ort.Tensor('int64', ids, [B, T]), attention_mask: new ort.Tensor('int64', mask, [B, T]) });
  return { labels: out.logits_labels.data, d: out.logits_d.data };
};
const engine = new GectorEngine({ run, bpe, labels, verbs, meta });
const ref = JSON.parse(read('reference.json'));
let bad = 0;
for (const r of ref) {
  const { ids } = bpe.encodeWords(['$START'].concat(r.src.split(' ')), meta.maxLength);
  if (JSON.stringify(ids) !== JSON.stringify(r.ids)) { bad++; console.log('TOKENS DIFFER', r.src, ids, r.ids); }
}
const t0 = Date.now();
const out = await engine.correct(ref.map((r) => r.src.split(' ')));
const ms = Date.now() - t0;
let agree = 0;
ref.forEach((r, i) => {
  const got = out[i].join(' ');
  if (got === r.int8) agree++; else console.log('DIFFERS', r.src, '| js:', got, '| python:', r.int8);
});
console.log(`tokenizer differences: ${bad}; JS agrees with Python on ${agree}/${ref.length}; ${ms} ms for ${ref.length} sentences`);
// the full path Quill uses: raw sentence -> fixes
for (const s of ['Their was a cat sleeping on the the windowsill.', '\u201cHello,\u201d she said, and walk away.', 'She go to the market every days.']) {
  const words = splitWords(s);
  const [fixed] = await engine.correct([words.map((w) => w.norm)]);
  console.log(s, '=>', JSON.stringify(fixesFrom(s, words, fixed)));
}
if (bad || agree < ref.length - 1) process.exit(1);
