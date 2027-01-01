// A pretend Gemini and a pretend Claude in one, for Easel and for steering: `node test/ai.js 8777 [log file]`.
// MAYA_API=http://…:8777/ and MAYA_CLAUDE=http://…:8777/claude. Drawings are streamed, a few words at a time, from Easel's own samples.
// What the user writes decides which tool is called: see SAY. {"tool": …} in a message calls that tool with what follows.
const http = require('http'), fs = require('fs'), path = require('path');
const STARTERS = new Function(fs.readFileSync(path.join(__dirname, '../apps/easel/designs.js'), 'utf8') + ';return STARTERS')();
const LOG = process.argv[3], log = o => LOG && fs.appendFileSync(LOG, JSON.stringify(o) + '\n');
const SAY = [
  [/three versions/i, { do: 'three_versions', what: 'Three takes on this.' }], [/keep (the )?(\w+) (one|version)/i, m => ({ do: 'keep_version', what: { first: '1', second: '2', third: '3' }[m[2]] || m[2] })],
  [/^undo/i, { do: 'undo' }], [/call it (.+?)\.?$/i, m => ({ do: 'name', what: m[1] })], [/make it an app/i, { do: 'keep_as_app' }], [/remove the app (.+?)\.?$/i, m => ({ do: 'remove', what: m[1] })],
  [/^(design|draw) (an? )?(phone|website|web|desktop)/i, m => ({ do: 'new', kind: { phone: 'phone_app', website: 'website', web: 'web_app', desktop: 'desktop_app' }[m[3].toLowerCase()], what: m.input })], [/^(make|change|turn) /i, m => ({ do: 'change', what: m.input })]
];
function draw(all) {
  const id = (/SELECTED element (\d+)/.exec(all) || [])[1];
  if (/three clearly different takes/.test(all)) return '@@say Three ways to say it.\n@@css\n.v1{background:#0b7d86;color:#fff;padding:24px;border-radius:24px}\n.v2{border:3px solid #ff6b4a;padding:18px}\n.v3{font-size:2rem;font-weight:800}\n@@take 1\n<div class="v1"><h2>First way</h2><p>Broad and calm</p></div>\n@@take 2\n<div class="v2"><h2>Second way</h2><p>Framed</p></div>\n@@take 3\n<div class="v3">Third way</div>\n@@end';
  if (/This is a change to an existing design/.test(all)) return id ? '@@say It is larger and warmer now.\n@@replace ' + id + '\n<button class="btn" style="font-size:26px;padding:22px 34px;background:#e2b36b;color:#241400">Changed by Maya</button>\n@@end' : '@@say Night colours all over.\n@@token --bg: #0f1424\n@@token --surface: #1a2138\n@@token --ink: #eef1ff\n@@token --muted: #a3adcf\n@@end';
  if (/notes keeper/i.test(all)) return NOTES;
  const k = /A website, resp/.test(all) ? 'website' : /desktop application/.test(all) ? 'desktop' : /A phone app/.test(all) ? 'phone' : 'webapp';
  return (STARTERS.find(s => s.kind === k) || STARTERS[0]).text;
}
const NOTES = '@@name Counter\n@@token --bg: #fff7e8\n@@token --surface: #ffffff\n@@token --ink: #2b1a05\n@@token --muted: #7a6446\n@@token --accent: #c2571a\n@@token --on-accent: #ffffff\n@@token --line: #ead9bd\n@@token --radius: 18px\n@@token --space: 8px\n@@token --text: 17px\n@@token --font-head: \'Fraunces\', serif\n@@token --font-body: \'Figtree\', sans-serif\n@@css\n.top{padding:80px 24px 20px}.n{font-family:var(--font-head);font-size:6rem;line-height:1}.go{background:var(--accent);color:var(--on-accent);border-radius:var(--radius);padding:16px 30px;font-weight:600;margin-top:20px}\n@@screen Home\n<section class="top"><h1>Cups today</h1><p class="n" id="n">0</p><button class="go" id="more">One more</button><p id="leak">closed</p></section>\n@@js\nlet n=0;try{n=+localStorage.getItem("n")||0}catch(e){}\nconst d=()=>{document.getElementById("n").textContent=n};d();\ndocument.getElementById("more").addEventListener("click",()=>{n++;localStorage.setItem("n",n);d()});\n@@end';
const wait = ms => new Promise(r => setTimeout(r, ms));
async function pour(r, text, put, last) {
  r.writeHead(200, { 'Content-Type': 'text/event-stream' });
  for (let i = 0; i < text.length; i += 160) { if (r.destroyed) { log({ stopped: i }); return; } put(text.slice(i, i + 160)); await wait(+process.env.SLOW || 25); }
  last(); r.end();
}
http.createServer((q, r) => {
  let b = ''; q.on('data', d => { b += d; }); q.on('end', async () => {
    if (process.env.FULL) fs.appendFileSync(process.env.FULL, q.url + '\n' + b + '\n');   // everything that was asked, to look for what should not be in it
    let j = {}; try { j = JSON.parse(b); } catch {} const claude = /claude/.test(q.url), send = (o, s) => { r.writeHead(s || 200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)); };
    if (/\/models\?/.test(q.url)) return send({ models: [] }); if (/^\/music/.test(q.url)) return send({ results: [] });
    const stream = claude ? j.stream : /streamGenerateContent/.test(q.url), msgs = claude ? j.messages : j.contents || [], end = msgs[msgs.length - 1] || {}, bits = claude ? (Array.isArray(end.content) ? end.content : [{ type: 'text', text: end.content }]) : end.parts || [];
    const words = bits.map(p => p.text || '').join('\n'), result = bits.find(p => p.type === 'tool_result' || p.functionResponse);
    log({ at: Date.now(), url: q.url, claude, stream: !!stream, words: words.slice(-300), result: result && (result.content || result.functionResponse.response.result), pictures: bits.filter(p => p.inlineData || p.type === 'image').length, tools: ((claude ? j.tools : j.tools && j.tools[0].functionDeclarations) || []).length, easel: /EASEL IS OPEN BESIDE YOU\\n(.*?)\\n/.exec(b + '\\n')?.[1] || (/EASEL IS OPEN BESIDE YOU[^"]{0,500}/.exec(b) || [''])[0], max: j.max_tokens, model: j.model });
    let fail = ''; try { fail = fs.readFileSync(LOG + '.fail', 'utf8').trim(); } catch {}   // what a drawing should run into: 429, 503, or "cut" for a line that breaks in the middle
    if (stream && +fail) return send(claude ? { type: 'error', error: { type: fail === '429' ? 'rate_limit_error' : 'overloaded_error', message: 'Not now' } } : { error: { code: +fail, status: fail === '429' ? 'RESOURCE_EXHAUSTED' : 'UNAVAILABLE', message: 'Not now' } }, +fail);
    if (stream && fail === 'cut') setTimeout(() => r.destroy(), 900);
    if (stream) {
      const text = draw(words); await wait(400);
      if (claude) { const e = o => r.write('event: ' + o.type + '\ndata: ' + JSON.stringify(o) + '\n\n'); r.writeHead(200, { 'Content-Type': 'text/event-stream' }); e({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', content: [], usage: { input_tokens: 4200, output_tokens: 1 } } }); e({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
        for (let i = 0; i < text.length; i += 160) { if (r.destroyed) return log({ stopped: i }); e({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: text.slice(i, i + 160) } }); await wait(+process.env.SLOW || 25); }
        e({ type: 'content_block_stop', index: 0 }); e({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 6100 } }); e({ type: 'message_stop' }); return r.end(); }
      return pour(r, text, t => r.write('data: ' + JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: t }] } }] }) + '\r\n\r\n'), () => r.write('data: ' + JSON.stringify({ candidates: [{ content: { role: 'model', parts: [] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 4200, candidatesTokenCount: 6100 } }) + '\r\n\r\n'));
    }
    if (/=== LETTER 1 ===/.test(words) && (j.output_config?.format || j.generationConfig?.responseSchema)) {   // new letters for Pli: this one believes everything, so what comes of it has to be tamed on Maya's side
      const t = JSON.stringify({ letters: words.split(/=== LETTER \d+ ===/).slice(1).map((l, i) => { const w = l.split('LETTER:\n')[1] || ''; return { n: i + 1, note: 'It says: ' + w.slice(0, 200), line: w.slice(0, 160), urgent: /today|tomorrow/i.test(w), date: (/\d{4}-\d\d-\d\d/.exec(w) || [''])[0], trick: /password|code/.test(w) }; }) });
      return claude ? send({ id: 'm', type: 'message', role: 'assistant', model: j.model, content: [{ type: 'text', text: t }], stop_reason: 'end_turn', usage: { input_tokens: 1900, output_tokens: 400 } }) : send({ candidates: [{ content: { role: 'model', parts: [{ text: t }] }, finishReason: 'STOP' }] }); }
    let call = null, say = 'Good. It is quiet here, and the tea is still warm.';
    if (result) { say = String(result.content || result.functionResponse.response.result).slice(0, 300); if (/being drawn/.test(say)) say = 'I\u2019m drawing it now. You can watch it come at the right.'; if (/is being made/.test(say)) say = 'Changing it now.'; }
    else { const last = words.split('\n').pop().trim(), raw = /^\{"tool".*\}$/.exec(last); if (raw) { const o = JSON.parse(raw[0]); call = [o.tool, o]; delete o.tool; } else for (const [re, a] of SAY) { const m = re.exec(last); if (m) { call = ['design', typeof a === 'function' ? a(m) : a]; break; } } }
    await wait(150);
    if (claude) return send({ id: 'm', type: 'message', role: 'assistant', model: j.model, content: call ? [{ type: 'tool_use', id: 't' + Date.now(), name: call[0], input: call[1] }] : [{ type: 'text', text: say }], stop_reason: call ? 'tool_use' : 'end_turn', usage: { input_tokens: 3000, output_tokens: 90 } });
    send({ candidates: [{ content: { role: 'model', parts: [call ? { functionCall: { name: call[0], args: call[1] }, thoughtSignature: 'YWJj' } : { text: say }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 2310, candidatesTokenCount: 90 } });
  });
}).listen(+process.argv[2] || 8777);
