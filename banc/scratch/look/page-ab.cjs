// Two versions of the landscape, prepared as the application does, photographed on the same machine:
// node page-ab.cjs <project> <bundle of the other one.js> <gpx|demoN> <km> <quality> <metres,metres>  NAME= prefix of the pictures
//   SPAN= km kept around  TASK= ms: tasks listed (thread time)  STEP= ms: steps listed  RATE= slow down  AT= metres  W= H=
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad', ME = `${SP}/look`;
const [proj, other, gpx, km = '0', quality = 'medium', places = '300,900'] = process.argv.slice(2);
fs.mkdirSync(`${ME}/tmp`, { recursive: true });
const dir = fs.mkdtempSync(`${ME}/tmp/b-`);
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${ME}/page-load.js`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', '--sourcemap=inline', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
// (a line of the bundle -> its file)
const where = [];
fs.readFileSync(`${dir}/bench.js`, 'utf8').split('\n').forEach((l, i) => { const m = /^\s*\/\/ (.*\.(js|glb))$/.exec(l); if (m && !/^\s/.test(l)) where.push([i + 1, path.basename(m[1])]); });
fs.mkdirSync(`${dir}/b`); fs.copyFileSync(other, `${dir}/b/bench.js`);
const fileOf = (line) => { let f = ''; for (const [l, n] of where) { if (l > line) break; f = n; } return f; };
fs.writeFileSync(`${dir}/index.html`, '<!doctype html><meta charset=utf-8><body style="margin:0;background:#222"><div id=box></div><script type=module src=bench.js></script>');
fs.copyFileSync(`${dir}/index.html`, `${dir}/b/index.html`);
const types = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  if (tiles.handle(q, r)) return;
  const u = decodeURIComponent(q.url.split('?')[0]).replace(/^\/b\/assets\//, '/assets/');
  const f = u.startsWith('/assets/') ? proj + u : u.startsWith('/abs/') ? u.slice(4) : path.join(dir, u.endsWith('/') ? u + 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
});
srv.listen(0, async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const W = +(process.env.W || 960), H = +(process.env.H || 540), NAME = process.env.NAME || 'page-ab', out = `${ME}/out`, all = {};
  for (const [who, url] of [['before', '/b/'], ['after', '/']]) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H } });
    await ctx.addInitScript(`localStorage.setItem('cyclo:tileUrls', JSON.stringify({ dem: '/tiles/dem/{z}/{x}/{y}.png', ign: '/tiles/ign/{z}/{x}/{y}.jpg', s2: '/tiles/s2/{z}/{x}/{y}.jpg', vec: '/tiles/vec/{z}/{x}/{y}.json' }));`);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log(who, 'PAGEERROR', e.message));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('  ' + who + ' [' + m.type() + ']', m.text().slice(0, 500)); });
    await page.goto(`http://localhost:${srv.address().port}${url}`);
    await page.waitForFunction(() => window.make);
    const src = gpx.startsWith('demo') ? { demo: +gpx.slice(4) } : { gpx: '/abs' + gpx };
    console.log(who, JSON.stringify(await page.evaluate((s) => window.data(s), { ...src, km: +km, span: +(process.env.SPAN || 2), quality, w: W, h: H })));
    const log = await page.evaluate(() => window.make(0));
    console.log(who, JSON.stringify({ made: log.made, warm: log.warm, stats: log.stats, programs: log.programs }));
    await page.waitForTimeout(5000);
    for (const p of places.split(',')) for (const [k, cam] of [['chase', 'chase'], ['side', [-4, 2.5, 1.1, 14, 7, 0.2]], ['back', [6, 3, 1.7, -14, -7, 0.4]]]) {
      const r = await page.evaluate((v) => window.photo(v), { at: +p, cam });
      (all[p + '-' + k] ||= {})[who] = r.img;
      console.log('  ', who, p, k, JSON.stringify(r.stats));
    }
    await ctx.close();
  }
  const page = await (await browser.newContext()).newPage();
  for (const [k, v] of Object.entries(all)) {
    const r = await page.evaluate(async ({ before, after }) => {
      const read = async (u) => { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height); };
      const A = await read(before), B = await read(after), w = A.width, n = w * A.height, q = { mean: 0, any: 0, over8: 0, over24: 0, max: 0, box: [1e9, 1e9, -1, -1] };
      for (let i = 0; i < n; i++) {
        const d = Math.max(Math.abs(A.data[i * 4] - B.data[i * 4]), Math.abs(A.data[i * 4 + 1] - B.data[i * 4 + 1]), Math.abs(A.data[i * 4 + 2] - B.data[i * 4 + 2]));
        q.mean += d / n; q.max = Math.max(q.max, d);
        if (d) q.any += 100 / n;
        if (d > 8) q.over8 += 100 / n;
        if (d > 24) { q.over24 += 100 / n; const x = i % w, y = (i / w) | 0; q.box = [Math.min(q.box[0], x), Math.min(q.box[1], y), Math.max(q.box[2], x), Math.max(q.box[3], y)]; }
      }
      for (const j of ['mean', 'any', 'over8', 'over24']) q[j] = +q[j].toFixed(4);
      return q;
    }, v);
    console.log('DIFF', quality, k, JSON.stringify(r));
    for (const who of ['before', 'after']) fs.writeFileSync(`${out}/${NAME}-${k}-${who}.png`, Buffer.from(v[who].split(',')[1], 'base64'));
  }
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true });
  console.log('END');
});
