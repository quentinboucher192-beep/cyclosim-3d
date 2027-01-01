// What each house is made of: its walls, its windows, its shutters, its door,
// its roof. Chosen by what the maps know of it (its height, its use, the
// colour of its roof in the aerial photo) and by the country it stands in:
// brick in the north, granite in the west, ochre plaster and canal tiles in
// the south, wood and stone in the mountains... Quiet colours: most houses are
// white, cream, beige or grey, and most shutters are not blue.
import { layerOf, meanOf as rootOf, thing, paint, paintRGB, PLAIN } from './walls.js';
import { LAYERS } from './wallkit.js';

// The colours of the plasters and how often. (The light of the sun is warm:
// what must look white or grey in it is no yellower than this.)
const HUES = {
  white: [0.7, 0.695, 0.68], chalk: [0.64, 0.64, 0.635], cream: [0.636, 0.591, 0.506], straw: [0.596, 0.527, 0.412], ochre: [0.54, 0.43, 0.304], salmon: [0.579, 0.449, 0.378], blush: [0.547, 0.468, 0.426],
  sand: [0.506, 0.442, 0.358], ash: [0.49, 0.5, 0.505], lime: [0.44, 0.42, 0.375], stone: [0.37, 0.35, 0.31], slate: [0.31, 0.325, 0.34], taupe: [0.36, 0.31, 0.26], earth: [0.326, 0.258, 0.198], honey: [0.426, 0.329, 0.231],
  red: [0.312, 0.189, 0.151], sage: [0.41, 0.45, 0.385], mist: [0.41, 0.46, 0.49],
};
const some = (o) => Object.entries(o).map(([k, w]) => [...HUES[k], w]);
const PLASTER = {
  modern: some({ white: 3, chalk: 2, cream: 2.4, straw: 1.6, ochre: 1.3, salmon: 1.8, blush: 1.2, sand: 1.4, ash: 1.6, stone: 0.7, taupe: 0.9, slate: 0.3, mist: 0.25 }),
  old: some({ white: 1.6, chalk: 1.2, cream: 1.8, straw: 1.5, ochre: 1.8, salmon: 1.5, blush: 1.1, sand: 1.5, lime: 2, stone: 1.6, ash: 0.8, earth: 1, honey: 1.1, red: 0.45, sage: 0.4, mist: 0.2 }),
  south: some({ cream: 1.2, straw: 2, ochre: 3, salmon: 2.4, sand: 1.6, honey: 2, earth: 0.7, red: 0.7, blush: 1 }),
  white: some({ white: 5, chalk: 3, cream: 1.2, ash: 0.8 }),
  mountain: some({ white: 3, chalk: 1.6, cream: 2.2, straw: 1.5, ochre: 1.5, salmon: 1.2, sand: 1.3, lime: 1.4, stone: 0.8, honey: 0.9, red: 0.4, sage: 0.4, ash: 0.6 }),
  flats: some({ white: 2.4, chalk: 1.6, cream: 2, straw: 1.6, ochre: 1.4, salmon: 1.5, blush: 1, sand: 1.2, ash: 1.6, taupe: 0.8, stone: 0.7, honey: 0.6, mist: 0.25 }),
  sheds: [[0.4, 0.41, 0.4], [0.32, 0.34, 0.35], [0.45, 0.42, 0.36], [0.28, 0.31, 0.28], [0.36, 0.33, 0.28], [0.2, 0.22, 0.235]],
};
// (shutters: name, how often)
const SHUTTERS = {
  old: ['slate', 2, 'pearl', 3, 'taupe', 3, 'green', 1.5, 'sage', 2, 'bordeaux', 1.2, 'walnut', 3, 'silver', 3, 'oxide', 0.8, 'ivory', 1.5, 'blue', 0.6, 'grey', 1.6],
  south: ['sage', 3, 'taupe', 2, 'slate', 2, 'pearl', 2, 'green', 1.2, 'walnut', 1.5, 'silver', 1.5, 'blue', 0.8, 'ivory', 1.2],
  modern: ['white', 5, 'walnut', 2.5, 'pearl', 1.8, 'honey', 1, 'green', 0.6, 'anthracite', 0.7, 'grey', 1, 'taupe', 1.2, 'bordeaux', 0.5],
  wood: ['walnut', 3, 'umber', 2, 'honey', 2, 'silver', 1.5, 'green', 0.6, 'bordeaux', 0.5],
};
const DOORS = { old: ['walnut', 3, 'umber', 2, 'green', 1.5, 'bordeaux', 1.2, 'slate', 1.2, 'pearl', 1.5, 'taupe', 1.5, 'silver', 1], modern: ['white', 3, 'walnut', 3, 'anthracite', 2, 'pearl', 1, 'bordeaux', 0.5, 'green', 0.4] };

/** Where it stands: { north, west, east, south, southwest, alps, centre... } */
export function country(lat, lon, ground) {
  if (!(lat > 41 && lat < 51.5 && lon > -5.5 && lon < 9.8)) return lat < 41 ? 'south' : ground > 700 ? 'alps' : 'plain';
  if (ground > 780 && lon > 5.4 && lat > 44.6) return 'alps';
  if (ground > 550 && lat < 46.2 && lat > 44.2 && lon > 1.8 && lon < 4.4) return 'massif';
  if (lat > 49.75 && lon > 1.6) return 'north';
  if (lat > 47.4 && lon > 6.9) return 'east';
  if (lat > 47.2 && lon < -1.4) return 'west';
  if (lat > 48.2 && lon < 1.7) return 'normandy';
  if (lat > 44.95 && lat < 46.2 && lon > 4.7) return 'dauphine';
  if (lat < 44.6 && lon < 2.2) return 'southwest';
  if (lat < 44.95) return 'south';
  return 'plain';
}

const pickOf = (rnd) => (a) => {
  let s = 0;
  for (let i = 1; i < a.length; i += 2) s += a[i];
  let r = rnd() * s;
  for (let i = 0; i < a.length; i += 2) if ((r -= a[i + 1]) < 0) return a[i];
  return a[0];
};
const one = (rnd, a) => a[Math.floor(rnd() * a.length) % a.length];
// (lighter or darker, warmer or colder: never toward pink or green)
const near = (c, rnd, k = 0.07) => {
  const l = 1 + (rnd() - 0.5) * 2.6 * k, w = (rnd() - 0.5) * k, g = 0.992 + 0.012 * rnd();
  return [c[0] * l * (1 + w), c[1] * l * g, c[2] * l * (1 - w)];
};
// (how different two colours look)
const apart = (a, b) => Math.abs(Math.log(a[1] / b[1])) + 1.6 * Math.abs(Math.log((a[0] * b[1]) / (a[1] * b[0]))) + 1.1 * Math.abs(Math.log((a[2] * b[1]) / (a[1] * b[2])));
// (the picture of a stone keeps its own colour, a little lighter or darker)
const stone = (rnd, warm = 0) => { const k = 0.85 + 0.35 * rnd(); warm += 1.6 * rnd() - 0.8; return [k * (1 + 0.05 * warm), k, k * (1 - 0.07 * warm)]; };

/** The look of a house. style: as in buildings.js (0 house, 1 chalet, 2 block
 * of flats, 3 shed, 4 church, 6 flats in the mountains); h: from the ground
 * floor to the eaves (m); rnd: its own row of random numbers; by: the colours
 * of the houses next to it (two neighbours never look the same). */
export function houseLook({ style, where, h, area, shops, tower = false, red, rnd, by = [], force = null }) {
  const pick = pickOf(rnd), T = thing;
  const tintOf = (tones, k) => {
    let best = null;
    for (let i = 0; i < 5; i++) {
      const c = near(pick(tones.flatMap((t) => [t, t[3]])), rnd, k);
      let d = 0.55;
      for (const t of by) d = Math.min(d, apart(c, t));
      if (!best || d > best.d + 1e-6) best = { c, d };
    }
    return best.c;
  };
  const o = {
    a: 'crepi', tint: [0.5, 0.48, 0.42], b: 'beton', tintB: 'one', split: 0, shut: 0, shutHue: 'white', frame: 'white', main: 'pvc', above: 'pvc', floorDoor: 'pvcdoor', smallOne: 'pvcsmall',
    surr: 0, quoin: false, flaky: false, age: 0.2 + 0.5 * rnd(), door: 'modern', doorHue: 'white', garage: null, garageHue: 'white', blank: 1, closed: 1, bay: 3.1, floor: 2.8, kind: '',
  };
  const old = (S = 'old') => {
    o.age = 0.4 + 0.6 * rnd();
    o.frame = pick(['white', 4, 'ivory', 2, 'pearl', 1.5, 'walnut', 1.2]);
    o.main = pick(['wood32', 5, 'tall', 1.5, 'farm', 1.2]);
    o.above = o.main === 'tall' && rnd() < 0.6 ? 'tall' : pick(['wood32', 4, 'farm', 1.6]);
    o.floorDoor = 'french';
    o.smallOne = 'small';
    o.shut = pick([1, 3, 2, 4, 3, 2.2, 4, 2, 5, 0.7, 0, 1.2]);
    o.shutHue = pick(SHUTTERS[S]);
    o.door = pick(['panelled', 3, 'boards', 3, 'grille', 1.4]);
    o.doorHue = rnd() < 0.45 ? o.shutHue : pick(DOORS.old);
    o.garage = rnd() < 0.35 ? pick(['garagew', 3, 'barn', 3, 'tilt', 1]) : null;
    o.garageHue = pick(['walnut', 3, 'silver', 3, 'taupe', 2, 'green', 1, 'pearl', 1]);
    o.surr = pick([1, 3, 2, 2, 6, 1.6, 4, 0.8, 0, 1]);
    o.blank = 1 + Math.floor(rnd() * 3);
    o.closed = 1 + Math.floor(rnd() * 2.6);
    o.bay = 2.8 + 0.5 * rnd();
  };
  const modern = () => {
    o.age = 0.08 + 0.42 * rnd();
    o.frame = pick(['white', 6, 'anthracite', 2, 'walnut', 1.4, 'pearl', 0.8]);
    o.main = pick(['pvc', 5, 'pvcbars', 1.6, 'patio', 1.6]);
    o.above = pick(['pvc', 5, 'pvcbars', 1.4]);
    o.shut = o.main === 'patio' ? 7 : pick([7, 3.4, 6, 1.2, 3, 1.6, 2, 1, 1, 0.8]);
    o.shutHue = o.shut === 7 ? pick(['white', 6, 'pearl', 2, 'anthracite', 1.4, 'taupe', 1]) : pick(SHUTTERS.modern);
    o.door = pick(['modern', 5, 'grille', 1, 'panelled', 0.7]);
    o.doorHue = o.frame === 'white' ? pick(DOORS.modern) : o.frame;
    o.garage = rnd() < 0.6 ? pick(['sections', 3, 'tilt', 2.4, 'garagew', 0.8]) : null;
    o.garageHue = rnd() < 0.55 ? 'white' : pick(['walnut', 1, 'anthracite', 1, 'taupe', 1, 'pearl', 1]);
    o.surr = pick([0, 3, 5, 3, 2, 1]);
    o.closed = 1 + Math.floor(rnd() * 2);
    o.a = pick(['crepi', 5, 'tyrol', 2.4, 'lisse', 1.6]);
    o.b = 'crepi';
    if (rnd() < 0.45) {
      const s = rnd();
      if (s > 0.62 && h < 9) o.split = 0.12 + 0.34 * s;
      o.tintB = pick(['cement', 2, 'taupe', 2, 'grey', 1.4]);
    }
    o.kind = 'modern';
  };
  // the stones of the country: behind the plaster, or bare
  const rock = pick({ alps: ['moellon', 3, 'pierre', 2], massif: ['moellon', 4, 'pierre', 1], west: ['moellon', 3, 'pierre', 2], south: ['calcaire', 3, 'pierre', 2], southwest: ['calcaire', 2, 'pierre', 2, 'brique', 2], north: ['brique', 4, 'calcaire', 1], dauphine: ['pierre', 3, 'moellon', 1.5, 'calcaire', 1] }[where] || ['pierre', 2, 'calcaire', 2, 'moellon', 1]);
  const tones = { south: PLASTER.south, southwest: PLASTER.south, west: PLASTER.white, alps: PLASTER.mountain }[where] || PLASTER.old;
  const bare = (l = rock) => {
    // stone showing: beams or cut stones over the openings
    o.a = l;
    o.tint = stone(rnd, where === 'south' ? 1 : 0);
    o.surr = l === 'brique' ? pick([6, 2, 5, 1]) : pick([1, 4, 4, 2.4, 3, 1, 6, 1]);
    o.quoin = l !== 'brique' && rnd() < 0.75;
    o.kind = 'stone';
  };
  const plaster = () => {
    o.a = pick(['lisse', 3, 'ancien', 2.6, 'tyrol', 1, 'crepi', 1.4]);
    o.tint = tintOf(tones);
    // (the old plaster brings its own colours)
    if (o.a === 'ancien') o.tint = o.tint.map((v, i) => (v * 0.85 + 0.06) / [0.5, 0.44, 0.35][i]);
    o.b = rock;
    o.quoin = rnd() < 0.4;
    o.flaky = rnd() < 0.34;
    if (rnd() < 0.35) o.split = 0.4 + 0.5 * rnd();
    o.kind = 'plaster';
  };

  if (style === 4) {
    // a church
    Object.assign(o, { a: where === 'alps' ? 'lisse' : pick([rock === 'brique' ? 'brique' : 'moellon', 1, 'taille', 1.4, 'calcaire', 1]), b: 'taille', main: 'leaded', above: 'none', floorDoor: 'none', smallOne: 'leaded', surr: 6, quoin: true, age: 0.7, door: 'barn', doorHue: 'umber', blank: 0, bay: 6.5, floor: 12, kind: 'church' });
    o.tint = o.a === 'lisse' ? tintOf(PLASTER.mountain) : stone(rnd);
  } else if (style === 3) {
    // sheds, workshops, barns
    const barn = area < 420 && h < 7.5 && rnd() < (where === 'plain' ? 0.45 : 0.6);
    if (barn) {
      old();
      if (rnd() < 0.5) { bare(); if (rnd() < 0.5 && h > 4) { o.b = 'planchesv'; o.tintB = pick(['silver', 3, 'umber', 1, 'walnut', 1]); o.split = -(2.4 + rnd()); } }
      else { o.a = 'planchesv'; o.tint = near(paintRGB(pick(['silver', 4, 'umber', 1.5, 'walnut', 1.5])), rnd); o.b = rock; o.split = rnd() < 0.7 ? 0.5 + 0.7 * rnd() : 0; o.surr = 0; o.quoin = false; }
      Object.assign(o, { shut: 0, main: 'small', above: 'small', smallOne: 'farm', floorDoor: 'none', door: 'boards', garage: 'barn', blank: 10, bay: 3.6, garageHue: pick(['silver', 3, 'umber', 2, 'walnut', 2]) });
      o.doorHue = o.garageHue;
    } else {
      o.a = pick(['tole', 5, 'crepi', 2, 'beton', 1.6]);
      o.tint = o.a === 'beton' ? stone(rnd) : near(one(rnd, PLASTER.sheds), rnd);
      if (o.a === 'tole' && rnd() < 0.6) { o.b = 'beton'; o.split = 0.8 + rnd(); }
      Object.assign(o, { main: 'shed', above: 'shed', smallOne: 'shed', floorDoor: 'none', frame: pick(['white', 1, 'pearl', 2, 'anthracite', 2]), door: 'modern', doorHue: pick(['pearl', 2, 'white', 1, 'anthracite', 1]), garage: rnd() < 0.8 ? pick(['sections', 3, 'barn', 1]) : null, garageHue: pick(['pearl', 3, 'white', 2, 'anthracite', 1]), blank: 9, bay: 4, floor: 5, age: 0.2 + 0.6 * rnd(), kind: 'shed' });
    }
  } else if (style === 1) {
    // a chalet: plaster or stone below, wood above
    o.age = 0.25 + 0.6 * rnd();
    if (rnd() < 0.3) { bare(rnd() < 0.7 ? 'moellon' : 'pierre'); o.quoin = false; } else { o.a = pick(['lisse', 2, 'crepi', 2, 'tyrol', 1]); o.tint = tintOf(PLASTER.mountain); }
    o.b = pick(['planchesh', 1.4, 'planchesv', 1]);
    o.tintB = pick(['larch', 2, 'walnut', 3, 'umber', 2, 'silver', 1.6, 'tar', 1]);
    o.split = h < 3.6 ? -(0.4 + rnd()) : -Math.min(h * 0.55, 2.75);
    if (rnd() < 0.18) o.split = 0;
    Object.assign(o, { main: 'chalet', above: 'chalet', floorDoor: 'chaletdoor', smallOne: 'small', shut: pick([3, 3, 4, 1, 6, 2, 0, 1.4, 2, 1]), shutHue: pick(SHUTTERS.wood), frame: pick(['walnut', 3, 'honey', 2, 'umber', 1, 'white', 0.8]), surr: pick([0, 3, 5, 1, 4, 1]), door: pick(['boards', 2, 'panelled', 1, 'modern', 1]), garage: rnd() < 0.4 ? pick(['garagew', 3, 'sections', 1]) : null, closed: 1 + Math.floor(rnd() * 3.5), kind: 'chalet' });
    o.doorHue = o.garageHue = pick(['walnut', 3, 'honey', 2, 'umber', 1]);
  } else if (style === 2 || style === 6) {
    // flats: an old town house, or a block
    if (rnd() < (shops ? 0.62 : 0.3) && h < 17) {
      old(where === 'south' || where === 'southwest' ? 'south' : 'old');
      if (where === 'north' && rnd() < 0.6) bare('brique');
      else if (rnd() < 0.07) { o.a = 'taille'; o.tint = stone(rnd); o.surr = 0; o.kind = 'stone'; } else plaster();
      Object.assign(o, { main: 'tall', above: rnd() < 0.7 ? 'tall' : 'wood32', shut: pick([1, 5, 4, 1.4, 0, 1, 5, 1.2]), garage: null, floor: 3.05 });
      if (o.quoin === false) o.quoin = rnd() < 0.4;
    } else {
      modern();
      Object.assign(o, { a: pick(['lisse', 3, 'crepi', 2, 'beton', 0.5, 'tyrol', 1]), shut: 7, shutHue: pick(['white', 4, 'pearl', 2, 'taupe', 1]), main: pick(['pvc', 3, 'pvctall', 1, 'alu', 1]), surr: 0, garage: null, floorDoor: 'pvcdoor', split: 0, bay: 3 });
      o.above = o.main;
      o.tint = o.a === 'beton' ? stone(rnd) : tintOf(PLASTER.flats);
      if (style === 6) { o.b = pick(['planchesv', 1, 'planchesh', 1]); o.tintB = pick(['larch', 2, 'walnut', 2, 'umber', 1]); if (rnd() < 0.5) o.split = -h * (0.45 + 0.3 * rnd()); o.main = o.above = 'pvc'; o.frame = pick(['walnut', 2, 'white', 1]); }
    }
  } else {
    // houses: older ones where the roof is old (dark, uneven, red), taller
    const aged = { south: 0.55, southwest: 0.5, massif: 0.6, alps: 0.4, dauphine: 0.46, north: 0.6, east: 0.55, west: 0.45, normandy: 0.5 }[where] || 0.5, r = rnd();
    // (a long one is a school, a hall, a row of flats)
    if (rnd() < (area > 380 ? 0.12 : aged + (h > 5.4 ? 0.12 : -0.14))) {
      old(where === 'south' || where === 'southwest' ? 'south' : 'old');
      if (where === 'north') r < 0.72 ? bare('brique') : plaster();
      else if (where === 'east' && r < 0.4 || where === 'normandy' && r < 0.3 || where === 'southwest' && r < 0.08) {
        Object.assign(o, { a: 'colombage', tint: near([1, 0.98, 0.94], rnd, 0.05), b: rock === 'brique' ? 'brique' : 'moellon', split: 0.5 + 0.4 * rnd(), surr: 0, main: 'farm', above: 'farm', quoin: false, kind: 'timber' });
      } else if (where === 'dauphine' && r < 0.13) {
        // rammed earth on a foot of pebbles
        Object.assign(o, { a: 'pise', tint: stone(rnd, 0.5), b: rock, split: 0.6 + 0.5 * rnd(), quoin: false, surr: pick([4, 2, 1, 1]), kind: 'earth' });
      } else if (r < ({ massif: 0.72, west: 0.5, south: 0.4, southwest: 0.4, dauphine: 0.24, alps: 0.26 }[where] || 0.34)) bare();
      else plaster();
    } else {
      modern();
      const M = where === 'west' ? PLASTER.white : where === 'south' || where === 'southwest' ? PLASTER.south : PLASTER.modern;
      o.tint = tintOf(M);
      if (where === 'north' && rnd() < 0.45) { o.a = 'brique'; o.tint = stone(rnd); o.surr = 5; o.split = 0; }
    }
  }
  // (a small tower: nearly blind)
  if (tower && o.kind !== 'stone') Object.assign(o, { a: 'crepi', tint: tintOf(PLASTER.white) });
  if (tower) Object.assign(o, { split: 0, shut: 0, main: 'small', above: 'small', floorDoor: 'none', garage: null, blank: 6, flaky: false, door: 'boards', surr: o.kind === 'stone' ? 4 : 0 });
  if (h < 2.75) o.garage = o.garage === 'barn' ? 'garagew' : o.garage;
  if (h < 2.75 && o.door === 'panelled') o.door = 'boards';
  if (force) Object.assign(o, force);
  // ---- packed for the shader
  const five = (a) => a.reduce((s, v, i) => s + v * 32 ** i, 0);
  return {
    ...o,
    seen: meanOf(o.a).map((v, i) => v * o.tint[i]), // (its colour from afar)
    c0: layerOf(o.a) + 32 * layerOf(o.b) + 1024 * o.shut + 8192 * paint(o.shutHue) + 262144 * paint(o.frame),
    c1: five([T(o.main), T(o.above), T(o.floorDoor), T(o.smallOne), o.surr]),
    c2: (o.quoin ? 1048576 : 0) + (o.flaky ? 2097152 : 0),
    c3: five([paint(o.doorHue), paint(o.garageHue), paint(o.tintB)]),
    rock: layerOf(rock),
    k: { main: T(o.main), above: T(o.above), floorDoor: T(o.floorDoor), smallOne: T(o.smallOne), shut: o.shut },
  };
}

// ---------------------------------------------------------------- roofs ---
const MEAN = {};
const meanOf = (n) => MEAN[n] || (MEAN[n] = rootOf(n).map((v) => v * v));

/** The roof of a house. rc: its colour in the aerial photo (linear, or null);
 * flat: no slope; returns { layer, tint, moss, plain (the colour alone), ridge } */
export function roofLook({ style, where, rc, flat, wide, rnd, force = null }) {
  const pick = pickOf(rnd);
  let l;
  const red = rc.r > rc.b * 1.45 + 0.012, lum = 0.3 * rc.r + 0.59 * rc.g + 0.11 * rc.b;
  if (flat) l = 'gravier';
  else if (red) l = style === 3 && wide ? 'tole' : pick({ south: ['canal', 8, 'romane', 1], southwest: ['canal', 7, 'romane', 1.5], dauphine: ['canal', 3, 'romane', 3, 'losange', 2.6, 'plate', 1], massif: ['canal', 1, 'romane', 2, 'losange', 1] }[where] || ['romane', 2, 'losange', 3, 'plate', 1.4]);
  else if (style === 3) l = pick(['tole', 5, 'zinc', 1, 'romane', 0.6]);
  else l = pick({ alps: ['ardoise', 2.5, 'lauze', 2, 'tole', 1.6, 'zinc', 0.8, 'plate', 1.4], massif: ['ardoise', 3, 'lauze', 4], south: ['canal', 5, 'romane', 2, 'lauze', 0.6], southwest: ['canal', 4, 'ardoise', 1.6], west: ['ardoise', 9, 'zinc', 0.6], normandy: ['ardoise', 6, 'plate', 1.4], north: ['ardoise', 3, 'plate', 2, 'losange', 1], dauphine: ['plate', 2.4, 'ardoise', 2, 'losange', 1.4, 'romane', 1.6] }[where] || ['ardoise', 3, 'plate', 2.4, 'losange', 1, 'zinc', 0.5]);
  const m = meanOf(l), own = l === 'tole' ? 1 : 0;
  // the colour of the photo and the one of the material: half way (the photo
  // sees the roof in the sun, and shades of blue in the shadow)
  const k = Math.max(0.62, Math.min(1.7, (lum * 0.62) / (0.3 * m[0] + 0.59 * m[1] + 0.11 * m[2])));
  let tint = own ? pick(['a', 3, 'b', 2, 'c', 1.4, 'd', 1.4]) : null;
  if (own) tint = red ? [0.2, 0.075, 0.055] : { a: [0.21, 0.225, 0.235], b: [0.3, 0.3, 0.29], c: [0.13, 0.1, 0.08], d: [0.1, 0.12, 0.11] }[tint];
  else {
    const hue = [rc.r, rc.g, rc.b].map((v, i) => Math.max(0.75, Math.min(1.3, (v / Math.max(lum, 0.02)) / (m[i] / (0.3 * m[0] + 0.59 * m[1] + 0.11 * m[2])))));
    const s = 0.45 + 0.55 * k;
    const q = l === 'gravier' ? 0 : 0.28;
    tint = [0, 1, 2].map((i) => s * (1 - q + q * hue[i]) * (0.95 + 0.1 * rnd()));
  }
  const o = { layer: l, tint, moss: l === 'tole' || l === 'zinc' ? 0.05 : l === 'gravier' ? 0.35 : Math.min(1, 0.12 + 0.75 * rnd() ** 1.6 + (where === 'alps' || where === 'west' || where === 'massif' ? 0.15 : 0)) };
  if (force) Object.assign(o, force);
  const mm = meanOf(o.layer), t = o.tint;
  // the tiles of the ridge: baked clay on tiles, metal or slate elsewhere
  const clay = ['canal', 'losange', 'romane'].includes(o.layer) || (o.layer === 'plate' && red);
  o.ridge = clay ? [0, 1, 2].map((i) => mm[i] * t[i] * [1.12, 1.0, 0.95][i]) : o.layer === 'lauze' ? [0, 1, 2].map((i) => mm[i] * t[i] * 1.1) : o.layer === 'tole' ? t.map((v) => v * 0.95) : [0.16, 0.17, 0.18];
  o.clay = clay;
  o.id = layerOf(o.layer);
  return o;
}
export { PLAIN, layerOf };
