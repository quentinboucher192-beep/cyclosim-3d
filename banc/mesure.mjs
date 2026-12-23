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



// ---- the programs of the ride itself: found again at the next launch? -------
const HOOK = `(() => {
  if (window.__progs) return; window.__progs = []; window.__ext = []; window.__ctx = [];
  const P = WebGL2RenderingContext.prototype, S = new WeakMap(), A = new WeakMap(), B = new WeakMap(), wait = [];
  const get = P.getProgramParameter;
  const wrap = (n, f) => { const o = P[n]; P[n] = function (...a) { return f.call(this, o, a); }; };
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (k, a) { const c = gc.call(this, k, a); if (/webgl/.test(k)) window.__ctx.push({ at: Math.round(performance.now()), k, a: a || null, has: !!c, real: c && c.getContextAttributes() }); return c; };
  wrap('getExtension', function (o, a) { const r = o.apply(this, a); window.__ext.push([a[0], !!r, Math.round(performance.now())]); return r; });
  wrap('shaderSource', function (o, a) { S.set(a[0], a[1]); return o.apply(this, a); });
  wrap('attachShader', function (o, a) { if (!A.has(a[0])) A.set(a[0], []); A.get(a[0]).push(S.get(a[1])); return o.apply(this, a); });
  wrap('bindAttribLocation', function (o, a) { if (!B.has(a[0])) B.set(a[0], []); B.get(a[0]).push([a[1], a[2]]); return o.apply(this, a); });
  wrap('linkProgram', function (o, a) { const x = { at: performance.now(), src: A.get(a[0]), bind: B.get(a[0]) || [], ready: 0 }; window.__progs.push(x); const r = o.apply(this, a); wait.push([this, a[0], x]); return r; });
  const look = () => { for (let i = wait.length - 1; i >= 0; i--) { const [gl, p, x] = wait[i]; if (get.call(gl, p, 0x91b1)) { x.ready = performance.now(); wait.splice(i, 1); } } };
  setInterval(look, 4);
  (function each() { look(); requestAnimationFrame(each); })();
})()`;
const quality = process.env.QUALITE || 'medium', route = process.env.PARCOURS || 'Plaine';
const RIDE = `
  await until(() => $('nav button[data-tab=devices]')); await wait(AVANT); if (!window.__sim) { window.__sim = 1; $('nav button[data-tab=devices]').click(); await until(() => $('button[data-act=sim]')); $('button[data-act=sim]').click(); await wait(400); }
  $('nav button[data-tab=routes]').click(); await until(() => $('.route-card')); await wait(400);
  [...document.querySelectorAll('.route-card')].find((e) => e.textContent.includes('${route}')).querySelector('.ride').click();
  await until(() => $('.setup-prof')); await wait(300); const t = performance.now(), n0 = window.__progs.length;
  $('#go').click(); await until(() => window.__cycloWorld && window.__cycloWorld !== window.__oldWorld && window.__cycloWorld.loaded && !$('.load-screen'), 900000);
  const L = window.__progs.slice(n0), first = Math.min(...L.map((x) => x.at));
  return JSON.stringify({ chargement_ms: Math.round(performance.now() - t), dont: { ...window.__cycloWorld.loaded, mesure: undefined }, programmes: L.length,
    dernier_pret: Math.round(Math.max(...L.map((x) => x.ready)) - first), en_ms: L.map((x) => Math.round(x.ready - x.at)).sort((a, b) => b - a).slice(0, 14), en_tout: Math.round(L.reduce((s, x) => s + x.ready - x.at, 0)) });
`;
const files = () => { let n = 0, b = 0; for (const e of fs.readdirSync(path.join(home, 'GPUCache'))) { n++; b += fs.statSync(path.join(home, 'GPUCache', e)).size; } return `${n} fichiers ${(b / 1048576).toFixed(2)} Mo`; };
const ride = async (name, wait = 800) => { say(`${name} : ${await run(RIDE.replace('AVANT', wait), 900000)} ; cache ${files()}`); };
const LAB = (list, ext, attrs, words) => `
  const list = ${JSON.stringify(list)}, ext = ${JSON.stringify(ext)};
  const gl = document.createElement('canvas').getContext('webgl2', ${JSON.stringify(attrs)});
  for (const e of ext) gl.getExtension(e);
  const one = [], t0 = performance.now();
  for (const x of list) {
    const p = gl.createProgram(), v = gl.createShader(gl.VERTEX_SHADER), f = gl.createShader(gl.FRAGMENT_SHADER), t = performance.now();
    gl.shaderSource(v, x.src[0]); gl.shaderSource(f, x.src[1]); gl.compileShader(v); gl.compileShader(f); gl.attachShader(p, v); gl.attachShader(p, f);
    for (const [i, n] of x.bind) gl.bindAttribLocation(p, i, n);
    gl.linkProgram(p); gl.getProgramParameter(p, gl.LINK_STATUS); one.push(Math.round(performance.now() - t));
  }
  return JSON.stringify({ en_tout: Math.round(performance.now() - t0), lents: one.filter((x) => x > 40).length, plus_lents: [...one].sort((a, b) => b - a).slice(0, 8) });
`;
const HOME_WAIT = `
  await until(() => $('.route-card')); const t = performance.now(); let first = 0, texts = [], worst = 0, last = performance.now();
  let on = true; const tick = () => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; if (on) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  const key = () => { try { return JSON.parse(localStorage.getItem('cyclo:programmes') || 'null'); } catch { return null; } };
  while (!(key() && key().faits && key().faits.medium !== undefined) && performance.now() - t < 240000) { const e = $('#sidePrep'); if (e && !e.hidden) { if (!first) first = performance.now() - t; const x = e.textContent; if (texts[texts.length - 1] !== x) texts.push(x); } await wait(40); }
  on = false;
  return JSON.stringify({ fini_apres_ms: Math.round(performance.now() - t), message_apres_ms: Math.round(first), messages: [texts[0], texts[texts.length >> 1], texts[texts.length - 1]], cle: key(), image_la_plus_longue_ms: Math.round(worst) });
`;
// whole lists of programs, one after the other, each one never seen before
const LIST = (q, k, many) => `
  const list = await window.cyclo.programs.list('${q}');
  const gl = (window.__lab ||= document.createElement('canvas').getContext('webgl2', { antialias: false, powerPreference: 'high-performance' }));
  let par = null;
  for (const e of ['EXT_color_buffer_float', 'WEBGL_clip_cull_distance', 'OES_texture_float_linear', 'EXT_color_buffer_half_float', 'WEBGL_multisampled_render_to_texture', 'WEBGL_render_shared_exponent', 'EXT_clip_control', 'EXT_texture_filter_anisotropic', 'KHR_parallel_shader_compile']) par = gl.getExtension(e);
  const mark = (s) => s.replace('\\n', '\\n#define NONCE_${k} 1\\n'), name = (f) => (/#define SHADER_NAME (\\S+)/.exec(f) || [0, '?'])[1];
  const ask = ([v, f, bind]) => { const p = gl.createProgram(); for (const [kind, text] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(kind); gl.shaderSource(s, ${k ? 'mark(text)' : 'text'}); gl.compileShader(s); gl.attachShader(p, s); gl.deleteShader(s); } for (const [i, n] of bind) gl.bindAttribLocation(p, i, n); gl.linkProgram(p); return p; };
  const t0 = performance.now(), rows = [];
  if (${many}) {
    const all = list.map((x) => ask(x));
    while (!all.every((p) => gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR))) await wait(20);
    const bad = all.filter((p) => !gl.getProgramParameter(p, gl.LINK_STATUS)).length;
    return JSON.stringify({ nombre: list.length, ensemble_ms: Math.round(performance.now() - t0), fautes: bad });
  }
  for (const x of list) { const t = performance.now(), p = ask(x), good = gl.getProgramParameter(p, gl.LINK_STATUS); rows.push([Math.round((performance.now() - t) * 10) / 10, name(x[1]), x[1].length, good ? '' : 'FAUTE']); gl.deleteProgram(p); await wait(0); }
  rows.sort((a, b) => b[0] - a[0]);
  return JSON.stringify({ nombre: list.length, un_par_un_ms: Math.round(performance.now() - t0), milieu_ms: rows[rows.length >> 1][0], les_plus_longs: rows.slice(0, 12) });
`;
// each program of the list, alone, twice (the second time with another mark: new again)
const EACH = (q, k) => `
  const list = await window.cyclo.programs.list('${q}');
  const gl = (window.__lab ||= document.createElement('canvas').getContext('webgl2', { antialias: false, powerPreference: 'high-performance' }));
  for (const e of gl.getSupportedExtensions()) gl.getExtension(e);
  const mark = (s, i) => s.replace('\\n', '\\n#define NONCE_${k}' + i + ' 1\\n'), rows = [];
  for (const [i, [v, f, bind]] of list.entries()) {
    const t = performance.now(), p = gl.createProgram(); let why = '';
    for (const [kind, text] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(kind); gl.shaderSource(s, mark(text, i)); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) why += gl.getShaderInfoLog(s).slice(0, 160); gl.attachShader(p, s); gl.deleteShader(s); }
    for (const [j, n] of bind) gl.bindAttribLocation(p, j, n);
    gl.linkProgram(p); const good = gl.getProgramParameter(p, gl.LINK_STATUS), ms = Math.round(performance.now() - t);
    rows.push([ms, (/#define VARIANT_(\\S+)/.exec(f) || [0, '?'])[1], good ? '' : 'FAUTE ' + why + gl.getProgramInfoLog(p).slice(0, 160)]);
    gl.deleteProgram(p); await wait(0);
  }
  return JSON.stringify(rows);
`;

// How is a shadow map read once translated for Direct3D? (inside an `if`, and with the programs of the application)
const ASK = `
  const gl = document.createElement('canvas').getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
  for (const e of gl.getSupportedExtensions()) gl.getExtension(e);
  const dbg = gl.getExtension('WEBGL_debug_shaders'), out = {};
  const V = '#version 300 es\\nin vec2 p; out vec3 q; void main(){ q = vec3(p, .5); gl_Position = vec4(p, 0., 1.); }';
  const F = (read) => '#version 300 es\\nprecision highp float; precision highp sampler2DShadow; uniform sampler2DShadow a, b; in vec3 q; out vec4 c; void main(){ float s = 1.; if (q.x < .5) { s = ' + read.replaceAll('S', 'a') + '; } else if (q.y > .1) { s = ' + read.replaceAll('S', 'b') + '; } c = vec4(s); }';
  const make = (v, f, bind = []) => {
    const p = gl.createProgram(), S = [];
    for (const [k, x] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(k); gl.shaderSource(s, x); gl.compileShader(s); S.push(s); gl.attachShader(p, s); }
    for (const [j, n] of bind) gl.bindAttribLocation(p, j, n);
    const t = performance.now(); gl.linkProgram(p); const good = gl.getProgramParameter(p, gl.LINK_STATUS);
    return { good, ms: Math.round(performance.now() - t), hlsl: dbg ? dbg.getTranslatedShaderSource(S[1]) : '', log: gl.getProgramInfoLog(p) };
  };
  const count = (h) => ({ SampleCmp: (h.match(/\\.SampleCmp\\(/g) || []).length, SampleCmpLevelZero: (h.match(/\\.SampleCmpLevelZero\\(/g) || []).length });
  for (const [n, read] of [['texture', 'texture(S, q)'], ['textureLod', 'textureLod(S, q, 0.)'], ['textureGrad', 'textureGrad(S, q, vec2(0.), vec2(0.))']]) {
    const r = make(V, F(read)); out[n] = { good: r.good, ...count(r.hlsl), log: r.log.slice(0, 300), extrait: (r.hlsl.match(/[^\\n]*SampleCmp[^\\n]*/g) || []).slice(0, 3) };
  }
  for (const q of ['low', 'medium']) {
    const list = (await window.cyclo.programs.list(q, 0, 1000)).programs; let a = 0, b = 0, n = 0;
    for (const [v, f, bind] of list) { if (!/sampler2DShadow/.test(f)) continue; const r = make(v, f, bind), k = count(r.hlsl); n++; a += k.SampleCmp; b += k.SampleCmpLevelZero; }
    out['programmes ' + q] = { avec_ombres: n, SampleCmp: a, SampleCmpLevelZero: b };
  }
  return JSON.stringify(out, null, 1);
`;
try {
  await open('l1', { quality: 'medium' });
  await run(`await until(() => $('.route-card')); await wait(1500); return 1;`);
  say(await run(ASK, 900000));
} catch (e) {
  say('ARRET ' + (e.stack || e));
}
await close();
process.exit(0);
