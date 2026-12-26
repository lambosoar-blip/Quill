// Elena's face: one portrait that breathes, blinks, looks about and moves her lips as she replies.
// It is two small pictures and one light drawing step, so the iPhone's graphics chip stays free for her chat.
// The portrait is 904 x 1200. "moves.webp" holds closed eyes and three mouth shapes, already lined up with it.

const W = 904, H = 1200;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (from, to, dt, tau) => to + (from - to) * Math.exp(-dt / tau);

/* What her face is doing, moment by moment. No drawing here, so it can be tested on its own. */
export class Mood {
  constructor(random = Math.random) {
    this.random = random;
    this.t = 0;
    this.mode = 'idle';
    this.words = '';
    this.at = 0;
    this.pause = 0;
    this.last = [0, 0, 0];
    this.nextBlink = 1.6;
    this.blinkT = -1;
    this.nextGlance = 2;
    this.glance = [0, 0];
    this.smileUntil = 0;
    // blink 0..1; mouth weights eh/ah/oo; gaze and brow in portrait pixels; smile 0..1; head x, y, turn
    this.now = { blink: 0, eh: 0, ah: 0, oo: 0, gx: 0, gy: 0, brow: 0, smile: 0, hx: 0, hy: 0, roll: 0, breath: 0 };
  }
  think() { this.mode = 'think'; this.nextGlance = this.t; }
  say(text) { if (this.mode !== 'talk') { this.words = ''; this.at = 0; } this.mode = 'talk'; this.words += text; this.open = true; }
  // The reply is complete: finish the last few words, then rest.
  hush() {
    if (this.mode === 'talk') { this.words = this.words.slice(0, Math.min(this.words.length, Math.ceil(this.at) + 40)); this.open = false; }
    else this.mode = 'idle';
  }
  smile(seconds = 2) { this.smileUntil = this.t + seconds; }

  static shape(letter) {
    if (/[aàâáä]/i.test(letter)) return [.15, .8, 0];
    if (/[eéèêëiïîy]/i.test(letter)) return [.85, .1, 0];
    if (/[oôöuùûüw]/i.test(letter)) return [.05, .1, .8];
    if (/[mbp]/i.test(letter)) return [0, 0, 0];
    if (/[\p{L}\p{N}]/u.test(letter)) return null; // other consonants: the lips stay near the last shape
    return [0, 0, 0];
  }

  update(dt) {
    dt = clamp(dt, 0, .1);
    const r = this.random, n = this.now, t = (this.t += dt);
    // blinking: every few seconds, now and then twice
    if (this.blinkT < 0 && t > this.nextBlink) this.blinkT = 0;
    if (this.blinkT >= 0) {
      const b = (this.blinkT += dt);
      n.blink = b < .09 ? b / .09 : b < .13 ? 1 : 1 - (b - .13) / .16;
      if (b >= .29) { this.blinkT = -1; n.blink = 0; this.nextBlink = t + (r() < .14 ? .12 : 2.2 + r() * 3.8); }
    }
    // small glances; up and away while she thinks
    if (t > this.nextGlance) {
      const thinking = this.mode === 'think';
      this.glance = thinking ? [-2.6 + r() * 1.4, -1.6 + r() * .8] : r() < .6 ? [0, 0] : [(r() - .5) * 2.6, (r() - .5) * 1.2];
      this.nextGlance = t + (thinking ? 1.2 : .9) + r() * 2.4;
    }
    n.gx = ease(n.gx, this.glance[0], dt, .035);
    n.gy = ease(n.gy, this.glance[1], dt, .035);
    // lips follow the letters of the reply at about the pace of speech
    let m = [0, 0, 0];
    if (this.mode === 'talk') {
      if (this.pause > 0) this.pause -= dt;
      else if (this.at < this.words.length) {
        const letter = this.words[Math.floor(this.at)];
        this.at += dt * 13;
        if (/[.!?;:,\n]/.test(letter)) { this.pause = letter === ',' ? .14 : .3; this.at = Math.floor(this.at) + 1; }
        else m = this.last = Mood.shape(letter) || this.last.map(v => v * .97);
      } else if (!this.open) { this.mode = 'idle'; this.smile(1.4); }
    }
    const loud = .8 + .2 * Math.sin(t * 5.3);
    ['eh', 'ah', 'oo'].forEach((k, i) => { n[k] = ease(n[k], m[i] * loud, dt, .042); });
    const talking = this.mode === 'talk' && this.pause <= 0;
    n.smile = ease(n.smile, t < this.smileUntil ? 1 : 0, dt, .28);
    n.brow = ease(n.brow, this.mode === 'think' ? 2.4 : talking ? 1.5 * Math.max(0, Math.sin(t * 1.7)) : 0, dt, .2);
    // slow head sway, a little livelier when she talks, tilted when she thinks
    const live = talking ? 1.5 : 1;
    n.hx = ease(n.hx, live * (3.2 * Math.sin(t * .47) + 1.5 * Math.sin(t * 1.13 + 1)), dt, .5);
    n.hy = ease(n.hy, live * (1.5 * Math.sin(t * .61 + 2)) + (talking ? 1.3 * Math.sin(t * 2.9) : 0), dt, .3);
    n.roll = ease(n.roll, .0045 * live * Math.sin(t * .39 + .6) + (this.mode === 'think' ? -.012 : 0), dt, .5);
    n.breath = .5 - .5 * Math.cos(t * 2 * Math.PI / 4.4);
    return n;
  }
}

const VERTEX = 'attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}';
const FRAGMENT = `precision highp float;
varying vec2 v;uniform sampler2D face,moves;uniform vec4 view;uniform vec4 mouth;uniform vec4 look;uniform vec4 head;uniform float breath;
float bump(vec2 p,vec2 c,vec2 r){vec2 d=(p-c)/r;return exp(-dot(d,d));}
vec3 part(vec2 p,vec2 from,vec2 to){return texture2D(moves,(p-from+to)/vec2(744.,320.)).rgb;}
void main(){
  vec2 p=view.xy+v*view.zw;
  // head: a soft region that shifts, turns and tilts as one, fading out before the shoulders and the room
  vec2 d=(p-vec2(462.,430.))/vec2(330.,420.);
  float h=1.-smoothstep(.35,1.,length(d));
  float turn=bump(p,vec2(456.,520.),vec2(150.,190.));
  vec2 s=vec2(head.x*(h+.9*turn),head.y*(h+.5*turn));
  vec2 k=p-vec2(462.,720.);s+=h*head.z*vec2(-k.y,k.x);
  // breathing lifts the shoulders and chest
  s.y-=breath*4.*smoothstep(700.,900.,p.y);
  s.x+=breath*.006*(p.x-452.)*smoothstep(740.,960.,p.y);
  vec2 q=p-s;
  // eyes follow, brows lift, the corners of the mouth rise
  vec2 e=vec2(0.);
  e+=look.xy*(bump(q,vec2(386.,445.),vec2(15.,12.))+bump(q,vec2(526.,438.),vec2(15.,12.)));
  e.y-=look.z*(bump(q,vec2(376.,402.),vec2(62.,24.))+bump(q,vec2(536.,396.),vec2(62.,24.)));
  float sm=mouth.w;
  e+=sm*vec2(-3.4,-4.6)*bump(q,vec2(408.,592.),vec2(34.,26.));
  e+=sm*vec2(3.8,-5.6)*bump(q,vec2(530.,582.),vec2(34.,26.));
  e.y-=sm*2.2*(bump(q,vec2(372.,500.),vec2(60.,34.))+bump(q,vec2(552.,494.),vec2(60.,34.)));
  q-=e;
  vec3 c=texture2D(face,q/vec2(904.,1200.)).rgb;
  if(q.x>347.&&q.x<585.&&q.y>523.&&q.y<729.){
    vec2 o=vec2(346.,522.);float w=mouth.x+mouth.y+mouth.z;
    // the strongest shape leads, so the lips never look like two pictures at once
    vec3 g=mouth.xyz*mouth.xyz*mouth.xyz+vec3(1e-5);g/=g.x+g.y+g.z;
    vec3 m=g.x*part(q,o,vec2(4.,4.))+g.y*part(q,o,vec2(252.,4.))+g.z*part(q,o,vec2(500.,4.));
    c=mix(c,m,smoothstep(.2,.55,w));
  }
  if(look.w>0.&&q.x>307.&&q.x<601.&&q.y>393.&&q.y<495.){
    // the lids come down rather than fade
    float top=mix(424.,417.,step(456.,q.x)),lid=top-12.+look.w*66.;
    c=mix(c,part(q,vec2(306.,392.),vec2(4.,214.)),1.-smoothstep(lid-7.,lid+3.,q.y));
  }
  gl_FragColor=vec4(c,1.);
}`;

function painter(gl, portrait, moves) {
  const build = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, build(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, build(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(program, 'a');
  gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  [portrait, moves].forEach((image, i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  });
  const u = name => gl.getUniformLocation(program, name);
  const at = { view: u('view'), mouth: u('mouth'), look: u('look'), head: u('head'), breath: u('breath') };
  gl.uniform1i(u('face'), 0); gl.uniform1i(u('moves'), 1);
  return (width, height, view, n) => {
    gl.viewport(0, 0, width, height);
    gl.uniform4f(at.view, ...view);
    gl.uniform4f(at.mouth, n.eh, n.ah, n.oo, n.smile);
    gl.uniform4f(at.look, n.gx, n.gy, n.brow, n.blink);
    gl.uniform4f(at.head, n.hx, n.hy, n.roll, 0);
    gl.uniform1f(at.breath, n.breath);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}

// Which part of the portrait fills a box this size: a little closer than the whole picture, her face always in view.
export function framing(width, height) {
  const fill = Math.max(width / W, height / H);
  const scale = Math.max(fill, Math.min(1.2 * fill, height / 860));
  const w = width / scale, h = height / scale;
  return [clamp(460 - w / 2, 0, W - w), clamp(690 - h * .77, 0, H - h), w, h]; // chin just above where the messages begin
}

function picture(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${url}`));
    image.src = url;
  });
}

/* Puts her on the page. If the graphics chip is busy or missing, the still portrait stays.
   With moving: false she never touches the graphics chip; the style sheet lets the portrait breathe. */
export async function showFace(stage, { moving = true, base = './face/' } = {}) {
  const still = await picture(`${base}portrait.webp`);
  still.className = 'face-still'; still.alt = '';
  stage.replaceChildren(still);
  const mood = new Mood();
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let stop = () => {};
  if (!moving) still.classList.add('breathing');
  else if (!calm) {
    try { stop = animate(stage, still, await picture(`${base}moves.webp`), mood); }
    catch (error) { console.warn('Her face stays still:', error); }
  }
  return {
    think: () => mood.think(), say: text => mood.say(text), hush: () => mood.hush(), smile: seconds => mood.smile(seconds),
    remove: () => { stop(); stage.replaceChildren(); }
  };
}

function animate(stage, still, moves, mood) {
  const canvas = document.createElement('canvas');
  canvas.className = 'face-live';
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  if (!gl) throw new Error('No WebGL');
  let draw = painter(gl, still, moves), last = 0, frame = 0;
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); draw = null; canvas.hidden = true; });
  canvas.addEventListener('webglcontextrestored', () => { try { draw = painter(gl, still, moves); canvas.hidden = false; } catch (error) { console.warn(error); } });
  stage.append(canvas);
  const step = time => {
    frame = requestAnimationFrame(step);
    // 30 pictures a second is plenty, and leaves room for the model
    if (time - last < 31 || !draw || document.hidden) return;
    const dt = last ? (time - last) / 1000 : 0; last = time;
    const box = stage.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const view = framing(box.width, box.height);
    // no point drawing finer than the portrait itself
    const k = Math.min(devicePixelRatio || 1, view[2] / box.width);
    const w = Math.round(box.width * k), h = Math.round(box.height * k);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    draw(w, h, view, mood.update(dt));
  };
  frame = requestAnimationFrame(step);
  return () => { cancelAnimationFrame(frame); draw = null; gl.getExtension('WEBGL_lose_context')?.loseContext(); };
}
