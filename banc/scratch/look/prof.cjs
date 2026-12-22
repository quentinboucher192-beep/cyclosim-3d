// Where the processor's time goes during a ride, function by function:
// node prof.cjs <project> <gpx> <km from> <km to> <quality>   SECS= SPEED= MIN= (ms: only the updates longer than that)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad';
const [proj, gpx, a, b, quality = 'medium'] = process.argv.slice(2);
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
  page.setDefaultTimeout(900000);
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('  [' + m.type() + ']', m.text().slice(0, 900)); });
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => window.shot);
  const log = await page.evaluate((s) => window.look(s), { gpx: '/abs' + gpx, km: +a, span: Math.max(3, +b - +a + 1), quality, w: 320, h: 180 });
  console.log('start', JSON.stringify(log).slice(0, 200));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 250 });
  // each update under its own mark, so that the long ones can be told apart
  await page.evaluate(() => {
    const W = window.W, up = W.update.bind(W);
    window.longOnes = [];
    W.update = function update_(dt, o) { const t = performance.now(); up(dt, o); const e = performance.now(); if (e - t > 12) window.longOnes.push([t * 1000, e * 1000, W.s]); };
    window.t0us = performance.now() * 1000;
  });
  await cdp.send('Profiler.start');
  const mark = await page.evaluate(() => performance.now() * 1000);
  const r = await page.evaluate((o) => window.jerk(o), { seconds: +(process.env.SECS || 60), speed: +(process.env.SPEED || 18), every: 1e9 });
  const { profile } = await cdp.send('Profiler.stop');
  const longs = await page.evaluate(() => window.longOnes);
  console.log(JSON.stringify({ update: r.update, worst: r.worst, mean: r.mean }));
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  for (const n of profile.nodes) for (const c of n.children || []) byId.get(c).parent = n;
  const name = (n) => `${n.callFrame.functionName || '(anon)'}:${n.callFrame.lineNumber + 1}`;
  let t = profile.startTime;
  const off = profile.startTime - mark, self = new Map(), incl = new Map(), add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
  const one = [];
  longs.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]));
  const L = longs.slice(0, 400).map((l) => ({ from: l[0] + off, to: l[1] + off, ms: (l[1] - l[0]) / 1000, s: l[2], incl: new Map() })).sort((x, y) => x.from - y.from);
  let li = 0;
  for (let i = 0; i < profile.samples.length; i++) {
    t += profile.timeDeltas[i];
    const dt = profile.timeDeltas[i + 1] || 0, n = byId.get(profile.samples[i]);
    while (li < L.length && L[li].to < t) li++;
    const inLong = li < L.length && t >= L[li].from ? L[li] : null;
    if (!inLong) continue;
    add(self, name(n), dt);
    const seen = new Set();
    for (let p = n; p; p = p.parent) { const k = name(p); if (!seen.has(k)) { seen.add(k); add(incl, k, dt); add(inLong.incl, k, dt); } }
  }
  const top = (m, k) => [...m].sort((x, y) => y[1] - x[1]).slice(0, k).map(([n, v]) => `${(v / 1000).toFixed(0).padStart(7)} ms  ${n}`).join('\n');
  console.log(`${longs.length} updates longer than 12 ms\n--- self time in them\n${top(self, 30)}\n--- with what they call\n${top(incl, 45)}`);
  for (const l of L.sort((x, y) => y.ms - x.ms).slice(0, 12)) console.log(`== ${l.ms.toFixed(0)} ms at ${l.s.toFixed(0)} m: ` + [...l.incl].sort((x, y) => y[1] - x[1]).slice(3, 16).map(([n, v]) => `${n} ${(v / 1000).toFixed(0)}`).join(' | '));
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true });
  console.log('END');
});
