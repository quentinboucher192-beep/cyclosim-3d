// The time the page's processor spends on one picture (the 3D engine only),
// with the functions that take it: node cpu.cjs <project> <gpx> <km> <quality>
if (require('fs').existsSync(__dirname + '/c1-pause')) { console.log('PAUSED'); process.exit(0); }
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad';
const [proj, gpx, km, quality = 'low', N = '150'] = process.argv.slice(2);
const dir = fs.mkdtempSync(`${SP}/look/b-`);
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${SP}/look/${process.env.BENCH || 'c1-cpu.js'}`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', '--keep-names', `--alias:proj=${proj}/src/renderer/${process.env.PJS || 'js'}`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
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
  const run = (n, mode, step) => page.evaluate(([n, step, mode]) => window.pics(n, step, mode), [n, step ?? 0.13, mode || '']);
  if (process.env.TABLE) {
    const t = await run(+N, 'time', +(process.env.STEP || 0.16)), c = await run(+N, 'count', +(process.env.STEP || 0.16));
    console.log('TABLE ' + JSON.stringify({ T: t.T, C: c.C, U: c.U, up: t.up, dr: t.dr }));
  }
  // in turn, in the same page: with, without
  const V = {}; for (let i = 0; i < +(process.env.ROUNDS || 4); i++) for (const on of process.env.TOGGLE ? [true, false] : [true]) { if (process.env.TOGGLE) await page.evaluate(([w, on]) => window.toggle(w, on), [process.env.TOGGLE, on]); const r = await run(+N, '', 0.02); (V[on ? 'with' : 'without'] ??= []).push([r.up[1], r.dr[1]]); }
  if (process.env.TOGGLE) await page.evaluate((w) => window.toggle(w, true), process.env.TOGGLE);
  console.log('TIME [update, draw] ms ' + JSON.stringify(V));
  if (process.env.PROF === '0') { await browser.close(); srv.close(); fs.rmSync(dir, { recursive: true }); console.log('END'); return; }
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start');
  await page.evaluate((N) => window.pics(+N), N);
  const { profile } = await cdp.send('Profiler.stop');
  const self = {}, total = profile.endTime - profile.startTime, by = new Map(profile.nodes.map((n) => [n.id, n]));
  profile.samples.forEach((id, i) => { const n = by.get(id), k = n.callFrame.functionName || '(anonymous) ' + n.callFrame.lineNumber; self[k] = (self[k] || 0) + (profile.timeDeltas[i] || 0); });
  for (const n of profile.nodes) for (const c of n.children || []) by.get(c).parent = n;
  const incl = {}; profile.samples.forEach((id, i) => { const seen = new Set(); for (let p = by.get(id); p; p = p.parent) { const k = p.callFrame.functionName; if (k && !seen.has(k)) { seen.add(k); incl[k] = (incl[k] || 0) + (profile.timeDeltas[i] || 0); } } });
  { // the tree of calls
    const ms = new Map(); profile.samples.forEach((id, i) => { for (let p = by.get(id); p; p = p.parent) ms.set(p, (ms.get(p) || 0) + profile.timeDeltas[i] / 1000 / +N); });
    const out = [], walk = (ns, d) => { const g = {}; for (const n of ns) { const f = n.callFrame, k = f.functionName || '(anonymous) ' + f.lineNumber; (g[k] ??= { t: 0, c: [] }).t += ms.get(n) || 0; g[k].c.push(...(n.children || []).map((c) => by.get(c))); }
      for (const [k, v] of Object.entries(g).sort((a, b) => b[1].t - a[1].t)) if (v.t > +(process.env.LEAST || 0.025) && d < 22 && !/readPixels/.test(k)) { out.push('  '.repeat(d) + v.t.toFixed(3) + ' ' + k); walk(v.c, d + 1); } };
    walk(profile.nodes.filter((n) => n.callFrame.functionName === 'window.pics' || (!process.env.ALLT && 0)), 0); console.log('TREE\n' + out.join('\n'));
  }
  console.log('--- with what they call\n' + Object.entries(incl).filter(([k]) => !/^\((idle|program|garbage|root)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([k, v]) => `${(v / 1000 / +N).toFixed(3)} ms ${k}`).join('\n') + '\n--- alone');
  console.log(Object.entries(self).filter(([k]) => !/^\((idle|program|garbage)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 46).map(([k, v]) => `${(v / 1000 / +N).toFixed(3)} ms ${k}`).join('\n'));
  await browser.close(); srv.close(); fs.rmSync(dir, { recursive: true }); console.log('END');
});
