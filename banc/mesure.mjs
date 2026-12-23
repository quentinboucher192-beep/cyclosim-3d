process.env.QUALITE ??= 'high';
process.env.COMBIEN ??= '6';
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


// ---- the programs of the graphics card, one by one --------------------------
const HOOK = `(() => {
  if (window.__progs) return; window.__progs = [];
  const P = WebGL2RenderingContext.prototype, S = new WeakMap(), A = new WeakMap(), B = new WeakMap();
  const wrap = (n, f) => { const o = P[n]; P[n] = function (...a) { return f.call(this, o, a); }; };
  wrap('shaderSource', function (o, a) { S.set(a[0], a[1]); return o.apply(this, a); });
  wrap('attachShader', function (o, a) { if (!A.has(a[0])) A.set(a[0], []); A.get(a[0]).push(S.get(a[1])); return o.apply(this, a); });
  wrap('bindAttribLocation', function (o, a) { if (!B.has(a[0])) B.set(a[0], []); B.get(a[0]).push([a[1], a[2]]); return o.apply(this, a); });
  wrap('linkProgram', function (o, a) { window.__progs.push({ at: performance.now(), src: A.get(a[0]), bind: B.get(a[0]) || [] }); return o.apply(this, a); });
})()`;
const RIDE = `
  await until(() => $('nav button[data-tab=devices]')); await wait(800); $('nav button[data-tab=devices]').click(); await until(() => $('button[data-act=sim]')); $('button[data-act=sim]').click(); await wait(400);
  $('nav button[data-tab=routes]').click(); await until(() => $('.route-card')); await wait(400);
  [...document.querySelectorAll('.route-card')].find((e) => e.textContent.includes(ROUTE)).querySelector('.ride').click();
  await until(() => $('.setup-prof')); await wait(300); const t = performance.now();
  $('#go').click(); await until(() => window.__cycloWorld && window.__cycloWorld.loaded && !$('.load-screen'), 900000);
  return JSON.stringify({ chargement_ms: Math.round(performance.now() - t), dont: { ...window.__cycloWorld.loaded, mesure: undefined }, programmes: window.__progs ? window.__progs.length : 0 });
`;
const quality = process.env.QUALITE || 'medium', route = process.env.PARCOURS || 'Plaine';
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) | 0; return h >>> 0; };
const name = (f) => (/#define SHADER_NAME (\S+)/.exec(f) || [0, '?'])[1];
async function ride(tag, graphics, args) {
  await open(tag, graphics, args);
  await run(HOOK + '; return 1;');
  const r = JSON.parse(await run(`const ROUTE = ${JSON.stringify(route)};` + RIDE, 1000000));
  const progs = JSON.parse(await run('return JSON.stringify(window.__progs);', 120000));
  say(`${tag} : ${JSON.stringify(r)}`);
  return progs;
}
const files = () => { // what the program cache weighs on the disk
  let n = 0, b = 0; const see = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) see(p); else { n++; b += fs.statSync(p).size; } } };
  const out = {};
  for (const d of fs.existsSync(home) ? fs.readdirSync(home) : []) if (/cache|shader|dawn/i.test(d)) { n = 0; b = 0; try { see(path.join(home, d)); } catch {} out[d] = `${n} fichiers ${(b / 1048576).toFixed(1)} Mo`; }
  return JSON.stringify(out);
};
// one program alone, in a context of its own; way: '' as it is, else a number that makes it new
const LAB = `
  const gl = (window.__lab ||= document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' }));
  for (const e of gl.getSupportedExtensions()) gl.getExtension(e);
  const mark = (s, k) => (k ? s.replace('\\n', '\\n#define NONCE_' + k + ' 1\\n') : s);
  const link = async (vs, fs, bind, k) => {
    const p = gl.createProgram(), v = gl.createShader(gl.VERTEX_SHADER), f = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(v, mark(vs, k)); gl.shaderSource(f, mark(fs, k));
    const t = performance.now(); gl.compileShader(v); gl.compileShader(f); gl.attachShader(p, v); gl.attachShader(p, f);
    for (const [i, n] of bind) gl.bindAttribLocation(p, i, n);
    gl.linkProgram(p); const good = gl.getProgramParameter(p, gl.LINK_STATUS), ms = performance.now() - t;
    const D = gl.getExtension('WEBGL_debug_shaders'), hl = D ? D.getTranslatedShaderSource(f).length : 0;
    const why = good ? '' : (gl.getProgramInfoLog(p) || '') + (gl.getShaderInfoLog(f) || '') + (gl.getShaderInfoLog(v) || '');
    gl.deleteProgram(p); gl.deleteShader(v); gl.deleteShader(f); await wait(0); return [Math.round(ms * 10) / 10, good, hl, why.slice(0, 200)];
  };
`;
async function lab(p, k) {
  return JSON.parse(await run(LAB + `return JSON.stringify(await link(${JSON.stringify(p.src[0])}, ${JSON.stringify(p.src[1])}, ${JSON.stringify(p.bind)}, ${k ? JSON.stringify(k) : "''"}));`, 300000));
}
try {
  say(`qualité ${quality}, parcours ${route}`);
  const a = await ride('a1', { quality }, []);
  fs.writeFileSync(path.join(out, 'programmes.json'), JSON.stringify(a));
  say('cache après a1 : ' + files());
  const b = await ride('a2', null, []);
  const ha = a.map((p) => hash(p.src.join())), hb = b.map((p) => hash(p.src.join())), same = hb.filter((h) => ha.includes(h)).length;
  say(`programmes identiques d'une fois sur l'autre : ${same} sur ${hb.length}`);
  await close();
  say('cache après a2 : ' + files());
  // the same ones, alone: new to everybody, then known, then as in the ride
  await open('labo', null, []);
  await run(`await until(() => $('.route-card')); await wait(1500);`);
  const seen = new Set(), list = a.filter((p) => { const h = hash(p.src.join()); if (seen.has(h)) return false; seen.add(h); return true; });
  const rows = [];
  for (const [i, p] of list.entries()) {
    const old = await lab(p, ''), fresh = await lab(p, 'x' + i), again = await lab(p, 'x' + i);
    rows.push({ i, nom: name(p.src[1]), vs: p.src[0].length, fs: p.src[1].length, connu: old[0], neuf: fresh[0], refait: again[0], hlsl: fresh[2], bien: fresh[1], pourquoi: fresh[3], h: hash(p.src.join()) });
  }
  rows.sort((x, y) => y.neuf - x.neuf);
  for (const r of rows) say(JSON.stringify(r));
  const sum = (k) => Math.round(rows.reduce((s, r) => s + r[k], 0));
  say(`en tout, un par un : neufs ${sum('neuf')} ms, refaits ${sum('refait')} ms, déjà faits pendant la sortie ${sum('connu')} ms`);
  // what makes the slowest ones slow: without each of their switches
  const EMPTY = '#version 300 es\nprecision highp float; out vec4 o; void main() { o = vec4(1.0); }';
  for (const r of rows.slice(0, +(process.env.COMBIEN || 8))) {
    const p = list[r.i], at = async (vs, fs) => (await lab({ src: [vs, fs], bind: p.bind }, 'y' + Math.floor(performance.now() * 1000)));
    const base = Math.min((await at(...p.src))[0], (await at(...p.src))[0]), vsOnly = (await at(p.src[0], EMPTY))[0], cut = [];
    const heads = [...new Set(p.src[1].split('\n').filter((l) => /^#define [A-Z]\w+/.test(l)))].slice(0, 90);
    for (const h of heads) {
      if (/SHADER_NAME|SHADER_TYPE|\(/.test(h)) continue;
      const fs2 = p.src[1].split('\n').filter((l) => l !== h).join('\n'), x = await at(p.src[0], fs2);
      if (x[1] && Math.abs(x[0] - base) > Math.max(20, base * 0.08)) cut.push([h.slice(8), Math.round(x[0])]);
    }
    cut.sort((x, y) => x[1] - y[1]);
    say(`${r.nom} (n° ${r.i}) : ${Math.round(base)} ms, dont sommets ${Math.round(vsOnly)} ; sans… ${JSON.stringify(cut.slice(0, 14))}`);
  }
} catch (e) {
  say('ARRET ' + (e.stack || e));
}
await close();
process.exit(0);
