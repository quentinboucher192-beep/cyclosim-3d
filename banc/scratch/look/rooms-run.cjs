// The test street of the area 'rooms' (houses, shops, balconies): node rooms-run.cjs <project> <prefix> <shots.json> [w] [h]   (QUALITY=low|medium, ONLY=ids, LOG=1)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const SP = '/tmp/claude-0/s/259764356174/scratchpad', B = SP + '/look';
const [proj, prefix, file, w = 1280, h = 672] = process.argv.slice(2);
const scenes = JSON.parse(fs.readFileSync(file, 'utf8')), only = (process.env.ONLY || '').split(',').filter(Boolean);
const dir = fs.mkdtempSync(B + '/b-');
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${B}/rooms-street.js`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
fs.writeFileSync(`${dir}/index.html`, '<!doctype html><meta charset=utf-8><body style="margin:0;background:#222"><script type=module src=bench.js></script>');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]), f = u.startsWith('/assets/') ? proj + u : path.join(dir, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
});
srv.listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const p = await b.newPage({ viewport: { width: +w, height: +h } });
    p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    p.on('console', (m) => { if (m.type() === 'error' || process.env.LOG) console.log('  [' + m.type() + ']', m.text().slice(0, 3000)); });
    await p.goto(`http://localhost:${srv.address().port}/`);
    await p.waitForFunction(() => window.ready1, null, { timeout: 60000 });
    for (const sc of scenes) {
      if (only.length && !only.some((o) => o.split(':')[0] === sc.id)) continue;
      const spec = { quality: process.env.QUALITY || 'medium', w: +w, h: +h, ...sc.at };
      if (process.env.SCALE) spec.scale = +process.env.SCALE;
      console.log(sc.id, JSON.stringify(await p.evaluate((s) => window.make(s), spec)));
      if (process.env.LIST) fs.writeFileSync(`${B}/out/${prefix}-${sc.id}-shops.json`, JSON.stringify(await p.evaluate(() => window.shops()), null, 0).replace(/},/g, '},\n'));
      for (const [k, v] of Object.entries(sc.shots)) {
        const o = only.find((x) => x.split(':')[0] === sc.id && x.includes(':'));
        if (o && !o.split(':')[1].split('+').includes(k)) continue;
        const r = await p.evaluate((v) => window.shoot(v), { ...v, ...(process.env.FRAMES ? { frames: +process.env.FRAMES } : {}) });
        fs.writeFileSync(`${B}/out/${prefix}-${sc.id}-${k}.png`, Buffer.from(r.img.split(',')[1], 'base64'));
        delete r.img;
        console.log('  ', k, JSON.stringify(r));
      }
    }
  } catch (e) { console.log('FAIL', e.message.slice(0, 900)); }
  await b.close(); srv.close(); fs.rmSync(dir, { recursive: true }); console.log('END');
});
