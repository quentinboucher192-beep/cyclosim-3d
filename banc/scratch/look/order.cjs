// What the order of the drawing changes: node order.cjs <project> <gpx|demoN> <km> <quality> [w h] [scale] [light]
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad';
const [proj, gpx, km, quality, w = 1920, h = 1009, scale = 0.5, light = 2] = process.argv.slice(2);
const dir = fs.mkdtempSync(`${SP}/look/b-`);
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${SP}/look/bench.js`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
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
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h } });
  await ctx.addInitScript(`localStorage.setItem('cyclo:tileUrls', JSON.stringify({ dem: '/tiles/dem/{z}/{x}/{y}.png', ign: '/tiles/ign/{z}/{x}/{y}.jpg', s2: '/tiles/s2/{z}/{x}/{y}.jpg', vec: '/tiles/vec/{z}/{x}/{y}.json' }))`);
  const page = await ctx.newPage();
  page.setDefaultTimeout(900000);
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if ((m.type() === 'error') && !/GPU stall|Logarithmic|404/.test(m.text())) console.log('  [' + m.type() + ']', m.text().slice(0, 900)); });
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => window.shot);
  await page.evaluate((s) => window.look(s), { ...(/^demo/.test(gpx) ? { demo: +gpx.slice(4) } : { gpx: '/abs' + gpx }), km: +km, span: 2.2, quality, w: +w, h: +h });
  const r = await page.evaluate(async ([scale, light]) => {
    const W = window.W, R = W.renderer, gl = R.getContext();
    if (W.pipe.single) W.pipe.single(true);
    W.pipe.setSize(W.canvas.width, W.canvas.height, scale);
    W.lighten(light);
    W.setState(W.s, 8, 85, 220);
    W.snap(); W.update(0.0001, { sync: true }); W.render(); W.update(1 / 60); W.render();
    const b = W.terrain.bmats, walls = b ? new Set([...b.walls, b.roof, b.fronts.solid, b.fronts.cut]) : new Set(), dome = W.sky.dome;
    const tiles = () => new Set([...W.terrain.tiles.values()].map((t) => t.mesh));
    let T = tiles();
    const rank = (o, m) => (o === dome ? 9 : o.layers.mask & 4 ? (walls.has(m) ? 0 : 1) : o.layers.mask & 2 ? 2 : o.name === 'fused' || o.parent && o.parent.name === 'fused' ? -1 : T.has(o) ? 5 : 4);
    const front = (a, b) => { const ra = rank(a.object, a.material), rb = rank(b.object, b.material); return ra - rb || (ra === 5 ? a.z - b.z : a.material.id - b.material.id || a.z - b.z) || a.id - b.id; };
    const modes = {
      avant: () => { R.setOpaqueSort(null); dome.renderOrder = -1000; dome.material.depthTest = false; },
      devant: () => { R.setOpaqueSort(front); dome.renderOrder = 1000; dome.material.depthTest = true; },
      ciel: () => { R.setOpaqueSort(null); dome.renderOrder = 1000; dome.material.depthTest = true; },
    };
    const px = new Uint8Array(4), out = {}, imgs = {};
    const seq = [];
    const f = R.renderBufferDirect;
    for (const k in modes) out[k] = [];
    for (let i = 0; i < 9; i++) for (const k in modes) {
      modes[k]();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const t = performance.now();
      W.render();
      if (i === 8) imgs[k] = W.canvas.toDataURL('image/png');
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (i < 8) out[k].push(performance.now() - t);
      await new Promise((r) => setTimeout(r, 0));
    }
    const med = (v) => v.sort((a, b) => a - b);
    return { imgs, out: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, med(v).map(Math.round)])) };
  }, [+scale, +light]);
  console.log(gpx, km, quality, JSON.stringify(r.out));
  for (const k in r.imgs) fs.writeFileSync(`${SP}/look/out/order-${gpx.replace(/\W/g, '').slice(-8)}-${km}-${k}.png`, Buffer.from(r.imgs[k].split(',')[1], 'base64'));
  await browser.close(); srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log('END');
});
