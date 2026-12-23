// What grows on the ground: strips of plants, each a picture that repeats from
// left to right, seen from the side: grazed grass, meadow, wheat, maize, vines...
// They were drawn blade by blade, leaf by leaf, with the light that comes down
// between them (scripts/plants.cpp); blades.js stands them up on the ground.
//
// The picture tells a colour as a factor of the mean one of its strip (so the
// ground can give its own to the grass that grows there), and what is covered.
// Its smaller versions are made beside it: as much of a strip stays, however
// small it is seen, and with less contrast.
import * as THREE from 'three';
import { onceSent } from './sent.js';

// w, h: metres of a picture. y, r: its rows in the atlas (px, of 2048). hue: its
// own mean colour, for a light of 1. own: how light it is outdoors (a crop, that
// takes nothing from the ground). gap: metres between its rows.
export const PLANTS = {
  pasture: { w: 0.68, h: 0.17, hue: [0.86, 1.1, 0.34] },
  meadow: { w: 1.28, h: 0.32, hue: [0.88, 1.09, 0.34] },
  ears: { w: 2.08, h: 0.52, hue: [1.02, 1.04, 0.42] },
  dry: { w: 1.6, h: 0.4, hue: [1.16, 1.0, 0.44] },
  flowers: { w: 1.6, h: 0.4, hue: [0.92, 1.08, 0.38] },
  fern: { w: 2, h: 0.5, hue: [0.74, 1.14, 0.3] },
  litter: { w: 0.52, h: 0.13, hue: [1.5, 0.92, 0.42] },
  wheat: { w: 3.8, h: 0.95, hue: [1.33, 0.96, 0.43] },
  stubble: { w: 0.8, h: 0.2, hue: [1.26, 0.97, 0.5] },
  heath: { w: 0.88, h: 0.22, hue: [1.06, 1.04, 0.4] },
  maize: { w: 5, h: 2.5, r: 256, hue: [0.78, 1.13, 0.35] },
  vine: { w: 3.5, h: 1.75, r: 256, hue: [0.68, 1.17, 0.27] },
  sunflower: { w: 3.6, h: 1.8, r: 256, hue: [0.93, 1.1, 0.23] },
};
const W = 512, H = 2048, LEVELS = 6;
let y = 0;
Object.values(PLANTS).forEach((p, i) => {
  p.at = i;
  p.y = y;
  y += p.r = p.r || 128;
});
export const PLANT_GAIN = 3; // (a factor of 3 at most)

let atlas = null, asked = null;
export function plantAtlas() {
  if (atlas) return atlas;
  // (until the picture is there: nothing)
  const t = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return (atlas = t);
}

// The colour on the left, the cover beside it, then the smaller ones below one
// another.
export function loadPlants() {
  if (asked) return asked;
  return (asked = (async () => {
    const im = await new THREE.ImageLoader().loadAsync('assets/materials/ground/plants.webp');
    const c = document.createElement('canvas'), t = plantAtlas(), levels = [];
    c.width = 2 * W;
    c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    let down = 0;
    for (let l = 0; l < LEVELS; l++) {
      const w = W >> l, h = H >> l, px = new Uint8Array(w * h * 4);
      const x = l ? 2 * W : 0, top = l ? down : 0;
      g.drawImage(im, x, top, w, h, 0, 0, w, h);
      g.drawImage(im, x + (l ? W / 2 : W), top, w, h, w, 0, w, h);
      if (l) down += h;
      const d = g.getImageData(0, 0, 2 * w, h).data;
      for (let j = 0, o = 0; j < h; j++) {
        for (let i = 0, a = j * 8 * w, b = a + 4 * w; i < w; i++, o += 4, a += 4, b += 4) {
          px[o] = d[a];
          px[o + 1] = d[a + 1];
          px[o + 2] = d[a + 2];
          px[o + 3] = d[b];
        }
      }
      levels.push({ data: px, width: w, height: h });
      await new Promise((f) => setTimeout(f));
    }
    c.width = c.height = 0;
    t.dispose(); // (another size: it is created again)
    t.image = { data: levels[0].data, width: W, height: H };
    t.mipmaps = levels;
    t.needsUpdate = true;
  })().catch((e) => {
    asked = null;
    console.warn('plants', e && e.message);
  }));
}
