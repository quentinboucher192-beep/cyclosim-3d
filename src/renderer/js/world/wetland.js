// The landscape under the rain or under the snow, laid over the one that has just been drawn,
// from its light, its depth and what lies there (see fineTell in weather.js): one pass, at the
// size of the landscape, and only while there is something to lay. No material knows of it, so
// that a fine day costs nothing.
//  - Wet: the asphalt is darker, and smooth: at a low angle it sends back what is behind it (a
//    ray that follows the depth), spread upwards by its grain; as a mirror where the water stands,
//    in the hollows of the road and in its wheel tracks. The lamps shine in it. All the
//    rest is only darker, with a little of the sky in it.
//  - White: what faces the sky takes the snow of the mountains (the same tones, see
//    ground.js), in patches first; the road keeps it on its edges and between the wheels.
//  - The air: rain and snow hide what is far away.
import { DAY_GLSL, skyGLSL } from './light.js';
import { LAND_TOLD } from './weather.js';
import { SNOW_TONE, SNOW_BLUE, SNOW_DIRT, SNOW_SHADE, SNOW_FOLDS, layerOf } from './ground.js';

export const WETLAND = `
varying vec2 vUv;
uniform sampler2D tScene;
uniform highp sampler2D tDepth;
uniform sampler2D tSoft;        // the same, small, and all its smaller sizes
uniform sampler2D tPack;        // asphalt, gravel, cracks, soft patches (see photomats.js)
uniform highp sampler2D tRoute; // the road around the eye: across, half its width, its height, its lanes (0: none)
uniform highp sampler2D tEdge;  // metres inside all the asphalt together; how much the wheels keep to the lanes (0: where roads meet)
uniform vec4 uCam;              // (projection: 10, 14; 1: several samples in each pixel, 0: one; far)
uniform vec4 uProj;             // (projection: 0, 5, 8, 9)
uniform mat3 uTurn;             // from the view to the world
uniform vec4 uEye;              // the eye: x, z in its square of 250 m, height; metres a pixel covers one metre away
uniform vec4 uRoute;            // where tRoute begins (from the eye, x and z), its size (m), its height (from the eye)
uniform vec4 uHow;              // wet, white, rain, time (s)
uniform vec3 uAir;              // how much of what is a metre away the rain and the snow hide; the seed; the pictures complete one another
uniform vec4 uMe;               // the rider, when it is in the picture: x, y, z from the eye; 1
uniform vec4 uLampAt;           // the lamp of the bike, from the eye; how strong
uniform vec3 uLie;              // how the road lies here (its normal)
${skyGLSL()}
${SNOW_FOLDS}
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
${LAND_TOLD}float hash1(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec3 skyFrom(vec3 n) {
  return max(vec3(0.0), dySh[0].xyz * 0.886227 + dySh[1].xyz * (1.023328 * n.y) + dySh[2].xyz * (1.023328 * n.z) + dySh[3].xyz * (1.023328 * n.x)
    + dySh[4].xyz * (0.858086 * n.x * n.y) + dySh[5].xyz * (0.858086 * n.y * n.z) + dySh[6].xyz * (0.743125 * n.z * n.z - 0.247708)
    + dySh[7].xyz * (0.858086 * n.x * n.z) + dySh[8].xyz * (0.429043 * (n.x * n.x - n.y * n.y)));
}
float metres(float d) { return min(uCam.y / max(d + uCam.x, 1e-9), uCam.w); }
float deep(ivec2 p) { return texelFetch(tDepth, clamp(p, ivec2(0), textureSize(tDepth, 0) - 1), 0).r; }
vec3 at(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0 + uProj.zw) * z / uProj.xy, -z); }
vec2 seenAt(vec3 v) { return (v.xy * uProj.xy / -v.z - uProj.zw) * 0.5 + 0.5; }

// (what the picture shows in that direction; beyond its sides, the picture turned over there: what stands
// beside a road goes on, it does not end at the side of the screen. z: how sure)
vec3 sideways(vec3 P, vec3 r) {
  vec3 Q = P + r * 900.0;
  vec2 u = Q.z < -1.0 ? seenAt(Q) : vec2(0.5, 1.5), o = max(vec2(0.0), abs(u - 0.5) - 0.5);
  return vec3(clamp(vec2(1.0 - abs(1.0 - abs(u.x)), u.y), vec2(0.004), vec2(0.996)), 1.0 - max(smoothstep(0.3, 0.6, o.x), smoothstep(0.0, 0.25, 0.6 * o.y)));
}

// what a mirror at P shows in this direction (view): xy where it is on the picture, z how
// far, w: something of the landscape is there (0: the sky, or beyond the picture)
vec4 follow(vec3 P, vec3 r, float grain) {
  // (all its steps are elsewhere at the next picture: what is thin is met by some of them)
  float step1 = 1.55, t = (0.12 + 0.012 * -P.z) * pow(step1, grain), last = 0.0;
  vec2 uv = vec2(0.5);
  for (int i = 0; i < 15; i++) {
    float s = t;
    vec3 Q = P + r * s;
    if (Q.z > -0.2) break;
    uv = seenAt(Q);
    if (uv.y > 1.0 || uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0) break;
    float z = metres(textureLod(tDepth, uv, 0.0).r), over = -Q.z - z;
    if (over > 0.0 && over < 0.6 + 0.75 * (s - last) * max(-r.z, 0.25) + 0.06 * -Q.z) {
      // (closer: between this step and the one before)
      float a = last, b = s;
      for (int k = 0; k < 4; k++) {
        float m = 0.5 * (a + b);
        Q = P + r * m;
        vec2 u = seenAt(Q);
        if (-Q.z > metres(textureLod(tDepth, u, 0.0).r)) { b = m; uv = u; }
        else a = m;
      }
      return vec4(uv, b, smoothstep(0.0, 0.07, min(uv.x, 1.0 - uv.x))); // (at the sides of the picture: no edge)
    }
    last = s;
    t = s * step1 + 0.05;
  }
  // (nothing met: what the picture shows far away there; w: how sure, less and less towards
  // its edges and beyond)
  return vec4(sideways(P, r), 60.0).xywz;
}
// The rings that the drops make in the water: how the surface leans there.
vec2 rings(vec2 p, float time) {
  vec2 lean = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (k == 0 ? 3.1 : 4.3) + float(k) * 7.3, c = floor(q);
    float h = hash1(c), age = fract(time * (0.9 + 0.5 * h) + h * 9.7), turn = floor(time * (0.9 + 0.5 * h) + h * 9.7);
    vec2 o = q - c - 0.5 - 0.36 * (vec2(hash1(c + turn * 3.1 + 11.0), hash1(c + turn * 5.3 + 47.0)) - 0.5);
    float r = length(o), w = (r - age * 0.44) * 26.0;
    lean += o / max(r, 0.02) * (sin(clamp(w, -6.2832, 6.2832)) * exp(-0.14 * w * w) * (1.0 - age * age) * (1.0 - smoothstep(0.32, 0.46, r)));
  }
  return lean;
}
// a lamp in a wet surface: l from the point to it, wide: how rough
float glint(vec3 l, vec3 v, vec3 n, float wide) {
  float d2 = dot(l, l) + 0.02;
  vec3 h = normalize(l / sqrt(d2) + v);
  float c = clamp(dot(n, h), 0.0, 1.0), a = wide * wide, k = c * c * (a * a - 1.0) + 1.0;
  return a * a / (3.1416 * k * k) / d2 * step(0.0, dot(n, l));
}

// (a film, a photo: how far it is there, of three points one over the other the middle one: a blade thinner than a pixel,
// a gap one point high would send the slope of the ground read there anywhere)
float calm3(ivec2 q) {
  float a = metres(deep(q));
  if (uCam.z < 0.5) return a;
  float b = metres(deep(q + ivec2(0, 1))), c = metres(deep(q - ivec2(0, 1)));
  return max(min(a, b), min(max(a, b), c));
}
// (a film, a photo: one sample of a pixel says how far it is, and it may have fallen on a blade too thin to be seen, or
// between two pieces of the ground, on the sky behind it. Where that ground goes on evenly, two points on each side, so
// does it there: how far that is, which neighbour to ask, and 1 if it may be a wire, a post: nearer, and along one line alone;
// x = 0: nothing of the kind)
vec4 evenly(ivec2 I, float z) {
  if (I.x < 2 || I.y < 2 || I.x + 2 >= textureSize(tDepth, 0).x || I.y + 2 >= textureSize(tDepth, 0).y) return vec4(0.0);
  vec4 near1, far1; // (left, below, right, above; one over the distance goes evenly on a plane)
  for (int i = 0; i < 4; i++) {
    ivec2 to = ivec2(i % 2 == 0 ? i - 1 : 0, i % 2 == 0 ? 0 : i - 2);
    near1[i] = 1.0 / metres(deep(I + to));
    far1[i] = 1.0 / metres(deep(I + 2 * to));
  }
  vec2 mean1 = 0.5 * (near1.xy + near1.zw), slope1 = 0.5 * (near1.zw - near1.xy), off1 = 1.0 / z - mean1;
  vec2 odd1 = max(abs(far1.zw - near1.zw - slope1), abs(near1.xy - far1.xy - slope1));
  bvec2 even1 = bvec2(odd1.x < 0.2 * abs(off1.x) && abs(off1.x) > 0.003 * mean1.x, odd1.y < 0.2 * abs(off1.y) && abs(off1.y) > 0.003 * mean1.y);
  if (!even1.x && !even1.y) return vec4(0.0);
  bool across = even1.x && (!even1.y || odd1.x < odd1.y);
  float there = 1.0 / (across ? mean1.x : mean1.y);
  return there < 200.0 ? vec4(there, across ? vec2(1.0, 0.0) : vec2(0.0, 1.0), even1.x && even1.y || (across ? off1.x : off1.y) < 0.0 ? 0.0 : 1.0) : vec4(0.0);
}

void main() {
  ivec2 I = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(tScene, I, 0);
  float d = deep(I);
  vec4 even = uCam.z > 0.5 && uHow.y > 0.004 ? evenly(I, metres(d)) : vec4(0.0);
  if (even.x > 0.0) {
    // (a blade says more than the ground does, a wire does not)
    float b = texelFetch(tScene, I + ivec2(even.yz), 0).a;
    if (even.w > 0.5 && (s.a < max(b, 0.0) + 0.12 || s.a > 1.2)) even.x = 0.0;
    else s.a = b;
  }
  gl_FragColor = s;
  if (d <= 0.0 && even.x <= 0.0) { // (the sky)
    if (uCam.z > 0.5 && s.a < 0.0) gl_FragColor.a = 1.0;
    return;
  }
  float z = even.x > 0.0 ? even.x : metres(d), wet = uHow.x, white = uHow.y;
  vec3 c = s.rgb, V0 = at(vUv, z), rel = uTurn * V0, dir = rel / max(length(rel), 1e-4);
  // ---- what lies here (see fineTell)
  float a = s.a, share = 0.0;
  int kind = -1;
  uint bits = 0u;
  // (the land far away, that says how it lies)
  bool land = a < -60.0;
  vec3 lies0 = land ? landTold(a) : vec3(0.0);
  // (a film, a photo: several samples in each pixel. Where two surfaces meet, the mean of what
  // they say is any direction at all: it has to be the one of a neighbour, or what two of them say)
  bool rain1 = uCam.z > 0.5 && white <= 0.004;
  if (uCam.z > 0.5 && a < 0.0 && !rain1) {
    vec3 n[4], own = lies0, one = vec3(0.0);
    float other = -1.0, most = 0.96;
    int same = 0;
    for (int i = 0; i < 4; i++) {
      ivec2 q = clamp(I + ivec2(i < 2 ? 0 : i * 2 - 5, i < 2 ? i * 2 - 1 : 0), ivec2(0), textureSize(tScene, 0) - 1);
      float b = texelFetch(tScene, q, 0).a;
      bool here = abs(metres(deep(q)) - z) < 0.3 * z;
      n[i] = here && b < -60.0 ? landTold(b) : vec3(0.0);
      if (here && b >= 0.0) other = max(other, b);
      if (land && dot(own, n[i]) > 0.96) same++;
      if (one.y <= 0.0) one = n[i];
    }
    // (near: twigs in front of the land far away are such means too, side by side. Two have to say the same)
    bool near1 = z < 700.0;
    if (same < (near1 ? 2 : 1)) {
      lies0 = near1 ? vec3(0.0) : one;
      if (!near1) for (int i = 0; i < 3; i++) for (int j = i + 1; j < 4; j++) {
        float k = dot(n[i], n[j]);
        if (k > most) {
          most = k;
          lies0 = n[i];
        }
      }
      land = lies0.y > 0.0;
      // (nobody tells: twigs, leaves in front of it, that cover a part of the pixel: as half of a leaf)
      if (!land) gl_FragColor.a = a = other < 0.0 ? 1.25 : other;
    }
  }
  if (land) gl_FragColor.a = a = 1.0;
  if (a < 0.0) {
    uint m = floatBitsToUint(-a);
    kind = int(m >> 23) - 113;
    bits = m >> 19 & 15u;
    share = float(m >> 13 & 63u) / 70.0;
  } else share = a < 0.905 ? a / 0.9 : 0.4;
  // (the ground, a rock: see steepTell in terrain.js, rockMaterial in cliffs.js. From here on as if it had said nothing)
  bool crag = kind == 1 + ${layerOf('CLIFF')};
  float sky1 = crag ? 1.0 - float(bits) / 15.0 : 1.0; // (how much of the sky it sees: see SKY_LOST in weather.js)
  // (a film, a photo in the rain: nothing else says anything, and a mean with what lies beside it may read as any kind)
  if (rain1 && a < 0.0 && !crag) {
    crag = true;
    share = 0.0;
  }
  if (crag) {
    gl_FragColor.a = a = share;
    share = a / 0.9;
    kind = -1;
  }
  // (at its edge, between two blades, the mean says nothing any more: what is one or two points further does; or,
  // as green or as dry as grass, that each of them says something else)
  bool mixed1 = false;
  if (rain1 && !crag && a < 0.9) for (int i = 0; i < 8; i++) {
    ivec2 q = clamp(I + ivec2(i % 4 < 2 ? i % 4 * 2 - 1 : 0, i % 4 > 1 ? i % 4 * 2 - 5 : 0) * (1 + i / 4), ivec2(0), textureSize(tScene, 0) - 1);
    float b = texelFetch(tScene, q, 0).a;
    if (abs(metres(deep(q)) - z) > 0.3 * z) continue;
    crag = crag || b < 0.0 || b > 0.915 && b < 0.975;
    mixed1 = mixed1 || abs(b - a) > 0.1 && c.g > 0.8 * c.r && c.b < 0.8 * c.g;
  }
  // (the turf on a rock: how much stays between its tufts, see cliffs.js)
  float turf1 = 0.0;
  if (white > 0.004 && a > 0.9055 && a < 0.9145) {
    turf1 = clamp((a - 0.906) / 0.008, 0.0, 1.0);
    gl_FragColor.a = a = 0.36;
  }
  // (grass on a steep ground: how level that is, see vSteep in blades.js; 1: no such thing)
  // (sun2: does the sun come to it, 0 to 1; less than 0: it does not say. bare2: how much of the blade is bare there; the same)
  float sun2 = -1.0, bare2 = -1.0;
  float level1 = 1.0, least = 9.0; // (least: a film, a photo: the least that is said beside this point)
  if (white > 0.004 && a > 1.003 && a < 1.034) {
    level1 = clamp((a - 1.005) / 0.03, 0.0, 1.0);
    sun2 = mod(floor((a - 1.005) * 1000.0 + 0.5), 2.0);
    gl_FragColor.a = a = 0.95;
  } else if (white > 0.004 && a > 0.916 && a < 0.949) {
    float code = floor((a - 0.916) * 1000.0);
    sun2 = floor(code / 8.0) / 3.0;
    bare2 = mod(code, 8.0) / 7.0;
    gl_FragColor.a = a = 0.95;
  } else if (uCam.z > 0.5 && white > 0.004 && a > 0.06 && a < 1.2 && z < 90.0) {
    // (a film, a photo: at the edge of a blade the mean of what it says and of what the ground says: as the blade beside it,
    // one or two points further. Plain ground says less than such a mean)
    for (int i = 0; i < 8; i++) {
      float b = texelFetch(tScene, clamp(I + ivec2(i % 4 < 2 ? i % 4 * 2 - 1 : 0, i % 4 > 1 ? i % 4 * 2 - 5 : 0) * (1 + i / 4), ivec2(0), textureSize(tScene, 0) - 1), 0).a;
      if (b > 1.003 && b < 1.034) level1 = min(level1, clamp((b - 1.005) / 0.03, 0.0, 1.0));
      else if (i < 4) least = min(least, max(b, 0.0));
      if (b > 0.916 && b < 0.949) {
        float code = floor((b - 0.916) * 1000.0);
        sun2 = max(sun2, floor(code / 8.0) / 3.0);
        bare2 = max(bare2, mod(code, 8.0) / 7.0);
      }
    }
    // (that much of the point is the blade; a rock, whose points say nearly the same as it, has none)
    if (bare2 >= 0.0) {
      if (a >= 1.0 || least < 0.915 && a < least + 0.12) bare2 = sun2 = -1.0;
      else {
        if (least < 0.915) bare2 *= clamp((a - least) / (0.93 - least), 0.0, 1.0);
        if (level1 >= 0.95) gl_FragColor.a = a = 0.95;
      }
    }
    if (a < 0.905 && least < 0.9 && a < least + 0.12) level1 = 1.0;
    if (level1 < 0.95) gl_FragColor.a = a = 0.95;
  }
  // (a pine: see PINE_TELL in trees3d.js. From here on a leaf as the others)
  bool pine = a > 14.0, plain = a > 3500.0 && a < 8000.0, box = a >= 8000.0, fern = a > 150.0 && a < 400.0;
  if (fern) sun2 = clamp(a / 50.0 - 4.0, 0.0, 1.0); // (only the full shade)
  // (plain: a spruce that is a flat picture)
  if (pine) gl_FragColor.a = a = 1.5;
  bool leaf = a > 1.2;
  // (a leaf that covers a part of its pixel says how much of it: its neighbours tell)
  if (a >= 0.0 && a < 0.999) for (int i = 0; i < 4; i++) leaf = leaf || texelFetch(tScene, clamp(I + ivec2(i < 2 ? i * 2 - 1 : 0, i > 1 ? i * 2 - 5 : 0), ivec2(0), textureSize(tScene, 0) - 1), 0).a > 1.2;
  bool lawn = !leaf && a > 0.915 && a < 0.975;
  // (the neighbours, unless they are far behind: a meadow seen between two boards of a wall is not on it.
  // On the ground the next row may be that much further)
  float dl = metres(deep(I - ivec2(1, 0))), dr = metres(deep(I + ivec2(1, 0))), db = metres(deep(I - ivec2(0, 1))), dt = metres(deep(I + ivec2(0, 1)));
  vec4 around = vec4(dl, dr, db, dt);
  float beyond = z * (1.01 + 0.5 * z * uEye.w) + 0.25;
  if (!leaf && a > (least < 0.9 ? least + 0.12 : 0.4) && a < 0.915) for (int i = 0; i < 4; i++) lawn = lawn || around[i] < beyond && abs(texelFetch(tScene, clamp(I + ivec2(i < 2 ? i * 2 - 1 : 0, i > 1 ? i * 2 - 5 : 0), ivec2(0), textureSize(tScene, 0) - 1), 0).a - 0.945) < 0.03;
  bool flat1 = a >= 0.975 && a < 1.2 && !land, hair = a > 1.04 && a < 1.12; // (flat1: water, or what says nothing; hair: no snow stays there, see animals.js)
  // ---- how it lies: the smaller step on each side
  // (beyond the picture: it goes on as it does)
  ivec2 last = textureSize(tScene, 0) - 1;
  if (I.x == 0) dl = 2.0 * z - dr;
  if (I.y == 0) db = 2.0 * z - dt;
  if (I.x == last.x) dr = 2.0 * z - dl;
  if (I.y == last.y) dt = 2.0 * z - db;
  // (a crack one pixel high between two pieces of the ground: the snow closes it)
  if (white > 0.004 && z > 1.05 * max(db, dt) && abs(db - dt) < 0.1 * db) {
    z = 0.5 * (db + dt);
    V0 = at(vUv, z);
    rel = uTurn * V0;
    kind = -1;
    leaf = flat1 = false;
  }
  vec2 px = 1.0 / vec2(textureSize(tScene, 0));
  vec3 X = abs(dr - z) < abs(z - dl) ? at(vUv + vec2(px.x, 0.0), dr) - V0 : V0 - at(vUv - vec2(px.x, 0.0), dl);
  vec3 Y = abs(dt - z) < abs(z - db) ? at(vUv + vec2(0.0, px.y), dt) - V0 : V0 - at(vUv - vec2(0.0, px.y), db);
  vec3 nv = normalize(cross(X, Y)), N = uTurn * nv;
  // (the near edge of another road: it is drawn a hair closer than the ground it lies on, so that the smaller step, down to
  // that ground, goes the wrong way: it would send back the sky, a white line. Not a steep road: that one goes on evenly)
  if (white < 0.004 && N.y < 0.9 && (kind == 0 || kind == 1 + ${layerOf('ASPHALT')}) &&
    abs(dt + db - 2.0 * z) + abs(dl + dr - 2.0 * z) > 0.3 * (abs(dt - db) + abs(dr - dl))) {
    N = uLie;
    nv = N * uTurn;
  }
  if (land) {
    N = lies0;
    nv = N * uTurn;
  }
  float up = N.y, facing = max(dot(nv, -V0) / max(length(V0), 1e-4), 0.02), foot = z * uEye.w;
  // (the joint between two boards of a wall: one point some centimetres in front of or behind both, while what
  // is above it stands right over what is below. No snow there: it would be white dots in rows)
  vec3 T1 = uTurn * (at(vUv + vec2(0.0, px.y), dt) - at(vUv - vec2(0.0, px.y), db));
  float off1 = abs(z - 0.5 * (db + dt));
  bool joint = up > 0.5 && T1.y > 0.8 * length(T1) && off1 > 0.3 * foot && off1 < 0.06 + 0.002 * z;
  // ---- the ground there: metres, and the road
  vec2 p = uEye.xy + rel.xz;
  vec2 ro = (rel.xz - uRoute.xy) / uRoute.z;
  vec4 way = all(greaterThan(ro, vec2(0.004))) && all(lessThan(ro, vec2(0.996))) ? textureLod(tRoute, ro, 0.0) : vec4(0.0);
  float lat = way.x, half1 = way.y, lanes = max(1.0, floor(way.w + 0.5)), known = step(0.9, way.w) * (1.0 - smoothstep(0.3, 1.0, abs(lat) - half1));
  if (uMe.w > 0.5) {
    // (the rider: only a little darker. Not the road under the wheels)
    vec3 q = abs(rel - uMe.xyz - vec3(0.0, 1.0, 0.0));
    // (the road that says it is one, or what is flat and close to its height: never the rider, or a
    // dry patch goes along under the wheels)
    if (q.y < 1.1 && max(q.x, q.z) < 1.15 && kind != 0 && kind != 1 + ${layerOf('ASPHALT')} && (known < 0.5 ? up < 0.97 : rel.y - uRoute.w - way.z > (up > 0.95 ? 0.4 : 0.035))) { gl_FragColor.rgb *= 1.0 - 0.12 * wet; return; }
  }
  // (torn: a leaf, a blade, a wire: no surface there that could shine)
  float bend = (abs(dl + dr - 2.0 * z) + abs(db + dt - 2.0 * z)) / (1.0 + 0.03 * z), torn = kind < 0 ? smoothstep(0.03, 0.1, bend) : 0.0;
  crag = crag || mixed1 && (bend > 0.003 || c.g > 1.12 * max(c.r, c.b)); // (not on a mossy roof: that one is flat, and not so green)
#ifdef MUTE
  // (leaves do not tell there: what is green, and torn; or greener, and not flat)
  if (a >= 0.0 && a < 0.905 && !lawn && c.g > mix(1.07, 1.015, torn) * max(c.r, c.b) && (torn > 0.5 || up < 0.93)) leaf = true;
#endif
  // (its own height: not what stands on it)
  float onWay = known * (1.0 - smoothstep(0.1, 0.35, abs(rel.y - uRoute.w - way.z))) * (1.0 - smoothstep(0.0, 0.25, abs(lat) - half1));
  bool told = kind == 0 || kind == 1 + ${layerOf('ASPHALT')};
  float road = told ? 1.0 : a < 0.905 && a >= 0.0 ? onWay * smoothstep(0.9, 0.97, up) : a > 0.0 && flat1 ? onWay * smoothstep(0.97, 0.99, up) : 0.0;
  bool water = flat1 && road < 0.5 && (up > 0.9985 || z > 60.0 && up > 0.97);
  // (how far inside the asphalt, whatever the road: unknown beyond the map)
  vec2 rim2 = vec2(lawn ? -9.0 : 9.0, 1.0);
  if (all(greaterThan(ro, vec2(0.004))) && all(lessThan(ro, vec2(0.996)))) rim2 = textureLod(tEdge, ro, 0.0).rg;
  float inside = rim2.x, keeps = rim2.y;
  // ---- the ground under the snow, read further apart (some two metres on each side): what lies
  // on it has no small step, no joint, no blade. One side alone where the other one is another
  // hill, or the sky. hollow: more than 0 where the ground around is higher
  float hollow = 0.0;
  bool laid = false;
  float above = 1e9; // (what is seen some twenty points higher)
  float bare = up; // (how it lies, seen from close: a stone is steep in a gentle slope)
  float held = 1.0; // (the ground beside a grass that says how steep it is there)
  if (white > 0.004 && !water && !hair && (leaf ? z < 60.0 : z < (land ? 700.0 : 4000.0))) {
    int R = int(clamp(2.0 / foot, 5.0 + 5.0 * smoothstep(120.0, 500.0, z), 20.0));
    vec2 q = px * float(R);
    float l6 = calm3(I - ivec2(R, 0)), r6 = calm3(I + ivec2(R, 0)), b6 = calm3(I - ivec2(0, R)), t6 = calm3(I + ivec2(0, R));
    if (I.y + R <= last.y) above = t6;
    // (a side that falls on a grass standing there: read as if it were ground, a wall would be level below each tuft)
    // (nothing to read where the ground itself, from one point to the next, is level and whole)
    if (!lawn && !leaf && road < 0.5 && z < 90.0 && (up < 0.985 || bend > 0.01)) for (int i = 0; i < 4; i++) {
      float b = texelFetch(tScene, clamp(I + ivec2(i < 2 ? i * 2 - 1 : 0, i > 1 ? i * 2 - 5 : 0) * R, ivec2(0), last), 0).a;
      if (b > 1.003 && b < 1.034) held = min(held, clamp((b - 1.005) / 0.03, 0.0, 1.0));
    }
    vec3 A = at(vUv - vec2(q.x, 0.0), l6) - V0, B = at(vUv + vec2(q.x, 0.0), r6) - V0, C = at(vUv - vec2(0.0, q.y), b6) - V0, D = at(vUv + vec2(0.0, q.y), t6) - V0;
    float la = length(A), lb = length(B), lc = length(C), ld = length(D);
    // (on a plane one over the distance goes evenly over the picture: what stands in front of
    // one side breaks that, and that side is left out. Both do: it is this point that stands out)
    vec4 w1 = abs(1.0 / vec4(l6, r6, b6, t6) - 1.0 / z) + 0.004 / z + 1e3 * vec4(lessThan(ivec4(I, last - I).xzyw, ivec4(R))); // (nor beyond the picture)
    bvec4 ok = lessThan(w1, 2.5 * w1.yxwz);
    vec3 X6 = (ok.y ? B : vec3(0.0)) - (ok.x ? A : vec3(0.0)), Y6 = (ok.w ? D : vec3(0.0)) - (ok.z ? C : vec3(0.0));
    vec3 m = land ? lies0 : uTurn * normalize(cross(X6, Y6));
    // (how far this point is from the plane of the others: a stone, a tuft; or a wall, a mast)
    vec4 far4 = mix(vec4(1e9), abs(vec4(dot(uTurn * A, m), dot(uTurn * B, m), dot(uTurn * C, m), dot(uTurn * D, m))), vec4(ok));
    float out1 = min(min(far4.x, far4.y), min(far4.z, far4.w));
    laid = leaf ? m.y > 0.8 && out1 < 0.15 : kind >= 0 || m.y > 0.35 && out1 < 0.25 + 0.006 * z;
    // (steep, and it goes on some points further, across and up or down: a wall, a stone, a hedge)
    if (laid && kind < 0 && up < 0.45 && m.y - up > 0.12 && z < 800.0) {
      float sx = abs(dr - z) < abs(z - dl) ? dr - z : z - dl, sy = abs(dt - z) < abs(z - db) ? dt - z : z - db, e3 = foot + 0.001 * z;
      float l3 = metres(deep(I - ivec2(3, 0))), r3 = metres(deep(I + ivec2(3, 0))), b3 = metres(deep(I - ivec2(0, 3))), t3 = metres(deep(I + ivec2(0, 3)));
      if (min(abs(r3 - z - 3.0 * sx), abs(z - l3 - 3.0 * sx)) < e3 && min(abs(t3 - z - 3.0 * sy), abs(z - b3 - 3.0 * sy)) < e3) laid = false;
    }
    // (the foot of what stands there, a hand high, is in the snow: so far above the ground in front)
    // (in front: a wall close to the eye goes on below, it is no foot. The lowest pixels of it too,
    // half wall and half ground, that lean as neither does: they would be a black line)
    if ((!laid || m.y < 0.85 && abs(up - m.y) > 0.06) && kind < 0 && !leaf && !lawn && z < 60.0 && (inside < -0.2 || inside > 8.9)) {
      float h = -(uTurn * C).y, front1 = dot(C, nv); // (the ground may rise a little toward the eye)
      if (h > -0.02 - clamp(0.3 * front1, 0.0, 0.05) && h < 0.1 + 0.02 * sin(7.0 * (p.x + p.y)) && lc < 0.4 * z && I.y >= R && (up > 0.5 || front1 > 0.012 + 0.2 * h)) {
        // (and it ends there, on that ground: a little lower comes the ground, close to it. The wall
        // goes on: what is in front is a step, a kerb, and hides its foot; or at once far before it)
        // (as far down as this point may stand above it: the ground that rises toward the eye hides some.
        // Less than its height more for each higher one: where it ends the snow thins out, not all at once)
        int low = min(3 * R / 5, int((0.6 * max(h, 0.0) + 0.05 + clamp(0.3 * front1, 0.0, 0.05)) / foot) + 2);
        float ends = dot(at(vUv - vec2(0.0, px.y * float(low)), metres(deep(I - ivec2(0, low)))) - V0, nv);
        if (up > 0.5 || ends > 0.006 + 0.0006 * z && ends < 0.75 * front1) {
          laid = true;
          m = vec3(0.0, 1.0, 0.0);
        }
      }
    }
    // (the tip of a tuft, not a tree)
    if (laid) leaf = false;
    if (laid) {
      // (beside the asphalt it is the ground, even where it is as flat as the road)
      if (!told || inside > -3.0) road *= smoothstep(-0.6, -0.25, inside);
      if (bend > 0.012 && kind != 0 && (inside < -0.15 || inside > 8.9 && !told)) road = 0.0;
      // (a brink: nothing to read there)
      N = m.y > 0.3 ? m : normalize(mix(m, vec3(0.0, 1.0, 0.0), 0.7));
      bare = kind > 0 && bend < 0.01 && z < 90.0 ? min(up + 0.08, N.y) : N.y;
      // (seen from the side, a crest: too little of it to say how steep it is)
      if (!land) bare += 0.35 * max(1.0 - smoothstep(0.03, 0.14, dot(N, -dir)), all(ok) ? 0.0 : smoothstep(40.0, 80.0, z));
      // (nor does the small step of the verge stay bare)
      bare += 0.4 * smoothstep(-2.4, -1.3, inside) * step(inside, 0.5);
      // (nor the earth between the tufts of a bank: what is read some way off is read on them)
      if (kind > 0 && z < 60.0 && kind != 1 + ${layerOf('ROCK')} && kind != 1 + ${layerOf('CLIFF')} && kind != 1 + ${layerOf('SCREE')}) bare = max(bare, min(up, 0.9)) + 0.7 * smoothstep(0.004, 0.03, bend) * (1.0 - smoothstep(20.0, 60.0, z));
      up = N.y;
      vec4 rise = vec4(dot(uTurn * A, N) / max(la, 1e-3), dot(uTurn * B, N) / max(lb, 1e-3), dot(uTurn * C, N) / max(lc, 1e-3), dot(uTurn * D, N) / max(ld, 1e-3)) * vec4(ok);
      hollow = clamp(dot(clamp(rise, -0.3, 0.3), vec4(1.6)), -1.0, 1.0) * smoothstep(0.7, 2.5, foot * float(R)) * (1.0 - smoothstep(250.0, 700.0, z));
    }
  }
  if (land && !laid && z < 4000.0) {
    laid = true;
    bare = up;
  }
  // (far away a point of the picture holds many stones and ripples: only how much they
  // spread the light is left of them, or it twinkles as one rides)
  float calm = smoothstep(3.0, 9.0, z), hazy = smoothstep(10.0, 28.0, z);
  // the soft patches of the asphalt (12.5 m, and once more much larger)
  vec2 p1 = vec2(0.6 * p.x - 0.8 * p.y, 0.8 * p.x + 0.6 * p.y);
  float lod = log2(max(foot / sqrt(facing), 1e-5) * 82.0);
  float big = textureLod(tPack, p1 / 62.5 + 0.31, max(lod - 2.3, 2.0)).a, mid = textureLod(tPack, p1 / 12.5, max(lod, 0.0)).a;
  // (where the wheels of the cars go: two lines in each lane, 72 cm on each side of its middle)
  float lane = 2.0 * half1 / lanes, line = abs(abs(mod(lat + half1, max(lane, 0.5)) - 0.5 * lane) - 0.72);
  float wheels = known * keeps * (1.0 - smoothstep(0.12, 0.46, line + 0.25 * (mid - 0.5))) * step(abs(lat), half1);
  vec3 v = -dir;
  float keep = 1.0; // (how much of the grain that the last pass lays is still seen)

  // ------------------------------------------------------------- wet ---
  if (wet > 0.004 && !water) {
    if (road > 0.02) {
      // (n: one surface, not the triangles it is made of)
      // what stands in its hollows: patches in the soft ones, more of it in the wheel tracks and
      // along the edges, nothing of it on a slope. It comes last, and goes last
      vec3 n = normalize(mix(N, uLie, max(0.94 * smoothstep(0.972, 0.996, dot(N, uLie)), calm * smoothstep(0.9, 0.96, dot(N, uLie)))));
      float edge = (1.0 - smoothstep(0.35, 1.3, inside)) * step(-0.6, inside), low = 0.62 * (mid - 0.5) + 0.75 * (big - 0.5) + 0.1 * wheels + 0.085 * edge;
      float level = smoothstep(0.9965, 0.9995, mix(up, n.y, calm)), pool = smoothstep(0.0, 0.05 + 0.6 * foot + 0.12 * calm, low - mix(0.34, 0.09, wet) - 0.13 * (1.0 - level)) * smoothstep(0.25, 0.7, wet) * road;
      float damp = clamp(wet * 1.7 + (low + 0.1) * 1.6 * (1.0 - wet), 0.0, 1.0) * road;
      c *= mix(1.0, mix(0.56, 0.42, pool), damp);
      // the grain of the asphalt, under a thin film
      float fine = 1.0 - smoothstep(0.004, 0.03, foot);
      vec4 g = textureLod(tPack, p / 3.125, max(lod + 2.0, 0.0));
      vec2 lean = (vec2(g.r, g.g) - 0.333) * 0.05 * (1.0 - pool) * fine;
      // (the drops: rings where water stands, a trace of them on the film)
      vec2 ring = vec2(0.0);
      if (uHow.z > 0.02 && z < 26.0) ring = rings(p, uHow.w) * (mix(0.4, 1.0, pool) * road * uHow.z * (1.0 - smoothstep(9.0, 26.0, z)));
      lean = (lean + ring * 0.07) * (1.0 - calm * mix(1.0, 0.75, pool));
      n = normalize(n + vec3(lean.x, 0.0, lean.y));
      float nv1 = clamp(dot(n, v), 0.0, 1.0), one = 1.0 - nv1, F = 0.02 + 0.98 * one * one * one * one * one;
      // (between the stones the film is broken: less of it is seen there)
      float film = damp * mix(0.24 + 0.3 * wet + 0.16 * wheels, 1.0, pool) * mix(1.0, 0.72 + 0.84 * g.r, fine * (1.0 - pool) * (1.0 - calm));
      F = mix(min(F * 1.6 + 0.02, 0.54), min(F, 0.9), pool) * film * (1.0 - 0.7 * white); // (melting snow breaks the film)
      if (F > 0.004) {
        vec3 r = reflect(dir, n);
        r.y = abs(r.y);
        vec4 hit = follow(V0 + nv * (0.004 + 0.0015 * z), normalize(r * uTurn), 0.5);
        // the further what it shows is from the road, the more its grain spreads it, upwards
        float wide = max(mix(0.3, 0.0, pool) * hit.z / (hit.z + z) * 9.0, mix(0.9 + 0.9 * calm, 1.4 * hazy, pool));
        vec3 m;
        if (pool < 0.98 || hazy > 0.0) {
          float h = 0.012 + 0.02 * wide;
          vec4 q = clamp(hit.xyxy + vec4(0.0, h, 0.0, -0.6 * h), vec4(0.004), vec4(0.996));
          m = (textureLod(tSoft, hit.xy, wide).rgb * 0.4 + textureLod(tSoft, q.xy, wide + 0.6).rgb * 0.35 + textureLod(tSoft, q.zw, wide + 0.3).rgb * 0.25);
        }
        if (pool > 0.02 && hazy < 1.0) {
          vec3 k = textureLod(tScene, hit.xy, 0.0).rgb;
          m = pool > 0.98 && hazy <= 0.0 ? k : mix(m, k, pool * (1.0 - hazy));
        }
        // (what the picture does not show: the sky, and what stands beside a road)
        if (hit.w < 1.0) {
          vec3 o = skyColor(vec3(r.x, max(r.y, 0.05), r.z)) * mix(0.45, 0.95, smoothstep(0.1, 0.6, r.y)), b = hit.z < 60.0 ? sideways(V0, normalize(r * uTurn)) : vec3(0.0);
          if (b.z > 0.0) o = mix(o, textureLod(tSoft, b.xy, 1.0 + wide).rgb, b.z);
          m = mix(o, m, hit.w);
        }
        c = mix(c, min(m, vec3(12.0)), F);
      }
      // (under an even sky a leaning surface shows the same grey: the side of a ring that faces
      // the eye sees higher up, where it is brighter, the other one lower)
      c *= 1.0 - 0.6 * clamp(dot(ring, normalize(dir.xz + 1e-4)), -1.0, 1.0);
      // the lamps, and the sun after the shower
      float rough = mix(0.34, 0.1, pool);
      if (uLampAt.w > 0.0) {
        vec3 l = uLampAt.xyz - rel, back = l - dyLampD.xyz * 0.95;
        // (seen from in front; the red one from behind)
        c += vec3(1.0, 0.93, 0.82) * min(glint(l, v, n, rough) * smoothstep(-0.2, 0.7, dot(-normalize(l), dyLampD.xyz)), 60.0) * 0.07 * uLampAt.w * film;
        c += vec3(1.0, 0.03, 0.012) * min(glint(back, v, n, rough) * smoothstep(-0.1, 0.5, dot(normalize(back), dyLampD.xyz)), 60.0) * 0.011 * uLampAt.w * film;
      }
      if (dySunC.g > 0.3) {
        vec3 h = normalize(SUN_AT + v);
        float q = clamp(dot(n, h), 0.0, 1.0), w = mix(0.26, 0.05, pool), w2 = w * w, k = q * q * (w2 * w2 - 1.0) + 1.0;
        c += dySunC.rgb * min(w2 * w2 / (3.1416 * k * k), 40.0) * F * 0.5 * smoothstep(0.1, 0.45, share) * max(SUN_AT.y, 0.0);
      }
      keep *= 1.0 - 0.85 * pool;
    }
    if (road < 0.98) {
      float one = 1.0 - facing, F = 0.02 + 0.5 * one * one * one * one * one, open1 = smoothstep(-0.1, 0.6, up);
      vec3 w = c;
      if (leaf || lawn || torn > 0.5) w = c * mix(1.0, 0.86, wet);
      else {
        // (a wall is only damp; a pavement, a roof and a car are wet)
        w = c * mix(1.0, mix(0.9, kind > 0 ? 0.72 : 0.66, open1), wet);
        vec3 r = reflect(dir, N);
        float gloss = kind > 0 ? 0.04 : mix(0.45, 0.06, smoothstep(0.9, 0.97, up)) * mix(1.0, 0.4, smoothstep(30.0, 110.0, z)); // (a roof, a car; flat: mostly ground)
        w += skyColor(vec3(r.x, max(r.y, 0.02), r.z)) * (min(F * 1.7, crag ? mix(0.07, 0.4, smoothstep(0.95, 0.99, up)) : 0.4) * gloss * sky1 * wet * smoothstep(-0.05, 0.25, r.y));
      }
      c = mix(w, c, road);
    }
  }

  // ----------------------------------------------------------- white ---
  if (white > 0.004 && !water) {
    // (on a crown its patches lie on two upright planes, not on the ground)
    float small;
    if (leaf) {
      vec4 q = vec4(p.x, rel.y + uEye.z, p.y, rel.y + uEye.z);
      float l = max(log2(max(foot, 1e-5) * 82.0), 0.0);
      mid = 0.5 + 0.7 * (textureLod(tPack, q.xy / 6.25, l + 1.0).a + textureLod(tPack, q.zw / 6.25 + 0.37, l + 1.0).a - 1.0);
      small = 0.5 + 0.7 * (textureLod(tPack, q.xy / 2.0833, l + 2.0).a + textureLod(tPack, q.zw / 2.0833 + 0.61, l + 2.0).a - 1.0);
    } else small = textureLod(tPack, p1 / 3.125 + 0.17, max(lod + 2.0, 0.0)).a;
    float patch1 = 0.5 * big + 0.3 * mid + 0.2 * small, L = dot(c, LUMA);
    float beside = 0.0, cover = 0.0, thick = 1.0, e = 0.05 + min(foot, 0.4);
    // (more and more of it: its patches grow, then join)
    float grown = white * 1.5 - 0.62;
    if (road > 0.02) {
      float side = inside;
      // white at its edges, thin and dirty between the wheels, bare under them
      float rim = 1.0 - smoothstep(0.1, 0.95, side + 1.5 * (mid - 0.5) + 0.7 * (small - 0.5)) * (told ? smoothstep(-2.4, -1.5, side) : 1.0), ridge = known > 0.5 ? mix(0.45 * smoothstep(0.5, 0.7, patch1), smoothstep(0.3, 0.75, line) * smoothstep(0.42, 0.62, patch1 + 0.05), keeps) : 0.7 * smoothstep(0.46, 0.66, patch1);
      cover = max(rim * smoothstep(0.1, 0.6, white), 0.55 * ridge * smoothstep(0.4, 1.0, white)) * (road < 0.98 ? 1.0 : road);
      thick = mix(0.35, 1.0, rim);
    }
    if (road < 0.98) {
      float k, tips = 0.0;
      if (leaf || lawn) {
        // on the branches: where nothing is above, a hand or two higher (seen there: what is
        // further away)
        float h = (leaf ? 0.14 : 0.035) + 0.004 * z, over = 0.0;
        for (int i = 1; i < 4; i++) {
          vec2 u = seenAt((rel + vec3(0.0, h * float(i), 0.0)) * uTurn);
          over += u.y > 1.0 ? 0.1 : 0.34 * smoothstep(0.04, 0.22 + 0.004 * z, metres(textureLod(tDepth, u, 0.0).r) - z);
        }
        tips = over;
        // (a pine: its snow lies along its needles, what is dark between them stays so: darker than what is around)
        // (plain: wider, one bough against the hollow beside it)
        if (pine) for (int i = 0; i < 4; i++) beside += 0.25 * min(dot(texelFetch(tScene, clamp(I + (plain ? 3 : 1) * ivec2(i < 2 ? i * 4 - 2 : 0, i > 1 ? i * 4 - 10 : 0), ivec2(0), last), 0).rgb, LUMA), 2.5 * L);
        k = pine ? 0.9 * smoothstep(0.25, 0.75, (box ? 0.6 * over + 1.4 * (small - 0.5) : 0.8 * over + 0.5 * (small - 0.5)) + (plain ? 0.6 : 0.55 * (0.25 + 0.75 * over)) * (min(L / max(beside, 1e-4), 1.8) - 1.0) + (plain ? 0.25 : 0.1))
          : leaf ? max((0.2 + 0.8 * over) * smoothstep(0.1, 0.5, over + 0.5 * (small - 0.5)) * 0.85, 0.32 * smoothstep(0.53, 0.65, 0.5 * (small + mid)))
          // (the grass is laid under it: one blanket beside the road, a few ends that come through)
          : max(mix(0.86, 0.98, smoothstep(-8.0, -2.0, inside)) * mix(0.9, 1.0, smoothstep(0.1, 0.6, over)) * mix(0.88, 1.0, smoothstep(0.36, 0.56, 0.6 * mid + 0.4 * big)), 0.97 * smoothstep(8.0, 30.0, z));
      }
      else if (laid) {
        // (the ground holds it until it is steep; ribs and rocks come out first)
        bool hard = kind == 1 + ${layerOf('ROCK')} || kind == 1 + ${layerOf('CLIFF')} || kind == 1 + ${layerOf('SCREE')};
        k = smoothstep(0.0, 0.16, bare + 0.2 * hollow + 0.3 * (small - 0.5) + 0.34 * (mid - 0.5) + 0.2 * (big - 0.5) - (hard ? 0.74 : 0.6));
      }
      else {
        bool goesOn = abs(above - z) < 0.2; // (the wall, higher up)
        k = joint && goesOn ? 0.0 : smoothstep(0.52, 0.8, up + 0.2 * (small - 0.5));
        // (and a little on its head: nothing above, the same thing below. Not where the wall goes
        // on: that is the gap between two of its boards)
        if (kind < 0 && z < 40.0 && !goesOn) {
          float t = metres(textureLod(tDepth, seenAt((rel + vec3(0.0, 0.045 + 0.02 * small, 0.0)) * uTurn), 0.0).r) - z, u = metres(textureLod(tDepth, seenAt((rel - vec3(0.0, 0.12, 0.0)) * uTurn), 0.0).r) - z;
          if (t > 0.6 && abs(u) < 0.15) k = max(k, 0.92);
        }
      }
      if (lawn && laid) k = max(k, 0.94);
      // (its dry ends come through, snow at the foot and between them; further away they go under)
      if (bare2 >= 0.0) k = 1.0 - bare2 * 0.8 * (1.0 - 0.8 * smoothstep(9.0, 30.0, z));
      // (grass on a bank or on a wall too steep for the snow: what lies there is what lies on the ground around it, no
      // blanket; it has a little on its tips)
      if (held < 0.95) k = min(k, smoothstep(0.0, 0.16, held + 0.4 * smoothstep(-2.4, -1.3, inside) * step(inside, 0.5) + 0.3 * (small - 0.5) + 0.34 * (mid - 0.5) + 0.2 * (big - 0.5) - 0.6));
      if (lawn && level1 < 0.95) {
        held = level1 + 0.4 * smoothstep(-2.4, -1.3, inside) * step(inside, 0.5) + 0.3 * (small - 0.5) + 0.34 * (mid - 0.5) + 0.2 * (big - 0.5);
        held = max(smoothstep(0.74, 0.9, held), smoothstep(0.82, 0.9, level1));
        // (between the two: white on its tips and bare below, no even grey over the whole of a leaf)
        k *= smoothstep(0.35, 0.65, held + 4.0 * held * (1.0 - held) * (0.7 * (tips - 0.5) + 0.3 * (small - 0.5)));
      }
      if (turf1 > 0.0) k = max(k, 0.95 * smoothstep(0.34, 0.62, turf1 + 0.4 * (small - 0.5) + 0.4 * (mid - 0.5)));
      float lies = smoothstep(-e, e, (patch1 - 0.5) * 0.9 + grown);
      // (dark woods far away: their floor is not seen, their crowns hold less)
      float wood = kind < 0 && !leaf && !lawn && z > 140.0 ? smoothstep(0.02, 0.12, (c.g - c.r) / max(c.g, 1e-3)) * (1.0 - smoothstep(0.03, 0.12, L / max(dot(dyAllK.rgb, LUMA), 1e-3))) : 0.0;
      k *= 1.0 - 0.55 * wood;
      cover = hair ? 0.0 : mix(k * lies, cover, road);
    }
    if (box) beside *= 2.6, L *= 2.6; // (its leaves are darker than needles: in the sun as well)
    if (cover > 0.003) {
      // its light: that of the sky and of the sun there. What was here says how dark the place is
      // (close to the eye it is one blanket: the small steps under it do not show)
      vec3 n = laid && road < 0.5 ? normalize(mix(N, vec3(0.0, 1.0, 0.0), 0.75 * (1.0 - smoothstep(10.0, 40.0, z)))) : pine || bare2 >= 0.0 ? normalize(mix(N, vec3(0.0, 1.0, 0.0), 0.8)) : N, sky = skyFrom(n); // (the needles of a pine face every way, not as the pieces do that carry them)
      // (dull: the whole sky lights it, no sun: as light as that sky, and lighter)
      float dull = 1.0 - smoothstep(0.35, 1.4, dot(dySunC.rgb, LUMA) / max(dot(sky, LUMA), 1e-4));
      // (a low sun meets the clumps on its branches from the side, and its needles are darker then; the fronds of a fern lie flat)
      float low1 = pine ? 1.0 - smoothstep(0.17, 0.5, SUN_AT.y) : 0.0;
      if (sun2 >= 0.0 && !fern) share = 0.05 + 0.45 * sun2;
      vec3 E = sky + dySunC.rgb * (max(dot(n, SUN_AT), (fern ? 0.25 : 0.8) * low1) * (dySunC.g < 0.6 ? 0.8 : smoothstep(0.05, 0.5, share)));
      // (and no needle says whether the sun comes there: its own light does)
      if (pine) E = mix(sky, E, mix(0.12, 1.0, smoothstep(0.06 - 0.04 * low1, 0.18 - 0.09 * low1, min(beside, 1.5 * L) * 3.1416 / max(dot(skyFrom(vec3(0.0, 1.0, 0.0)), LUMA), 1e-4))) * (fern ? sun2 : 1.0));
      vec4 folds = vec4(0.0, 0.0, 0.0, 1.0);
      if (laid && road < 0.5 && z < 900.0) {
        // (the wind: in the high open land above all)
        folds = snowFolds(p, max(foot / max(facing, 0.12), 0.8), 0.5 * mid + 0.25);
        folds.xyz *= mix(0.4, 1.0, smoothstep(700.0, 1700.0, uEye.z + rel.y)) * smoothstep(0.7, 1.0, white);
      }
      float flat0 = max(dot(skyFrom(vec3(0.0, 1.0, 0.0)), LUMA), 1e-4), seen = (laid ? dot(textureLod(tSoft, vUv, 2.0).rgb, LUMA) : L) * 3.1416 / flat0;
      // (what was here says how dark the place is: under a tree, against a wall. Bare earth is not a shade)
      float open1 = laid ? mix(0.84, 1.0, smoothstep(0.008, 0.075, seen)) : mix(leaf ? 0.76 : 0.55, 1.0, smoothstep(0.04, 0.5, seen / (leaf ? 0.07 : 0.11)));
      // the relief, when nothing throws a shadow: what faces up sees all of the sky, and the
      // side where the sun is behind the clouds is a little lighter; the hollows see less of it
      vec2 to = normalize(SUN_AT.xz + 1e-4);
      float form = 1.0 + 0.25 * dot(folds.xy, to);
      if (laid) {
        vec3 b = normalize(n - vec3(folds.x, 0.0, folds.y) * 0.8);
        form = mix(1.0 - 0.9 * dot(b - n, vec3(-to.x, 0.0, -to.y)) * 0.6, (0.5 + 0.5 * b.y) * (1.0 + 0.3 * dot(b.xz, to)) * 1.02, dull);
        form *= 1.0 - 0.3 * max(hollow, 0.0) + 0.08 * max(-hollow, 0.0);
      }
      vec3 lamp = vec3(0.0);
      if (uLampAt.w > 0.0) {
        vec3 l = rel - uLampAt.xyz;
        float q = max(length(l), 0.4), k = dot(l, dyLampD.xyz) / q;
        if (k > 0.4) lamp = vec3(1.0, 0.93, 0.82) * (uLampAt.w * (0.7 * smoothstep(0.955, 0.998, k) + 0.24 * smoothstep(0.8, 0.98, k) + 0.06 * smoothstep(0.4, 0.85, k)) * clamp(-dot(n, l) / q * 0.8 + 0.2, 0.0, 1.0) * 220.0 / (40.0 + q * q));
      }
      vec3 tone = ${SNOW_TONE} * mix(vec3(1.0), ${SNOW_BLUE}, 0.35) * (0.94 + 0.12 * small);
      tone *= mix(vec3(1.0), ${SNOW_SHADE}, clamp(0.5 * folds.z + 0.4 * max(hollow, 0.0), 0.0, 0.5)) * mix(vec3(1.0), vec3(1.66, 1.7, 1.78), dull);
      tone *= mix(mix(vec3(1.0), ${SNOW_DIRT}, 0.75) * 0.72, vec3(1.0), thick);
      vec3 snow = tone * (E * open1 * form + lamp) * 0.35;
      c = mix(c, snow, cover * (0.55 + 0.45 * min(1.0, white * 1.3)));
      keep *= 1.0 - cover;
      share = mix(share, 0.1, cover);
    }
  }

  // ---- the rain and the snow in the air
  float far1 = 1.0 - exp(-uAir.x * max(z - 12.0, 0.0));
  c = mix(c, skyColor(vec3(dir.x, max(dir.y, 0.0), dir.z)), far1);
  keep *= 1.0 - far1;
  gl_FragColor.rgb = c;
  // (what lies there, told again: less and less of its own grain)
  if (kind >= 0) {
    uint b = kind == 0 ? uint(float(bits) * keep + 0.5) : (bits & 8u) | uint(float(bits & 7u) * keep + 0.5);
    gl_FragColor.a = keep < 0.12 ? 0.9 * share : -uintBitsToFloat(uint(113 + kind) << 23 | b << 19 | uint(clamp(share, 0.0, 0.9) * 70.0) << 13);
  } else if (keep < 0.5 && a > 0.905) gl_FragColor.a = 0.95; // (white leaves keep the light touch of the shades)
}`;

// ------------------------------------------------------------- what falls ---
// Drops or flakes: one small strip each, in three boxes around the eye, one within the
// other, that go on for ever (what leaves by one side comes in by the other). As long as they move while the
// shutter is open, seen from an eye that moves too. Laid over the picture of the screen, at each one.
export const FALL_VERT = `
${DAY_GLSL}
attribute vec4 aSeed; // where in its box; w: its size and its own way
uniform vec3 uBox[3];  // its sizes (across, up, along)
uniform vec3 uOff[3];  // how far it has gone (in boxes, with the eye)
uniform vec3 uShift[3];// its middle, from the eye (m)
uniform vec3 uGo[3];   // how fast it goes, seen from the eye (m/s)
uniform mat3 uView;
uniform vec4 uProj;
uniform vec4 uKind;    // snow; how much of it falls; the shutter (s); time (s)
uniform vec4 uScreen;  // its size; pixels in a metre one metre away; how bright the eye makes it
uniform vec4 uFitCam;  // the screen in the landscape; its projection: 10, 14
uniform vec4 uLampAt;  // the lamp from the eye; w
uniform vec4 uRiderAt; // how far the rider is (m), 1: drawn apart
uniform highp sampler2D tDepth;
uniform sampler2D tEye;
varying vec4 vIn;
varying vec4 vCol;
varying float vBehind;
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
FILM
void main() {
  int k = int(aSeed.w * 2.999);
  float own = fract(aSeed.w * 2.999), snow = uKind.x;
  vec3 B = uBox[k], q = fract(aSeed.xyz + uOff[k]) - 0.5, m = uShift[k] + q * B;
  vec3 go = uGo[k];
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vIn = vCol = vec4(0.0);
  vBehind = 0.0;
  // (as many as it takes: they come one after the other)
  if (fract(aSeed.x * 7.31 + aSeed.z * 3.7) > uKind.y) return;
  if (snow > 0.5) {
    // (a flake swings as it falls)
    float t = uKind.w, a = own * 6.2832;
    vec3 w = vec3(sin(t * 1.3 + a) + 0.5 * sin(t * 2.9 + 3.0 * a), 0.35 * sin(t * 1.9 + 2.0 * a), cos(t * 1.1 + 1.7 * a) + 0.5 * sin(t * 2.3 + 5.0 * a));
    m += w * 0.16;
    go += vec3(cos(t * 1.3 + a) * 1.3, 0.0, -sin(t * 1.1 + 1.7 * a) * 1.1) * 0.16;
  }
  vec3 h = uView * m, e = uView * (m - go * uKind.z);
  if (h.z > -0.35 || e.z > -0.35) return;
  vec2 S = uScreen.xy, a = (h.xy * uProj.xy / -h.z - uProj.zw), b = (e.xy * uProj.xy / -e.z - uProj.zw);
  if (max(a.x, b.x) < -1.05 || min(a.x, b.x) > 1.05 || max(a.y, b.y) < -1.05 || min(a.y, b.y) > 1.05) return;
  float z = -h.z, wide = snow > 0.5 ? (0.0032 + 0.0042 * own * own) * (1.0 + 0.5 * float(k)) : 0.0011 + 0.0007 * own + 0.0011 * float(k);
  // ---- its width: never under a pixel, but paler; out of focus close to the eye
  float r = wide * uScreen.z / z, blur = snow > 0.5 ? 0.0042 * uScreen.z * max(0.0, 1.0 / z - 0.3) : 0.0012 * uScreen.z * max(0.0, 1.0 / z - 0.4), least = snow > 0.5 ? 0.85 : 0.62;
  float w = max(sqrt(r * r + blur * blur), least), pale = min(1.0, r / w);
  vec2 A = a * 0.5 * S, C = b * 0.5 * S, d = A - C;
  float l = length(d);
  d = l > 0.01 ? d / l : vec2(0.0, 1.0);
  float ends = snow > 0.5 ? w : 0.0, long1 = l + 2.0 * ends;
  vec2 at = mix(C - d * ends, A + d * ends, position.y) + vec2(d.y, -d.x) * position.x * (w + 0.5);
  vIn = vec4(position.x * (w + 0.5), position.y * long1, w, long1);
  // ---- hidden by the landscape
  vec2 uv = (position.y > 0.5 ? a : b) * uFitCam.xy * 0.5 + 0.5;
  float behind = uFitCam.w / max(textureLod(tDepth, uv, 0.0).r + uFitCam.z, 1e-9), far1 = position.y > 0.5 ? z : -e.z;
  vBehind = uRiderAt.y > 0.5 && z > uRiderAt.x ? 1.0 : 0.0;
  float seen = 1.0 - smoothstep(-0.2, 0.3 + 0.03 * z, far1 - behind);
  // (none comes from nothing at the side of its box)
  vec3 o = 1.0 - smoothstep(vec3(0.4), vec3(0.5), abs(q));
  seen *= o.x * o.y * o.z * smoothstep(0.35, 0.9, z);
  // (a flake that goes by fast is spread over its way)
  float much = snow > 0.5 ? 0.92 * pow(pale, 0.8) * mix(1.0, 2.0 * w / long1, 0.55) : (0.4 - 0.07 * float(k)) * pow(pale, 0.6) * mix(1.0, 0.55, clamp(uLampAt.w, 0.0, 1.0));
  // ---- its light: a drop shows the sky, a flake takes that of all around. And the lamp
  vec3 light = snow > 0.5 ? mix(dyLow.rgb, dyTop.rgb, 0.5) * 0.9 : mix(dyLow.rgb, dyTop.rgb, 0.35) * 1.08;
  if (uLampAt.w > 0.0) {
    vec3 q1 = m - uLampAt.xyz;
    float n = max(length(q1), 0.5), c = dot(q1, dyLampD.xyz) / n, beam = (0.7 * smoothstep(0.94, 0.998, c) + 0.3 * smoothstep(0.75, 0.98, c)) * uLampAt.w * 60.0 / (6.0 + n * n);
    light += vec3(1.0, 0.93, 0.82) * beam * (snow > 0.5 ? 0.12 : 0.2);
    much *= 1.0 + 0.8 * min(beam, 1.0);
  }
  vec3 x = film(light * uScreen.w * clamp(sqrt(0.24 / exp(textureLod(tEye, vec2(0.5), 0.0).r)), 0.75, 3.0));
  vCol = vec4(mix(1.055 * pow(clamp(x, 0.0, 1.0), vec3(0.41667)) - 0.055, x * 12.92, step(x, vec3(0.0031))), clamp(much, 0.0, 1.0) * seen);
  gl_Position = vec4(at / (0.5 * S), 0.0, 1.0);
}`;
export const FALL_FRAG = `
varying vec4 vIn;
varying vec4 vCol;
varying float vBehind;
uniform vec4 uKind;
uniform sampler2D tRider;
uniform ivec4 uRider;
void main() {
  float w = vIn.z, a;
  if (uKind.x > 0.5) {
    // (a soft ball, drawn out along its way)
    vec2 p = vec2(vIn.x, vIn.y - clamp(vIn.y, w, max(vIn.w - w, w)));
    a = 1.0 - smoothstep(0.25 * w, w + 0.5, length(p));
  } else a = clamp(w + 0.5 - abs(vIn.x), 0.0, 1.0) * smoothstep(0.0, 0.35, vIn.y / vIn.w) * smoothstep(1.0, 0.8, vIn.y / vIn.w);
  a *= vCol.a;
  if (vBehind > 0.5) {
    ivec2 at = ivec2(gl_FragCoord.xy) - uRider.xy;
    if (all(greaterThanEqual(at, ivec2(0))) && all(lessThan(at, uRider.zw))) a *= 1.0 - min(texelFetch(tRider, at, 0).a, 1.0);
  }
  gl_FragColor = vec4(vCol.rgb, a);
}`;

// The rider in the wet road, when it is drawn apart: its own picture upside down from where the
// wheels stand, drawn out by the grain of the road, and less and less of it.
export const MIRROR_VERT = `
uniform vec4 uAt;     // where the wheels stand, and the height it covers (pixels)
uniform vec4 uRider;  // its part of the screen
uniform vec4 uScreen; // the size of the screen; how much; how bright the eye makes it
void main() {
  float x = uRider.x + (position.x * 0.5 + 0.5) * uRider.z, y = uAt.y - (1.0 - position.y) * uAt.z;
  gl_Position = vec4(vec2(x, y) / uScreen.xy * 2.0 - 1.0, 0.0, 1.0);
}`;
export const MIRROR_FRAG = `
uniform sampler2D tRider;
uniform sampler2D tEye;
uniform vec4 uAt;
uniform vec4 uRider;
uniform vec4 uScreen;
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
FILM
void main() {
  ivec2 I = ivec2(gl_FragCoord.xy);
  float down = uAt.y - gl_FragCoord.y, k = down / uAt.z, wide = 1.0 + 0.09 * down;
  vec4 sum = vec4(0.0);
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  for (int i = 0; i < 6; i++) {
    float o = (float(i) + grain) / 3.0 - 1.0;
    ivec2 p = ivec2(gl_FragCoord.x + o * o * o * 0.3 * wide, uAt.y + down + o * wide) - ivec2(uRider.xy);
    if (all(greaterThanEqual(p, ivec2(0))) && all(lessThan(p, ivec2(uRider.zw)))) sum += min(texelFetch(tRider, p, 0), vec4(8.0));
  }
  sum /= 6.0;
  // (what covers it in its own picture is not under it)
  ivec2 q = I - ivec2(uRider.xy);
  float free = 1.0;
  if (all(greaterThanEqual(q, ivec2(0))) && all(lessThan(q, ivec2(uRider.zw)))) free = 1.0 - min(texelFetch(tRider, q, 0).a, 1.0);
  float a = min(sum.a, 1.0) * free * uScreen.z * (1.0 - smoothstep(0.35, 1.0, k)) * smoothstep(0.0, 3.0, down);
  if (a < 0.003) discard;
  vec3 x = film(sum.rgb / max(sum.a, 1e-3) * uScreen.w * clamp(sqrt(0.24 / exp(textureLod(tEye, vec2(0.5), 0.0).r)), 0.75, 3.0));
  gl_FragColor = sRGBTransferOETF(vec4(clamp(x, 0.0, 1.0), 1.0));
  gl_FragColor.a = a;
}`;
