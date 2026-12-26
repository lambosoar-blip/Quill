// Maya's picture. It is a still and it stays one: nobody redraws her face. What moves belongs to the page:
// the whole picture drifts a little, and light like the light under water passes over it (see look.css).

function picture(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${url}`));
    image.src = url;
  });
}

/* With light: false there is only the picture and its drift, because a model on the phone needs the graphics chip. */
export async function showPortrait(stage, { light = true, url = './face/portrait.webp' } = {}) {
  const still = await picture(url);
  still.className = 'maya-still'; still.alt = '';
  const shade = document.createElement('div');
  shade.className = 'maya-shade';
  const parts = [still, shade];
  if (light) {
    const water = document.createElement('div');
    water.className = 'maya-light';
    parts.push(water);
  }
  stage.replaceChildren(...parts);
  const mood = name => { stage.dataset.mood = name; };
  mood('idle');
  return {
    think: () => mood('thinking'), say: () => mood('speaking'), hush: () => mood('idle'),
    remove: () => { delete stage.dataset.mood; stage.replaceChildren(); }
  };
}
