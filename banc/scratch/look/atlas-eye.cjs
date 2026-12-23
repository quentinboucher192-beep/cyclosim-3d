// shows the atlas of the tufts: node atlas.cjs <project> <out.png>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const [proj, out] = process.argv.slice(2);
const dir = fs.mkdtempSync('/tmp/claude-0/s/259764356174/scratchpad/eye/a-');
fs.writeFileSync(dir + '/a.js', `import { tuftAtlas } from 'proj/world/grass.js';
window.atlas = () => { const t0 = performance.now(), t = tuftAtlas(), ms = performance.now() - t0; const L = t.mipmaps, W = L[0].width, H = L[0].height;
 const c = document.createElement('canvas'); c.width = W * 2 + 20 + W; c.height = H * 2; const g = c.getContext('2d');
 g.fillStyle = '#5a6a30'; g.fillRect(0, 0, c.width, c.height);
 let y0 = 0;
 L.forEach((l, n) => { const k = document.createElement('canvas'); k.width = l.width; k.height = l.height; const im = new ImageData(l.width, l.height);
  const enc = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  for (let i = 0; i < l.width * l.height; i++) { const a = l.data[i * 4 + 3] >= 128; for (let q = 0; q < 3; q++) im.data[i * 4 + q] = enc(Math.min(1, l.data[i * 4 + q] / 255 * 3 * [0.095, 0.135, 0.035][q])); im.data[i * 4 + 3] = a ? 255 : 0; }
  k.getContext('2d').putImageData(im, 0, 0); g.imageSmoothingEnabled = false;
  if (!n) g.drawImage(k, 0, 0, W * 2, H * 2); else { g.drawImage(k, W * 2 + 20, y0, W * 2 >> n, H * 2 >> n); y0 += (H * 2 >> n) + 6; } });
 return { ms, img: c.toDataURL('image/png') }; };`);
execFileSync(proj + '/node_modules/.bin/esbuild', [dir + '/a.js', '--bundle', '--format=esm', `--alias:proj=${proj}/src/renderer/js`, `--outfile=${dir}/o.js`, '--log-level=warning'], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
fs.writeFileSync(dir + '/index.html', '<!doctype html><meta charset=utf-8><script type=module src=o.js></script>');
const srv = http.createServer((q, r) => fs.readFile(path.join(dir, q.url === '/' ? 'index.html' : q.url), (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': q.url.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); }));
srv.listen(0, async () => {
  const b = await chromium.launch(), p = await b.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto('http://localhost:' + srv.address().port + '/');
  await p.waitForFunction(() => window.atlas);
  const r = await p.evaluate(() => window.atlas());
  fs.writeFileSync(out, Buffer.from(r.img.split(',')[1], 'base64'));
  console.log('ms', r.ms);
  await b.close(); srv.close(); fs.rmSync(dir, { recursive: true });
});
