// Maya's picture. With an online model it is two short films of her, made by the user with KlingAI:
// one for listening (she rests, and now and then she flirts) and one for talking, which plays while a reply arrives.
// With a model on the phone it is the still, because that model needs the graphics chip and the memory for itself.

function picture(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${url}`));
    image.src = url;
  });
}

/* Puts her on the page. The still shows at once, and stays if the film cannot load or play (Low Power Mode, for one). */
export async function showPortrait(stage, { moving = true, base = './face/' } = {}) {
  const still = await picture(`${base}portrait.webp`);
  still.className = 'maya-still'; still.alt = '';
  const shade = document.createElement('div');
  shade.className = 'maya-shade';
  stage.replaceChildren(still, shade);
  const mood = name => { stage.dataset.mood = name; };
  mood('idle');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let films = { talk() {}, rest() {}, stop() {} };
  if (moving) {
    const water = document.createElement('div');
    water.className = 'maya-light';
    stage.append(water);
    if (!calm) films = play(still, base);
  } else still.classList.add('drifting');
  return {
    think: () => mood('thinking'), say: text => { mood('speaking'); films.talk(text); }, hush: () => { mood('idle'); films.rest(); },
    remove: () => { films.stop(); delete stage.dataset.mood; stage.replaceChildren(); }
  };
}

// Where each film is best entered from the other, in seconds. Her pose there is the closest match.
const BEFORE_SHE_SPEAKS = 1.08, AT_REST = 3.5, BEFORE_SHE_SMILES = 10.6;
const FADE = 320;
// She talks for about as long as it takes to read the reply, within reason.
const talkFor = letters => Math.min(9000, Math.max(2400, letters * 40));

function play(still, base) {
  const idle = screen('idle'), talk = screen('talk');
  let gone = false, talking = false, letters = 0, since = 0, turn = 0, ending = 0;

  function screen(name) {
    const video = document.createElement('video');
    video.className = `maya-film ${name}`;
    video.muted = video.loop = video.playsInline = true; video.preload = 'auto';
    for (const attribute of ['muted', 'loop', 'playsinline']) video.setAttribute(attribute, '');
    video.setAttribute('aria-hidden', 'true');
    return { video, address: '', playing: false };
  }
  // Safari asks for films in pieces, which the offline copy cannot give. Fetching each one whole avoids that.
  async function load(film, name, after) {
    const response = await fetch(`${base}${name}.mp4`);
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    const blob = await response.blob();
    if (gone) return;
    film.address = URL.createObjectURL(blob);
    film.video.src = film.address;
    after.after(film.video);
  }
  async function start(film) {
    if (gone || !film.address || document.hidden) return false;
    try { await film.video.play(); film.playing = true; return !gone; } catch { return false; }
  }
  const wait = ms => new Promise(done => setTimeout(done, ms));
  async function jump(video, time) {
    const there = new Promise(done => video.addEventListener('seeked', done, { once: true }));
    video.currentTime = time;
    await Promise.race([there, wait(500)]);
  }
  // The talking film lies over the resting one, so a change is only the upper one fading in or out.
  async function change(to) {
    if (talking === to || !talk.address || !idle.playing) return;
    talking = to;
    const mine = ++turn, next = to ? talk : idle;
    await jump(next.video, to ? BEFORE_SHE_SPEAKS : Math.random() < .5 ? AT_REST : BEFORE_SHE_SMILES);
    if (mine !== turn || gone) return;
    if (!await start(next)) { if (mine === turn && to) talking = false; return; }
    if (mine !== turn) return;
    talk.video.classList.toggle('on', to);
    await wait(FADE + 60);
    if (mine === turn && !gone) (to ? idle : talk).video.pause();
  }
  async function wake() {
    if (await start(talking ? talk : idle)) idle.video.classList.add('on');
  }
  // If Safari wants a touch before it plays anything, the next one will do.
  document.addEventListener('visibilitychange', wake);
  document.addEventListener('pointerup', wake);
  load(idle, 'idle', still).then(wake).then(() => gone || load(talk, 'talk', idle.video))
    .catch(error => console.warn('Her picture stays still:', error));

  return {
    talk(text = '') {
      clearTimeout(ending);
      if (!since) { since = Date.now(); letters = 0; }
      letters += text.length;
      change(true);
    },
    rest() {
      if (!since) return;
      const left = Math.max(0, talkFor(letters) - (Date.now() - since));
      since = 0;
      clearTimeout(ending);
      ending = setTimeout(() => change(false), left);
    },
    stop() {
      gone = true;
      clearTimeout(ending);
      document.removeEventListener('visibilitychange', wake);
      document.removeEventListener('pointerup', wake);
      for (const { video, address } of [idle, talk]) {
        video.pause(); video.removeAttribute('src'); video.load(); video.remove();
        if (address) URL.revokeObjectURL(address);
      }
    }
  };
}
