// The leaves of the trees in the three other seasons (tools/blender/trees/season.py and
// season_far.py): put on the card in the place of those of the summer, in the same textures. The
// meshes and the pictures of the trees stay as they are, and so do their programs.
import * as THREE from 'three';
import { SEASON, LARCH, BLOSSOM } from './season.js';
import PLACES from '../../../../assets/models/trees/season.json';

const DIR = 'assets/models/trees/season_', S = 2048;
const got = new Map(); // (kept: they come back at once)
const picture = (name, srgb) => {
  if (!got.has(name)) {
    const p = new THREE.ImageLoader().loadAsync(DIR + name).then(async (im) => {
      if (im.decode) await im.decode().catch(() => {});
      return im;
    });
    p.catch(() => got.delete(name));
    got.set(name, p);
  }
  return got.get(name).then((im) => {
    const t = new THREE.Texture(im);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  });
};

// What to copy: from (x, y) of the picture of the season, so wide and so high, to (x, y) of the atlas
// (from the top left corner)
const places = (all, k = 1) => [
  ...(all ? [[0, 0, 1536, 1024, 1024, 0], [0, 1024, 1536, 1024, 1024, 1024], [1536, 0, 512, 512, 2560, 0]] : []),
  [1536, 1024, 512, 512, 2560, 1024],
  // (the larch, cut in two in the places of the box: that one never changes)
  [1536, 512, 512, 512, 0, 1024],
  [1536, 1536, 512, 512, 0, 1536],
].map((r) => r.map((v) => v * k));
// The same places in the next sizes of the atlas, that lie below the picture (strokes.py): the bare
// twigs are drawn again in each of them, their mean would be a pale film. [size, ...copy]
function sizes(rects, n) {
  const out = [];
  for (let l = 1, x0 = 0; l <= n; x0 += S >> l++) {
    for (const [x, y, w, h, u, v] of rects) {
      const k = 1 << l, a = Math.ceil(x / k), b = Math.ceil(y / k), c = Math.floor((x + w) / k), d = Math.floor((y + h) / k);
      if (c > a && d > b) out.push([x0 + a, S + b, c - a, d - b, a + (u - x) / k, b + (v - y) / k, l]);
    }
  }
  return out;
}
function copies(id) {
  const all = id !== 'spring', bare = id === 'winter', row = PLACES.row, more = (list, n) => (bare ? [...list, ...sizes(list, n)] : list);
  return [
    ['far', `${id}_far.webp`, true, more(places(all), 4)],
    ['cards', `${id}_cards.webp`, true, more([...(all ? PLACES.leafy.map(([a, b, c, d]) => [a - 1, b - 1, c - a + 2, d - b + 2, a - 1, b - 1]) : []), [0, all ? row : 0, S, S - row, 0, row]], 3)],
    ['cardsN', 'cards_nrm.jpg', false, [[0, 0, S / 2, (S - row) / 2, 0, row / 2]]],
    ...(bare ? [['farSun', 'winter_sun.webp', false, places(true, 0.5)]] : []),
  ];
}

const worn = new WeakMap(); // renderer: { texture: season }
const BOX = new THREE.Box2(), TO = new THREE.Vector2();
// (their pictures, before the season changes)
export const bringLeaves = (id) => Promise.all((id === 'summer' ? [] : copies(id)).map(([, file, srgb]) => picture(file, srgb).then((t) => t.dispose())));
// Puts the leaves of the season on the card. rest(): between two of the steps.
export async function wearLeaves(renderer, lib, rest = async () => {}, still = () => true) {
  const id = SEASON.id;
  if (!worn.has(renderer)) worn.set(renderer, {});
  const now = worn.get(renderer), list = id === 'summer' ? [] : copies(id);
  const ready = await Promise.all(list.map(async ([name, file, srgb, rects]) => [name, await picture(file, srgb), rects]));
  if (!still()) return ready.forEach(([, t]) => t.dispose());
  for (const name of ['farSun', 'cardsN', 'cards', 'far']) {
    const one = ready.find((r) => r[0] === name), to = one ? id : undefined, tex = lib[name];
    if (now[name] === to) continue;
    await rest();
    if (!still()) break;
    // (first those of the summer again: what the last season changed is no longer there)
    // (a landscape that begins has none yet: those of another one, still shown, are left alone)
    if (renderer.properties.has(tex) && renderer.properties.get(tex).__webglTexture) tex.needsUpdate = true;
    renderer.initTexture(tex);
    now[name] = to;
    if (!one) continue;
    const [, from, rects] = one, H = tex.image.height, h1 = from.image.height;
    renderer.initTexture(from);
    const last = rects.filter((r) => !r[6]).length - 1;
    rects.forEach(([x, y, w, h, u, v, l = 0], i) => {
      tex.generateMipmaps = i === last; // (its smaller sizes, once it is whole; then those that are drawn)
      BOX.min.set(x, h1 - y - h);
      BOX.max.set(x + w, h1 - y);
      renderer.copyTextureToTexture(from, tex, BOX, TO.set(u, (H >> l) - v - h), 0, l);
    });
    tex.generateMipmaps = true;
  }
  for (const [, t] of ready) t.dispose();
}

// ------------------------------------------------------------ the meshes ---
const OPEN = 0.5; // (as in season_far.py)
const made = new Map();
// The mesh of a tree in this season, or null: that of the summer. kind: 0 to 11 (KINDS in trees3d.js)
export function seasonMesh(geometry, kind) {
  const id = SEASON.id, larch = kind === LARCH, moved = larch ? PLACES.larch : kind === BLOSSOM && id === 'spring' ? PLACES.blossom : null, bare = id === 'winter' && (larch || (kind % 6 >= 2 && kind % 6 <= 4));
  if (id === 'summer' || (!moved && !bare)) return null;
  const key = geometry.uuid + (moved ? kind : '') + (bare ? 'bare' : '');
  if (made.has(key)) return made.get(key);
  const g = new THREE.BufferGeometry(), A = geometry.attributes, tree = A._tree, N = tree.count;
  g.setIndex(geometry.index);
  for (const k in A) g.setAttribute(k, A[k]);
  if (moved) {
    const uv = A.uv.clone(), z = tree.clone();
    for (let i = 0; i < N; i++) {
      if (tree.getZ(i) <= 0.5) {
        z.setZ(i, 2 / 255); // (a bark that is not the spruce's: that one goes dark among its needles)
        continue;
      }
      const x = uv.getX(i) * S, y = (1 - uv.getY(i)) * S;
      const c = moved.find(([a, b, c1, d]) => x > a - 2 && x < c1 + 2 && y > b - 2 && y < d + 2);
      if (!c) continue;
      const k = (c[6] - c[4]) / (c[2] - c[0]), q = (c[7] - c[5]) / (c[3] - c[1]);
      uv.setXY(i, (c[4] + (x - c[0]) * k) / S, 1 - (c[5] + (y - c[1]) * q) / S);
    }
    g.setAttribute('uv', uv);
    if (larch) g.setAttribute('_tree', z);
  }
  if (bare) {
    // (no leaves: the sun and the sky come through its crown)
    const T = g.attributes._tree.clone(), sun = A._sun.clone(), open = (v) => 1 - (1 - v) * OPEN;
    for (let i = 0; i < N; i++) {
      T.setX(i, open(T.getX(i)));
      if (larch && T.getZ(i) > 0.87) T.setZ(i, T.getZ(i) > 0.95 ? 1 : 228 / 255); // (no needles: see PINE_TELL in trees3d.js)
      sun.setXYZW(i, open(sun.getX(i)), open(sun.getY(i)), open(sun.getZ(i)), open(sun.getW(i)));
    }
    g.setAttribute('_tree', T);
    g.setAttribute('_sun', sun);
  }
  g.boundingSphere = geometry.boundingSphere;
  g.boundingBox = geometry.boundingBox;
  made.set(key, g);
  return g;
}
