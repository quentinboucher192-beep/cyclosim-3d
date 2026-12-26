// All the variants of the ground's program compile: with and without photo, roads, cover, near and far.
import './bench.js';
import * as THREE from 'three';
import { gmX } from 'proj/world/terrain-x.js';
import { sideRoadGLSL } from 'proj/world/sideroads.js';
window.cost = (spec) => {
  const W = window.W, R = W.renderer, bad = [], rows = [];
  window.shot(spec);
  let cur = '';
  R.debug.checkShaderErrors = true;
  R.debug.onShaderError = (g, p, vs, fs) => bad.push(cur + ': ' + ((g.getShaderInfoLog(fs) || g.getShaderInfoLog(vs) || g.getProgramInfoLog(p) || '').slice(0, 400)));
  const tex = new THREE.DataTexture(new Uint8Array([90, 110, 60, 255]), 1, 1); tex.needsUpdate = true;
  const g = new THREE.PlaneGeometry(4, 4); g.rotateX(-Math.PI / 2);
  g.setAttribute('aBed', new THREE.Float32BufferAttribute(new Float32Array(8), 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(12).fill(0.3), 3));
  const cam = W.two.land, rt = new THREE.WebGLRenderTarget(16, 16);
  const kept = W.scene.children.filter((o) => !o.isLight && o.visible);
  kept.forEach((o) => { let l = false; o.traverse((x) => { if (x.isLight) l = true; }); if (!l) o.visible = false; });
  for (const map of [null, tex]) for (const C of map ? [0, 2] : [0]) for (const roads of [null, { glsl: sideRoadGLSL(), tex, C: 1 }]) for (const cover of [null, tex]) for (const far of [false, true]) {
    const m = gmX({ map, C, roads, cover, far }), o = new THREE.Mesh(g, m);
    cur = m.customProgramCacheKey();
    const p = new THREE.Vector3(0, 0, -6).applyMatrix4(cam.matrixWorld);
    o.position.copy(p); o.frustumCulled = false; o.receiveShadow = true;
    W.scene.add(o); R.setRenderTarget(rt); R.render(W.scene, cam); R.setRenderTarget(null); W.scene.remove(o);
    rows.push({ k: cur, ms: 0, share: 0 });
  }
  return { w: 16, h: 16, rows, bad, pic: 'a,' };
};
