// What is timed inside the 3D world: the methods below are measured from here,
// without a line in the files of world/. A method that does not exist (renamed,
// or only made on some routes) is skipped; its name goes into the report, see
// « mesures absentes ». A generator is work done in slices (world/slices.js),
// which are timed there, under the name of their part: it is only counted here.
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
// The file of each object, for the one who reads the report…
const FILES = {
  '': 'world/world.js', rider: 'world/rider.js', terrain: 'world/terrain.js', 'terrain.sideRoads': 'world/sideroads.js', 'terrain.far': 'world/terrain.js', 'terrain.mid': 'world/terrain.js', 'terrain.near': 'world/trees3d.js',
  meadow: 'world/blades.js', water: 'world/water.js', sky: 'world/sky.js', birds: 'world/birds.js', 'renderer.shadowMap': 'three.js',
};
// …and the parts that are not in the table above.
const OTHERS = {
  photo: 'world/terrain.js _drape, world/geodata.js drawPhotos', lecturePhoto: 'world/terrain.js _drape', rues: 'world/groundphoto.js cleanStreets', rendu: 'world.render, sans les ombres ni les envois',
  chiffres: 'screens/ride.js, hudTimer', cartes: 'screens/ride.js, chartTimer', segments: 'screens/ride.js, hudTimer et écouteur « tick »', sauvegarde: 'screens/ride.js, hudTimer', incrustation: 'screens/replay.js, loop',
  physique: 'ride/session.js _tick', bluetooth: 'ble/devices.js _controlTick et _emit', son: 'audio/gen.js _step', autre: 'screens/ride.js ou screens/replay.js, boucle d’affichage, hors des autres parties',
  shaders: 'WebGL : compileShader, linkProgram…', textures: 'WebGL : texImage2D, texSubImage2D, generateMipmap…', geometrie: 'WebGL : bufferData, bufferSubData', relecture: 'WebGL : readPixels, getBufferSubData',
};
export function placeOf(part) {
  const by = {};
  for (const [at, method, p] of TABLE) if (p === part) (by[FILES[at] || at] = by[FILES[at] || at] || []).push((at ? at + '.' : '') + method);
  return Object.entries(by).map(([f, l]) => `${f} : ${l.join(', ')}`).concat(OTHERS[part] || []).join(' ; ');
}
// not on every route, or not in every version: nothing to say when missing
const OPTIONAL = /^(terrain\.(near|mid|sideRoads|_walks|_build$)|meadow|pace)/;

export function watchWorld(world) {
  const back = [], missing = [];
  for (const [at, method, part, tally] of TABLE) {
    let o = world;
    for (const k of at ? at.split('.') : []) o = o && o[k];
    const slices = o && o[method] && o[method].constructor.name === 'GeneratorFunction';
    if (slices && !tally) continue;
    const undo = perf.wrap(o, method, slices ? null : part, tally, (at ? at + '.' : '') + method);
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
