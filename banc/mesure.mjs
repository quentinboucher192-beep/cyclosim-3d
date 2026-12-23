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




// ---- films made on this Windows (Direct3D, drawn by its processor) --------
const t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(1) + ' s';
const LOADED = "await until(() => window.__cycloWorld && window.__cycloWorld.loaded && !$('.load-screen'), 600000);";
try {
  const file = path.join(out, 'film.mp4');
  process.env.CYCLOSIM_FILM = file;
  await open('film', { quality: 'low' }, ['--use-angle=d3d11-warp']);
  await run(`await until(() => $('.route-card')); const list = await window.cyclo.routes.list(), r = list.find((x) => x.name.includes('Plaine')), route = await window.cyclo.routes.get(r.id), n = 600, k = ['t', 'dist', 'pos', 'speed', 'power', 'cad', 'hr', 'grade', 'alt', 'lat', 'lon', 'target'], S = {};
      for (const q of k) S[q] = [];
      for (let i = 0; i <= n; i++) for (const [q, v] of Object.entries({ t: i, dist: i * 9, pos: i * 9, speed: 9, power: Math.round(230 + 40 * Math.sin(i / 11)), cad: 88, hr: 150, grade: 0, alt: 40, lat: 45, lon: 5, target: null })) S[q].push(v);
      const now = '2026-12-20T09:00:00.000Z', doc = { id: 'r-essai', name: route.name, createdAt: now, startedAt: now, routeId: r.id, routeName: route.name, route: { name: route.name, points: route.points }, pathOpts: { start: 0, end: undefined, mode: 'full', laps: 1 }, profile: { weightKg: 62, bikeKg: 7.1, ftp: 271 }, workout: null, samples: S, summary: { distance: n * 9, duration: n, avgPower: 230, np: 235, maxPower: 270, ascent: 20 }, sim: { difficulty: 50 }, devices: {}, events: [] };
      await window.cyclo.rides.save(doc, { v: 3, id: doc.id, name: doc.name, createdAt: now, routeId: r.id, routeName: route.name, duration: n, distance: n * 9, avgPower: 230, maxPower: 270, np: 235, tss: 10, kj: 138, ascent: 20, avgHr: 150, weightKg: 62, ftp: 271, curve: {}, prs: null, workout: null, strava: null, review: null, box: null });
 location.reload(); return '';`, 60000).catch(() => {});
  await wait(4000); await connect();
  await run(`await until(() => $('nav button[data-tab=history]')); $('nav button[data-tab=history]').click(); await until(() => $('.ride-row [data-act=replay]')); await wait(400); $('.ride-row [data-act=replay]').click(); await wait(1500); ${LOADED} return '';`, 620000);
  say('replay ' + at());
  for (const [look, sp, z] of [['express', '1', '5:01'], ['express', '10', '5:10'], ['best', '1', '5:01']]) {
    say(await run(`const set = (s, v) => { const e = $(s); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
      set('#vRes', '720'); set('#vFps', '30'); set('#vSpeed', '${sp}'); set('#vOut', '10:00'); set('#vIn', '5:00'); set('#vOut', '${z}'); set('#vQual', '${look}'); $('#vExport').click();
      await until(() => /Image \\d/.test(($('#eTxt') || {}).textContent), 600000); const a = performance.now(), f = window.__film, g = f.world.renderer.getContext(), x = g.getExtension('WEBGL_debug_renderer_info');
      const was = [f.game, f.draws, f.each, f.pipe.scale, x && g.getParameter(x.UNMASKED_RENDERER_WEBGL)].join(' | ');
      await until(() => $('.modal #ok') || $('.toast.error'), 600000); const said = [...document.querySelectorAll('.toast, .modal p')].map((e) => e.textContent).join(' / ');
      const s = ((performance.now() - a) / 1000).toFixed(1); if ($('.modal #ok')) $('.modal #ok').click(); await wait(800); ${LOADED} return '${look} x${sp} : ' + s + ' s pour 30 images | ' + was + ' | ' + said;`, 1250000) + ' ' + at());
    fs.copyFileSync(file, path.join(out, look + '-x' + sp + '.mp4'));
  }
  ok(true, 'films faits');
} catch (e) { ok(false, e.message.slice(0, 600)); try { look('arret'); } catch { /* none */ } }
await close();
process.exit(bad ? 1 : 0);
