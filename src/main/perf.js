// "Performances logicielles": the recordings of the renderer on the disk (the
// last 20), what the computer is, and how busy it is during a ride. Nothing is
// ever sent anywhere: the rider saves a file and does what they want with it.
const { app, screen, powerMonitor } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const store = require('./store');
const screens = require('./perfdays');
const greedy = require('./greedy');
const priority = require('./priority');

// exact figures of the memory of the page (rounded to 10 MB otherwise)
app.commandLine.appendSwitch('enable-precise-memory-info');

const KEEP = 20; // sessions
const EVENTS = 400; // slowdowns with their details in one session
const NOTES = 200; // freezes and errors outside the rides
const WAITING = 8e6; // figures kept in memory while the disk refuses them (characters)

let win = null;
const writing = new Map(); // id -> the session being recorded: { last write, size (bytes), waiting (text) }
let boot = 0, showing = ''; // (sortie or replay, while it is recorded)

const dir = () => {
  const d = path.join(store.root(), 'perf');
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const checked = (id) => {
  if (!/^p[a-z0-9]{1,20}$/.test(String(id))) throw new Error('Identifiant invalide');
  return id;
};
const file = (id, ext) => path.join(dir(), checked(id) + ext);
async function writeJson(f, data) {
  try {
    await fsp.writeFile(f + '.tmp', JSON.stringify(data));
    await fsp.rename(f + '.tmp', f);
  } catch (e) {
    // (a full disk: the half that was written takes the last bytes)
    await fsp.rm(f + '.tmp', { force: true }).catch(() => {});
    throw e;
  }
}

// ---------------------------------------------------------- recordings ---
// While it runs, a session is a journal (one line for each write). At its end,
// or at the next start of the application after a crash, the journal becomes
// one file and its summary.
async function start(id, meta) {
  const ecran = display(), r = { last: null, size: 0, waiting: '' };
  writing.set(checked(id), r);
  sample(true);
  greedy.reset();
  setTimeout(() => more(id, { vitesse: greedy.speed(), priorite: win && !win.isDestroyed() ? priority.level(win) : '' }), 12000).unref();
  showing = String((meta && meta.genre) || '');
  r.last = put(id, r, { debut: { ...meta, version: app.getVersion(), ecran, batterie: onBattery() } });
  // (a disk that refuses now may accept later)
  await r.last.catch((e) => console.warn('perf', e));
  return { hz: ecran.hz };
}

// One more line in the journal. What the disk refuses (full, or the file held
// by an antivirus) goes with the next line; a line cut in the middle is taken
// away, it would spoil the following one.
async function put(id, r, data) {
  const text = (r.waiting += JSON.stringify(data) + '\n'), f = file(id, '.jsonl');
  try {
    await fsp.appendFile(f, text);
    r.size += Buffer.byteLength(text);
    r.waiting = '';
  } catch (e) {
    await fsp.truncate(f, r.size).catch(() => {});
    // (hours of it: only the first line stays, it says what the session is)
    if (text.length > WAITING) r.waiting = r.size ? '' : text.slice(0, text.indexOf('\n') + 1);
    throw e;
  }
}

function append(id, pack) {
  const r = writing.get(id);
  if (!r) return false;
  r.last = r.last.catch(() => {}).then(() => put(id, r, pack));
  return r.last.then(() => true);
}

// (from here, not from the page)
const more = (id, pack) => Promise.resolve(append(id, pack)).catch((e) => console.warn('perf', e));

async function finish(id, pack) {
  const r = writing.get(id);
  if (!r) return false;
  await r.last.catch(() => {});
  // (over, whatever the disk says: it is seen in the list, at worst « interrompue »)
  writing.delete(id);
  if (!writing.size) sample(false);
  const f = file(id, '.jsonl');
  try {
    fs.appendFileSync(f, r.waiting + JSON.stringify(pack) + '\n'); // (at once: the application may be closing)
  } catch (e) {
    await fsp.truncate(f, r.size).catch(() => {});
    throw e;
  }
  await compile(id);
  await prune();
  return true;
}

// (asked at the end of the ride and by the tab: once is enough)
const making = new Map();
function compile(id) {
  if (!making.has(id)) making.set(id, compileOne(id).finally(() => making.delete(id)));
  return making.get(id);
}

async function compileOne(id) {
  const f = file(id, '.jsonl');
  const doc = { lignes: [], ralentis: [], releves: [] };
  const programs = [];
  let bilan = null, image = null, ended = false, speed = 0, rank = '', mute = '';
  for (const line of (await fsp.readFile(f, 'utf8')).split('\n')) {
    let o;
    try {
      o = line && JSON.parse(line);
    } catch {
      continue; // (the line that was being written when it stopped)
    }
    if (!o) continue;
    if (o.debut) doc.meta = o.debut;
    if (o.lignes) doc.lignes = doc.lignes.concat(o.lignes);
    if (o.ralentis) doc.ralentis = doc.ralentis.concat(o.ralentis);
    if (o.releves) doc.releves = doc.releves.concat(o.releves);
    if (o.bilan) bilan = o.bilan;
    if (o.image) image = o.image;
    if (o.gourmands) programs.push(o.gourmands);
    if (o.sans_noms) mute = o.sans_noms;
    if (o.vitesse) speed = o.vitesse;
    if (o.priorite) rank = o.priorite;
    if (o.fin) ended = true;
  }
  if (!doc.meta || !bilan || bilan.actif < 5) {
    // stopped before the first figures: nothing to show
    await fsp.rm(f, { force: true });
    return;
  }
  if (doc.ralentis.length > EVENTS) {
    bilan.non_detailles = (bilan.non_detailles || 0) + doc.ralentis.length - EVENTS;
    doc.ralentis = doc.ralentis.sort((a, b) => b.perdu - a.perdu).slice(0, EVENTS);
  }
  doc.ralentis.sort((a, b) => a.t - b.t);
  const meta = { ...doc.meta, image, interrompue: !ended, bilan, occupation: { ...occupation(doc.releves, programs, speed), priorite: rank, ...(mute && !programs.length ? { sans_noms: mute } : {}) } }; // (image: the size of the pictures)
  doc.meta = meta;
  await writeJson(file(id, '.json'), doc);
  await writeJson(file(id, '.meta.json'), meta);
  await fsp.rm(f, { force: true });
}

// How busy the processor was, and with what: { processeur, autres (%), gourmands:
// [{ nom, part, mo }], calcul_ms: see greedy.speed() }. (columns 1 and 15: RELEVES,
// in the renderer's recorder.js)
function occupation(rows, programs, speed) {
  const mean = (k) => {
    const v = rows.map((r) => r[k]).filter((x) => x > 0).sort((a, b) => a - b);
    return v.length ? Math.round(v[v.length >> 1]) : 0;
  };
  const by = new Map();
  for (const list of programs) {
    for (const p of list) {
      const s = by.get(p.nom) || { nom: p.nom, part: 0, mo: 0 };
      s.part += p.part / programs.length;
      s.mo = Math.max(s.mo, p.mo || 0);
      by.set(p.nom, s);
    }
  }
  return { processeur: mean(1), autres: mean(15), calcul_ms: speed, gourmands: [...by.values()].map((p) => ({ ...p, part: Math.round(p.part * 10) / 10 })).sort((a, b) => b.part - a.part).slice(0, 16) };
}

const ids = async (ext) => (await fsp.readdir(dir())).filter((n) => /^p[a-z0-9]+\./.test(n) && n.slice(n.indexOf('.')) === ext).map((n) => n.slice(0, n.indexOf('.')));

async function prune() {
  const all = (await ids('.meta.json')).sort((a, b) => parseInt(b.slice(1), 36) - parseInt(a.slice(1), 36));
  for (const id of all.slice(KEEP)) await remove(id);
}

async function list() {
  // journals without an end: the ride was cut short
  for (const id of await ids('.jsonl')) {
    if (writing.has(id)) continue;
    try {
      await compile(id);
    } catch (e) {
      console.warn('perf', e);
    }
  }
  await prune().catch((e) => console.warn('perf', e));
  const out = [];
  for (const id of await ids('.meta.json')) {
    try {
      out.push(JSON.parse(await fsp.readFile(file(id, '.meta.json'), 'utf8')));
    } catch {
      /* damaged: left out */
    }
  }
  return out.sort((a, b) => String(b.debut).localeCompare(String(a.debut)));
}

const get = async (id) => JSON.parse(await fsp.readFile(file(id, '.json'), 'utf8'));

async function remove(id) {
  writing.delete(id);
  if (!writing.size) sample(false);
  for (const ext of ['.jsonl', '.json', '.meta.json']) await fsp.rm(file(id, ext), { force: true });
  return true;
}

// -------------------------------------------- freezes and errors --------
// Outside the rides: { gels: [...], erreurs: [...] }, the last ones.
const notesFile = () => path.join(dir(), 'journal.json');
let notes = null, noting = Promise.resolve();
async function journal() {
  if (!notes) {
    try {
      notes = JSON.parse(await fsp.readFile(notesFile(), 'utf8'));
    } catch {
      notes = {};
    }
    notes = { gels: notes.gels || [], erreurs: notes.erreurs || [], ouverture_ms: notes.ouverture_ms || 0 };
  }
  return notes;
}
function note(pack) {
  // (a position in the code only means something with its version)
  for (const x of [...(pack.gels || []), ...(pack.erreurs || [])]) x.version = app.getVersion();
  noting = noting
    .then(async () => {
      const n = await journal();
      n.gels = n.gels.concat(pack.gels || []).slice(-NOTES);
      for (const e of pack.erreurs || []) {
        const old = n.erreurs.find((x) => x.texte === e.texte && x.ou === e.ou && x.version === e.version);
        if (old) {
          old.n += e.n || 1;
          old.quand = e.quand;
        } else n.erreurs.push(e);
      }
      n.erreurs = n.erreurs.slice(-NOTES);
      if (boot) n.ouverture_ms = boot;
      await writeJson(notesFile(), n);
    })
    .catch((e) => console.warn('perf', e));
  return noting.then(() => true);
}
async function clearJournal() {
  await noting;
  notes = { gels: [], erreurs: [], ouverture_ms: boot };
  await fsp.rm(notesFile(), { force: true });
  return true;
}
const watched = () => (store.getSettings()?.perf || {}).watch !== false;
// (as it is, long enough: the names are taken out of it when the report is made,
// see clean.js, which knows these two lengths)
const error = (source, texte, ou = '') => watched() && note({ erreurs: [{ quand: new Date().toISOString(), source, ecran: writing.size ? showing : '', texte: String(texte).slice(0, 1500), ou: String(ou).slice(0, 300), n: 1 }] });

// ------------------------------------------- how busy the computer is ---
const STEP = 50; // the clock of the main process is looked at every 50 ms…
const LATE = 40; // …and a delay of more than this is noted
let clock = null, last = 0, worst = 0;
let blocks = []; // { at, ms, canal }
let slowCalls = []; // the requests that kept the main process busy
let cpus = null, limit = 100;
let held = { mo: 0, at: Date.now() }; // the memory of the graphics process, last time
let asleep = 0, sleeps = []; // the computer sleeps since…; { at, ms }

// The computer is awake again: told by the system, or seen by the clock below
// (a sleep can be given up without a word).
function awake() {
  if (!asleep) return;
  sleeps = sleeps.concat({ at: asleep, ms: Date.now() - asleep }).slice(-10);
  asleep = 0;
  last = performance.now(); // (it was not a delay)
}

function sample(on) {
  if (on && !clock) {
    last = performance.now();
    cpus = os.cpus();
    app.getAppMetrics(); // (its percentages count from the previous call)
    clock = setInterval(() => {
      // (a sleep that was not announced: a clock is never that late otherwise)
      const gone = performance.now() - last;
      if (!asleep && gone > 30000) asleep = Date.now() - gone;
      if (asleep && Date.now() - asleep > 10000) awake();
      const t = performance.now(), late = asleep ? 0 : t - last - STEP;
      last = t;
      if (late > worst) worst = late;
      if (late > LATE) {
        const at = Date.now() - late, call = slowCalls.filter((c) => c.at + c.ms > at - 20).sort((a, b) => b.ms - a.ms)[0];
        blocks.push({ at, ms: Math.round(late), canal: call ? call.canal : '' });
        if (blocks.length > 50) blocks.shift();
      }
      slowCalls = slowCalls.filter((c) => c.at > Date.now() - 3000);
    }, STEP);
  } else if (!on && clock) {
    clearInterval(clock);
    clock = null;
    blocks = [];
  }
}

// Answers a request of the renderer, noting the time it holds the main process.
function timed(canal, fn, args) {
  const at = Date.now(), t = performance.now();
  let answer;
  try {
    return (answer = fn(...args));
  } finally {
    const ms = performance.now() - t, whole = screens.busy(canal, ms);
    if (clock && ms > 25) slowCalls.push({ at, ms, canal });
    // (…and how long until its answer is ready)
    const over = () => whole(performance.now() - t);
    if (whole && answer && typeof answer.then === 'function') answer.then(over, over);
    else if (whole) whole(ms);
  }
}

// Read every 5 seconds during a ride.
function pulse() {
  const now = os.cpus();
  let idle = 0, total = 0;
  now.forEach((c, i) => {
    const old = cpus && cpus[i] ? cpus[i].times : null;
    for (const k of Object.keys(c.times)) {
      const v = c.times[k] - (old ? old[k] : 0);
      total += v;
      if (k === 'idle') idle += v;
    }
  });
  cpus = now;
  const proc = { principal: { cpu: 0, mo: 0 }, page: { cpu: 0, mo: 0 }, graphique: { cpu: 0, mo: 0 }, services: { cpu: 0, mo: 0 } };
  for (const m of app.getAppMetrics()) {
    const p = proc[{ Browser: 'principal', Tab: 'page', GPU: 'graphique' }[m.type] || 'services'];
    p.cpu += Math.round(m.cpu.percentCPUUsage * 10) / 10;
    p.mo += Math.round(m.memory.workingSetSize / 1024);
  }
  held = { mo: proc.graphique.mo, at: Date.now() };
  const charge = total > 0 ? Math.round((1 - idle / total) * 100) : 0;
  const ours = Object.values(proc).reduce((s, p) => s + p.cpu, 0);
  const out = {
    blocages: blocks,
    veilles: asleep ? sleeps.concat({ at: asleep, ms: Date.now() - asleep }) : sleeps,
    retard_ms: Math.round(worst),
    charge, // of the whole computer…
    autres: Math.max(0, Math.round(charge - ours)), // …and the part of the other programs (%)
    libre_mo: Math.round(os.freemem() / 1048576),
    proc,
    batterie: onBattery(),
    limite: limit, // Chromium's guess: it falls as soon as the processor is busy, whatever its speed
  };
  blocks = [];
  sleeps = [];
  worst = 0;
  if (writing.size) greedy.reading(out.autres, (answer) => [...writing.keys()].forEach((id) => more(id, answer)));
  return out;
}

// The same outside the rides, when the watch of the screens asks for it.
const look = () => ({ ...pulse(), coeurs: os.cpus().length, hz: display().hz, appels: screens.taken() });

function onBattery() {
  try {
    return powerMonitor.isOnBatteryPower();
  } catch {
    return false;
  }
}

// ------------------------------------------------- what the computer is ---
let cards = null, rendu = '';
async function machine() {
  if (!cards) {
    const ask = (level) => Promise.race([app.getGPUInfo(level), new Promise((r) => setTimeout(r, 6000))]).catch(() => null);
    const g = (await ask('complete')) || (await ask('basic'));
    rendu = String((g && g.auxAttributes && g.auxAttributes.glRenderer) || '');
    cards = ((g && g.gpuDevice) || []).filter((d) => d.vendorId).map((d) => ({ vendeur: d.vendorId, modele: d.deviceId, active: !!d.active, pilote: d.driverVersion || '' }));
  }
  const c = os.cpus();
  let feat = {};
  try {
    feat = app.getGPUFeatureStatus();
  } catch {
    /* not ready */
  }
  let thermique = '';
  try {
    thermique = powerMonitor.getCurrentThermalState ? powerMonitor.getCurrentThermalState() : '';
  } catch {
    /* macOS only */
  }
  const d = display();
  return {
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    systeme: `${typeof os.version === 'function' ? os.version() : os.type()} (${os.release()})`,
    plateforme: process.platform,
    processeur: { modele: ((c[0] && c[0].model) || '').replace(/\s+/g, ' ').trim(), coeurs: c.length, mhz: (c[0] && c[0].speed) || 0 },
    memoire_go: Math.round((os.totalmem() / 2 ** 30) * 10) / 10,
    cartes: cards,
    rendu,
    webgl: feat.webgl || '',
    composition: feat.gpu_compositing || '',
    ecran: d,
    ecrans: screen.getAllDisplays().length,
    batterie: onBattery(),
    limite: limit,
    thermique,
  };
}

function display() {
  const b = win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
  return { largeur: Math.round(b.size.width * b.scaleFactor), hauteur: Math.round(b.size.height * b.scaleFactor), echelle: b.scaleFactor, hz: Math.round(b.displayFrequency || 0) };
}

// What keeps the computer busy right now: asked by the rider, in the tab.
// (null: this system does not say)
async function programs() {
  if (process.platform !== 'win32') return null;
  const times = () => os.cpus().reduce((s, c) => ({ idle: s.idle + c.times.idle, all: s.all + Object.values(c.times).reduce((a, b) => a + b, 0) }), { idle: 0, all: 0 });
  const a = times(), r = await greedy.ask(), b = times();
  return { ...r, charge: b.all > a.all ? Math.round((1 - (b.idle - a.idle) / (b.all - a.all)) * 100) : 0, libre_mo: Math.round(os.freemem() / 1048576), memoire_mo: Math.round(os.totalmem() / 1048576), le: new Date().toISOString() };
}

// Names of this computer: only used to take them out of the texts.
function words() {
  let user = '';
  try {
    user = os.userInfo().username;
  } catch {
    /* unknown */
  }
  return [user, os.hostname(), path.basename(os.homedir())].filter(Boolean);
}

// The code of this version around some positions, "app.js:12345" (characters) or
// "app.js:1:12345" (line and column). The file is minified: without this, the
// one who reads the report would have to build the same version again.
async function code(places) {
  const text = await fsp.readFile(path.join(__dirname, '../../dist/renderer/app.js'), 'utf8'), lines = [0], extraits = {};
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) lines.push(i + 1);
  const names = await functionNames(), noms = {};
  for (const p of places.slice(0, 400)) {
    const m = /^app\.js:(\d+)(?::(\d+))?$/.exec(p), at = m ? (m[2] ? lines[m[1] - 1] + +m[2] - 1 : +m[1]) : -1;
    if (!(at >= 0 && at < text.length)) continue;
    if (Object.keys(extraits).length < 80) extraits[p] = `${text.slice(Math.max(0, at - 140), at)}/*ICI*/${text.slice(at, at + 220)}`;
    // (a script is given by the place where its function begins: it has a name there)
    if (m[2]) continue;
    let a = 0, b = lines.length;
    while (b - a > 1) {
      const k = (a + b) >> 1;
      if (lines[k] <= at) a = k;
      else b = k;
    }
    const name = names[a + 1] && names[a + 1][at - lines[a] + 1];
    if (name) noms[p] = name;
  }
  return { version: app.getVersion(), fichier: 'dist/renderer/app.js', caracteres: text.length, sha1: crypto.createHash('sha1').update(text).digest('hex').slice(0, 12), noms, extraits };
}

// { line: { column: 'World.render' } }: see scripts/function-names.mjs
async function functionNames() {
  try {
    const text = await fsp.readFile(path.join(__dirname, '../../dist/renderer/functions.js'), 'utf8');
    return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------- wiring ---
function register(handle, getWin) {
  handle('perf:hello', (ms) => {
    writing.clear(); // the page was (re)loaded: its recordings are over
    sample(false);
    boot = Math.round(ms) || 0;
    win = getWin();
    return { version: app.getVersion(), hz: display().hz, depart: screens.begun() };
  });
  handle('perf:start', start);
  handle('perf:append', append);
  handle('perf:finish', finish);
  handle('perf:list', list);
  handle('perf:get', get);
  handle('perf:remove', remove);
  handle('perf:pulse', pulse);
  handle('perf:machine', machine);
  handle('perf:note', note);
  handle('perf:journal', journal);
  handle('perf:clearJournal', clearJournal);
  handle('perf:words', words);
  handle('perf:look', look);
  for (const k of ['screen', 'day', 'saveDay', 'days', 'clearDays']) handle('perf:' + k, screens[k]);
  handle('perf:programs', programs);
  handle('perf:code', code);
}

// What the page cannot tell by itself: that nobody sees it (it is never slowed
// down in the background, so it does not know), its own end, the end of the
// graphics process, the errors of the 3D engine.
function watchWindow(w) {
  win = w;
  screens.windowMade();
  const c = w.webContents, away = new Set();
  let shown = true;
  const tell = () => {
    if (w.isDestroyed() || c.isDestroyed()) return;
    const on = w.isVisible() && !w.isMinimized() && !away.size;
    if (on !== shown) c.send('perf:shown', (shown = on));
  };
  for (const k of ['minimize', 'restore', 'hide', 'show']) w.on(k, tell);
  // (the computer asleep, the session locked: the clock goes on, nobody looks)
  for (const [gone, back] of [['suspend', 'resume'], ['lock-screen', 'unlock-screen']]) {
    powerMonitor.on(gone, () => {
      away.add(gone);
      tell();
    });
    powerMonitor.on(back, () => {
      away.delete(gone);
      tell();
    });
  }
  c.on('render-process-gone', (_e, d) => error('application', `Page arrêtée : ${d.reason} (${d.exitCode})`));
  c.on('unresponsive', () => error('application', 'La page ne répondait plus'));
  c.on('console-message', (e, level, message, line, source) => {
    // (two forms of this event, by version of Electron)
    const lv = e && e.level !== undefined ? e.level : level, text = e && e.message !== undefined ? e.message : message;
    // (a warning too when it says why the graphics card was lost)
    if (lv !== 'error' && lv !== 3 && !/Internal D3D11|removal reason|GL_OUT_OF_MEMORY|CONTEXT_LOST/.test(text)) return;
    if (/^Uncaught/.test(text)) return; // (the page notes these itself, with their stack)
    if (/^Document policy violation: js-profiling/.test(text)) return; // (see stacks.js: the recorder does without)
    const src = String((e && e.sourceId) || source || '').split(/[\\/]/).pop();
    error('console', text, `${src}:${(e && e.lineNumber) || line || 0}`);
  });
}
let leaving = false;
app.on('before-quit', () => (leaving = true));
app.on('child-process-gone', (_e, d) => {
  const gpu = d.type === 'GPU'; // (its end is never wanted while the application is open)
  if (leaving || (!gpu && (d.reason === 'clean-exit' || d.reason === 'killed'))) return;
  error('application', `Processus arrêté : ${d.type} ${d.reason} (${d.exitCode})`, gpu ? `il tenait ${held.mo} Mo ${Math.round((Date.now() - held.at) / 1000)} s plus tôt ; mémoire libre ${Math.round(os.freemem() / 1048576)} Mo` : '');
});
app.whenReady().then(() => {
  try {
    powerMonitor.on('speed-limit-change', (e) => (limit = Math.round((e && e.limit) || 100)));
    powerMonitor.on('suspend', () => (asleep = Date.now()));
    powerMonitor.on('resume', awake);
  } catch {
    /* not on this system */
  }
});

module.exports = { register, watchWindow, timed, compile, list };
