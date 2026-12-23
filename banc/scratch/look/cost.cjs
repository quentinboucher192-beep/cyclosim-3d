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
      const W = window.W, R = W.renderer;
      if (window.at0 == null) window.at0 = W.s;
      W.setState(window.at0 + d, 8, 85, 220);
      W.snap();
      W.update(0.05, { sync: true });
      await W.terrain.whenDraped(60000);
      W.update(0.05, { sync: true });
      W.render();
      const sum = {}, f = R.renderBufferDirect;
      const inGroup = (o, g) => { for (; o; o = o.parent) if (o === g) return true; return false; };
      R.renderBufferDirect = function (cam, sc, geo, mat, obj, grp) {
        const t0 = R.info.render.triangles, c0 = R.info.render.calls;
        f.apply(this, arguments);
        const pass = cam === W.camera ? 'image' : cam === W.sun.shadow.camera ? 'ombre' : W.sunFar && cam === W.sunFar.shadow.camera ? 'ombreLoin' : cam.isOrthographicCamera ? 'dessus' : 'autre';
        let what = inGroup(obj, W.rider) ? 'cycliste' : W.terrain.near && inGroup(obj, W.terrain.near.group) ? 'arbres3d' : W.meadow && inGroup(obj, W.meadow.group) ? 'herbe' : inGroup(obj, W.road.group) ? 'route' : inGroup(obj, W.props.group) ? 'accessoires' : W.terrain.far && inGroup(obj, W.terrain.far.group || W.terrain.far.mesh) ? 'loin' : '';
        if (!what) {
          let g = obj; while (g && g.parent !== W.terrain.group) g = g.parent;
          what = g ? 'tuile:' + (obj.name || (obj.isInstancedMesh ? 'inst ' + (mat.name || mat.type) : (mat.name || mat.type))) : (obj.name || mat.name || mat.type);
        }
        const o = (sum[pass + ' ' + what] = sum[pass + ' ' + what] || [0, 0]);
        o[0] += R.info.render.triangles - t0;
        o[1] += R.info.render.calls - c0;
      };
      W.sunFar && (W.sunFar.shadow.needsUpdate = true);
      W.render();
      R.renderBufferDirect = f;
      return { st: W.stats, sum: Object.entries(sum).sort((x, y) => y[1][0] - x[1][0]).slice(0, 40).map(([k, v]) => `${k}: ${v[0]} tri, ${v[1]} appels`) };
    }, (km - +a) * 1000);
    console.log(km.toFixed(2), JSON.stringify(r.st), '\n   ' + r.sum.join('\n   '));
  }
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true });
  console.log('END');
});
