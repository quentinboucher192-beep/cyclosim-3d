// The bike: an aero road bike modelled in Blender (tools/blender/bike), in
// the frame of rider.js (+Z forward, +Y up, -X = drive side, metres, origin
// on the ground). One draw call for all its rigid parts and a single shader for
// all its materials: every vertex carries the number of its material and of its
// part, and the ambient occlusion baked in Blender.
//
//   await preloadBike(model);       // once, before the first `new Bike3D`
//   const bike = new Bike3D({ color: '#b5121b', model });
//   bike.setEnvironment(envMap, 0.9);
//   bike.update(dt, { speed, cadence, crankAngle, wheelAngle, steer });
//
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { pack } from './packed.js';

const TAU = Math.PI * 2;
const R = 0.336; // wheel radius, from the axle to the road
const DIR = 'assets/models/bike/';
const ATLAS = [2048, 1024]; // pixels of atlas.webp
const COGS = [30, 27, 24, 21, 19, 17, 16, 15, 14, 13, 12, 11]; // teeth, as in tools/blender/bike/common.py

// colour (linear), roughness | metalness, varnish, its roughness, sheen of
// the bare material | streaks, dried drops, scratches, relief (mm)
// (the blacks are told apart by their grey and by their gloss: dusty tyres,
// lacquered rims, silky bar and post, soft tape)
const LOOK = {
  paint: [[1, 1, 1], 0.4, 0.5, 1, 0.03, 0.15, 0.05, 0.08, 0, 0],
  decal: [[1, 1, 1], 0.4, 0.5, 1, 0.03, 0.15, 0.05, 0.08, 0, 0],
  carbon: [[0.0125, 0.0127, 0.0135], 0.45, 0.0, 1, 0.07, 0.3, 0.12, 0.08, 0, 0],
  satin: [[0.0165, 0.0168, 0.0178], 0.46, 0.0, 0.45, 0.3, 0.6, 0.14, 0.06, 0, 0],
  rim: [[0.0098, 0.01, 0.0108], 0.5, 0.0, 1, 0.085, 0.3, 0.1, 0.1, 0, 0],
  tyre: [[0.042, 0.0412, 0.04], 0.93, 0.0, 0, 0.5, 0.5, 0.1, 0.18, 0, 0.5],
  rubber: [[0.026, 0.026, 0.027], 0.7, 0.0, 0, 0.5, 0.8, 0.1, 0.1, 0, 0],
  tape: [[0.0225, 0.0225, 0.0235], 0.8, 0.0, 0, 0.5, 0.6, 0.12, 0.08, 0, 0.5],
  hood: [[0.016, 0.016, 0.017], 0.56, 0.0, 0, 0.5, 0.9, 0.14, 0.05, 0, 0.1],
  saddle: [[0.0145, 0.0145, 0.0155], 0.44, 0.0, 0, 0.5, 1, 0.12, 0.05, 0, 0.14],
  metal: [[0.52, 0.52, 0.53], 0.27, 1.0, 0, 0.5, 1, 0.16, 0.12, 0.2, 0],
  turned: [[0.5, 0.5, 0.51], 0.3, 1.0, 0, 0.5, 1, 0.16, 0.1, 0.25, 0],
  cog: [[0.44, 0.44, 0.445], 0.33, 1.0, 0, 0.5, 1, 0.2, 0.16, 0.2, 0],
  chain: [[0.4, 0.4, 0.395], 0.38, 1.0, 0, 0.5, 1, 0.2, 0.15, 0.1, 0],
  darkmetal: [[0.044, 0.0445, 0.048], 0.36, 0.6, 0, 0.5, 1, 0.2, 0.12, 0.1, 0],
  plastic: [[0.0195, 0.0195, 0.0208], 0.5, 0.0, 0, 0.5, 0.95, 0.16, 0.1, 0, 0],
  bottle: [[0.66, 0.68, 0.69], 0.4, 0.0, 0, 0.5, 0.9, 0.14, 0.1, 0, 0],
  cap: [[0.022, 0.022, 0.024], 0.45, 0.0, 0, 0.5, 0.95, 0.12, 0.1, 0, 0],
  screen: [[1, 1, 1], 0.45, 0.0, 1, 0.05, 0.3, 0.02, 0.05, 0, 0],
  steel: [[0.27, 0.27, 0.272], 0.42, 1.0, 0, 0.5, 1, 0.3, 0.2, 0.2, 0],
};
const NAMES = Object.keys(LOOK);
const ID = Object.fromEntries(NAMES.map((n, i) => [n, i]));
// What turns as one piece, in the order in which it is drawn, all in one go: the
// smallest first, that a bike far away does without, and the wheels last, of
// which a fast one draws less. (The cassette, open at the back, is drawn on its
// own; it is there for the shadow.)
const RIGID = ['jockey_up', 'jockey_low', 'pedal_right', 'pedal_left', 'frame', 'steer', 'crank', 'wheel_rear', 'wheel_front'];
const PARTS = [...RIGID, 'cassette'], WHEEL = RIGID.indexOf('wheel_rear');
const NUMBER = 32; // a vertex says: its material + 32 x its part
// what turns in a lathe shines in fans; the chain is oily; shoes scratch the
// plates of the pedals
const MATERIAL_OF = (node, name) => {
  if (name === 'metal') {
    if (node === 'chain_link') return 'chain';
    if (node === 'cassette') return 'cog';
    if (/^(wheel|crank|jockey)/.test(node)) return 'turned';
    if (/^pedal/.test(node)) return 'steel';
  }
  return name in ID ? name : 'plastic';
};

// The bikes. They only differ by their looks: the places where the rider holds,
// sits and pedals are the same on all of them, and nothing else knows which one
// is ridden. The first one is whole in bike.glb; the others have a file of their
// own with the parts that are not those of the first (tools/blender/bike/models).
const known = (model) => (model in OWN ? model : 'route');
const OWN = {
  // (each a file of its own, read when it is asked for: see build-renderer.mjs)
  acier: () => import('../../../../assets/models/bike/bike-acier.glb'),
  chrono: () => import('../../../../assets/models/bike/bike-chrono.glb'),
  gravel: () => import('../../../../assets/models/bike/bike-gravel.glb'),
  grimpeur: () => import('../../../../assets/models/bike/bike-grimpeur.glb'),
  // --- made by tools/blender/bike/models/gamme.py: a frame, a fork, a post; the
  // rest is in bike-kit.glb, the same for all of them
  fleche: () => import('../../../../assets/models/bike/bike-fleche.glb'),
  lame: () => import('../../../../assets/models/bike/bike-lame.glb'),
  rafale: () => import('../../../../assets/models/bike/bike-rafale.glb'),
  faucon: () => import('../../../../assets/models/bike/bike-faucon.glb'),
  cobalt: () => import('../../../../assets/models/bike/bike-cobalt.glb'),
  eclair: () => import('../../../../assets/models/bike/bike-eclair.glb'),
  mistral: () => import('../../../../assets/models/bike/bike-mistral.glb'),
  comete: () => import('../../../../assets/models/bike/bike-comete.glb'),
  foudre: () => import('../../../../assets/models/bike/bike-foudre.glb'),
  sommet: () => import('../../../../assets/models/bike/bike-sommet.glb'),
  plume: () => import('../../../../assets/models/bike/bike-plume.glb'),
  equilibre: () => import('../../../../assets/models/bike/bike-equilibre.glb'),
  edelweiss: () => import('../../../../assets/models/bike/bike-edelweiss.glb'),
  isard: () => import('../../../../assets/models/bike/bike-isard.glb'),
  altitude: () => import('../../../../assets/models/bike/bike-altitude.glb'),
  neve: () => import('../../../../assets/models/bike/bike-neve.glb'),
  galibier: () => import('../../../../assets/models/bike/bike-galibier.glb'),
  aigle: () => import('../../../../assets/models/bike/bike-aigle.glb'),
  horizon: () => import('../../../../assets/models/bike/bike-horizon.glb'),
  pave: () => import('../../../../assets/models/bike/bike-pave.glb'),
  randonneur: () => import('../../../../assets/models/bike/bike-randonneur.glb'),
  quatresaisons: () => import('../../../../assets/models/bike/bike-quatresaisons.glb'),
  littoral: () => import('../../../../assets/models/bike/bike-littoral.glb'),
  vallee: () => import('../../../../assets/models/bike/bike-vallee.glb'),
  grandlarge: () => import('../../../../assets/models/bike/bike-grandlarge.glb'),
  brevet: () => import('../../../../assets/models/bike/bike-brevet.glb'),
  crepuscule: () => import('../../../../assets/models/bike/bike-crepuscule.glb'),
  infini: () => import('../../../../assets/models/bike/bike-infini.glb'),
  prologue: () => import('../../../../assets/models/bike/bike-prologue.glb'),
  triathlon: () => import('../../../../assets/models/bike/bike-triathlon.glb'),
  piste: () => import('../../../../assets/models/bike/bike-piste.glb'),
  soufflerie: () => import('../../../../assets/models/bike/bike-soufflerie.glb'),
  aiguille: () => import('../../../../assets/models/bike/bike-aiguille.glb'),
  contrevent: () => import('../../../../assets/models/bike/bike-contrevent.glb'),
  poursuite: () => import('../../../../assets/models/bike/bike-poursuite.glb'),
  fusee: () => import('../../../../assets/models/bike/bike-fusee.glb'),
  heure: () => import('../../../../assets/models/bike/bike-heure.glb'),
  coursegravel: () => import('../../../../assets/models/bike/bike-coursegravel.glb'),
  aventure: () => import('../../../../assets/models/bike/bike-aventure.glb'),
  monstre: () => import('../../../../assets/models/bike/bike-monstre.glb'),
  terrerouge: () => import('../../../../assets/models/bike/bike-terrerouge.glb'),
  causse: () => import('../../../../assets/models/bike/bike-causse.glb'),
  foret: () => import('../../../../assets/models/bike/bike-foret.glb'),
  pisteblanche: () => import('../../../../assets/models/bike/bike-pisteblanche.glb'),
  poussiere: () => import('../../../../assets/models/bike/bike-poussiere.glb'),
  boue: () => import('../../../../assets/models/bike/bike-boue.glb'),
  // --- classic.py: old frames of steel
  annees70: () => import('../../../../assets/models/bike/bike-annees70.glb'),
  annees90: () => import('../../../../assets/models/bike/bike-annees90.glb'),
  titane: () => import('../../../../assets/models/bike/bike-titane.glb'),
  dolcevita: () => import('../../../../assets/models/bike/bike-dolcevita.glb'),
  annees50: () => import('../../../../assets/models/bike/bike-annees50.glb'),
  pionnier: () => import('../../../../assets/models/bike/bike-pionnier.glb'),
  porteur: () => import('../../../../assets/models/bike/bike-porteur.glb'),
  pignonfixe: () => import('../../../../assets/models/bike/bike-pignonfixe.glb'),
  carbone99: () => import('../../../../assets/models/bike/bike-carbone99.glb'),
};
// What the bikes of one category share besides, read with the first of them
const MORE = {
  road: () => import('../../../../assets/models/bike/bike-kit_road.glb'),
  tt: () => import('../../../../assets/models/bike/bike-kit_tt.glb'),
  gravel: () => import('../../../../assets/models/bike/bike-kit_gravel.glb'),
  classic: () => import('../../../../assets/models/bike/bike-kit_classic.glb'),
};
export const BIKES = ['route', ...Object.keys(OWN)];
// What a bike changes in LOOK, and materials of the shared parts that become
// others: { node: { name in the file: name in LOOK } }.
const FULL = { rim: [[0.0125, 0.0128, 0.0138], 0.5, 0.0, 1, 0.06, 0.3, 0.03, 0.04, 0, 0] }; // (a full wheel is a large mirror: clean, a little lighter)
const GRIT = { tyre: [[0.042, 0.0412, 0.04], 0.93, 0.0, 0, 0.5, 0.5, 0.1, 0.22, 0, 0.3] }; // (the rubber of tyres with knobs)
const CLOTH = { cap: [[0.150, 0.098, 0.050], 0.82, 0.0, 0, 0.5, 0.5, 0.16, 0.14, 0, 0.16] };
const TAN = { cap: [[0.30, 0.185, 0.095], 0.72, 0.0, 0, 0.5, 0.6, 0.12, 0.1, 0, 0] };
// Polished alloy and chrome, leather, bare cotton on the flanks of the tyres
// (`cap`), no print on the rims (`turned`)
const OLD = {
  metal: [[0.60, 0.60, 0.605], 0.2, 1.0, 0, 0.5, 1, 0.16, 0.08, 0.2, 0],
  turned: [[0.60, 0.60, 0.605], 0.24, 1.0, 0, 0.5, 1, 0.16, 0.08, 0.2, 0],
  steel: [[0.50, 0.50, 0.505], 0.28, 1.0, 0, 0.5, 1, 0.2, 0.1, 0.2, 0],
  darkmetal: [[0.34, 0.34, 0.345], 0.32, 1.0, 0, 0.5, 1, 0.2, 0.1, 0.15, 0],
  tape: [[0.125, 0.052, 0.022], 0.62, 0.0, 0, 0.5, 0.7, 0.12, 0.08, 0, 0.5],
  saddle: [[0.108, 0.040, 0.016], 0.38, 0.0, 0, 0.5, 1, 0.14, 0.05, 0, 0.12],
  cap: [[0.36, 0.215, 0.105], 0.66, 0.0, 0, 0.5, 0.6, 0.12, 0.1, 0, 0],
};
const BLACK = [[0.030, 0.030, 0.030], 0.8, 0.0, 0, 0.5, 0.6, 0.12, 0.12, 0, 0];
const BARE = [[1, 1, 1], 0.36, 1.0, 0, 0.5, 0.7, 0.12, 0.08, 0.1, 0];
const LOOKS = {
  coursegravel: GRIT,
  aventure: { ...GRIT, ...CLOTH },
  monstre: { ...GRIT, steel: [[0.56, 0.56, 0.54], 0.35, 0.0, 0.6, 0.12, 0.9, 0.14, 0.12, 0, 0] }, // (the legs of its fork)
  terrerouge: { ...GRIT, ...TAN, steel: [[0.026, 0.026, 0.027], 0.7, 0.0, 0, 0.5, 0.8, 0.1, 0.1, 0, 0] },
  causse: GRIT,
  foret: { ...GRIT, ...CLOTH },
  pisteblanche: GRIT,
  poussiere: { ...GRIT, ...TAN },
  boue: { ...GRIT, ...TAN },
  acier: OLD,
  annees70: { ...OLD, cap: BLACK, tape: [[0.60, 0.59, 0.56], 0.55, 0.0, 0, 0.5, 0.7, 0.2, 0.14, 0, 0.4], hood: [[0.155, 0.060, 0.026], 0.6, 0.0, 0, 0.5, 0.9, 0.14, 0.05, 0, 0.1], saddle: [[0.0145, 0.0145, 0.0155], 0.40, 0.0, 0, 0.5, 1, 0.12, 0.05, 0, 0.14] },
  annees90: { ...OLD, tape: [[0.60, 0.59, 0.57], 0.55, 0.0, 0, 0.5, 0.7, 0.2, 0.14, 0, 0.4], saddle: LOOK.saddle, satin: [[0.46, 0.46, 0.465], 0.3, 1.0, 0, 0.5, 1, 0.16, 0.1, 0.2, 0], cap: LOOK.cap },
  // bare metal, brushed: no varnish
  titane: { paint: BARE, decal: BARE, cap: [[0.30, 0.185, 0.095], 0.72, 0.0, 0, 0.5, 0.6, 0.12, 0.1, 0, 0], tape: OLD.tape, saddle: OLD.saddle },
  dolcevita: { ...OLD, tape: [[0.60, 0.59, 0.56], 0.55, 0.0, 0, 0.5, 0.7, 0.2, 0.14, 0, 0.4], hood: [[0.155, 0.060, 0.026], 0.6, 0.0, 0, 0.5, 0.9, 0.14, 0.05, 0, 0.1] },
  annees50: { ...OLD, cap: [[0.50, 0.43, 0.32], 0.7, 0.0, 0, 0.5, 0.6, 0.14, 0.12, 0, 0], hood: [[0.155, 0.060, 0.026], 0.6, 0.0, 0, 0.5, 0.9, 0.14, 0.05, 0, 0.1] },
  // brass, rims of wood (`plastic`: the rims of carbon have a print), pale rubber
  pionnier: {
    ...OLD,
    turned: [[0.52, 0.36, 0.14], 0.3, 1.0, 0, 0.5, 1, 0.2, 0.12, 0.2, 0],
    plastic: [[0.200, 0.088, 0.030], 0.5, 0.0, 0.8, 0.2, 0.7, 0.16, 0.1, 0, 0],
    metal: [[0.36, 0.355, 0.34], 0.34, 1.0, 0, 0.5, 1, 0.24, 0.16, 0.2, 0],
    cap: [[0.55, 0.48, 0.36], 0.75, 0.0, 0, 0.5, 0.6, 0.16, 0.14, 0, 0],
    hood: [[0.105, 0.043, 0.018], 0.62, 0.0, 0, 0.5, 0.8, 0.14, 0.08, 0, 0.3],
  },
  porteur: { ...OLD, cap: [[0.40, 0.31, 0.20], 0.78, 0.0, 0, 0.5, 0.6, 0.14, 0.12, 0, 0.1], hood: [[0.155, 0.060, 0.026], 0.6, 0.0, 0, 0.5, 0.9, 0.14, 0.05, 0, 0.1] },
  pignonfixe: { cap: [[0.60, 0.60, 0.585], 0.4, 0.0, 1, 0.06, 0.3, 0.04, 0.05, 0, 0], turned: OLD.turned },
  carbone99: { metal: OLD.metal, turned: OLD.turned },
  chrono: FULL,
  prologue: FULL,
  piste: FULL,
  soufflerie: FULL,
  contrevent: FULL,
  poursuite: FULL,
  fusee: FULL,
  heure: FULL,
  // matt paint, waxed cloth for the bag (`cap`), rims without lacquer
  gravel: {
    paint: [[1, 1, 1], 0.62, 0.1, 0.35, 0.5, 0.4, 0.08, 0.14, 0, 0],
    decal: [[1, 1, 1], 0.62, 0.1, 0.35, 0.5, 0.4, 0.08, 0.14, 0, 0],
    tyre: [[0.042, 0.0412, 0.04], 0.93, 0.0, 0, 0.5, 0.5, 0.1, 0.22, 0, 0.3],
    cap: [[0.150, 0.098, 0.050], 0.82, 0.0, 0, 0.5, 0.5, 0.16, 0.14, 0, 0.16],
  },
  // (`steel`: the mudguards and the glass of the rear lamp; `cap`: bags, flanks of the tyres)
  // (on this one, the bellows)
  pave: { cap: [[0.30, 0.185, 0.095], 0.72, 0.0, 0, 0.5, 0.6, 0.12, 0.1, 0, 0], steel: [[0.026, 0.026, 0.027], 0.7, 0.0, 0, 0.5, 0.8, 0.1, 0.1, 0, 0] },
  randonneur: {
    steel: [[0.60, 0.60, 0.605], 0.22, 1.0, 0, 0.5, 1, 0.12, 0.08, 0.15, 0],
    tape: [[0.115, 0.050, 0.022], 0.62, 0.0, 0, 0.5, 0.7, 0.12, 0.08, 0, 0.5],
    saddle: [[0.100, 0.040, 0.017], 0.4, 0.0, 0, 0.5, 1, 0.14, 0.05, 0, 0.12],
    cap: [[0.200, 0.120, 0.058], 0.78, 0.0, 0, 0.5, 0.6, 0.14, 0.12, 0, 0.1],
  },
  quatresaisons: { steel: [[0.58, 0.58, 0.56], 0.4, 0.0, 0.4, 0.2, 0.9, 0.16, 0.14, 0, 0] },
  brevet: { cap: [[0.26, 0.165, 0.085], 0.76, 0.0, 0, 0.5, 0.6, 0.12, 0.1, 0, 0.08] },
  crepuscule: { steel: [[0.42, 0.012, 0.010], 0.25, 0.0, 1, 0.05, 0.4, 0.04, 0.04, 0, 0] },
};
const GEARED = { steer: { carbon: 'metal' }, cassette: { darkmetal: 'plastic' }, jockey_up: { darkmetal: 'plastic' }, jockey_low: { darkmetal: 'plastic' } };
const TURNED = {
  monstre: { pedal_right: { metal: 'darkmetal' }, pedal_left: { metal: 'darkmetal' } },
  acier: GEARED,
  annees70: GEARED,
  annees50: GEARED,
  porteur: GEARED,
  dolcevita: { ...GEARED, steer: { carbon: 'metal', paint: 'metal' } }, // (its fork is all chrome)
  annees90: { ...GEARED, steer: {}, wheel_rear: { satin: 'turned' }, wheel_front: { satin: 'turned' } },
  pionnier: { wheel_rear: { turned: 'plastic' }, wheel_front: { turned: 'plastic' } },
  pignonfixe: { wheel_rear: { rim: 'cap' }, wheel_front: { rim: 'cap' } },
  carbone99: { steer: { paint: 'carbon' } },
  // (`steel` is a mudguard or a lamp on these)
  quatresaisons: { pedal_right: { metal: 'darkmetal' }, pedal_left: { metal: 'darkmetal' } },
  crepuscule: { pedal_right: { metal: 'darkmetal' }, pedal_left: { metal: 'darkmetal' } },
};

const loading = {}; // model: promise of its kit
const kits = {}; // model: { nodes: {name: {origin, geometry}}, data, textures }
let pictures = null; // promise of the three pictures, the same for all

export function preloadBike(model = 'route') {
  const k = known(model);
  loading[k] ||= load(k).then(
    (kit) => void (kits[k] = kit),
    (e) => {
      delete loading[k]; // (another try stays possible)
      throw e;
    },
  );
  return loading[k];
}

async function readPictures() {
  const tl = new THREE.TextureLoader(), all = {};
  await Promise.all(Object.entries({ atlas: 'atlas.webp', detail: 'detail.jpg', bump: 'bump.jpg' }).map(async ([k, f]) => (all[k] = await tl.loadAsync(DIR + f))));
  for (const [k, t] of Object.entries(all)) {
    if (k !== 'atlas') t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.flipY = false;
  }
  return all;
}

// The other bikes are packed, half the size (tools/models/squeeze.mjs): gzip, and
// in each view of the file one column of numbers after the other, each as the
// step from the one before it, their low bytes first. The triangles are a walk from
// neighbour to neighbour: two corners are those of the edge it came through.
async function unpack(packed) {
  const glb = new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const h = new DataView(glb.buffer).getUint32(12, true), { bufferViews } = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + h)));
  for (const { byteOffset = 0, byteLength, byteStride, extras: { w, walk, all } } of bufferViews) {
    const to = glb.subarray(28 + h + byteOffset, 28 + h + byteOffset + byteLength), from = to.slice();
    if (walk) {
      const T = byteLength / 6, open = [];
      let high = 0, last = 0, o = 0, h = 0, s = T * 3;
      const next = (low, up) => {
        const d = from[low] + (from[up] << 8), x = (all ? high - d : last + d) & 65535;
        if (x >= high) high = x + 1;
        return (last = x);
      };
      const put = (x) => {
        to[o++] = x & 255;
        to[o++] = x >> 8;
      };
      for (let t = 0; t < T; t++) {
        if (h === open.length) open.push(next(s, s++ + walk * 2), next(s, s++ + walk * 2));
        const a = open[h++], b = open[h++], c = next(T + t, T * 2 + t), f = from[t];
        put(a);
        put(b);
        put(c);
        if (f & 1) open.push(c, b);
        if (f & 2) open.push(a, c);
        if (f & 4) open.push(b, a);
      }
      continue;
    }
    const n = byteLength / w, cols = byteStride ? byteStride / w : 1, rows = n / cols;
    for (let c = 0, o = 0; c < cols; c++) for (let r = 0, x = 0; r < rows; r++, o++) {
      const k = (r * cols + c) * w;
      x += from[o] + (w === 2 ? from[n + o] << 8 : 0);
      to[k] = x & 255;
      if (w === 2) to[k + 1] = (x >> 8) & 255;
    }
  }
  return glb;
}

const parse = async (file) => {
  let glb = (await file).default;
  if (glb[0] === 0x1f && glb[1] === 0x8b) glb = await unpack(glb);
  return new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
};

async function load(model) {
  pictures ||= readPictures().catch((e) => {
    pictures = null;
    throw e;
  });
  const [textures, ...files] = await Promise.all([
    pictures,
    parse(import('../../../../assets/models/bike/bike.glb')), // (a file of its own as well)
    ...(OWN[model] ? [parse(OWN[model]())] : []),
  ]);
  const data = Object.assign({}, ...files.map((f) => f.scene.userData));
  const shelf = data.kit ? await Promise.all([parse(import('../../../../assets/models/bike/bike-kit.glb')), ...[data.more || []].flat().map((k) => parse(MORE[k]()))]) : [];
  // a node of the bike's own file takes the place of the one of the first bike,
  // of which it may keep some materials ({ share: { node: [names] } }), or take
  // some of another node of its own (the rim is the same on both wheels:
  // { same: { node: { other: [names] } } })
  const pivots = {}, nodes = {};
  for (const f of files) for (const pivot of f.scene.children) {
    const from = (pivots[pivot.name] || []).map((p) => ({ ...p, only: (data.share || {})[pivot.name] || [] }));
    pivots[pivot.name] = [...from, { pivot, parser: f.parser }];
  }
  for (const [name, l] of Object.entries(pivots)) {
    // (all that is its own comes from the kit)
    if (l.length === 1 && (data.kit || {})[name]) l[0].only = (data.share || {})[name] || [];
    const { position } = l[l.length - 1].pivot, more = Object.entries((data.same || {})[name] || {}).map(([k, only]) => ({ ...pivots[k][pivots[k].length - 1], only }));
    // (parts of the kit, moved to where this bike has them)
    for (const [part, ...at] of (data.kit || {})[name] || []) for (const { scene, parser } of shelf) {
      const pivot = scene.children.find((p) => p.name === part);
      if (pivot) more.push({ pivot, parser, at });
    }
    nodes[name] = { origin: position.clone(), geometry: await merge(name, [...l, ...more], (TURNED[model] || {})[name] || {}) };
    await new Promise((go) => setTimeout(go)); // (the page may answer in between)
  }
  return { nodes, whole: join(nodes), data, textures };
}

// The parts in one geometry, their lists one after the other in each version.
// userData.levels: [{ cog, cogs: the cassette (where, how much), from: where the
// drawing starts, with everything, without the jockeys, without the pedals
// either; dark: where the shadow starts (its cassette is seen from both sides:
// it comes a second time, turned over); steady, all: the ends }, …]
function join(nodes) {
  const list = PARTS.map((name) => nodes[name].geometry), geo = new THREE.BufferGeometry(), first = [];
  const count = list.reduce((n, g) => (first.push(n), n + g.attributes.position.count), 0);
  for (const [name, { itemSize }] of Object.entries(list[0].attributes)) {
    const to = new Float32Array(count * itemSize);
    list.forEach((g, i) => to.set(g.attributes[name].array, first[i] * itemSize));
    geo.setAttribute(name, new THREE.BufferAttribute(to, itemSize));
  }
  const info = geo.attributes.aInfo.array;
  list.forEach((g, i) => {
    for (let k = first[i], end = k + g.attributes.position.count; k < end; k++) info[k * 3 + 2] += NUMBER * i;
  });
  const most = Math.max(...list.map((g) => g.userData.levels.length)), of = (g, l) => g.userData.levels[Math.min(l, g.userData.levels.length - 1)], cogs = list[RIGID.length];
  const size = Array.from({ length: most }, (_, l) => list.reduce((n, g) => n + of(g, l).all, l >= Math.min(2, most - 1) ? of(cogs, l).all : 0)).reduce((a, b) => a + b);
  const index = new (count > 65535 ? Uint32Array : Uint16Array)(size);
  let o = 0;
  const put = (i, start, n, over = false) => {
    const from = list[i].index.array, k = first[i];
    for (let a = start; a < start + n; a += 3) {
      index[o++] = k + from[a];
      index[o++] = k + from[over ? a + 2 : a + 1];
      index[o++] = k + from[over ? a + 1 : a + 2];
    }
  };
  geo.userData = {
    levels: Array.from({ length: most }, (_, l) => {
      const dark = o, c = of(cogs, l), from = [];
      if (l >= Math.min(2, most - 1)) put(RIGID.length, c.start, c.all, true);
      const cog = o;
      put(RIGID.length, c.start, c.all);
      RIGID.forEach((_, i) => {
        if (i === 0 || i === 2 || i === 4) from.push(o);
        const { start, steady } = of(list[i], l);
        put(i, start, steady);
      });
      const steady = o;
      RIGID.forEach((_, i) => {
        const e = of(list[i], l);
        put(i, e.start + e.steady, e.all - e.steady);
      });
      return { dark, cog, cogs: c.all, from, steady, all: o };
    }),
  };
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  // (a sphere that holds them all, however they are turned)
  const s = (geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 0)), v = new THREE.Vector3();
  list.forEach((g, i) => (s.radius = Math.max(s.radius, v.copy(nodes[PARTS[i]].origin).sub(s.center).length() + g.boundingSphere.center.length() + g.boundingSphere.radius + 0.36)));
  for (const name of PARTS) delete nodes[name].geometry;
  return geo;
}

// All the primitives of a node in one geometry, and its lighter versions: the
// same vertices, fewer triangles (tools/models/lighter.mjs), one list after the
// other. In each, what the blur of a fast wheel replaces comes last.
// geometry.userData.levels: [{ start, steady: all but that, all }, …]
async function merge(name, from, turned) {
  const parts = [];
  for (const { pivot, parser, only, at = [] } of from) {
    pivot.updateMatrixWorld(true);
    const inv = pivot.matrixWorld.clone().invert().premultiply(new THREE.Matrix4().makeTranslation(at[0] || 0, at[1] || 0, at[2] || 0));
    pivot.traverse((o) => {
      if (o.isMesh && (!only || only.includes(o.material.name))) parts.push({ g: o.geometry, m: inv.clone().multiply(o.matrixWorld), id: ID[MATERIAL_OF(name, turned[o.material.name] || o.material.name)], parser });
    });
  }
  const count = parts.reduce((s, p) => s + p.g.attributes.position.count, 0);
  const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), uv = new Float32Array(count * 2), info = new Float32Array(count * 3);
  const lists = await Promise.all(parts.map(({ g, parser }) => Promise.all([g.index, ...(g.userData.lods || []).map((i) => parser.getDependency('accessor', i))])));
  const steady = lists[0].map(() => []), fading = lists[0].map(() => []);
  const v = new THREE.Vector3();
  const wheel = name.startsWith('wheel');
  let k = 0;
  for (const [part, { g, m, id }] of parts.entries()) {
    const { position: p, normal: n, uv: t, color: c } = g.attributes;
    const { uvRange } = g.userData;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m).toArray(position, (k + i) * 3);
      v.fromBufferAttribute(n, i).normalize().toArray(normal, (k + i) * 3);
      uv[(k + i) * 2] = t.getX(i) * uvRange;
      uv[(k + i) * 2 + 1] = t.getY(i) * uvRange;
      info[(k + i) * 3] = c.getX(i);
      info[(k + i) * 3 + 1] = c.getW(i);
      info[(k + i) * 3 + 2] = id;
    }
    lists[part].forEach((ix, l) => {
      for (let i = 0; i < ix.count; i += 3) {
        const a = ix.getX(i), to = wheel && c.getW(a) > 0.02 ? fading[l] : steady[l];
        to.push(k + a, k + ix.getX(i + 1), k + ix.getX(i + 2));
      }
    });
    k += p.count;
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 3));
  let start = 0;
  geo.userData = {
    levels: steady.map((s, l) => {
      const from = start, all = s.length + fading[l].length;
      start += all;
      return { start: from, steady: s.length, all };
    }),
  };
  geo.setIndex(steady.flatMap((s, l) => s.concat(fading[l])));
  geo.computeBoundingSphere();
  return geo;
}

// ------------------------------------------------------------------- shader
// Where each part is: the matrices three.js has for a mesh, one for each part.
const PART = `int(aInfo.z / ${NUMBER}.0 + 0.01)`;
const PARTS_SEEN = `
uniform mat4 uPartSeen[${PARTS.length}];
#define modelViewMatrix uPartSeen[${PART}]
`;
const PARTS_VERT = `${PARTS_SEEN}
uniform mat4 uPartAt[${PARTS.length}];
uniform mat3 uPartTurn[${PARTS.length}];
#define modelMatrix uPartAt[${PART}]
#define normalMatrix uPartTurn[${PART}]
#define BIKE_PARTS
`;
const VERT_HEAD = `
attribute vec3 aInfo;
uniform vec4 uMatA[${NAMES.length}];
uniform vec4 uMatB[${NAMES.length}];
uniform vec4 uMatC[${NAMES.length}];
uniform vec3 uDown; // of a wheel: which way the road is (y, z), and how far
varying vec3 vObj;
varying vec3 vNObj;
varying vec2 vBikeUv;
varying vec2 vInfo;
flat varying float vMat;
flat varying vec4 vMatA;
flat varying vec4 vMatB;
flat varying vec4 vMatC;
`;

const VERT_BODY = `
int bikeId = int(mod(aInfo.z, ${NUMBER}.0) + 0.5);
vMat = aInfo.z;
vMatA = uMatA[bikeId];
vMatB = uMatB[bikeId];
vMatC = uMatC[bikeId];
vInfo = aInfo.xy;
vBikeUv = uv;
vNObj = objectNormal;
vObj = position;
#ifdef USE_INSTANCING
if (instanceMatrix[0][0] < 0.9) vInfo = vec2(vInfo.x * 0.75, 1.0); // the inner links sit between the outer ones
#endif
#ifdef BIKE_PARTS
// the tyre gives way under the rider: a flat of 6 cm, and bulging sides
float bikeSink = dot(transformed.yz, uDown.xy) - uDown.z;
if (bikeSink > 0.0 && (${PART} == ${WHEEL} || ${PART} == ${WHEEL + 1})) {
  transformed.yz -= uDown.xy * bikeSink;
  transformed.x *= 1.0 + 40.0 * bikeSink;
}
#endif
`;

// How long a mark passes over a point while the shutter is open: marks of
// this width come by every period, the shutter lets the wheel turn by arc.
const SMEAR = `
float bikeSmear(float x, float period, float width, float arc) {
  vec2 e = (x + 0.5 * width + vec2(0.5, -0.5) * arc) / period;
  vec2 c = floor(e) * width + min(fract(e) * period, width);
  return (c.x - c.y) / arc;
}
`;

// What the varnish and the metals reflect besides the sky of the environment
// map and of the hemisphere light: the grey road under the bike instead of
// grass, and along the horizon the dark line of a landscape. Its crest is a
// slow swell that slides past as the bike moves on: a varnish shows every
// notch of it, and the horizon of the map alone would turn it to milk.
const FRAG_SCENERY = `
uniform vec4 uRide; // forward (x, z), distance travelled (m), how much of it
vec3 bikeRoad(vec3 c, float y) {
  return mix(c, dot(c, vec3(0.2126, 0.7152, 0.0722)) * vec3(0.99, 0.97, 0.95), 0.92 * smoothstep(0.14, -0.08, y));
}
vec3 bikeScenery(vec3 c, vec3 d, float rough) {
  float flatLen = max(length(d.xz), 1e-3), el = d.y / flatLen;
  vec2 h = d.xz / flatLen;
  float side = abs(h.x * uRide.y - h.y * uRide.x);
  float s = dot(h, uRide.xy) * 13.0 / max(side, 0.25) + uRide.z;
  float top = 0.10 + side * (0.06 + 0.04 * sin(s * 0.21) + 0.02 * sin(s * 0.53 + 1.7));
  float soft = 0.12 + 0.6 * rough;
  // (the colours of envmap.js, which the land replaces)
  vec3 was = d.y > 0.0 ? mix(vec3(0.687, 0.791, 0.888), vec3(0.109, 0.275, 0.673), pow(d.y, 0.55)) : mix(vec3(0.687, 0.791, 0.888), vec3(0.105, 0.120, 0.065), min(-4.0 * d.y, 1.0));
  vec3 land = mix(vec3(0.150, 0.165, 0.150), vec3(0.120, 0.118, 0.115), smoothstep(0.03 + soft, -0.03 - soft, el));
  // (as bright as the map says for this light, but in its own colour)
  const vec3 lum = vec3(0.2126, 0.7152, 0.0722);
  return mix(c, land * dot(c, lum) / dot(was, lum), uRide.w * smoothstep(top + soft, top - soft, el));
}
`;

const FRAG_HEAD = `
uniform sampler2D uAtlas;
uniform sampler2D uDetail;
uniform sampler2D uBump;
uniform sampler2D uScreen;
uniform vec3 uPaint;
uniform vec3 uShade;
uniform vec3 uInk;
uniform vec3 uAccent;
uniform vec3 uSplit[2];
uniform vec3 uSplitN;
#ifdef BIKE_PARTS
uniform float uWheelArc; // how far the wheels turn while the shutter is open
uniform mat3 uPartTurn[${PARTS.length}];
float uArc; // of this part
mat3 bikeTurn;
#define normalMatrix bikeTurn
#else
uniform float uArc; // (0)
uniform mat3 normalMatrix;
#endif
varying vec3 vObj;
varying vec3 vNObj;
varying vec2 vBikeUv;
varying vec2 vInfo;
flat varying float vMat;
flat varying vec4 vMatA;
flat varying vec4 vMatB;
flat varying vec4 vMatC;
float bikeAo, bikeCoat, bikeCoatRough, bikeSpec;
vec3 bikeEnvNormal; // what the environment sees of brushed metal
${SMEAR}
vec3 bikeHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// How bright the strands of a 2/2 twill are, tows 1.8 mm wide. All of them
// are the same black: one family shines while the other lies across the light,
// and they swap as the surface turns. ex, ey: the plane of p in view space.
float bikeWeave(vec2 p, vec3 ex, vec3 ey, vec3 n, vec3 V, vec3 H) {
  p = mat2(0.7071, 0.7071, -0.7071, 0.7071) * p / 0.0018;
  vec2 i = floor(p), f = p - i - 0.5;
  float m = mod(i.x - i.y, 4.0), odd = mod(m, 2.0) < 1.0 ? -0.5 : 0.5;
  bool warp = m < 2.0;
  float along = warp ? f.y - odd : f.x + odd, across = warp ? f.x : f.y;
  vec3 T = warp ? ex + ey : ex - ey;
  T = normalize(T - n * dot(T, n)) - n * along * 0.35; // it dives under its neighbours
  T = normalize(T);
  float a = dot(T, H), b = dot(T, V);
  float shine = 0.75 * exp(-14.0 * a * a) + 0.35 * exp(-5.0 * b * b);
  return shine * (1.0 - 0.75 * smoothstep(0.26, 0.5, abs(across))) * (1.0 - 0.6 * smoothstep(0.7, 1.0, abs(along)));
}
// The atlas holds soft ramps around its letters: cut them at the middle, as
// sharp as the pixels allow (from afar what is left is the ink a pixel sees).
vec3 bikeInk(vec2 at, vec2 dx, vec2 dy) {
  vec2 texels = vec2(${ATLAS.join('.0, ')}.0);
  float w = clamp(max(length(dx * texels), length(dy * texels)) / 12.0, 0.03, 0.5);
  return clamp((textureGrad(uAtlas, at, dx, dy).rgb - 0.5 + w) / (2.0 * w), 0.0, 1.0);
}
// The name on a rim, once on each side, read around the wheel.
vec3 bikeLabel(float a, float down, vec2 dx, vec2 dy) {
  a -= 6.2831853 * floor(a / 6.2831853 + 0.5);
  float u = a * 0.292 / 0.35;
  if (abs(u) > 0.494 || abs(down - 0.5) > 0.47) return vec3(0.0); // (short of what lies next to it in the atlas)
  return bikeInk(vec2(u + 0.5, (160.0 + 96.0 * down) / 512.0) * 0.5, dx, dy);
}
// Raised ribs on both flanks of a hood, under the palm and the fingers.
float bikeGrip(vec3 p) {
  vec2 q = mat2(0.965, -0.262, 0.262, 0.965) * (p.zy - vec2(0.2020, 0.0530)); // along the hood, across it
  float edge = 1.0 - pow(abs(q.x) / 0.0270, 3.0) - pow(abs(q.y) / 0.0105, 3.0);
  float rib = abs(fract((q.x + abs(q.y) * 0.55) / 0.0027) - 0.5) * 2.0;
  return smoothstep(0.0, 0.25, edge) * smoothstep(0.25, 0.75, rib);
}
// (Mikkelsen) normal bent by a height given at three neighbouring points
vec3 bikeBend(vec3 n, vec3 h) {
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec3 g = sign(det) * ((h.y - h.x) * r1 + (h.z - h.x) * r2);
  return normalize(abs(det) * n - g);
}
// A pixel of a thin tube sees many angles at once: its highlight is as wide
// as they are (Tokuyoshi and Kaplanyan). Without this a varnish sparkles, or
// its highlight falls between the pixels and the paint looks like clay.
float bikeWide(float rough, vec3 n) {
  vec3 a = dFdx(n), b = dFdy(n);
  float r = rough * rough;
  return pow(min(r * r + min(0.5 * (dot(a, a) + dot(b, b)), 0.2), 1.0), 0.25);
}
`;

const id = (n) => `${ID[n]}.0`;
const FRAG_BODY = `
{
#ifdef BIKE_PARTS
  int bikePart = int(vMat / ${NUMBER}.0 + 0.01);
  bikeTurn = uPartTurn[bikePart];
  uArc = bikePart == ${WHEEL} || bikePart == ${WHEEL + 1} ? uWheelArc : 0.0;
#endif
  float mat = floor(mod(vMat, ${NUMBER}.0) + 0.5);
  vec3 P = vObj, No = normalize(vNObj), Na = abs(No);
  vec3 V = normalize(vViewPosition), H = V;
#if NUM_DIR_LIGHTS > 0
  H = normalize(directionalLights[0].direction + V);
#endif
  float px = length(fwidth(P)); // metres per pixel
  vec3 base = vMatA.rgb;
  float rough = vMatA.a;
  metalnessFactor = vMatB.x;
  bikeCoat = vMatB.y;
  bikeCoatRough = vMatB.z;
  bikeSpec = vMatB.w;
  bikeAo = vInfo.x;
  bool isRim = mat == ${id('rim')}, isTyre = mat == ${id('tyre')};
  // --- wear: photographs projected from the side and from above (what turns
  // too fast to be seen melts into its mean)
  vec3 wear = mix(texture2D(uDetail, P.zx * 3.3).rgb, texture2D(uDetail, P.zy * 3.3).rgb, smoothstep(0.3, 0.7, Na.x));
  float still = 1.0 - smoothstep(0.01, 0.08, uArc);
  bool isCog = mat == ${id('cog')};
  wear = mix(vec3(0.3, 0.1, 0.25), wear, isCog ? 0.35 : still);
  // --- printed matter
  vec2 atx = clamp(dFdx(vBikeUv), -0.02, 0.02), aty = clamp(dFdy(vBikeUv), -0.02, 0.02);
  vec3 print = vec3(0.0);
  if (isRim) {
    float rad = length(P.yz), a = (atan(P.z, P.y) - 1.5707963) * (P.x < 0.0 ? 1.0 : -1.0), down = (0.3085 - rad) / 0.0328;
    if (abs(P.x) > 0.0035) {
      // (the angle has a seam, half a turn away from the name: work out how
      // it changes from the place itself)
      vec2 t = vec2(-P.z, P.y) / (rad * rad) * (P.x < 0.0 ? 1.0 : -1.0), o = P.yz / rad;
      vec2 k = vec2(0.292 / 0.35 * 0.5, -96.0 / 1024.0 / 0.0328);
      vec2 dx = vec2(dot(t, dFdx(P.yz)), dot(o, dFdx(P.yz))) * k, dy = vec2(dot(t, dFdy(P.yz)), dot(o, dFdy(P.yz))) * k;
      if (uArc < 0.002) print = bikeLabel(a, down, dx, dy);
      else {
        // smeared over the arc it turns while the shutter is open; once the
        // letters are gone, the pale band that the eye keeps of them
        if (uArc < 0.14) {
          vec2 wide = dx + vec2(sign(dx.x + 1e-9) * uArc * 0.05, 0.0);
          for (int i = 0; i < 8; i++) print += bikeLabel(a + uArc * (float(i) * 0.125 - 0.4375), down, wide, dy) * 0.125;
        }
        float arc = mix(uArc, 6.2831853, smoothstep(0.10, 0.42, uArc));
        vec3 mean = vec3(0.27, 0.035, 0.0) * smoothstep(0.02, 0.24, down) * smoothstep(0.98, 0.76, down);
        print = mix(print, mean * bikeSmear(a, 6.2831853, 1.19, arc), smoothstep(0.05, 0.14, uArc));
      }
    }
  } else if (!isTyre) print = bikeInk(vBikeUv, atx, aty);
  // paint in front of the line, carbon behind (the fork has a line of its own)
  float split = dot(P - uSplit[vInfo.y > 0.5 ? 1 : 0], uSplitN), splitW = max(fwidth(split) * 0.7, 1e-5);
  // --- relief: where to read it, and how high it is
  vec2 wp = Na.x > max(Na.y, Na.z) ? P.zy : (Na.y > Na.z ? P.zx : P.xy), bu = wp / 0.045;
  vec3 pick = vec3(0.0, 0.0, 1.0);
  if (mat == ${id('tape')}) { bu = vBikeUv; pick = vec3(1.0, 0.0, 0.0); }
  else if (isTyre) { bu = vBikeUv; pick = vec3(0.0, 1.0, 0.0); }
  vec2 bx = dFdx(bu), by = dFdy(bu);

  bool painted = mat == ${id('paint')} || mat == ${id('decal')};
  float carbonK = mat == ${id('carbon')} ? 1.0 : 0.0;
  if (painted) carbonK = smoothstep(-splitW, splitW, split);

  if (painted) {
    // flakes under the varnish: tiny round mirrors, each at its own angle,
    // that melt together well before they get as small as the pixels
    float fk = 1.0 - smoothstep(0.12, 0.42, px * 2800.0);
    vec3 q = P * 2800.0, cell = floor(q), fl = bikeHash(cell + 7.0);
    float spark = fk > 0.0 ? smoothstep(0.42, 0.24, length(q - cell - 0.3 - 0.4 * fl)) * fk : 0.0;
    vec3 tilt = bikeHash(cell + 19.0) - 0.5;
    // metallic: brightest where one looks straight at them, deeper aside
    float facing = saturate(dot(normal, V));
    vec3 c = mix(uShade, uPaint, facing) * (1.0 + 0.5 * spark * (fl.x - 0.35));
    float stripe = smoothstep(-0.0095 - splitW, -0.0095 + splitW, split) * smoothstep(-0.0060 + splitW, -0.0060 - splitW, split);
    float inkK = mat == ${id('paint')} ? print.r : 0.0;
    float k = max(stripe, inkK) * (1.0 - carbonK);
    c = mix(c, uInk, k);
    metalnessFactor = mix(metalnessFactor, 0.0, k);
    bikeSpec = mix(bikeSpec, 0.3, k);
    float inlay = mat == ${id('decal')} ? print.r : 0.0; // the badge: plain metal, no flakes
    c = mix(c, vec3(0.72, 0.72, 0.74), inlay);
    metalnessFactor = mix(metalnessFactor, 1.0, inlay);
    rough = mix(rough, 0.24, inlay);
    normal = normalize(normal + normalMatrix * tilt * 0.45 * spark * (1.0 - max(k, inlay)) * (1.0 - carbonK));
    base = c;
  }
  if (carbonK > 0.0) {
    // (seen from three sides, each fading into the next)
    float weaveK = 1.0 - smoothstep(0.12, 0.36, px / 0.0018), b = 0.16;
    if (weaveK > 0.0) {
      vec3 w = Na * Na * Na;
      w *= w;
      w /= w.x + w.y + w.z;
      vec3 X = normalMatrix[0], Y = normalMatrix[1], Z = normalMatrix[2];
      float s = 0.0;
      if (w.x > 0.02) s += w.x * bikeWeave(P.zy, Z, Y, normal, V, H);
      if (w.y > 0.02) s += w.y * bikeWeave(P.zx, Z, X, normal, V, H);
      if (w.z > 0.02) s += w.z * bikeWeave(P.xy, X, Y, normal, V, H);
      b = mix(b, s, weaveK);
    }
    base = mix(base, vec3(0.0095, 0.0097, 0.0104) + vec3(0.05, 0.051, 0.054) * b, carbonK);
    rough = mix(rough, 0.45, carbonK);
    metalnessFactor = mix(metalnessFactor, 0.0, carbonK);
    bikeCoatRough = mix(bikeCoatRough, 0.07, carbonK);
    bikeSpec = mix(bikeSpec, 0.3, carbonK);
  }
  if (isRim) {
    // unidirectional: faint streaks around the rim, under the same lacquer
    base *= 0.75 + 0.8 * wear.r;
    base = mix(base, vec3(0.62, 0.62, 0.63), print.r);
    base = mix(base, uAccent, print.g);
  }
  if (mat == ${id('saddle')}) base = mix(base, vec3(0.4), print.r * 0.9);
  // --- relief of tape, tread, leather
  if (vMatC.w > 0.0) {
    vec3 h = vec3(dot(textureGrad(uBump, bu, bx, by).rgb, pick), dot(textureGrad(uBump, bu + bx, bx, by).rgb, pick), dot(textureGrad(uBump, bu + by, bx, by).rgb, pick));
    vec3 rise = h * vMatC.w * 0.001;
    if (mat == ${id('hood')} && Na.x > 0.45) {
      float k = smoothstep(0.45, 0.75, Na.x) * (1.0 - smoothstep(0.0006, 0.0014, px));
      vec3 g = vec3(bikeGrip(P), bikeGrip(P + dFdx(P)), bikeGrip(P + dFdy(P))) * k;
      rise += g * 0.00032;
      h.x += (g.x - 0.4) * 0.3 * smoothstep(0.0, 0.2, max(g.x, max(g.y, g.z)));
    }
    if (isTyre) { h = mix(vec3(0.62), h, still); rise *= still; }
    normal = bikeBend(normal, rise);
    base *= 0.72 + 0.5 * h.x;
    rough += (0.5 - h.x) * 0.1;
  }
  if (mat == ${id('tape')}) {
    // each turn lies on the edge of the one before
    float v = fract(vBikeUv.y);
    bikeAo *= 1.0 - 0.5 * exp(-pow((v - 0.13) / 0.06, 2.0));
  }
  if (isTyre) {
    // grey with dust where it meets the road, darker on the casing
    float s = abs(vBikeUv.y - 0.5) * 2.0;
    base = mix(base * 0.72, vec3(0.074, 0.071, 0.066), smoothstep(0.46, 0.12, s) * (0.6 + 0.6 * wear.r));
  }
  if (mat == ${id('turned')} || mat == ${id('cog')} || mat == ${id('chain')} || mat == ${id('metal')} || mat == ${id('steel')}) {
    rough += (wear.b - 0.25) * vMatC.z;
    base *= 1.0 - 0.18 * wear.r;
  }
  if (mat == ${id('chain')} && Na.x > 0.7) {
    // the ends of the pins, flush with the outer plates, in a ring of old oil
    vec2 q = P.yz - vec2(0.0, P.z > 0.00635 ? 0.0127 : 0.0);
    float d = length(q), w = max(fwidth(d), 1e-5), k = (1.0 - vInfo.y) * (1.0 - smoothstep(0.0005, 0.0016, px));
    float head = smoothstep(0.00165 + w, 0.00165 - w, d);
    base *= 1.0 + k * (0.3 * head - 0.62 * (1.0 - head) * smoothstep(0.0025, 0.0018, d));
    // the plates are pressed: their waist lies a little lower
    base *= 1.0 - 0.14 * k * smoothstep(0.0036, 0.0063, d);
  }
  bikeEnvNormal = normal;
  if ((isCog || mat == ${id('turned')}) && Na.x > 0.5) {
    // turned on a lathe: the sun spreads into two fans
    float rad = length(P.yz);
    vec3 T = normalize(normalMatrix * vec3(0.0, -P.z, P.y));
    if (isCog) {
      // pockets pressed into some of the teeth lift the chain to the next
      // cog: slanted, and only near the root of the teeth
      const float cogs[12] = float[12](${COGS.map((n) => n + '.0').join(', ')});
      int k = clamp(int((-0.0266 - P.x) / 0.00356 + 0.5), 0, 11);
      float n = cogs[k], t = (atan(P.z, P.y) - vBikeUv.x) / 6.2831853 * n, i = mod(floor(t), n);
      float lift = mod(i * 2.0 + float(k), floor(n * 0.25 + 1.5)) < 1.5 ? 1.0 : 0.0;
      vec2 q = vec2(fract(t) - 0.5, (rad - 0.0127 / (2.0 * sin(3.1415927 / n))) / 0.0127) - vec2(0.05, -0.36);
      q = mat2(0.86, -0.51, 0.51, 0.86) * q;
      float d = length(max(abs(q) - vec2(0.32, 0.05), 0.0)) - 0.10;
      float e = max(fwidth(d), 0.02), pit = lift * smoothstep(e, -e, d) * (1.0 - smoothstep(0.0005, 0.0014, px));
      vec3 O = normalize(normalMatrix * vec3(0.0, P.y, P.z));
      normal = normalize(normal + (O * 0.07 + T * 0.05) * pit);
      base *= (1.0 - 0.16 * pit) * (1.0 - 0.35 * lift * smoothstep(0.05, 0.0, abs(d)) * (1.0 - smoothstep(0.0004, 0.0010, px)));
    }
    float ring = texture2D(uDetail, vec2(0.13, rad * 21.0)).b - 0.3;
    vec3 grain = normalMatrix * vec3(0.0, P.y, P.z) / max(rad, 1e-3) * ring * 0.06;
    bikeEnvNormal = normalize(mix(normal, normalize(V - T * dot(V, T)), 0.22) + grain);
    normal = normalize(mix(normal, normalize(H - T * dot(H, T)), 0.5 * smoothstep(0.0, 0.3, dot(H, normal))) + grain);
    if (isCog) {
      // in the shade of the next cog, 3.6 mm in front of it
      if (No.x < -0.5) bikeAo *= gl_FrontFacing ? mix(0.55, 1.0, smoothstep(-0.0040, 0.0048, rad - vInfo.y * 0.1)) : 0.6;
      // each cog came out of its own bath; oil and dust at the bottom
      base *= 0.88 + 0.24 * fract(sin(floor(P.x / 0.00356 + 0.5) * 78.233) * 43758.5453);
      base *= mix(vec3(0.55, 0.53, 0.50), vec3(1.0), smoothstep(0.15, 0.6, bikeAo));
      rough = mix(0.5, rough, smoothstep(0.15, 0.6, bikeAo));
    }
  }
  if (mat == ${id('bottle')}) {
    base = mix(base, uAccent, print.g);
    base = mix(base, vec3(0.012), print.b);
    base = mix(base, vec3(0.8), print.r);
  }
  if (mat == ${id('screen')}) {
    base = pow(textureGrad(uScreen, vBikeUv, dFdx(vBikeUv), dFdy(vBikeUv)).rgb, vec3(2.2));
    totalEmissiveRadiance += base * 0.16;
  }
  // --- wear over everything: fingers, water, dust
  rough = clamp(rough + (wear.r - 0.3) * vMatC.x, 0.05, 1.0);
  bikeCoatRough = clamp(bikeCoatRough + (wear.r * 0.35 + wear.g) * 0.05, 0.03, 1.0);
  float dust = clamp(wear.g * vMatC.y * (1.0 - 0.6 * metalnessFactor) + (1.0 - bikeAo) * vMatC.y * 0.25, 0.0, 0.5);
  base = mix(base, vec3(0.13, 0.12, 0.105), dust * 0.5);
  diffuseColor.rgb = base;
  roughnessFactor = mix(rough, 0.85, dust * 0.4);
}
`;

// At the edge of a thin tube one pixel sees every angle up to the grazing
// one, where varnish is a mirror: without this the outlines would be dotted
// with white and would flicker.
const FRAG_EDGE = `
{
  vec3 V = normalize(vViewPosition);
  float nv = dot(clearcoatNormal, V), w = min(fwidth(nv) * 0.8, 0.45);
  clearcoatNormal = normalize(clearcoatNormal + V * max(w - nv, 0.0));
  normal = normalize(normal + V * max(w - dot(normal, V), 0.0));
  bikeEnvNormal = normalize(bikeEnvNormal + V * max(w - dot(bikeEnvNormal, V), 0.0));
}
`;

const FRAG_MATERIAL = `
material.roughness = bikeWide(max(roughnessFactor, 0.06), normal);
material.clearcoat = bikeCoat;
material.clearcoatRoughness = bikeWide(max(bikeCoatRough, 0.045), clearcoatNormal);
// (a tube as a whole never mirrors like the very edge of one)
material.clearcoatF90 = 0.5;
material.specularColor = vec3(0.04 * bikeSpec);
material.specularColorBlended = mix(material.specularColor, diffuseColor.rgb, metalnessFactor);
material.specularF90 = mix(bikeSpec * 0.6, 1.0, metalnessFactor);
`;

// (what <aomap_fragment> does, with the occlusion of the vertices)
const FRAG_AO = `
reflectedLight.indirectDiffuse *= computeMultiBounceOcclusion(bikeAo, material.diffuseContribution);
clearcoatSpecularIndirect *= computeSpecularOcclusion(saturate(dot(geometryClearcoatNormal, geometryViewDir)), bikeAo, material.clearcoatRoughness);
reflectedLight.indirectSpecular *= computeMultiBounceOcclusion(computeSpecularOcclusion(saturate(dot(geometryNormal, geometryViewDir)), bikeAo, material.roughness), material.specularColorBlended);
// corners are darker in the sun as well: light bounces less there
reflectedLight.directDiffuse *= 0.6 + 0.4 * bikeAo;
reflectedLight.directSpecular *= smoothstep(0.0, 0.55, bikeAo);
`;

const FRAG_LIGHT = `
{
  mat3 view = mat3(viewMatrix); // (vector * view: from the camera to the world)
  vec3 ray = -geometryViewDir;
  irradiance = bikeRoad(irradiance, (geometryNormal * view).y);
  radiance = bikeScenery(radiance, reflect(ray, geometryNormal) * view, material.roughness);
#ifdef USE_CLEARCOAT
  clearcoatRadiance = bikeScenery(clearcoatRadiance, reflect(ray, geometryClearcoatNormal) * view, material.clearcoatRoughness);
  // (a deep blue mirrored by the varnish of a red bike makes it look like
  // wine: the eye corrects that, a picture does not)
  clearcoatRadiance = mix(clearcoatRadiance, vec3(dot(clearcoatRadiance, vec3(0.2126, 0.7152, 0.0722))), 0.55);
#endif
}
`;

// An app that draws the rider apart from the landscape, at a pace of his own,
// gives him a shadow map of his own as well (see apart()). The alpha of his
// picture then says where he is, not what share of his light is the sun's.
const OWN_VERT_HEAD = `
uniform mat4 uOwnM;
varying vec3 vOwn;
`;
const OWN_VERT_BODY = `
{
  vec4 q = vec4(transformed + objectNormal * 0.012, 1.0); // (two of its pixels: no speckles)
#ifdef USE_INSTANCING
  q = instanceMatrix * q;
#endif
  q = uOwnM * modelMatrix * q;
  vOwn = q.xyz / q.w;
}
`;
const OWN_HEAD = `
uniform highp sampler2DShadow uOwnMap;
uniform float uOwn;
varying vec3 vOwn;
float bikeOwn() {
  if (uOwn < 0.5) return 1.0;
  float s = 0.0;
  for (int i = 0; i < 4; i++) s += textureGrad(uOwnMap, vec3(vOwn.xy + (vec2(i & 1, i >> 1) - 0.5) * 0.0032, vOwn.z + 0.001), vec2(0.0), vec2(0.0));
  return s * 0.25;
}
`;
const landAt = (land) => `
{
  vec4 q = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  q = instanceMatrix * q;
#endif
  ${land.at('(modelMatrix * q).xyz')}
}
`;
const OWN_LAMP = 'getDirectionalLightInfo( directionalLight, directLight );';

// A plain material (for the shadow) that knows where the parts are.
function placed(m, uniforms) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = 'attribute vec3 aInfo;\n' + PARTS_SEEN + sh.vertexShader;
  };
  m.customProgramCacheKey = () => 'bike3d-shadow';
  return m;
}

// parts: for all of them at once, else for one mesh.
// land: what the landscape lets through of the sun and of the sky (see rider.js).
function bikeMaterial(uniforms, parts, land = null) {
  // (single sheets are drawn from both sides: the links are open inside and the
  // cogs have no back)
  const side = parts ? THREE.FrontSide : THREE.DoubleSide;
  // (the sun's shadow is cast by the faces it sees: from the back faces it
  // would start a tyre's width away from the tyre)
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.5, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.9, side, shadowSide: side });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, land && land.uniforms);
    sh.vertexShader = (parts ? PARTS_VERT : '') + VERT_HEAD + OWN_VERT_HEAD + sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + (land ? land.vertex : ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>' + VERT_BODY)
      .replace('#include <project_vertex>', '#include <project_vertex>' + OWN_VERT_BODY + (land ? landAt(land) : ''));
    const put = (after, code) => (sh.fragmentShader = sh.fragmentShader.replace(after, after + '\n' + code));
    put('#include <normal_fragment_maps>', FRAG_BODY);
    put('#include <clearcoat_normal_fragment_maps>', FRAG_EDGE);
    put('#include <lights_physical_fragment>', FRAG_MATERIAL);
    put('#include <lights_fragment_begin>', 'geometryNormal = bikeEnvNormal;'); // (the lamps are done)
    put('#include <lights_fragment_maps>', FRAG_LIGHT);
    put('#include <aomap_fragment>', FRAG_AO + (land ? land.end + 'clearcoatSpecularIndirect *= uRiderSky;\n' : ''));
    put('#include <envmap_physical_pars_fragment>', FRAG_SCENERY + (parts ? '#define BIKE_PARTS\n' : '') + FRAG_HEAD + OWN_HEAD + (land ? land.fragment : ''));
    put('#include <opaque_fragment>', 'if (uOwn > 0.5) gl_FragColor.a = 1.0;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', `float bikeSun = bikeOwn() * ${land ? land.value : '1.0'};\n` + THREE.ShaderChunk.lights_fragment_begin.replace(OWN_LAMP, OWN_LAMP + '\n    directLight.color *= bikeSun;'));
  };
  m.customProgramCacheKey = () => (parts ? 'bike3d-parts' : 'bike3d') + (land ? '-land' + land.key : '');
  return m;
}

// ----------------------------------------------- blurred wheels, their feet
// Above walking pace the spokes and the brake rotor are not drawn any more:
// two cones where the spokes were and two rings do it for them. These do not
// turn, their shader works out how much of each point the spokes cover while
// the shutter is open: thin lines at first, then streaks that widen with the
// speed, and from about 25 km/h an even veil, denser towards the hub. (the
// shutter stays open from one picture to the next: nothing can strobe)
// The soft dark patch under the tyre belongs to the same draw call.
// n: spokes (none: a full disc), disc: radius of the rotor (none: brakes on the
// rim), rim: radius where the spokes end.
function blurGeometry([n, hole, cross, fl0, fl1, rotor, disc, rim = 0.2705]) {
  const pos = [], nor = [], par = [], idx = [];
  // the patch on the road comes first: it is drawn at any speed
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    pos.push(x * 0.13, -R, z * 0.3);
    nor.push(0, 1, 0);
    par.push(3, 1);
  }
  idx.push(0, 2, 1, 1, 2, 3);
  const patch = idx.length;
  const rows = [
    // radius, x of both ends; kind: 0 spokes, 1 rotor arms, 2 rotor track
    // (the cones have few sides and end inside the rim)
    [0.0215, fl0, rim - 0.0005, -0.0022, 0, -1],
    [0.0215, fl1, rim - 0.0005, 0.0022, 0, 1],
    [0.021, rotor, disc - 0.0145, rotor, 1, 1],
    [disc - 0.0147, rotor + 0.0011, disc + 0.0002, rotor + 0.0011, 2, 1],
    [disc - 0.0147, rotor - 0.0011, disc + 0.0002, rotor - 0.0011, 2, -1],
  ].filter((r) => (r[4] ? disc : n));
  for (const [r0, x0, r1, x1, kind, s] of rows) {
    const seg = kind === 2 ? 48 : 24;
    const l = Math.hypot(r1 - r0, x1 - x0);
    const nx = (s * (r1 - r0)) / l, nr = (-s * (x1 - x0)) / l;
    const at = pos.length / 3;
    for (const [r, x] of [[r0, x0], [r1, x1]]) {
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * TAU;
        pos.push(x, Math.cos(a) * r, Math.sin(a) * r);
        nor.push(nx, Math.cos(a) * nr, Math.sin(a) * nr);
        par.push(kind, s);
      }
    }
    for (let p = at; p < at + seg; p++) {
      const q = p + seg + 1;
      if (s > 0) idx.push(p, q, p + 1, p + 1, q, q + 1);
      else idx.push(p, p + 1, q, p + 1, q + 1, q);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(par, 2));
  g.setIndex(idx);
  g.userData = { patch, all: idx.length };
  return { geometry: g, spokes: [n / 2, hole, (cross * Math.PI) / 180, rim], track: [disc - 0.0147, disc + 0.0002] };
}

// The veils of both wheels in one geometry: the one behind has to be drawn first,
// so the list of their corners is rear, front, rear (all of it, then the patches
// alone). userData: how many corners, [with the spokes, without].
function bothVeils(list) {
  const g = new THREE.BufferGeometry(), index = [], first = list[0].attributes.position.count;
  for (const name of ['position', 'normal']) g.setAttribute(name, new THREE.Float32BufferAttribute(list.flatMap((v) => [...v.attributes[name].array]), 3));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(list.flatMap((v, i) => Array.from({ length: v.attributes.aKind.count }, (_, k) => [v.attributes.aKind.getX(k), v.attributes.aKind.getY(k), i]).flat()), 3));
  const runs = ['all', 'patch'].map((what) => {
    const start = index.length, sizes = list.map((v) => v.userData[what]);
    for (const i of [0, 1, 0]) for (let k = 0; k < sizes[i]; k++) index.push(list[i].index.array[k] + i * first);
    return { start, sizes };
  });
  g.setIndex(index);
  g.userData = { runs, mids: list.map((v) => (v.computeBoundingSphere(), v.boundingSphere.center)) };
  return g;
}

const VEIL_VERT_HEAD = `
attribute vec3 aKind; // (its last one: 0 the rear wheel, 1 the front one)
varying vec3 vKind;
varying vec3 vObj;
uniform mat4 uVeilSeen[2];
uniform mat4 uVeilAt[2];
uniform mat3 uVeilTurn[2];
#define modelViewMatrix uVeilSeen[int(aKind.z + 0.5)]
#define modelMatrix uVeilAt[int(aKind.z + 0.5)]
#define normalMatrix uVeilTurn[int(aKind.z + 0.5)]
`;

const VEIL_VERT_BODY = `
vKind = aKind;
vObj = position;
if (aKind.x > 2.5) {
  // the patch lies on the road, however far the bike leans over it
  vec2 up = normalize(vec2(modelMatrix[0].y, modelMatrix[1].y));
  transformed.xy = vec2(0.0, -${R.toFixed(3)}) + vec2(up.y, -up.x) * position.x + up * 0.003;
}
`;

const VEIL_HEAD = `
varying vec3 vKind;
varying vec3 vObj;
uniform mat3 uVeilTurn[2];
uniform vec4 uSpokes[2]; // per flange, radius of the holes, crossing, radius of the rim
uniform vec2 uTurn; // angle of the wheel, and how far it turns while the shutter is open
uniform vec2 uTrack[2]; // radii of the track of the rotor
uniform float uOwn;
float veilK; // how much spokes hide one another, seen from here
${SMEAR}
// The eye keeps an image for a twentieth of a second: from 25 km/h on it sees
// an even veil, where one picture alone still holds a star of rays. A shutter
// open for exactly the way from one spoke to the next leaves none.
float veilArc(float period, float fine, float even) {
  return mix(max(uTurn.y, fine), period * ceil(max(fine / period, 1.0)), even);
}
`;

const VEIL_BODY = `
int wheel = int(vKind.z + 0.5);
vec4 spokes = uSpokes[wheel];
vec2 track = uTrack[wheel];
float r = length(vObj.yz), th = atan(vObj.z, vObj.y);
float fine = 1.3 * length(fwidth(vObj.yz)) / max(r, 0.01); // (no line is finer than the pixels)
float even = smoothstep(0.1, 0.35, uTurn.y);
float cover = 0.0;
veilK = 0.0;
diffuseColor.rgb = vec3(0.03, 0.031, 0.034);
if (vKind.x < 0.5) {
  // the spokes are straight lines from the holes of the hub to the rim
  float R1 = spokes.w, r0 = spokes.y, cr = spokes.z;
  float d0 = r0 * R1 * sin(cr) / sqrt(r0 * r0 + R1 * R1 - 2.0 * r0 * R1 * cos(cr));
  float turn = acos(min(d0 / R1, 1.0)) - acos(min(d0 / max(r, d0 + 1e-4), 1.0));
  float period = 12.5663706 / spokes.x, w = 0.0024 / r, arc = veilArc(period, fine, even);
  float lead = turn - (vKind.y > 0.0 ? period * 0.25 : 0.0), trail = -turn - (vKind.y > 0.0 ? period * 0.75 : period * 0.5);
  vec2 c = vec2(bikeSmear(th - uTurn.x + lead, period, w, arc), bikeSmear(th - uTurn.x + trail, period, w, arc));
  // (the eye keeps more of a blade that flashes past than a camera does)
  c = 1.0 - pow(1.0 - min(c, 0.98), vec2(1.0 + 1.1 * smoothstep(0.02, 0.15, arc)));
  cover = 1.0 - (1.0 - c.x) * (1.0 - c.y);
  veilK = 1.0;
} else if (vKind.x < 1.5) {
  // the six swept arms of the rotor
  float bend = 0.34 * pow(clamp((r - 0.0205) / (track.x - 0.0187), 0.0, 1.2), 1.15);
  cover = bikeSmear(th - uTurn.x - bend, 1.0471976, 2.0 * mix(0.0062, 0.0036, smoothstep(0.022, 0.036, r)) / r, veilArc(1.0471976, fine, even));
} else if (vKind.x < 2.5) {
  // its slots leave a ring of light grey
  float t = clamp((r - track.x) / (track.y - track.x), 0.0, 1.0);
  cover = 0.62 - 0.20 * smoothstep(0.18, 0.32, t) * smoothstep(0.82, 0.68, t);
  diffuseColor.rgb = vec3(0.40, 0.40, 0.41);
} else {
  // where the tyre meets the road neither the sun nor the sky get in
  vec2 q = vObj.xz * vObj.xz;
  cover = 1.0 - (1.0 - 0.8 * exp(-q.x * 2400.0 - q.y * 420.0)) * (1.0 - 0.42 * exp(-q.x * 380.0 - q.y * 62.0));
  diffuseColor.rgb = vec3(0.0);
}
diffuseColor.a = cover;
`;

const VEIL_NORMAL = `
{
  vec3 V = normalize(vViewPosition), H = V;
#if NUM_DIR_LIGHTS > 0
  H = normalize(directionalLights[0].direction + V);
#endif
  if (veilK > 0.5) {
    // seen at an angle, more spokes hide the same background, but blades of
    // 2.4 by 0.9 mm also turn their thin edge to the eye
    float c = clamp(abs(dot(normal, V)), 0.1, 1.0);
    diffuseColor.a = 1.0 - pow(1.0 - min(diffuseColor.a, 0.98), sqrt(1.0 + 0.14 * (1.0 / (c * c) - 1.0)));
    // blades shine where they lie across the light: one soft bow tie
    vec3 T = normalize(uVeilTurn[wheel] * vec3(0.0, vObj.y, vObj.z));
    float s = dot(T, H);
    diffuseColor.rgb += 0.055 * exp(-9.0 * s * s);
  } else if (vKind.x > 1.5 && vKind.x < 2.5) {
    // the fans of a turned disc stay where they are while it spins
    vec3 T = normalize(uVeilTurn[wheel] * vec3(0.0, -vObj.z, vObj.y));
    float s = dot(T, H);
    diffuseColor.rgb *= 0.75 + 0.9 * exp(-18.0 * s * s);
  }
}
`;

// (drawn apart, the rider is laid over the landscape as the screen shows it,
// where half the light is not half as bright: dark veils cover less there)
const VEIL_ALPHA = `
if (uOwn > 0.5 && (vKind.x < 1.5 || vKind.x > 2.5)) gl_FragColor.a = 1.0 - pow(1.0 - gl_FragColor.a, 0.4545);
`;

function blurMaterial(uniforms, land = null) {
  const m = new THREE.MeshLambertMaterial({ color: '#ffffff', transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, land && land.uniforms);
    sh.vertexShader = VEIL_VERT_HEAD + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + VEIL_VERT_BODY);
    if (land) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + land.vertex).replace('#include <project_vertex>', '#include <project_vertex>' + landAt(land));
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + land.fragment)
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(OWN_LAMP, OWN_LAMP + `\n    directLight.color *= ${land.value};`))
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= uRiderSky;\n#include <aomap_fragment>');
    }
    sh.fragmentShader = VEIL_HEAD + sh.fragmentShader
      .replace('#include <map_fragment>', VEIL_BODY)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + VEIL_NORMAL)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' + VEIL_ALPHA);
  };
  m.customProgramCacheKey = () => 'bike3d-blur' + (land ? '-land' + land.key : '');
  return m;
}

// ------------------------------------------------------- computer on the bar
const SCREEN = [160, 240];
const SEGMENTS = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g' };

function figures(g, text, x, y, w, h, t) {
  const at = { a: [0, 0, 1, 0], b: [1, 0, 1, 0.5], c: [1, 0.5, 1, 1], d: [0, 1, 1, 1], e: [0, 0.5, 0, 1], f: [0, 0, 0, 0.5], g: [0, 0.5, 1, 0.5] };
  g.lineWidth = t;
  g.beginPath();
  for (const c of text) {
    if (c === '.' || c === ':') {
      for (const k of c === '.' ? [1] : [0.3, 0.7]) g.rect(x - w * 0.12 - t * 0.1, y + h * k - t * 0.1, t * 0.2, t * 0.2);
      x += w * 0.36;
      continue;
    }
    for (const s of SEGMENTS[c] || '') {
      const [x0, y0, x1, y1] = at[s], flat = y0 === y1 ? t * 0.5 : 0, tall = flat ? 0 : t * 0.5;
      g.moveTo(x + x0 * w + flat, y + y0 * h + tall);
      g.lineTo(x + x1 * w - flat, y + y1 * h - tall);
    }
    x += w + t * 1.7;
  }
  g.stroke();
}

// Speed, power, heart rate, cadence and distance of the ride, drawn anew when
// one of them has changed, at most twice a second.
class Screen {
  constructor() {
    this.canvas = document.createElement('canvas');
    [this.canvas.width, this.canvas.height] = SCREEN;
    this.g = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.flipY = false;
    this.texture.anisotropy = 8;
    this.texture.generateMipmaps = true;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.age = 1;
    this.shown = '';
    this.distance = 0;
  }

  update(dt, speed, { cadence = 0, power, heart, distance } = {}) {
    this.distance = distance ?? this.distance + speed * dt;
    this.age += dt;
    if (this.shown && this.age < 0.5) return;
    this.age = 0;
    const n = (x) => (x > 0 ? String(Math.round(x)) : '--');
    const show = [(speed * 3.6).toFixed(1), n(power), n(heart), n(cadence), (this.distance / 1000).toFixed(1)];
    if (show.join() === this.shown) return;
    this.shown = show.join();
    this.draw(show);
  }

  draw([speed, power, heart, cadence, km]) {
    const { g } = this, [W, H] = SCREEN;
    g.fillStyle = '#bcc5b6';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#17191a';
    g.fillRect(0, 0, W, 16);
    g.strokeStyle = g.fillStyle;
    const centre = (text, w, t) => ([...text].reduce((s, c) => s + (c === '.' ? w * 0.36 : w + t * 1.7), 0) - t * 1.7) / 2;
    figures(g, speed, 80 - centre(speed, 28, 9), 32, 28, 48, 9);
    g.fillStyle = '#7d847a';
    g.fillRect(6, 96, W - 12, 1);
    g.fillRect(6, 142, W - 12, 1);
    g.fillRect(6, 188, W - 12, 1);
    g.fillRect(80, 100, 1, 84);
    [[power, 0, 0, '#c23c22'], [heart, 1, 0, '#b21e3c'], [cadence, 0, 1, '#2260a8'], [km, 1, 1, '#26804a']].forEach(([text, i, j, flag]) => {
      g.fillStyle = flag;
      g.fillRect(6 + i * 80, 102 + j * 46, 4, 34);
      figures(g, text, 48 + i * 80 - centre(text, 11, 3.6), 109 + j * 46, 11, 20, 3.6);
    });
    // the road ahead
    g.fillStyle = '#76946f';
    g.beginPath();
    g.moveTo(6, 234);
    for (let i = 0; i <= 40; i++) g.lineTo(6 + (i * (W - 12)) / 40, 224 - 13 * Math.sin(i * 0.14 - 0.9) - 5 * Math.sin(i * 0.33));
    g.lineTo(W - 6, 234);
    g.fill();
    this.texture.needsUpdate = true;
  }
}

// -------------------------------------------------------------------- model
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const SEEN = new THREE.Matrix4(), TURN = new THREE.Matrix3(), MID = new THREE.Vector3();
const DEPTH = ['uPartSeen'], ALL = ['uPartSeen', 'uPartAt', 'uPartTurn'];
// The matrices three.js has for a mesh, for the place i of these lists: from
// there to the eye; and to the world, and for the normals. Returns the first one.
function set(lists, [seen, at, turn], i, eye, world) {
  SEEN.multiplyMatrices(eye.matrixWorldInverse, world).toArray(lists[seen].value, i * 16);
  if (at) {
    world.toArray(lists[at].value, i * 16);
    TURN.getNormalMatrix(SEEN).toArray(lists[turn].value, i * 9);
  }
  return SEEN;
}

export class Bike3D extends THREE.Group {
  // shadeLayer: the shadow is cast by meshes of their own on this layer, for an
  // app that keeps what moves out of its wide shadow map (else by the bike)
  // model: one of BIKES (another word: the first one). after: a bike that this
  // one replaces, which gives it its pictures and is good for nothing any more
  constructor({ color = '#1e2a3a', model, shadeLayer, land = null, after = null } = {}) {
    super();
    this.model = known(model);
    const kit = kits[this.model];
    if (!kit) throw new Error('Bike3D: preloadBike() has not finished');
    const { nodes, whole, data } = kit;
    this.name = 'bike';
    this.geometries = [];
    this.textures = [];
    this.level = 0; // of detail: see detail()
    this.less = 0; // 1: without the cassette, the jockeys, the chain; 2: nor the pedals
    // (own copies: a WebGL renderer that goes away takes its part with it)
    const tex = (this.pictures = after ? after.pictures : {});
    if (after) after.textures = after.textures.filter((t) => !Object.values(tex).includes(t));
    else for (const [k, t] of Object.entries(kit.textures)) {
      tex[k] = t.clone();
      tex[k].needsUpdate = true;
    }
    this.textures.push(...Object.values(tex));
    this.screen = new Screen();
    this.textures.push(this.screen.texture);
    const look = { ...LOOK, ...LOOKS[this.model] }, table = (f) => new Float32Array(NAMES.flatMap((n) => f(look[n]))); // (plain lists: sent as they are)
    const u = (this.uniforms = {
      uMatA: { value: table((l) => [...l[0], l[1]]) },
      uMatB: { value: table((l) => [l[2], l[3], l[4], l[5]]) },
      uMatC: { value: table((l) => [l[6], l[7], l[8], l[9]]) },
      uAtlas: { value: tex.atlas },
      uDetail: { value: tex.detail },
      uBump: { value: tex.bump },
      uScreen: { value: this.screen.texture },
      uPaint: { value: new THREE.Color() },
      uShade: { value: new THREE.Color() },
      uInk: { value: new THREE.Color() },
      uAccent: { value: new THREE.Color() },
      uRide: { value: new THREE.Vector4(0, 1, 0, 1) },
      uSplit: { value: new Float32Array(data.split.at.flat()) },
      uSplitN: { value: new THREE.Vector3(...data.split.normal) },
      uArc: { value: 0 },
      uOwn: { value: 0 },
      uOwnMap: { value: null },
      uOwnM: { value: new THREE.Matrix4() },
    });
    this.blur = { uArc: { value: 0 }, uDown: { value: new THREE.Vector3(-1, 0, R) }, uTurn: { value: new THREE.Vector2(0, 0) } };
    const places = (n) => ({ value: new Float32Array(n * PARTS.length) }), at = (this.places = { uPartSeen: places(16), uPartAt: places(16), uPartTurn: places(9) });
    const body = bikeMaterial({ ...u, ...at, uWheelArc: this.blur.uArc, uDown: this.blur.uDown }, true, land);
    const sheets = bikeMaterial(u, false, land);
    this.materials = [body, sheets];

    this.pivots = PARTS.map((name) => {
      const pivot = new THREE.Group();
      pivot.name = name;
      pivot.position.copy(nodes[name].origin);
      return pivot;
    });
    const [upper, lower, right, left, frame, steer, crank, rear, front, cassette] = this.pivots;
    this.add(upper, lower, right, left, frame, steer, crank, rear, cassette);
    steer.add(front);
    front.position.sub(steer.position);
    this.steerAxis = new THREE.Vector3(...data.steerAxis);
    Object.assign(this, { frame, steer, crank, cassette, pedals: [right, left], jockeys: [upper, lower], wheels: [rear, front] }); // (drive side first)

    // one shape for all, of which each mesh draws a part
    const g = whole.clone(), view = (...names) => {
      const v = new THREE.BufferGeometry().setIndex(g.index);
      for (const k of names) v.setAttribute(k, g.attributes[k]);
      v.boundingSphere = g.boundingSphere;
      this.geometries.push(v);
      return v;
    };
    this.geometries.push(g);
    this.rigid = new THREE.Mesh(g, body);
    this.rigid.name = 'rigid';
    this.rigid.receiveShadow = true;
    // (one instance of the cassette: it uses the same program as the chain)
    cassette.mesh = new THREE.InstancedMesh(view(...Object.keys(g.attributes)), sheets, 1);
    cassette.mesh.receiveShadow = true;
    cassette.add(cassette.mesh);
    this.add(this.rigid);
    // the shadow: of the bike itself, or of a mesh on a layer of its own, which is
    // drawn for its depth alone
    const plain = { side: THREE.FrontSide, shadowSide: THREE.FrontSide };
    this.dark = null;
    if (shadeLayer !== undefined) {
      const solid = placed(new THREE.MeshBasicMaterial({ colorWrite: false, ...plain }), at);
      this.materials.push(solid);
      this.add((this.dark = new THREE.Mesh(view('position', 'aInfo'), solid)));
      this.dark.layers.set(shadeLayer);
    } else cassette.mesh.castShadow = true;
    const caster = this.dark || this.rigid;
    caster.castShadow = true;
    caster.customDepthMaterial = placed(new THREE.MeshDepthMaterial(plain), at);
    this.materials.push(caster.customDepthMaterial);
    for (const m of [this.rigid, caster]) {
      m.onBeforeRender = (_, scene, eye) => this._places(eye, m === this.rigid);
      m.onBeforeShadow = (_, m, eye, sun) => this._places(sun, false);
    }

    // the veils of the blurred wheels: they do not turn, their shader does
    const parts = ['rear', 'front'].map((k) => blurGeometry(data.spokes[k])), hub = (n) => ({ value: new Float32Array(n * 2) });
    const veils = bothVeils(parts.map((q) => q.geometry)), hubs = { uVeilSeen: hub(16), uVeilAt: hub(16), uVeilTurn: hub(9) };
    this.geometries.push(veils);
    const m = blurMaterial({ ...hubs, uOwn: u.uOwn, uTurn: this.blur.uTurn, uSpokes: { value: new Float32Array(parts.flatMap((q) => q.spokes)) }, uTrack: { value: new Float32Array(parts.flatMap((q) => q.track)) } }, land);
    this.materials.push(m);
    this.hubs = this.wheels.map((w) => {
      const o = new THREE.Group();
      o.position.copy(w.position);
      w.parent.add(o);
      return o;
    });
    veils.boundingSphere = g.boundingSphere;
    this.veils = new THREE.Mesh(veils, m);
    this.veils.name = 'veils';
    this.veils.receiveShadow = true;
    this.veils.renderOrder = 2;
    this.veils.onBeforeRender = (_, scene, eye) => {
      const E = eye.projectionMatrix.elements, { runs, mids } = veils.userData, { start, sizes } = runs[this.blurred ? 0 : 1];
      const [rear, front] = mids.map((c, i) => {
        const z = MID.copy(c).applyMatrix4(set(hubs, ['uVeilSeen', 'uVeilAt', 'uVeilTurn'], i, eye, this.hubs[i].matrixWorld)).z;
        return (E[10] * z + E[14]) / -z; // (its depth on the screen: three.js draws in this order)
      });
      veils.setDrawRange(front > rear ? start + sizes[0] : start, sizes[0] + sizes[1]);
    };
    this.add(this.veils);

    // the chain: one instance per link
    const c = (this.chainData = data.chain);
    const link = nodes.chain_link.geometry.clone();
    this.geometries.push(link);
    this.chain = new THREE.InstancedMesh(link, sheets, c.links);
    this.chain.name = 'chain';
    // (it casts no shadow: at 8 mm, finer than the pixels of the game's shadow
    // map, it would only flicker)
    this.chain.receiveShadow = true;
    this.chain.frustumCulled = false;
    this.add(this.chain);

    this.crankRadius = this.pedals[0].position.y - this.crank.position.y;
    this.crankAngle = 0;
    this.wheelAngle = 0;
    this.shutter = 1 / 60;
    this.blurred = false;
    this._chainAt = null;
    this.setColor(color);
    this.detail(0);
    this.update(0, {});
  }

  // How much is drawn of the shape: 0 all of it, 1 to 3 fewer and fewer
  // triangles, for a bike that is small on the screen (its shadow, which has
  // few points, is never cast by more than the second).
  detail(level) {
    this.level = level;
    const at = (g, k) => g.userData.levels[Math.min(g.userData.levels.length - 1, k)], g = this.rigid.geometry, l = at(g, level), end = this.blurred ? 'steady' : 'all', from = l.from[this.less];
    g.setDrawRange(from, l[end] - from);
    this.cassette.mesh.geometry.setDrawRange(l.cog, l.cogs);
    if (this.dark) {
      const d = at(g, Math.max(2, level));
      this.dark.geometry.setDrawRange(d.dark, d[end] - d.dark);
    }
    const c = at(this.chain.geometry, level);
    this.chain.geometry.setDrawRange(c.start, c.all);
  }

  // Without what is too small to be seen: 1 what drives the wheel, 2 the pedals too.
  without(less) {
    this.less = less;
    this.chain.visible = this.cassette.mesh.visible = less < 1;
    this.detail(this.level);
  }

  // Where the parts are for an eye, as three.js works it out for a mesh. whole:
  // for the light on them too, else for the depth alone.
  _places(eye, whole) {
    this.pivots.forEach((o, i) => set(this.places, whole ? ALL : DEPTH, i, eye, o.matrixWorld));
    if (!whole) return;
    // (and the direction of travel, for the scenery in the reflections)
    const e = this.matrixWorld.elements, l = Math.hypot(e[8], e[10]) || 1, { value } = this.uniforms.uRide;
    value.x = e[8] / l;
    value.y = e[10] / l;
  }

  // The colour of the paint; the inks follow (white on dark paints).
  setColor(c) {
    const { uPaint, uShade, uInk, uAccent } = this.uniforms;
    const p = uPaint.value.set(c), s = uShade.value.copy(p);
    const lum = 0.2126 * p.r + 0.7152 * p.g + 0.0722 * p.b;
    uInk.value.setRGB(...(lum > 0.32 ? [0.012, 0.012, 0.014] : [0.8, 0.8, 0.8]));
    // the accent of rims and bottles: the same hue, never too dark; a plain
    // grey for white and black bikes (white letters lie on it)
    // (darker than the swatch: neither has the varnish that calms the paint)
    const hsl = p.getHSL({}), k = smooth(0.12, 0.45, hsl.s);
    uAccent.value.setHSL(hsl.h, hsl.s, Math.min(lerp(0.2, 0.6, k), Math.max(lerp(0.2, 0.4, k), hsl.l))).multiplyScalar(lerp(1, 0.62, k));
    // A metallic paint is lighter than its shade where it faces the light. A
    // dark one shows its hue there: a navy that stayed as dark as its swatch
    // would be a grey bike under the reflections of the sky.
    const max = Math.max(p.r, p.g, p.b, 1e-4), min = Math.min(p.r, p.g, p.b), sat = 1 - min / max;
    const up = Math.max(max, 0.02 + 0.155 * sat), dark = smooth(0.16, 0.03, max);
    const deep = (x) => up * Math.pow(Math.max(x, 1e-5) / max, 1 + 0.22 * dark);
    // (and white is not as white as paper: the varnish needs room above it)
    const top = 0.8 / Math.max(0.8, up);
    p.setRGB(deep(p.r) * top, deep(p.g) * top, deep(p.b) * top);
    s.setRGB(...[p.r, p.g, p.b].map((x) => x * lerp(0.62, 0.86, lum) * Math.pow(x / (up * top) + 1e-6, 0.12)));
  }

  setEnvironment(tex, intensity = 0.9) {
    for (const m of this.materials) {
      if (!m.isMeshPhysicalMaterial) continue;
      m.envMap = tex;
      m.envMapIntensity = intensity;
      m.needsUpdate = true;
    }
  }

  // Drawn apart from the landscape, with a shadow map of the rider's own
  // ({ map, matrix }: world to map), or with the landscape (null).
  apart(o) {
    const { uOwn, uOwnMap, uOwnM } = this.uniforms;
    uOwn.value = o ? 1 : 0;
    uOwnMap.value = o ? o.map : null;
    if (o) uOwnM.value = o.matrix;
  }

  // speed (m/s) blurs the wheels; the angles may be left out (they are then
  // worked out from speed and cadence). steer: angle of the bar, positive
  // to the left. toe: pitch of the [right, left] pedal, else a usual one.
  // power, heart, distance (m): for the computer, if they are known.
  update(dt, { speed = 0, cadence = 0, crankAngle, wheelAngle, steer = 0, toe, power, heart, distance } = {}) {
    this.crankAngle = crankAngle ?? this.crankAngle + (cadence / 60) * TAU * dt;
    this.wheelAngle = wheelAngle ?? this.wheelAngle + (speed / R) * dt;
    const phi = this.crankAngle;
    this.crank.rotation.x = phi;
    this.pedals.forEach((p, i) => {
      const a = phi + i * Math.PI, bb = this.crank.position;
      p.position.y = bb.y + Math.cos(a) * this.crankRadius;
      p.position.z = bb.z + Math.sin(a) * this.crankRadius;
      p.rotation.x = toe ? toe[i] : 0.1745 - 0.1745 * Math.cos(a - 0.5236);
    });
    const turn = this.wheelAngle % TAU;
    for (const w of this.wheels) w.rotation.x = turn;
    this.blur.uDown.value.set(-Math.cos(turn), Math.sin(turn), R);
    this.steer.quaternion.setFromAxisAngle(this.steerAxis, steer);
    this.uniforms.uRide.value.z = (this.wheelAngle * R) % 4096;
    this._blur(Math.abs(speed), turn, dt);
    this.screen.update(dt, Math.abs(speed), { cadence, power, heart, distance });
    // the chain drives everything it touches, and stops when coasting
    const c = this.chainData;
    this.cassette.rotation.x = ((phi * c.ring) / c.cog) % TAU;
    this.jockeys[0].rotation.x = -((phi * c.ring) / c.jockey) % TAU;
    this.jockeys[1].rotation.x = ((phi * c.ring) / c.jockey) % TAU;
    if (phi !== this._chainAt && this.chain.visible) this._links(phi);
  }

  // One exposure for everything that turns with the wheels, as long as a
  // picture stays on the screen.
  _blur(speed, turn, dt) {
    if (dt > 0) this.shutter += (clamp(dt, 1 / 60, 1 / 24) - this.shutter) * 0.1;
    const arc = (speed / R) * this.shutter;
    this.blur.uArc.value = arc;
    this.blur.uTurn.value.set(turn, arc);
    // (at 5 km/h a spoke moves by less than its own shadow between two
    // pictures: nobody sees the lines take over from the blades)
    const blurred = this.blurred;
    this.blurred = speed > (blurred ? 1.15 : 1.4);
    if (blurred !== this.blurred) this.detail(this.level);
  }

  // Walk the links along the path of the chain (see drivetrain.py).
  _links(phi) {
    this._chainAt = phi;
    const { links, pitch, path, ring, x } = this.chainData;
    // pins, from the first one after the start of the path. (counted in whole
    // links and what is left of one: a level crank is a whole number of teeth,
    // where any other way of rounding can throw the chain off its path)
    const pins = this._pins || (this._pins = new Float32Array(links * 2 + 2));
    const t = ((((phi / TAU) * ring) % links) + links) % links;
    const n = Math.floor(t), first = (links - n) % links, s = (t - n) * pitch;
    let seg = 0, start = 0;
    for (let k = 0; k < links; k++) {
      let d = s + k * pitch;
      while (seg < path.length - 1 && d > start + path[seg][path[seg].length - 1]) start += path[seg++][path[seg - 1].length - 1];
      d -= start;
      const g = path[seg];
      if (g.length === 6) {
        const a = g[3] + (g[4] * d) / g[2];
        pins[k * 2] = g[0] + g[2] * Math.cos(a);
        pins[k * 2 + 1] = g[1] + g[2] * Math.sin(a);
      } else {
        const t = d / g[4];
        pins[k * 2] = g[0] + (g[2] - g[0]) * t;
        pins[k * 2 + 1] = g[1] + (g[3] - g[1]) * t;
      }
    }
    pins[links * 2] = pins[0]; // (the last link closes the loop)
    pins[links * 2 + 1] = pins[1];
    const arr = this.chain.instanceMatrix.array;
    for (let k = 0; k < links; k++) {
      const i = (first + k) % links;
      const z = pins[k * 2], y = pins[k * 2 + 1];
      const dz = pins[k * 2 + 2] - z, dy = pins[k * 2 + 3] - y, l = Math.hypot(dz, dy) || 1;
      const cz = dz / l, cy = dy / l;
      const o = i * 16;
      // (outer and inner links alternate: the same mesh, narrower)
      arr[o] = i % 2 ? 0.62 : 1;
      arr[o + 5] = cz;
      arr[o + 6] = -cy;
      arr[o + 9] = cy;
      arr[o + 10] = cz;
      arr[o + 12] = x;
      arr[o + 13] = y;
      arr[o + 14] = z;
      arr[o + 15] = 1;
    }
    this.chain.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.chain.dispose();
    this.cassette.mesh.dispose();
  }
}
