// node cine.cjs <project> <prefix> <shots.json> <w> <h> <draws>
// ONLY=id,id  STILLS=0,0.5,1 (share of the shot)  or  PART=k/n (pictures of the film, sent to ffmpeg) FPS=30
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync, spawn } = require('child_process');
const tiles = require('../tilesrv.cjs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad', out = `${SP}/look/out`;
const [proj, prefix, file, w = 1920, h = 1080, draws = 4] = process.argv.slice(2);
const only = (process.env.ONLY || '').split(',').filter(Boolean), FPS = +(process.env.FPS || 30), stills = (process.env.STILLS || '').split(',').filter(Boolean).map(Number), [part, parts] = (process.env.PART || '1/1').split('/').map(Number);
const shots = JSON.parse(fs.readFileSync(`${SP}/look/${file}`, 'utf8')).filter((s) => !only.length || only.includes(s.id));
const dir = fs.mkdtempSync(`${SP}/look/b-`);
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${SP}/look/m3-cine-page.js`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
fs.writeFileSync(`${dir}/index.html`, '<!doctype html><meta charset=utf-8><body style="margin:0;background:#222"><div id=box></div><script type=module src=bench.js></script>');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
let sink = null;
if (!stills.length) try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 20000 }); } catch (e) { execFileSync('sudo', ['sh', '-c', 'apt-get update -qq && apt-get install -y -qq ffmpeg'], { stdio: 'ignore' }); console.log('ffmpeg installé'); }
const srv = http.createServer((q, r) => {
  if (q.url === '/frame') {
    const b = [];
    q.on('data', (d) => b.push(d)).on('end', () => { sink.stdin.write(Buffer.concat(b)); r.end('ok'); });
    return;
  }
  if (tiles.handle(q, r)) return;
  const u = decodeURIComponent(q.url.split('?')[0]), f = u.startsWith('/assets/') ? proj + u : u.startsWith('/abs/') ? u.slice(4) : path.join(dir, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
});
srv.listen(0, async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h } });
  await ctx.addInitScript(`localStorage.setItem('cyclo:tileUrls', JSON.stringify({ dem: '/tiles/dem/{z}/{x}/{y}.png', ign: '/tiles/ign/{z}/{x}/{y}.jpg', s2: '/tiles/s2/{z}/{x}/{y}.jpg', vec: '/tiles/vec/{z}/{x}/{y}.json' }));`);
  for (const sh of shots) {
    const page = await ctx.newPage();
    page.setDefaultTimeout(900000);
    page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('  [' + m.type() + ']', m.text().slice(0, 800)); });
    try {
      await page.goto(`http://localhost:${srv.address().port}/`);
      await page.waitForFunction(() => window.ready3d);
      console.log(sh.id, JSON.stringify(await page.evaluate(([s, w, h, d]) => window.open3d(s, w, h, d), [sh, +w, +h, +draws])));
      const n = Math.round(sh.secs * FPS);
      if (stills.length) for (const u of stills) {
        const r = await page.evaluate(([i, f]) => window.draw(i, f, 0.92), [Math.round(u * (n - 1)), FPS]);
        fs.writeFileSync(`${out}/${prefix}-${sh.id}-${Math.round(u * 100)}.jpg`, Buffer.from(r.img.split(',')[1], 'base64'));
        console.log('  ', u, r.ms, 'ms', r.err || '');
      } else {
        const a = Math.floor(((part - 1) * n) / parts), b = Math.floor((part * n) / parts), name = `${out}/${prefix}-${sh.id}-${String(part).padStart(2, '0')}.mkv`, t = Date.now();
        sink = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'nv12', '-s', `${w}x${h}`, '-r', String(FPS), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '13', '-preset', 'fast', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', name], { stdio: ['pipe', 'inherit', 'inherit'] });
        let slow = 0, done = 0;
        for (let i = a; i < b; i++) {
          const r = await page.evaluate(([i, f]) => window.draw(i, f, 0, true), [i, FPS]);
          slow = Math.max(slow, r.ms); done++;
          if (r.err) console.log('GLERR', i, r.err);
        }
        await new Promise((ok) => { sink.on('close', ok); sink.stdin.end(); });
        console.log(`   images ${a}-${b - 1} : ${done}, ${Math.round((Date.now() - t) / 1000)} s, la plus longue ${slow} ms`);
      }
    } catch (e) { console.log('FAIL', sh.id, e.message.slice(0, 500)); }
    await page.close();
  }
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true });
  console.log('END');
});
