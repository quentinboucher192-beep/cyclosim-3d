// (the houses across the street) node walls-row.cjs <project> <file.json> <out.raw>
const SP = '/tmp/claude-0/s/259764356174/scratchpad';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const [proj, file, raw, w = 2048, h = 512] = process.argv.slice(2);
const sc = file.endsWith('.json') ? JSON.parse(fs.readFileSync(file, 'utf8')) : require(path.resolve(file));
const out = `${SP}/look/out`, dir = fs.mkdtempSync(`${SP}/look/b-`);
fs.mkdirSync(out, { recursive: true });
execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${SP}/look/walls-row.js`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', `--alias:proj=${proj}/src/renderer/js`, '--loader:.glb=binary', `--outfile=${dir}/bench.js`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: proj + '/node_modules' } });
fs.writeFileSync(`${dir}/index.html`, '<!doctype html><meta charset=utf-8><body style="margin:0;background:#222"><script type=module src=bench.js></script>');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]), f = u.startsWith('/assets/') ? proj + u : path.join(dir, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
});
srv.listen(0, async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: +w, height: +h } })).newPage();
    page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning' && !/GPU stall|willRead/.test(m.text()) || process.env.LOG) console.log('  [' + m.type() + ']', m.text().slice(0, 3500)); });
    await page.goto(`http://localhost:${srv.address().port}/`);
    await page.waitForFunction(() => window.row);
    const r = await page.evaluate((s) => window.row(s), sc);
    fs.writeFileSync(raw, Buffer.from(r.raw, 'base64'));
    console.log('row', r.err, fs.statSync(raw).size);
  } catch (e) { console.log('FAIL', e.message.slice(0, 1500)); }
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true });
  console.log('END');
});
