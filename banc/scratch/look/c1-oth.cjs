// The time the page's processor spends on one picture (the 3D engine only),
// with the functions that take it: node cpu.cjs <project> <gpx> <km> <quality>
if (require('fs').existsSync(__dirname + '/c1-pause')) { console.log('PAUSED'); process.exit(0); }
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad';
const [proj, gpx, km, quality = 'low', N = '150'] = process.argv.slice(2);
const dir = fs.mkdtempSync(`${SP}/look/b-`);
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${SP}/look/${process.env.BENCH || 'c1-oth.js'}`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', '--keep-names', `--alias:proj=${proj}/src/renderer/${process.env.PJS || 'js'}`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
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
  const ctx = await browser.newContext({ viewport: { width: 320, height: 180 } });
  await ctx.addInitScript(`localStorage.setItem('cyclo:tileUrls', JSON.stringify({ dem: '/tiles/dem/{z}/{x}/{y}.png', ign: '/tiles/ign/{z}/{x}/{y}.jpg', s2: '/tiles/s2/{z}/{x}/{y}.jpg', vec: '/tiles/vec/{z}/{x}/{y}.json' }));`);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('  [' + m.type() + ']', m.text().slice(0, 900)); });
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => window.shot);
  await page.evaluate((s) => window.look(s), { gpx: '/abs' + gpx, km: +km, span: 1.2, quality, w: 320, h: 180 });
  const cdp = await ctx.newCDPSession(page);
  const r0 = await page.evaluate(async (o) => {
    const W = window.W;
    const st = window.ready1(o);
    W.setState(W.s + 3, 8, 85, 220); W.snap(); W.update(0.05, { sync: true }); await W.terrain.whenDraped(90000);
    await window.pics(40);
    return st;
  }, { turns: +(process.env.TURNS || 2) });
  console.log(JSON.stringify(r0));
  console.log('GROUP', await page.evaluate(() => window.group(10)));
  const run = (n, mode, G) => page.evaluate(([n, mode, G]) => window.pics(n, 0.02, mode, G), [n, mode, G]), L = (process.env.COUNTS || '0,1,5,10').split(',').map(Number);
  await run(60, '', 10);
  for (const G of L) { const t = await run(80, 'time', G), k = await run(6, 'count', G); console.log('CALLS', G, 'seen', t.seen, JSON.stringify(Object.fromEntries(Object.entries(t.T).filter(([k]) => /other|rider/.test(k)))), 'all', Object.values(t.T).reduce((a, x) => a + x[0], 0).toFixed(1), JSON.stringify(Object.fromEntries(Object.entries(k.C).filter(([k]) => /others|rider/.test(k))))); }
  // (the work of the card's process: its main thread, in ticks of 10 ms)
  const cards = () => { let n = 0; for (const p of fs.readdirSync('/proc')) { if (!/^\d+$/.test(p)) continue; try { const c = fs.readFileSync(`/proc/${p}/cmdline`, 'utf8'); if (!c.includes('--type=gpu-process')) continue; const st = fs.readFileSync(`/proc/${p}/task/${p}/stat`, 'utf8').split(') ')[1].split(' '); n += +st[11] + +st[12]; } catch { /* gone */ } } return n * 10; };
  if (process.env.CARD) for (let k = 0; k < 2; k++) for (const G of L) { const n = 1500, a = cards(); await run(n, '', G); console.log('CARD', G, ((cards() - a) / n).toFixed(3), 'ms a picture'); }
  if (process.env.ROUNDS !== '0') for (const G of L) { const r = []; for (let i = 0; i < +(process.env.ROUNDS || 6); i++) r.push(await run(+N, '', G)); const m = (f) => r.map(f).sort((a, b) => a - b)[r.length >> 1]; console.log('TIME', G, 'move', m((x) => x.mv[0]), 'update', m((x) => x.up[0]), 'draw', m((x) => x.dr[0]), 'draws of the rounds', r.map((x) => x.dr[0]).join(' ')); }
  if (process.env.PROF) {
    await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 100 }); await cdp.send('Profiler.start'); const n = 600; await run(n, '', 10); const { profile } = await cdp.send('Profiler.stop');
    const by = new Map(profile.nodes.map((q) => [q.id, { ...q, t: 0, self: 0 }])), dt = profile.timeDeltas; profile.samples.forEach((id, i) => (by.get(id).self += (dt[i] || 0) / 1000 / n));
    const tot = (q) => (q.t = q.self + (q.children || []).reduce((a, c) => a + tot(by.get(c)), 0)); tot(by.get(profile.nodes[0].id));
    const top = new Map(); const walk = (q, d, under) => { const k = q.callFrame.functionName || '(anon)', on = under || /^(move|draw|_rider|_shadow|lay)$/.test(k) && k; if (on) { const m = top.get(on) || top.set(on, new Map()).get(on); m.set(k, (m.get(k) || 0) + q.self); if (q.t > 0.03 && d < 14) console.log('  '.repeat(d) + q.t.toFixed(3) + ' ' + k); } for (const c of q.children || []) walk(by.get(c), on ? d + 1 : 0, on); }; walk(by.get(profile.nodes[0].id), 0, '');
    for (const [k, m] of top) console.log('SELF', k, [...m].sort((a, b) => b[1] - a[1]).slice(0, 22).map(([a, b]) => a + ' ' + b.toFixed(3)).join(', '));
  }
  await browser.close(); srv.close(); fs.rmSync(dir, { recursive: true }); console.log('END');
});
