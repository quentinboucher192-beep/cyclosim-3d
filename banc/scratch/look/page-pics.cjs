// How long the pictures of the ground take: node page-pics.cjs <project> <bundle of the other one.js or -> <quality,quality> <AT_ONCE,AT_ONCE>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const SP = '/tmp/claude-0/s/259764356174/scratchpad', ME = `${SP}/look`;
const [proj, other, levels = 'medium', values = '3'] = process.argv.slice(2);
fs.mkdirSync(`${ME}/tmp`, { recursive: true });
const dir = fs.mkdtempSync(`${ME}/tmp/b-`), run = (alias, out) => execFileSync(`${proj}/node_modules/.bin/esbuild`, [`${ME}/page-pics.js`, '--bundle', '--format=esm', '--target=chrome120', '--log-level=warning', `--alias:proj=${alias}`, '--loader:.glb=binary', `--outfile=${out}`], { stdio: 'inherit', env: { ...process.env, NODE_PATH: `${proj}/node_modules` } });
run(`${proj}/src/renderer/js`, `${dir}/m.js`);
const src = fs.readFileSync(`${dir}/m.js`, 'utf8'), types = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]), m = /^\/(.*)\/bench\.js$/.exec(u);
  if (u.endsWith('/')) { r.writeHead(200, { 'Content-Type': 'text/html' }); return r.end('<!doctype html><body><script type=module src=bench.js></script>'); }
  if (m) { r.writeHead(200, { 'Content-Type': 'text/javascript' }); return r.end(m[1] === 'b' ? fs.readFileSync(other) : src.replace(/AT_ONCE = \d+/, 'AT_ONCE = ' + m[1])); }
  const a = u.indexOf('/assets/');
  fs.readFile(proj + u.slice(a), (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': types[path.extname(u)] || 'application/octet-stream' }); r.end(d); });
});
srv.listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const q of levels.split(',')) for (let again = 0; again < 2; again++) for (const v of [...(other === '-' ? [] : ['b']), ...values.split(',')]) {
    const p = await b.newPage();
    p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    await p.goto(`http://localhost:${srv.address().port}/${v}/`);
    await p.waitForFunction(() => window.pics);
    console.log(q, v === 'b' ? 'before' : 'AT_ONCE ' + v, JSON.stringify(await p.evaluate((x) => window.pics(x), q)));
    await p.close();
  }
  await b.close(); srv.close(); fs.rmSync(dir, { recursive: true }); console.log('END');
});
