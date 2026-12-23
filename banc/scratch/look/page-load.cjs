// The freezes of the loading: node page-load.cjs <project> <gpx|demoN> <km> <quality>
//   SPAN= km kept around  TASK= ms: tasks listed (thread time)  STEP= ms: steps listed  RATE= slow down  AT= metres  W= H=
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad', ME = `${SP}/look`;
const [proj, gpx, km = '0', quality = 'medium'] = process.argv.slice(2);
fs.mkdirSync(`${ME}/tmp`, { recursive: true });
const dir = fs.mkdtempSync(`${ME}/tmp/b-`);
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${ME}/page-load.js`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', '--sourcemap=inline', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
// (a line of the bundle -> its file)
const where = [];
fs.readFileSync(`${dir}/bench.js`, 'utf8').split('\n').forEach((l, i) => { const m = /^\s*\/\/ (.*\.(js|glb))$/.exec(l); if (m && !/^\s/.test(l)) where.push([i + 1, path.basename(m[1])]); });
const fileOf = (line) => { let f = ''; for (const [l, n] of where) { if (l > line) break; f = n; } return f; };
fs.writeFileSync(`${dir}/index.html`, '<!doctype html><meta charset=utf-8><body style="margin:0;background:#222"><div id=box></div><script type=module src=bench.js></script>');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  if (tiles.handle(q, r)) return;
  const u = decodeURIComponent(q.url.split('?')[0]);
  const f = u.startsWith('/assets/') ? proj + u : u.startsWith('/abs/') ? u.slice(4) : path.join(dir, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
});
srv.listen(0, async () => {
  const browser = await chromium.launch({ env: { ...process.env, LOADKEY: String(process.pid) }, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info'] });
  const W = +(process.env.W || 320), H = +(process.env.H || 180);
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  await ctx.addInitScript(`localStorage.setItem('cyclo:tileUrls', JSON.stringify({ dem: '/tiles/dem/{z}/{x}/{y}.png', ign: '/tiles/ign/{z}/{x}/{y}.jpg', s2: '/tiles/s2/{z}/{x}/{y}.jpg', vec: '/tiles/vec/{z}/{x}/{y}.json' }));`);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || process.env.LOG) console.log('  [' + m.type() + ']', m.text().slice(0, 900)); });
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => window.make);
  // (the page goes first: its own work is what is measured)
  try { for (const l of execFileSync('ps', ['-eo', 'pid,ppid,args']).toString().split('\n')) { const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l); if (m && /--type=renderer/.test(m[3]) && m[3].includes('chrom')) { const up = fs.readFileSync(`/proc/${m[1]}/environ`, 'latin1'); if (up.includes('LOADKEY=' + process.pid)) execFileSync('renice', ['-n', '-9', '-p', m[1]]); } } } catch (e) { console.log('renice', e.message); }
  const src = gpx.startsWith('demo') ? { demo: +gpx.slice(4) } : { gpx: '/abs' + gpx };
  console.log('data', JSON.stringify(await page.evaluate((s) => window.data(s), { ...src, km: +km, span: +(process.env.SPAN || 60), quality, w: W, h: H })));
  const cdp = await ctx.newCDPSession(page), events = [];
  if (process.env.RIDE) {
    const n = +process.env.RIDE, log = await page.evaluate(([at]) => window.make(at), [+(process.env.AT || 0)]);
    console.log('make', JSON.stringify({ made: log.made, warm: log.warm, stats: log.stats, programs: log.programs }));
    await page.evaluate(() => window.ride(120)); // (the engine warms up)
    console.log('ride', JSON.stringify(await page.evaluate((n) => window.ride(n), n)));
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
    await cdp.send('Profiler.start');
    console.log('profiled', JSON.stringify(await page.evaluate((n) => window.ride(n), n)));
    const { profile } = await cdp.send('Profiler.stop'), byId = new Map(profile.nodes.map((q) => [q.id, q]));
    for (const q of profile.nodes) for (const c of q.children || []) byId.get(c).parent = q;
    const name = (q) => { const c = q.callFrame, f = c.url && c.url.includes('bench.js') ? fileOf(c.lineNumber + 1) : ''; return `${c.functionName || '(anon)'}${f ? ' ' + f + ':' + (c.lineNumber + 1) : ''}`; };
    const names = new Map(profile.nodes.map((q) => [q.id, name(q)])), self = new Map(), incl = new Map(), add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
    profile.samples.forEach((id, i) => {
      const dt = (profile.timeDeltas[i + 1] || 0) / 1000, seen = new Set();
      add(self, names.get(id), dt);
      for (let q = byId.get(id); q; q = q.parent) { const k = names.get(q.id); if (!seen.has(k)) { seen.add(k); add(incl, k, dt); } }
    });
    const top = (m, k) => [...m].filter(([q]) => !/^\((idle|program|root)|readPixels|nap|ride/.test(q)).sort((a, b) => b[1] - a[1]).slice(0, k).map(([q, v]) => `  ${(v / n).toFixed(3)} ms ${q}`).join('\n');
    console.log('own time per picture\n' + top(self, 60) + '\nwith what they call\n' + top(incl, 70));
    if (process.env.ALLOC) {
      // (what each picture throws away, by function)
      await cdp.send('HeapProfiler.enable');
      await cdp.send('HeapProfiler.collectGarbage');
      await cdp.send('HeapProfiler.startSampling', { samplingInterval: 2048, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
      console.log('allocating', JSON.stringify(await page.evaluate((n) => window.ride(n), n)));
      const { profile: q } = await cdp.send('HeapProfiler.stopSampling'), made = new Map();
      let all = 0;
      const walk = (x, up) => { const c = x.callFrame, f = c.url && c.url.includes('bench.js') ? fileOf(c.lineNumber + 1) : '', me = `${c.functionName || '(anon)'}${f ? ' ' + f + ':' + (c.lineNumber + 1) : ''}`, own = x.selfSize || 0; all += own; if (own) made.set(me + ' < ' + up, (made.get(me + ' < ' + up) || 0) + own); for (const y of x.children || []) walk(y, me); };
      walk(q.head, '');
      console.log('thrown away per picture', (all / n / 1024).toFixed(1), 'KB\n' + [...made].sort((a, b) => b[1] - a[1]).slice(0, 45).map(([k, v]) => `  ${(v / n / 1024).toFixed(2)} KB ${k}`).join('\n'));
    }
    if (process.env.MEMORY) {
      const parts = [];
      cdp.on('HeapProfiler.addHeapSnapshotChunk', (m) => parts.push(m.chunk));
      await cdp.send('HeapProfiler.collectGarbage');
      await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
      await browser.close();
      require('./page-heap.cjs').analyse(parts.join(''));
      srv.close(); fs.rmSync(dir, { recursive: true }); console.log('END');
      return;
    }
    await browser.close(); srv.close(); fs.rmSync(dir, { recursive: true }); console.log('END');
    return;
  }
  cdp.on('Tracing.dataCollected', (e) => { for (const x of e.value) events.push(x); });
  if (process.env.RATE) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +process.env.RATE });
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { recordMode: 'recordContinuously', includedCategories: ['toplevel', 'blink.user_timing', 'disabled-by-default-devtools.timeline', 'devtools.timeline', 'v8'] } });
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 400 });
  await cdp.send('Profiler.start');
  const log = await page.evaluate(([at, one]) => { performance.mark('make'); return one ? window.oneByOne(at, one) : window.make(at); }, [+(process.env.AT || 0), +(process.env.ONE || 0)]);
  const { profile } = await cdp.send('Profiler.stop');
  const steps = await page.evaluate(() => window.steps);
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.end');
  await done;
  console.log('make', JSON.stringify({ made: log.made, warm: log.warm, stats: log.stats, programs: log.programs }));
  console.log('  ' + log.steps.join('\n  '));
  if (log.keys && process.env.PLIST) for (const [n, k] of log.keys) console.log('PROG ' + JSON.stringify([n, k.length, k.length > 2200 ? k.slice(0, 80) + ' ... ' + k.slice(-900) : k]));
  if (log.asked) { const by = {}; for (const [t, n] of log.asked) (by[n] ||= []).push(t); console.log('programs asked\n  ' + Object.entries(by).map(([n, t]) => t.length + ' x ' + n + ' at ' + t[0] + (t.length > 1 ? ' to ' + t[t.length - 1] : '')).join('\n  ')); }
  if (log.sent) console.log('sent\n  ' + log.sent.slice(0, 30).join('\n  '));
  // ---- the profile, sample by sample
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  for (const n of profile.nodes) for (const c of n.children || []) byId.get(c).parent = n;
  const name = (n) => { const c = n.callFrame, f = c.url && c.url.includes('bench.js') ? fileOf(c.lineNumber + 1) : ''; return `${c.functionName || '(anon)'}${f ? ' ' + f + ':' + (c.lineNumber + 1) : ''}`; };
  const names = new Map(), nm = (n) => { let s = names.get(n.id); if (!s) names.set(n.id, (s = name(n))); return s; };
  const S = []; { let t = profile.startTime; for (let i = 0; i < profile.samples.length; i++) { t += profile.timeDeltas[i]; S.push([t, byId.get(profile.samples[i])]); } }
  const look = (a, b, k = 9, from = 0) => {
    let lo = 0, hi = S.length; while (lo < hi) { const m = (lo + hi) >> 1; if (S[m][0] < a) lo = m + 1; else hi = m; }
    const incl = new Map(), self = new Map(), add = (m, q, v) => m.set(q, (m.get(q) || 0) + v);
    for (let i = lo; i < S.length && S[i][0] < b; i++) {
      const dt = (Math.min(b, i + 1 < S.length ? S[i + 1][0] : b) - S[i][0]) / 1000, seen = new Set();
      add(self, nm(S[i][1]), dt);
      for (let p = S[i][1]; p; p = p.parent) { const q = nm(p); if (!seen.has(q) && !/^\(root\)/.test(q)) { seen.add(q); add(incl, q, dt); } }
    }
    const top = (m, n) => [...m].sort((x, y) => y[1] - x[1]).slice(0, n).map(([q, v]) => `${q} ${v.toFixed(1)}`).join(' | ');
    return `with: ${top(incl, k)}\n        own: ${top(self, 6)}`;
  };
  // ---- the marks of the page: its clock against the one of the trace
  const mk = (n) => events.find((e) => e.name === n && e.cat && e.cat.includes('blink.user_timing'));
  const main = mk('make'), t0 = main.ts, made = mk('made').ts, ready = mk('ready').ts;
  const tid = main.tid, pid = main.pid;
  const tasks = events.filter((e) => e.pid === pid && e.tid === tid && e.ph === 'X' && (e.name === 'RunTask' || e.name === 'ThreadControllerImpl::RunTask') && e.ts + e.dur > t0);
  const uniq = new Map(); for (const e of tasks) if (!uniq.has(e.ts) || uniq.get(e.ts).dur < e.dur) uniq.set(e.ts, e);
  const T = [], min = +(process.env.TASK || 25);
  // (a task and the one that runs it are the same)
  for (const e of [...uniq.values()].sort((a, b) => a.ts - b.ts || b.dur - a.dur)) { const l = T[T.length - 1]; if (!l || e.ts >= l.ts + l.dur) T.push(e); }
  const thr = (e) => (e.tdur != null ? e.tdur : e.dur) / 1000;
  const sum = (a, b) => T.filter((e) => e.ts + e.dur > a && e.ts < b).reduce((s, e) => s + thr(e), 0);
  console.log(`page work: making ${sum(t0, made).toFixed(0)} ms (thread), preparing ${sum(made, ready).toFixed(0)} ms`);
  for (const [w, a, b] of [['making', t0, made], ['preparing', made, ready]]) {
    const L = T.filter((e) => e.ts + e.dur > a && e.ts < b), big = [10, 16, 25, 50, 100, 200].map((m) => `>${m}: ${L.filter((e) => thr(e) > m).length}`).join('  ');
    console.log(`${w}: ${L.length} tasks, longest ${Math.max(0, ...L.map(thr)).toFixed(0)} ms; ${big}`);
    for (const e of L.slice().sort((x, y) => thr(y) - thr(x)).slice(0, +(process.env.N || 14))) if (thr(e) > min) console.log(`  ${thr(e).toFixed(0)} ms (wall ${(e.dur / 1000).toFixed(0)}) at ${((e.ts - t0) / 1000).toFixed(0)}\n        ${look(e.ts, e.ts + e.dur, +(process.env.K || 12))}`);
  }
  const totals = (a, b, k) => {
    const self = new Map(), incl = new Map(), add = (m, q, v) => m.set(q, (m.get(q) || 0) + v);
    for (let i = 0; i < S.length; i++) {
      if (S[i][0] < a || S[i][0] >= b) continue;
      const dt = ((i + 1 < S.length ? S[i + 1][0] : b) - S[i][0]) / 1000, seen = new Set();
      add(self, nm(S[i][1]), dt);
      for (let p = S[i][1]; p; p = p.parent) { const q = nm(p); if (!seen.has(q)) { seen.add(q); add(incl, q, dt); } }
    }
    const top = (m) => [...m].filter(([q]) => !/^\((idle|root)/.test(q)).sort((x, y) => y[1] - x[1]).slice(0, k).map(([q, v]) => `   ${v.toFixed(0)} ${q}`).join('\n');
    return `  own (ms)\n${top(self)}\n  with what they call\n${top(incl)}`;
  };
  if (process.env.PREP) console.log('---- the preparation, function by function\n' + totals(made, ready, +process.env.PREP));
  if (!process.env.NOMAKE) { console.log('---- the making, function by function'); console.log(look(t0, made, 90).replace(/ \| /g, '\n   ')); }
  // ---- the steps
  const off = t0 - (await page.evaluate(() => performance.getEntriesByName('make')[0].startTime)) * 1000;
  const st = steps.map(([a, b, p, n]) => ({ a: a * 1000 + off, b: b * 1000 + off, ms: b - a, p, n }));
  if (process.env.ONE) { let k = 0; for (const x of st) { while (k < T.length && T[k].ts + T[k].dur < x.a) k++; if (T[k] && T[k].ts <= x.b) x.ms = Math.min(x.ms, thr(T[k])); } }
  const lim = +(process.env.STEP || 5);
  console.log(`---- ${st.length} steps, ${st.reduce((s, x) => s + x.ms, 0).toFixed(0)} ms; ` + [2, 4, 8, 16, 32, 64].map((m) => `>${m}: ${st.filter((x) => x.ms > m).length}`).join('  '));
  const kinds = new Map(); for (const x of st) { const k = kinds.get(x.p) || { n: 0, ms: 0, worst: 0, over: 0 }; k.n++; k.ms += x.ms; k.worst = Math.max(k.worst, x.ms); if (x.ms > lim) k.over++; kinds.set(x.p, k); }
  for (const [p, k] of [...kinds].sort((x, y) => y[1].ms - x[1].ms)) console.log(`  ${p}: ${k.n} steps, ${k.ms.toFixed(0)} ms, worst ${k.worst.toFixed(1)}, over ${lim} ms: ${k.over}`);
  for (const x of st.sort((x, y) => y.ms - x.ms).slice(0, +(process.env.NS || 30))) if (x.ms > lim) console.log(`  ${x.ms.toFixed(1)} ms ${x.p} step ${x.n} at ${((x.a - t0) / 1000).toFixed(0)}\n        ${look(x.a, x.b, 10)}`);
  if (process.env.SHOT) { const u = await page.evaluate(() => { window.W.render(); return window.shot(); }); fs.writeFileSync(process.env.SHOT, Buffer.from(u.split(',')[1], 'base64')); }
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true });
  console.log('END');
});
