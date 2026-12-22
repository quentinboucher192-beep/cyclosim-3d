// What is timed inside the 3D world: the methods below are measured from here,
// without a line in the files of world/. A method that does not exist (renamed,
// or only made on some routes) is skipped; its name goes into the report, see
// « mesures absentes ».
//
// [object, method, part, counter]
import { perf } from './perf.js';

const TABLE = [
  ['', '_updateCamera', 'camera'],
  ['', 'snap', null, 'sauts'], // the rider jumps elsewhere: the scenery is built at once
  ['rider', 'update', 'cycliste'],
  // scenery
  ['terrain', 'update', 'decor'],
  ['terrain', 'ensure', 'decor'],
  ['terrain', 'lod', 'decor'],
  ['terrain', '_build', 'tuile', 'tuiles'],
  ['terrain', '_buildings', 'batiments'],
  ['terrain', '_water', 'eau'],
  ['terrain', '_trees', 'arbres'],
  ['terrain', '_grass', 'herbe'],
  ['terrain', '_stones', 'pierres'],
  ['terrain', '_walks', 'routes'],
  ['terrain', '_dispose', 'menage', 'tuilesRetirees'],
  ['terrain.sideRoads', 'tileTexture', 'routes'],
  ['terrain.far', 'update', 'horizon'],
  ['terrain.mid', 'update', 'horizon'],
  ['terrain.near', 'update', 'arbres'], // (trees in 3D around the camera)
  ['meadow', 'update', 'herbe'], // (the grass of the meadows)
  ['water', 'update', 'eau'],
  ['water', '_build', 'eau', 'coursEau'],
  ['water', '_buildPiece', 'eau', 'torrents'],
  ['water', 'reflect', 'reflets'],
  ['sky', 'update', 'ciel'],
  ['birds', 'update', 'ciel'],
  ['renderer.shadowMap', 'render', 'ombres'],
  ['pace', '_to', null, 'taillesImage'], // (the picture made smaller or larger to follow the card)
];
// not on every route, or not in every version: nothing to say when missing
const OPTIONAL = /^(terrain\.(near|mid|sideRoads)|meadow|pace|terrain\._walks)/;

export function watchWorld(world) {
  const back = [], missing = [];
  for (const [at, method, part, tally] of TABLE) {
    let o = world;
    for (const k of at ? at.split('.') : []) o = o && o[k];
    const undo = perf.wrap(o, method, part, tally);
    if (undo) back.push(undo);
    else if (!OPTIONAL.test((at ? at + '.' : '') + method)) missing.push((at ? at + '.' : '') + method);
  }
  // the wide shadows are only drawn again from time to time
  const far = world.sunFar, map = world.renderer.shadowMap;
  if (far && far.shadow) {
    const f = map.render;
    map.render = function () {
      if (far.shadow.needsUpdate) perf.count('ombresLointaines', 1);
      return f.apply(this, arguments);
    };
    back.push(() => (map.render = f));
  }
  return {
    missing,
    undo: () => {
      while (back.length) back.pop()();
    },
  };
}
