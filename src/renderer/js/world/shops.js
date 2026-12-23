// The shops at the foot of the houses of a town. Each bay of the wall is a
// front of painted wood laid against it, as they have been built for two
// centuries: a panelled base, posts, a glazed door on its step, panes under a
// transom, a board above them (no name on it) and a cornice. Near the road it
// is there in real volume (Fronts); further on the wall itself paints it. Its
// foot follows the street, its cornice stays level. Behind the panes, what
// stands in the window and the room (rooms.js).
import * as THREE from 'three';
import { photoTex, meanColor } from './photomats.js';
import { withCloudShadow } from './weather.js';
import { GLASS_HEAD, glassUniforms } from './rooms.js';
import { SUN_E, SUN_COLOR } from './light.js';
import { walkLevels } from './pavement.js';
import { ROAD_HALF } from './terrain.js';
import { AWNINGS, CONCRETE, IRON, PAINT, ownRandom, shade } from './fronts.js';

const H = 3.6; // height of the ground floor of a shop (SHOP_H in buildings.js)
const TOP = 2.74, FASCIA = 3.28, CORNICE = 3.42; // top of the panes, of the board, of the cornice
const DOOR = 1.0, POST = 0.15, INNER = 0.05; // widths: a door, a post at the end of a shop, one inside it
const PAINTS = ['#40544a', '#6c3f42', '#42505f', '#3a3c3d', '#856a50', '#929c90', '#d2cbbb', '#909ca1', '#a59e91', '#566c6f', '#8a5a4c', '#bfb6a3'].map((c) => new THREE.Color(c));
const STEP = new THREE.Color('#a8a298'), BRASS = new THREE.Color('#b0935a');

// ---- the material: the panes everywhere, the woodwork where no piece hides it
// aBld: what it is (see below), 8 x its paint + its room + a random number,
// height of the street in front (m), width of the bay; uv: metres along the bay and up
const HEAD = `flat varying vec4 vShop;
varying vec2 vSUv;
uniform sampler2D uPl0, uPl1; // the plaster of the wall
uniform vec3 uPlM[2];
uniform vec3 uPaint[${PAINTS.length}];
float shGlass = 0.0, shUnder = 1.0, shSky = 1.0, shFoot = 0.0;
float shBox(vec2 p, vec2 a, vec2 b, vec2 px) {
  vec2 q = clamp((p - a) / px + 0.5, 0.0, 1.0) * clamp((b - p) / px + 0.5, 0.0, 1.0);
  return q.x * q.y;
}
`;
const BODY = `{
  int is = int(vShop.x + 0.5), lay = is & 7;
  float w = vShop.w, f = vShop.z, x = vSUv.x, y = vSUv.y, rnd = fract(vShop.y);
  vec2 p = vec2(x, y), px = max(fwidth(p), vec2(1e-4));
  shFoot = px.x;
  vec2 gx = dFdx(p), gy = dFdy(p);
  // ---- the wall itself, above the cornice and where there is no shop
  vec3 wall = vColor.rgb;
  if (lay == 0 || y > ${(CORNICE - 0.3).toFixed(2)}) {
    vec2 q = p + rnd * 17.0;
    wall *= (is & 128) != 0 ? mix(vec3(1.0), textureGrad(uPl1, q / 2.2, gx / 2.2, gy / 2.2).rgb / uPlM[1], 0.5) : mix(vec3(1.0), textureGrad(uPl0, q / 2.0, gx / 2.0, gy / 2.0).rgb / uPlM[0], 0.85);
    wall *= (0.86 + 0.16 * gNoise(p * 0.7 + rnd * 40.0)) * (1.0 - 0.22 * smoothstep(0.4, 0.0, y - f) * (0.6 + 0.4 * gNoise(p * 8.0)));
  }
  vec3 col = wall;
  if (lay > 0) {
    // ---- the woodwork
    vec3 paint = uPaint[int(vShop.y) / 8];
    float e0 = (is & 16) != 0 ? ${INNER.toFixed(2)} : ${POST.toFixed(2)}, e1 = (is & 32) != 0 ? ${INNER.toFixed(2)} : ${POST.toFixed(2)};
    float d0 = lay == 1 ? 0.5 * w - 0.5 : lay == 2 ? e0 : lay == 3 ? w - e1 - 1.0 : -9.0, d1 = d0 + ${DOOR.toFixed(1)};
    float a = lay < 4 && x > d0 ? d1 : e0, b = lay < 4 && x < d0 ? d0 : w - e1, m = 0.5 * (a + b), yd = max(2.18, f + 1.98), g;
    if (lay < 4 && x > d0 && x < d1) g = max(shBox(p, vec2(d0 + 0.13, f + 0.6), vec2(d1 - 0.13, yd - 0.14), px), shBox(p, vec2(d0 + 0.07, yd + 0.05), vec2(d1 - 0.07, ${(TOP - 0.04).toFixed(2)}), px));
    else {
      g = shBox(p, vec2(a + 0.05, f + 0.52), vec2(b - 0.05, ${(TOP - 0.04).toFixed(2)}), px);
      if (b - a > 1.7) g *= 1.0 - clamp((0.024 - abs(x - m)) / px.x + 0.5, 0.0, 1.0) * min(1.0, 0.048 / px.x);
      if (yd < 2.4) g *= 1.0 - clamp((0.024 - abs(y - yd)) / px.y + 0.5, 0.0, 1.0) * min(1.0, 0.048 / px.y);
    }
    float grain = 0.88 + 0.12 * gNoise(vec2(p.x * 2.0, p.y * 45.0)) * (1.0 - smoothstep(0.01, 0.03, px.y)) + 0.1 * gNoise(p * 3.0 + rnd * 9.0);
    col = paint * grain * (1.0 - 0.3 * smoothstep(0.35, 0.0, y - f));
    // (posts, cornice, the board: a line of light above, of shade below)
    col *= 1.0 - 0.35 * smoothstep(0.05, 0.0, abs(y - ${TOP.toFixed(2)})) - 0.3 * smoothstep(0.12, 0.0, ${FASCIA.toFixed(2)} - y) * step(y, ${FASCIA.toFixed(2)});
    col = mix(col, wall, smoothstep(-0.5, 0.5, (y - ${CORNICE.toFixed(2)}) / px.y));
    shGlass = g;
    // what stands above shades it: the canvas, the board and the cornice
    float sn = dot(normalize(inverseTransformDirection(vNormal, viewMatrix)), SUN_AT), up = SUN_AT.y / max(sn, 0.05);
    float o1 = (is & 8) != 0 ? 1.18 : y > ${TOP.toFixed(2)} ? 0.32 : 0.15, y1 = (is & 8) != 0 && y < ${TOP.toFixed(2)} ? 2.16 : y > ${TOP.toFixed(2)} ? ${FASCIA.toFixed(2)} : ${TOP.toFixed(2)};
    if (y < ${CORNICE.toFixed(2)}) shUnder = smoothstep(-0.02, 0.02, y1 - y - o1 * up);
    shSky = 1.0 - ((is & 8) != 0 ? 0.45 : 0.2) * smoothstep(1.4, 0.0, ${TOP.toFixed(2)} - y) * step(y, ${CORNICE.toFixed(2)});
  }
  diffuseColor.rgb = col;
}
`;
const GLASS = `
if (shGlass > 0.0) {
  int is = int(vShop.x + 0.5);
  float w = vShop.w, f = vShop.z, rnd = fract(vShop.y), room = mod(floor(vShop.y), 8.0);
  vec3 N = normalize(inverseTransformDirection(vNormal, viewMatrix)), V = normalize(inverseTransformDirection(vViewPosition, viewMatrix)), T = normalize(cross(N, vec3(0.0, 1.0, 0.0)));
  float eye = length(vViewPosition), c = max(dot(V, N), 0.03), foot = shFoot * 0.7 * max(c, 0.05) / eye; // (the angle of a pixel)
  // each pane hangs a little differently
  float pane = floor(vSUv.x / 0.8) + floor(rnd * 90.0) * 7.0;
  vec3 Np = normalize(N + T * ((gHash(vec2(pane, 2.0)) - 0.5) * 0.024 + (gNoise(vSUv * 1.3 + pane) - 0.5) * 0.007) + vec3(0.0, (gHash(vec2(pane, 3.0)) - 0.5) * 0.02, 0.0)), R = reflect(-V, Np);
  float F = gBack(dot(Np, V)), sn = dot(N, SUN_AT), gs = max(dot(R, SUN_AT), 0.0);
  vec3 mir = gMirror(vec2(vSUv.x + rnd * 7.0, max(vSUv.y - f, 0.05)), R, N, T, eye, foot, rnd, 1.0);
  // (how much of the sun reaches it: what it does to the colour under it; and
  // how much comes in: the shade of the canvas and of the board is dealt with below)
  float full = 3.1416 / (diffuseColor.g * ${(SUN_COLOR.g * SUN_E).toFixed(4)} * max(sn, 0.05)), lit = sn > 0.05 ? clamp(reflectedLight.directDiffuse.g * full, 0.0, 1.0) : 0.0, come = shUnder > 0.5 ? clamp(shSun * full, 0.0, 1.0) : 1.0;
  mir += vec3(1.0, 0.9, 0.74) * lit * (pow(gs, 1800.0) * 30.0 + pow(gs, 90.0) * 0.35);
  // ---- behind it: a box as wide as the bay, seen from the street
  vec3 r = vec3(dot(V, T), -V.y, c), o = vec3(w - vSUv.x, clamp(vSUv.y - f, 0.02, 2.78), 0.0), S = vec3(-dot(SUN_AT, T), SUN_AT.y, max(sn, 0.05));
  // (every other one the other way round)
  if ((is & 256) != 0) { o.x = w - o.x; r.x = -r.x; S.x = -S.x; }
  float sx = 3.2 / w, sun = sn > 0.05 ? (is & 8) != 0 ? 2.16 - 1.18 * S.y / S.z - f : ${TOP.toFixed(2)} - 0.15 * S.y / S.z - f : -9.0; // (up to there the sun comes in)
  o.x *= sx;
  r.x *= sx;
  vec2 ks = vec2(S.x * sx, S.y) / S.z;
  // what stands in the window: half a metre behind the pane, drawn from 5 m in front of it
  vec2 q = o.xy + r.xy / r.z * 0.5, at = vec2(1.6, 1.55) + (q - vec2(1.6, 1.55)) * 0.9091, e = q + ks * 0.5;
  vec4 show = vec4(0.0);
  if (at.x > 0.0 && at.x < 3.2 && at.y > 0.3 && at.y < 1.7) {
    show = gPic(vec2(mod(room, 4.0) * 512.0, 896.0 + floor(room / 4.0) * 224.0), vec2(512.0, 224.0), vec2(at.x / 3.2, (at.y - 0.3) / 1.4), log2(max((eye + 0.5 / c) * foot * 160.0 * sx, 1.0)));
    show.rgb *= 0.24 + ((is & 64) != 0 ? 0.07 : 0.0) + 1.1 * come * smoothstep(-0.03, 0.03, sun - e.y) * step(0.1, e.x) * step(e.x, 3.1);
  }
  vec3 see = vec3(0.0);
  if (show.a < 0.98) {
    vec3 h;
    vec4 p = gRoom(vec2(mod(room, 4.0) * 512.0, floor(room / 4.0) * 448.0), vec2(512.0, 448.0), o, r, vec3(3.2, 2.8, 5.0), vec3(1.6, 1.55, 5.0), eye, foot, h);
    see = gLight(p, 0.4, (is & 64) != 0 ? 0.36 : 0.0);
    // (the sun on the floor)
    e = h.xy + ks * h.z;
    see += p.rgb * 1.6 * come * smoothstep(-0.04, 0.04, sun - e.y) * step(0.45, e.y) * step(0.1, e.x) * step(e.x, 3.1);
  }
  see = see * (1.0 - show.a) + show.rgb;
  outgoingLight = outgoingLight * (1.0 - shGlass) + (see * (1.0 - F) * 0.92 + mir * F) * shGlass;
}
if (!(dot(outgoingLight, vec3(1.0)) < 1e4)) outgoingLight = vec3(0.12, 0.115, 0.1);
outgoingLight = max(outgoingLight, vec3(0.0));
`;

export function shopMaterial(row) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  const u = { ...glassUniforms(row), uPl0: { value: photoTex('painted_plaster_wall') }, uPl1: { value: photoTex('grey_plaster_02') }, uPlM: { value: [meanColor('painted_plaster_wall'), meanColor('grey_plaster_02')] }, uPaint: { value: PAINTS } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'attribute vec4 aBld;\nflat varying vec4 vShop;\nvarying vec2 vSUv;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vShop = aBld;\n  vSUv = uv;');
    sh.fragmentShader = HEAD + sh.fragmentShader
      .replace('void main() {', GLASS_HEAD + 'void main() {')
      .replace('#include <color_fragment>', BODY)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  float shSun = reflectedLight.directDiffuse.g;\n  reflectedLight.directDiffuse *= shUnder;\n  reflectedLight.indirectDiffuse *= shSky;')
      .replace('#include <opaque_fragment>', GLASS + '#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'shop-front';
  m.userData.arrays = { colour: NOTHING, info: NOTHING };
  return withCloudShadow(m, 'w5');
}
const NOTHING = { dispose() {} };

// ---- what a wall is made of
// how high the street is in front of it: the ground, or the pavement laid on it
function streetAt(field, x, z, info) {
  const y = field.height(x, z, info), r = field.route, W = r && walkLevels(r);
  if (!W || !(info.d < ROAD_HALF + 7)) return y;
  const C = field.cell, i0 = Math.floor(x / C), j0 = Math.floor(z / C);
  let best = 1e9, k = -1;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of field.idx.get(field.key(i0 + a, j0 + b)) || []) {
    const d = (r.x[i] - x) ** 2 + (r.z[i] - z) ** 2;
    if (d < best) {
      best = d;
      k = i;
    }
  }
  if (k < 0) return y;
  const lat = (z - r.z[k]) * r.tx[k] - (x - r.x[k]) * r.tz[k], w = Math.abs(lat) - ROAD_HALF, right = lat > 0;
  return (right ? W.right : W.left)[k] > 0.2 && w < (right ? W.wideRight : W.wideLeft)[k] + 0.3 ? Math.max(y, r.y[k] + 0.205 + 0.012 * Math.max(0, w - 1.1)) : y;
}

const ROOMS = 8, EMPTY = 7; // bakery, café, hairdresser, grocer, florist, clothes, books, a shop to let
const WALL = 0, MIDDLE = 1, LOW = 2, HIGH = 3, PANES = 4;

/** The ground floor of one wall of a house with shops. wall: where its quads
 * go; fr: the pieces (Fronts, on this wall) or null; y: the lowest ground
 * around the house; tint: the colour of its render. */
export function shopFronts(wall, fr, { ax, az, bx, bz, nrm, len, nb, y, cx, cz, field, tint, plaster, seed, open }) {
  // in full for the walls that look at the road; the main pieces for those along
  // the side streets, none for those at the back
  if (fr) {
    const mx = (ax + bx) / 2 + cx, mz = (az + bz) / 2 + cz;
    field.height(mx, mz, INFO);
    const d = INFO.d;
    field.height(mx + nrm[0] * 3, mz + nrm[2] * 3, INFO);
    const to = d - INFO.d;
    if (!(to > -1.5)) fr = null;
    else if (!fr.lite && !(to > 1.2)) {
      fr.lite = true;
      shopWall(wall, fr, { ax, az, bx, bz, nrm, len, nb, y, cx, cz, field, tint, plaster, seed, open });
      fr.lite = false;
      return;
    }
  }
  shopWall(wall, fr, { ax, az, bx, bz, nrm, len, nb, y, cx, cz, field, tint, plaster, seed, open });
}
const INFO = {};

function shopWall(wall, fr, { ax, az, bx, bz, nrm, len, nb, y, cx, cz, field, tint, plaster, seed, open }) {
  const own = ownRandom(seed), dx = (bx - ax) / len, dz = (bz - az) / len, info = {}, render = plaster ? 128 : 0;
  const street = (t) => streetAt(field, ax + dx * t + cx + nrm[0] * 0.35, az + dz * t + cz + nrm[2] * 0.35, info) - y;
  const quad = (t0, t1, is, what, foot) => {
    const cur = [is, what, foot, t1 - t0];
    if (Array.isArray(wall.cur[0])) wall.cur[0] = cur;
    else wall.cur = cur;
    const x0 = ax + dx * t0, z0 = az + dz * t0, x1 = ax + dx * t1, z1 = az + dz * t1, w = t1 - t0;
    wall.quad([x0, y - 0.4, z0], [x1, y - 0.4, z1], [x1, y + H, z1], [x0, y + H, z0], nrm, [0, -0.4], [w, -0.4], [w, H], [0, H], tint, tint);
  };
  const w = len / Math.max(nb, 1);
  if (nb < 1 || w < 1.75 || !open) return quad(0, len, WALL + render, own(), Math.max(0, street(len / 2)));
  // how high the street stands in front of each bay: is there room for a door (2),
  // for a window (1), for neither (0)?
  const foot = [];
  for (let c = 0; c < nb; c++) foot.push(Math.max(-0.3, Math.max(...[0.12, 0.5, 0.88].map((q) => street((c + q) * w))) + 0.015));
  const fits = foot.map((f) => (f > 1.35 ? 0 : f > 0.75 ? 1 : 2));
  let last = -1, was = -1;
  for (let c = 0; c < nb; ) {
    if (!fits[c]) {
      quad(c * w, (c + 1) * w, WALL + render, own(), foot[c]);
      c++;
      continue;
    }
    // one shop: a bay or two, one of them with its door, and up to three more up the street
    const want = own() < 0.4 ? 2 : 1, pick = (N, no) => { const k = Math.floor(own() * N) % N; return k === no ? (k + 1 + Math.floor(own() * (N - 1))) % N : k; };
    let up = 0, low = 0, n = 0;
    while (up < 3 && fits[c + up] === 1) up++;
    while (low < want && fits[c + up + low] === 2) low++;
    for (n = up + low; low && n < low + 3 && fits[c + n] === 1; ) n++;
    const room = (last = pick(ROOMS, last)), paint = (was = pick(PAINTS.length, was)), to = room === EMPTY, lamps = !to && own() < 0.78, awn = !to && own() < 0.4, sold = own(), r = own(), stripes = own() < 0.45, cloth = AWNINGS[Math.floor(own() * AWNINGS.length)], mirror = own() < 0.5 ? 1 : 0;
    // (no canvas over a low door)
    const door = low ? up + (low > 1 && r >= 0.5 ? 1 : 0) : -1, canvas = !!fr && awn && Math.max(...foot.slice(c, c + n)) < 0.3;
    for (let k = 0; k < n; k++) {
      const t0 = (c + k) * w, f = foot[c + k], inLow = k > 0, inHigh = k + 1 < n;
      const lay = k !== door ? PANES : n > 1 ? (k ? LOW : HIGH) : w > 2.8 && r < 0.45 ? MIDDLE : r < 0.72 ? LOW : HIGH;
      quad(t0, t0 + w, lay + (canvas ? 8 : 0) + (inLow ? 16 : 0) + (inHigh ? 32 : 0) + (lamps ? 64 : 0) + render + (((mirror + k) & 1) ? 256 : 0), paint * 8 + room + 0.02 + 0.96 * r, f);
      if (fr) front(fr, t0, w, y, f, { lay, paint, inLow, inHigh, canvas, cloth, stripes, own });
    }
    if (fr && !fr.lite && !to && sold < 0.3 && foot[c] < 0.5) {
      fr.under = null;
      fr.sign(c * w + 0.05, y + 2.3 + Math.max(0, foot[c]) * 0.4, own, room);
    }
    c += n;
  }
}

// One bay in volume (t0: where it starts along the wall; f: its foot, y: what it is measured from)
function front(fr, t0, w, y, f, { lay, paint, inLow, inHigh, canvas, cloth, stripes, own }) {
  const lite = fr.lite, col = PAINTS[paint], dark = shade(col, 0.8), low = Math.min(f, 0) - 0.34;
  const e0 = inLow ? INNER : POST, e1 = inHigh ? INNER : POST, sides = (inLow ? '' : 'l') + (inHigh ? '' : 'r');
  const b = (x0, x1, o0, o1, y0, y1, c, faces, ao = null, kind = PAINT) => fr.box(t0 + x0, t0 + x1, o0, o1, y + y0, y + y1, c, kind, faces, ao);
  const relief = (x0, x1, o, y0, y1) => fr.panel(t0 + x0, t0 + x1, o, y + y0, y + y1, col, PAINT);
  // ---- the cornice and the board under it
  fr.under = null;
  b(0, w, 0, 0.32, CORNICE - 0.06, CORNICE, col, 'ft' + sides);
  fr.slope(t0, t0 + w, 0.15, y + FASCIA - 0.03, 0.32, y + CORNICE - 0.06, col, PAINT, sides, [0.75, 0.75, 1, 1]);
  fr.under = { o: 0.32, y: y + FASCIA + 0.06 };
  b(0, w, 0, 0.15, TOP, FASCIA, col, 'fb' + sides, [1, 1, 0.72, 0.72]);
  if (!lite) {
    fr.small(true);
    relief(inLow ? 0 : 0.14, inHigh ? w : w - 0.14, 0.15, TOP + 0.07, FASCIA - 0.1);
    fr.small(false);
  }
  // ---- the canvas
  fr.under = { o: 0.16, y: y + TOP };
  if (canvas) {
    fr.under = null;
    fr.under = fr.awning(t0 + (inLow ? 0 : 0.06), t0 + w - (inHigh ? 0 : 0.06), y + 2.82, cloth, stripes, own);
  }
  // ---- the posts, on their feet
  const post = (x0, x1, inner) => {
    if (inner) return b(x0, x1, 0, 0.1, low, TOP, dark, 'flr', [0.65, 0.65, 0.85, 0.85]);
    b(x0, x1, 0, 0.125, low, TOP, col, 'flr', [0.7, 0.7, 0.85, 0.85]);
    if (lite) return;
    fr.small(true);
    b(x0, x1, 0, 0.15, low, f + 0.24, col, 'flrt', [0.6, 0.6, 1, 1]);
    b(x0, x1, 0, 0.155, TOP - 0.16, TOP - 0.06, col, 'flrtb');
    fr.small(false);
  };
  post(0, e0, inLow);
  post(w - e1, w, inHigh);
  // ---- the door and the panes beside it
  const d0 = lay === MIDDLE ? 0.5 * w - 0.5 : lay === LOW ? e0 : lay === HIGH ? w - e1 - DOOR : -9, d1 = d0 + DOOR, yd = Math.max(2.18, f + 1.98), part = [];
  if (lay === PANES) part.push([e0, w - e1]);
  else {
    if (d0 - e0 > 0.2) part.push([e0, d0]);
    if (w - e1 - d1 > 0.2) part.push([d1, w - e1]);
  }
  for (const [p0, p1] of part) {
    const wide = p1 - p0 > 1.7, m = (p0 + p1) / 2;
    b(p0, p1, 0, 0.09, low, f + 0.46, col, 'f', [0.62, 0.62, 0.95, 0.95]);
    b(p0, p1, 0, 0.13, f + 0.46, f + 0.52, col, 'ft');
    if (lite) continue;
    fr.small(true);
    if (wide) {
      relief(p0 + 0.07, m - 0.04, 0.09, f + 0.09, f + 0.4);
      relief(m + 0.04, p1 - 0.07, 0.09, f + 0.09, f + 0.4);
      b(m - 0.025, m + 0.025, 0, 0.06, f + 0.52, TOP, dark, 'flr');
    } else relief(p0 + 0.07, p1 - 0.07, 0.09, f + 0.09, f + 0.4);
    b(p0, p0 + 0.055, 0, 0.055, f + 0.52, TOP, dark, 'fr');
    b(p1 - 0.055, p1, 0, 0.055, f + 0.52, TOP, dark, 'fl');
    b(p0 + 0.055, p1 - 0.055, 0, 0.055, f + 0.52, f + 0.575, dark, 'ft');
    b(p0 + 0.055, p1 - 0.055, 0, 0.055, TOP - 0.055, TOP, dark, 'fb');
    if (yd < 2.4) b(p0 + 0.055, p1 - 0.055, 0, 0.05, yd - 0.025, yd + 0.025, dark, 'ftb');
    fr.small(false);
  }
  if (d0 < 0) return;
  const s = f + 0.1;
  b(d0 - 0.03, d1 + 0.03, 0, 0.4, low, s, STEP, 'flrt', null, CONCRETE);
  b(d0 + 0.07, d1 - 0.07, 0, 0.04, s, f + 0.6, col, 'ft', [0.7, 0.7, 1, 1]);
  if (lite) return;
  fr.small(true);
  for (const [x0, x1, q] of [[d0, d0 + 0.07, 'fr'], [d1 - 0.07, d1, 'fl']]) b(x0, x1, 0, 0.1, low, TOP, col, q, [0.65, 0.65, 0.85, 0.85]);
  b(d0 + 0.07, d0 + 0.135, 0, 0.04, f + 0.6, yd - 0.02, col, 'fr');
  b(d1 - 0.135, d1 - 0.07, 0, 0.04, f + 0.6, yd - 0.02, col, 'fl');
  b(d0 + 0.135, d1 - 0.135, 0, 0.04, yd - 0.14, yd - 0.02, col, 'fb');
  b(d0 + 0.07, d1 - 0.07, 0, 0.085, yd - 0.02, yd + 0.05, dark, 'ftb');
  relief(d0 + 0.15, d1 - 0.15, 0.04, s + 0.08, f + 0.54);
  const h = lay === LOW ? d1 - 0.12 : d0 + 0.095;
  b(h, h + 0.025, 0.05, 0.09, f + 0.95, f + 1.35, BRASS, 'flr', null, IRON);
  fr.small(false);
}
