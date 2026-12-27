// Maya's picture. With an online model it is a short film of her that plays over and over, made by the user with KlingAI.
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
  let stop = () => {};
  if (moving) {
    const water = document.createElement('div');
    water.className = 'maya-light';
    stage.append(water);
    if (!calm) stop = film(still, `${base}moving.mp4`);
  } else still.classList.add('drifting');
  return {
    think: () => mood('thinking'), say: () => mood('speaking'), hush: () => mood('idle'),
    remove: () => { stop(); delete stage.dataset.mood; stage.replaceChildren(); }
  };
}

function film(still, url) {
  const video = document.createElement('video');
  video.className = 'maya-film';
  video.muted = video.loop = video.playsInline = true;
  for (const name of ['muted', 'loop', 'playsinline']) video.setAttribute(name, '');
  video.setAttribute('aria-hidden', 'true');
  let address = '', gone = false;
  const play = () => { if (!gone && address && !document.hidden) video.play()?.catch(() => {}); };
  // Shown only once it really moves, so Safari's play button never covers her.
  video.addEventListener('playing', () => video.classList.add('on'));
  document.addEventListener('visibilitychange', play);
  // If Safari wants a touch first, the next one will do.
  document.addEventListener('pointerup', play);
  // Safari asks for films in pieces, which the offline copy cannot give. Fetching it whole avoids that.
  fetch(url).then(response => { if (!response.ok) throw new Error(`${response.status}`); return response.blob(); }).then(blob => {
    if (gone) return;
    address = URL.createObjectURL(blob);
    video.src = address;
    still.after(video);
    play();
  }).catch(error => console.warn('Her picture stays still:', error));
  return () => {
    gone = true;
    document.removeEventListener('visibilitychange', play);
    document.removeEventListener('pointerup', play);
    video.pause(); video.removeAttribute('src'); video.load(); video.remove();
    if (address) URL.revokeObjectURL(address);
  };
}
