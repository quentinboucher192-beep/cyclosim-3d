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
const shellOnce = (cmd) => execFileSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8', timeout: 90000 }).trim();
// (the machine is lent by the hour and sometimes stands still for a minute: asked again once then)
const powershell = (cmd) => {
  try {
    return shellOnce(cmd);
  } catch (e) {
    if (e.code !== 'ETIMEDOUT') throw e;
    return shellOnce(cmd);
  }
};

// ---- the page, through the debugging port of Chromium --------------------
let port = 9400, app = null, socket = null, asked = 0;
async function open(name, graphics, args = []) {
  await close();
  if (graphics) {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    fs.writeFileSync(settings, JSON.stringify({ graphics, filmSeen: name !== 'presentation', updates: { auto: false } }));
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

// ---- the tries -------------------------------------------------------------
const tries = {
  async '1. ouverture normale'() {
    await open('normal', { quality: 'low' });
    await run(`await until(() => $('.route-card')); await wait(2500);`);
    seen('normal', 'la fenêtre s’affiche');
    // (the real forecast service; it may have reached its limit for the address of this machine: said, not a fault)
    say('  météo : ' + (await run(`
      try { const w = await window.cyclo.weather.along([[48.86, 2.35], [45.9, 6.12]]), p = w.points; return w.hours.length + ' heures, ' + p.length + ' lieux, vides ' + Object.keys(p[0]).filter((k) => Array.isArray(p[0][k])).map((k) => k + ' ' + p[1][k].filter((v) => v == null).length).join(', ') + ' ; à midi ' + Object.keys(p[0]).filter((k) => Array.isArray(p[0][k])).map((k) => p[0][k][36]).join(' '); }
      catch (e) { return 'pas de réponse : ' + e.message; }`, 40000)));
    ok(await run(`
      await until(() => $('.pw')); $('[data-goal=ftp]').click(); await wait(300); $('#pwGo').click();
      await until(() => $('.fp-cal')); const s = await window.cyclo.settings.get(); $('nav button[data-tab=routes]').click(); await until(() => $('.route-card')); await wait(500);
      return !!s.ftpPlan.custom && document.querySelectorAll('.modal').length === 0;`), 'premier lancement : le plan se crée');
    say('       voix : ' + await run(`
      const all = () => speechSynthesis.getVoices(); await until(() => all().length, 6000).catch(() => {});
      const v = all(); if (!v.length) return 'aucune sur cette machine';
      const said = await new Promise((ok) => { const u = new SpeechSynthesisUtterance('un, deux'); u.voice = v[0]; u.onend = () => ok('parle'); u.onerror = (e) => ok('erreur ' + e.error); speechSynthesis.speak(u); setTimeout(() => ok('sans fin'), 8000); });
      return v.map((x) => x.name + ' (' + x.lang + (x.localService ? ', sur le PC' : ', au loin') + ')').join(' ; ') + ' : ' + said;`));
    say('       son : ' + powershell("$d = @(Get-CimInstance Win32_SoundDevice); if ($d.Count) { ($d | ForEach-Object { $_.Name + ' ' + $_.Status }) -join ' ; ' } else { 'aucune carte son' }; (Get-Service Audiosrv).Status").replace(/\s+/g, ' '));
    // the page of the phone
    const st = await run(`return window.cyclo.phone.start(false);`), u = st.urls[0];
    say('       téléphone : ' + st.urls.map((x) => x.name + ' ' + new URL(x.url).host).join(' ; '));
    if (u) {
      const r = await fetch(u.url), no = await fetch(u.url.slice(0, -3) + 'xyz');
      ok(r.status === 200 && (await r.text()).includes('CycloSim') && no.status === 404, `la page du téléphone répond (${r.status}, mauvais code : ${no.status})`);
    }
    // a second start brings the first one back, and ends
    const two = spawn(exe, [], { stdio: 'ignore' });
    const code = await Promise.race([new Promise((r) => two.on('exit', r)), wait(20000).then(() => 'ouvert')]);
    ok(code !== 'ouvert' && app.gone === null, `un second lancement rend la main (${code})`);
    // the window of the test account opens beside this one, with data of its own
    const twin = spawn(exe, ['--compte-essai', '--remote-debugging-port=9390'], { stdio: 'ignore' });
    let title = '';
    for (let i = 0; i < 60 && !title.includes('compte de test'); i++) {
      await wait(500);
      title = await fetch('http://127.0.0.1:9390/json/list').then((q) => q.json()).then((l) => (l.find((x) => x.type === 'page') || {}).title || '').catch(() => '');
    }
    ok(title.includes('compte de test') && twin.exitCode === null && app.gone === null, `la fenêtre du compte de test s’ouvre à côté (${title})`);
    ok(fs.existsSync(path.join(path.dirname(path.dirname(settings)) + ' - compte de test', 'data')), 'avec ses propres données');
  },
  async '2. une sortie'() {
    const r = JSON.parse(await run(`
      const errors = [], old = console.error;
      console.error = (...a) => { errors.push(a.join(' ').slice(0, 1500)); old(...a); };
      window.addEventListener('error', (e) => errors.push(String(e.message)));
      localStorage.setItem('cyclo:mesure-quand-meme', '1');
      $('nav button[data-tab=devices]').click(); await until(() => $('button[data-act=sim]')); $('button[data-act=sim]').click(); await wait(400);
      $('nav button[data-tab=routes]').click(); await until(() => $('.route-card')); await wait(400);
      [...document.querySelectorAll('.route-card')].find((e) => e.textContent.includes('Plaine')).querySelector('.ride').click();
      await until(() => $('.setup-prof')); await wait(300);
      const t = performance.now(), T = []; let last = t;
      const tick = () => { const n = performance.now(); T.push(n - last); last = n; requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      $('#go').click(); await until(() => window.__cycloWorld && window.__cycloWorld.loaded && !$('.load-screen'), 240000);
      const W = window.__cycloWorld, made = performance.now() - t;
      await wait(1000); const s0 = W.s, n0 = W.renderer.info.programs.length, k = T.length;
      await wait(20000);
      const d = T.slice(k).sort((a, b) => a - b), gl = W.renderer.getContext();
      return JSON.stringify({ avance: Math.round(W.s - s0), programmes: [n0, W.renderer.info.programs.length], chargement_ms: Math.round(made), dont: W.loaded, images: d.length, milieu_ms: Math.round(d[d.length >> 1]), pire_ms: Math.round(d[d.length - 1]), carte: gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL), taille: [W.canvas.width, W.canvas.height], erreurs: errors.slice(0, 8) });
    `, 280000));
    say('       ' + JSON.stringify(r));
    ok(r.avance > 5, `le cycliste avance (${r.avance} m)`);
    ok(r.programmes[1] > 15 && !r.erreurs.length, `les ${r.programmes[1]} programmes 3D fonctionnent avec Direct3D`);
    ok(r.programmes[1] === r.programmes[0], 'tous sont prêts avant le départ');
    seen('sortie', 'la 3D s’affiche');
    // (Windows keeps the programs: the next time is shorter)
    await open('deuxieme', null);
    const again = JSON.parse(await run(`
      await until(() => $('nav button[data-tab=devices]')); $('nav button[data-tab=devices]').click(); await until(() => $('button[data-act=sim]')); $('button[data-act=sim]').click(); await wait(400);
      $('nav button[data-tab=routes]').click(); await until(() => $('.route-card')); await wait(400);
      [...document.querySelectorAll('.route-card')].find((e) => e.textContent.includes('Plaine')).querySelector('.ride').click();
      await until(() => $('.setup-prof')); await wait(300); const t = performance.now();
      $('#go').click(); await until(() => window.__cycloWorld && window.__cycloWorld.loaded && !$('.load-screen'), 240000);
      return JSON.stringify({ chargement_ms: Math.round(performance.now() - t), dont: { ...window.__cycloWorld.loaded, mesure: undefined } });
    `, 280000));
    say('       la fois suivante : ' + JSON.stringify(again));
  },
  async '2 ter. un aperçu'() {
    await open('apercu', null);
    const r = JSON.parse(await run(`
      const errors = [], old = console.error;
      console.error = (...a) => { errors.push(a.join(' ').slice(0, 1500)); old(...a); };
      await until(() => $('.route-card')); await wait(400);
      [...document.querySelectorAll('.route-card')].find((e) => e.textContent.includes('Plaine')).querySelector('.look').click();
      await until(() => window.__cycloWorld && window.__cycloWorld.loaded && !$('.load-screen'), 240000); await wait(1500);
      const W = window.__cycloWorld, strip = $('#pProfile'), b = strip.getBoundingClientRect(), half = W.path.total / 2, t = performance.now();
      const at = { clientX: b.left + b.width / 2, clientY: b.top + b.height / 2, pointerId: 1, bubbles: true };
      strip.setPointerCapture = () => {}; strip.dispatchEvent(new PointerEvent('pointerdown', at)); strip.dispatchEvent(new PointerEvent('pointerup', at));
      await until(() => Math.abs(W.s - half) < 20 && !$('.pv-veil.on'), 60000);
      const there = performance.now() - t; await wait(6000);
      return JSON.stringify({ ecart: Math.round(Math.abs(W.s - half)), change_de_lieu_ms: Math.round(there), erreurs: errors.slice(0, 8) });
    `, 330000));
    say('       ' + JSON.stringify(r));
    ok(r.ecart < 20 && !r.erreurs.length, `un clic sur le profil mène au milieu du parcours (${r.change_de_lieu_ms} ms)`);
    seen('apercu', 'l’aperçu s’affiche');
  },
  async '2 quater. les commandes vocales'() {
    // (the model of this very repository, by the same way: GitHub often refuses it
    // to its own machines, « 503 », which says nothing of the application)
    const zip = new URL('../modeles/vosk-model-small-fr-0.22.zip', import.meta.url), far = /'(https:[^']*vosk[^']*)'/.exec(fs.readFileSync(new URL('../src/main/voice.js', import.meta.url), 'utf8'))[1];
    if (fs.existsSync(zip)) {
      const http = await import('node:http'), server = http.createServer((q, a) => fs.createReadStream(zip).pipe(a));
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      server.unref();
      process.env.CYCLOSIM_VOICE_URL = `http://127.0.0.1:${server.address().port}/modele.zip`;
      const there = await fetch(far, { headers: { range: 'bytes=0-3' } }).then(async (q) => ({ status: q.status, size: +((q.headers.get('content-range') || '').split('/')[1] || 0) }), (e) => ({ status: 0, why: e.message }));
      say('       le modèle en ligne : ' + JSON.stringify(there));
      ok(there.status === 206 ? there.size === fs.statSync(zip).size : there.status === 0 || there.status === 429 || there.status >= 500, 'son adresse est la bonne' + (there.status === 206 ? '' : ' (non vérifiée : GitHub est occupé)'));
    }
    await open('voix', null);
    // (a sentence said by a machine, when there is one beside this file)
    const wav = new URL('./essai-voix.wav', import.meta.url), said = fs.existsSync(wav) ? fs.readFileSync(wav).subarray(44).toString('base64') : '';
    const r = JSON.parse(await run(`
      await until(() => $('.route-card')); const V = window.cyclo.voice, heard = [], t = performance.now();
      const before = await V.status(); await V.download(); const got = performance.now() - t;
      V.onHeard((m) => heard.push(m)); const u = performance.now(); await V.start(['pause', 'vue drone'], ['cyclone', 'cycliste']); const ready = performance.now() - u;
      const b = Uint8Array.from(atob('${said}'), (c) => c.charCodeAt(0)), x = new Uint8Array(32000 + b.length - (b.length % 2) + 64000); x.set(b.subarray(0, b.length - (b.length % 2)), 32000);
      for (let i = 0; i + 3200 <= x.length; i += 3200) { V.sound(x.slice(i, i + 3200).buffer); await wait(20); }
      await wait(1500); const after = await V.status(); await V.stop();
      return JSON.stringify({ before, telecharge_ms: Math.round(got), pret_ms: Math.round(ready), heard, ecoute: after.listening });
    `, 200000));
    say('       ' + JSON.stringify(r));
    ok(r.before.works && r.ecoute, `la reconnaissance vocale s’ouvre (${r.pret_ms} ms) et écoute`);
    if (said) ok(r.heard.some((m) => m.command === 'vue drone'), '« Cyclo, vue drone » est compris');
  },
  async '2 bis. les programmes qui occupent le processeur'() {
    await close(); // (the ride would leave nothing to the others)
    const busy = spawn('powershell', ['-NoProfile', '-Command', '$t = Get-Date; while (((Get-Date) - $t).TotalSeconds -lt 40) { $x = [math]::Sqrt(3) }'], { stdio: 'ignore' });
    await wait(3000);
    const { createRequire } = await import('node:module'), require = createRequire(import.meta.url), Module = require('node:module'), load = Module._load;
    Module._load = function (name, ...a) {
      return name === 'electron' ? { app: { getAppMetrics: () => [] } } : load.call(this, name, ...a);
    };
    const greedy = require('../src/main/greedy.js'), r = await greedy.ask(), list = r.programmes;
    Module._load = load;
    busy.kill();
    say(`       en ${r.ms} ms (${r.voie}) : ${JSON.stringify(list)} ; petit calcul : ${greedy.speed()} ms`);
    ok(list.some((p) => /powershell/i.test(p.nom) && p.part > 1), 'Windows donne leurs noms');
    // (the kernel, « System », holds next to nothing of its own)
    ok(list.length && list.every((p) => p.mo > 0 || /^system$/i.test(p.nom)), 'et leur mémoire');
  },
  async '2 ter. une montre que seul l’Explorateur connaît'() {
    // (a folder made like one: « Ce PC » is replaced, all the rest is the same)
    const space = path.join(out, 'faux-pc'), drop = path.join(space, 'Forerunner 745', 'Internal Storage', 'GARMIN', 'NewFiles');
    fs.mkdirSync(drop, { recursive: true });
    fs.mkdirSync(path.join(space, 'Téléphone', 'DCIM'), { recursive: true });
    process.env.CW_SPACE = space;
    const { createRequire } = await import('node:module'), watch = createRequire(import.meta.url)('../src/main/watch.js');
    const t = Date.now(), list = await watch.find();
    say(`       en ${Date.now() - t} ms : ${JSON.stringify(list)}`);
    ok(list.length === 1 && list[0].name === 'Forerunner 745', 'elle est trouvée, pas le téléphone');
    await watch.put(list[0].root, 'essai.fit', new Uint8Array(3000).fill(7));
    const got = fs.readdirSync(drop);
    ok(got.length === 1 && /^essai-.*\.fit$/.test(got[0]) && fs.statSync(path.join(drop, got[0])).size === 3000, 'le parcours y est copié : ' + got);
    fs.rmSync(path.join(space, 'Forerunner 745'), { recursive: true });
    ok(await watch.put(list[0].root, 'essai.fit', new Uint8Array(3000)).then(() => false, (e) => /plus branchée/.test(e.message)), 'débranchée : le dit');
    delete process.env.CW_SPACE;
    const real = Date.now(), none = await watch.find();
    ok(Array.isArray(none) && !none.length, `rien de branché : aucune montre (${Date.now() - real} ms)`);
  },
  async '3. sans la carte graphique'() {
    await open('sans-carte', { quality: 'low', softwareGL: true });
    await run(`await until(() => $('.modal h2')); await wait(1500);`);
    seen('sans-carte', 'la fenêtre s’affiche');
    ok(await run(`return $('.modal h2').textContent.includes('Voyez-vous');`), 'la question est posée');
    await run(`$('.modal button[data-v="1"]').click(); await wait(1500);`);
    ok(JSON.parse(fs.readFileSync(settings, 'utf8')).graphics.softwareOk, 'la réponse est gardée');
  },
  async 'les films des chargements'() {
    // (each one read from the installed package, as during a loading)
    await open('film', { quality: 'low' });
    const films = [...fs.readFileSync(new URL('../src/renderer/js/ui/films.js', import.meta.url), 'utf8').matchAll(/video: '([a-z]+\.mp4)', frames: (\d+), again: ([\d.]+), music: .*?\/([a-z]+\.ogg)'/g)].map((m) => ({ video: m[1], passe: m[2] / 24, reprise: +m[3], musique: m[4] }));
    ok(films.length > 1, `films de la bibliothèque : ${films.map((f) => f.video).join(' ')}`);
    await run(`await until(() => $('.route-card')); await wait(2000); return '';`);
    for (const f of films) {
      const r = JSON.parse(await run(`
      const info = await navigator.mediaCapabilities.decodingInfo({ type: 'media-source', video: { contentType: 'video/mp4; codecs="avc1.640029"', width: 1920, height: 1080, bitrate: 1e7, framerate: 24 } });
      // two passes end to end, as the loading screen lays them, and the seam between them
      const bytes = await window.cyclo.film('${f.video}'), F = ${f.passe}, ms = new MediaSource(), v = Object.assign(document.createElement('video'), { muted: true, src: URL.createObjectURL(ms) }); document.body.append(v);
      await new Promise((r) => ms.addEventListener('sourceopen', r, { once: true })); const sb = ms.addSourceBuffer('video/mp4; codecs="avc1.640029"');
      for (let n = 0; n < 2; n++) { sb.timestampOffset = n * F; sb.appendBuffer(bytes); await new Promise((r) => sb.addEventListener('updateend', r, { once: true })); }
      v.play().catch(() => {}); await until(() => v.error || v.currentTime > 1.5); const t = v.currentTime, e = v.error && v.error.message;
      v.currentTime = F - 1; await until(() => v.error || (!v.seeking && v.currentTime > F - 0.8)); const a0 = v.currentTime, p0 = performance.now(); await wait(1800); const pas = v.currentTime - a0, vrai = (performance.now() - p0) / 1000, q = v.getVideoPlaybackQuality();
      const a = { octets: bytes.length, t, e, large: v.videoWidth, haut: v.videoHeight, trous: v.buffered.length - 1, debut: v.buffered.start(0), couture: [pas, vrai], images: q.totalVideoFrames, perdues: q.droppedVideoFrames, puce: info.powerEfficient }; v.remove();
      return JSON.stringify(a);
    `, 60000));
      say(`       ${f.video} ` + JSON.stringify(r));
      ok(!r.e && r.t > 1.5 && r.large === 1920 && r.haut === 1080 && r.debut < 0.05, 'il se lit depuis le paquet installé, dès la première image');
      ok(!r.trous && Math.abs(r.couture[0] - r.couture[1]) < 0.15, 'il recommence sans couture');
      const m = JSON.parse(await run(`
      const { default: b } = await import(new URL('${f.musique}.js', location.href).href), s = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
      return JSON.stringify({ duree: s.duration, voies: s.numberOfChannels });
    `, 30000));
      ok(m.duree > f.reprise + 2 * f.passe - 0.02 && m.voies === 2, `sa musique se lit : ${m.duree.toFixed(2)} s`);
    }
  },
  async 'le film d’un chargement, dans un processus à part'() {
    // (asked for as the loading screen does: without a graphics chip, this machine would show no film)
    await open('film-a-part', { quality: 'low' });
    const theirs = () => +powershell("@(Get-CimInstance Win32_Process -Filter \"Name='CycloSim3D.exe'\" | Where-Object { $_.CommandLine -like '*--film=*' }).Count");
    const show = `const F = window.cyclo.loadFilm; let film = null; F.onNews((m) => { if (m.what === 'seen') film = m.film; }); const t = performance.now();
      const how = await F.open({ title: 'Essai du film', film: 'lacet', k: 0.3, text: 'La page est occupée', music: true, sound: true, volume: 50, out: '' }), ms = Math.round(performance.now() - t);`;
    // (it says « late » or « no » when the machine is too slow: the page then shows the film itself. Asked for twice at most)
    const first = JSON.parse(await run(`await until(() => $('.route-card')); await wait(2000); ${show}
      await until(() => film || how !== 'up', 30000).catch(() => {}); if (!film) { F.close(); await wait(3000); } return JSON.stringify({ how, ms, film });`, 60000));
    if (!first.film) say(`       pas là du premier coup : ${JSON.stringify(first)}`);
    const r = JSON.parse(await run(`${first.film ? `const F = window.cyclo.loadFilm, how = '${first.how}', ms = ${first.ms}; let film = null; F.onNews((m) => { if (m.what === 'seen') film = m.film; });` : show}
      await until(() => film, 30000); await wait(2000); const a = film; for (let i = 0; i < 4; i++) { const p = performance.now(); while (performance.now() - p < 1000); }
      await wait(2500); const b = film; let suite = null; if (b.images - a.images <= 80) { await wait(5000); suite = film; }
      return JSON.stringify({ how, ms, avant: a, apres: b, suite, clavier: document.hasFocus() });`, 90000));
    // (suite: five seconds later, when it did not go on: did the film stand still, or only its news come late?)
    say('       ' + JSON.stringify(r));
    ok(r.how === 'up', `sa fenêtre est là en ${r.ms} ms`);
    // (its news may come late, seen twice: the film itself is judged, by the count it gives in the end. 24 pictures a second, and no stop)
    const fin = r.suite || r.apres, vues = fin.images - r.avant.images, temps = fin.duree_s - r.avant.duree_s;
    if (r.suite && vues > 80) say('       (ses nouvelles sont arrivées en retard)');
    ok(vues > 80 && vues > temps * 20 && fin.arret_ms < 500, `la page occupée 4 s : le film avance (${vues} images en ${temps.toFixed(1)} s, plus long arrêt ${fin.arret_ms} ms)`);
    ok(theirs() >= 1, 'un processus à lui');
    seen('film-a-part', 'le film et sa carte');
    // from the front to the back, which of the two windows comes first; again after the page's was put away
    const order = powershell(`Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class Z { [DllImport("user32.dll")] static extern IntPtr GetTopWindow(IntPtr h); [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c); [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); public static string First(uint a, uint b) { for (IntPtr h = GetTopWindow(IntPtr.Zero); h != IntPtr.Zero; h = GetWindow(h, 2)) { uint p; GetWindowThreadProcessId(h, out p); if (!IsWindowVisible(h)) continue; if (p == a) return "film"; if (p == b) return "page"; } return "rien"; } }'
$f = (Get-CimInstance Win32_Process -Filter "Name='CycloSim3D.exe'" | Where-Object { $_.CommandLine -like '*--film=*' -and $_.CommandLine -notlike '*--type=*' } | Select-Object -First 1).ProcessId
$h = (Get-Process -Id ${app.p.pid}).MainWindowHandle
$a = [Z]::First($f, ${app.p.pid}); [void][Z]::ShowWindow($h, 6); Start-Sleep -Milliseconds 1500; $b = [Z]::First($f, 0); [void][Z]::ShowWindow($h, 9); Start-Sleep -Milliseconds 3000; "$a $b $([Z]::First($f, ${app.p.pid}))"`);
    ok(order === 'film rien film', `il est devant la page, part avec elle quand on la réduit, et revient devant (${order})`);
    await run(`window.cyclo.loadFilm.close();`);
    await wait(4000);
    ok(theirs() === 0, 'le chargement fini, il se ferme');
    seen('film-fini', 'la page est là, dessous');
    const again = await run(`${show} return how;`, 40000);
    powershell(`Stop-Process -Id ${app.p.pid} -Force`);
    await wait(4000);
    ok(again === 'up' && theirs() === 0, 'application arrêtée net : il s’arrête avec elle');
  },
  async 'la présentation à la première ouverture'() {
    await open('presentation', { quality: 'low' });
    const r = JSON.parse(await run(`
      await until(() => $('.intro button.primary')); const calme = matchMedia('(prefers-reduced-motion: reduce)').matches; await wait(400); if (calme) $('.in-see').click();
      await until(() => $('.intro.has-film .load-film')); await until(() => $('.load-film').currentTime > 2.5);
      const v = $('.load-film'), a = { calme, t: v.currentTime, images: v.getVideoPlaybackQuality().totalVideoFrames, perdues: v.getVideoPlaybackQuality().droppedVideoFrames, texte: $('.intro p').textContent.length, musique: !!(window.__cycloFilm && window.__cycloFilm.live) };
      $('.intro button.primary').click(); await until(() => !$('.intro')); a.vue = (await window.cyclo.settings.get()).filmSeen; a.libre = !document.getElementById('shell').inert; return JSON.stringify(a);
    `, 90000));
    say('       ' + JSON.stringify(r));
    ok(r.images > 20 && r.texte > 50 && r.musique, 'le film, sa musique et le texte sont là');
    ok(r.vue === true && r.libre, 'on entre, et elle ne revient pas');
  },
  async 'écran spectateur'() {
    await open('ecran', { quality: 'low' });
    await run(`await until(() => $('.route-card')); await wait(2500);`);
    const s = JSON.parse(await run(`return JSON.stringify(await window.cyclo.ecran.state());`));
    const real = powershell(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Screen]::AllScreens.Count`);
    ok(s.displays.length === +real, `écrans vus : ${s.displays.length}, Windows en a ${real}`);
    ok(s.displays[0].width > 0 && s.displays[0].own, `écran : ${s.displays[0].name}, ${s.displays[0].width} × ${s.displays[0].height}, ${s.displays[0].scale} %`);
    ok(s.twin === false, 'un seul écran : « Dupliquer » n’est pas annoncé');
    // the call itself: at least one output, as many as screens here
    const paths = powershell(`Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class D { [DllImport("user32.dll")] public static extern int GetDisplayConfigBufferSizes(uint f, out uint p, out uint m); }'; $p = 0; $m = 0; $r = [D]::GetDisplayConfigBufferSizes(2, [ref]$p, [ref]$m); "$r $p"`);
    ok(/^0 [1-9]/.test(paths), `sorties actives lues par Windows (code, nombre) : ${paths}`);
    ok(!/screens /.test(fs.readFileSync(path.join(out, 'ecran.log'), 'utf8')), 'l’appel de Windows marche aussi depuis l’application');
    const shown = JSON.parse(await run(`const s = await window.cyclo.ecran.state(); return JSON.stringify(await window.cyclo.ecran.show(s.displays[0].id, { beside: true }));`));
    ok(!!shown.show, 'la fenêtre de l’écran spectateur s’ouvre');
    await wait(2500);
    seen('ecran-spectateur', 'écran spectateur');
    const left = JSON.parse(await run(`return JSON.stringify(await window.cyclo.ecran.hide());`));
    ok(!left.show, 'elle se ferme');
  },
  async '4. fermée sans avoir répondu'() {
    await open('sans-reponse', { quality: 'low', softwareGL: true });
    await run(`await until(() => $('.modal h2'));`);
    await open('retour', null);
    await run(`await until(() => $('.route-card')); await wait(1500);`);
    ok(!JSON.parse(fs.readFileSync(settings, 'utf8')).graphics.softwareGL, 'le lancement suivant revient à la carte graphique');
    seen('retour', 'la fenêtre s’affiche');
  },
};
for (const [name, go] of Object.entries(tries)) {
  say('\n' + name);
  try {
    await go();
  } catch (e) {
    ok(false, e.message.slice(0, 900));
  }
}
await close();
say(bad ? `\n${bad} échec(s) : la version ne doit pas être publiée.` : '\nTout va bien.');
process.exit(bad ? 1 : 0);
