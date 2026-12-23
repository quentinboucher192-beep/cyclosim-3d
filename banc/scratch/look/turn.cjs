// Which materials appear only during the ride (each one is a freeze on a real
// computer): node progs.cjs <project> <gpx> <km from> <km to> <step km> <quality>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad';
const [proj, gpx, a, b, step, quality = 'medium'] = process.argv.slice(2);
const dir = fs.mkdtempSync(`${SP}/look/b-`);
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${SP}/look/jerk2.js`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
fs.writeFileSync(`${dir}/index.html`, '<!doctype html><meta charset=utf-8><body style="margin:0;background:#222"><div id=box></div><script type=module src=bench.js></script>');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  if (tiles.handle(q, r)) return;
  const u = decodeURIComponent(q.url.split('?')[0]);
  const f = u.startsWith('/assets/') ? proj + u : u.startsWith('/abs/') ? u.slice(4) : path.join(dir, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
});
srv.listen(0, async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 180 } });
  await ctx.addInitScript(`localStorage.setItem('cyclo:tileUrls', JSON.stringify({ dem: '/tiles/dem/{z}/{x}/{y}.png', ign: '/tiles/ign/{z}/{x}/{y}.jpg', s2: '/tiles/s2/{z}/{x}/{y}.jpg', vec: '/tiles/vec/{z}/{x}/{y}.json' }));`);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('  [' + m.type() + ']', m.text().slice(0, 900)); });
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => window.shot);
  const log = await page.evaluate((s) => window.look(s), { ...(/^demo/.test(gpx) ? { demo: +gpx.slice(4) } : { gpx: '/abs' + gpx }), km: +a, span: Math.max(3, +b - +a + 1), quality, w: 320, h: 180 });
  console.log('start', JSON.stringify(log).slice(0, 400));
  // Turning on the spot, then riding: the picture with the trees kept in the
  // pool must be the one with a pool filled just now.
  const r = await page.evaluate(async () => {
    const W = window.W, T = W.terrain, C = T.crowd, cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
    cv.width = 480; cv.height = 270;
    const wait = () => new Promise((r) => setTimeout(r, 10));
    const grab = () => { W.render(); g.drawImage(W.canvas, 0, 0, 480, 270); return g.getImageData(0, 0, 480, 270).data; };
    const diff = (x, y) => { let n = 0; for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 60) n++; return n; };
    const out = { total: C.total, turn: [], ride: [], fills: 0, kept: [] };
    const fill = C._fill;
    let fills = 0;
    C._fill = function (m) { if (m === C.view) fills++; return fill.apply(this, arguments); };
    W.rider.visible = false;
    const cam = W.camera, up = cam.up.clone().set(0, 1, 0), time = W.time;
    for (let i = 0; i < 33; i++) {
      cam.rotateOnWorldAxis(up, 0.195);
      cam.updateMatrixWorld();
      T.lod(cam);
      const k = fills, x = grab();
      C.fresh = true; C.update(cam);
      out.turn.push(diff(x, grab()));
      await wait();
    }
    out.fills = fills;
    const s0 = W.s;
    for (let i = 0; i < 40; i++) {
      W.setState(s0 + i * 38, 8, 85, 220);
      W.update(0.04);
      const x = grab();
      C.fresh = true; C.update(cam);
      out.ride.push(diff(x, grab()));
      await wait();
    }
    // without a forced refill: how many are done
    fills = 0;
    for (let i = 0; i < 40; i++) { W.setState(s0 + 280 + i * 7, 8, 85, 220); W.update(0.04); W.render(); await wait(); }
    out.fillsRide = fills;
    C._fill = fill;
    out.err = W.renderer.getContext().getError();
    return out;
  });
  console.log(JSON.stringify(r));
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true });
  console.log('END');
});
