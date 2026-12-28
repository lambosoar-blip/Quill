// A pretend Google and a pretend Apple catalogue, so the app can be tested without a key. `node test/google.js 8777`
const http = require('http');
const say = (text, more) => ({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP', ...more }], usageMetadata: { promptTokenCount: 2310, candidatesTokenCount: 140, thoughtsTokenCount: 60 } });
const grounded = text => say(text, { groundingMetadata: { webSearchQueries: ['new jazz albums December 2026'], groundingChunks: [{ web: { uri: 'https://example.com/review-one', title: 'example.com' } }, { web: { uri: 'https://example.org/list', title: 'example.org' } }], groundingSupports: [{ segment: { text }, groundingChunkIndices: [0, 1] }] } });
function answer(q, body) {
  const all = JSON.stringify(body || {}), tail = body && body.contents ? JSON.stringify(body.contents.slice(-1)) : '';
  if (/\/models\?/.test(q.url)) return { models: [] };
  if (/^\/music/.test(q.url)) {
    if (/Second/.test(q.url)) return { results: [] };
    return { results: [{ artistName: 'Sample Quartet', collectionName: 'First Light', releaseDate: '2026-12-11T00:00:00Z', collectionViewUrl: 'https://music.apple.com/', artworkUrl100: '' }] };
  }
  if (/google_search/.test(all)) return grounded('Sample Quartet released First Light on 11 December 2026.');
  if (/You did your task/.test(tail)) return say(JSON.stringify({ worth_telling: true, message: 'Two things from this week. **First Light** is the one I would start with: the reviewers keep coming back to how much space the drummer leaves [1]. The other is stranger, and I trust it less [2].', albums: [{ artist: 'Sample Quartet', title: 'First Light', label: 'Sample Records', why: 'A quiet record that reviewers call their most confident yet.', source: 1 }, { artist: 'Example Trio', title: 'Second Thoughts', label: '', why: 'Odd meters and tape loops; opinions are divided.', source: 2 }] }));
  if (/writing the diary/.test(tail)) return say(JSON.stringify({ entries: [{ date: '2020-01-01', time: '10:00', mood: 'restless', text: 'Two hours on one line of dialogue, and I put back the first version. The plant by the window has a new leaf, which I did nothing to deserve.' }], under_way: [{ name: 'The bass line', state: 'four bars, slowly, if nobody is listening' }, { name: 'The record player', state: 'still hums; the screwdriver has gone missing' }], curious_about: 'Who built the first double bass?', tell: '' }));
  if (/every morning/i.test(tail) && !/functionResponse/.test(tail)) return { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'save_task', args: { title: 'Morning weather', what: 'The weather today.', kind: 'search', every: 'day', time: '08:00' } }, thoughtSignature: 'YWJj' }] } }], usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 30 } };
  if (/functionResponse/.test(tail)) return say('Done. Every morning at eight, starting tomorrow.');
  return say('Good morning. I burnt the rice again last night, so breakfast is toast, and I am pretending that was the plan. How is the writing?');
}
let cut = false; // one line goes dead, as happens on real connections
http.createServer((q, r) => { let b = ''; q.on('data', d => { b += d; }); q.on('end', () => { let j = null; try { j = JSON.parse(b); } catch {} if (!cut && /Good morning/.test(b)) { cut = true; console.log('cut one line'); return q.socket.destroy(); } setTimeout(() => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(answer(q, j))); }, 150); }); }).listen(+process.argv[2] || 8777);
