// Rivers and lakes (IGN BD TOPO): a living water surface that ripples,
// flows, reflects the sky (more at grazing angles) and sparkles in the sun.
import * as THREE from 'three';
import { HORIZON } from './sky.js';

const vert = `
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
attribute float aRiver;
varying vec3 vWP;
varying float vRiver;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  vRiver = aRiver;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;

const frag = `
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
uniform float uTime;
uniform vec3 uSun;
uniform vec3 uSky;
uniform vec3 uHorizon;
uniform float uSunK;
varying vec3 vWP;
varying float vRiver;
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y); }
// height of the ripples (rivers: faster, stretched along the flow)
float wave(vec2 p, float t){
  float s = 0.0;
  s += vn(p * 0.35 + vec2(t * 0.25, t * 0.18)) * 0.5;
  s += vn(p * 0.9 - vec2(t * 0.45, -t * 0.3)) * 0.3;
  s += vn(p * 2.3 + vec2(-t * 0.8, t * 0.6)) * 0.14;
  s += vn(p * 5.1 + vec2(t * 1.4, t * 1.1)) * 0.06;
  return s;
}
void main() {
  #include <logdepthbuf_fragment>
  float t = uTime * mix(1.0, 2.2, vRiver);
  vec2 p = vWP.xz;
  float e = 0.15;
  float h0 = wave(p, t);
  float hx = wave(p + vec2(e, 0.0), t), hz = wave(p + vec2(0.0, e), t);
  // (calm lake, livelier river)
  float k = mix(0.2, 0.42, vRiver);
  vec3 n = normalize(vec3(-(hx - h0) / e * k, 1.0, -(hz - h0) / e * k));
  vec3 V = normalize(cameraPosition - vWP);
  float ndv = max(dot(n, V), 0.0);
  float fres = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, n);
  vec3 sky = mix(uHorizon, uSky, smoothstep(0.0, 0.45, R.y));
  // lake: deep green-blue; alpine river: milky glacier water
  vec3 deep = mix(vec3(0.018, 0.05, 0.045), vec3(0.09, 0.12, 0.11), vRiver);
  // (the sky seen in the water is darker than the sky: a mirror under trees
  // and mountains)
  vec3 col = mix(deep, sky * 0.72, clamp(fres * 1.1, 0.0, 0.85));
  // the sun sparkles on the ripples
  float sp = pow(max(dot(R, uSun), 0.0), 600.0) * 6.0 + pow(max(dot(R, uSun), 0.0), 60.0) * 0.18;
  col += vec3(1.0, 0.95, 0.82) * sp * uSunK;
  // white water in fast rivers, here and there
  float foam = smoothstep(0.78, 0.92, vn(p * vec2(0.6, 0.6) + vec2(t * 0.9, t * 0.7)) * h0 * 1.6) * vRiver;
  col = mix(col, vec3(0.7, 0.74, 0.74), foam * 0.35);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// A lake is flat: at the level that covers most of the ground inside it
// (85th percentile of the heights sampled inside its outline).
function lakeLevel(field, p, info) {
  const m = p.length / 2;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let k = 0; k < m; k++) {
    x0 = Math.min(x0, p[k * 2]);
    x1 = Math.max(x1, p[k * 2]);
    z0 = Math.min(z0, p[k * 2 + 1]);
    z1 = Math.max(z1, p[k * 2 + 1]);
  }
  const step = Math.max(4, Math.sqrt(((x1 - x0) * (z1 - z0)) / 400));
  const hs = [];
  for (let z = z0 + step / 2; z < z1; z += step) {
    for (let x = x0 + step / 2; x < x1; x += step) {
      let inside = false;
      for (let k = 0, j = m - 1; k < m; j = k++) {
        const az = p[k * 2 + 1], bz = p[j * 2 + 1];
        if (az > z !== bz > z && x < ((p[j * 2] - p[k * 2]) * (z - az)) / (bz - az) + p[k * 2]) inside = !inside;
      }
      if (inside) hs.push(field.height(x, z, info));
    }
  }
  if (hs.length < 3) for (let k = 0; k < m; k++) hs.push(field.height(p[k * 2], p[k * 2 + 1], info));
  hs.sort((a, b) => a - b);
  return hs[Math.min(hs.length - 1, Math.floor(hs.length * 0.85))];
}

export class Water {
  constructor(scene, field, list, sunDir) {
    this.scene = scene;
    this.mesh = null;
    if (!list || !list.length) return;
    const pos = [], river = [], idx = [];
    const info = {};
    for (const w of list) {
      const m = w.pts.length / 2;
      const contour = [];
      for (let k = 0; k < m; k++) contour.push(new THREE.Vector2(w.pts[k * 2], w.pts[k * 2 + 1]));
      let tris;
      try {
        tris = THREE.ShapeUtils.triangulateShape(contour, []);
      } catch {
        continue;
      }
      if (!tris.length) continue;
      const base = pos.length / 3;
      // a lake is flat (its lowest shore); a river follows its banks down
      let flat = null;
      if (w.kind === 'l') flat = lakeLevel(field, w.pts, info);
      for (let k = 0; k < m; k++) {
        const x = w.pts[k * 2], z = w.pts[k * 2 + 1];
        // (under a bridge, the bed of the river, not the road's embankment)
        let h = flat;
        if (h == null) {
          h = field.height(x, z, info) + 0.3;
          if (info.d < 9) h = field.height(x, z, null, true) - 0.6;
        } else h += 0.2;
        pos.push(x, h, z);
        river.push(w.kind === 'r' ? 1 : 0);
      }
      for (const [a, b, c] of tris) idx.push(base + a, base + c, base + b);
    }
    if (!idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aRiver', new THREE.Float32BufferAttribute(river, 1));
    g.setIndex(idx);
    g.computeBoundingSphere();
    this.uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uSun: { value: sunDir.clone().normalize() },
        uSky: { value: new THREE.Color('#6f93c4') },
        uHorizon: { value: HORIZON.clone() },
        uSunK: { value: 1 },
      },
    ]);
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag, fog: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.receiveShadow = false;
    scene.add(this.mesh);
  }

  update(time, sunK = 1) {
    if (!this.mesh) return;
    this.uniforms.uTime.value = time;
    this.uniforms.uSunK.value = sunK;
  }

  dispose() {
    if (!this.mesh) return;
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
