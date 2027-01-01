// Gets photos and PDFs ready for Maya. A photo is drawn again, smaller, as a JPEG: that is quicker on a slow connection, turns an
// iPhone's HEIC into something both companies can read, and leaves behind the place and everything else the camera wrote into it.
export const MOST_PHOTOS = 4, MOST_BYTES = 10e6, MOST_PAGES = 20;
const EDGE = 1800, ROOM = 650000, THUMB = 360;

export class AttachError extends Error {}

const jpeg = (canvas, quality) => new Promise(done => canvas.toBlob(done, 'image/jpeg', quality));
function draw(image, width, height, edge) {
  const scale = Math.min(1, edge / Math.max(width, height)), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#fff'; pen.fillRect(0, 0, canvas.width, canvas.height); // what is see-through would turn black
  pen.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function readPhoto(file) {
  const address = URL.createObjectURL(file), image = new Image();
  try {
    image.src = address;
    try { await image.decode(); } catch {
      throw new AttachError(/hei[cf]/i.test(`${file.type} ${file.name}`) ? 'This browser can’t open an iPhone photo in HEIC. Save it as a JPEG first.' : 'That picture can’t be opened.');
    }
    const width = image.naturalWidth, height = image.naturalHeight;
    if (!width || !height) throw new AttachError('That picture can’t be opened.');
    let blob, canvas;
    for (let edge = EDGE; edge > 600; edge *= .8) {
      canvas = draw(image, width, height, edge);
      for (const quality of [.82, .7, .58]) { blob = await jpeg(canvas, quality); if (blob && blob.size <= ROOM) break; }
      if (blob && blob.size <= ROOM) break;
    }
    if (!blob) throw new AttachError('That picture is too large for this iPhone to prepare.');
    const thumb = draw(image, width, height, THUMB).toDataURL('image/jpeg', .7);
    return { kind: 'photo', type: 'image/jpeg', bytes: await blob.arrayBuffer(), size: blob.size, width: canvas.width, height: canvas.height, thumb };
  } finally { URL.revokeObjectURL(address); }
}

const latin = new TextDecoder('latin1'), PAGE = /\/Type\s*\/Page(?![A-Za-z])/g;
const inflate = async bytes => latin.decode(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
// How many pages a PDF has, as far as can be told without a PDF reader: 0 when it can't.
export async function countPages(bytes) {
  const all = new Uint8Array(bytes), text = latin.decode(all);
  let pages = text.match(PAGE)?.length || 0;
  // Newer PDFs pack the list of pages away.
  for (const pack of text.matchAll(/\/Type\s*\/ObjStm/g)) {
    const from = /stream\r?\n/g; from.lastIndex = pack.index;
    const start = from.exec(text), end = text.indexOf('endstream', from.lastIndex);
    if (!start || end < 0) continue;
    const to = text.slice(end - 2, end) === '\r\n' ? end - 2 : /[\r\n]/.test(text[end - 1]) ? end - 1 : end;
    try { pages += (await inflate(all.subarray(from.lastIndex, to))).match(PAGE)?.length || 0; } catch { /* packed in another way */ }
  }
  return pages;
}

export async function readPdf(file) {
  const megabytes = n => `${Math.round(n / 1e5) / 10} MB`;
  if (file.size > MOST_BYTES) throw new AttachError(`That PDF is ${megabytes(file.size)}. She can take up to ${megabytes(MOST_BYTES)}. A photo of the page you need works too.`);
  const bytes = await file.arrayBuffer(), head = latin.decode(bytes.slice(0, 1024));
  if (!head.includes('%PDF-')) throw new AttachError('That is not a PDF, or it is damaged.');
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(latin.decode(bytes))) throw new AttachError('That PDF is locked, so she can’t read it. A photo of the page works.');
  const pages = await countPages(bytes);
  if (pages > MOST_PAGES) throw new AttachError(`That PDF has ${pages} pages. She can take up to ${MOST_PAGES}. Save the pages you need as a smaller PDF, or photograph them.`);
  return { kind: 'pdf', type: 'application/pdf', name: file.name.slice(0, 120), bytes, size: file.size, pages };
}

// What stands for it in words: for the other devices, for her later on, and for the eye.
export const shortWord = files => {
  const n = files.filter(f => f.kind === 'photo').length;
  return [n && (n === 1 ? 'a photo' : `${n} photos`), files.some(f => f.kind === 'pdf') && 'a PDF', files.some(f => f.kind === 'text') && 'a text'].filter(Boolean).join(' and ');
};
export const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
