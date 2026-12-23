process.env.QUALITE ??= 'medium';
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
const seen = (name, what) => {
  const n = look(name);
  ok(n > 20, `${what} : ${n} couleurs à l’écran`);
};



// ---- the graphics process stopped during a ride, three times --------------
const quality = process.env.QUALITE || 'medium', route = process.env.PARCOURS || 'Plaine', TIMES = +(process.env.FOIS || 3);
const card = () => run(`const w = window.__cycloWorld; if (!w || !w.renderer) return 'pas de 3D'; const gl = w.renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); return (gl.isContextLost() ? 'PERDU ' : '') + (x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : '?');`);
const t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(1) + ' s';
const gpu = () => powershell(`Get-CimInstance Win32_Process -Filter "Name='CycloSim3D.exe'" | Where-Object { $_.CommandLine -match 'type=gpu-process' } | ForEach-Object { "$($_.ProcessId)|$([Math]::Round($_.PrivatePageCount/1MB)) Mo|" + ([regex]::Matches($_.CommandLine, '--use-(gl|angle)=\\S+') | ForEach-Object { $_.Value }) }`);
try {
  await open('perte', { quality }, process.env.ARGS ? process.env.ARGS.split(' ') : []);
  await run(`await until(() => $('nav button[data-tab=devices]')); $('nav button[data-tab=devices]').click(); await until(() => $('button[data-act=sim]')); $('button[data-act=sim]').click(); await wait(400);
  $('nav button[data-tab=routes]').click(); await until(() => $('.route-card')); await wait(400);
  [...document.querySelectorAll('.route-card')].find((e) => e.textContent.includes('${route}')).querySelector('.ride').click();
  await until(() => $('.setup-prof')); await wait(300); $('#go').click(); return '';`, 120000);
  await run(`await until(() => window.__cycloWorld && window.__cycloWorld.loaded && !$('.load-screen'), 900000); return '';`, 900000);
  say(at() + ' en route : ' + (await card()) + ' ; ' + gpu());
  await run(`const box = $('#centerMsg'); window.__msgs = []; let last = '';
    window.__log = (s) => window.__msgs.push([Math.round(performance.now()), s]);
    setInterval(() => { const m = /redémarre… (\\d+)/.exec(box.textContent), s = m ? m[1] : box.textContent.slice(0, 60); if (s !== last) { window.__log(s || 'plus de message'); last = s; } }, 50);
    const see = (w) => { for (const n of ['webglcontextlost', 'webglcontextrestored']) w.canvas.addEventListener(n, () => window.__log(n)); };
    let seen = window.__cycloWorld; see(seen);
    setInterval(() => { const w = window.__cycloWorld; if (w && w !== seen && w.canvas) { seen = w; window.__log('nouvelle 3D'); see(w); } }, 20); return '';`);
  await wait(+(process.env.AVANT || 20000));
  say(at() + ' avant la perte : ' + (await run(`return JSON.stringify(window.__msgs)`)));
  let seen = 0;
  for (let k = 0; k < TIMES; k++) {
    const g = gpu(); say(at() + ' processus graphique arrêté : ' + g);
    powershell(`Stop-Process -Id ${g.split('|')[0]} -Force`);
    const t1 = Date.now(); let calm = 0;
    while (Date.now() - t1 < 420000) {
      await wait(3000);
      const list = JSON.parse(await run(`return JSON.stringify(window.__msgs.slice(${seen}))`)); seen += list.length;
      if (list.length) say(at() + ' ' + list.map(([t, s]) => (t / 1000).toFixed(1) + ' ' + s).join(' | ').slice(0, 1500));
      const busy = await run(`return /redémarre/.test($('#centerMsg').textContent)`);
      calm = busy || list.length ? 0 : calm + 1;
      if (calm >= 8) break;
    }
    say(at() + ' après ' + (k + 1) + ' : ' + (await card()) + ' ; ' + gpu() + ' ; ' + (await run(`return $('#hDist').textContent + ' km ; ' + JSON.stringify(window.__cycloWorld && window.__cycloWorld.loaded && { ...window.__cycloWorld.loaded, mesure: undefined })`)));
    look('apres-' + (k + 1));
  }
} catch (e) {
  say('ARRET ' + (e.stack || e));
}
await close();
process.exit(0);
