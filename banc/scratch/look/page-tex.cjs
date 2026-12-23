// Two versions of the landscape, prepared as the application does: which of their pictures on the graphics card differ?
// node page-tex.cjs <project> <bundle of the other one.js> <gpx|demoN> <km> <quality> <metres,metres>  NAME= prefix of the pictures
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
  if (q.method === 'POST') { const parts = []; q.on('data', (d) => parts.push(d)); q.on('end', () => { fs.writeFileSync(`${dir}/${path.basename(q.url)}`, Buffer.concat(parts)); r.end('ok'); }); return; }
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
    await page.evaluate((v) => window.photo(v), { at: +places.split(',')[0], cam: 'chase' });
    all[who] = await page.evaluate(async (who) => {
      const W = window.W, R = W.renderer, gl = R.getContext(), seen = new Map(), fb = gl.createFramebuffer(), out = [];
      const add = (name, t) => { if (t && t.isTexture && !t.isRenderTargetTexture && !seen.has(t)) seen.set(t, name); };
      const look = (root) => root && root.traverse((o) => { for (const m of [o.material, o.customDepthMaterial].flat()) if (m) { const p = R.properties.get(m), u = (p && p.uniforms) || {}; for (const [k, v] of Object.entries(u)) { const x = v && v.value; if (Array.isArray(x)) x.forEach((y, i) => add((m.name || m.type) + '.' + k + i, y)); else add((m.name || m.type) + '.' + k, x); } } });
      look(W.scene); look(W.kept); if (W.two && W.two.stage) look(W.two.stage);
      const old = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
      let n = 0;
      for (const [t, name] of seen) {
        const h = R.properties.get(t).__webglTexture, im = t.image || {}, w = im.width, hh = im.height, d = im.depth || 1;
        if (!h || !w || !hh || t.isDepthTexture || t.type === 1015 || t.type === 1016) { out.push([name, 'skipped', w, hh, t.type]); continue; }
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
        const px = new Uint8Array(w * hh * 4 * d), arr = t.isDataArrayTexture || d > 1;
        let ok = true;
        for (let z = 0; z < d; z++) {
          if (arr) gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, h, 0, z); else gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, h, 0);
          if (gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { ok = false; break; }
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          gl.readPixels(0, 0, w, hh, gl.RGBA, gl.UNSIGNED_BYTE, px, w * hh * 4 * z);
        }
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, old);
        if (!ok) { out.push([name, 'not readable', w, hh, d]); continue; }
        const id = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', px))).slice(0, 8).map((x) => x.toString(16).padStart(2, '0')).join('');
        const f = who + '-' + n++ + '.bin';
        await fetch('/put/' + f, { method: 'POST', body: px });
        out.push([name, id, w, hh, d, f, t.name || '']);
      }
      return out;
    }, who);
    console.log(who, all[who].length, 'pictures');
    await ctx.close();
  }
  const B = {};
  for (const x of all.before) (B[x[0] + ' ' + x[2] + 'x' + x[3] + 'x' + x[4]] ||= []).push(x);
  let same = 0;
  for (const y of all.after) {
    const k = y[0] + ' ' + y[2] + 'x' + y[3] + 'x' + y[4], l = B[k] || [], x = l.find((v) => v[1] === y[1]) || l[0];
    if (!x) { console.log('ONLY AFTER', k, y[1]); continue; }
    l.splice(l.indexOf(x), 1);
    if (x[1] === y[1]) { same++; if (!y[5]) console.log('   ', k, y[1]); continue; }
    if (!x[5] || !y[5]) { console.log('DIFFERENT', k, x[1], y[1]); continue; }
    const a = fs.readFileSync(`${dir}/${x[5]}`), b = fs.readFileSync(`${dir}/${y[5]}`), q = [0, 1, 2, 3].map(() => ({ n: 0, max: 0, sum: 0 }));
    let first = -1, box = [1e9, 1e9, -1, -1];
    for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d) { const c = q[i & 3]; c.n++; c.sum += d; c.max = Math.max(c.max, d); const p = (i >> 2) % (x[2] * x[3]), u = p % x[2], v = (p / x[2]) | 0; box = [Math.min(box[0], u), Math.min(box[1], v), Math.max(box[2], u), Math.max(box[3], v)]; } }
    const n = a.length / 4;
    console.log('DIFFERENT', k, y[6], q.map((c, i) => 'rgba'[i] + ' ' + ((100 * c.n) / n).toFixed(2) + '% max ' + c.max + ' mean ' + (c.sum / n).toFixed(3)).join(' | '), 'box', box.join(' '));
  }
  for (const [k, l] of Object.entries(B)) for (const x of l) console.log('ONLY BEFORE', k, x[1]);
  console.log(same, 'the same');
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true });
  console.log('END');
});
