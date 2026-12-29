// The photographs of the app, decoded beside the page. An <img> only keeps its
// file: the page itself decodes it each time it is drawn or sent to the graphics
// card, 10 to 100 ms for each one, one after the other, and nothing moves in the
// meantime. Here the browser does it on other threads.
import * as THREE from 'three';
import { letGo } from './sent.js';

const AT_ONCE = 3; // (a decoded picture takes 4 to 16 MB, until it is closed)
let able = typeof createImageBitmap === 'function', files = null, busy = 0;
const next = [], due = new Set(), manager = THREE.DefaultLoadingManager;

// Pictures are still to come: asked for, not there or not ready to be sent yet.
// (the landscape waits for them before it is shown)
let loading = false;
manager.onStart = () => (loading = true);
manager.onLoad = () => (loading = false);
export const coming = () => loading || due.size > 0;
export function expect(work) {
  const end = () => due.delete(work);
  due.add(work);
  work.then(end, end);
  return work;
}

// Null: not possible here (the <img> does it, as before). flipped: as WebGL
// would turn it over.
async function decode(src, flipped = false) {
  if (!able) return null;
  try {
    const r = await fetch(src);
    return await createImageBitmap(await r.blob(), { imageOrientation: flipped ? 'flipY' : 'from-image', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  } catch {
    able = false;
    return null;
  }
}

// use(images): a promise of what is made with these files (or nothing). They are
// closed after it. A few at a time. to: the width they will be drawn at. When it
// is not their own the <img> stays: the browser makes it smaller while it decodes
// it, which is quicker, and gives other pixels (by a hair) than a decoded one.
export const photos = (...a) => expect(make(...a));
async function make(srcs, use, to = 0) {
  while (busy >= AT_ONCE) await new Promise((f) => next.push(f));
  busy++;
  files ??= new THREE.ImageLoader();
  let all = [];
  try {
    all = await Promise.all(srcs.map(async (s) => {
      const im = to ? await files.loadAsync(s) : null;
      return im && im.naturalWidth !== to ? im : (await decode(s)) || im || files.loadAsync(s);
    }));
    return await use(all);
  } finally {
    for (const im of all) if (im.close) im.close();
    busy--;
    if (next.length) next.shift()();
  }
}

// The pixels of a picture (its rows from `y`, `rows` of them) drawn `w` by `h`, a
// band at a time (a job): to read them all at once holds the page for 30 to 100 ms.
// use(bytes, which pixel the band starts at): they are gone after it.
const BAND = 128;
export function* bands(g, im, y, rows, w, h, use) {
  for (let top = 0; top < h; top += BAND) {
    const n = Math.min(BAND, h - top);
    g.save();
    g.beginPath();
    g.rect(0, top, w, n);
    g.clip();
    g.drawImage(im, 0, y, im.width, rows, 0, 0, w, h);
    g.restore();
    const d = g.getImageData(0, top, w, n).data;
    use(d, top * w);
    letGo(d);
    yield;
  }
}

// The pixels of a texture whose image is an <img> (a promise; null: another
// kind, or not possible). To be given to withPixels().
export function pixelsOf(t) {
  const im = t.image, src = im && im.complete && im.naturalWidth && !t.premultiplyAlpha && (im.currentSrc || im.src);
  return src ? decode(src, t.flipY).then((b) => b && { of: im, b }) : Promise.resolve(null);
}

// send() with these pixels in the place of its <img>: the page only has to copy
// them.
export async function withPixels(t, send, pixels = pixelsOf(t)) {
  const { of, b } = (await pixels) || {}, im = t.image, flip = t.flipY;
  if (!b || im !== of) {
    if (b) b.close(); // (it has another image now)
    return send();
  }
  t.image = b; // (the same picture, not a new one: its version does not change)
  t.flipY = false;
  try {
    return await send();
  } finally {
    t.image = im;
    t.flipY = flip;
    b.close();
  }
}
