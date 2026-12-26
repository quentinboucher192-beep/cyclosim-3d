// Before a version is published: the built application is opened on a real
// Windows (GitHub's), as a rider would. It must show something, start a ride
// without any shader error, and still show something without the graphics card.
//   node scripts/essai-windows.mjs release/win-unpacked/CycloSim3D.exe [folder for the pictures]
// It empties the data folder of the application: not for a computer in use.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

if (process.platform !== 'win32' || !process.env.CI) {
  console.error('À lancer seulement sur la machine Windows de GitHub : cet essai vide les données de CycloSim 3D.');
  process.exit(1);
}
const exe = path.resolve(process.argv[2] || 'release/win-unpacked/CycloSim3D.exe');
const out = path.resolve(process.argv[3] || 'essai');
fs.mkdirSync(out, { recursive: true });
const home = path.join(process.env.APPDATA, 'CycloSim 3D');
const settings = path.join(home, 'data', 'settings.json');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const say = (s) => {
  console.log(s);
  fs.appendFileSync(path.join(out, 'resume.txt'), s + '\n');
};
const ok = (good, what) => {
  if (!good) bad++;
  say((good ? 'ok     ' : 'ECHEC  ') + what);
};
const powershell = (cmd) => execFileSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8', timeout: 90000 }).trim();

// ---- the page, through the debugging port of Chromium --------------------
let port = 9400, app = null, socket = null, asked = 0;
async function open(name, graphics, args = []) {
  await close();
  if (graphics) {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    fs.writeFileSync(settings, JSON.stringify({ graphics, updates: { auto: false } }));
  }
  const log = fs.openSync(path.join(out, name + '.log'), 'w');
  const p = spawn(exe, [`--remote-debugging-port=${++port}`, '--enable-logging=stderr', ...args], { stdio: ['ignore', log, log] });
  app = { p, name, gone: null };
  p.on('exit', (code) => (app.gone = code));
  await connect();
}
async function connect(ms = 45000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const t = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((x) => x.type === 'page');
      if (t) {
        socket = new WebSocket(t.webSocketDebuggerUrl);
        await new Promise((yes, no) => {
          socket.onopen = yes;
          socket.onerror = no;
        });
        // (on a fast machine it is still the empty page before ours)
        const at = await ask('Runtime.evaluate', { expression: 'location.protocol + document.readyState', returnByValue: true }, 5000);
        if (at.result.value === 'file:complete') return;
        socket.close();
      }
    } catch {
      /* not yet */
    }
    await wait(300);
  }
  throw new Error('la page ne répond pas');
}
function ask(method, params, ms = 60000) {
  const id = ++asked, s = socket;
  return new Promise((yes, no) => {
    const t = setTimeout(() => no(new Error(method + ' : pas de réponse')), ms);
    const on = (e) => {
      const d = JSON.parse(e.data);
      if (d.id !== id) return;
      clearTimeout(t);
      s.removeEventListener('message', on);
      if (d.error) no(new Error(d.error.message));
      else yes(d.result);
    };
    s.addEventListener('message', on);
    s.send(JSON.stringify({ id, method, params }));
  });
}
async function run(body, ms) {
  const r = await ask('Runtime.evaluate', { expression: `(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (f, ms = 60000) => { const t = performance.now(); while (!f()) { if (performance.now() - t > ms) throw new Error('attente : ' + f); await wait(100); } };
    const $ = (s) => document.querySelector(s);
    ${body}
  })()`, awaitPromise: true, returnByValue: true }, ms);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function close() {
  if (socket) socket.close();
  socket = null;
  try {
    // (its window first, as anyone would, then what is left of it)
    powershell('Get-Process CycloSim3D -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { [void]$_.CloseMainWindow() }; for ($i = 0; $i -lt 16 -and (Get-Process CycloSim3D -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 500 }; Get-Process CycloSim3D -ErrorAction SilentlyContinue | Stop-Process -Force');
  } catch {
    /* none */
  }
  await wait(1500);
}

// What the eye sees: the colours of the screen itself, not those of the page
// (a page can be drawn and its window stay white).
function look(name) {
  const file = path.join(out, name + '.jpg');
  const n = +powershell(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($i)
$g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$i.Save('${file}', [System.Drawing.Imaging.ImageFormat]::Jpeg)
$c = @{}
for ($y = 40; $y -lt $b.Height - 70; $y += 9) { for ($x = 8; $x -lt $b.Width - 8; $x += 9) { $c[$i.GetPixel($x, $y).ToArgb()] = 1 } }
$c.Count`);
  return n;
}


// Bytes of every texture the page keeps on the card (counted at the calls themselves).
const HOOK = `(() => { const P = WebGL2RenderingContext.prototype, all = window.__tex = new Map(), bound = new WeakMap(); let unit = 33984;
  const B = (f) => ({ 0x8058: 4, 0x8c43: 4, 0x822b: 2, 0x8229: 1, 0x881a: 8, 0x8814: 16, 0x81a5: 2, 0x8cac: 4, 0x81a6: 4, 0x8d70: 16, 0x8c3a: 4, 0x8e8c: 1, 0x8e8d: 1, 0x8dbd: 1, 0x8dbb: .5 })[f] ?? 4;
  const cur = (gl, t) => { const m = bound.get(gl); return m && m[unit + '/' + (t >= 0x8515 && t <= 0x851a ? 0x8513 : t)]; };
  const wrap = (n, f) => { const o = P[n]; P[n] = function (...a) { f(this, a); return o.apply(this, a); }; };
  wrap('activeTexture', (gl, a) => (unit = a[0]));
  wrap('bindTexture', (gl, a) => { let m = bound.get(gl); if (!m) bound.set(gl, (m = {})); m[unit + '/' + a[0]] = a[1]; });
  wrap('deleteTexture', (gl, a) => all.delete(a[0]));
  wrap('texStorage2D', (gl, a) => { const x = cur(gl, a[0]); if (x) all.set(x, a[3] * a[4] * B(a[2]) * (a[1] > 1 ? 4 / 3 : 1) * (a[0] === 0x8513 ? 6 : 1)); });
  wrap('texStorage3D', (gl, a) => { const x = cur(gl, a[0]); if (x) all.set(x, a[3] * a[4] * a[5] * B(a[2]) * (a[1] > 1 ? 4 / 3 : 1)); });
  window.__texMB = () => { let s = 0; for (const v of all.values()) s += v; return Math.round(s / 1048576); }; })();`;
for (const [mode, quality] of [['force', 'high'], ['', 'high']]) {
  const name = 'pack-' + quality + '-' + (mode || 'sans');
  try {
    await open(name, { quality, packed: !!mode }, ['--use-angle=d3d11-warp']);
    await ask('Page.enable', {}); await ask('Page.addScriptToEvaluateOnNewDocument', { source: HOOK });
    await run(`${mode ? "localStorage.setItem('cyclo:packed', 'force');" : ''} setTimeout(() => location.reload(), 50); return 1`);
    await wait(6000);
    await run(`await until(() => $('nav button[data-tab=routes]')); await wait(1500); document.querySelectorAll('.modal-close, .modal .close, .modal [aria-label=Fermer]').forEach((b) => b.click()); $('nav button[data-tab=routes]').click(); await until(() => $('.route-card .look')); await wait(800); window.__t0 = performance.now(); $('.route-card .look').click(); return 1`);
    const r = await run(`const t0 = window.__t0;
      while (performance.now() - t0 < 1500000) { const W = window.__cycloWorld; if (W && W.loaded && !$('.load-screen')) break; await wait(200); }
      const W = window.__cycloWorld, end = performance.now(); await wait(20000); document.querySelectorAll('.modal').forEach((m) => (m.style.display = 'none')); document.querySelectorAll('.modal-back, .overlay').forEach((m) => (m.style.display = 'none')); const gl = W.renderer.getContext();
      return JSON.stringify({ charge_s: Math.round((end - t0) / 1000), Mo: window.__texMB && window.__texMB(), nombre: window.__tex && window.__tex.size, perdu: gl.isContextLost(), stats: W.packer.stats, dont: W.loaded, err: gl.getError() });`, 1700000);
    say(name + ' ' + r);
    await wait(4000); look(name);
  } catch (e) { say('ARRET ' + (e.stack || e)); try { look('arret-' + name); } catch { /* none */ } }
}
await close(); process.exit(0);
