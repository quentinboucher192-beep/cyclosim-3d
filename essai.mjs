// Ouvre l'appli installée avec plusieurs réglages 3D et note ce qui se passe.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const V = process.env.VERSION || fs.readFileSync('version.txt', 'utf8').trim();
const out = path.resolve('out');
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [];
const say = (...a) => { const s = a.join(' '); console.log(s); lines.push(s); fs.writeFileSync(path.join(out, 'resume.txt'), lines.join('\n') + '\n'); };
const ps = (cmd) => { try { return execFileSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8', timeout: 60000 }).trim(); } catch (e) { return 'ERR ' + String(e.message).slice(0, 300); } };

let exe = process.env.EXE;
if (!exe) {
  const url = `https://github.com/${process.env.GITHUB_REPOSITORY}/releases/download/v${V}/CycloSim-3D-Setup-${V}.exe`;
  const r = await fetch(url);
  fs.writeFileSync('setup.exe', Buffer.from(await r.arrayBuffer()));
  say('installateur', V, fs.statSync('setup.exe').size);
  execFileSync(path.resolve('setup.exe'), ['/S'], { timeout: 240000 });
  exe = ps(`(Get-ChildItem "$env:LOCALAPPDATA\\Programs" -Recurse -Filter CycloSim3D.exe | Select-Object -First 1).FullName`);
}
say('exe', exe);
say('carte', ps('(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name + " " + $_.DriverVersion }) -join ", "'));
const data = path.join(process.env.APPDATA, 'CycloSim 3D');

async function cdp(port, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const t = l.find((x) => x.type === 'page');
      if (t) return t.webSocketDebuggerUrl;
    } catch {}
    await wait(300);
  }
  return null;
}
async function ask(url, jobs, ms = 40000) {
  const ws = new WebSocket(url), res = [];
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('ws')); });
  let id = 0;
  for (const [method, params] of jobs) {
    const n = ++id;
    ws.send(JSON.stringify({ id: n, method, params }));
    res.push(await new Promise((ok) => {
      const t = setTimeout(() => ok({ late: true }), ms);
      const on = (e) => { const d = JSON.parse(e.data); if (d.id === n) { clearTimeout(t); ws.removeEventListener('message', on); ok(d.result || d.error); } };
      ws.addEventListener('message', on);
    }));
  }
  ws.close();
  return res;
}
const PROBE = `(async () => {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const t0 = performance.now();
  const gl = c.getContext('webgl2');
  const o = { title: document.title, vis: document.visibilityState, tabs: document.querySelectorAll('nav button, .nav button').length, text: document.body.innerText.slice(0, 80) };
  if (!gl) return JSON.stringify({ ...o, webgl: false });
  const e = gl.getExtension('WEBGL_debug_renderer_info');
  o.webgl = e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  gl.clearColor(1, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  const p = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p);
  o.pixel = [...p]; o.ms = Math.round(performance.now() - t0);
  o.ext = ['EXT_color_buffer_float', 'EXT_clip_control', 'KHR_parallel_shader_compile'].filter((x) => gl.getExtension(x));
  return JSON.stringify(o);
})()`;

let port = 9400;
async function essai(name, soft, args = [], secs = 30) {
  ps('Get-Process CycloSim3D -ErrorAction SilentlyContinue | Stop-Process -Force');
  await wait(2500);
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  fs.mkdirSync(path.join(data, 'data'), { recursive: true });
  fs.writeFileSync(path.join(data, 'data', 'settings.json'), JSON.stringify({ graphics: { quality: 'medium', camera: 'chase', softwareGL: soft, fps: true }, updates: { auto: false } }));
  port++;
  const t0 = Date.now(), log = fs.openSync(path.join(out, name + '.log'), 'w');
  const p = spawn(exe, [`--remote-debugging-port=${port}`, '--enable-logging=stderr', ...args], { stdio: ['ignore', log, log] });
  let gone = null;
  p.on('exit', (code, sig) => (gone = { code, sig, after: ((Date.now() - t0) / 1000).toFixed(1) }));
  p.on('error', (e) => say('  erreur', e.message));
  say(`\n== ${name}  softwareGL=${soft}  ${args.join(' ')}`);
  const url = await cdp(port, secs * 1000);
  say('  page', url ? 'oui' : 'NON', ((Date.now() - t0) / 1000).toFixed(1) + ' s');
  if (url && !gone) {
    await wait(5000);
    try {
      const [r, shot] = await ask(url, [['Runtime.evaluate', { expression: PROBE, awaitPromise: true, returnByValue: true }], ['Page.captureScreenshot', { format: 'jpeg', quality: 60 }]]);
      say('  sonde', r?.result?.value || JSON.stringify(r));
      if (shot?.data) fs.writeFileSync(path.join(out, name + '-page.jpg'), Buffer.from(shot.data, 'base64'));
      else say('  capture de la page:', JSON.stringify(shot));
    } catch (e) { say('  sonde: erreur', e.message); }
  }
  say('  fenetre', ps(`Get-Process CycloSim3D -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) handle=$($_.MainWindowHandle) '$($_.MainWindowTitle)' repond=$($_.Responding) cpu=$([math]::Round($_.CPU,1)) Mo=$([math]::Round($_.WorkingSet64/1MB))" }`).replace(/\r?\n/g, '\n          '));
  ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${path.join(out, name + '-ecran.jpg')}',[System.Drawing.Imaging.ImageFormat]::Jpeg)`);
  say('  fin', gone ? `ARRETE code=${gone.code} signal=${gone.sig} apres ${gone.after} s` : 'toujours ouvert');
  fs.closeSync(log);
}

const list = fs.existsSync('essais.json') ? JSON.parse(fs.readFileSync('essais.json', 'utf8')) : [];
for (const [name, soft, args, secs] of list) {
  try { await essai(name, soft, args, secs); } catch (e) { say('  ERREUR', e.stack); }
}
ps('Get-Process CycloSim3D -ErrorAction SilentlyContinue | Stop-Process -Force');
process.exit(0);
