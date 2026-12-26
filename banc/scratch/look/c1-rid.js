// The rider close by, points as they are: the garage with every bike, then a ride with others.
import * as THREE from 'three';
import './bench.js';
import { RiderPreview as Preview } from 'proj/world/preview.js';
import { BIKES } from 'proj/world/bike3d.js';
import * as riders from 'proj/world/rider.js';
const own = performance.now; let T = own.call(performance);
const frozen = () => { performance.now = () => (T += 0.02); }, free = () => { performance.now = own; };
const b64 = (a) => { let s = ''; for (let k = 0; k < a.length; k += 32768) s += String.fromCharCode.apply(null, a.subarray(k, k + 32768)); return btoa(s); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const COLORS = ['#b5121b', '#1e2a3a', '#f2f2f2', '#e8c21a', '#0b6b4f'];
const LOOKS = (i, model) => ({ jersey: ['#b5121b', '#1d4ed8', '#f5f5f5', '#f2c200'][i % 4], helmet: ['#ffffff', '#111111', '#d02020'][i % 3], bike: COLORS[i % 5], skin: ['#c98d6b', '#6b4a38', '#e6b99a'][i % 3], position: ['hoods', 'drops', 'tops'][i % 3], model });
const calls = () => { const r = calls.r.info.render; return r.calls; };
window.garage = async (w, h, from, to) => {
  const box = document.getElementById('box'); box.style.width = w + 'px'; box.style.height = h + 'px';
  const main = document.createElement('div'); main.id = 'main'; main.style.cssText = 'height:700px;overflow:auto'; document.body.append(main); main.append(box);
  const out = [], errors = [], P = new Preview((e) => errors.push('' + (e.stack || e))); window.P = P;
  P.attach(box, LOOKS(0, BIKES[from]), null); 
  for (let i = 0; i < 1200 && !(P.rider && P.done >= P.steps.length); i++) await wait(50);
  P._go = () => {}; const gl = P.renderer.getContext(); await wait(1500);
  const list = BIKES.slice(from, to);
  for (const [i, m] of list.entries()) {
    P.setLook(LOOKS(i, m));
    for (let k = 0; k < 600 && (P._changing || P.model !== m); k++) await wait(20);
    P.idle = -1e9; P.rider.time = 0; P.rider.bike.screen.age = 0;
    for (const [j, a] of [2.2, -0.9, 0.05].entries()) {
      P.angle = a; P.rider.crankAngle = 0.4 + i + j; P.rider.wheelAngle = i * 0.7 + j; P.rider._seed = 1; P.rider._standTimer = 4; P.rider.standing = false; P.rider.bike.shutter = 1 / 60;
      frozen();
      if (j === 1) { const u = P.rider.update; P.rider.update = function (dt) { u.call(this, dt, 0.5, 60, { grade: 0, power: 100 }); }; P.frame(0); P.frame(0); delete P.rider.update; } else { P.frame(0); P.frame(0); }
      free();
      const W0 = gl.drawingBufferWidth, H0 = gl.drawingBufferHeight, px = new Uint8Array(W0 * H0 * 4); gl.readPixels(0, 0, W0, H0, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let e; while ((e = gl.getError())) errors.push(m + j + ':' + e);
      out.push([m + j, b64(px), P.renderer.info.render.calls]);
    }
  }
  if (from === 0) { // (the card is lost, the garage comes back)
    const E = gl.getExtension('WEBGL_lose_context'), look = LOOKS(2, 'chrono'); E.loseContext(); await wait(500); P.attach(box, look, null); await wait(300);
    for (let i = 0; i < 1200 && !(P.renderer && P.renderer.getContext() !== gl && P.rider && P.done >= P.steps.length); i++) await wait(50);
    await wait(1000); const g2 = P.renderer.getContext(); P.idle = -1e9; P.angle = 2.2; P.rider.time = 0; P.rider.crankAngle = 1; P.rider.wheelAngle = 1; P.rider._standTimer = 4; P.rider.bike.shutter = 1 / 60; P.rider.bike.screen.age = 0;
    frozen(); P.frame(0); P.frame(0); free(); const px = new Uint8Array(g2.drawingBufferWidth * g2.drawingBufferHeight * 4); g2.readPixels(0, 0, g2.drawingBufferWidth, g2.drawingBufferHeight, g2.RGBA, g2.UNSIGNED_BYTE, px); out.push(['lost' + (g2 !== gl), b64(px), g2.getError()]);
  }
  return { out, errors, size: [480, 480] };
};
window.ride = async (w, h, quality, others, opts = {}) => {
  await window.look({ demo: 0, km: 1, quality, w, h, opts });
  const W = window.W, gl = W.renderer.getContext(), out = [], errors = []; W.pace = null; W.pipe.setSize(w, h, 1);
  const models = ['route', 'aigle', 'chrono', 'pignonfixe'];
  await riders.preloadRider(quality, models);
  const shoot = (name) => { const a = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a); let e; while ((e = gl.getError())) errors.push(name + ':' + e); out.push([name, b64(a), 0]); };
  const states = (n) => Array.from({ length: n }, (_, i) => ({ s: W.s + [3, 9, 25, 60, -2, 5, 7, 12, 15, 18][i], speed: 8, cadence: 80 + i, side: i % 2 ? 0.8 : -0.8, shown: 1 }));
  const go = async (name, speed, n = 0) => {
    for (const mode of ['chase', 'side', 'front', 'drone', 'fpv']) {
      W.cameraMode = mode; W.autoTimer = 0; W.time = 100;
      frozen(); W.setState(W.s, speed, 85, 220); W.snap(); W.update(0.05, { sync: true }); if (n) W.ghosts.move(states(n), 0.05); W.render(); free();
      await wait(30);
      for (let i = 0; i < 3; i++) { frozen(); T = 1e6 + out.length * 16; W.setState(W.s + speed * 0.02, speed, 85, 220); W.update(0.016); if (n) W.ghosts.move(states(n), 0.016); W.render(); free(); }
      shoot(name + '-' + mode);
    }
  };
  await go('warm', 8); out.length = 0;
  await go('fast', 8); await go('slow', 0.6);
  for (const m of models.slice(1, 3)) { const old = W.rider.setBike({ bike: '#1d4ed8', model: m }, W.envRT ? W.envRT.texture : W.env && W.env.texture); W.update(0.016); W.render(); old.dispose(); await go(m, 8); }
  W.rider.setLook(LOOKS(3, 'chrono')); await go('kit', 8);
  if (others) {
    W.ghostOpacity = 1; const ok = await W.setGhosts(Array.from({ length: others }, (_, i) => LOOKS(i, i % 3 ? undefined : models[(i / 3) | 0]))); out.push(['ok' + ok, '', 0]);
    if (W.ghosts) { W.ghosts.opacity = 1; await go('others', 8, others); await go('others2', 8, others); }
  }
  return { out: out.filter((o) => o[1]), errors, size: [w, h], ghosts: W.ghosts ? W.ghosts.list.length : 0, two: !!(W.two && W.two.on) };
};
window.shot ||= 1;
