// The last pictures of the landscape, put together into one as large as the
// screen. The card draws a small picture, moved each time by a part of a pixel;
// what the ones before have shown is carried to its new place (with the
// movement of the camera) and completed. After a few pictures there is as much
// in it as in one drawn at the size of the screen, its edges are smooth, and
// the card has a quarter of the pixels to draw.
//
//   begin(camera, w, h)                 before the scene is drawn (w x h: its size)
//   end(camera)                         after
//   resolve(pass, map, scene, last, camera, jump)
//     scene, last: where this picture and the last one were drawn (their depth)
import * as THREE from 'three';

const halton = (i, b) => {
  let f = 1, r = 0;
  for (; i > 0; i = Math.floor(i / b)) r += (f /= b) * (i % b);
  return r;
};
const RING = Array.from({ length: 32 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const YCC = `vec3 ycc(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), 0.5 * (c.r - c.b), dot(c, vec3(-0.25, 0.5, -0.25))); }`;
// (which way a surface goes at a point of a picture, and what is in front beside
// it. z: its depth, n4: that of the four around)
const SLOPE = `  vec2 slope = vec2(abs(n4.y - z) < abs(z - n4.x) ? n4.y - z : z - n4.x, abs(n4.w - z) < abs(z - n4.z) ? n4.w - z : z - n4.z);
  float even = z * 0.06 + 2.0 * (abs(slope.x) + abs(slope.y));
  vec4 front = step(z + even, n4);`;

// First, for each point of the small picture: the colours there are around it
// (their mean, how far they go from it), and whether what is there was hidden in
// the last one. (For each point of the screen this was half of all the work.)
const AROUND = `
varying vec2 vUv;
layout(location = 0) out vec4 oMean;
layout(location = 1) out vec4 oDev; // alpha: was it hidden?
uniform sampler2D tMap;
uniform highp sampler2D tDepth;
uniform highp sampler2D tDepth1;
uniform vec2 uSize;
uniform vec2 uSize1;
uniform vec2 uOut;
uniform vec2 uJit;
uniform vec2 uJit1;
uniform mat4 uBack;
uniform mat4 uForth;
uniform float uStill;
uniform vec4 uHide;
${YCC}
float deep(ivec2 p) { return texelFetch(tDepth, clamp(p, ivec2(0), ivec2(uSize) - 1), 0).r; }
void main() {
  ivec2 I = ivec2(gl_FragCoord.xy), M = ivec2(uSize) - 1;
  vec3 a = vec3(0.0), b = vec3(0.0), sum = a, more = a;
  for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
    vec3 c = texelFetch(tMap, clamp(I + ivec2(x, y), ivec2(0), M), 0).rgb, s = ycc(c);
    // (the mean is read between its points, which spreads it by a sixth of a
    // point: it is that much narrower here)
    float g = (x == 0 ? 1.0 : 0.4066) * (y == 0 ? 1.0 : 0.4066) / ${((1 + 2 * 0.4066) ** 2).toFixed(6)}, h = (x == 0 ? 1.0 : 0.196) * (y == 0 ? 1.0 : 0.196) / ${((1 + 2 * 0.196) ** 2).toFixed(6)};
    a += c * h;
    sum += s * g;
    more += s * s * g;
  }
  float hidden = 0.0;
  if (uStill < 0.5) {
    float z = deep(I);
    vec4 n4 = vec4(deep(I - ivec2(1, 0)), deep(I + ivec2(1, 0)), deep(I - ivec2(0, 1)), deep(I + ivec2(0, 1)));
${SLOPE}
    vec2 here = gl_FragCoord.xy;
    if (dot(front, vec4(1.0)) > 0.5) {
      vec4 k = n4 * front;
      z = max(max(k.x, k.y), max(k.z, k.w));
      here += z == k.x ? vec2(-1.0, 0.0) : z == k.y ? vec2(1.0, 0.0) : z == k.z ? vec2(0.0, -1.0) : vec2(0.0, 1.0);
    }
    here = (here - uJit) / uSize;
    vec4 c = uBack * vec4(here * 2.0 - 1.0, z, 1.0);
    vec3 was = c.xyz / c.w;
    vec2 at0 = was.xy * 0.5 + 0.5, move = at0 - here;
    // (by something in front of it in the last picture, that went by at another
    // speed: a blade of grass that moves with it hides nothing)
    ivec2 J = ivec2(floor(at0 * uSize1 + uJit1)), M1 = ivec2(uSize1) - 1;
    float gap = 0.0;
    for (int k = 0; k < 5; k++) {
      ivec2 o = J + (k == 0 ? ivec2(0) : k == 1 ? ivec2(1, 0) : k == 2 ? ivec2(-1, 0) : k == 3 ? ivec2(0, 1) : ivec2(0, -1));
      float z1 = texelFetch(tDepth1, clamp(o, ivec2(0), M1), 0).r;
      if (z1 < was.z * uHide.x + 1e-7) continue;
      vec2 at = (vec2(o) + 0.5 - uJit1) / uSize1;
      vec4 q = uForth * vec4(at * 2.0 - 1.0, z1, 1.0);
      gap = max(gap, length((q.xy / q.w * 0.5 + 0.5 - at + move) * uOut));
    }
    hidden = smoothstep(uHide.y, uHide.z, gap);
  }
  oMean = vec4(a, 1.0);
  oDev = vec4(sqrt(sqrt(max(more - sum * sum, 0.0)) * 2.0), hidden); // (the small ones matter)
}`;

const FRAG = `
varying vec2 vUv;
uniform sampler2D tMap;   // the new picture (small), as the screen shows it
uniform sampler2D tLast;  // the ones before, together (alpha: how much there is in it)
uniform highp sampler2D tDepth;
uniform sampler2D tMean;  // the colours around each of its points, see AROUND
uniform sampler2D tDev;
uniform highp sampler2D tTiles; // see pipeline.js
uniform float uCrown;
uniform vec2 uSize;       // of tMap
uniform vec2 uOut;        // of the screen
uniform vec2 uJit;        // how far the new picture was moved (its pixels)
uniform mat4 uBack;       // from this view (-1 to 1) to the last one
uniform float uKeep;      // 0: a jump, nothing of the pictures before is right
uniform float uStill;     // 1: the eye has not moved since the last one (a pause)
uniform float uSeed;
uniform float uFew;       // 1: a pixel of the small picture is much larger than one of the screen
uniform float uClip;
uniform vec4 uQuick;
uniform vec3 uSoft;
uniform vec4 uHide;
#define MOST 16.0         // pictures (those whose point falls right on the pixel)
${YCC}
vec3 rgb(vec3 c) { float t = c.x - c.z; return vec3(t + c.y, c.x + c.z, t - c.y); }
// A curve through four points each way (uSoft.z: -0.5 is Catmull-Rom, a little
// more keeps what is lost when it is done over and over), in five readings.
// Never much brighter nor darker than what is there, or edges would grow.
vec4 before(vec2 uv) {
  vec2 p = uv * uOut, i = floor(p - 0.5) + 0.5, f = p - i;
  vec2 w0 = uSoft.z * f * (1.0 - f) * (1.0 - f), w1 = 1.0 + f * f * ((uSoft.z + 2.0) * f - uSoft.z - 3.0), w3 = uSoft.z * f * f * (1.0 - f), w2 = 1.0 - w0 - w1 - w3;
  vec2 w12 = w1 + w2, p0 = (i - 1.0) / uOut, p3 = (i + 2.0) / uOut, p12 = (i + w2 / w12) / uOut;
  vec4 m = textureLod(tLast, p12, 0.0);
  vec3 a = textureLod(tLast, vec2(p12.x, p0.y), 0.0).rgb, b = textureLod(tLast, vec2(p0.x, p12.y), 0.0).rgb, c = textureLod(tLast, vec2(p3.x, p12.y), 0.0).rgb, d = textureLod(tLast, vec2(p12.x, p3.y), 0.0).rgb;
  vec3 s = (m.rgb * (w12.x * w12.y) + a * (w12.x * w0.y) + b * (w0.x * w12.y) + c * (w3.x * w12.y) + d * (w12.x * w3.y)) / (w12.x + w12.y - w12.x * w12.y);
  vec3 lo = min(m.rgb, min(min(a, b), min(c, d))), hi = max(m.rgb, max(max(a, b), max(c, d))), more = (hi - lo) * uSoft.y;
  return vec4(clamp(s, lo - more, hi + more), m.a);
}
// (a depth as three.js keeps it: 1 close to the eye, 0 far away)
float deep(ivec2 p) { return texelFetch(tDepth, clamp(p, ivec2(0), ivec2(uSize) - 1), 0).r; }
void main() {
  vec2 grow = uOut / uSize, p = vUv * uSize + uJit, i = floor(p), f = p - i - 0.5;
  ivec2 I = ivec2(i), M = ivec2(uSize) - 1;
  // where this very point was: the depth goes evenly along a surface
  float z = deep(I);
  vec4 n4 = vec4(deep(I - ivec2(1, 0)), deep(I + ivec2(1, 0)), deep(I - ivec2(0, 1)), deep(I + ivec2(0, 1)));
${SLOPE}
  vec2 here = vUv;
  bool edge = any(greaterThan(abs(n4 - z), vec4(even)));
  if (dot(front, vec4(1.0)) > 0.5) {
    // (an edge goes with what is in front of it)
    vec4 k = n4 * front;
    float near = max(max(k.x, k.y), max(k.z, k.w));
    ivec2 at = near == k.x ? ivec2(-1, 0) : near == k.y ? ivec2(1, 0) : near == k.z ? ivec2(0, -1) : ivec2(0, 1);
    here = (i + vec2(at) + 0.5 - uJit) / uSize;
    z = near;
  } else z = max(z + dot(slope, f), 0.0);
  // (a crown close by goes as one: leaf by leaf it would be torn)
  vec2 crown = uCrown > 0.5 ? textureLod(tTiles, p / (8.0 * vec2(textureSize(tTiles, 0))), 0.0).ba : vec2(0.0);
  bool torn = crown.x > 0.0125 && crown.y > 0.04 && abs(z / crown.x - 1.05) < 0.35;
  if (torn) {
    here = vUv;
    z = crown.x;
  }
  vec4 c = uBack * vec4(here * 2.0 - 1.0, z, 1.0);
  vec3 was3 = c.xyz / c.w;
  vec2 move = (was3.xy * 0.5 + 0.5 - here) * (1.0 - uStill), old = vUv + move;

  // (the colours there are, and was it hidden in the last picture?)
  // Only the first goes evenly from one point to the next: between two leaves the
  // others would be neither.
  vec3 mean = ycc(textureLod(tMean, p / uSize, 0.0).rgb);
  vec4 dev = texelFetch(tDev, clamp(I, ivec2(0), M), 0);
  dev.rgb *= dev.rgb * 0.5;
  float hidden = dev.a;

  vec4 h = before(old);
  vec3 was = ycc(h.rgb);
  float n = h.a * MOST * uKeep * step(0.0, old.x) * step(old.x, 1.0) * step(0.0, old.y) * step(old.y, 1.0);
  // What has been carried many times is soft. A surface that goes by quickly
  // shows its grain in the new picture better; edges, leaves and grass need
  // the ones before. (Coming closer, what was seen from afar is stretched too,
  // the ground twice as much along the road.)
  float gone = length(move * uOut), quick = smoothstep(uQuick.x, uQuick.y, gone), near = log(max(z, 1e-9) / max(was3.z, 1e-9));
  float most = mix(MOST, uSoft.x, smoothstep(0.02, 0.3, gone));
  n = min(n, edge ? mix(MOST, torn ? 1.5 : uHide.w, quick) : min(mix(most, uQuick.z, quick), 0.35 / max(2.0 * near, 0.35 / MOST)));
  // what the colours around do not allow has gone, or was hidden. (Something
  // thin is not in every picture: what has been seen there fades little by
  // little.)
  vec3 e = was - mean, u = abs(e) / (dev.rgb * mix(1.6, 0.8, hidden) + 0.008);
  float k = max(max(u.x, u.y), u.z);
  // (in the open sky nothing is thin: what is left of a roof that went by goes at once)
  if (k > 1.0) was = mix(was, mean + e / k, mix(z > 0.0 ? uClip : 0.8, 1.0, hidden));
  n *= 1.0 - 0.95 * hidden;
  float alone = max(smoothstep(3.0, 0.5, n), edge ? 0.0 : quick);

  // the new picture around this point: near the middle of the pixel (what is
  // added), or a curve through three points (what is shown when there is nothing
  // else yet)
  vec3 now;
  vec2 far = 2.6 * grow * grow, c0 = i + 0.5;
  float best = exp(-dot(f * f, far));
  if (uFew > 0.5) {
    // (a small picture: the two closest points each way are all that counts, one
    // reading between them gives that; and four give the curve, whose third point
    // counts less than nothing)
    vec2 g = sign(f), a = abs(f);
    now = textureLod(tMap, (c0 + g / (1.0 + exp(far * (1.0 - 2.0 * a)))) / uSize, 0.0).rgb;
    if (alone > 0.0) {
      vec2 o = 0.5 * a * (a - 1.0), q = 1.0 - o, P = (c0 + g * (0.5 * a * (a + 1.0) / q)) / uSize, O = (c0 - g) / uSize;
      vec3 sharp = textureLod(tMap, P, 0.0).rgb * (q.x * q.y) + textureLod(tMap, vec2(O.x, P.y), 0.0).rgb * (o.x * q.y) + textureLod(tMap, vec2(P.x, O.y), 0.0).rgb * (q.x * o.y) + textureLod(tMap, O, 0.0).rgb * (o.x * o.y);
      now = mix(now, sharp, alone);
    }
  } else {
    // (how much each of the nine counts: along x times along y)
    const vec3 STEP = vec3(-1.0, 0.0, 1.0);
    vec3 fine = vec3(0.0), sharp = vec3(0.0), dx = STEP - f.x, dy = STEP - f.y, ax = exp(dx * dx * -far.x), ay = exp(dy * dy * -far.y);
    vec3 cx = vec3(0.5 * f.x * (f.x - 1.0), 1.0 - f.x * f.x, 0.5 * f.x * (f.x + 1.0)), cy = vec3(0.5 * f.y * (f.y - 1.0), 1.0 - f.y * f.y, 0.5 * f.y * (f.y + 1.0));
    ivec3 X = clamp(I.x + ivec3(-1, 0, 1), 0, M.x), Y = clamp(I.y + ivec3(-1, 0, 1), 0, M.y);
    for (int y = 0; y < 3; y++) {
      vec3 a = texelFetch(tMap, ivec2(X.x, Y[y]), 0).rgb, b = texelFetch(tMap, ivec2(X.y, Y[y]), 0).rgb, c = texelFetch(tMap, ivec2(X.z, Y[y]), 0).rgb;
      fine += (a * ax.x + b * ax.y + c * ax.z) * ay[y];
      sharp += (a * cx.x + b * cx.y + c * cx.z) * cy[y];
    }
    fine /= max((ax.x + ax.y + ax.z) * (ay.x + ay.y + ay.z), 1e-6);
    now = mix(fine, sharp, alone);
  }
  now = ycc(now);
  best = max(best, mix(0.02, uQuick.w, torn ? max(alone, quick) : alone));
  vec3 o = rgb(mix(was, now, best / (n + best)));
  // (in 8 bits: a grain, always another one, so that small changes add up)
  float g = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uSeed, vec2(0.06711056, 0.00583715))));
  gl_FragColor = vec4(o + (g - 0.5) / 255.0, min(n + best, MOST) / MOST);
}`;

// (three.js turns the depth of a camera round at its first picture, in the
// middle of it: too late for what is computed with it)
export function reversed(camera) {
  if (camera.reversedDepth) return;
  camera._reversedDepth = true;
  camera.updateProjectionMatrix();
}

export class Temporal {
  constructor(low = false) {
    const v = (x) => ({ value: x }), v2 = () => v(new THREE.Vector2());
    // (what is not in it, at the edges of the screen: as in a mirror)
    const flat = () => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.both = [flat(), flat()];
    // (its first picture is that of the scene, no longer needed then: see pipeline.js)
    const around = (this.around = new THREE.WebGLRenderTarget(4, 4, { count: 2, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }));
    const same = { tMap: v(null), tDepth: v(null), uSize: v2(), uOut: v2(), uJit: v2(), uBack: v(new THREE.Matrix4()), uStill: v(0), uHide: v(new THREE.Vector4(1.02, 0.7, 1.6, 4)) }; // (the two read the same ones)
    this.first = new THREE.ShaderMaterial({
      name: 'picture around', glslVersion: THREE.GLSL3,
      vertexShader: VERT, fragmentShader: AROUND, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
      uniforms: { ...same, tDepth1: v(null), uSize1: v2(), uJit1: v2(), uForth: v(new THREE.Matrix4()) },
    });
    this.mat = new THREE.ShaderMaterial({
      name: 'picture temporal',
      vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
      uniforms: { ...same, tLast: v(null), tMean: v(around.textures[0]), tDev: v(around.textures[1]), tTiles: v(null), uCrown: v(low ? 1 : 0), uKeep: v(0), uSeed: v(0), uFew: v(0), uClip: v(0.3), uQuick: v(new THREE.Vector4(1, 12, 1.5, 0.85)), uSoft: v(new THREE.Vector3(4, 0.7, -0.7)) },
    });
    this.n = 0;
    this.fresh = true;
    this.jitter = [0, 0]; // of the picture that is shown
    this.lamp = 0; // (a light that goes with the eye: the road seen before had another one)
    const m = () => new THREE.Matrix4();
    Object.assign(this, { P: m(), PI: m(), view: m() }); // view: of the picture that is shown
  }

  // the picture put together
  setSize(w, h) {
    if (this.both[0].width === w && this.both[0].height === h) return;
    for (const t of this.both) t.setSize(w, h);
    this.fresh = true;
  }

  // (another place in the pixels, and another grain of the shades and leaves)
  next() {
    this.n++;
    this.at = RING[this.n % RING.length];
    this.seed = (this.n % 64) * 5.588238;
  }

  begin(camera, w, h) {
    reversed(camera);
    const P = camera.projectionMatrix;
    this.P.copy(P);
    this.PI.copy(camera.projectionMatrixInverse);
    P.elements[8] -= (2 * this.at[0]) / w;
    P.elements[9] -= (2 * this.at[1]) / h;
    camera.projectionMatrixInverse.copy(P).invert();
  }

  end(camera) {
    camera.projectionMatrix.copy(this.P);
    camera.projectionMatrixInverse.copy(this.PI);
  }

  resolve(pass, map, scene, before, camera, jump) {
    const u = this.mat.uniforms, a = this.first.uniforms, [to, last] = this.both, view = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.tMap.value = map;
    u.tLast.value = last.texture;
    u.tDepth.value = scene.depthTexture;
    a.tDepth1.value = before.depthTexture;
    u.uSize.value.set(scene.width, scene.height);
    a.uSize1.value.set(before.width, before.height);
    u.uOut.value.set(to.width, to.height);
    a.uJit1.value.set(...this.jitter);
    u.uJit.value.set(...(this.jitter = this.at));
    u.uSeed.value = this.seed;
    u.uFew.value = Math.min(to.width / scene.width, to.height / scene.height) > 1.49 ? 1 : 0;
    u.uClip.value = 0.3 + 0.7 * Math.min(1, this.lamp * 3);
    u.uKeep.value = this.fresh || jump ? 0 : 1;
    u.uBack.value.copy(view).invert().premultiply(this.view);
    a.uForth.value.copy(u.uBack.value).invert();
    u.uStill.value = u.uBack.value.elements.every((x, i) => Math.abs(x - (i % 5 ? 0 : 1)) < 1e-6) ? 1 : 0;
    pass(this.first, this.around);
    pass(this.mat, to);
    this.view.copy(view);
    this.fresh = false;
    this.both.reverse(); // (the one to show is the second)
  }

  dispose() {
    for (const t of [...this.both, this.around]) t.dispose();
    this.first.dispose();
    this.mat.dispose();
  }
}
