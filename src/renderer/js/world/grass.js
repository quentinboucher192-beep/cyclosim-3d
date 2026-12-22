// Grass in 3D along the road: thousands of tufts of blades, coloured like
// the aerial photo under them, bending in the wind. Only where the photo
// shows grass (meadows, verges), never on the road, under the forest or on
// roofs, paths and water.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { withCloudShadow, withWind } from './weather.js';

const TUFT_W = 1.1, TUFT_H = 0.55;

export function paintGrass() {
  const W = 512, H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const rnd = mulberry32(11);
  // two variants side by side: fine meadow grass / taller with seed heads
  for (let v = 0; v < 2; v++) {
    const ox = v * 256;
    const n = v ? 70 : 110;
    for (let i = 0; i < n; i++) {
      const x = ox + 12 + rnd() * 232;
      const h = (v ? 0.55 : 0.4) * H + rnd() * (v ? 0.45 : 0.5) * H;
      const lean = (rnd() - 0.5) * 70;
      const w = 2.2 + rnd() * 2.8;
      const l = 0.75 + rnd() * 0.45;
      // darker at the base, lighter and yellower at the tip
      const gr = g.createLinearGradient(0, H, 0, H - h);
      gr.addColorStop(0, `rgb(${Math.round(70 * l)},${Math.round(86 * l)},${Math.round(52 * l)})`);
      gr.addColorStop(0.6, `rgb(${Math.round(168 * l)},${Math.round(186 * l)},${Math.round(120 * l)})`);
      gr.addColorStop(1, `rgb(${Math.round(222 * l)},${Math.round(226 * l)},${Math.round(160 * l)})`);
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(x - w, H);
      g.quadraticCurveTo(x + lean * 0.25 - w * 0.5, H - h * 0.55, x + lean, H - h);
      g.quadraticCurveTo(x + lean * 0.25 + w * 0.5, H - h * 0.55, x + w, H);
      g.closePath();
      g.fill();
      if (v && rnd() < 0.25) {
        // seed head
        g.fillStyle = `rgba(${Math.round(205 * l)},${Math.round(190 * l)},${Math.round(130 * l)},0.95)`;
        g.beginPath();
        g.ellipse(x + lean, H - h + 6, 2.6, 9, Math.atan2(lean, h) * 0.8, 0, Math.PI * 2);
        g.fill();
      }
    }
    // a few flowers in the meadow
    if (!v)
      for (let i = 0; i < 9; i++) {
        const x = ox + 20 + rnd() * 216, y = H - (0.35 + rnd() * 0.45) * H;
        g.fillStyle = ['#f4f1e6', '#f2d24a', '#d9c7f0', '#ffffff'][i % 4];
        g.beginPath();
        g.arc(x, y, 3 + rnd() * 2, 0, Math.PI * 2);
        g.fill();
      }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function tuftGeometry(variant) {
  const pos = [], uv = [], nor = [], idx = [];
  const u0 = variant * 0.5, u1 = u0 + 0.5;
  for (let q = 0; q < 3; q++) {
    const a = (q * Math.PI) / 3;
    const dx = (Math.cos(a) * TUFT_W) / 2, dz = (Math.sin(a) * TUFT_W) / 2;
    const b = pos.length / 3;
    const h = TUFT_H * (variant ? 1.25 : 1);
    pos.push(-dx, 0, -dz, dx, 0, dz, dx, h, dz, -dx, h, -dz);
    uv.push(u0, 0, u1, 0, u1, 1, u0, 1);
    for (let k = 0; k < 4; k++) nor.push(0, 1, 0);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export function makeGrass(antialias) {
  const map = paintGrass();
  const material = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, alphaToCoverage: !!antialias });
  material.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));
  };
  material.customProgramCacheKey = () => 'grass-up';
  withCloudShadow(withWind(material, TUFT_H, 0.16, 1.7, 'g'), 'g');
  return { map, material, geos: [tuftGeometry(0), tuftGeometry(1)] };
}

export function disposeGrass(g) {
  g.map.dispose();
  g.material.dispose();
  g.geos.forEach((x) => x.dispose());
}

// Is this photo pixel grass? (green or yellow-green, not dark forest, not
// grey road / roof, not water)
function grassy(r, g, b) {
  const l = (r + g + b) / 3;
  if (l < 55 || l > 200) return 0;
  if (b > g + 6) return 0;
  if (g < r * 0.88) return 0; // bare soil, gravel, roofs
  const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(1, Math.max(r, g, b));
  if (sat < 0.09) return 0; // grey
  // (a mown hay field, straw-coloured, is grass too: short and even)
  return Math.min(1, 0.3 + (sat - 0.09) * 5) * (l < 75 ? (l - 55) / 20 : 1);
}

// Tufts on one terrain tile: where the photo shows grass, within `far`
// metres of the road. Returns InstancedMesh list (added to the tile group).
export function buildTileGrass(G, field, t, pixels, P, { density = 1, far = 26, roadHalf = 3.2, shadows = false } = {}) {
  const S = 250;
  const { x0, z0, cx, cz } = t;
  const route = field.route;
  const rnd = mulberry32((t.i * 92837111) ^ (t.j * 689287499) ^ 0x2545f491);
  const lists = [[], []], cols = [[], []];
  const info = {};
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  const near = roadHalf + 0.9;
  // sown along the road: ~10 tufts per metre and per side, dense on the
  // verge and thinning out toward the fields
  const perPoint = Math.max(1, Math.round(10 * route.ds * density));
  for (let i = 0; i < route.n; i++) {
    const rx = route.x[i], rz = route.z[i];
    if (rx < x0 - 2 || rx >= x0 + S + 2 || rz < z0 - 2 || rz >= z0 + S + 2) continue;
    const nx = -route.tz[i], nz = route.tx[i];
    for (let side = -1; side <= 1; side += 2) {
      for (let k = 0; k < perPoint; k++) {
        const u = rnd();
        const off = near + (far - near) * u ** 1.7;
        const al = (rnd() - 0.5) * route.ds;
        const x = rx + nx * off * side + route.tx[i] * al, z = rz + nz * off * side + route.tz[i] * al;
        const r2 = rnd(), r3 = rnd(), r4 = rnd(), r5 = rnd(), r6 = rnd();
        const h = field.height(x, z, info);
        if (info.d < near) continue; // another stretch of road
        let pr = 110, pg = 130, pb = 70;
        if (pixels) {
          const px = Math.max(0, Math.min(P - 1, ((x - x0) / S) * P)) | 0, py = Math.max(0, Math.min(P - 1, ((z - z0) / S) * P)) | 0;
          const o = (py * P + px) * 4;
          pr = pixels[o];
          pg = pixels[o + 1];
          pb = pixels[o + 2];
          if (r2 > grassy(pr, pg, pb)) continue;
        }
        const bi = Math.floor(z - z0), bj = Math.floor(x - x0);
        if (t.bmask && bi >= 0 && bj >= 0 && bi < S && bj < S && t.bmask[bi * S + bj]) continue;
        const v = r3 < 0.72 ? 0 : 1;
        // straw-coloured (mown) or green (growing): short or tall tufts
        const mown = pg <= pr * 1.02 || (pg - Math.min(pr, pb)) / Math.max(1, pg) < 0.2;
        const sc = (0.7 + r4 * 0.7) * (mown ? 0.6 : 1);
        q.setFromAxisAngle(up, r5 * Math.PI);
        s.set(sc, sc * (0.8 + r6 * 0.5), sc);
        p.set(x - cx, h - 0.06, z - cz);
        m.compose(p, q, s);
        lists[v].push(m.clone());
        // the blades take the colour of the photo under them (the texture is
        // painted light: this tint brings it to the meadow's own green)
        col.setRGB(pr / 255, pg / 255, pb / 255, THREE.SRGBColorSpace);
        col.multiplyScalar(1.25 + rnd() * 0.25);
        cols[v].push(col.clone());
      }
    }
  }
  const out = [];
  lists.forEach((list, v) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(G.geos[v], G.material, list.length);
    list.forEach((mm, i) => {
      im.setMatrixAt(i, mm);
      im.setColorAt(i, cols[v][i]);
    });
    im.instanceMatrix.needsUpdate = true;
    im.instanceColor.needsUpdate = true;
    im.castShadow = false;
    im.receiveShadow = !!shadows;
    im.computeBoundingSphere();
    out.push(im);
  });
  return out;
}
