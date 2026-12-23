// Where the memory goes: textures and buffers given to the card, arrays and
// objects kept by the page. node mem.cjs <project> <gpx> <km> <quality>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad';
const [proj, gpx, km, quality = 'low', snap = ''] = process.argv.slice(2);
const dir = fs.mkdtempSync(`${SP}/look/b-`);
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${SP}/look/jerk2.js`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', '--keep-names', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
fs.writeFileSync(`${dir}/index.html`, '<!doctype html><meta charset=utf-8><body style="margin:0;background:#222"><div id=box></div><script type=module src=bench.js></script>');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  if (tiles.handle(q, r)) return;
  const u = decodeURIComponent(q.url.split('?')[0]);
  const f = u.startsWith('/assets/') ? proj + u : u.startsWith('/abs/') ? u.slice(4) : path.join(dir, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
});
const hook = `(() => {
  const P = WebGL2RenderingContext.prototype, T = new Map(), B = new Map(), R = new Map(); window.__mem = { T, B, R };
  const bound = new WeakMap(); let unit = 0; const units = {}; let rb = null; const bufs = {};
  const bpp = (f) => ({ [P.RGBA8]: 4, [P.SRGB8_ALPHA8]: 4, [P.RGB8]: 4, [P.RG8]: 2, [P.R8]: 1, [P.RGBA16F]: 8, [P.RGBA32F]: 16, [P.R11F_G11F_B10F]: 4, [P.R16F]: 2, [P.RG16F]: 4, [P.R32F]: 4, [P.RG32F]: 8, [P.DEPTH_COMPONENT24]: 4, [P.DEPTH_COMPONENT32F]: 4, [P.DEPTH24_STENCIL8]: 4, [P.DEPTH_COMPONENT16]: 2, [P.R16UI]: 2, [P.R8UI]: 1, [P.RGBA8UI]: 4, [P.RGB10_A2]: 4 })[f] || 4;
  const w = (n, f) => { const o = P[n]; P[n] = function (...a) { f.call(this, a); return o.apply(this, a); }; };
  w('activeTexture', (a) => { unit = a[0]; });
  w('bindTexture', (a) => { units[unit + ':' + a[0]] = a[1]; });
  const cur = (t) => units[unit + ':' + (t >= P.TEXTURE_CUBE_MAP_POSITIVE_X && t <= P.TEXTURE_CUBE_MAP_NEGATIVE_Z ? P.TEXTURE_CUBE_MAP : t)];
  const size = (w, h, d, l, f, c) => { let s = 0; for (let i = 0; i < l; i++) s += Math.max(1, w >> i) * Math.max(1, h >> i) * d * bpp(f) * c; return s; };
  w('texStorage2D', (a) => { const t = cur(a[0]); T.set(t, { b: size(a[3], a[4], 1, a[1], a[2], a[0] === P.TEXTURE_CUBE_MAP ? 6 : 1), w: a[3], h: a[4], l: a[1], f: a[2], at: new Error().stack }); });
  w('texStorage3D', (a) => { const t = cur(a[0]); T.set(t, { b: size(a[3], a[4], a[5], a[1], a[2], 1), w: a[3], h: a[4], d: a[5], l: a[1], f: a[2], at: new Error().stack }); });
  w('texImage2D', (a) => { if (a.length === 9) { const t = cur(a[0]); T.set(t, { b: size(a[3], a[4], 1, 1, a[2], 1), w: a[3], h: a[4], l: 1, f: a[2] }); } });
  w('deleteTexture', (a) => { T.delete(a[0]); });
  w('bindBuffer', (a) => { bufs[a[0]] = a[1]; });
  w('bufferData', (a) => { const n = typeof a[1] === 'number' ? a[1] : a[1] ? a[1].byteLength : 0; B.set(bufs[a[0]], n); });
  w('deleteBuffer', (a) => { B.delete(a[0]); });
  w('bindRenderbuffer', (a) => { rb = a[1]; });
  w('renderbufferStorage', (a) => { R.set(rb, a[2] * a[3] * bpp(a[1])); });
  w('renderbufferStorageMultisample', (a) => { R.set(rb, a[1] * a[3] * a[4] * bpp(a[2])); });
  w('deleteRenderbuffer', (a) => { R.delete(a[0]); });
})();`;
srv.listen(0, async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
  const ctx = await browser.newContext({ viewport: { width: 640, height: 336 } });
  await ctx.addInitScript(`localStorage.setItem('cyclo:tileUrls', JSON.stringify({ dem: '/tiles/dem/{z}/{x}/{y}.png', ign: '/tiles/ign/{z}/{x}/{y}.jpg', s2: '/tiles/s2/{z}/{x}/{y}.jpg', vec: '/tiles/vec/{z}/{x}/{y}.json' }));` + hook);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => window.shot);
  const mb = () => page.evaluate(() => { gc(); return Math.round(performance.memory.usedJSHeapSize / 1048576); });
  console.log('empty page', await mb());
  await page.evaluate((s) => window.look(s), { gpx: '/abs' + gpx, km: +km, span: +(process.env.SPAN || 28), quality, w: 640, h: 336 });
  await page.evaluate(async () => { const W = window.W; W.setState(W.s + 3, 8, 85, 220); W.snap(); W.update(0.05, { sync: true }); await W.terrain.whenDraped(90000); for (let i = 0; i < 6; i++) { W.update(0.016); W.render(); } });
  console.log('world', await mb());
  const r = await page.evaluate(() => {
    const W = window.W, { T, B, R } = window.__mem, MB = (b) => +(b / 1048576).toFixed(1), sum = (m, f = (x) => x) => { let s = 0; for (const v of m.values()) s += f(v); return s; };
    const out = { textures: [T.size, MB(sum(T, (t) => t.b))], buffers: [B.size, MB(sum(B))], renderbuffers: [R.size, MB(sum(R))] };
    const by = {}; for (const t of T.values()) { const k = `${t.w}x${t.h}${t.d ? 'x' + t.d : ''} l${t.l} f${t.f}`; (by[k] ??= [0, 0])[0]++; by[k][1] += t.b; }
    out.sizes = Object.entries(by).sort((a, b) => b[1][1] - a[1][1]).slice(0, 26).map(([k, v]) => `${MB(v[1])} Mo  ${v[0]} x ${k}`);
    // the arrays kept in the page by the geometries
    const seen = new Set(), kinds = {}; let all = 0;
    const add = (k, a) => { if (!a || !a.buffer || seen.has(a.buffer)) return; seen.add(a.buffer); all += a.buffer.byteLength; kinds[k] = (kinds[k] || 0) + a.buffer.byteLength; };
    const kept = new Set();
    const mat = (m, k) => { for (const v of Object.values(m)) if (v && v.isTexture) kept.add(v); for (const u of Object.values(m.uniforms || {})) if (u && u.value && u.value.isTexture) kept.add(u.value); };
    W.scene.traverse((o) => { const p = (() => { let q = o, n = []; while (q && q !== W.scene) { if (q.name) n.push(q.name); q = q.parent; } return n.reverse().join('/') || o.type; })(); const k = (o.isInstancedMesh ? 'inst ' : '') + (p || '?') + ' ' + (o.material ? (Array.isArray(o.material) ? o.material[0] : o.material).name || (Array.isArray(o.material) ? o.material[0] : o.material).type : ''); if (o.geometry) { for (const [n, a] of Object.entries(o.geometry.attributes)) add(k, a.array || a.data?.array); if (o.geometry.index) add(k, o.geometry.index.array); } if (o.isInstancedMesh) { add(k + ' matrices', o.instanceMatrix.array); if (o.instanceColor) add(k + ' matrices', o.instanceColor.array); } });
    out.geometryArrays = MB(all); out.kinds = Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 24).map(([k, v]) => `${MB(v)} Mo ${k}`);
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  // the objects of the page, by the field that holds them
  const own = await page.evaluate(() => {
    const W = window.W, MB = (b) => +(b / 1048576).toFixed(1), seen = new Set([window, document]);
    const size = (o, depth) => { let s = 0; const st = [[o, 0]]; while (st.length) { const [v, d] = st.pop(); if (v === null || (typeof v !== 'object' && typeof v !== 'function')) continue; if (seen.has(v)) continue; seen.add(v); if (v instanceof ArrayBuffer) { s += v.byteLength; continue; } if (ArrayBuffer.isView(v)) { if (!seen.has(v.buffer)) { seen.add(v.buffer); s += v.buffer.byteLength; } continue; } if (v instanceof Node || v instanceof WebGL2RenderingContext) continue; if (Array.isArray(v)) { s += 32 + v.length * 8; for (const x of v) if (x && typeof x === 'object') st.push([x, d + 1]); continue; } if (v instanceof Map) { s += 48 + v.size * 48; for (const [a, b] of v) { st.push([a, d + 1], [b, d + 1]); } continue; } if (v instanceof Set) { s += 48 + v.size * 32; for (const a of v) st.push([a, d + 1]); continue; } if (typeof v === 'function') continue; let ks; try { ks = Object.keys(v); } catch { continue; } s += 24 + ks.length * 8; for (const k of ks) { let x; try { x = v[k]; } catch { continue; } if (typeof x === 'number' && !Number.isInteger(x)) s += 12; else if (x && typeof x === 'object') st.push([x, d + 1]); } } return s; };
    const list = [];
    const go = (o, name, deep) => { for (const k of Object.keys(o)) { const v = o[k]; if (!v || typeof v !== 'object' || v === W || v === W.scene) continue; if (deep && ['terrain', 'route', 'geo', 'field', 'rider', 'water', 'road', 'props'].includes(k)) { if (!seen.has(v)) go(v, name + k + '.', false); } const s = size(v); if (s > 4e5) list.push([MB(s), name + k]); } };
    go(W, '', true);
    return list.sort((a, b) => b[0] - a[0]).slice(0, 40);
  });
  console.log(own.map((x) => x[0] + ' Mo ' + x[1]).join('\n'));
  if (snap) {
    const cdp = await ctx.newCDPSession(page), out = fs.createWriteStream(snap);
    cdp.on('HeapProfiler.addHeapSnapshotChunk', (m) => out.write(m.chunk));
    await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
    await new Promise((r) => out.end(r));
  }
  await browser.close(); srv.close(); fs.rmSync(dir, { recursive: true }); console.log('END');
});
