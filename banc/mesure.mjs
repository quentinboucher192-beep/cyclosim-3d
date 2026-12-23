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




// ---- flat values: what the rule of the corner costs ---------------------------
// Each program with flat values, new to every cache, in a picture with today's
// rule and in one with the other: written, then drawn once, then drawn a lot.
import zlib from 'node:zlib';
const LISTS = {};
for (const q of ['low', 'medium']) LISTS[q] = JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(`assets/programs/${q}.br`)).toString()).programs.filter(([, f]) => /\bflat (varying|in)\b/.test(f));
const CORNER = (q, first, only) => `
  const list = ${JSON.stringify(LISTS[q])}, total = list.length;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const gl = cv.getContext('webgl2', { alpha: true, depth: true, stencil: false, antialias: false, powerPreference: 'high-performance' });
  for (const e of ['EXT_color_buffer_float', 'WEBGL_clip_cull_distance', 'OES_texture_float_linear', 'EXT_color_buffer_half_float', 'EXT_clip_control', 'EXT_texture_filter_anisotropic', 'KHR_parallel_shader_compile']) gl.getExtension(e);
  const pv = gl.getExtension('WEBGL_provoking_vertex'), info = gl.getExtension('WEBGL_debug_renderer_info');
  const out = { carte: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL), extension: !!pv, total, lignes: [] };
  if (${first} && pv) pv.provokingVertexWEBGL(pv.FIRST_VERTEX_CONVENTION_WEBGL);
  if (${first} && !pv) return JSON.stringify(out);
  const px = new Uint8Array(4), rest = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const tex = {};
  const texture = (type) => {
    if (tex[type]) return tex[type];
    const t = gl.createTexture(), arr = type === gl.SAMPLER_2D_ARRAY || type === gl.SAMPLER_2D_ARRAY_SHADOW, cube = type === gl.SAMPLER_CUBE || type === gl.SAMPLER_CUBE_SHADOW, sh = type === gl.SAMPLER_2D_SHADOW || type === gl.SAMPLER_2D_ARRAY_SHADOW || type === gl.SAMPLER_CUBE_SHADOW, at = arr ? gl.TEXTURE_2D_ARRAY : cube ? gl.TEXTURE_CUBE_MAP : type === gl.SAMPLER_3D ? gl.TEXTURE_3D : gl.TEXTURE_2D;
    gl.bindTexture(at, t);
    const f = sh ? [gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
    if (arr || at === gl.TEXTURE_3D) gl.texStorage3D(at, 1, f[0], 1, 1, 1); else gl.texStorage2D(at, 1, f[0], 1, 1);
    gl.texParameteri(at, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(at, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    if (sh) gl.texParameteri(at, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    return (tex[type] = [at, t]);
  };
  const SAMPLERS = new Set([gl.SAMPLER_2D, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_CUBE, gl.SAMPLER_3D, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY_SHADOW, gl.SAMPLER_CUBE_SHADOW]);
  const mark = (s, i) => s.replace('\\n', '\\n#define NONCE_${first ? 'F' : 'L'}' + i + ' 1\\n');
  const n = 30000, many = 12;
  for (const [i, [v, f, bind]] of list.entries()) {
    if (!/\\bflat (varying|in)\\b/.test(f)) continue;
    const name = (/#define SHADER_NAME (\\S+)/.exec(f) || [0, ''])[1] || (/vRoof/.test(f) ? 'toit' : /vShop/.test(f) ? 'vitrine' : /vWal\\b/.test(f) ? 'mur' : /vMatA/.test(f) ? 'velo' : /vStone/.test(f) ? 'rocher' : '?');
    if (${JSON.stringify(only)}.length && !${JSON.stringify(only)}.includes(name)) continue;
    const row = { nom: name + (/#define DOUBLE_SIDED/.test(f) ? ' (deux faces)' : '') };
    let t = performance.now();
    const p = gl.createProgram();
    for (const [kind, text] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(kind); gl.shaderSource(s, mark(text, i)); gl.compileShader(s); gl.attachShader(p, s); gl.deleteShader(s); }
    for (const [j, a] of bind) gl.bindAttribLocation(p, j, a);
    gl.linkProgram(p);
    const good = gl.getProgramParameter(p, gl.LINK_STATUS);
    row.ecrit = Math.round(performance.now() - t);
    if (!good) { row.faute = gl.getProgramInfoLog(p).slice(0, 120); out.lignes.push(row); continue; }
    gl.useProgram(p);
    let unit = 0;
    for (let k = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; k >= 0; k--) {
      const u = gl.getActiveUniform(p, k);
      if (!SAMPLERS.has(u.type)) continue;
      const units = Array.from({ length: u.size }, () => unit++), [at, x] = texture(u.type);
      for (const q of units) { gl.activeTexture(gl.TEXTURE0 + q); gl.bindTexture(at, x); }
      gl.uniform1iv(gl.getUniformLocation(p, u.name), units);
    }
    gl.enable(gl.DEPTH_TEST);
    rest();
    const time = (k, times = 1) => { const t = performance.now(); for (let j = 0; j < times; j++) gl.drawArrays(gl.TRIANGLES, 0, k); rest(); return performance.now() - t; };
    row.premier = +time(3).toFixed(1);
    row.second = +time(3).toFixed(1);
    time(3 * n);
    const l = []; for (let k = 0; k < 5; k++) l.push(time(3 * n, many)); l.sort((a, b) => a - b);
    row.par_million = +((l[2] / many / n) * 1e6).toFixed(1); // (ms for a million triangles that cover no pixel)
    const s = []; for (let k = 0; k < 5; k++) s.push(time(3, 400)); s.sort((a, b) => a - b);
    row.par_dessin_us = +((s[2] / 400) * 1000).toFixed(1);
    row.erreur = gl.getError() || undefined;
    gl.useProgram(null); gl.deleteProgram(p);
    out.lignes.push(row);
    await wait(0);
  }
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return JSON.stringify(out);
`;
const table = (r) => {
  say(`  carte ${r.carte} ; extension ${r.extension} ; ${r.total} programmes dans la liste`);
  for (const l of r.lignes) say('   ' + JSON.stringify(l));
};
try {
  await open('coin', { quality: 'medium' }, ['--use-angle=d3d11-warp', '--disable-gpu-shader-disk-cache']);
  await run(`await until(() => $('.route-card')); await wait(1500); return 1;`);
  for (const turn of [1, 2]) for (const first of turn === 1 ? [false, true] : [true, false]) {
    say(`tour ${turn} : ${first ? 'avec la ligne (premier coin)' : 'comme aujourd’hui (dernier coin)'}`);
    table(JSON.parse(await run(CORNER('medium', first, []).replaceAll('NONCE_', 'NONCE_' + turn), 1200000)));
  }
} catch (e) {
  say('ARRET ' + (e.stack || e));
}
await close();
process.exit(0);
