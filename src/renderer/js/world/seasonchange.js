// From one season to another in a landscape that is there already: what must be written or
// read for it is asked for first, beside the ride; then all changes at once.
import * as THREE from 'three';
import { SEASON, LARCH, BLOSSOM, dressed, painted, setSeason } from './season.js';
import { bringLeaves, seasonMesh, wearLeaves } from './seasontrees.js';
import { treeLib } from './trees3d.js';
import { touched } from './groundbands.js';

const turn = () => new Promise((f) => requestAnimationFrame(f));

// The trees of this world, in the season there is.
function trees(world) {
  const { crowd, near } = world.terrain;
  if (crowd) crowd.redress(dressed);
  if (near) near.wear(seasonMesh, [LARCH, BLOSSOM]);
}

// Before the first picture (the materials were made in this season already).
export async function dressWorld(world) {
  if (!world.terrain || !world.terrain.crowd) return;
  trees(world);
  try {
    await wearLeaves(world.renderer, treeLib());
  } catch (e) {
    console.warn('season', e);
  }
}

// The programs of the ground with the lines of the seasons (on) or without, for all that is there:
// asked for on twins of its materials, which keep them until the change.
async function programs(world, on, over) {
  if (SEASON.painted === on) return [];
  const { renderer, scene, camera, terrain, pipe } = world, twins = new Map(), some = [];
  const see = (o) => {
    for (const m of [].concat(o.material || [])) {
      if (!m.userData.season) continue;
      const key = [m.customProgramCacheKey(), !!m.map, m.side, !!o.receiveShadow, !!o.isInstancedMesh, !!(o.geometry && o.geometry.attributes.color)].join();
      if (twins.has(key)) continue;
      const kept = m.userData;
      m.userData = {}; // (not copied: it may hold pictures)
      const q = m.clone();
      m.userData = q.userData = kept;
      q.onBeforeCompile = m.onBeforeCompile;
      q.customProgramCacheKey = m.customProgramCacheKey;
      twins.set(key, q);
      some.push(Object.create(o, { material: { value: q } }));
    }
  };
  scene.traverse(see);
  const extra = terrain.samples();
  for (const o of extra) o.traverse(see);
  const old = renderer.getRenderTarget();
  for (const o of some) {
    painted(on, () => {
      renderer.setRenderTarget(pipe ? pipe.scene : null);
      renderer.compile({ traverse: (f) => f(o), traverseVisible() {} }, camera, scene);
      renderer.setRenderTarget(old);
    });
    await turn();
    if (over()) break;
  }
  const list = [...twins.values()], P = renderer.properties;
  for (const t0 = performance.now(); !over() && performance.now() - t0 < 60000; await turn()) {
    if (list.every((m) => !P.has(m) || !P.get(m).currentProgram || P.get(m).currentProgram.isReady())) break;
  }
  return list;
}

// Another season, during the ride. (Asked for twice: the last one counts.)
export async function wearSeason(world, id) {
  world.season = id;
  const mine = (world._seasons = (world._seasons || 0) + 1), over = () => mine !== world._seasons || !world.renderer || world.renderer.getContext().isContextLost();
  if (world.loaded === undefined && world._preparing) await world._preparing.catch(() => {});
  if (over()) return;
  let twins = [];
  try {
    await bringLeaves(id);
    if (!over()) twins = await programs(world, id !== 'summer', over);
    if (over()) return;
    setSeason(id);
    painted(id !== 'summer');
    trees(world);
    await wearLeaves(world.renderer, treeLib(), turn, () => !over());
    if (over()) return;
    if (world.landShade) world.landShade.turned();
    // (the ground seen from above, whose colours the grass takes: again, a piece at a time)
    const { terrain } = world;
    if (terrain._pos) touched(terrain.touched, ++terrain.version, terrain._pos.x, terrain._pos.z, 1000);
    world._dt = null; // (nothing of the last pictures is right any more)
    await turn();
    await turn();
  } catch (e) {
    console.warn('season', e);
  } finally {
    for (const m of twins) m.dispose();
  }
}
