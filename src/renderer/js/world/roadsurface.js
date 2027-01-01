// The one surface of all the roads: the route, those that branch off, the
// rings of the roundabouts. The asphalt is laid in the coordinates of the
// world over the whole shape of the roads, whose edge is one distance (e:
// metres to the edge of all the asphalt together, below 0 inside): no seam
// where two roads meet. Then comes the wear of each road, in its own frame
// (wheel paths, joints, cracks, mended places), and last what is painted on
// it, measured from the edge and from the axis: exact at any distance.
import { seasoned } from './season.js';
import * as THREE from 'three';
import { withCloudShadow } from './weather.js';
import { CAPTURE } from './ground.js';
import { roadPhotoUniforms } from './photomats.js';

export const WEAR_LEN = 52; // metres of road in the picture of the wear
export const ROAD_CYCLE = 832; // (everything comes back after 16 of them)
// what is left of the asphalt far away: its mean colour (linear)
export const ASPHALT = [0.109, 0.108, 0.1035];
const v3 = (c) => `vec3(${c.map((x) => x.toFixed(4)).join(', ')})`;

// Every size of detail must be there at some distance: the photograph near
// the eye, the same four times larger further on, then the wear.
export const GRAIN = `
  // (a picture loses its contrast as it gets smaller: some of it is given
  // back, and larger stones take over; only a little of them, or the road is
  // a snow of grey dots ten metres away)
  float grain = max(1.0 + (g1.r * 3.0 - 1.0) * (0.72 + 0.36 * smoothstep(0.006, 0.02, foot)) + (g2.r * 3.0 - 1.0) * (0.2 * smoothstep(0.004, 0.016, foot) + 0.14 * smoothstep(0.016, 0.07, foot) + 0.12 * smoothstep(0.07, 0.3, foot)), 0.12)
    + 0.9 * smoothstep(0.6, 0.88, g2.r); // (white stones, here and there)`;
// Where grass meets a stone it is never a line: soil and grass come over it in
// tongues, metres long and a hand wide, first in its hollows. lap: metres
// inside of the tongue; low: 0..1, how deep the stone is there; f: metres of a
// pixel; tone, soft: 0..1, small and large patches; p: metres on the ground.
export const LAPS = `
float lpHash(vec2 k) { return fract(sin(dot(mod(k, 509.0), vec2(12.9898, 78.233))) * 43758.5453); }
float lpOver(float lap, float low, float f) { return smoothstep(-0.012 - 0.5 * f, 0.03 + 0.5 * f, lap + (low - 0.5) * 0.06); }
vec3 lpMatter(float lap, float tone, float soft) {
  return mix(vec3(0.1, 0.086, 0.058) * (0.45 + 1.1 * tone), mix(vec3(0.076, 0.085, 0.042), vec3(0.112, 0.103, 0.058), smoothstep(0.35, 0.7, soft)) * (0.45 + 1.7 * tone), 0.8 * smoothstep(0.03, 0.22, lap + 0.12 * (soft - 0.5)));
}
// (seen from above, for the plants: how many, how tall; not from far)
float lpPlants(float lap, float over, float tall, float f) { return over > 0.5 && f < 0.2 ? floor(24.0 * smoothstep(0.02, 0.09, lap) + 0.5) + 0.98 * clamp(tall, 0.0, 1.0) : 0.0; }
// dead leaves, a few of them; most: 0..1
vec3 lpLeaves(vec3 c, vec2 p, float most, float f) {
  if (most < 0.03) return c;
  vec2 q = p / 0.19, k = floor(q);
  float h = lpHash(k), on = step(h, 0.3 * most) * (1.0 - smoothstep(0.03, 0.07, f));
  if (on <= 0.0) return c;
  float a = 6.2832 * lpHash(k + 17.0), g = lpHash(k + 41.0);
  vec2 d = q - k - 0.3 - 0.4 * vec2(lpHash(k + 5.0), lpHash(k + 29.0));
  d = vec2(d.x * cos(a) + d.y * sin(a), d.y * cos(a) - d.x * sin(a));
  float r = length(d * vec2(1.0, 1.7 + 0.8 * g)) + 0.03 * sin(9.0 * atan(d.y, d.x));
  return mix(c, mix(vec3(0.08, 0.058, 0.032), vec3(0.165, 0.13, 0.055), g) * (0.75 + 1.6 * abs(d.y)), on * (1.0 - smoothstep(0.17, 0.17 + 0.05 + 3.0 * f, r)));
}
`;
const HEAD = `
${LAPS}
uniform sampler2D uPhPack; // on the ground: asphalt, gravel, cracks, soft patches
uniform sampler2D uWear; // along a road: cracks, tone, paint that is left
uniform float uCapture;
float rsBare; // how much of the asphalt is seen, 0..1
const float CALM = 0.74; // how much of the contrast of the photographs is kept
float rsHash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
// how much of a pixel (f metres wide) a stripe covers: d metres from its
// middle, h its half width
float rsStripe(float d, float h, float f) { return clamp((min(d + 0.5 * f, h) - max(d - 0.5 * f, -h)) / f, 0.0, 1.0); }
// the same for dashes of a metres every p metres
float rsDash(float s, float a, float p, float f) {
  float l = s - 0.5 * f, r = s + 0.5 * f;
  return clamp(((floor(r / p) * a + min(mod(r, p), a)) - (floor(l / p) * a + min(mod(l, p), a))) / f, 0.0, 1.0);
}
// The wear along the route (q: across and along, in pictures). Each length of
// 52 m takes the picture from another place, on one side or on the other: no
// crack comes back at a regular pace. One gives way to the next over 4 m.
vec4 rsPiece(float k) {
  float m = mod(k, 16.0);
  return vec4(rsHash(m + 61.0) < 0.5 ? -1.0 : 1.0, 1.0, 0.5, rsHash(m + 71.0));
}
vec4 rsWear(vec2 q) {
  vec2 dx = dFdx(q), dy = dFdy(q);
  float k = floor(q.y), t = q.y - k;
  vec4 a = rsPiece(k), w = texture2D(uWear, q * a.xy + a.zw);
  // (where two lengths meet, the card would take the picture for one far away
  // and blur it: its slopes are given there. Not everywhere, it costs more)
  if (min(t, 1.0 - t) < 2.0 * (abs(dx.y) + abs(dy.y))) w = textureGrad(uWear, q * a.xy + a.zw, dx * a.xy, dy * a.xy);
  if (t < 1.0 / 13.0) {
    t *= 13.0;
    a = rsPiece(k - 1.0);
    w = mix(textureGrad(uWear, q * a.xy + a.zw, dx * a.xy, dy * a.xy), w, t * t * (3.0 - 2.0 * t));
  }
  return w;
}
`;

// The surface: from p (metres on the ground), e, lat (-1..1 from one edge of
// the road to the other), hw (its half width), al (metres along it), own (how
// much this frame counts: 0 where roads meet), rim (metres to its own edge: the
// edge line goes on straight and stops, it does not turn into the other road),
// lines (0..1: edge lines),
// axis (0..1: lines between the lanes), lanes (less one), town.
const BODY = `
  vec2 pf = fwidth(p);
  float foot = max(max(pf.x, pf.y), 1e-4), fe = max(fwidth(e), 0.004), fl = max(FOOT_ALONG, 0.02);
  // (its grain, finer than a pixel of a small picture, is laid at the very end,
  // at the size of the screen: see VIEW in pipeline.js. Here, what is left of it)
  vec4 g1 = texture(uPhPack, p / 3.125, uFine.w > 1.5 ? 0.0 : uFine.y), g2 = texture2D(uPhPack, vec2(0.6 * p.x - 0.8 * p.y, 0.8 * p.x + 0.6 * p.y) / 12.5);
  vec4 wr = WEAR_READ;
  // ---- its edge: eaten here, with a tongue left there; grit beyond (in a
  // village it is held by a row of stones, flush with it)
  float held = smoothstep(0.2, 0.42, town), rag = (g1.a - 0.5) * 0.5 + (g2.a - 0.5) * 0.55, er = e + (rag + 0.03) * (1.0 - held), stone = g1.g * 3.0;
  if (er > mix(0.16 * (stone - 0.8), 0.22, held)) discard;
  // ---- the asphalt
  ${GRAIN}
  // (where roads meet: the wheels turn along the edges, whatever the road; wide
  // streaks and thin ones)
  float turn = 1.0;
  if (own < 0.99) {
    float k = e / 0.31, b = floor(k), marks = mix(rsHash(b), rsHash(b + 1.0), smoothstep(0.0, 1.0, k - b)) * 0.2 - 0.06;
    marks -= 0.17 * exp(-3.2 * (e + 1.5) * (e + 1.5)) + 0.15 * exp(-4.0 * (e + 3.05) * (e + 3.05));
    k = e / 0.075;
    b = floor(k);
    marks += (mix(rsHash(b + 7.0), rsHash(b + 8.0), k - b) - 0.5) * 0.5 * g1.a * (1.0 - smoothstep(0.02, 0.08, fe));
    turn = (1.0 + (g2.a - 0.5) * 0.34 + (g1.a - 0.5) * 0.1) * (1.0 + marks * (0.75 + 0.6 * g2.a));
  }
  float tone = mix(turn, pow(wr.g * 2.0, 1.05) * (1.0 + (g2.a - 0.5) * 0.2), own);
  // mended places: a rectangle whose joint is sealed (of the same tone: a darker
  // one, cut straight across the lane, was taken for the edge of a shadow)
  float seam = 0.0;
  {
    float cell = floor(al / 26.0), n = mod(cell, 32.0), h1 = rsHash(n + 3.0), h2 = rsHash(n + 37.0), h3 = rsHash(n + 71.0);
    float half1 = 0.9 + 3.6 * h2 * h2, wide = hw * (h3 < 0.45 ? 0.46 : 0.24 + 0.12 * h2);
    vec2 q = vec2(abs(al - (cell + 0.5) * 26.0 + (h3 - 0.5) * 12.0) - half1, abs(lat * hw - (h1 < 0.28 ? -1.0 : 1.0) * (hw * 0.5 + (h3 < 0.45 ? 0.0 : 0.5 * (h2 - 0.4)))) - wide);
    // (cut by hand, its border crumbles: the stones of one in the other)
    float r = max(q.x, q.y) + (g1.a - 0.5) * 0.12 + (g2.a - 0.5) * 0.1, on = own * step(h1, 0.56);
    float fr = max(foot, 0.012);
    seam = on * rsStripe(r, 0.007, fr) * 0.5 * smoothstep(0.42, 0.62, g1.a);
  }
  // (the tar of a filled crack is smooth)
  grain = mix(1.0, grain, mix(1.0, 0.3 + 0.7 * smoothstep(0.42, 0.66, tone), own));
  // (a calm surface: less contrast than the photographs have; the paint is worn
  // where the stones really stand out)
  float raw = grain;
  grain = 1.0 + (grain - 1.0) * CALM;
  tone = 1.0 + (tone - 1.0) * CALM;
  vec3 c = ${v3(ASPHALT)} * tone * grain;
  // the stones of the coat are a little warmer than the tar between them
  c *= mix(vec3(0.95, 0.99, 1.06), vec3(1.035, 1.0, 0.94), clamp(grain * 0.8 - 0.3, 0.0, 1.0));
  // cracks: thin, few, never black (the middle of the line only: its soft
  // border would make it as wide as a finger)
  float crack = mix(smoothstep(0.4, 1.0, g2.b) * smoothstep(0.52, 0.66, g1.a), smoothstep(0.5, 1.0, wr.r) * smoothstep(0.5, 0.64, g2.a), own) * 0.5;
  c *= 1.0 - 0.62 * clamp(max(crack, seam), 0.0, 1.0);
  // an iron cover in a street, here and there, set in its ring
  if (town > 0.5) {
    float cell = mod(floor(al / 26.0), 32.0), h = rsHash(cell + 41.0), fr = max(foot, 0.006), on = own * step(rsHash(cell + 83.0), 0.7 * town);
    vec2 q = vec2(al - (floor(al / 26.0) + 0.3 + 0.4 * h) * 26.0, lat * hw - (h < 0.5 ? -1.05 : 0.9)), k = abs(fract(q / 0.055) - 0.5);
    float r = length(q), top = mix(0.55, smoothstep(0.42, 0.3, max(k.x, k.y)), 1.0 - smoothstep(0.012, 0.03, fr));
    c = mix(c, vec3(0.15, 0.146, 0.135) * (0.5 + 0.5 * grain), on * rsStripe(r - 0.36, 0.06, fr));
    c = mix(c, vec3(0.07, 0.064, 0.057) * (0.55 + 0.75 * top) * (0.7 + 0.6 * g2.a), on * (1.0 - smoothstep(-0.5 * fr, 0.5 * fr, r - 0.305)));
    c *= 1.0 - 0.6 * on * rsStripe(r - 0.305, 0.006, fr);
  }
  // ---- its borders: sand brought by the rain, and loose stones: a few, then
  // more and more towards the edge
  float dirt = smoothstep(mix(-0.7, -0.62, held), mix(0.0, -0.1, held), er + ((g2.a - 0.5) * 1.1 + (g1.a - 0.5) * 0.5) * (1.0 - 0.5 * held));
  c = mix(c, mix(vec3(0.146, 0.13, 0.103), vec3(0.112, 0.099, 0.078), held) * (0.45 + 0.55 * stone), dirt * mix(0.55, 0.66, held));
  c = mix(c, vec3(0.2, 0.184, 0.153) * clamp(stone * 0.9, 0.4, 1.9), 0.9 * (1.0 - held) * step(0.004, dirt) * smoothstep(0.0, 0.3, stone - mix(2.4, 0.72, dirt)));
  // the row of stones: a foot wide each, their joints dark
  {
    float row = held * (1.0 - smoothstep(-0.5 * fe, 0.5 * fe, -er)), st = own * rsStripe(abs(fract(al * 2.0) - 0.5) * 0.5 - 0.25, 0.008, max(fl, 0.004));
    c = mix(c, vec3(0.186, 0.18, 0.166) * (0.5 + 0.5 * stone) * (0.72 + 0.4 * rsHash(mod(floor(al * 2.0), 97.0))) * (0.62 + 0.76 * g2.a) * (1.0 - 0.6 * st), row);
    c *= 1.0 - 0.5 * held * rsStripe(er, 0.007, fe);
  }
  // (its far side under the soil and the grass; less of it in a town)
  float lap = er - 0.185 + (g1.a - 0.5) * 0.16, over = 0.0;
  if (held > 0.0 && er > -0.95) {
    float wild = 1.0 - 0.6 * smoothstep(0.55, 0.9, town);
    lap = max(lap, er - 0.105 - 0.09 * (1.0 - wild) + ((g2.a - 0.5) * 0.66 + (g1.a - 0.5) * 0.32) * wild);
    // (out of the town it goes further, and what lies there is not painted on the stones: it is the ground of the place
    // itself, its grass or its gravel, that is seen beside a broken edge. Never as far as the edge of SIDE in terrain.js)
    float bite = soft * held * smoothstep(0.5, 1.0, wild) * smoothstep(-0.4, -0.26, er), far = er - 0.05 + (g2.a - 0.5) * 1.15 + (g1.a - 0.5) * 0.5;
    if (far - 1.2 * (1.0 - bite) + (0.5 - clamp(g1.r, 0.0, 1.0)) * 0.05 > 0.06) discard;
    lap = mix(lap, max(lap, far), bite);
    over = held * smoothstep(-0.04, 0.0, er) * lpOver(lap, 1.0 - clamp(g1.r, 0.0, 1.0), fe);
    c = lpLeaves(c, p, held * smoothstep(-0.55, -0.02, lap) * smoothstep(0.4, 0.62, g2.a), foot);
    c = mix(c, lpMatter(lap, g1.g, g1.a), over);
  }
  // ---- what is painted on it, worn
  float paint = 0.0;
  if (own > 0.02) {
    float left = smoothstep(0.3, 0.58, wr.b + (g1.a - 0.5) * 0.7 - (raw - 1.0) * 0.14);
    paint = lines * rsStripe(rim + 0.27, 0.07, fe) * rsDash(al, 3.0, 6.5, fl);
    // (two lanes: dashes in the middle; three: on both sides of the one in the
    // middle; four: two lines in the middle that go on, dashes on both sides)
    float mid = lat * hw, dash = rsDash(al + 1.5, 3.0, 13.0, fl);
    if (lanes > 1.5) mid = abs(mid) - hw * (lanes > 2.5 ? 0.5 : 0.3333);
    paint = max(paint, axis * step(0.5, lanes) * rsStripe(mid, 0.055, fe) * dash);
    if (lanes > 2.5) paint = max(paint, axis * rsStripe(abs(lat * hw) - 0.12, 0.055, fe));
    paint *= smoothstep(0.75, 0.99, own) * left;
  }
  MARK
  rsBare = (1.0 - over) * (1.0 - 0.9 * paint) * (1.0 - 0.8 * dirt);
  c = mix(c, vec3(0.56, 0.555, 0.52) * (0.74 + 0.16 * tone + 0.1 * grain), paint * 0.93);
  // (at a grazing angle one sees the tops of the stones and the sky in them)
  float gz = 1.0 - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0);
  diffuseColor.rgb = c * (1.0 + 0.2 * gz * gz * gz * gz * gz);
  if (uCapture > 0.5) { gl_FragColor = vec4(diffuseColor.rgb, lpPlants(lap, over, 0.1 + 0.4 * g1.a, foot)); return; }
`;

function surface(m, key, { vert, vertHead, fragHead, frame, wear, foot, uniforms, mark = '' }) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, roadPhotoUniforms(), { uCapture: CAPTURE }, uniforms);
    sh.vertexShader = vertHead + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vert);
    sh.fragmentShader = fragHead + HEAD + sh.fragmentShader.replace('#include <map_fragment>', `{\n${frame}\n${BODY.replace('WEAR_READ', wear).replace('FOOT_ALONG', foot).replace('MARK', mark)}\n}`);
    // (seven degrees)
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\nif (uFine.w > 1.5) gl_FragColor.a = fineTell(0, int(7.0 * rsBare + 0.5), gl_FragColor.a);');
  };
  m.customProgramCacheKey = () => key;
  return seasoned(withCloudShadow(m, key), 'road');
}

// The ribbon of the route. aRoad: metres to the edge of all the asphalt,
// metres from the middle (right: more than 0), metres along, town 0..1;
// aGround: where it lies on the ground (metres, from a corner of 250 m), how much
// wider than usual it is on each side (m), its lanes less one (1 when not given),
// and a quarter where there is ground under its edge (not on a bridge).
// (the same surface with a dotted line painted on it, where one gives way:
// town 2, across the line and along it instead of the road; 3: the line of a stop
// sign, whole; 4: the one of a traffic light, thin dashes)
export function routeMaterial(half) {
  const H = half.toFixed(3);
  return surface(new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'road-a', {
    vertHead: 'attribute vec4 aRoad;\nattribute vec4 aGround;\nvarying vec4 vRoad;\nvarying vec4 vGround;\n',
    vert: 'vRoad = aRoad;\nvGround = aGround;',
    fragHead: 'varying vec4 vRoad;\nvarying vec4 vGround;\n',
    // (its own frame counts where its own edge is the edge of everything)
    frame: `  vec2 p = vGround.xy;
  float line = step(1.5, vRoad.w), e = vRoad.x, hw = ${H} + vGround.z, lanes = floor(vGround.w + 0.5), rim = abs(vRoad.y) - hw, lat = vRoad.y / hw, al = vRoad.z, town = min(vRoad.w, 1.0), soft = clamp(4.0 * fract(vGround.w + 0.5) - 2.0, 0.0, 1.0);
  float own = (1.0 - line) * (1.0 - smoothstep(0.12, 0.9, rim - e)), lines = 1.0 - smoothstep(0.15, 0.4, town), axis = 1.0;
  // (the wheels: in the middle of each lane)
  float across = lanes > 1.5 ? lat * (lanes + 1.0) * 0.25 + (lanes < 2.5 ? 0.25 : 0.0) : vRoad.y / 6.5;`,
    wear: `rsWear(vec2(across, al / ${WEAR_LEN.toFixed(1)}))`,
    foot: 'fwidth(al)',
    mark: 'paint = max(paint, line * rsStripe(vRoad.y, vRoad.w > 3.5 ? 0.075 : 0.25, max(fwidth(vRoad.y), 0.004)) * (abs(vRoad.w - 3.0) < 0.5 ? 1.0 : rsDash(al, 0.5, 1.0, fl)) * smoothstep(0.3, 0.42, g2.a * 0.5 + g1.a * 0.4 + 0.02) * clamp(1.5 - 0.5 * grain, 0.4, 1.0));',
    uniforms: {},
  });
}

// The other roads, on the triangles of a tile's ground (see sideroads.js).
// f: { tex, uv, C, town }
export function wayMaterial(f) {
  return surface(new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 'road-b', {
    // (where it is on the tile: from its place, right even past its edge)
    vertHead: 'varying vec2 vTile;\nvarying vec2 vGround;\n',
    vert: 'vGround = position.xz + 125.0;\nvTile = vGround / 250.0;',
    fragHead: 'varying vec2 vTile;\nvarying vec2 vGround;\nuniform sampler2D uRoads;\nuniform sampler2D uRoadUV;\nuniform float uRoadsC;\n',
    frame: `  vec2 p = vGround, rtc = (vTile * (uRoadsC - 1.0) + 0.5) / uRoadsC;
  vec4 rd = texture2D(uRoads, rtc);
  float e = rd.r * 8.0 - 4.0, rim = e, town = rd.b, soft = 1.0;
  if (e > 0.75) discard;
  vec4 rc = texture2D(uRoadUV, rtc);
  // along: two phases, one of them always far from its wrap
  float lat = (rc.b * 2.0 - 1.0) * 1.2, near = step(0.2, rc.r) * step(rc.r, 0.8);
  vec2 ax = mix(vec2(dFdx(rc.g), dFdy(rc.g)), vec2(dFdx(rc.r), dFdy(rc.r)), near);
  float al = mix(fract(rc.g + 0.5), rc.r, near) * ${WEAR_LEN.toFixed(1)}, hw = clamp(-e / max(1.0 - abs(lat), 0.12), 1.0, 7.0);
  // (how many lanes: in what the picture says of the islands, see LANES)
  float lanes = rd.a > 0.96 ? 1.0 : rd.a > 0.88 ? 0.0 : rd.a > 0.78 ? 2.0 : 3.0;
  // (the picture goes no further than 4 m from the edge)
  if (lanes > 1.5) hw = max(hw, lanes > 2.5 ? 5.8 : 4.6);
  else hw = min(hw, 5.0);
  // (how much its own frame counts, on one side or the other of a half: with
  // lines or without)
  float own = smoothstep(0.1, 0.9, abs(rc.a - 0.5) * 2.0), marked = step(0.5, rc.a), lines = marked * (1.0 - smoothstep(0.15, 0.4, town)), axis = marked * step(1.2, -e + abs(lat) * hw);`,
    wear: `textureGrad(uWear, vec2(lat * 0.4923 + 0.5, al / ${WEAR_LEN.toFixed(1)}), vec2(dFdx(lat) * 0.4923, ax.x), vec2(dFdy(lat) * 0.4923, ax.y))`,
    foot: `(abs(ax.x) + abs(ax.y)) * ${WEAR_LEN.toFixed(1)}`,
    uniforms: { uRoads: { value: f.tex }, uRoadUV: { value: f.uv }, uRoadsC: { value: f.C || 1 } },
  });
}
