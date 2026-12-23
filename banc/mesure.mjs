process.env.CAS ??= '151';
process.env.QUALITE ??= 'high';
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




// ---- the memory of each process, from the start of the loading to 90 s of ride ----
const HOOK = `(() => {
  if (window.__card) return;
  const P = WebGL2RenderingContext.prototype, M = 1048576, all = { tex: 0, rb: 0, buf: 0, most: 0, texMost: 0, made: 0 }, sizes = new Map(), kinds = new WeakMap();
  const BPP = { 0x8058: 4, 0x8C43: 4, 0x8229: 1, 0x822B: 2, 0x881A: 8, 0x8814: 16, 0x822D: 2, 0x822E: 4, 0x822F: 4, 0x8230: 8, 0x8C3A: 4, 0x8D7C: 4, 0x8D70: 16, 0x81A5: 2, 0x81A6: 4, 0x8CAC: 4, 0x88F0: 4, 0x8CAD: 8, 0x8E8C: 1, 0x8E8D: 1, 0x8DBD: 1, 0x8DBB: 0.5, 0x1908: 4, 0x1907: 4, 0x8051: 4, 0x8D62: 2, 0x8056: 2, 0x8059: 4, 0x881B: 8, 0x8C3D: 4, 0x8232: 1, 0x8234: 2, 0x8236: 4, 0x8231: 1, 0x8233: 2, 0x8235: 4 };
  const other = {}, add = (o, k, n) => { if (!o) return; const was = kinds.get(o); if (was) all[was[0]] -= was[1]; kinds.set(o, [k, n]); all[k] += n; if (!was) all.made++; const t = all.tex + all.rb + all.buf; if (t > all.most) all.most = t; if (all.tex > all.texMost) all.texMost = all.tex; };
  const gone = (o) => { const was = o && kinds.get(o); if (was) { all[was[0]] -= was[1]; kinds.delete(o); } };
  const b = (f) => { if (!(f in BPP)) other[f] = (other[f] || 0) + 1; return BPP[f] || 4; };
  const chain = (w, h, d, l, f) => { let n = 0; for (let i = 0; i < l; i++) n += Math.max(1, w >> i) * Math.max(1, h >> i) * d * b(f); return n; };
  const wrap = (k, f) => { const o = P[k]; P[k] = function (...a) { const r = o.apply(this, a); try { f(this, a); } catch (e) { other[k] = String(e); } return r; }; };
  const T = (gl, t) => gl.getParameter(t === gl.TEXTURE_2D ? gl.TEXTURE_BINDING_2D : t === gl.TEXTURE_2D_ARRAY ? gl.TEXTURE_BINDING_2D_ARRAY : t === gl.TEXTURE_3D ? gl.TEXTURE_BINDING_3D : gl.TEXTURE_BINDING_CUBE_MAP);
  wrap('texStorage2D', (gl, [t, l, f, w, h]) => add(T(gl, t), 'tex', chain(w, h, t === gl.TEXTURE_CUBE_MAP ? 6 : 1, l, f)));
  wrap('texStorage3D', (gl, [t, l, f, w, h, d]) => add(T(gl, t), 'tex', chain(w, h, d, l, f)));
  wrap('texImage2D', (gl, a) => { const [t, l, f] = a; if (l) return; const im = a.length > 6 ? null : a[5], w = im ? im.width || im.videoWidth : a[3], h = im ? im.height || im.videoHeight : a[4]; add(T(gl, t), 'tex', w * h * b(f)); });
  wrap('texImage3D', (gl, [t, l, f, w, h, d]) => l || add(T(gl, t), 'tex', w * h * d * b(f)));
  wrap('renderbufferStorage', (gl, [t, f, w, h]) => add(gl.getParameter(gl.RENDERBUFFER_BINDING), 'rb', w * h * b(f)));
  wrap('renderbufferStorageMultisample', (gl, [t, s, f, w, h]) => add(gl.getParameter(gl.RENDERBUFFER_BINDING), 'rb', w * h * b(f) * Math.max(1, s)));
  const B = { 0x8892: 0x8894, 0x8893: 0x8895, 0x8A11: 0x8A28, 0x88EB: 0x88ED, 0x88EC: 0x88EF, 0x8F36: 0x8F36, 0x8F37: 0x8F37, 0x8C8E: 0x8C8F };
  wrap('bufferData', (gl, [t, d, u, o, n]) => add(gl.getParameter(B[t]), 'buf', typeof d === 'number' ? d : n ? n * d.BYTES_PER_ELEMENT : d ? d.byteLength : 0));
  for (const k of ['deleteTexture', 'deleteBuffer', 'deleteRenderbuffer']) wrap(k, (gl, [o]) => gone(o));
  const compiled = []; let prog = 0;
  wrap('linkProgram', () => prog++);
  window.__card = () => ({ tex: Math.round(all.tex / M), rb: Math.round(all.rb / M), buf: Math.round(all.buf / M), most: Math.round(all.most / M), texMost: Math.round(all.texMost / M), objets: all.made, programmes: prog, js: performance.memory ? Math.round(performance.memory.usedJSHeapSize / M) : 0, autres: Object.keys(other).length ? other : undefined });
})()`;
const route = process.env.PARCOURS || 'Plaine', quality = process.env.QUALITE || 'medium', RIDE = +(process.env.DUREE || 90);
const WATCH = `$t0 = Get-Date; while ($true) { $l = Get-CimInstance Win32_Process -Filter "Name='CycloSim3D.exe'" | ForEach-Object { $k = if ($_.CommandLine -match '--type=([a-z-]+)') { $matches[1] } else { 'main' }; "$k,$($_.ProcessId),$([Math]::Round($_.PrivatePageCount/1MB)),$([Math]::Round($_.WorkingSetSize/1MB))" }; $o = Get-CimInstance Win32_OperatingSystem; "$([DateTimeOffset]::Now.ToUnixTimeMilliseconds());$([Math]::Round($o.FreePhysicalMemory/1KB));$([Math]::Round(($o.TotalVirtualMemorySize-$o.FreeVirtualMemory)/1KB));$([Math]::Round($o.TotalVirtualMemorySize/1KB));" + ($l -join ';'); Start-Sleep -Milliseconds 1500 }`;
const cases = (process.env.CAS || 'force,non').split(',');
for (const cas of cases) {
  const packed = cas === 'force' ? 'force' : cas === 'non' ? false : undefined, file = path.join(out, `memoire-${cas}.csv`);
  let watch = null;
  try {
    await open('mem-' + cas, { quality, ...(packed === undefined ? {} : { packed }) }, ['--use-angle=d3d11-warp']);
    await ask('Page.enable', {});
    await ask('Page.addScriptToEvaluateOnNewDocument', { source: HOOK });
    await ask('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1009, deviceScaleFactor: 1, mobile: false });
    await ask('Page.reload', {});
    await wait(4000);
    await run(`await until(() => $('nav button[data-tab=devices]')); await wait(800); $('nav button[data-tab=devices]').click(); await until(() => $('button[data-act=sim]')); $('button[data-act=sim]').click(); await wait(400);
    $('nav button[data-tab=routes]').click(); await until(() => $('.route-card')); await wait(400);
    [...document.querySelectorAll('.route-card')].find((e) => e.textContent.includes('${route}')).querySelector('.ride').click();
    await until(() => $('.setup-prof')); await wait(300); return '';`, 120000);
    watch = spawn('powershell', ['-NoProfile', '-Command', WATCH], { stdio: ['ignore', fs.openSync(file, 'w'), 'ignore'] });
    await wait(4000);
    const t0 = Date.now();
    await run(`window.__marks = []; const t0 = performance.now(); setInterval(() => { const w = window.__cycloWorld, c = window.__card ? window.__card() : {}; window.__marks.push([Math.round((performance.now() - t0) / 100) / 10, c.tex, c.rb, c.buf, c.js, c.programmes, w && w.renderer ? w.renderer.info.render.frame : 0, w && w.renderer && w.renderer.getContext().isContextLost() ? 'PERDU' : '']); }, 2000); $('#go').click(); return '';`);
    await run(`await until(() => window.__cycloWorld && window.__cycloWorld.loaded && !$('.load-screen'), 900000); return '';`, 900000);
    const t1 = Date.now();
    say(`== ${cas} : chargé en ${((t1 - t0) / 1000).toFixed(1)} s ; ` + (await run(`const w = window.__cycloWorld, gl = w.renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); return gl.getParameter(x.UNMASKED_RENDERER_WEBGL).slice(0, 80) + ' ; toile ' + w.canvas.width + ' x ' + w.canvas.height + ' ; ' + JSON.stringify({ ...w.loaded, mesure: undefined }).slice(0, 900)`)));
    say('  carte (Mo, compté par la page) au départ : ' + (await run(`return JSON.stringify(window.__card())`)));
    await wait(RIDE * 1000);
    say('  après ' + RIDE + ' s : ' + (await run(`return JSON.stringify(window.__card()) + ' ; ' + $('#hDist').textContent + ' km ; packer ' + (window.__cycloWorld.packer ? window.__cycloWorld.packer.summary : 'aucun')`)));
    say('  [s, textures, tampons d’image, points, page JS, programmes, images] ' + (await run(`return window.__marks.map((m) => m.join(' ')).join(' | ')`)));
    look('fin-' + cas);
    watch.kill();
    await wait(500);
    const rows = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => /^\d{12,};/.test(l)).map((l) => {
      const [t, free, used, limit, ...ps] = l.split(';'), o = { t: (+t - t0) / 1000, free: +free, used: +used, limit: +limit };
      for (const p of ps) { const [k, , priv, ws] = p.split(','); if (k === 'renderer' && o.renderer && o.renderer[0] > +priv) continue; o[k] = [+priv, +ws]; }
      return o;
    });
    const most = (k) => rows.reduce((m, r) => (r[k] && r[k][0] > m[0] ? [r[k][0], +r.t.toFixed(0)] : m), [0, 0]);
    say(`  processus graphique : le plus ${most('gpu-process').join(' Mo à ')} s ; page : le plus ${most('renderer').join(' Mo à ')} s ; départ de la sortie à ${((t1 - t0) / 1000).toFixed(0)} s`);
    say('  [s, carte, page, mémoire libre, engagée/limite] ' + rows.map((r) => [r.t.toFixed(0), (r['gpu-process'] || ['-'])[0], (r.renderer || ['-'])[0], r.free, r.used + '/' + r.limit].join(' ')).join(' | '));
  } catch (e) {
    say(`ARRET ${cas} ` + (e.stack || e));
    if (watch) watch.kill();
  }
  await close();
}
process.exit(0);
