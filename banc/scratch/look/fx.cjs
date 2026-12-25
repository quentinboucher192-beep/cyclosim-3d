// node fx.cjs <project> <prefix> <scenes.json> [w] [h] : the same picture with several sets of effects.
// scene: { id, at, opts, views: { name: { cam | eye+turn, at, pitch, yaw, sun } }, fx: { name: {...} } }
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad';
const [proj, prefix, file, w = 1920, h = 1009] = process.argv.slice(2);
const scenes = JSON.parse(fs.readFileSync(file.endsWith('.json') ? file : `${SP}/look/${file}.json`, 'utf8'));
const only = (process.env.ONLY || '').split(',').filter(Boolean);
const out = `${SP}/look/out`, dir = fs.mkdtempSync(`${SP}/look/b-`);
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${SP}/look/${fs.existsSync(`${proj}/src/renderer/js/world/effects.js`) ? 'fx-page' : 'bench'}.js`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
fs.writeFileSync(`${dir}/index.html`, '<!doctype html><meta charset=utf-8><body style="margin:0;background:#222"><div id=box></div><script type=module src=bench.js></script>');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  if (tiles.handle(q, r)) return;
  const u = decodeURIComponent(q.url.split('?')[0]);
  const f = u.startsWith('/assets/') ? proj + u : u.startsWith('/abs/') ? u.slice(4) : path.join(dir, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
});
// One picture after a second of riding: the pictures before are put together, the speed is there.
// again: the place is the one of the last picture, where only the effects change
const draw = async ({ view: v, fx, again, n = again ? 4 : 10, scale = 0.72, turns = 2, jpg }) => {
  const W = window.W, gl = W.renderer.getContext(), T = window.THREE;
  const has = !!W.setEffects;
  if (has) { W.setEffects(fx); W.pipe.more.now = !v.later; }
  if (v.ghosts && !W.ghosts) await W.setGhosts(v.ghosts.map((g) => ({ jersey: g.jersey })));
  W.pipe.setSize(W.canvas.width, W.canvas.height, scale);
  if (W.two) W.two.turns = turns;
  W.exportSize = null;
  if (v.whole != null && W.two) W.whole(v.whole);
  const speed = v.speed ?? 8, dt = 1 / 30;
  if (!again) W.time = v.time ?? 40;
  if (v.yaw == null) W.setCameraMode(v.cam || 'chase');
  let sun = null;
  const c = W.camera;
  let err = 0, base = v.s0 ?? (window.__s0 ?? (window.__s0 = W.s));
  base += v.at || 0;
  for (let i = 0; i < n; i++) {
    const s = base + (again ? 0 : (i + 1 - n) * dt * speed);
    W.setState(s, speed, 85, 220);
    if (!i && !again) W.snap();
    W.update(dt, { sync: true });
    if (v.yaw != null) {
      // eye: [forward, right, up] from the rider; yaw: from the way of the road, or from the sun (sun: true)
      const p = W.path.sample(W.s, {}), [f, r, u] = v.eye || [-6, 0, 2], x = p.x + p.tx * f - p.tz * r, z = p.z + p.tz * f + p.tx * r;
      c.position.set(x, Math.max(p.y, W.field.height(x, z)) + u, z);
      const a = (v.sun ? Math.atan2(W.sunDir.z, W.sunDir.x) : Math.atan2(p.tz, p.tx)) + (v.yaw * Math.PI) / 180, e = ((v.pitch || 0) * Math.PI) / 180;
      c.lookAt(x + Math.cos(e) * Math.cos(a), c.position.y + Math.sin(e), z + Math.cos(e) * Math.sin(a));
      c.updateMatrixWorld();
    }
    W.rider.visible = v.rider !== false && v.cam !== 'fpv';
    if (W.ghosts) W.ghosts.move(v.ghosts ? v.ghosts.map((g) => ({ s: s + g.ahead, side: g.side, speed, cadence: 80, power: 200 })) : [], dt);
    W.render();
    err = err || gl.getError();
  }
  return { img: W.canvas.toDataURL(jpg ? 'image/jpeg' : 'image/png', 0.93), err, said: has && W.pipe.more ? { shows: W.pipe.more.shows, there: W.pipe.more.there, close: W.pipe.more.close, sun: W.pipe.more.at.value.toArray() } : 0 };
};
srv.listen(0, async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h } });
  await ctx.addInitScript(`localStorage.setItem('cyclo:tileUrls', JSON.stringify({ dem: '/tiles/dem/{z}/{x}/{y}.png', ign: '/tiles/ign/{z}/{x}/{y}.jpg', s2: '/tiles/s2/{z}/{x}/{y}.jpg', vec: '/tiles/vec/{z}/{x}/{y}.json' }));`);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('  [' + m.type() + ']', m.text().slice(0, 2500)); });
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => window.shot);
  for (const sc of scenes) {
    if (only.length && !only.includes(sc.id)) continue;
    const spec = { w: +w, h: +h, quality: process.env.QUALITY || 'high', ...sc.at, opts: { ...(sc.opts || {}), ...JSON.parse(process.env.OPTS || '{}') } };
    if (spec.gpx) spec.gpx = '/abs' + spec.gpx;
    try {
      const log = await page.evaluate((s) => ((window.__s0 = null), window.look(s)), spec);
      console.log(sc.id, log.ms, 'ms');
      for (const [vn, v] of Object.entries(sc.views)) for (const [fn, fx] of Object.entries(sc.fx)) {
        if (v.only && !v.only.includes(fn)) continue;
        if (v.film) {
          if (sc.last !== vn) await page.evaluate(() => window.filmGone());
          sc.last = vn;
          const t = Date.now(), r = await page.evaluate((o) => window.filmed(o), { ...v.film, fx });
          if (r.img) fs.writeFileSync(`${out}/${prefix}-${sc.id}-${vn}-${fn}.jpg`, Buffer.from(r.img.split(',')[1], 'base64'));
          console.log('  ', vn, fn, Date.now() - t, 'ms', r.err ? 'GLERR ' + r.err : '', JSON.stringify(r.said));
          continue;
        }
        // (the first of a view is drawn for nothing: then all are of the same place)
        if (sc.last !== vn) await page.evaluate(draw, { view: v, fx: null, again: false, ...(sc.draw || {}), jpg: true });
        sc.last = vn;
        const t = Date.now(), r = await page.evaluate(draw, { view: v, fx, again: sc.last === vn, ...(sc.draw || {}), jpg: !!process.env.LIGHT });
        fs.writeFileSync(`${out}/${prefix}-${sc.id}-${vn}-${fn}.${process.env.LIGHT ? 'jpg' : 'png'}`, Buffer.from(r.img.split(',')[1], 'base64'));
        console.log('  ', vn, fn, Date.now() - t, 'ms', r.err ? 'GLERR ' + r.err : '', JSON.stringify(r.said));
      }
    } catch (e) { console.log('FAIL', sc.id, e.message.slice(0, 1500)); }
  }
  await browser.close();
  srv.close();
  console.log('END');
});
