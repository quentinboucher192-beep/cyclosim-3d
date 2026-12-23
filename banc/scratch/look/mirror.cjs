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
  const log = await page.evaluate((s) => window.look(s), { gpx: '/abs' + gpx, km: +a, span: Math.max(3, +b - +a + 1), quality, w: 320, h: 180 });
  console.log('start', JSON.stringify(log).slice(0, 400));
  for (let km = +a; km <= +b + 1e-6; km += +step) {
    const r = await page.evaluate(async (d) => {
      const W = window.W, R = W.renderer, M = W.water.mirror;
      if (window.at0 == null) window.at0 = W.s;
      W.setState(window.at0 + d, 8, 85, 220);
      W.snap();
      W.update(0.05, { sync: true });
      await W.terrain.whenDraped(60000);
      const f = R.render, out = [], wait = () => new Promise((r) => setTimeout(r, 30));
      let n = 0;
      R.render = function (s, c) { if (M && c === M.cam) n++; return f.apply(this, arguments); };
      for (let i = 0; i < 24; i++) {
        W.setState(window.at0 + d + i * 0.3, 8, 85, 220);
        W.update(0.04);
        n = 0;
        W.render();
        out.push(n);
        await wait();
      }
      R.render = f;
      return { lakes: (W.water.lakes || []).length, draws: out.join(''), calls: W.stats.calls, err: R.getContext().getError() };
    }, (km - +a) * 1000);
    console.log(km.toFixed(2), JSON.stringify(r));
  }
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true });
  console.log('END');
});
