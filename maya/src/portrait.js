// Maya's picture. With an online model it is two short films of her, made by the user with KlingAI:
// one for listening (she rests, and now and then she flirts) and one for talking, which plays once for each reply.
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
    think: () => mood('thinking'), say: () => { mood('speaking'); films.talk(); }, hush: () => { mood('idle'); films.rest(); },
    remove: () => { films.stop(); delete stage.dataset.mood; stage.replaceChildren(); }
  };
}

// Where each film is best entered from the other, in seconds. Her pose there is the closest match.
const BEFORE_SHE_SPEAKS = 0, SMILING = 12;
const FADE = 320;

function play(still, base) {
  const idle = screen('idle'), talk = screen('talk');
  let gone = false, talking = false, spoken = false, turn = 0;

  function screen(name) {
    const video = document.createElement('video');
    video.className = `maya-film ${name}`;
    video.muted = video.playsInline = true; video.preload = 'auto';
    video.loop = name === 'idle';
    for (const attribute of ['muted', 'playsinline']) video.setAttribute(attribute, '');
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
    await jump(next.video, to ? BEFORE_SHE_SPEAKS : SMILING);
    if (mine !== turn || gone) return;
    if (!await start(next)) { if (mine === turn) { if (to) talking = spoken = false; else talk.video.classList.remove('on'); } return; }
    if (mine !== turn) return;
    talk.video.classList.toggle('on', to);
    await wait(FADE + 60);
    if (mine === turn && !gone) (to ? idle : talk).video.pause();
  }
  async function wake() {
    if (await start(talking ? talk : idle)) idle.video.classList.add('on');
  }
  // The talking film ends by itself, and she goes back to resting.
  talk.video.addEventListener('ended', () => change(false));
  // If Safari wants a touch before it plays anything, the next one will do.
  document.addEventListener('visibilitychange', wake);
  document.addEventListener('pointerup', wake);
  load(idle, 'idle', still).then(wake).then(() => gone || load(talk, 'talk', idle.video))
    .catch(error => console.warn('Her picture stays still:', error));

  return {
    // Called for every piece of a reply; only the first one that finds her ready makes her talk.
    talk() { if (!spoken && !talking && talk.address && idle.playing) { spoken = true; change(true); } },
    rest() { spoken = false; },
    stop() {
      gone = true;
      document.removeEventListener('visibilitychange', wake);
      document.removeEventListener('pointerup', wake);
      for (const { video, address } of [idle, talk]) {
        video.pause(); video.removeAttribute('src'); video.load(); video.remove();
        if (address) URL.revokeObjectURL(address);
      }
    }
  };
}
