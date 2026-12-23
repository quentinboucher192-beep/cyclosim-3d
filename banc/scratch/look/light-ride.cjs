// The picture completed by the ones before, against the old one and a full-size one, while riding.
// node ta.cjs <project> <prefix> <gpx|demo0> <km> <quality> <list of runs as JSON: [name, mode, scale, frames, speed, fps, cam]> [w h]
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad';
const [proj, prefix, gpx, km, quality, runs, w = 1280, h = 720] = process.argv.slice(2);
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
  // (everything the card is asked to draw, counted at the door)
  await page.addInitScript(() => {
    const P = WebGL2RenderingContext.prototype, N = (window.NUM = { calls: 0, tris: 0, prog: 0 });
    for (const [f, k, i] of [['drawElements', 1, 0], ['drawArrays', 2, 0], ['drawElementsInstanced', 1, 4], ['drawArraysInstanced', 2, 3]]) {
      const old = P[f];
      P[f] = function (...a) { N.calls++; N.tris += (a[k] / 3) * (i ? a[i] : 1); return old.apply(this, a); };
    }
    const link = P.linkProgram;
    P.linkProgram = function (p) { N.prog++; return link.call(this, p); };
  });
  page.setDefaultTimeout(600000);
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|Logarithmic|404/.test(m.text())) console.log('  [' + m.type() + ']', m.text().slice(0, 1500)); });
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => window.shot);
  const log = await page.evaluate((s) => window.look(s), { ...(/^demo/.test(gpx) ? { demo: +gpx.slice(4) } : { gpx: '/abs' + gpx }), km: +km, span: 2.2, quality, w: +w, h: +h });
  console.log('start', JSON.stringify(log).slice(0, 200));
  await page.evaluate((k) => (window.KEEP = k), +(process.env.KEEP || 1));
  if (process.env.LIGHT) await page.evaluate((l) => (window.LIGHT = l), +process.env.LIGHT);
  if (process.env.PIPE) await page.evaluate((o) => Object.assign(window.W.pipe, o), JSON.parse(process.env.PIPE));
  for (const [name, mode, scale, frames, speed, fps, cam, set] of JSON.parse(runs)) {
    if (set) await page.evaluate((o) => { const P = W.pipe; for (const k in o) { const [m, u] = k.split('.'); const v = (m === 'temporal' ? P.temporal.mat : P.mats[m]).uniforms[u]; if (Array.isArray(o[k])) v.value.set(...o[k]); else v.value = o[k]; } }, set); // process.env.TMP
    const r = await page.evaluate(async ([mode, scale, n, v, fps, cam]) => {
      const W = window.W;
      if (window.at0 == null) window.at0 = W.s;
      const s0 = window.at0;
      if (W.whole) { W.whole(!mode.startsWith('ta')); if (W.two) W.two.turns = +(mode.slice(2) || 1); } else if (W.pipe.single) W.pipe.single(mode !== 'ta');
      W.pipe.setSize(W.canvas.width, W.canvas.height, scale);
      W.lighten(mode === 'ref' ? 1 : +(window.LIGHT ?? 2));
      W.setCameraMode(typeof cam === 'string' ? cam : 'chase');
      W.setState(s0 - (v * n) / fps, v, 85, 220);
      W.time = 100;
      W.snap();
      W.update(0.0001, { sync: true });
      const t = performance.now();
      let img; const imgs = [], num = [], N = window.NUM; let last = 0;
      for (let i = 1; i <= n; i++) {
        W.setState(s0 + ((i - n) * v) / fps, v, 85, 220); N.calls = N.tris = 0; const p0 = N.prog;
        W.update(1 / fps);
        if (Array.isArray(cam)) {
          // (turning on the spot: degrees at each picture)
          W.camera.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), ((i - n) * cam[0] + (cam[1] || 0)) * Math.PI / 180);
          W.camera.updateMatrixWorld();
        }
        if (mode !== 'ref' && mode !== 'old' || i > n - 2) {
          W.render();
          num.push([N.calls, Math.round(N.tris / 1000), N.prog - p0]);
          if (i === n) img = W.canvas.toDataURL('image/png'); else if (i > n - (window.KEEP || 1)) imgs.push(W.canvas.toDataURL('image/png'));
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      return { imgs, num, img, ms: Math.round(performance.now() - t), err: W.renderer.getContext().getError() };
    }, [mode, scale, frames, speed, fps, cam || 'chase']);
    fs.writeFileSync(`${SP}/look/out/${prefix}-${name}.png`, Buffer.from(r.img.split(',')[1], 'base64'));
    r.imgs.forEach((q, i) => fs.writeFileSync(`${SP}/look/out/${prefix}-${name}-m${r.imgs.length - i}.png`, Buffer.from(q.split(',')[1], 'base64')));
    console.log(name, r.ms, 'ms, erreur', r.err);
    const col = (k) => r.num.map((q) => q[k]), top = (a) => { const b = [...a].sort((x, y) => x - y), at = (q) => b[Math.min(b.length - 1, Math.floor(q * b.length))]; return `half ${at(0.5)} 95% ${at(0.95)} most ${b[b.length - 1]}`; };
    console.log('  calls', top(col(0)), '| k triangles', top(col(1)), '| programs', col(2).reduce((a, b) => a + b, 0));
    if (process.env.ALL) console.log('  ' + r.num.map((q) => q[0] + '/' + q[1]).join(' '));
  }
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('END');
});
