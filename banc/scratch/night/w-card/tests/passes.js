// (area card) the passes at the size of the screen: base2's and mine, on the same landscapes seen by an eye that moves
import * as THREE from 'three';
import { Pipeline as New } from 'proj/world/pipeline.js';
import { reversed } from 'proj/world/temporal.js';
import { Pipeline as Old } from 'proj/world/pipeline-old.js';
window.passes = (W, H, scale, shade) => {
  const R = new THREE.WebGLRenderer({ antialias: false, reversedDepthBuffer: true, preserveDrawingBuffer: true });
  R.setPixelRatio(1); R.setSize(W, H, false);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(50, W / H, 0.1, 30000), land = cam.clone();
  scene.background = new THREE.Color(0.4, 0.6, 0.9);
  const n = 256, d = new Uint8Array(n * n * 4);
  let s = 5;
  for (let i = 0; i < n * n * 4; i++) { s = (s * 16807) % 2147483647; d[i] = 60 + (s % 130); }
  const tex = new THREE.DataTexture(d, n, n); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(200, 200); tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshBasicMaterial({ map: tex }));
  ground.rotation.x = -Math.PI / 2; scene.add(ground);
  for (let i = 0; i < 160; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.2 + (i % 5), 1 + (i % 9), 0.2 + (i % 3)), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color().setHSL((i * 0.37) % 1, 0.7, 0.4) })); const x = ((i * 37) % 60) - 30; b.position.set(x < 0 ? x - 3.5 : x + 3.5, 1, 10 - ((i * 53) % 160)); scene.add(b); }
  const mk = (P) => { const p = new P(R, { shade, temporal: true, thrifty: true }); p.alone = false; p.setSize(W, H, scale); return p; };
  const pipes = [mk(Old), mk(New)], sun = new THREE.Vector3(0.4, 0.7, 0.5).normalize(), gl = R.getContext(), px = [new Uint8Array(W * H * 4), new Uint8Array(W * H * 4)], out = [];
  const pose = (c, t) => { c.position.set(Math.sin(t * 0.05) * 0.6, 2.3 + 0.1 * Math.sin(t * 0.07), 8 - t * 0.13); c.rotation.set(-0.14, Math.sin(t * 0.03) * 0.25, 0, 'YXZ'); c.updateMatrixWorld(); };
  reversed(cam); reversed(land);
  let moves = 0, looks = 0;
  for (let k = 0; k < 14; k++) {
    // two pictures of the screen for each landscape; the last ones: a pause
    const at = Math.min(k * 2, 20), T = [], fit = pipes.map((p) => { const Hh = p.temporal.both[0]; return [W / Hh.width, H / Hh.height]; })[0];
    pipes.forEach((p) => {
      pose(land, at);
      land.projectionMatrix.copy(cam.projectionMatrix);
      land.projectionMatrix.elements[0] *= fit[0]; land.projectionMatrix.elements[5] *= fit[1];
      land.projectionMatrixInverse.copy(land.projectionMatrix).invert();
      p.open(); p.part(scene, land, true); p.close(land, sun, k ? 0.033 : null, fit);
    });
    for (const j of [0, 1]) {
      pose(cam, Math.min(at + j, 20));
      pipes.forEach((p, i) => { p.view(cam, null); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px[i]); });
      let max = 0, sum = 0, many = 0, edge = 0;
      for (let i = 0; i < px[0].length; i++) { const e = Math.abs(px[0][i] - px[1][i]); if (e > max) max = e; sum += e; if (e > 4) many++; }
      looks++;
      out.push([k, j, pipes[1].mats.view.uniforms.uMoves.value, pipes[1].temporal.mat.uniforms.uStill.value, max, +(sum / px[0].length).toFixed(4), many]);
      if (k === 6) { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); for (const i of [0, 1]) { const im = g.createImageData(W, H); for (let y = 0; y < H; y++) im.data.set(px[i].subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4); g.putImageData(im, 0, 0); (window.shots = window.shots || {})[`${j}${i ? 'new' : 'old'}`] = c.toDataURL('image/png'); } }
    }
  }
  return out;
};
window.ready3 = true;
