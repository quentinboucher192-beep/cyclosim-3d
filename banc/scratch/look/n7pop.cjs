// Rides past trees and draws every step twice, with the levels of the trees
// where they were a step before, then where they are: what differs jumps.
// Same arguments as look.cjs; scenes: { id, at, ride: { from, step, n } }
// node look.cjs <project> <prefix> <scenes file.json> [w] [h]
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad';
const [proj, prefix, file, w = 1280, h = 720] = process.argv.slice(2);
const scenes = JSON.parse(fs.readFileSync(file.endsWith('.json') ? file : `${SP}/look/${file}.json`, 'utf8'));
const only = (process.env.ONLY || '').split(',').filter(Boolean);
const out = `${SP}/look/out`, dir = fs.mkdtempSync(`${SP}/look/b-`);
const stubTrees = !fs.existsSync(`${proj}/src/renderer/js/world/trees3d.js`); // (an older project)
if (stubTrees) fs.writeFileSync(`${SP}/look/notrees.js`, 'export const preloadTrees = null;');
const stubGround = !fs.existsSync(`${proj}/src/renderer/js/world/ground.js`);
if (stubGround) fs.writeFileSync(`${SP}/look/noground.js`, 'export const preloadGround = null;');
const stubWalk = !fs.existsSync(`${proj}/src/renderer/js/world/pavement.js`);
if (stubWalk) fs.writeFileSync(`${SP}/look/nowalk.js`, 'export const walkLevels = null;');
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${SP}/look/bench.js`, ...(stubTrees ? [`--alias:proj/world/trees3d.js=${SP}/look/notrees.js`] : []), ...(stubGround ? [`--alias:proj/world/ground.js=${SP}/look/noground.js`] : []), ...(stubWalk ? [`--alias:proj/world/pavement.js=${SP}/look/nowalk.js`] : []), '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
{ const f = `${dir}/bench.js`; fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/(var __copyProps = \(to, from, except, desc\) => \{)/, '$1 if (from instanceof Uint8Array) return to;')); } // (the models: not byte by byte)
fs.writeFileSync(`${dir}/index.html`, '<!doctype html><meta charset=utf-8><body style="margin:0;background:#222"><div id=box></div><script type=module src=bench.js></script>');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  if (tiles.handle(q, r)) return;
  const u = decodeURIComponent(q.url.split('?')[0]);
  const f = u.startsWith('/assets/') ? proj + u : u.startsWith('/abs/') ? u.slice(4) : path.join(dir, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
});
srv.listen(0, async () => {
  const port = srv.address().port;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +(process.env.DSF || 1) });
  await ctx.addInitScript(`window.TV = ${JSON.stringify(process.env.VARY || '')}; window.LIGHTONLY = ${!!process.env.ONELEVEL}`);
  await ctx.addInitScript(`localStorage.setItem('cyclo:tileUrls', JSON.stringify({ dem: '/tiles/dem/{z}/{x}/{y}.png', ign: '/tiles/ign/{z}/{x}/{y}.jpg', s2: '/tiles/s2/{z}/{x}/{y}.jpg', vec: '/tiles/vec/{z}/{x}/{y}.json' }));`);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || process.env.LOG) console.log('  [' + m.type() + ']', m.text().slice(0, 1500)); });
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => window.shot);
  for (const sc of scenes) {
    if (only.length && !only.includes(sc.id)) continue;
    const spec = { w: +w, h: +h, quality: process.env.QUALITY || 'high', ...sc.at, opts: { ...(sc.opts || {}), ...JSON.parse(process.env.OPTS || '{}') } };
    if (spec.gpx) spec.gpx = '/abs' + spec.gpx;
    try {
      const log = await page.evaluate((s) => window.look(s), spec);
      console.log(sc.id, JSON.stringify(log));
      const save = (k, u) => fs.writeFileSync(`${out}/${prefix}-${sc.id}-${k}.jpg`, Buffer.from(u.split(',')[1], 'base64'));
      await page.evaluate(() => {
        const W = window.W, near = W.terrain.near, up = near.update.bind(near);
        W.pipe.single(true); // (each picture on its own)
        window.HOLD = null;
        if (window.LIGHTONLY) near.r[0] = 0.01;
        near.update = (c) => up(window.HOLD || c);
        const cv = () => { const c = document.createElement('canvas'); c.width = W.canvas.width; c.height = W.canvas.height; return c; };
        const take = (o) => { window.shot({ cam: 'chase', jpg: true, dt: 1e-4, ...o }); const c = cv(), g = c.getContext('2d'); g.drawImage(W.canvas, 0, 0); return { c, d: g.getImageData(0, 0, c.width, c.height).data }; };
        const diff = (A, B) => {
          const w = A.c.width, h = A.c.height, K = 24, nx = (w / K) | 0, ny = (h / K) | 0, m = new Float32Array(nx * ny);
          for (let y = 0; y < ny * K; y++) for (let x = 0; x < nx * K; x++) {
            const o = (y * w + x) * 4;
            m[((y / K) | 0) * nx + ((x / K) | 0)] += (A.d[o] - B.d[o]) * 0.3 + (A.d[o + 1] - B.d[o + 1]) * 0.59 + (A.d[o + 2] - B.d[o + 2]) * 0.11;
          }
          // (the mean tone of each block of 24 pixels: a tree that changes its shape or its colour, not the grain)
          let top = 0, at = 0, over = 0, sum = 0;
          m.forEach((v, q) => { v = Math.abs(v) / (K * K); if (v > 6) over++; if (v > 3) sum += v; if (v > top) { top = v; at = q; } });
          return { top: +top.toFixed(1), over, sum: Math.round(sum), x: (at % nx) * K + K / 2, y: ((at / nx) | 0) * K + K / 2 };
        };
        const pair = (L, r) => {
          const w = 300, h = 240, c = document.createElement('canvas'); c.width = w * L.length; c.height = h;
          const x = Math.max(0, Math.min(L[0].c.width - w, r.x - w / 2)), y = Math.max(0, Math.min(L[0].c.height - h, r.y - h / 2));
          L.forEach((q, n) => c.getContext('2d').drawImage(q.c, x, y, w, h, n * w, 0, w, h));
          return c.toDataURL('image/jpeg', 0.92);
        };
        window.stepRide = (at) => {
          window.HOLD = window.LAST || null;
          const A = take({ at });
          // (and with the levels of 1 m before)
          if (window.LAST) { const n = W.camera, q = n.clone(), v = q.position.clone().sub(window.LAST.position); if (v.lengthSq() > 0.01) q.position.addScaledVector(v.normalize(), -1); q.updateMatrixWorld(true); window.HOLD = q; }
          const C = take({ at });
          window.HOLD = null;
          const B = take({ at }), r = diff(A, B), one = diff(C, B);
          window.LAST = W.camera.clone();
          return { ...r, one: { ...one, img: pair([C, B], one) }, noise: window.NOISE ? 0 : (window.NOISE = 1, diff(B, take({ at })).top), r0: +near.radius[0].toFixed(1), r1: +near.radius[1].toFixed(1), img: pair([A, B], r) };
        };
        // the same view with one level only, for all the trees up to 90 m
        window.levels = (at) => {
          const old = { r: near.r, least: near.least, triangles: near.triangles, screens: near.screens };
          const L = [[90, 90], [0.01, 90], [0.01, 0.02]].map(([a, b], n) => {
            near.r = [a / (near.sharp || 1), b / (near.sharp || 1), old.r[2]]; near.least = 0; near.triangles = 1e9; near.screens = 1e9; near.time = 0;
            take({ at }); near.time = 0;
            return take({ at });
          });
          Object.assign(near, old); near.time = 0; take({ at });
          return { a: diff(L[0], L[1]), b: diff(L[1], L[2]), imgs: L.map((q) => q.c.toDataURL('image/jpeg', 0.9)) };
        };
      });
      const { from, step = 4, n = +(process.env.N || 50) } = sc.ride, worst = [];
      const t0 = Date.now();
      for (let k = -1; k < n; k++) {
        const r = await page.evaluate((at) => window.stepRide(at), from + step * k);
        if (k < 0) { console.log('  noise', r.noise); continue; }
        worst.push({ ...r, k });
      }
      console.log('  ', sc.id, 'per metre: tops', worst.map((r) => r.one.top).join(' '));
      console.log('  ', sc.id, 'PER METRE over 6:', worst.reduce((a, r) => a + r.one.over, 0), 'sum over 3:', worst.reduce((a, r) => a + r.one.sum, 0), 'max', Math.max(...worst.map((r) => r.one.top)), 'PER STEP sum over 3:', worst.reduce((a, r) => a + r.sum, 0));
      console.log('  ', sc.id, 'tops', worst.map((r) => r.top).join(' '));
      console.log('  ', sc.id, 'mean top', (worst.reduce((a, r) => a + r.top, 0) / n).toFixed(2), 'max', Math.max(...worst.map((r) => r.top)), 'blocks over 6:', worst.reduce((a, r) => a + r.over, 0), 'radii', worst[0].r0, worst[0].r1, worst[n - 1].r0, worst[n - 1].r1, 'in', Math.round((Date.now() - t0) / 1000), 's');
      for (const r of worst.sort((a, b) => b.top - a.top).slice(0, 4)) { console.log('  ', 'worst', r.k, r.top, r.x, r.y); save('w' + String(r.k).padStart(2, '0'), r.img); }
      for (const r of [...worst].sort((a, b) => b.one.top - a.one.top).slice(0, 6)) { console.log('  ', 'worst metre', r.k, r.one.top, r.one.over, r.one.x, r.one.y); save('m' + String(r.k).padStart(2, '0'), r.one.img); }
      for (const f of sc.levels || [0]) {
        const r = await page.evaluate((at) => window.levels(at), from + f);
        console.log('  ', 'levels at', f, 'fine/light', JSON.stringify(r.a), 'light/picture', JSON.stringify(r.b));
        r.imgs.forEach((u, q) => save('l' + f + '-' + q, u));
      }
    } catch (e) { console.log('FAIL', sc.id, e.message.slice(0, 600)); }
  }
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true });
  console.log('END');
});
