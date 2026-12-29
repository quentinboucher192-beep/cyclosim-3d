// node progs-src.cjs <project> <gpx|demoN> <km> <quality> <name>: the sources of all the programs asked for at the
// loading of a ride there -> out/progs-<name>.json ([{ src: [vertex, fragment], bind }])
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = path.resolve(__dirname, '..');
const [proj, gpx, km, quality, name] = process.argv.slice(2);
const dir = fs.mkdtempSync(`${SP}/look/p-`);
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${SP}/look/warm-feux.js`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
{ const f = `${dir}/bench.js`; fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/(var __copyProps = \(to, from, except, desc\) => \{)/, '$1 if (from instanceof Uint8Array) return to;')); } // (the models: not byte by byte)
fs.writeFileSync(`${dir}/index.html`, '<!doctype html><meta charset=utf-8><body style="margin:0;background:#222"><div id=box></div><script type=module src=bench.js></script>');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  if (tiles.handle(q, r)) return;
  const u = decodeURIComponent(q.url.split('?')[0]);
  const f = u.startsWith('/assets/') ? proj + u : u.startsWith('/abs/') ? u.slice(4) : path.join(dir, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
});
const HOOK = `(() => {
  window.__progs = [];
  const P = WebGL2RenderingContext.prototype, S = new WeakMap(), A = new WeakMap(), B = new WeakMap();
  const wrap = (n, f) => { const o = P[n]; P[n] = function (...a) { return f.call(this, o, a); }; };
  wrap('shaderSource', function (o, a) { S.set(a[0], a[1]); return o.apply(this, a); });
  wrap('attachShader', function (o, a) { if (!A.has(a[0])) A.set(a[0], []); A.get(a[0]).push(S.get(a[1])); return o.apply(this, a); });
  wrap('bindAttribLocation', function (o, a) { if (!B.has(a[0])) B.set(a[0], []); B.get(a[0]).push([a[1], a[2]]); return o.apply(this, a); });
  wrap('linkProgram', function (o, a) { window.__progs.push({ src: A.get(a[0]), bind: B.get(a[0]) || [] }); return o.apply(this, a); });
})()`;
srv.listen(0, async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 180 } });
  await ctx.addInitScript(`localStorage.setItem('cyclo:tileUrls', JSON.stringify({ dem: '/tiles/dem/{z}/{x}/{y}.png', ign: '/tiles/ign/{z}/{x}/{y}.jpg', s2: '/tiles/s2/{z}/{x}/{y}.jpg', vec: '/tiles/vec/{z}/{x}/{y}.json' }));`);
  await ctx.addInitScript(HOOK);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('  [' + m.type() + ']', m.text().slice(0, 900)); });
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => window.shot);
  const src = gpx.startsWith('demo') ? { demo: +gpx.slice(4) } : { gpx: '/abs' + gpx };
  const log = await page.evaluate((s) => window.look(s), { ...src, km: +km, span: +(process.env.SPAN || 60), quality, w: 320, h: 180, warm: true });
  console.log('prepare', JSON.stringify(log.warm));
  // (those of the rain and of the snow)
  await page.evaluate(() => { const w = window.W.pipe && window.W.pipe.weather; if (!w || !w._ask) return; for (const sky of ['rain', 'snow']) { window.W.setDay({ hour: 15, sky }); for (let k = 0; k < 6; k++) { window.W.update(0.05, { sync: true }); window.W.render(); w._ready(); } } });
  const list = await page.evaluate(() => { const seen = new Set(), o = []; for (const p of window.__progs) { const k = p.src.join('\u0001') + JSON.stringify(p.bind); if (!seen.has(k)) { seen.add(k); o.push(p); } } return JSON.stringify(o); });
  fs.writeFileSync(`${SP}/look/out/progs-${name}.json`, list);
  console.log(name, JSON.parse(list).length, 'programmes');
  await browser.close(); srv.close(); fs.rmSync(dir, { recursive: true });
  console.log('END');
});
