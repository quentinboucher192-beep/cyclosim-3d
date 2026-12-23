// Which materials appear only during the ride (each one is a freeze on a real
// computer): node progs.cjs <project> <gpx> <km from> <km to> <step km> <quality>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad';
const [proj, gpx, a, b, step, quality = 'medium'] = process.argv.slice(2);
const dir = fs.mkdtempSync(`${SP}/look/w-`);
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${SP}/look/warmcast.js`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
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
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/ReadPixels|Logarithmic/.test(m.text()))) console.log('  [' + m.type() + ']', m.text().slice(0, 900)); });
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => window.shot);
  const src = gpx.startsWith('demo') ? { demo: +gpx.slice(4) } : { gpx: '/abs' + gpx };
  const log = await page.evaluate((s) => window.look(s), { ...src, km: +a, span: +(process.env.SPAN || 60), quality, w: 320, h: 180, warm: true, opts: JSON.parse(process.env.OPTS || '{}') });
  console.log('prepare', JSON.stringify(log.warm), 'monde', log.made, 'ms', JSON.stringify(log.stats));
  console.log('  ' + log.steps.join('\n  '));
  const k = await page.evaluate(() => window.known());
  console.log(k.length, 'programs');
  if (process.env.LIST) console.log(k.join('\n'));
  let late = 0;
  for (let km = +a; km <= +b + 1e-6; km += +step) {
    const r = await page.evaluate((d) => window.go(d), km * 1000);
    if (process.env.OPTS) console.log('   ', await page.evaluate(() => { const p = window.W.packer; return JSON.stringify({ on: p.on, sum: p.summary, longest: Math.round(p.stats.longest * 10) / 10, jobs: p.jobs.length, flying: p.flying.length, pool: p.pool.length, lent: p.lent }); }));
    late += r.fresh.filter((x) => !x.startsWith('   casts')).length;
    console.log(km.toFixed(2), r.n.join('>'), 'tex', r.tex.join('>'), r.fresh.length ? '\n   NEW ' + r.fresh.join('\n   NEW ') : '');
  }
  console.log('LATE', late);
  console.log('PACKER', await page.evaluate(() => { const w = window.W, p = w.packer; return JSON.stringify(p && { on: p.on, sum: p.summary, longest: p.stats.longest, jobs: p.jobs.length, flying: p.flying.length, pool: p.pool.length, buffers: p.buffers.length, gl: w.renderer.getContext().getError(), tex: w.renderer.info.memory.textures }); }));
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true });
  console.log('END');
});
