// Times of the opening of the application on a real Windows, calm and busy.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
if (process.platform !== 'win32' || !process.env.CI) process.exit(1);
const exe = path.resolve(process.argv[2]), out = path.resolve(process.argv[3]); fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (s) => { console.log(s); fs.appendFileSync(path.join(out, 'resume.txt'), s + '\n'); };
const home = path.join(process.env.APPDATA, 'CycloSim 3D'), settings = path.join(home, 'data', 'settings.json');
fs.mkdirSync(path.dirname(settings), { recursive: true }); fs.writeFileSync(settings, JSON.stringify({ graphics: {}, updates: { auto: false } }));
let port = 9500;
async function once(args = []) {
  const t0 = Date.now(), p = spawn(exe, [`--remote-debugging-port=${++port}`, ...args], { stdio: 'ignore' });
  let s = null, r = null;
  const ask = (expression) => new Promise((yes, no) => { const id = Math.random() * 1e9 | 0, t = setTimeout(() => no(new Error('muet')), 15000); const on = (e) => { const d = JSON.parse(e.data); if (d.id !== id) return; clearTimeout(t); s.removeEventListener('message', on); yes(d.result?.result?.value); }; s.addEventListener('message', on); s.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })); });
  for (const end = Date.now() + 60000; Date.now() < end; await wait(150)) {
    try {
      const t = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((x) => x.type === 'page' && x.url.startsWith('file:'));
      if (!t) continue;
      s = new WebSocket(t.webSocketDebuggerUrl); await new Promise((y, n) => { s.onopen = y; s.onerror = n; });
      r = await ask(`(async () => { const until = Date.now() + 40000; while (!(document.querySelector('#main')?.children.length) && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
        const seen = performance.now(), n = performance.getEntriesByType('navigation')[0], R = (e) => [Math.round(e.fetchStart), Math.round(e.responseStart), Math.round(e.responseEnd), e.decodedBodySize || e.encodedBodySize || 0];
        await new Promise((r) => setTimeout(r, 1500));
        return { page: performance.timeOrigin, code: Math.round(performance.getEntriesByName('code')[0]?.startTime || 0), vu: Math.round(seen), html: R(n), dcl: Math.round(n.domContentLoadedEventStart), peint: performance.getEntriesByType('paint').map((e) => Math.round(e.startTime)), fichiers: performance.getEntriesByType('resource').slice(0, 6).map((e) => [e.name.split('/').pop(), ...R(e)]) }; })()`);
      break;
    } catch { /* not yet */ }
  }
  if (s) s.close();
  execFileSync('taskkill', ['/F', '/T', '/PID', String(p.pid)], { stdio: 'ignore' }); await wait(1200);
  return r ? { avant: Math.round(r.page - t0), code: r.code, vu: r.vu, dcl: r.dcl, html: r.html, peint: r.peint, fichiers: r.fichiers } : null;
}
const med = (l) => l.sort((a, b) => a - b)[l.length >> 1];
async function serie(name, n, args) {
  const l = [];
  for (let k = 0; k < n; k++) try { const r = await once(args); if (r) l.push(r); } catch (e) { say('  ' + e.message); }
  if (!l.length) return say(name + ' : rien');
  say(`${name.padEnd(34)} avant la page ${med(l.map((x) => x.avant))} · code prêt ${med(l.map((x) => x.code))} · écran ${med(l.map((x) => x.vu))} ms   [${l.map((x) => x.code).join(' ')}]`);
  say('   ' + JSON.stringify(l[l.length >> 1]));
}
const res = path.join(path.dirname(exe), 'resources'), asar = path.join(res, 'app.asar'), dir = path.join(res, 'app');
let busy = [];
const load = (n) => { busy = Array.from({ length: n }, () => spawn(process.execPath, ['-e', 'for(;;)Math.sqrt(3)'], { stdio: 'ignore' })); };
const calm = () => { busy.forEach((b) => b.kill()); busy = []; };
say('taille app.asar ' + fs.statSync(asar).size + ', coeurs ' + (await import('node:os')).cpus().length);
await serie('premier', 1); await serie('actuel, calme', 5);
load(6); await serie('actuel, ordinateur occupé', 5); calm();
// startup trace, busy
load(6); const tr = path.join(out, 'trace.json');
{ const p = spawn(exe, ['--trace-startup=toplevel,blink,v8,loading,navigation,startup,ipc,disabled-by-default-v8.compile', '--trace-startup-duration=12', '--trace-startup-file=' + tr], { stdio: 'ignore' }); await wait(26000); try { execFileSync('taskkill', ['/F', '/T', '/PID', String(p.pid)], { stdio: 'ignore' }); } catch { /* gone */ } }
calm();
try {
  const T = JSON.parse(fs.readFileSync(tr, 'utf8')), E = T.traceEvents || T, names = {}, by = {};
  for (const e of E) if (e.name === 'process_name') names[e.pid] = e.args.name;
  const t0 = Math.min(...E.filter((e) => e.ts > 0).map((e) => e.ts));
  for (const e of E) if (e.ph === 'X' && e.dur > 40000) (by[names[e.pid] || e.pid] = by[names[e.pid] || e.pid] || []).push([Math.round((e.ts - t0) / 1000), Math.round(e.dur / 1000), e.name, JSON.stringify(e.args || {}).slice(0, 160)]);
  for (const [k, l] of Object.entries(by)) { say('-- ' + k); for (const x of l.sort((a, b) => a[0] - b[0]).slice(0, 45)) say('   ' + x.join(' | ')); }
} catch (e) { say('trace : ' + e.message); }
try { fs.rmSync(tr); } catch { /* none */ }
// without the archive, then with a lighter file
require('@electron/asar').extractAll(asar, dir); fs.renameSync(asar, asar + '.off');
await serie('sans archive, calme', 5); load(6); await serie('sans archive, occupé', 5); calm();
const js = path.join(dir, 'dist/renderer/app.js'), code = fs.readFileSync(js, 'utf8'), less = code.replace(/,"d":"(?:[^"\\]|\\.)*"/g, '').replace(/,d:"(?:[^"\\]|\\.)*"/g, '');
fs.writeFileSync(js, less); say('app.js ' + code.length + ' -> ' + less.length);
await serie('plus léger, calme', 4); load(6); await serie('plus léger, occupé', 5); calm();
