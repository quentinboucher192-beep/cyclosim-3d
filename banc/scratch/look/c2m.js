// What moves: consecutive pictures, the near shadow map against itself drawn whole, a film. With c2.cjs, JS=c2m.js
import './c2.js';
import * as THREE from 'three';
import { openFilm } from 'proj/world/film.js';
import { presetFx } from 'proj/world/effects.js';
const W = () => window.W;
const swaps = (w) => (w.sun.shadow.map ? w.sun.shadow.map.uuid || (w.sun.shadow.map.uuid = Math.random().toString(36)) : '');
const luma = (w) => {
  const gl = w.renderer.getContext(), [x, y] = [w.canvas.width, w.canvas.height], a = new Uint8Array(x * y * 4), l = new Uint8Array(x * y);
  w.renderer.setRenderTarget(null); gl.readPixels(0, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, a);
  for (let i = 0; i < l.length; i++) l[i] = (a[i * 4] + 2 * a[i * 4 + 1] + a[i * 4 + 2]) >> 2;
  return l;
};
// mean difference in each of 8 x 6 squares (from the top)
const cells = (w, a, b) => {
  const X = w.canvas.width, Y = w.canvas.height, s = new Float64Array(48), n = new Float64Array(48);
  for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++) { const c = Math.min(5, (((Y - 1 - y) * 6) / Y) | 0) * 8 + Math.min(7, ((x * 8) / X) | 0), i = y * X + x; s[c] += Math.abs(a[i] - b[i]); n[c]++; }
  return s.map((v, i) => v / n[i]);
};
const med = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
// the depths of a shadow map, one point out of two each way
const depths = (w, map) => {
  const r = w.renderer, gl = r.getContext(), N = map.width >> 1, t = new THREE.WebGLRenderTarget(N, N, { type: THREE.FloatType, format: THREE.RedFormat, depthBuffer: false });
  const m = new THREE.ShaderMaterial({ vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'uniform highp sampler2D z; void main(){gl_FragColor=vec4(texelFetch(z,ivec2(gl_FragCoord.xy)*2,0).r);}', uniforms: { z: { value: map.depthTexture } }, depthTest: false, blending: THREE.NoBlending, toneMapped: false });
  const s = new THREE.Scene(), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), glt = r.properties.get(map.depthTexture).__webglTexture;
  q.frustumCulled = false; s.add(q);
  const mode = (k) => { r.state.activeTexture(gl.TEXTURE0); r.state.bindTexture(gl.TEXTURE_2D, glt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, k); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, k === gl.NONE ? gl.NEAREST : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, k === gl.NONE ? gl.NEAREST : gl.LINEAR); };
  const a = new Float32Array(N * N), old = r.getRenderTarget(), auto = r.shadowMap.autoUpdate;
  r.shadowMap.autoUpdate = false;
  mode(gl.NONE); r.setRenderTarget(t); r.render(s, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)); r.readRenderTargetPixels(t, 0, 0, N, N, a); mode(gl.COMPARE_REF_TO_TEXTURE);
  r.setRenderTarget(old); r.shadowMap.autoUpdate = auto; t.dispose(); m.dispose();
  return a;
};
// The map that is there (front, or the one just made) against the same place drawn whole
const against = (w, n, map, matrix) => {
  const S = w.sun.shadow, r = w.renderer, H = w.two.shades, N = map.width, a = depths(w, map), t = new THREE.WebGLRenderTarget(N, N, { depthTexture: new THREE.DepthTexture(N, N, THREE.UnsignedShortType) });
  t.depthTexture.compareFunction = map.depthTexture.compareFunction;
  // (seen from where the job was begun, by the code of the engine itself)
  const keep = { map: S.map, matrix: S.matrix, frustum: S._frustum, size: S.mapSize.x, half: S.camera.right, p: S.camera.position.clone(), q: S.camera.quaternion.clone() }, armed = H.armed;
  H.armed = false;
  H._box(S.camera, H.half); S.camera.position.copy(H.at); S.camera.quaternion.copy(H.turn); S.camera.updateMatrixWorld(true);
  const f = new THREE.Frustum(), m = new THREE.Matrix4(); S._updateMatrix(S.camera, m, f);
  Object.assign(S, { map: t, matrix: m, _frustum: f, updateMatrices: () => {}, needsUpdate: true }); S.mapSize.set(N, N);
  const eye = w.two.land.clone(), tiny = new THREE.WebGLRenderTarget(8, 8), old = r.getRenderTarget(), more = r.shadowMap.needsUpdate, auto = r.shadowMap.autoUpdate;
  // (only the lights: nothing of the landscape is drawn)
  const all = r.renderBufferDirect; r.renderBufferDirect = function (c, s, ...o) { if (s === null) all.call(r, c, s, ...o); };
  const clock = Object.getOwnPropertyDescriptor(H, 'time') && H.time, U = window.__wind;
  const now = U ? U.value : 0; if (U) U.value = clock;
  r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true; r.setRenderTarget(tiny); r.render(w.scene, eye);
  if (U) U.value = now;
  r.renderBufferDirect = all; r.setRenderTarget(old); r.shadowMap.needsUpdate = more; r.shadowMap.autoUpdate = auto;
  delete S.updateMatrices;
  Object.assign(S, { map: keep.map, matrix: keep.matrix, _frustum: keep.frustum, needsUpdate: false }); S.mapSize.set(keep.size, keep.size);
  H._box(S.camera, keep.half); S.camera.position.copy(keep.p); S.camera.quaternion.copy(keep.q); S.camera.updateMatrixWorld(true);
  H.armed = armed;
  const b = depths(w, t), M = N >> 1, bands = [0, 0, 0, 0]; let off = 0, full = 0;
  for (let i = 0; i < a.length; i++) { if (b[i] !== 0 && b[i] !== 1) full++; if (Math.abs(a[i] - b[i]) > 0.002) { off++; bands[Math.min(3, ((i / M) | 0) * 4 / M | 0)]++; } }
  // (missing, too much: something in one and nothing in the other; blocks: squares of 32 x 32 with more than half of their points off)
  let miss = 0, more1 = 0, solid = 0; const none = (v) => v === 0 || v === 1, blk = new Uint16Array(((M >> 5) + 1) ** 2), W1 = (M >> 5) + 1;
  for (let i = 0; i < a.length; i++) { const p = none(a[i]), q = none(b[i]); if (p && !q) miss++; if (q && !p) more1++; if (Math.abs(a[i] - b[i]) > 0.002) blk[((((i / M) | 0) >> 5) * W1) + ((i % M) >> 5)]++; }
  for (const v of blk) if (v > 512) solid++;
  const extra = ['missing %', +(100 * miss / a.length).toFixed(3), 'too much %', +(100 * more1 / a.length).toFixed(3), 'solid blocks', solid + '/' + blk.length];
  let same = 0; for (let i = 0; i < 16; i++) same = Math.max(same, Math.abs(m.elements[i] - matrix.elements[i]));
  t.depthTexture.dispose(); t.dispose(); tiny.dispose();
  // (the way of the light in the matrix against the sun of now)
  const e = matrix.elements, z = new THREE.Vector3(e[2], e[6], e[10]).normalize();
  return [n, 'map', N, 'covered %', +(100 * full / a.length).toFixed(1), 'off %', +(100 * off / a.length).toFixed(3), 'by band', bands.map((x) => +(400 * x / a.length).toFixed(2)).join('/'), ...extra, 'matrix', same.toExponential(1), 'sun', Math.abs(z.dot(w.sunDir)).toFixed(6), 'gl', r.getContext().getError()];
};
const wind = async () => { const { WEATHER } = await import('proj/world/weather.js'); window.__wind = WEATHER.uWindTime; };

// frames consecutive pictures: how much changes from one to the next, and when a map is swapped
window.motion = async ({ frames = 40, skip = 12, fps = 30, speed = 9, cam = 'chase', keep = [], check = 0, ...m } = {}) => {
  const w = W(), lines = [], imgs = [], D = [], tags = []; await wind();
  w.setCameraMode(cam); window.mode(m);
  let s = w.s, last = null, id = '', checks = 0;
  const H = w.two && w.two.shades;
  if (H && check && !H.__hook) { H.__hook = true; const show = H._show; H._show = function () { const map = this.back, mat = this.matrix.clone(); if (window.__check > 0) { window.__check--; window.__lines.push(against(w, 'made while riding', map, mat)); } show.call(this); }; }
  window.__lines = lines; window.__check = 0;
  for (let i = -skip; i < frames; i++) {
    if (i === 0) window.__check = check;
    s += speed / fps; w.setState(s, speed, 85, 220); w.update(1 / fps, { sync: true });
    const go = w.two ? w.two.go : 0; w.render();
    const now = swaps(w), l = i >= -1 ? luma(w) : null;
    if (i >= 0) { D.push(cells(w, last, l)); tags.push((now !== id ? 'S' : '') + (w.two && w.two.go === 0 ? 'L' : '') + go); if (keep.includes(i)) imgs.push([`${i}`, w.canvas.toDataURL('image/jpeg', 0.92)]); }
    id = now; last = l;
    if (i % 6 === 5) await new Promise((q) => setTimeout(q, 0));
  }
  window.__check = 0;
  const mean = (v) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length), all = D.map((d) => mean([...d]));
  const pick = (f) => all.filter((_, i) => f(tags[i])), F = (x) => (Number.isFinite(x) ? x.toFixed(2) : '-');
  lines.push(['change by picture: mean', F(mean(all)), 'landscape, map swapped', F(mean(pick((t) => /S/.test(t)))), 'landscape, not swapped', F(mean(pick((t) => /L/.test(t) && !/S/.test(t)))), 'others', F(mean(pick((t) => !/[SL]/.test(t)))), 'swaps', tags.filter((t) => /S/.test(t)).length]);
  // the squares that change much more at a swap than at the other landscapes
  const worst = [];
  for (let c = 0; c < 48; c++) { const a = D.filter((_, i) => /S/.test(tags[i])).map((d) => d[c]), b = D.filter((_, i) => /L/.test(tags[i]) && !/S/.test(tags[i])).map((d) => d[c]); if (a.length && b.length) worst.push([mean(a) / Math.max(0.5, mean(b)), c, mean(a), mean(b)]); }
  worst.sort((a, b) => b[0] - a[0]);
  lines.push(['worst squares (ratio, row.column, swapped, not)', ...worst.slice(0, 5).map(([q, c, a, b]) => `${q.toFixed(2)}@${(c / 8) | 0}.${c % 8}:${a.toFixed(1)}/${b.toFixed(1)}`)]);
  lines.push(['by picture', ...all.map((v, i) => `${tags[i]}:${v.toFixed(1)}`)]);
  lines.push(['by row', ...[0, 1, 2, 3, 4, 5].map((r) => mean(D.map((d) => mean([...d].slice(r * 8, r * 8 + 8)))).toFixed(2))]);
  return { ms: 0, lines, imgs };
};

// one thing after the other that changes at once; after the first picture the near map must be right
window.events = async ({ ghosts = false, fx = null, frames = 7, days = [[9, 'clear'], [19, 'few'], [22.5, 'clear'], [15, 'few']], ...m } = {}) => {
  const w = W(), lines = [], imgs = []; await wind(); window.mode(m);
  let s = w.s; const has = () => w.two && w.two.on && w.two.shades;
  if (fx) w.setEffects(presetFx(fx));
  if (ghosts) lines.push(['ghosts', await w.setGhosts([{ jersey: '#2f7fd0' }, { jersey: '#e0b020' }])]);
  const step = (n = 1) => { for (let i = 0; i < n; i++) { s += 9 / 30; w.setState(s, 9, 85, 220); w.update(1 / 30, { sync: true }); if (w.ghosts) { w.ghosts.opacity = 0.6; w.ghosts.move([{ s: s + 5, side: 1.2, speed: 9, cadence: 80, power: 200, heart: 140, grade: 0, shown: 1 }, { s: s + 9, side: 2.2, speed: 9, cadence: 80, power: 200, heart: 140, grade: 0, shown: 1 }], 1 / 30); } w.render(); } };
  const see = (n, img = true) => { const H = has(); if (H) lines.push(H.busy ? [n, 'STILL BEING MADE'] : against(w, n, w.sun.shadow.map, w.sun.shadow.matrix)); else lines.push([n, 'gl', w.renderer.getContext().getError()]); step(0); };
  const shot = (n) => { w.render(); imgs.push([n, w.canvas.toDataURL('image/jpeg', 0.92)]); };
  step(frames);
  w.snap(); step(1); see('snap');
  s += 400; w.setState(s, 9, 85, 220); w.snap(); step(1); see('elsewhere (400 m)');
  for (const c of ['side', 'front', 'chase']) { w.setCameraMode(c); step(2); see('camera ' + c + ', 2 pictures'); if (c === 'front') shot('front'); }
  step(frames);
  for (const [i, [hour, sky]] of days.entries()) {
    // (in the middle of a map: some bands of the old sun are there)
    const H = has(); for (let k = 0; H && !(H.k > 0) && k < 30; k++) step(1);
    const at = H ? H.k : -1; w.setDay({ hour, sky }); step(1); see(`day ${hour} h, band ${at} of the old one`); shot('day' + i); step(frames); if (has() && !has().busy) see(`day ${hour} h, ${frames} later`);
  }
  step(10); shot('end');
  lines.push(['gl at the end', w.renderer.getContext().getError(), 'textures', w.renderer.info.memory.textures]);
  return { ms: 0, lines, imgs };
};

// a film, from the same place (the landscape of the bench is let go)
window.film = async ({ express = false, pictures = 4, w: X = 1280, h: Y = 720, draws = 4, day = null } = {}) => {
  const old = W(), path = old.path, geo = old.field.geo, s0 = old.s, box = document.getElementById('box'), lines = [], imgs = [];
  await old.release(); window.W = null;
  const at = (i) => ({ s: s0 + (i * 9) / 30, speed: 9, cadence: 85, power: 220, hr: 140, day: day || { hour: 15, sky: 'few' } });
  const F = await openFilm(box, path, { w: X, h: Y, land: 'best', quality: 'high', express, first: at(0), pace: 1, geo, colors: {}, cameraMode: 'chase', say: () => {}, stopped: () => false });
  const w = (window.W = F.world); if (!express) F.set(draws);
  await F.go(at(0), { dt: 0, jump: true });
  for (let i = 0; i < pictures; i++) {
    if (i) await F.go(at(i), { dt: 1 / 30 });
    await F.picture(i ? 1 / 30 : null); await F._drawn();
    const S = w.sun.shadow, a = depths(w, S.map); let n = 0, rows = [0, 0, 0, 0]; const M = S.map.width >> 1; for (let k = 0; k < a.length; k++) if (a[k] !== 0 && a[k] !== 1) { n++; rows[Math.min(3, ((k / M) | 0) * 4 / M | 0)]++; }
    const e = S.matrix.elements, z = new THREE.Vector3(e[2], e[6], e[10]).normalize();
    lines.push(['picture', i, 'two', !!(w.two && w.two.on), 'map', S.map.width, 'size', S.mapSize.x, 'half', S.camera.right, 'covered %', (100 * n / a.length).toFixed(2), 'by band', rows.map((x) => (400 * x / a.length).toFixed(1)).join('/'), 'sun', Math.abs(z.dot(w.sunDir)).toFixed(6), 'gl', w.renderer.getContext().getError()]);
    w.renderer.setSize(X, Y, false); F.show(); imgs.push([`${i}`, w.canvas.toDataURL('image/jpeg', 0.95)]);
  }
  return { ms: 0, lines, imgs };
};

// the view told where to look, against the same one told to look everywhere; then the memory of the targets
window.told = async ({ frames = 14, skip = 6, fps = 30, speed = 9, cam = 'chase', fx = null, img = [], ...m } = {}) => {
  const w = W(), P = w.pipe, lines = [], imgs = []; await wind(); w.setCameraMode(cam); window.mode(m); if (fx) w.setEffects(presetFx(fx));
  let s = w.s, on = false, i = 0; const view = P.view, pass = P._pass, gl = w.renderer.getContext(); let all = false, share = [0, 0, 0];
  if (P.flags) {
    P._pass = function (mat, t) { pass.call(this, mat, t); if (t === this.flags) { const c = w.renderer.getClearColor(new THREE.Color()), a = w.renderer.getClearAlpha(); if (all) { if (t.texture.type === THREE.HalfFloatType) w.renderer.setClearColor(new THREE.Color().setRGB(1, 0.0417, 0.0145), 1); else w.renderer.setClearColor(0xffffff, 1); w.renderer.clear(true, false, false); w.renderer.setClearColor(c, a); } else if (on) { const half = t.texture.type === THREE.HalfFloatType, h = half ? new Uint16Array(t.width * t.height * 4) : null, b = half ? new Uint8Array(h.length) : new Uint8Array(t.width * t.height * 4); w.renderer.readRenderTargetPixels(t, 0, 0, t.width, t.height, h || b); if (h) { let no = 0; for (let k = 0; k < h.length; k += 4) { b[k] = 255 * THREE.DataUtils.fromHalfFloat(h[k]); if (!(THREE.DataUtils.fromHalfFloat(h[k + 3]) > 0.5)) no++; } if (i === 0) lines.push(['no shade of the rider there %', ((400 * no) / h.length).toFixed(1)]); } { const c = t.texture.format === THREE.RedFormat ? 1 : t.texture.format === THREE.RGFormat ? 2 : 4, n = t.width * t.height; share = [0, 0, 0]; for (let k = 0; k < n; k++) share[b[k * c] > 200 ? 2 : b[k * c] > 60 ? 1 : 0] += 100 / n; if (c === 2) { let no = 0; for (let k = 0; k < n; k++) if (b[k * 2 + 1] < 128) no++; if (i % 4 === 0) lines.push(['no shade of the rider there %', ((100 * no) / n).toFixed(1)]); } } } } };
    P.view = function (...a) {
      if (!on) return view.apply(this, a);
      const px = () => { const [x, y] = [w.canvas.width, w.canvas.height], b = new Uint8Array(x * y * 4); w.renderer.setRenderTarget(null); gl.readPixels(0, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
      view.apply(this, a); const one = px(), keep = img.includes(i) && w.canvas.toDataURL('image/png'); if (keep) imgs.push([`${i}`, keep]);
      all = true; view.apply(this, a); const two = px(); all = false; view.apply(this, a);
      let n = 0, big = 0, sum = 0, most = 0; for (let k = 0; k < one.length; k += 4) { const d = Math.max(Math.abs(one[k] - two[k]), Math.abs(one[k + 1] - two[k + 1]), Math.abs(one[k + 2] - two[k + 2])); if (d > 1) n++; if (d > 16) big++; sum += d; most = Math.max(most, d); }
      const N = one.length / 4; lines.push([i, 'moves', this.mats.view.uniforms.uMoves.value, 'nothing/edge/close %', share.map((v) => v.toFixed(1)).join('/'), 'mean diff', (sum / N).toFixed(4), '>1 %', ((100 * n) / N).toFixed(3), '>16 %', ((100 * big) / N).toFixed(4), 'most', most]);
    };
  } else P.view = function (...a) { view.apply(this, a); if (on && img.includes(i)) imgs.push([`${i}`, w.canvas.toDataURL('image/png')]); };
  for (i = -skip; i < frames; i++) { on = i >= 0; s += speed / fps; w.setState(s, speed, 85, 220); w.update(1 / fps, { sync: true }); w.render(); await new Promise((q) => setTimeout(q, 0)); }
  P.view = view; P._pass = pass; w.setEffects && fx && w.setEffects(presetFx('none'));
  const M = window.__rt, by = {}; let sum = 0;
  if (M) { for (const t of M.values()) { sum += t.b; const k = `${t.w}x${t.h}`; by[k] = (by[k] || 0) + t.b; } lines.push(['targets MB', (sum / 1e6).toFixed(1), ...Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k}:${(v / 1e6).toFixed(1)}`)]); }
  const l = luma(w); let g = 0, mean = 0; for (let k = 1; k < l.length; k++) { g += Math.abs(l[k] - l[k - 1]); mean += l[k]; }
  lines.push(['sharp', (g / l.length).toFixed(3), 'light', (mean / l.length).toFixed(3), 'map', w.sun.shadow.map && w.sun.shadow.map.width, 'textures', w.renderer.info.memory.textures, 'gl', gl.getError()]);
  return { ms: 0, lines, imgs };
};

// Sizes that change, some for one landscape only, whole and back; each time the picture against the one of a calm ride there
window.sizes = async ({ at = [0.6, 1, 0.6, 0.5, 0.6, 1, 0.8, 1], one = 1 } = {}) => {
  const w = W(), P = w.pipe, gl = w.renderer.getContext(), lines = [], imgs = []; let s = w.s;
  const step = (n) => { let L = null; for (let i = 0; i < n; i++) { s += 0.15; w.setState(s, 9, 85, 220); w.update(1 / 30, { sync: true }); w.render(); L = luma(w); } return L; };
  const tell = (n, L) => { let m = 0, black = 0, g = 0; for (let i = 1; i < L.length; i++) { m += L[i]; if (L[i] < 2) black++; g += Math.abs(L[i] - L[i - 1]); } lines.push([n, 'light', (m / L.length).toFixed(2), 'black %', ((100 * black) / L.length).toFixed(2), 'sharp', (g / L.length).toFixed(2), 'size', P.scene.width, 'gl', gl.getError(), 'textures', w.renderer.info.memory.textures]); };
  window.mode({ turns: 3, scale: 0.6, light: 0 }); tell('start', step(9));
  for (const k of at) { P.setSize(P.out[0], P.out[1], k); tell('size ' + k + ', one landscape', step(3 * one)); }
  P.setSize(P.out[0], P.out[1], 0.6); tell('0.6 calm', step(9)); w.render(); imgs.push(['calm', w.canvas.toDataURL('image/jpeg', 0.9)]);
  w.whole(true); w._dt = null; tell('whole', step(1)); w.whole(false); w._dt = null; tell('back', step(4));
  w.lighten(1); tell('light 1', step(4)); w.lighten(2); tell('light 2', step(4)); w.lighten(0); tell('light 0', step(4));
  return { ms: 0, lines, imgs };
};

// What the pixels of the view really do, on average over some pictures of a ride: turns of its loops, kinds, shade of the rider; how much of the picture is flat; the passes and their sizes
window.counts = async ({ frames = 6, skip = 9, fps = 20, speed = 9, cam = 'chase', at = null, ...m } = {}) => {
  const w = W(), P = w.pipe, r = w.renderer, gl = r.getContext(), lines = [], imgs = []; if (at !== null) { w.setState(at, speed, 85, 220); w.snap(); } w.setCameraMode(cam); window.mode(m);
  const M = P.mats.view; let text = M.fragmentShader;
  const put = (a, b, all) => { if (!text.includes(a)) lines.push(['NOT FOUND', a.slice(0, 50)]); text = all ? text.split(a).join(b) : text.replace(a, b); };
  text = text.replace('void main() {', 'float N0 = 0.0, N1 = 0.0, N2 = 0.0;\nvoid main() {');
  put('float w = clamp(q.w, 0.1, 4.0);', 'N0 += 1.0; float w = clamp(q.w, 0.1, 4.0);', true);
  put('if (all(greaterThan(m.xy, vec2(0.0)))', 'if (all(greaterThan(m.xy, vec2(0.0))) && all(lessThan(m.xy, vec2(1.0)))) N1 = 1.0;\n    if (all(greaterThan(m.xy, vec2(0.0)))');
  const cut = text.lastIndexOf('gl_FragColor = vec4(c + ('); text = text.slice(0, cut) + 'gl_FragColor = vec4(N0 / 255.0, N1, float(kind) / 255.0, 1.0);\n}';
  const probe = new THREE.ShaderMaterial({ vertexShader: M.vertexShader, fragmentShader: text, uniforms: M.uniforms, defines: M.defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
  const X = w.canvas.width, Y = w.canvas.height, t = new THREE.WebGLRenderTarget(X, Y, { depthBuffer: false }), b = new Uint8Array(X * Y * 4), view = P.view, pass = P._pass, list = {};
  let on = false, n = 0; const S = { turns: 0, shade: 0, road: 0, ground: 0, other: 0, sky: 0, flat1: 0, flat2: 0, flat4: 0 }, hist = {};
  P._pass = function (mat, to) { if (on) { const k = mat.name + ' ' + (to ? to.width + 'x' + to.height : 'screen'); list[k] = (list[k] || 0) + 1; } pass.call(this, mat, to); };
  P.view = function (...a) {
    view.apply(this, a); if (!on) return; n++;
    const real = gl; const px = new Uint8Array(X * Y * 4); r.setRenderTarget(null); real.readPixels(0, 0, X, Y, gl.RGBA, gl.UNSIGNED_BYTE, px);
    if (n === 1) imgs.push(['view', w.canvas.toDataURL('image/jpeg', 0.9)]);
    pass.call(this, probe, t); r.readRenderTargetPixels(t, 0, 0, X, Y, b);
    for (let i = 0; i < b.length; i += 4) { S.turns += b[i]; hist[b[i]] = (hist[b[i]] || 0) + 1; if (b[i + 1]) S.shade++; const k = b[i + 2]; if (k === 0) S.road++; else if (k < 20) S.ground++; else S.other++; }
    let tiles = 0; const f = [0, 0, 0]; for (let y = 8; y + 24 < Y; y += 16) for (let x = 8; x + 24 < X; x += 16) { tiles++; let d = 0; for (let c = 0; c < 3; c++) { let lo = 255, hi = 0; for (let j = -4; j < 20; j++) for (let i = -4; i < 20; i++) { const v = px[((y + j) * X + x + i) * 4 + c]; if (v < lo) lo = v; if (v > hi) hi = v; } d = Math.max(d, hi - lo); } if (d <= 3) f[0]++; if (d <= 5) f[1]++; if (d <= 8) f[2]++; }
    S.flat1 += f[0] / tiles; S.flat2 += f[1] / tiles; S.flat4 += f[2] / tiles;
  };
  let s = w.s;
  for (let i = -skip; i < frames; i++) { on = i >= 0; s += speed / fps; w.setState(s, speed, 85, 220); w.update(1 / fps, { sync: true }); w.render(); await new Promise((q) => setTimeout(q, 0)); }
  P.view = view; P._pass = pass; const A = n * X * Y, p = (v) => ((100 * v) / A).toFixed(1);
  lines.push(['turns of the loops per pixel', (S.turns / A).toFixed(2), 'by number %', Object.entries(hist).map(([k, v]) => k + ':' + p(v)).join(' ')]);
  lines.push(['road %', p(S.road), 'ground %', p(S.ground), 'other %', p(S.other), 'in the box of the shade %', p(S.shade), 'flat squares % (3, 5, 8 / 255)', [S.flat1, S.flat2, S.flat4].map((v) => ((100 * v) / n).toFixed(1)).join('/')]);
  for (const [k, v] of Object.entries(list)) lines.push([k, 'x', v]);
  lines.push(['rider picture', w.two.picture.width, w.two.picture.height, w.two.shown.place.toArray().join(' '), 'grain aniso', M.uniforms.tGrain.value && M.uniforms.tGrain.value.anisotropy, 'ground aniso', M.uniforms.tGround.value && M.uniforms.tGround.value.anisotropy, 'gl', gl.getError()]);
  return { ms: 0, lines, imgs };
};

// What the passes of the landscape skip: how much of it are trees, sky, or shaded for nothing; how often the temporal pass reads its nine points
window.skips = async ({ frames = 9, skip = 9, fps = 60, speed = 9, cam = 'chase', ...m } = {}) => {
  const w = W(), P = w.pipe, r = w.renderer, gl = r.getContext(), lines = []; w.setCameraMode(cam); window.mode(m);
  const pass = P._pass, S = { shade: [0, 0], nine: [0, 0] }; let on = false;
  const probe = (M, change) => new THREE.ShaderMaterial({ vertexShader: M.vertexShader, fragmentShader: change(M.fragmentShader), uniforms: M.uniforms, defines: M.defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
  const one = P.mats.shade && probe(P.mats.shade, (t) => t.replace(/gl_FragColor = vec4\(1\.0\); return;/, 'gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0); return;').replace(/gl_FragColor = vec4\(mix\(1\.0, ao[^\n]*/, 'gl_FragColor = vec4(0.0, 1.0, 0.0, 1.0);'));
  const two = probe(P.temporal.mat, (t) => t.replace(/gl_FragColor = vec4\(o [^\n]*/, 'gl_FragColor = vec4(alone > 0.0 ? 1.0 : 0.0, 0.0, 0.0, 1.0);'));
  const count = (mat, to) => { const t = new THREE.WebGLRenderTarget(to.width, to.height, { depthBuffer: false }), b = new Uint8Array(to.width * to.height * 4); pass.call(P, mat, t); r.readRenderTargetPixels(t, 0, 0, t.width, t.height, b); t.dispose(); let n = 0; for (let k = 0; k < b.length; k += 4) if (b[k] > 128) n++; return n / (b.length / 4); };
  P._pass = function (mat, to) { if (on && mat === P.mats.shade) { S.shade[0] += count(one, to); S.shade[1]++; } if (on && mat === P.temporal.mat) { S.nine[0] += count(two, to); S.nine[1]++; } pass.call(this, mat, to); };
  let s = w.s;
  for (let i = -skip; i < frames; i++) { on = i >= 0; s += speed / fps; w.setState(s, speed, 85, 220); w.update(1 / fps, { sync: true }); w.render(); await new Promise((q) => setTimeout(q, 0)); }
  P._pass = pass;
  lines.push(['shade: left at once %', ((100 * S.shade[0]) / Math.max(1, S.shade[1])).toFixed(1), 'temporal: nine readings %', ((100 * S.nine[0]) / Math.max(1, S.nine[1])).toFixed(1), 'landscapes', S.nine[1], 'gl', gl.getError()]);
  return { ms: 0, lines, imgs: [] };
};
