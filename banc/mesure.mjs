process.env.Q ??= 'high';
process.env.ROUTE ??= '0';
process.env.PLACES ??= '6';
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

const BODY = "// The raw scenery with and without the depth of the ground first, point by point. (W: the world; places: how many)\nconst SAMPLES = 0;\nconst raw = async (W, places, say) => {\n  const R = W.renderer, gl = R.getContext(), P = W.pipe.scene, w = P.width, h = P.height;\n  const update = W.update.bind(W), render = W.render.bind(W), setState = W.setState.bind(W), snap = W.snap.bind(W);\n  W.update = W.render = W.setState = W.snap = () => {}; // (the page has a loop of its own)\n  const out = { card: '', size: w + 'x' + h, reversed: R.capabilities.reversedDepthBuffer, views: [] };\n  const dbg = gl.getExtension('WEBGL_debug_renderer_info'); out.card = gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER);\n  const RT = P.constructor.name === 'WebGLRenderTarget' || P.isWebGLRenderTarget ? P.constructor : null, DT = P.depthTexture.constructor;\n  const depthTexture = new DT(w, h, 1015), rt = new RT(w, h, { type: 1016, samples: SAMPLES, depthTexture, minFilter: 1003, magFilter: 1003, generateMipmaps: false });\n  let mat = null; const first = () => { const l = []; W.terrain.group.traverse((o) => { if (o.material && o.material.name === 'depth first') { l.push(o); mat = o.material; } }); return l; };\n  const un = (v) => { const e = (v >> 10) & 31, m = v & 1023, s = v & 32768 ? -1 : 1; return s * (e ? (e === 31 ? 65504 : 2 ** (e - 15) * (1 + m / 1024)) : 2 ** -14 * (m / 1024)); };\n  // the same depth worked out in other orders of the sums, on purpose: rounded otherwise (a graphics card that would not round the two programs alike)\n  const others = {};\n  const twist = (l) => { if (!others.a) { const m = l[0].material; for (const [k, at] of [['a', '(projectionMatrix * modelViewMatrix) * vec4(position, 1.0)'], ['b', 'projectionMatrix * (viewMatrix * (modelMatrix * vec4(position, 1.0)))']]) { const c = m.clone(); c.name = 'depth first'; c.vertexShader = 'void main(){ gl_Position = ' + at + '; }'; others[k] = c; } } return others; };\n  const auto = R.shadowMap.autoUpdate, bg = W.scene.background, clear = R.autoClear;\n  const draw = (cam, goes) => {\n    R.shadowMap.autoUpdate = false;\n    R.setRenderTarget(rt);\n    goes.forEach((l, k) => { cam.layers.mask = l.reduce((x, y) => x | (1 << y), 0); R.autoClear = !k; W.scene.background = k ? null : bg; R.render(W.scene, cam); });\n    R.autoClear = clear; W.scene.background = bg; R.shadowMap.autoUpdate = auto;\n    const a = new Uint16Array(w * h * 4); R.readRenderTargetPixels(rt, 0, 0, w, h, a); R.setRenderTarget(null);\n    return a;\n  };\n  const differ = (A, B) => { let n = 0, much = 0, most = 0, al = 0, alm = 0; for (let i = 0; i < w * h; i++) { let e = 0; const g = A[i * 4 + 3], q = B[i * 4 + 3]; if (g !== q) { al++; alm = Math.max(alm, Math.abs(un(g) - un(q))); } for (let c = 0; c < 3; c++) { const a = A[i * 4 + c], b = B[i * 4 + c]; if (a !== b) e = Math.max(e, Math.abs(Math.sqrt(Math.max(0, un(a))) - Math.sqrt(Math.max(0, un(b)))), 1e-6); } if (e) { n++; if (e > 0.03) much++; most = Math.max(most, e); } } return [n, much, +most.toFixed(3), al, +alm.toFixed(3)]; };\n  const len = W.path.length || W.path.route.length || 3000;\n  const shipped = (first(), [mat.polygonOffsetFactor, mat.polygonOffsetUnits]);\n  out.shipped = shipped; out.relief = [1e9, -1e9];\n  for (let v = 0; v < places; v++) {\n    const s = len * (0.06 + (0.88 * v) / places);\n    setState(s, 8, 85, 220); snap(); update(0.05, { sync: true });\n    for (let i = 0; i < 25; i++) { update(0.02, { sync: true }); if (i % 5 === 4) await new Promise((r) => setTimeout(r, 30)); }\n    render();\n    const p = W.rider.position, H = (x, z) => W.field.height(x, z), land = W.two.land;\n    out.relief = [Math.min(out.relief[0], Math.round(p.y)), Math.max(out.relief[1], Math.round(p.y))];\n    // the way the slope goes there, 25 m around; a low eye beside the road, looking across it: the ground at a grazing angle\n    const f = [Math.sin(W.rider.rotation.y), Math.cos(W.rider.rotation.y)], side = v % 2 ? 1 : -1, eyes = [['ride', null]];\n    for (const [name, away, up, ahead, aside, look] of [['low', 12, 0.45, 70, 25, 0.6], ['across', 20, 0.9, 8, -60, 1.5]]) {\n      const c = land.clone(), x = p.x - f[1] * away * side, z = p.z + f[0] * away * side, X = x + f[0] * ahead - f[1] * aside * side, Z = z + f[1] * ahead + f[0] * aside * side;\n      c.position.set(x, H(x, z) + up, z); c.up.set(0, 1, 0); c.lookAt(X, H(X, Z) + look, Z); c.updateMatrixWorld(true); eyes.push([name, c]);\n    }\n    // (the steepest of the ground 40 m around the eye, %)\n    const slope = (c) => { let m = 0; const q = c.position; for (let a = 0; a < 6.28; a += 0.4) for (const d of [5, 15, 40]) m = Math.max(m, Math.abs(H(q.x + Math.cos(a) * (d + 4), q.z + Math.sin(a) * (d + 4)) - H(q.x + Math.cos(a) * d, q.z + Math.sin(a) * d)) / 4); return Math.round(m * 100); };\n    for (const [name, c] of eyes) {\n      const cam = c || land, two = [[2, 1], [0]];\n      W.terrain.lod(cam);\n      const l = first().filter((o) => o.visible), show = (on) => l.forEach((o) => (o.visible = on)), at = (a, b) => { mat.polygonOffsetFactor = a; mat.polygonOffsetUnits = b; };\n      show(false); draw(cam, two); const A = draw(cam, two), row = { at: Math.round(W.s), y: Math.round(p.y), eye: name, slope: slope(cam),  tiles: l.length, again: differ(A, draw(cam, two)) };\n      show(true);\n      for (const [k, a, b] of [['shipped', ...shipped], ['quarter', shipped[0] / 4, shipped[1] / 4], ['none', 0, 0], ['wrong', -shipped[0], -shipped[1]]]) { at(a, b); draw(cam, two); row[k] = differ(A, draw(cam, two)); }\n      at(...shipped);\n      const T = twist(l), own = mat;\n      for (const k of ['a', 'b']) for (const [f, u] of [[0, 0], [0.1, 8], [0.1, 512], [0.25, 512], [0.5, 512], [1, 512], [2, 512]]) { const m = T[k], n = f + '/' + u; m.polygonOffsetFactor = f; m.polygonOffsetUnits = u; l.forEach((o) => (o.material = m)); draw(cam, two); row['other ' + k + ' ' + n] = differ(A, draw(cam, two)); }\n      l.forEach((o) => (o.material = own)); mat = own;\n      // (how much of the picture is ground: its points when it alone is hidden)\n      const g = []; W.terrain.group.traverse((o) => { if (o.isMesh && o.renderOrder === 2 && o.visible) g.push(o); }); show(false); const ms = g.map((o) => o.layers.mask); g.forEach((o) => (o.layers.mask = 0)); row.ground = differ(A, draw(cam, two))[0]; g.forEach((o, i) => (o.layers.mask = ms[i])); show(true);\n      row.err = gl.getError();\n      out.views.push(row); say && say(JSON.stringify(row));\n    }\n  }\n  const S = {}; for (const k of Object.keys(out.views[0]).filter((k) => Array.isArray(out.views[0][k]))) S[k] = [out.views.reduce((a, r) => a + r[k][0], 0), out.views.reduce((a, r) => a + r[k][1], 0), Math.max(...out.views.map((r) => r[k][2])), out.views.reduce((a, r) => a + r[k][3], 0), Math.max(...out.views.map((r) => r[k][4]))];\n  out.total = S; out.ground = out.views.reduce((a, r) => a + r.ground, 0); out.points = out.views.length * w * h;\n  delete W.update; delete W.render; delete W.setState; delete W.snap; rt.dispose(); depthTexture.dispose();\n  return out;\n};\n".replace('SAMPLES = 0', 'SAMPLES = ' + (process.env.SAMPLES || 0));
const Q = process.env.Q || 'high', N = +(process.env.ROUTE || 0), PLACES = +(process.env.PLACES || 5);
try {
  await open('premier-' + Q + N, { quality: Q }, ['--use-angle=d3d11-warp']);
  await run(`await until(() => $('nav button[data-tab=routes]')); await wait(1000); $('nav button[data-tab=routes]').click(); await until(() => $('.route-card .look')); await wait(800); const L = document.querySelectorAll('.route-card .look'), b = L[Math.min(${N}, L.length - 1)]; window.__n = L.length + ' ' + b.closest('.route-card').textContent.slice(0, 60); window.__t0 = performance.now(); b.click(); return 1`);
  say(await run(`while (performance.now() - window.__t0 < 1200000) { const W = window.__cycloWorld; if (W && W.loaded && !$('.load-screen')) break; await wait(200); }
    return 'prêt en ' + Math.round((performance.now() - window.__t0) / 1000) + ' s ; ' + window.__n`, 1300000));
  await run(`window.__say = []; ${BODY}
    raw(window.__cycloWorld, ${PLACES}, (s) => window.__say.push(s)).then((r) => (window.__out = r), (e) => (window.__out = { arret: String(e.stack || e) })); return 1`);
  const end = Date.now() + 1300000;
  for (let n = 0; Date.now() < end; ) {
    await wait(3000);
    let r; try { r = JSON.parse(await run('return JSON.stringify([window.__say.slice(' + n + '), window.__out || null])', 240000)); } catch (e) { say('(' + e.message + ')'); continue; }
    for (const s of r[0]) say(s); n += r[0].length;
    if (r[1]) { delete r[1].views; say(JSON.stringify(r[1])); break; }
  }
  look('fin-' + Q + N);
  const log = fs.readFileSync(path.join(out, 'premier-' + Q + N + '.log'), 'utf8').split('\n').filter((l) => /error|lost|D3D|HLSL/i.test(l)).slice(-12);
  say(log.map((l) => '   ' + l.slice(0, 260)).join('\n'));
} catch (e) { say('ARRET ' + (e.stack || e)); try { look('arret'); } catch { /* none */ } }
await close(); process.exit(0);
