// The passes of a ride, one by one: what is drawn, where, how large. See c2.cjs.
import './bench.js';
import * as THREE from 'three';
const W = () => window.W;
const TYPES = { 1009: 'u8', 1015: 'f32', 1016: 'f16', 1012: 'u16', 1014: 'u32', 35899: 'r11g11b10' }, FORMATS = { 1023: 'rgba', 1022: 'rgb', 1028: 'r', 1030: 'rg', 1026: 'depth' };
const BYTES = { u8: 1, f16: 2, f32: 4, u16: 2, u32: 4 }, PARTS = { rgba: 4, rgb: 3, r: 1, rg: 2, depth: 1 };
const nameT = (t) => (!t ? 'screen rgba.u8' : `${FORMATS[t.texture.format] || t.texture.format}.${TYPES[t.texture.type] || t.texture.type}`);
const size = (t) => (t ? [t.width, t.height] : [W().canvas.width, W().canvas.height]);
const bytes = (t) => { if (!t) return 4; const y = TYPES[t.texture.type]; return y === 'r11g11b10' ? 4 : (BYTES[y] || 4) * (PARTS[FORMATS[t.texture.format]] || 4); };

// the state of a ride on the computer of the rider
window.mode = ({ turns = 3, scale = 0.5, light = 2 } = {}) => {
  const w = W();
  w.pace = null;
  w._fit();
  w.two.turns = turns;
  w.pipe.setSize(w.canvas.width, w.canvas.height, scale);
  w.lighten(light);
};
// `frames` pictures of the screen at so many metres a second. log: one line for each kind of pass; time: with the time of each (software)
window.ride = async ({ frames = 60, fps = 60, speed = 9, cam = 'chase', at = null, log = true, time = false, img = false, skip = 0, sync = false, each = false, ...m } = {}) => {
  const w = W(), r = w.renderer, gl = r.getContext();
  if (at != null) { w.setState(at, speed, 85, 220); w.snap(); }
  w.setCameraMode(cam);
  window.mode(m);
  w.update(0.02, { sync: true });
  const sum = {}, draw = r.renderBufferDirect, info = r.info.render, px = new Uint8Array(4);
  const lines = [];
  let k = -skip, last = null, t0 = 0;
  const finish = () => { const old = r.getRenderTarget(); gl.finish(); r.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); r.setRenderTarget(old); };
  if (log) r.renderBufferDirect = function (cam, scene, geo, mat, obj, grp) {
    const c = info.calls, t = info.triangles, to = r.getRenderTarget();
    if (time) { finish(); t0 = performance.now(); }
    draw.apply(this, arguments);
    if (k < 0) return;
    const quad = w.pipe && scene === w.pipe.quad;
    const of = (l) => l && l.shadow && l.shadow.camera;
    const pass = quad ? mat.name : scene === null ? (cam === of(w.sun) ? 'near shadows' : cam === of(w.sunFar) ? 'far shadows' : 'rider shadow') : scene === w.scene ? (cam === w.two.land || cam === w.camera ? 'scenery' : cam.isPerspectiveCamera ? 'mirror' : 'ground maps') : scene === w.two.stage ? 'rider' : 'prepared';
    const [a, b] = size(to), key = `${pass} ${a}x${b} ${nameT(to)}`, o = (sum[key] ||= { n: 0, tris: 0, ms: 0, px: 0, bytes: 0, pics: new Set() });
    o.n += info.calls - c; o.tris += info.triangles - t; o.pics.add(k);
    if (quad) { o.px += a * b; o.bytes += a * b * bytes(to); }
    if (time) { finish(); o.ms += performance.now() - t0; }
    if (each) lines.push([k, key]);
  };
  let s = w.s;
  for (let i = 0; i < frames + skip; i++) {
    s += speed / fps;
    w.setState(s, speed, 85, 220);
    w.update(1 / fps, { sync });
    w.render();
    k++;
    if (i % 10 === 9) await new Promise((q) => setTimeout(q, 0));
  }
  r.renderBufferDirect = draw;
  const out = Object.entries(sum).map(([key, o]) => [key, { calls: +(o.n / frames).toFixed(2), ktris: +(o.tris / 1000 / frames).toFixed(1), Mpx: +(o.px / 1e6 / frames).toFixed(2), MB: +(o.bytes / 1e6 / frames).toFixed(2), ms: +(o.ms / frames).toFixed(2), pics: o.pics.size }]);
  finish();
  return { img: img ? w.canvas.toDataURL('image/png') : null, err: gl.getError(), out, lines: each ? lines : undefined };
};
// How many times each pixel of the near shadow map is drawn over, by kind of thing
window.shadowCost = ({ at = null, cam = 'chase', ...m } = {}) => {
  const w = W(), r = w.renderer, gl = r.getContext();
  if (at != null) { w.setState(at, 9, 85, 220); w.snap(); }
  w.setCameraMode(cam);
  window.mode(m);
  w.update(0.05, { sync: true });
  w.render();
  const S = w.sun.shadow, N = S.mapSize.x, draw = r.renderBufferDirect, info = r.info.render, res = [], q = 1024;
  // (a smaller colour target that adds up; the same matrices)
  const t = new THREE.WebGLRenderTarget(q, q, { type: THREE.FloatType, format: THREE.RedFormat, depthTexture: new THREE.DepthTexture(q, q, THREE.FloatType) });
  const by = {}, LN = Math.log(0.98);
  let calls = 0;
  const read1 = () => { const a = new Float32Array(q * q); r.readRenderTargetPixels(t, 0, 0, q, q, a); let s = 0, c = 0; for (const v of a) { const n = Math.log(v) / LN; s += n; if (n > 0.5) c++; } return [s / q / q, c / q / q]; };
  gl.getExtension('EXT_float_blend');
  r.renderBufferDirect = function (cam, scene, geo, mat, obj, grp) {
    const x = info.triangles;
    draw.apply(this, arguments);
    if (scene !== null || cam !== S.camera) return;
    calls++;
    const back = r.getRenderTarget(), tris = info.triangles - x;
    const keep = [mat.depthTest, mat.depthWrite, mat.blending, mat.blendSrc, mat.blendDst, mat.transparent, mat.colorWrite, mat.alphaTest];
    const key = `${obj.name || obj.material.name || obj.material.type}|${mat.name || mat.type}${mat.alphaTest ? '|alpha' : ''}`;
    const o = (by[key] ||= { calls: 0, ktris: 0, drawn: 0, kept: 0, cover: 0 });
    o.calls++; o.ktris += tris / 1000;
    for (const all of [1, 0]) {
      r.setRenderTarget(t);
      const c = new THREE.Color(), al = r.getClearAlpha(); r.getClearColor(c);
      r.setClearColor(0xffffff, 1);
      r.clear();
      r.setClearColor(c, al);
      Object.assign(mat, { depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.ConstantColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, transparent: true, colorWrite: true, alphaTest: all && keep[7] ? 1e-6 : keep[7] });
      mat.blendColor.setRGB(0.98, 0.98, 0.98, THREE.LinearSRGBColorSpace);
      draw.call(r, cam, null, geo, mat, obj, grp);
      const [sum, cover] = read1();
      if (all) o.drawn += sum;
      else { o.kept += sum; o.cover += cover; }
    }
    [mat.depthTest, mat.depthWrite, mat.blending, mat.blendSrc, mat.blendDst, mat.transparent, mat.colorWrite, mat.alphaTest] = keep;
    r.setRenderTarget(back);
  };
  S.needsUpdate = true;
  w.two.fresh = true;
  w.render();
  r.renderBufferDirect = draw;
  t.dispose();
  for (const o of Object.values(by)) for (const k in o) o[k] = +o[k].toFixed(3);
  return { json: { map: N, half: S.camera.right, calls, by } };
};
// The texts of the programs in use whose name has `like`: { json: [[name, vertex, fragment]] }
window.texts = ({ like = '.' } = {}) => {
  const r = W().renderer, gl = r.getContext(), L = [];
  for (const p of r.info.programs) {
    const [a, b] = gl.getAttachedShaders(p.program) || [], v = a && gl.getShaderParameter(a, gl.SHADER_TYPE) === gl.VERTEX_SHADER ? a : b, f = v === a ? b : a;
    if (new RegExp(like).test(p.name) && f) L.push([p.name, gl.getShaderSource(v), gl.getShaderSource(f)]);
  }
  return { texts: L };
};
// The ground maps made in pieces, against the same drawn at once from the same place; the
// near shadow map in bands, against the same whole. sum of the differences by point
window.pieces = async ({ frames = 90, fps = 20, speed = 9, cam = 'chase', ...m } = {}) => {
  const w = W(), r = w.renderer, lines = [];
  const list = [], steps = w.meadow.step.bind(w.meadow);
  const bands = w.meadow.maps.map((x) => x.bands), n = [0, 0], big = [0, 0], jobs = [0, 0];
  bands.forEach((b, i) => {
    const s = b.map.shoot.bind(b.map), g = b.begin.bind(b);
    b.map.shoot = (...a) => { const p = a[4][2] * a[4][3]; n[i] += p; big[i] = Math.max(big[i], p); return s(...a); };
    b.begin = (...a) => { jobs[i]++; return g(...a); };
  });
  const o = await window.ride({ frames, fps, speed, cam, log: false, sync: true, ...m });
  lines.push(['pieces: jobs', jobs.join(' '), 'points drawn', n.join(' '), 'most at once', big.join(' ')]);
  for (const b of bands) { while (b.job && !b.job.done) b.job.done = b.step(r, w.scene); if (b.job) b.show(); }
  const read = (rt) => { const t = new THREE.WebGLRenderTarget(rt.width, rt.height, { type: THREE.FloatType }), a = new Float32Array(rt.width * rt.height * 4);
    const mat = new THREE.ShaderMaterial({ vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'uniform sampler2D a; uniform highp sampler2D z; void main(){ivec2 p=ivec2(gl_FragCoord.xy); vec4 c=texelFetch(a,p,0); gl_FragColor=vec4(c.rgb*c.a, texelFetch(z,p,0).r);}', uniforms: { a: { value: rt.texture }, z: { value: rt.depthTexture } }, depthTest: false, blending: THREE.NoBlending, toneMapped: false });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), s = new THREE.Scene(); q.frustumCulled = false; s.add(q);
    r.setRenderTarget(t); r.render(s, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)); r.readRenderTargetPixels(t, 0, 0, rt.width, rt.height, a); r.setRenderTarget(null); t.dispose(); return a; };
  for (const b of bands) {
    const M = b.map, a = read(M.rt), at = M.at;
    M.shoot(r, w.scene, M.rt, at, [0, 0, M.res, M.res]);
    const c = read(M.rt); let bad = 0, sum = 0, zbad = 0, x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
    for (let i = 0; i < a.length; i += 4) {
      const d = Math.abs(a[i] - c[i]) + Math.abs(a[i + 1] - c[i + 1]) + Math.abs(a[i + 2] - c[i + 2]), z = Math.abs(a[i + 3] - c[i + 3]) * Math.abs(at.b);
      sum += d; if (z > 0.05) zbad++;
      if (d > 0.02) { bad++; const p = i / 4, x = p % M.res, y = (p / M.res) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    }
    lines.push([`map ${M.res}`, 'mean diff', (sum / a.length).toExponential(2), 'colour off', bad, 'height off', zbad, 'in', x0, x1, y0, y1]);
  }
  return { ms: 0, lines, img: null };
};
// Out of the two speeds (as a film does) and back, and through the sizes: an error of the card, a hole?
window.around2 = async ({ back = false } = {}) => {
  const w = W(), r = w.renderer, gl = r.getContext(), lines = [], imgs = [];
  const say = (n) => { const S = w.sun.shadow; lines.push([n, 'map', S.map.width, 'size', S.mapSize.x, 'half', S.camera.right, 'auto', S.autoUpdate, 'gl', gl.getError(), 'textures', r.info.memory.textures]); };
  const go = async (n, m) => { await window.ride({ frames: 9, fps: 20, log: false, sync: true, ...m }); say(n); };
  await go('ride 50 %', { light: 2 });
  await go('ride 100 %', { light: 0, scale: 1 });
  await go('ride 60 %', { light: 0, scale: 0.6 });
  w.whole(true); w._dt = null; w.update(0.02, { sync: true }); w.render(); w.render(); say('whole');
  imgs.push(['whole', w.canvas.toDataURL('image/png')]);
  w.whole(false); w._dt = null;
  await go('back 60 %', { light: 0, scale: 0.6 });
  imgs.push(['back', w.canvas.toDataURL('image/png')]);
  return { ms: 0, lines, imgs };
};
