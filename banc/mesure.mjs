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



// ---- are the programs found again at the next launch? ------------------------
const list = JSON.parse(fs.readFileSync(path.join(path.dirname(process.argv[1]), 'programmes.json'), 'utf8')).map((p) => ({ src: p.src, bind: p.bind }));
const files = () => {
  let n = 0, b = 0; const see = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) see(p); else { n++; b += fs.statSync(p).size; } } };
  const out = {};
  for (const d of ['GPUCache', 'GPUPersistentCache', 'ShaderCache', 'GrShaderCache']) if (fs.existsSync(path.join(home, d))) { n = 0; b = 0; try { see(path.join(home, d)); } catch {} out[d] = `${n} / ${(b / 1048576).toFixed(1)} Mo`; }
  return JSON.stringify(out);
};
async function histograms(what) {
  const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(), s = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r) => (s.onopen = r));
  const r = await new Promise((yes) => { s.onmessage = (e) => { const d = JSON.parse(e.data); if (d.id === 1) yes(d); }; s.send(JSON.stringify({ id: 1, method: 'Browser.getHistograms', params: { query: '' } })); });
  s.close();
  return ((r.result || {}).histograms || []).filter((h) => what.test(h.name)).map((h) => `${h.name}: n=${h.count} somme=${h.sum} ${JSON.stringify(h.buckets.slice(0, 6).map((b) => [b.low, b.count]))}`);
}
const COMPILE = (first) => `
  const gl = (window.__lab ||= document.createElement('canvas').getContext('webgl2', { antialias: false, powerPreference: 'high-performance' }));
  const list = ${JSON.stringify(list)};
  gl.getExtension('KHR_parallel_shader_compile');
  const t0 = performance.now(), ps = [], one = [];
  for (const x of list) {
    const p = gl.createProgram(), v = gl.createShader(gl.VERTEX_SHADER), f = gl.createShader(gl.FRAGMENT_SHADER), t = performance.now();
    gl.shaderSource(v, x.src[0]); gl.shaderSource(f, x.src[1]); gl.compileShader(v); gl.compileShader(f); gl.attachShader(p, v); gl.attachShader(p, f);
    for (const [i, n] of x.bind) gl.bindAttribLocation(p, i, n);
    gl.linkProgram(p); const good = gl.getProgramParameter(p, gl.LINK_STATUS); one.push([Math.round(performance.now() - t), good]); ps.push(p);
  }
  return JSON.stringify({ en_tout: Math.round(performance.now() - t0), lents: one.filter((x) => x[0] > 40).length, faux: one.filter((x) => !x[1]).length, extensions: gl.getSupportedExtensions().length });
`;
const ways = {
  'comme aujourd’hui': [],
  'sans ANGLEPerContextBlobCache': ['--disable-features=ANGLEPerContextBlobCache'],
  'sans GpuPersistentCache': ['--disable-features=GpuPersistentCache'],
  'sans les deux': ['--disable-features=ANGLEPerContextBlobCache,GpuPersistentCache'],
  'avec les deux': ['--enable-features=ANGLEPerContextBlobCache,GpuPersistentCache'],
  'sans bac à sable': ['--disable-gpu-sandbox'],
};
let k = 0;
for (const [name, args] of Object.entries(ways)) {
  k++;
  try {
    for (const turn of [1, 2, 3]) {
      await open(`c${k}-${turn}`, turn === 1 ? { quality: 'low' } : null, args);
      await run(`await until(() => $('.route-card')); await wait(2500);`);
      const a = await run(COMPILE(), 300000), b = turn === 1 ? await run(COMPILE(), 300000) : '';
      await wait(turn === 1 ? 9000 : 1500);
      say(`${name}, ${turn} : ${a}${b ? ' puis ' + b : ''} ; ${files()}`);
      if (turn === 2) for (const h of await histograms(/ProgramCache|PersistentCache|ShaderCache|BlobCache|ANGLE.*(Shader|Compile|Link)/i)) say('      ' + h);
    }
  } catch (e) {
    say(`${name} ARRET ${e.stack || e}`);
  }
}
await close();
process.exit(0);
