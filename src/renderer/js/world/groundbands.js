// The ground seen from above (blades.js) while one rides. Drawn whole, such a
// picture is a million points of the dearest program there is, for one picture
// of the screen. Here the next one is made beside the one in use: what the two
// have in common is copied, only what has come in at its edges (or has changed)
// is drawn, a piece at each picture of the screen, and then it takes the place
// of the other.
//
//   const bands = new GroundBands(map);      map: a GroundMap
//   bands.begin(renderer, x, y, z, version, tiles)   the next one, seen from there
//   bands.step(renderer, scene)              a piece of it; true: it is whole
//   bands.show()                             it is the one in use
import * as THREE from 'three';

const PIECE = 65536; // points drawn at once
const KEPT = 48; // changes of the ground that are remembered

const COPY = `
uniform sampler2D tMap;
uniform highp sampler2D tDepth;
uniform ivec2 uMove;
uniform vec2 uLift; // what is added to its depths, the depth where there is nothing
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) + uMove;
  float z = texelFetch(tDepth, p, 0).r;
  gl_FragColor = texelFetch(tMap, p, 0);
  gl_FragDepth = z == uLift.y ? z : z + uLift.x;
}`;

let copy = null; // (the same for all)
function copier() {
  if (copy) return copy;
  const mat = new THREE.ShaderMaterial({
    name: 'ground copy', vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.5, 1.0); }', fragmentShader: COPY,
    depthFunc: THREE.AlwaysDepth, blending: THREE.NoBlending, toneMapped: false,
    uniforms: { tMap: { value: null }, tDepth: { value: null }, uMove: { value: new THREE.Vector2() }, uLift: { value: new THREE.Vector2() } },
  });
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), mesh = new THREE.Mesh(geo, mat), scene = new THREE.Scene();
  mesh.frustumCulled = false;
  scene.add(mesh);
  scene.matrixWorldAutoUpdate = false;
  return (copy = { mat, scene, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) });
}

// (its program is asked for before the ride)
export function compileCopy(renderer, map) {
  const { scene, cam } = copier(), old = renderer.getRenderTarget();
  renderer.setRenderTarget(map.rt);
  renderer.compile(scene, cam);
  renderer.setRenderTarget(old);
}

// The ground of a tile has changed (terrain.js keeps the list): { version, x0, z0, x1, z1 }
export function touched(list, version, x, z, half) {
  list.push({ version, x0: x - half, z0: z - half, x1: x + half, z1: z + half });
  if (list.length > KEPT) list.shift();
}

export class GroundBands {
  constructor(map) {
    this.map = map;
    this.spare = { rt: null, of: [this] }; // where the next one is made
    this.job = null; // { at, version, list: [x, y, w, h] in points, … }
  }

  get back() {
    return this.spare.rt;
  }

  // Two maps of the same size need one spare between them: each in its turn.
  share(other) {
    if (other.map.res !== this.map.res || this.back || other.back) return;
    this.spare = other.spare;
    this.spare.of.push(this);
  }

  // What has changed since the map in use was drawn, in points of a map seen
  // from (x, z): a list of pieces; null: too much is not known.
  _changes(tiles, x, z) {
    const { map } = this, N = map.res, px = map.size / N, out = [];
    if (!tiles || (tiles.length && tiles[0].version > map.version + 1)) return null;
    for (const t of tiles) {
      if (t.version <= map.version) continue;
      const a = Math.max(0, Math.floor((t.x0 - x) / px + N / 2) - 2), b = Math.min(N, Math.ceil((t.x1 - x) / px + N / 2) + 2), c = Math.max(0, Math.floor((z - t.z1) / px + N / 2) - 2), d = Math.min(N, Math.ceil((z - t.z0) / px + N / 2) + 2);
      if (a < b && c < d) out.push([a, c, b - a, d - c]);
    }
    return out;
  }

  // Only the number has changed, nothing in this map?
  same(version, tiles) {
    const { map } = this;
    if (version === map.version) return true;
    const l = this._changes(tiles, map.at.x, map.at.z);
    if (!l || l.length) return false;
    map.version = version;
    return true;
  }

  begin(renderer, x, y, z, version, tiles) {
    if (this.spare.of.some((o) => o.job)) return;
    const { map } = this, N = map.res, was = map.at, at = map.place(x, y, z), px = map.size / N, dx = Math.round((at.x - was.x) / px), dy = Math.round((was.z - at.z) / px);
    if (!this.back) {
      this.spare.rt = map.target();
      renderer.initRenderTarget(this.back);
    }
    let list = version === map.version ? [] : this._changes(tiles, at.x, at.z), kept = null;
    const w = N - Math.abs(dx), h = N - Math.abs(dy);
    if (!list || w < N / 4 || h < N / 4) list = [[0, 0, N, N]];
    else {
      const x0 = Math.max(0, -dx), y0 = Math.max(0, -dy);
      kept = { x0, y0, w, h, dx, dy };
      if (dx) list.push([dx > 0 ? w : 0, 0, N - w, N]);
      if (dy) list.push([x0, dy > 0 ? h : 0, w, N - h]);
    }
    // (in pieces, of less than so many points)
    const pieces = [];
    for (const [a, b, c, d] of list) {
      const n = Math.ceil((c * d) / PIECE), long = d >= c;
      for (let i = 0; i < n; i++) {
        const o = Math.floor(((long ? d : c) * i) / n), e = Math.floor(((long ? d : c) * (i + 1)) / n);
        pieces.push(long ? [a, b + o, c, e - o] : [a + o, b, e - o, d]);
      }
    }
    this.job = { at, version, kept, pieces };
  }

  step(renderer, scene) {
    const { job, map, back } = this;
    if (!job) return false;
    const { pieces } = job;
    if (job.kept) this._copy(renderer, job);
    job.kept = null;
    // (its smaller sizes: once, with its last piece)
    let much = 0;
    while (pieces.length && (!much || much + pieces[0][2] * pieces[0][3] <= PIECE)) {
      const p = pieces.shift();
      much += p[2] * p[3];
      back.texture.generateMipmaps = !pieces.length;
      map.shoot(renderer, scene, back, job.at, p);
    }
    back.texture.generateMipmaps = true;
    return !pieces.length;
  }

  _copy(renderer, { at, kept: k, pieces }) {
    const { map, back } = this, c = copier(), u = c.mat.uniforms, old = renderer.getRenderTarget(), auto = renderer.autoClear;
    u.tMap.value = map.rt.texture;
    u.tDepth.value = map.rt.depthTexture;
    u.uMove.value.set(k.dx, k.dy);
    u.uLift.value.set((map.at.y - at.y) / at.b, map.cam.reversedDepth ? 0 : 1);
    back.viewport.set(0, 0, map.res, map.res);
    back.scissor.set(k.x0, k.y0, k.w, k.h);
    back.scissorTest = true;
    back.texture.generateMipmaps = !pieces.length;
    renderer.autoClear = false;
    renderer.setRenderTarget(back);
    renderer.render(c.scene, c.cam);
    renderer.autoClear = auto;
    renderer.setRenderTarget(old);
    u.tMap.value = u.tDepth.value = null;
  }

  show() {
    const { job, map } = this, was = map.rt;
    map.use(this.back, job.at, job.version);
    this.spare.rt = was;
    this.job = null;
  }

  dispose() {
    if (this.back) {
      this.back.depthTexture.dispose();
      this.back.dispose();
    }
    this.spare.rt = this.job = null;
  }
}
