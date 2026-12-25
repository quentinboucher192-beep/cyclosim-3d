// What grows along the road, in 3D: thousands of tufts bending in the wind.
// Grass where the photo shows some (meadows, verges), coloured like it; ferns
// and low plants under the trees; dry tufts on bare soil. None on the road,
// on roofs, on paths nor in the water.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { withCloudShadow, withWind } from './weather.js';
import { paint, painting } from './slices.js';

const TUFT_W = 1.1, TUFT_H = 0.55;
// meadow, tall grass, fern, low leaves: how wide and how high, of the above
const KINDS = [[1, 1], [1, 1.25], [1.35, 1.35], [0.9, 0.8]];

function grassPicture() {
  const t = new THREE.CanvasTexture(document.createElement('canvas'));
  t.version = 0; // (sent once it is painted)
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  paint(paintGrass(t), 'herbe');
  return t;
}
function* paintGrass(t) {
  const W = 256 * KINDS.length, H = 256;
  const c = t.image;
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const rnd = mulberry32(11);
  // two variants side by side: fine meadow grass / taller with seed heads
  for (let v = 0; v < 2; v++) {
    const ox = v * 256;
    const n = v ? 70 : 110;
    for (let i = 0; i < n; i++) {
      if (i % 16 === 0) yield;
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
  // a fern: fronds arching out from the middle, their leaflets shorter and
  // shorter to the tip
  const leaf = (x, y, a, len, w, l) => {
    g.fillStyle = `rgb(${Math.round(150 * l)},${Math.round(186 * l)},${Math.round(96 * l)})`;
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(len * 0.45, -w, len, 0);
    g.quadraticCurveTo(len * 0.45, w, 0, 0);
    g.fill();
    g.restore();
  };
  const FRONDS = 11;
  for (let i = 0; i < FRONDS; i++) {
    yield;
    const a = (((i * 5) % FRONDS) / (FRONDS - 1) - 0.5) * 2, x0 = 2 * 256 + 128 + a * 12, L = H * (0.66 + 0.24 * rnd()), out = a * (74 + 26 * rnd()), tone = 0.66 + 0.4 * rnd();
    const at = (t) => [x0 + out * t ** 1.35, H - L * Math.sin(t * 1.5708 * (1 + 0.42 * Math.abs(a)))];
    for (let t = 0.1; t < 1; t += 0.036) {
      const [x, y] = at(t), [x2, y2] = at(t + 0.02), dir = Math.atan2(y2 - y, x2 - x), len = 3 + 21 * Math.min(1, t * 4) * (1 - t) ** 0.75;
      for (const s of [-1, 1]) leaf(x, y, dir + s * 1.12, len, 2.4 + len * 0.07, tone * (0.6 + 0.5 * t));
    }
    g.strokeStyle = `rgb(${Math.round(120 * tone)},${Math.round(128 * tone)},${Math.round(70 * tone)})`;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(...at(0));
    for (let t = 0.1; t <= 1; t += 0.1) g.lineTo(...at(t));
    g.stroke();
  }
  // low plants: small leaves on thin stems
  for (let i = 0; i < 34; i++) {
    if (i % 6 === 0) yield;
    const x0 = 3 * 256 + 22 + rnd() * 212, h = (0.3 + 0.62 * rnd()) * H * (1 - 0.35 * Math.abs((x0 - 3 * 256 - 128) / 110)), lean = (rnd() - 0.5) * 50, tone = 0.62 + 0.45 * rnd();
    const at = (t) => [x0 + lean * t * t, H - h * t];
    g.strokeStyle = `rgb(${Math.round(112 * tone)},${Math.round(98 * tone)},${Math.round(66 * tone)})`;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(...at(0));
    g.lineTo(...at(0.5));
    g.lineTo(...at(1));
    g.stroke();
    for (let k = 0, t = 0.18; t <= 1.001; t += 14 / h, k++) {
      const [x, y] = at(Math.min(1, t));
      leaf(x, y, (k % 2 ? -0.5 : 3.64) + (rnd() - 0.5) * 0.9, 13 + 7 * rnd(), 5 + 2 * rnd(), tone * (0.7 + 0.45 * t));
    }
  }
  t.needsUpdate = true;
}

function tuftGeometry(variant) {
  const pos = [], uv = [], nor = [], idx = [];
  const u0 = variant / KINDS.length, u1 = (variant + 1) / KINDS.length, [wide, high] = KINDS[variant];
  for (let q = 0; q < 3; q++) {
    const a = (q * Math.PI) / 3;
    const dx = (Math.cos(a) * TUFT_W * wide) / 2, dz = (Math.sin(a) * TUFT_W * wide) / 2;
    const b = pos.length / 3;
    const h = TUFT_H * high;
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
  const map = grassPicture();
  const material = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, alphaToCoverage: !!antialias });
  material.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));
  };
  material.customProgramCacheKey = () => 'grass-up';
  withCloudShadow(withWind(material, TUFT_H, 0.16, 2.3, 'g', { sheen: 0.18 }), 'g');
  return { map, material, geos: KINDS.map((_, v) => tuftGeometry(v)) };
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

// Tufts on one terrain tile, after what the photo shows, within `far` metres
// of the road. Returns InstancedMesh list (added to the tile group).
export function buildTileGrass(G, field, t, pixels, P, { density = 1, far = 30, roadHalf = 3.2, shadows = false } = {}) {
  const S = 250;
  const { x0, z0, cx, cz } = t;
  const route = field.route;
  const rnd = mulberry32((t.i * 92837111) ^ (t.j * 689287499) ^ 0x2545f491);
  const lists = KINDS.map(() => []), cols = KINDS.map(() => []), geo = field.geo;
  const info = {};
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  const near = roadHalf + 0.9;
  // sown along the road: ~18 tufts per metre and per side, dense on the
  // verge and thinning out toward the fields
  const perPoint = Math.max(1, Math.round(18 * route.ds * density));
  for (let i = 0; i < route.n; i++) {
    const rx = route.x[i], rz = route.z[i];
    if (rx < x0 - 2 || rx >= x0 + S + 2 || rz < z0 - 2 || rz >= z0 + S + 2) continue;
    const nx = -route.tz[i], nz = route.tx[i];
    for (let side = -1; side <= 1; side += 2) {
      for (let k = 0; k < perPoint; k++) {
        const u = rnd();
        const off = near + (far - near) * u ** 1.7 + (route.extra ? route.extra[i] : 0);
        const al = (rnd() - 0.5) * route.ds;
        const x = rx + nx * off * side + route.tx[i] * al, z = rz + nz * off * side + route.tz[i] * al;
        const r2 = rnd(), r3 = rnd(), r4 = rnd(), r5 = rnd(), r6 = rnd();
        const h = field.height(x, z, info);
        if (info.d < near) continue; // another stretch of road
        let pr = 110, pg = 130, pb = 70, wood = false, bare = false;
        if (pixels) {
          const px = Math.max(0, Math.min(P - 1, ((x - x0) / S) * P)) | 0, py = Math.max(0, Math.min(P - 1, ((z - z0) / S) * P)) | 0;
          const o = (py * P + px) * 4;
          pr = pixels[o];
          pg = pixels[o + 1];
          pb = pixels[o + 2];
          const l = (pr + pg + pb) / 3, hi = Math.max(pr, pg, pb), sat = (hi - Math.min(pr, pg, pb)) / Math.max(1, hi);
          wood = l < 64; // (the shade of the trees: what grows under them)
          bare = !wood && grassy(pr, pg, pb) < 0.25;
          // (grey: rock, gravel, asphalt)
          if (r2 > (wood ? 0.66 : bare ? (sat < 0.09 ? 0.04 : 0.3) : Math.max(0.35, grassy(pr, pg, pb)))) continue;
        }
        if (geo && geo.waterAt(x, z) > 0.05) continue;
        const bi = Math.floor(z - z0), bj = Math.floor(x - x0);
        if (t.bmask && bi >= 0 && bj >= 0 && bi < S && bj < S && t.bmask[bi * S + bj]) continue;
        const v = wood ? (r3 < 0.36 ? 2 : r3 < 0.78 ? 3 : 0) : r3 < 0.72 ? 0 : 1;
        // straw-coloured (mown) or green (growing): short or tall tufts
        const mown = !wood && (pg <= pr * 1.02 || (pg - Math.min(pr, pb)) / Math.max(1, pg) < 0.2);
        const sc = (0.7 + r4 * 0.7) * (mown ? 0.6 : 1);
        q.setFromAxisAngle(up, r5 * Math.PI);
        s.set(sc, sc * (0.8 + r6 * 0.5), sc);
        p.set(x - cx, h + (t.lift ? t.lift(x, z) : 0) - 0.06, z - cz);
        m.compose(p, q, s);
        lists[v].push(m.clone());
        // the blades take the colour of the photo under them (the texture is
        // painted light: this tint brings it to the meadow's own green)
        if (wood) {
          // (that photo shows the top of the trees)
          const k = 0.6 + 0.6 * rnd(), dry = rnd() < 0.14 ? 0.8 : 0.35 * rnd() ** 2;
          col.setRGB((v === 2 ? 0.14 : 0.115) * k * (1 + dry * 0.9), (v === 2 ? 0.205 : 0.155) * k * (1 - dry * 0.25), (v === 2 ? 0.066 : 0.062) * k);
        } else {
          col.setRGB(pr / 255, pg / 255, pb / 255, THREE.SRGBColorSpace);
          // (no blue grass in the shade)
          if (col.b > col.r * 0.75) col.b = col.r * 0.75;
          col.multiplyScalar(1.25 + rnd() * 0.25);
        }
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
