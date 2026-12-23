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
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${SP}/look/bench.js`, ...(stubTrees ? [`--alias:proj/world/trees3d.js=${SP}/look/notrees.js`] : []), ...(stubGround ? [`--alias:proj/world/ground.js=${SP}/look/noground.js`] : []), ...(stubWalk ? [`--alias:proj/world/pavement.js=${SP}/look/nowalk.js`] : []), '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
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
  // (a test place, for this bench only: one matter of the ground laid around five points of the route)
  await ctx.addInitScript(`{
    const G = ${JSON.stringify("  { float on = smoothstep(1.2, 3.4, e + (n0.r - 0.5) * 2.4) * (1.0 - smoothstep(190.0, 210.0, distance(vWorldXZ, vec2(-457.0, 694.0)))); if (on > 0.0) { float k = 1.0 - on; wGrass *= k; wDry *= k; wSprout *= k; wSoil *= k; wGravel *= k; wLeaves *= k; wNeedles *= k; wScree *= k; wRock *= k; wMoss *= k; wField *= k; wStraw *= k; wSand *= k; ldCode *= k; mown *= k; wNeedles = on; } }\n  { float on = smoothstep(1.2, 3.4, e + (n0.r - 0.5) * 2.4) * (1.0 - smoothstep(190.0, 210.0, distance(vWorldXZ, vec2(-205.0, -497.0)))); if (on > 0.0) { float k = 1.0 - on; wGrass *= k; wDry *= k; wSprout *= k; wSoil *= k; wGravel *= k; wLeaves *= k; wNeedles *= k; wScree *= k; wRock *= k; wMoss *= k; wField *= k; wStraw *= k; wSand *= k; ldCode *= k; mown *= k; wMoss = on * smoothstep(0.3, 0.55, n1.g + (n0.g - 0.5) * 0.5); wNeedles = on - wMoss; } }\n  { float on = smoothstep(1.2, 3.4, e + (n0.r - 0.5) * 2.4) * (1.0 - smoothstep(190.0, 210.0, distance(vWorldXZ, vec2(-1580.0, 1847.0)))); if (on > 0.0) { float k = 1.0 - on; wGrass *= k; wDry *= k; wSprout *= k; wSoil *= k; wGravel *= k; wLeaves *= k; wNeedles *= k; wScree *= k; wRock *= k; wMoss *= k; wField *= k; wStraw *= k; wSand *= k; ldCode *= k; mown *= k; wSoil = on * 0.94; wSprout = on * 0.06; } }\n  { float on = smoothstep(1.2, 3.4, e + (n0.r - 0.5) * 2.4) * (1.0 - smoothstep(190.0, 210.0, distance(vWorldXZ, vec2(-823.0, 1161.0)))); if (on > 0.0) { float k = 1.0 - on; wGrass *= k; wDry *= k; wSprout *= k; wSoil *= k; wGravel *= k; wLeaves *= k; wNeedles *= k; wScree *= k; wRock *= k; wMoss *= k; wField *= k; wStraw *= k; wSand *= k; ldCode *= k; mown *= k; wSoil = on; mud = on * smoothstep(0.4, 0.58, n1.r + (n0.g - 0.5) * 0.4); } }\n  { float on = smoothstep(1.2, 3.4, e + (n0.r - 0.5) * 2.4) * (1.0 - smoothstep(190.0, 210.0, distance(vWorldXZ, vec2(2105.0, -1118.0)))); if (on > 0.0) { float k = 1.0 - on; wGrass *= k; wDry *= k; wSprout *= k; wSoil *= k; wGravel *= k; wLeaves *= k; wNeedles *= k; wScree *= k; wRock *= k; wMoss *= k; wField *= k; wStraw *= k; wSand *= k; ldCode *= k; mown *= k; wDry = on * 0.85; wGrass = on * 0.15; } }\n")}, P = WebGL2RenderingContext.prototype, old = P.shaderSource;
    P.shaderSource = function (sh, t) {
      const k = '// --- the matter ---';
      if (t.includes(k)) t = t.replace(k, () => G + k);
      return old.call(this, sh, t);
    };
  }`);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || process.env.LOG) console.log('  [' + m.type() + ']', m.text().slice(0, 1500)); });
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => window.shot);
  for (const sc of scenes) {
    if (only.length && !only.includes(sc.id)) continue;
    const spec = { w: +w, h: +h, quality: process.env.QUALITY || 'high', ...sc.at, opts: { ...(sc.opts || {}), ...JSON.parse(process.env.OPTS || '{}') } };
    if (spec.gpx) spec.gpx = '/abs' + spec.gpx;
    try {
      const log = await page.evaluate((s) => window.look(s), spec);
      console.log(sc.id, JSON.stringify(log));
      for (const [k, v] of Object.entries(sc.shots)) {
        if (v.film) {
          // a few seconds, frame after frame: { cam, film: { seconds, fps, speed } }
          const { seconds = 6, fps = 15, crf = 21 } = v.film, d = fs.mkdtempSync(`${SP}/look/f-`), t0 = Date.now();
          for (let i = 0; i < seconds * fps; i++) {
            const r = await page.evaluate((v) => window.shot(v), { ...v, dt: 1 / fps, jpg: true });
            fs.writeFileSync(`${d}/${String(i).padStart(4, '0')}.jpg`, Buffer.from(r.img.split(',')[1], 'base64'));
          }
          execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', `${d}/%04d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', String(crf), '-preset', 'slow', '-movflags', '+faststart', `${out}/${prefix}-${sc.id}-${k}.mp4`]);
          if (!process.env.KEEP) fs.rmSync(d, { recursive: true });
          else console.log('frames', d);
          console.log('  ', k, 'film', Math.round((Date.now() - t0) / 1000), 's');
          continue;
        }
        const r = await page.evaluate((v) => window.shot(v), v);
        fs.writeFileSync(`${out}/${prefix}-${sc.id}-${k}.png`, Buffer.from(r.img.split(',')[1], 'base64'));
        console.log('  ', k, r.ms, 'ms', r.err ? 'GLERR ' + r.err : '', JSON.stringify(r.stats));
      }
    } catch (e) { console.log('FAIL', sc.id, e.message.slice(0, 600)); }
  }
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true });
  console.log('END');
});
