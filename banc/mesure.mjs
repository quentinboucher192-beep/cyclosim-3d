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
    gl.activeTexture(gl.TEXTURE0 + 15);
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

const PAGE = "\nimport * as THREE from 'three';\nimport { api } from '../src/renderer/js/api.js';\nimport { CLASSICS } from '../src/renderer/js/route/classics.js';\nimport { Route } from '../src/renderer/js/route/route.js';\nimport { RidePath } from '../src/renderer/js/route/ridepath.js';\nimport { imagerySource, loadGeoData, routeTiles } from '../src/renderer/js/world/geodata.js';\nimport { preloadGround } from '../src/renderer/js/world/ground.js';\nimport { preloadTrees } from '../src/renderer/js/world/trees3d.js';\nimport { preloadRider } from '../src/renderer/js/world/rider.js';\nimport { World } from '../src/renderer/js/world/world.js';\nconst R = 6371000, D = Math.PI / 180;\nconst metres = (a, b) => Math.hypot((a[1] - b[1]) * D * Math.cos(a[0] * D), (a[0] - b[0]) * D) * R;\nlet W = null, gl = null, pv = null, g2 = null;\nconst wait = (ms) => new Promise((r) => setTimeout(r, ms));\nwindow.enter = async (quality, id, km, half, w, h) => {\n  let s = 0, last = null;\n  const points = CLASSICS.find((c) => c.id === id).points().filter((p) => {\n    if (last) s += metres(last, p);\n    last = p;\n    return Math.abs(s - km * 1000) < half * 1000;\n  });\n  const route = new Route({ id: 'coin', name: 'coin', points });\n  const list = routeTiles(route, { imagery: true, source: imagerySource(route, {}), hd: false }), st = await api.tiles.download('coin', list);\n  if (st.failed > list.length / 20) throw new Error(st.failed + ' tiles missing out of ' + list.length);\n  const geo = await loadGeoData(route, { settings: {} });\n  await preloadTrees(); await preloadGround(quality); await preloadRider(quality);\n  const box = document.body.appendChild(document.createElement('div'));\n  box.style.cssText = `width:${w}px;height:${h}px`;\n  const t = performance.now();\n  W = window.W = new World(box, new RidePath(route, { start: 0, end: route.length, mode: 'once', laps: 1 }), { quality, geo, colors: {}, cameraMode: 'chase', wait: true });\n  await W.prepare();\n  gl = W.renderer.getContext();\n  pv = gl.getExtension('WEBGL_provoking_vertex');\n  const c = document.createElement('canvas');\n  c.width = W.canvas.width; c.height = W.canvas.height;\n  g2 = c.getContext('2d', { willReadFrequently: true });\n  const names = {};\n  W.scene.traverse((o) => { if (o.isMesh) for (const k of ['aWal', 'aRoof', 'aStone', 'aInfo']) if (o.geometry.attributes[k]) names[k] = (names[k] || 0) + 1; });\n  return { extension: !!pv, longueur: route.length, pret_en_ms: Math.round(performance.now() - t), carte: [c.width, c.height], formes: names, erreur: gl.getError() };\n};\nconst px = new Uint8Array(4);\n// the same picture, from nothing, with this rule\nconst draw = (first) => {\n  pv.provokingVertexWEBGL(first ? pv.FIRST_VERTEX_CONVENTION_WEBGL : pv.LAST_VERTEX_CONVENTION_WEBGL);\n  const T = W.pipe.temporal;\n  T.n = 7; T.fresh = true; W.two.fresh = true; W._dt = null; W.two.go = 0;\n  const t = performance.now();\n  W.render();\n  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);\n  return performance.now() - t;\n};\nconst take = () => { g2.drawImage(W.canvas, 0, 0); return g2.getImageData(0, 0, g2.canvas.width, g2.canvas.height).data; };\nconst differ = (a, b) => { let n = 0, most = 0; for (let i = 0; i < a.length; i += 4) { const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); if (d) n++; if (d > most) most = d; } return [n, most]; };\nwindow.walls = () => {\n  // the fronts closest to the road, each seen from 9 to 16 m in front of it\n  const out = [], v = new THREE.Vector3(), n = new THREE.Vector3(), p = W.path.sample(W.s, {});\n  W.scene.updateMatrixWorld();\n  W.scene.traverse((o) => {\n    if (!o.isMesh || !o.geometry.attributes.aWal) return;\n    const P = o.geometry.attributes.position, N = o.geometry.attributes.normal;\n    for (let i = 0; i + 2 < P.count; i += 3) {\n      n.fromBufferAttribute(N, i);\n      if (Math.abs(n.y) > 0.05) continue;\n      const a = v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).clone(), b = v.fromBufferAttribute(P, i + 1).applyMatrix4(o.matrixWorld).clone(), c = v.fromBufferAttribute(P, i + 2).applyMatrix4(o.matrixWorld).clone();\n      const size = b.clone().sub(a).cross(c.clone().sub(a)).length() / 2;\n      if (size < 14) continue;\n      const m = a.add(b).add(c).multiplyScalar(1 / 3), far = Math.hypot(m.x - p.x, m.z - p.z);\n      if (far > 160) continue;\n      out.push({ far, m: m.toArray(), n: n.toArray() });\n    }\n  });\n  out.sort((a, b) => a.far - b.far);\n  const kept = [];\n  for (const x of out) if (kept.every((y) => Math.hypot(x.m[0] - y.m[0], x.m[2] - y.m[2]) > 12)) kept.push(x);\n  return kept.slice(0, 40);\n};\nwindow.place = (view) => {\n  if (view.s !== undefined) {\n    W.setState(view.s, 8, 85, 220);\n    W.snap();\n    W.setCameraMode(view.cam || 'chase');\n    for (let i = 0; i < 6; i++) W.update(0.02, { sync: true });\n  } else {\n    const [x, y, z] = view.m, [nx, , nz] = view.n, c = W.camera, d = view.d || 13;\n    c.position.set(x + nx * d + nz * 3, 0, z + nz * d - nx * 3);\n    c.position.y = Math.max(W.field.height(c.position.x, c.position.z) + 1.8, y - 2);\n    c.lookAt(x, y, z);\n    c.updateMatrixWorld();\n  }\n};\nwindow.compare = async (view, name) => {\n  place(view);\n  W.time = 100;\n  draw(false); await wait(0); draw(false); // (what is still to be sent goes with these)\n  const ms = { last: [], first: [] }, pics = [];\n  for (const first of [false, true, false, true, true, false]) { ms[first ? 'first' : 'last'].push(draw(first)); pics.push([first, take()]); await wait(0); }\n  const L = pics.filter((p) => !p[0]).map((p) => p[1]), F = pics.filter((p) => p[0]).map((p) => p[1]), mid = (a) => Math.round([...a].sort((x, y) => x - y)[1]);\n  draw(true);\n  const png = W.canvas.toDataURL('image/jpeg', 0.9), i = W.renderer.info.render;\n  return { nom: name, points: L[0].length / 4, meme_regle: [differ(L[0], L[1]), differ(L[0], L[2]), differ(F[0], F[1]), differ(F[0], F[2])], une_regle_contre_l_autre: [differ(L[0], F[0]), differ(L[1], F[1]), differ(L[2], F[2])], ms_dernier: mid(ms.last), ms_premier: mid(ms.first), triangles: i.triangles, dessins: i.calls, erreur: gl.getError(), png };\n};\n";
const MAIN = "\nimport { app, BrowserWindow, ipcMain } from 'electron';\nimport { build } from 'esbuild';\nimport fs from 'node:fs';\nimport path from 'node:path';\nimport { createRequire } from 'node:module';\nimport { fileURLToPath, pathToFileURL } from 'node:url';\nconst root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, 'essai');\nconst say = (s) => fs.appendFileSync(path.join(out, 'resume.txt'), s + '\\n');\nconst work = path.join(app.getPath('temp'), 'banc-coin');\napp.setPath('userData', work);\nconst tiles = createRequire(import.meta.url)('../src/main/tiles.js');\nasync function main() {\n  const js = path.join(work, 'page.js'), html = path.join(work, 'page.html');\n  fs.mkdirSync(work, { recursive: true });\n  await build({ entryPoints: [path.join(root, 'banc/coin-page.js')], bundle: true, format: 'iife', target: 'chrome120', outfile: js, loader: { '.glb': 'binary' }, external: ['./functions.js'], logLevel: 'error' });\n  fs.writeFileSync(html, `<!doctype html><meta charset=\"utf-8\"><base href=\"${pathToFileURL(root)}/\"><title>coin</title><body><script src=\"${pathToFileURL(js)}\"></script>`);\n  const answer = (name, f) => ipcMain.handle(name, (_e, ...a) => f(...a));\n  answer('tiles:download', (id, list) => tiles.download(String(id), list, () => {}));\n  answer('tiles:read', (list) => tiles.read(list));\n  answer('tiles:has', (list) => tiles.has(list));\n  const win = new BrowserWindow({ width: 1300, height: 800, show: false, webPreferences: { preload: path.join(root, 'src/main/preload.js'), backgroundThrottling: false } });\n  win.webContents.on('console-message', (e) => e.level === 'error' && say('  page : ' + e.message.slice(0, 400)));\n  await win.loadFile(html);\n  const call = (code) => win.webContents.executeJavaScript(code);\n  for (const [n, code] of JSON.parse(fs.readFileSync(path.join(root, 'banc/coin-tables.json'), 'utf8'))) {\n    say(n);\n    const r = JSON.parse(await call(code));\n    say(`  carte ${r.carte} ; extension ${r.extension}`);\n    for (const l of r.lignes) say('   ' + JSON.stringify(l));\n  }\n  say('paysage : ' + JSON.stringify(await call(\"enter('medium', 'alpe', 1.2, 1.2, 1280, 720)\")));\n  const views = [];\n  for (const s of [120, 420, 900, 1500]) views.push(['route-' + s, { s }]);\n  let k = 0;\n  const show = async (name, view) => {\n    const r = await call(`compare(${JSON.stringify(view)}, ${JSON.stringify(name)})`);\n    fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from(r.png.split(',')[1], 'base64'));\n    delete r.png;\n    say(JSON.stringify(r));\n  };\n  for (const [name, view] of views) {\n    await show(name, view);\n    const w = await call('walls()');\n    say(`   ${w.length} murs de plus de 14 m2 par ici`);\n    for (const x of w.slice(0, 3)) await show('mur-' + ++k, { ...x, d: 8 + 3 * (k % 3) });\n  }\n}\napp.whenReady().then(main).then(() => app.exit(0), (e) => {\n  say('ARRET ' + (e.stack || e));\n  app.exit(1);\n});\n";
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

import { spawnSync } from 'node:child_process';
const TABLES = [];
for (const turn of [1, 2]) for (const first of turn === 1 ? [false, true] : [true, false])
  TABLES.push([`tour ${turn} : ${first ? 'avec la ligne (premier coin)' : 'comme aujourd’hui (dernier coin)'}`, `(async () => { const wait = (ms) => new Promise((r) => setTimeout(r, ms)); ${CORNER('medium', first, []).replaceAll('NONCE_', 'NONCE_' + turn)} })()`]);
fs.writeFileSync('banc/coin-tables.json', JSON.stringify(TABLES));
fs.writeFileSync('banc/coin-page.js', PAGE);
fs.writeFileSync('banc/coin-main.mjs', MAIN);
spawnSync(process.execPath, ['node_modules/electron/install.js'], { stdio: 'inherit' }); // (npm no longer brings it)
const bin = fs.readFileSync('node_modules/electron/path.txt', 'utf8').trim();
const r = spawnSync(path.resolve('node_modules/electron/dist', bin), ['banc/coin-main.mjs', '--use-angle=d3d11-warp'], { encoding: 'utf8', timeout: 1500000 });
say('fin : ' + r.status + ' ' + (r.stderr || '').split('\n').filter((l) => /error/i.test(l)).slice(0, 6).join(' | ').slice(0, 900));
// ---- the application itself, as anyone starts it
try {
  await open('depart', { quality: 'medium' }, ['--use-angle=d3d11-warp']);
  await run(HOOK + '; window.__bad = []; addEventListener("error", (e) => window.__bad.push(String(e.message))); const E = console.error; console.error = (...a) => { window.__bad.push(a.map(String).join(" ").slice(0, 300)); E(...a); }; return 1;');
  await wait(9000); // (the programs in advance begin)
  const ride = await run(`const ROUTE = 'Plaine';` + RIDE, 900000);
  say('depart : ' + ride);
  await wait(6000);
  say('depart : ' + await run(`const W = window.__cycloWorld, gl = W.renderer.getContext(), e = gl.getExtension('WEBGL_provoking_vertex'); return JSON.stringify({ extension: !!e, regle: e && gl.getParameter(e.PROVOKING_VERTEX_WEBGL) === e.FIRST_VERTEX_CONVENTION_WEBGL ? 'premier' : 'dernier', erreur: gl.getError(), images: W.renderer.info.render.frame, fautes: window.__bad });`));
  seen('depart', 'la sortie');
} catch (e) {
  say('ARRET ' + (e.stack || e));
}
await close();
process.exit(0);
