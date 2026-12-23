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
  await ctx.addInitScript(`localStorage.setItem('cyclo:tileUrls', JSON.stringify({ dem: '/tiles/dem/{z}/{x}/{y}.png', ign: '/tiles/ign/{z}/{x}/{y}.jpg', s2: '/tiles/s2/{z}/{x}/{y}.jpg', vec: '/tiles/vec/{z}/{x}/{y}.json' }));`);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || process.env.LOG) console.log('  [' + m.type() + ']', m.text().slice(0, 1500)); });
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => window.shot);
  // (several pictures of each view, put together as in a ride: see temporal.js)
  await page.evaluate((n) => {
    window.shot = async ({ cam = 'chase', rider = true } = {}) => {
      if (window.seen !== window.W) {
        // (the pictures of the road and of the walls arrive)
        window.seen = window.W;
        window.W.render();
        await new Promise((r) => setTimeout(r, 2500));
      }
      const W = window.W, f = W.camera, s = W.s, gl = W.renderer.getContext(), t = performance.now(), px = new Uint8Array(4);
      W.setCameraMode(typeof cam === 'string' ? cam : 'chase');
      W.setState(s, 8, 85, 220);
      W.snap();
      if (W.pipe) W.pipe.fresh = true;
      for (let i = 0; i < n; i++) {
        W.setState(s, 8, 85, 220);
        W.update(1 / 60, { sync: true });
        if (typeof cam !== 'string') {
          const p = W.path.sample(s, {}), at = (a, r) => f.position.clone().set(p.x + p.tx * a - p.tz * r, 0, p.z + p.tz * a + p.tx * r), a = at(cam[0], cam[1]), b = at(cam[3], cam[4]);
          a.y = Math.max(p.y, W.field.height(a.x, a.z)) + cam[2];
          b.y = (cam[6] ? W.field.height(b.x, b.z) : p.y) + cam[5];
          f.position.copy(a);
          f.lookAt(b);
          f.updateMatrixWorld();
        }
        W.rider.visible = rider;
        W.render();
      }
      const img = W.canvas.toDataURL('image/png');
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const L = W.landShade, V = (v) => (v ? [v.x, v.y, v.z].map(Math.round) : 0);
      return { img, ms: Math.round(performance.now() - t), err: gl.getError(), stats: { ...W.stats, cam: V(f.position), rider: V(W.rider.position), land: L ? L.views.map((v) => [V(v.at), v.part, v.version, W.terrain.version, L.faults]) : 0, trees: (() => {
        const out = [], c = W.terrain.crowd, e = f.matrixWorld.elements;
        if (!c) return out;
        for (const T of c.tiles.values()) for (const q of T.cells) for (let i = q.a; i < q.b; i++) {
          const o = i * 6, x = T.data ? T.data[o] + T.cx : q.data[o] + q.cx, z = (T.data || q.data)[o + 2] + (T.cz ?? q.cz), dx = x - f.position.x, dz = z - f.position.z;
          if (Math.hypot(dx, dz) < 45) out.push([Math.round(dx), Math.round(dz), +(T.data || q.data)[o + 4].toFixed(2), T.cast ? 1 : 0, +(T.data || q.data)[o + 5].toFixed(1)].join(' '));
        }
        return out;
      })() } };
    };
  }, +(process.env.TIMES || 14));
  for (const sc of scenes) {
    if (only.length && !only.includes(sc.id)) continue;
    const spec = { w: +w, h: +h, quality: process.env.QUALITY || 'high', ...sc.at, opts: { ...(sc.opts || {}), ...JSON.parse(process.env.OPTS || '{}') } };
    if (spec.gpx) spec.gpx = '/abs' + spec.gpx;
    try {
      const log = await page.evaluate((s) => window.look(s), spec);
      console.log(sc.id, JSON.stringify(log));
      for (const [k, v] of Object.entries(sc.shots)) {
        if (v.film) {
          // a few seconds, frame after frame: { cam, film: { seconds, fps, speed } }
          const { seconds = 6, fps = 15, crf = 21 } = v.film, d = fs.mkdtempSync(`${SP}/look/f-`), t0 = Date.now();
          for (let i = 0; i < seconds * fps; i++) {
            const r = await page.evaluate((v) => window.shot(v), { ...v, dt: 1 / fps, jpg: true });
            fs.writeFileSync(`${d}/${String(i).padStart(4, '0')}.jpg`, Buffer.from(r.img.split(',')[1], 'base64'));
          }
          execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', `${d}/%04d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', String(crf), '-preset', 'slow', '-movflags', '+faststart', `${out}/${prefix}-${sc.id}-${k}.mp4`]);
          if (!process.env.KEEP) fs.rmSync(d, { recursive: true });
          else console.log('frames', d);
          console.log('  ', k, 'film', Math.round((Date.now() - t0) / 1000), 's');
          continue;
        }
        const r = await page.evaluate((v) => window.shot(v), v);
        fs.writeFileSync(`${out}/${prefix}-${sc.id}-${k}.png`, Buffer.from(r.img.split(',')[1], 'base64'));
        console.log('  ', k, r.ms, 'ms', r.err ? 'GLERR ' + r.err : '', JSON.stringify(r.stats));
      }
    } catch (e) { console.log('FAIL', sc.id, e.message.slice(0, 600)); }
  }
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true });
  console.log('END');
});
