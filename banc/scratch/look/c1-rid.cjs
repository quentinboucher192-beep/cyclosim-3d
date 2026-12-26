// The time the page's processor spends on one picture (the 3D engine only),
// with the functions that take it: node cpu.cjs <project> <gpx> <km> <quality>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad';
const [proj, gpx, km, quality = 'low', N = '150'] = process.argv.slice(2);
const dir = fs.mkdtempSync(`${SP}/look/b-`);
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${SP}/look/${process.env.BENCH || 'c1-rid.js'}`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', '--keep-names', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
fs.writeFileSync(`${dir}/index.html`, '<!doctype html><meta charset=utf-8><body style="margin:0;background:#222"><div id=box></div><script type=module src=bench.js></script>');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  if (tiles.handle(q, r)) return;
  const u = decodeURIComponent(q.url.split('?')[0]);
  const f = u.startsWith('/assets/') ? proj + u : u.startsWith('/abs/') ? u.slice(4) : path.join(dir, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
});
srv.listen(0, async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 900, height: 700 } });
  await ctx.addInitScript(`localStorage.setItem('cyclo:tileUrls', JSON.stringify({ dem: '/tiles/dem/{z}/{x}/{y}.png', ign: '/tiles/ign/{z}/{x}/{y}.jpg', s2: '/tiles/s2/{z}/{x}/{y}.jpg', vec: '/tiles/vec/{z}/{x}/{y}.json' }));`);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('  [' + m.type() + ']', m.text().slice(0, 900)); });
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => window.shot);
  const cdp = await ctx.newCDPSession(page);
  const L = await page.evaluate((a) => (a[0] === 'garage' ? window.garage(a[1], a[2], a[3], a[4]) : window.ride(a[1], a[2], a[3], a[4], a[5])), process.env.MODE === 'garage' ? ['garage', 480, 480, +(process.env.FROM || 0), +(process.env.TO || 61)] : ['ride', +(process.env.W || 640), +(process.env.H || 360), quality, +(process.env.OTHERS || 0), JSON.parse(process.env.OPTS || '{}')]); fs.mkdirSync(`${SP}/look/out`, { recursive: true }); fs.writeFileSync(`${SP}/look/out/${process.env.OUT}`, require('zlib').gzipSync(JSON.stringify(L))); console.log('PIX', L.out.length, L.size, 'calls', L.out[0][2], 'others', L.ghosts, 'two', L.two, 'GL errors', L.errors.length, L.errors.slice(0, 5));
  await browser.close(); srv.close(); fs.rmSync(dir, { recursive: true }); console.log('END');
});
