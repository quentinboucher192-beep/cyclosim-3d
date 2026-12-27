// Behind the panes, and on them. Rooms drawn in Blender (nobody in them, no
// word) are laid on the walls, the floor and the ceiling of a box that the ray
// of the eye enters through the pane: they keep their depth from any angle.
// Just behind the glass, on a plane of its own, what hangs or stands there:
// curtains, blinds, plants, the display of a shop. In front of all that, what
// the glass mirrors: the houses across the street, the road, the sky.
// One picture holds everything (assets/materials/rooms/rooms.webp, 2048 x 2048,
// from its top): 8 shops (512 x 448), their displays (512 x 224), 8 rooms of
// houses (256 x 256), 16 dressings of a window (256 x 224). In the rooms the
// alpha is the light of the lamps (its square root), elsewhere how much of the
// view is hidden.
import { DAY_GLSL, SUN_E, SUN_COLOR, SKY_E } from './light.js';
import { roomsTex } from './photomats.js';

const v3 = (r, g, b) => `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
const SUN_C = v3(SUN_COLOR.r * SUN_E, SUN_COLOR.g * SUN_E, SUN_COLOR.b * SUN_E);

export const glassUniforms = (row) => ({ uRooms: { value: roomsTex() }, uRow: { value: row } });

export const GLASS_HEAD = `${DAY_GLSL}
uniform sampler2D uRooms;
uniform sampler2D uRow; // the houses across the street
float gHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0)), f.x), f.y);
}
// one picture of the sheet (at, size: texels from the top left); q: across, up
vec4 gPic(vec2 at, vec2 size, vec2 q, float lod) {
  lod = clamp(lod + uFine.y, 0.0, 5.0);
  vec2 m = min(vec2(0.5 * exp2(ceil(lod))), size * 0.5), t = at + clamp(vec2(q.x, 1.0 - q.y) * size, m, size - m);
  return textureLod(uRooms, vec2(t.x, 2048.0 - t.y) / 2048.0, lod);
}
// a room: o, r: where the ray enters it and its direction (across, up, in),
// B: its size, C: the eye the picture was drawn from (across, up, in front);
// foot: metres on its walls that a pixel covers a metre from the eye, eye: how far the pane is
vec4 gRoom(vec2 at, vec2 size, vec3 o, vec3 r, vec3 B, vec3 C, float eye, float foot, out vec3 h) {
  vec3 a = max(abs(r), vec3(1e-3)), t = abs(vec3(r.x < 0.0 ? 0.0 : B.x, r.y < 0.0 ? 0.0 : B.y, B.z) - o) / a;
  float d = min(t.x, min(t.y, t.z)), c = d == t.z ? a.z : d == t.x ? a.x : a.y;
  h = o + r * d;
  float s = C.z / (C.z + h.z);
  return gPic(at, size, (C.xy + (h.xy - C.xy) * s) / B.xy, log2(max((eye + d) * foot / max(c, 0.4) * s * size.x / B.x, 1.0)));
}
// its light: the street comes in, or not much of it; the lamps, when they are on
vec3 gLight(vec4 p, float day, float lamps) {
  float l = dot(p.rgb, vec3(0.2126, 0.7152, 0.0722));
  return p.rgb * (day * dyAllK.rgb + vec3(0.3, 0.215, 0.13) * dySunC.w * step(0.01, lamps)) + mix(vec3(1.0), p.rgb / max(l, 1e-3), smoothstep(0.0, 0.03, l) * 0.75) * vec3(1.0, 0.86, 0.68) * (p.a * p.a * lamps);
}
// two sheets of glass: from in front a seventh of the light comes back, half
// of it when they are seen at 15 degrees
float gBack(float c) {
  float r = 1.0 - clamp(c, 0.0, 1.0), r2 = r * r, one = 0.04 + 0.96 * r2 * r2 * r;
  return 4.0 * one / (1.0 + 3.0 * one);
}
// What a pane mirrors. p: metres along the wall and above the street; R: the
// ray it sends back; N, T: the way the wall faces, and runs; of: its building;
// town: 1 where a house stands opposite, 0: grass, trees, then the sky
vec3 gMirror(vec2 p, vec3 R, vec3 N, vec3 T, float eye, float foot, float of, float town) {
  vec3 sunC = ${SUN_C} * dySunK.rgb;
  float over = 8.5 + 3.0 * gHash(vec2(of * 91.0, 4.0)) + 10.0 * (1.0 - town); // (across the street, m)
  float rz = max(dot(R, N), 0.03), t = over / rz, y = p.y + R.y * t, sh = dot(N, SUN_AT) / SUN_AT.y;
  if (y < 0.0) {
    // the pavement and the road, in the shadow of the houses
    float z = rz * p.y / max(-R.y, 1e-3), lit = sh < 0.0 ? smoothstep(-0.3, 0.3, z + 7.0 * sh) : smoothstep(-0.3, 0.3, over - z - 7.0 * sh * town);
    return mix(vec3(0.075, 0.09, 0.04), mix(vec3(0.24, 0.23, 0.215), vec3(0.085), smoothstep(1.5, 1.6, z) * smoothstep(over - 1.5, over - 1.6, z)), town) * (sunC * SUN_AT.y * lit + ${v3(SKY_E * 0.88, SKY_E, SKY_E * 1.14)} * dySkyK.rgb) * 0.3183;
  }
  vec4 row = y > 16.0 || town < 0.5 ? vec4(0.0) : textureLod(uRow, vec2((p.x + of * 640.0 + dot(R, T) * t) / 64.0, min(y / 16.0, 0.996)), max(log2((eye + t) * foot / max(rz, 0.15) * 32.0) + uFine.y, 0.0) + 0.7);
  float low = 7.0 - over / max(-sh, 0.05), open = (1.0 - row.a) * (town > 0.5 ? smoothstep(3.0, 7.0, y) : smoothstep(2.0, 3.4, y + 1.7 * sin((p.x + dot(R, T) * t) * 0.62 + 40.0 * of) * sin((p.x + dot(R, T) * t) * 0.23))); // (the shadow of this side of the street; the sky)
  // (between the houses, near the ground: hedges, not the sky)
  row.rgb += vec3(0.1, 0.12, 0.06) * (1.0 - row.a - open);
  vec3 c = row.rgb * (sunC * 0.85 * max(-dot(N, SUN_AT), 0.0) * smoothstep(low - 0.3, low + 0.3, y) + ${v3(SKY_E * 0.62, SKY_E * 0.66, SKY_E * 0.7)} * dySkyK.rgb) * 0.3183;
  if (open > 0.01) {
    vec3 up = normalize(vec3(R.x, max(R.y, 0.0), R.z)), sky = skyColor(up);
    vec2 q = up.xz / (up.y + 0.14) * 1.3 + 3.0;
    sky = mix(sky, mix(dyDark.rgb, dyLit.rgb, 0.63) * vec3(1.02), 0.8 * smoothstep(0.42, 0.68, gNoise(q) * 0.62 + gNoise(q * 2.7 + 4.0) * 0.38) * smoothstep(0.02, 0.2, up.y));
    c += sky * open;
  }
  return c;
}
`;

// The windows of the houses (facades.js), instead of <opaque_fragment>'s light.
export const WINDOW_GLASS = `
if (fcGlass > 0.0) {
  // (a pane is flat: not the relief of the wall around it)
  vec3 Nw = normalize(inverseTransformDirection(nonPerturbedNormal, viewMatrix));
  vec3 Vw = normalize(inverseTransformDirection(vViewPosition, viewMatrix));
  vec3 Tw = normalize(cross(Nw, vec3(0.0, 1.0, 0.0))); // (along mu)
  float eye = length(vViewPosition), pa = fcFW * 0.7 * max(dot(Nw, Vw), 0.05) / eye; // (angle of a pixel)
  // each pane hangs a little differently, and glass is never quite flat
  vec2 tl = (vec2(fcHash(vec2(fcWid, 2.0)), fcHash(vec2(fcWid, 3.0))) - 0.5) * 0.03
    + (vec2(fcNoise(vec2(fcMU, fcMV) * 1.6 + fcWid), fcNoise(vec2(fcMU, fcMV) * 1.6 + fcWid + 9.0)) - 0.5) * 0.014;
  vec3 Np = normalize(Nw + Tw * tl.x + vec3(0.0, tl.y, 0.0)), R = reflect(-Vw, Np);
  float F = gBack(dot(Np, Vw));
  vec3 mir = gMirror(vec2(fcMU, fcMV), R, Nw, Tw, eye, pa, vBld.y, step(7.5, mod(vBld.w, 16.0)));
  {
    // (near its edges, the sides of its own opening)
    vec2 e = vec2(fcMU, fcMV) + vec2(dot(R, Tw), R.y) / max(dot(R, Nw), 0.03) * fcDeep;
    if (e.x < fcHole.x || e.x > fcHole.z || e.y < fcHole.y || e.y > fcHole.w) mir = vec3(0.1, 0.092, 0.08);
  }
  // the sun itself, where it reaches the pane
  float sunN = dot(Nw, SUN_AT), lit = clamp(reflectedLight.directDiffuse.g / (0.012 * fcGlass * max(dySunK.g, 1e-3) * ${(SUN_COLOR.g * SUN_E * 0.3183).toFixed(4)} * max(sunN, 0.05)), 0.0, 1.0) * step(0.05, sunN), gs = max(dot(R, SUN_AT), 0.0);
  mir += vec3(1.0, 0.9, 0.74) * dySunK.rgb * lit * (pow(gs, 1800.0) * 30.0 + pow(gs, 90.0) * 0.35);
  vec3 room = vec3(0.0);
  if (uFStyle.z > 5.5) {
    // leaded glass, nearly black from outside
    vec2 g = vec2(fcMU, fcMV) / vec2(0.15, 0.19), c = floor(g), f = abs(fract(g) - 0.5);
    float h = fcHash(c + 3.0), far = smoothstep(0.02, 0.08, fcFW);
    room = mix(h < 0.3 ? vec3(0.06, 0.012, 0.012) : h < 0.55 ? vec3(0.05, 0.035, 0.012) : h < 0.8 ? vec3(0.014, 0.03, 0.055) : vec3(0.015, 0.036, 0.022), vec3(0.034, 0.027, 0.03), far);
    float lead = mix(smoothstep(0.41, 0.46, max(f.x, f.y)), 0.2, far);
    room *= 1.0 - 0.85 * lead;
    F *= 0.55 * (0.4 + 1.2 * fcHash(c + 11.0)) * (1.0 - lead);
  } else {
    float lamp1 = floor(fcHash(vec2(fcWid, 8.1)) * 64.0) < 15.0 + 17.0 * dySunC.w ? mix(0.4, 0.62, dySunC.w) : 0.0;
    float bw = uFStyle.z, k = floor(fcHash(vec2(fcWid, 5.3)) * 64.0), m = floor(fcHash(vec2(fcWid, 8.1)) * 64.0);
    vec3 r = vec3(dot(Vw, Tw), -Vw.y, max(dot(Vw, Nw), 0.03)), o = vec3(bw - mod(fcMU, bw), mod(fcMV, uFStyle.w), 0.0), S = vec3(-dot(SUN_AT, Tw), SUN_AT.y, max(sunN, 0.05));
    // the opening, seen the same way; every other window the other way round
    vec4 O = vec4(o.x + fcMU - fcHole.z, o.y - fcMV + fcHole.y, fcHole.z - fcHole.x, fcHole.w - fcHole.y);
    if (mod(m, 2.0) > 0.5) { o.x = bw - o.x; r.x = -r.x; S.x = -S.x; O.x = bw - O.x - O.z; }
    vec2 ks = S.xy / S.z;
    // ---- what hangs or stands behind it, 12 cm further in
    float back = (uFStyle.w > 5.0 ? 3.0 : 0.12), tall = step(1.75, O.w), n = tall > 0.5 ? (k < 8.0 ? k : k < 28.0 ? (k < 14.0 ? 1.0 : 5.0 + mod(k, 3.0)) : 16.0) : k < 16.0 ? k : k < 32.0 ? floor(k * 0.5 - 8.0) : 16.0;
    // (half of them have nothing, most others are open in the middle)
    if (tall < 0.5 && k >= 16.0 && k < 32.0) n = n < 1.0 ? 1.0 : n < 4.0 ? n + 4.0 : n < 5.0 ? 9.0 : n + 8.0;
    vec2 q = (o.xy + r.xy / r.z * back - O.xy) / O.zw;
    vec4 drape = vec4(0.0);
    if (n < 16.0 && uFStyle.w < 5.0) {
      float up = floor(n / 8.0);
      drape = gPic(vec2((n - up * 8.0) * 256.0, 1600.0 + up * 224.0), vec2(256.0, 224.0), q, log2(max((eye + 0.2) * pa * 256.0 / O.z, 1.0)));
      vec2 e = o.xy + r.xy / r.z * back + ks * (back + fcDeep);
      drape.rgb *= 0.17 * dyAllK.rgb + vec3(0.2, 0.135, 0.07) * dySunC.w * step(0.01, lamp1) + dySunK.rgb * lit * 0.62 * step(O.x, e.x) * step(e.x, O.x + O.z) * step(O.y, e.y) * step(e.y, O.y + O.w);
    }
    // ---- the room (two neighbours never have the same)
    if (drape.a < 0.98) {
      vec3 h, B = vec3(bw, 2.6, 4.0);
      o.y = clamp(o.y - (uFStyle.w > 5.0 ? 2.6 : 0.05), 0.02, 2.58);
      float nx = mod(floor(fcMU / bw) * 3.0 + floor(fcHash(vec2(vBld.y * 97.0, vBld.w * 13.0)) * 8.0) + floor(fcMV / uFStyle.w) * 5.0, 8.0);
      vec4 p = gRoom(vec2(nx * 256.0, 1344.0), vec2(256.0), o, r, B, vec3(bw * 0.5, 1.5, 4.0), eye, pa, h);
      room = gLight(p, 0.8, lamp1);
      // (the sun on its floor and its walls)
      vec2 e = h.xy + ks * (h.z + fcDeep);
      room += p.rgb * dySunK.rgb * lit * 1.6 * step(O.x, e.x) * step(e.x, O.x + O.z) * step(O.y - 0.05, e.y) * step(e.y, O.y - 0.05 + O.w);
    }
    room = room * (1.0 - drape.a) + drape.rgb;
    room *= mix(vec3(1.0), fcGShade, 0.5);
  }
  outgoingLight += (room * (1.0 - F) * 0.92 + mir * F) * fcGlass;
}
if (!(dot(outgoingLight, vec3(1.0)) < 1e4)) outgoingLight = vec3(0.12, 0.115, 0.1);
outgoingLight = max(outgoingLight, vec3(0.0));
`;
