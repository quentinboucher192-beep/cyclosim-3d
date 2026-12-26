const SKIP = ['v5a', 'v5b', 'cl5', 'ce5', 'cb5', 'cx5', 'cb0', 'cx0', 'v6b', 'cm0']; if (!process.env.FARM && SKIP.includes(process.argv[3])) { console.log('left out: another run does the same'); process.exit(0); }
// node look.cjs <project> <prefix> <scenes file.json> [w] [h]
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad';
const [proj, prefix, file, w = 1280, h = 720] = process.argv.slice(2);
const scenes = JSON.parse(fs.readFileSync(file.endsWith('.json') ? file : `${SP}/look/${file}.json`, 'utf8'));
const only = (process.env.ONLY || '').split(',').filter(Boolean);
const out = `${SP}/look/out`, dir = fs.mkdtempSync(`${SP}/look/b-`);
const stubTrees = !fs.existsSync(`${proj}/src/renderer/js/world/trees3d.js`); // (an older project)
if (stubTrees) fs.writeFileSync(`${SP}/look/notrees.js`, 'export const preloadTrees = null;');
const stubGround = !fs.existsSync(`${proj}/src/renderer/js/world/ground.js`);
if (stubGround) fs.writeFileSync(`${SP}/look/noground.js`, 'export const preloadGround = null;');
const stubWalk = !fs.existsSync(`${proj}/src/renderer/js/world/pavement.js`);
if (stubWalk) fs.writeFileSync(`${SP}/look/nowalk.js`, 'export const walkLevels = null;');
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${SP}/look/${process.env.JS || 'c2m.js'}`, ...(stubTrees ? [`--alias:proj/world/trees3d.js=${SP}/look/notrees.js`] : []), ...(stubGround ? [`--alias:proj/world/ground.js=${SP}/look/noground.js`] : []), ...(stubWalk ? [`--alias:proj/world/pavement.js=${SP}/look/nowalk.js`] : []), '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
fs.writeFileSync(`${dir}/index.html`, '<!doctype html><meta charset=utf-8><body style="margin:0;background:#222"><div id=box></div><script type=module src=bench.js></script>');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  if (tiles.handle(q, r)) return;
  const u = decodeURIComponent(q.url.split('?')[0]);
  const f = u.startsWith('/assets/') ? proj + u : u.startsWith('/abs/') ? u.slice(4) : path.join(dir, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
});
srv.listen(0, async () => {
  const port = srv.address().port;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +(process.env.DSF || 1) });
  await ctx.addInitScript(`localStorage.setItem('cyclo:tileUrls', JSON.stringify({ dem: '/tiles/dem/{z}/{x}/{y}.png', ign: '/tiles/ign/{z}/{x}/{y}.jpg', s2: '/tiles/s2/{z}/{x}/{y}.jpg', vec: '/tiles/vec/{z}/{x}/{y}.json' }));`);
  // (the pictures that the card draws in: bytes)
  await ctx.addInitScript(`(() => { const P = WebGL2RenderingContext.prototype, M = (window.__rt = new Map()), at = {}; let u = 0; const w = (n, f) => { const o = P[n]; P[n] = function (...a) { f(a); return o.apply(this, a); }; };
    const bpp = { [P.RGBA8]: 4, [P.RG8]: 2, [P.R8]: 1, [P.RGBA16F]: 8, [P.R11F_G11F_B10F]: 4, [P.RG16F]: 4, [P.R16F]: 2, [P.R32F]: 4, [P.DEPTH_COMPONENT16]: 2 };
    w('activeTexture', (a) => (u = a[0])); w('bindTexture', (a) => (at[u + ':' + a[0]] = a[1])); w('deleteTexture', (a) => M.delete(a[0])); w('generateMipmap', (a) => { const x = M.get(at[u + ':' + a[0]]); if (x && !x.m) { x.m = 1; x.b *= 4 / 3; } });
    w('texStorage2D', (a) => { if ([P.DEPTH_COMPONENT16, P.DEPTH_COMPONENT24, P.DEPTH_COMPONENT32F].includes(a[2])) M.set(at[u + ':' + a[0]], { w: a[3], h: a[4], b: a[3] * a[4] * (a[2] === P.DEPTH_COMPONENT16 ? 2 : 4) }); });
    w('texImage2D', (a) => { if (a.length === 9 && a[8] === null && a[1] === 0) M.set(at[u + ':' + a[0]], { w: a[3], h: a[4], b: a[3] * a[4] * (bpp[a[2]] || 4) }); });
  })()`);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || process.env.LOG) console.log('  [' + m.type() + ']', m.text().slice(0, 1500)); });
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => window.motion);
  for (const sc of scenes) {
    if (only.length && !only.includes(sc.id)) continue;
    const spec = { w: +w, h: +h, quality: process.env.QUALITY || 'high', ...sc.at, opts: { ...(sc.opts || {}), ...JSON.parse(process.env.OPTS || '{}') } };
    if (spec.gpx) spec.gpx = '/abs' + spec.gpx;
    try {
      const log = await page.evaluate((s) => window.look(s), spec);
      console.log(sc.id, JSON.stringify(log));
      for (const [k, v] of Object.entries(sc.shots)) {
        const r = await page.evaluate(([f, v]) => window[f](v), [v.fn || 'shot', v]);
        if (r.img) fs.writeFileSync(`${out}/${prefix}-${sc.id}-${k}.png`, Buffer.from(r.img.split(',')[1], 'base64'));
        for (const x of r.imgs || []) fs.writeFileSync(`${out}/${prefix}-${sc.id}-${k}-${x[0]}.png`, Buffer.from(x[1].split(',')[1], 'base64'));
        console.log('  ', k, r.ms || '', r.err ? 'GLERR ' + r.err : '');
        for (const [n, o] of r.out || []) console.log('     ', n.padEnd(58), JSON.stringify(o));
        for (const l of r.lines || []) console.log('       ', l.join(' '));
        if (r.texts) fs.writeFileSync(`${out}/${prefix}-${sc.id}-${k}.txt`, JSON.stringify(r.texts));
        if (r.json) console.log(JSON.stringify(r.json).replace(/},/g, "},\n "));
      }
    } catch (e) { console.log('FAIL', sc.id, e.message.slice(0, 600)); }
  }
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true });
  console.log('END');
});
