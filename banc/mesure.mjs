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

const BODY = "\nconst beasts = async (W, say) => {\n  const R = W.renderer, gl = R.getContext(), A = W.animals, nap = (ms) => new Promise((r) => setTimeout(r, ms));\n  say('animaux : ' + !!A); if (!A) return { arret: 'pas d’animaux' };\n  const r = W.route; let best = null;\n  for (let s = 0; s < r.length && s < 9000 && !best; s += 300) {\n    W.setState(s, 8, 85, 220); W.snap(); for (let i = 0; i < 40; i++) { W.update(0.1); await nap(60); }\n    const all = [...A.tiles.values()].flat(); for (const k of ['cow', 'sheep', 'marmot']) { const q = all.find((x) => x.kind === k); if (q) best = best || q; }\n    say('km ' + (s / 1000).toFixed(1) + ' : ' + all.length + ' animaux');\n  }\n  if (!best) return { arret: 'aucun troupeau' };\n  W.pace = null; W.pipe.setSize(960, 540, 1);\n  const shot = () => { const c = document.createElement('canvas'); c.width = 480; c.height = 270; const g = c.getContext('2d'); g.drawImage(W.canvas, 0, 0, 480, 270); return g.getImageData(0, 0, 480, 270).data; };\n  const at = (d) => { const q = best, x = q.x + d, z = q.z + d * 0.4, c = W.camera, y = W.field.height(q.x, q.z); c.position.set(x, Math.max(W.field.height(x, z) + 0.6, y + 1.6), z); c.lookAt(q.x, y + 0.6, q.z); c.updateMatrixWorld(); };\n  const px = {};\n  for (const d of [8, 20]) {\n    const draw = () => { for (let i = 0; i < 3; i++) { W._dt = null; at(d); if (W.two) W.two.fresh = true; W.render(); } return shot(); };\n    A.group.visible = true; const a = draw(), n = R.info.render.calls; px['a' + d] = [...a].filter((_, i) => i % 4 < 3);\n    const own = A.show; A.show = () => {}; A.group.visible = false; const b = draw(), m = R.info.render.calls; A.group.visible = true; A.show = own;\n    let k = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) k++;\n    say(best.kind + ' à ' + d + ' m : ' + k + ' points changés sur 129600, appels ' + n + ' / sans ' + m + ', en vue ' + A.shown.length + ', erreur ' + gl.getError());\n  }\n  window.__pix = px;\n  let bad = 0; const mine = []; for (const p of R.info.programs) { const log = p.diagnostics; if (log && !log.runnable) { bad++; say('PROGRAMME ' + p.name + ' ' + JSON.stringify(log).slice(0, 600)); } if (/animal/.test(p.cacheKey + p.name)) mine.push(p.name + ' ' + gl.getProgramParameter(p.program, gl.LINK_STATUS) + ' ' + (gl.getProgramInfoLog(p.program) || '').slice(0, 300)); }\n  say('programmes ' + R.info.programs.length + ', refusés ' + bad + ' ; les miens : ' + mine.join(' | '));\n  return { images: Object.keys(px), card: (() => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; })() };\n};\n";
const Q = process.env.Q || 'high', N = +(process.env.ROUTE || 0), PLACES = +(process.env.PLACES || 5);
try {
  await open('premier-' + Q + N, { quality: Q }, ['--use-angle=d3d11-warp']);
  await run(`await until(() => $('nav button[data-tab=routes]')); await wait(1000); $('nav button[data-tab=routes]').click(); await until(() => $('.route-card .look')); await wait(800); const L = document.querySelectorAll('.route-card .look'), b = L[Math.min(${N}, L.length - 1)]; window.__n = L.length + ' ' + b.closest('.route-card').textContent.slice(0, 60); window.__t0 = performance.now(); b.click(); return 1`);
  say(await run(`while (performance.now() - window.__t0 < 1200000) { const W = window.__cycloWorld; if (W && W.loaded && !$('.load-screen')) break; await wait(200); }
    return 'prêt en ' + Math.round((performance.now() - window.__t0) / 1000) + ' s ; ' + window.__n`, 1300000));
  await run(`window.__say = []; ${BODY}
    beasts(window.__cycloWorld, (s) => window.__say.push(s)).then((r) => (window.__out = r), (e) => (window.__out = { arret: String(e.stack || e) })); return 1`);
  const end = Date.now() + 1300000;
  for (let n = 0; Date.now() < end; ) {
    await wait(3000);
    let r; try { r = JSON.parse(await run('return JSON.stringify([window.__say.slice(' + n + '), window.__out || null])', 240000)); } catch (e) { say('(' + e.message + ')'); continue; }
    for (const s of r[0]) say(s); n += r[0].length;
    if (r[1]) { say(JSON.stringify(r[1])); const all = {}; for (const k of r[1].images || []) all[k] = JSON.parse(await run('return JSON.stringify(window.__pix[' + JSON.stringify(k) + '])', 240000)); fs.writeFileSync(path.join(out, 'pix.json'), JSON.stringify(all));
      if (process.env.LOSE) { say(await run(`const W = window.__cycloWorld; W.renderer.getContext().getExtension('WEBGL_lose_context').loseContext(); await wait(1500); const t = performance.now(); while (performance.now() - t < 400000) { const V = window.__cycloWorld; if (V && V !== W && V.loaded && !V.renderer.getContext().isContextLost() && !document.querySelector('.load-screen')) { await wait(4000); return 'carte perdue : revenue en ' + Math.round((performance.now() - t) / 1000) + ' s, appels ' + V.renderer.info.render.calls + ', erreur ' + V.renderer.getContext().getError(); } await wait(300); } return 'carte perdue : pas revenue ' + document.body.innerText.slice(0, 300);`, 420000)); }
      break; }
  }
  look('fin-' + Q + N);
  const log = fs.readFileSync(path.join(out, 'premier-' + Q + N + '.log'), 'utf8').split('\n').filter((l) => /error|lost|D3D|HLSL/i.test(l)).slice(-12);
  say(log.map((l) => '   ' + l.slice(0, 260)).join('\n'));
} catch (e) { say('ARRET ' + (e.stack || e)); try { look('arret'); } catch { /* none */ } }
await close(); process.exit(0);
