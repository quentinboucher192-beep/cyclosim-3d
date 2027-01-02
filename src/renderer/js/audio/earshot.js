// What is around the rider, for the ears: how many trees, how much water runs or falls and on
// which side, houses. Read twice a second in what the landscape already holds (nothing is made
// for it): the trees of the tiles, the beds of the torrents, the banks of the rivers.
import { kindOf } from '../world/treepool.js';

const NEAR = 48, WATER = 84, CELL = 12, FAR = 190; // (m: the trees; a stream; the squares of torrents.js; a waterfall)
const FIRS = new Set([0, 1, 6, 7]); // (the conifers, see PLANTS in trees3d.js)
const clamp = (x) => Math.max(0, Math.min(1, x));

export class Earshot {
  constructor() {
    this.falls = []; // [x, z, how much water, ...] of the torrents that are ready
    this.read = 0;
    this.of = null;
    // wood, firs, town, water: 0 to 1. at: -1 left to 1 right. near: 1 beside it, 0 far away
    this.out = { wood: 0, firs: 0, town: 0, stream: 0, streamAt: 0, fall: 0, fallAt: 0, near: 0, height: 0, x: 0, z: 0, rx: 1, rz: 0, fx: 1, fz: 0 };
  }

  look(world) {
    const o = this.out, p = world.rider.position, x = p.x, z = p.z, e = world.camera.matrixWorld.elements, l = Math.hypot(e[0], e[2]) || 1;
    o.x = x;
    o.z = z;
    // (left and right are those of the eye)
    o.rx = e[0] / l;
    o.rz = e[2] / l;
    o.height = p.y;
    const way = world._heading || 0;
    o.fx = Math.cos(way);
    o.fz = Math.sin(way);
    this._trees(world, x, z);
    this._houses(world, x, z);
    this._water(world, x, z);
    return o;
  }

  _trees(world, x, z) {
    const { terrain, field } = world, o = this.out, tiles = terrain.near && terrain.near.tiles;
    if (!tiles) return void ((o.wood = clamp((field.noise.fbm(x / 650, z / 650, 2) + 0.15) * 3)), (o.firs = 0.3)); // (the painted trees)
    let n = 0, firs = 0;
    for (const t of tiles.values()) {
      if (Math.abs(t.cx - x) > 125 + NEAR || Math.abs(t.cz - z) > 125 + NEAR) continue;
      for (const c of t.cells) {
        if (Math.abs(c.x - x) > 32 + NEAR || Math.abs(c.z - z) > 32 + NEAR) continue;
        const d = c.data;
        for (let i = c.a * 6, end = c.b * 6; i < end; i += 6) {
          const dx = d[i] + c.cx - x, dz = d[i + 2] + c.cz - z;
          if (dx * dx + dz * dz > NEAR * NEAR) continue;
          n++;
          if (FIRS.has(kindOf(d[i + 5]))) firs++;
        }
      }
    }
    // (a wood has a tree every 5 m, those of an invented land one every 23 m; fewer in the light
    // qualities; the road takes its share)
    o.wood = clamp((n / ((field.hasImagery ? 290 : 15) * (terrain.treeDensity || 1)) - 0.04) * 1.6);
    o.firs = n ? firs / n : 0;
  }

  _houses(world, x, z) {
    const geo = world.field.geo, o = this.out;
    o.town = 0;
    if (!geo || !geo.nBuildings) return;
    let n = 0;
    const i0 = Math.floor((x - 75) / 250), i1 = Math.floor((x + 75) / 250), j0 = Math.floor((z - 75) / 250), j1 = Math.floor((z + 75) / 250);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const b of geo.buildingsIn(i, j) || []) if ((b.cx - x) ** 2 + (b.cz - z) ** 2 < 5600) n++;
    o.town = clamp(n / 14);
  }

  _water(world, x, z) {
    const o = this.out, T = world.torrents;
    let run = 0, side = 0, near = 0, drop = 0, dropSide = 0, dropNear = 0;
    if (T) {
      if (this.of !== T) (this.of = T), (this.read = 0), (this.falls.length = 0);
      // (those that have been made since: their falls, once)
      for (; this.read < T.reaches.length; this.read++) {
        const r = T.reaches[this.read];
        for (const q of r.pools) if (q.fall) this.falls.push(r.at(r.x, q.s0), r.at(r.z, q.s0), Math.min(q.h, 25) * Math.min(4, r.at(r.hw, q.s0)));
      }
      const i0 = Math.floor((x - WATER) / CELL), i1 = Math.floor((x + WATER) / CELL), j0 = Math.floor((z - WATER) / CELL), j1 = Math.floor((z + WATER) / CELL);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const list = T.near.get(i * 1048576 + j);
        if (!list) continue;
        for (let k = 0; k < list.length; k += 2) {
          const r = list[k], s = list[k + 1], dx = r.x[s] - x, dz = r.z[s] - z, d2 = dx * dx + dz * dz;
          if (d2 > WATER * WATER) continue;
          // (the steeper the louder; a flat one only murmurs)
          const steep = Math.min(0.5, Math.max(0, r.y[Math.max(0, s - 2)] - r.y[Math.min(r.n - 1, s + 2)]) / 4), w = ((0.06 + 2.6 * steep) * Math.min(1.6, 0.4 + 0.3 * r.hw[s])) / (d2 + 14), d = Math.sqrt(d2);
          run += w;
          side += (w * (dx * o.rx + dz * o.rz)) / (d + 6);
          near += w * Math.exp(-d / 48);
        }
      }
      const F = this.falls;
      for (let k = 0; k < F.length; k += 3) {
        const dx = F[k] - x, dz = F[k + 1] - z, d2 = dx * dx + dz * dz;
        if (d2 > FAR * FAR) continue;
        const d = Math.sqrt(d2), w = (F[k + 2] / (d2 + 30)) * (1 - d / FAR);
        drop += w;
        dropSide += (w * (dx * o.rx + dz * o.rz)) / (d + 8);
        dropNear += w * Math.exp(-d / 60);
      }
    }
    // the wide rivers that are built: only where they run down
    for (const w of (world.water && world.water.rivers) || []) {
      if (!w.hash || !w.slope) continue;
      const R = w.R, m = Math.ceil(WATER / R), ci = Math.floor(x / R), cj = Math.floor(z / R);
      for (let a = ci - m; a <= ci + m; a++) for (let b = cj - m; b <= cj + m; b++) {
        const list = w.hash.get(a * 1e6 + b);
        if (!list) continue;
        for (const i of list) {
          const dx = w.pts[i * 2] - x, dz = w.pts[i * 2 + 1] - z, d2 = dx * dx + dz * dz;
          if (d2 > WATER * WATER) continue;
          // (a point of the bank each 5 to 10 m)
          const d = Math.sqrt(d2), e = (6 * (0.02 + 7 * Math.min(0.05, Math.abs(w.slope[i]) || 0))) / (d2 + 20);
          run += e;
          side += (e * (dx * o.rx + dz * o.rz)) / (d + 6);
          near += e * Math.exp(-d / 48);
        }
      }
    }
    // (as loud as the root of what comes: twice as far along a stream, a third less)
    o.stream = clamp(Math.sqrt(run) * 1.15 - 0.03);
    o.streamAt = run ? side / run : 0;
    o.fall = clamp(Math.sqrt(drop) * 1.5 - 0.02);
    o.fallAt = drop ? dropSide / drop : 0;
    o.near = run + drop ? (near + dropNear) / (run + drop) : 0;
  }
}
