// "Performances logiciel": the recordings of the renderer on the disk (the
// last 20), what the computer is, and how busy it is during a ride. Nothing is
// ever sent anywhere: the rider saves a file and does what they want with it.
const { app, screen, powerMonitor } = require('electron');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const store = require('./store');
const greedy = require('./greedy');
const priority = require('./priority');

// exact figures of the memory of the page (rounded to 10 MB otherwise)
app.commandLine.appendSwitch('enable-precise-memory-info');

const KEEP = 20; // sessions
const EVENTS = 400; // slowdowns with their details in one session
const NOTES = 200; // freezes and errors outside the rides

let win = null;
const writing = new Map(); // id -> last write of the session being recorded
let boot = 0, showing = ''; // (sortie or replay, while it is recorded)

const dir = () => {
  const d = path.join(store.root(), 'perf');
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const file = (id, ext) => {
  if (!/^p[a-z0-9]{1,20}$/.test(String(id))) throw new Error('Identifiant invalide');
  return path.join(dir(), id + ext);
};
async function writeJson(f, data) {
  await fsp.writeFile(f + '.tmp', JSON.stringify(data));
  await fsp.rename(f + '.tmp', f);
}

// ---------------------------------------------------------- recordings ---
// While it runs, a session is a journal (one line for each write). At its end,
// or at the next start of the application after a crash, the journal becomes
// one file and its summary.
async function start(id, meta) {
  const f = file(id, '.jsonl'), ecran = display();
  sample(true);
  greedy.reset();
  setTimeout(() => more(id, { vitesse: greedy.speed(), priorite: win && !win.isDestroyed() ? priority.level(win) : '' }), 12000).unref();
  showing = String((meta && meta.genre) || '');
  const p = fsp.writeFile(f, JSON.stringify({ debut: { ...meta, version: app.getVersion(), ecran, batterie: onBattery() } }) + '\n');
  writing.set(id, p);
  await p;
  return { hz: ecran.hz };
}

function append(id, pack) {
  if (!writing.has(id)) return false;
  const f = file(id, '.jsonl');
  const p = writing.get(id).catch(() => {}).then(() => fsp.appendFile(f, JSON.stringify(pack) + '\n'));
  writing.set(id, p);
  return p.then(() => true);
}

// (from here, not from the page)
const more = (id, pack) => Promise.resolve(append(id, pack)).catch((e) => console.warn('perf', e));

async function finish(id, pack) {
  if (!writing.has(id)) return false;
  // (at once: the application may be closing)
  await writing.get(id).catch(() => {});
  fs.appendFileSync(file(id, '.jsonl'), JSON.stringify(pack) + '\n');
  writing.delete(id);
  if (!writing.size) sample(false);
  await compile(id);
  await prune();
  return true;
}

async function compile(id) {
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
  if (doc.ralentis.length > EVENTS) doc.ralentis = doc.ralentis.sort((a, b) => b.perdu - a.perdu).slice(0, EVENTS);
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
  await prune();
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
  noting = noting
    .then(async () => {
      const n = await journal();
      n.gels = n.gels.concat(pack.gels || []).slice(-NOTES);
      for (const e of pack.erreurs || []) {
        const old = n.erreurs.find((x) => x.texte === e.texte && x.ou === e.ou);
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
const error = (source, texte, ou = '') => watched() && note({ erreurs: [{ quand: new Date().toISOString(), source, ecran: writing.size ? showing : '', texte: String(texte).slice(0, 600), ou: String(ou).slice(0, 300), n: 1 }] });

// ------------------------------------------- how busy the computer is ---
const STEP = 50; // the clock of the main process is looked at every 50 ms…
const LATE = 40; // …and a delay of more than this is noted
let clock = null, last = 0, worst = 0;
let blocks = []; // { at, ms, canal }
let slowCalls = []; // the requests that kept the main process busy
let cpus = null, limit = 100;

function sample(on) {
  if (on && !clock) {
    last = performance.now();
    cpus = os.cpus();
    app.getAppMetrics(); // (its percentages count from the previous call)
    clock = setInterval(() => {
      const t = performance.now(), late = t - last - STEP;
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
  if (!clock) return fn(...args);
  const at = Date.now(), t = performance.now();
  try {
    return fn(...args);
  } finally {
    const ms = performance.now() - t;
    if (ms > 25) slowCalls.push({ at, ms, canal });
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
  const charge = total > 0 ? Math.round((1 - idle / total) * 100) : 0;
  const ours = Object.values(proc).reduce((s, p) => s + p.cpu, 0);
  const out = {
    blocages: blocks,
    retard_ms: Math.round(worst),
    charge, // of the whole computer…
    autres: Math.max(0, Math.round(charge - ours)), // …and the part of the other programs (%)
    libre_mo: Math.round(os.freemem() / 1048576),
    proc,
    batterie: onBattery(),
    limite: limit, // Chromium's guess: it falls as soon as the processor is busy, whatever its speed
  };
  blocks = [];
  worst = 0;
  greedy.reading(out.autres, (answer) => [...writing.keys()].forEach((id) => more(id, answer)));
  return out;
}

function onBattery() {
  try {
    return powerMonitor.isOnBatteryPower();
  } catch {
    return false;
  }
}

// ------------------------------------------------- what the computer is ---
let cards = null;
async function machine() {
  if (!cards) {
    const ask = (level) => Promise.race([app.getGPUInfo(level), new Promise((r) => setTimeout(r, 6000))]).catch(() => null);
    const g = (await ask('complete')) || (await ask('basic'));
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

// ---------------------------------------------------------------- wiring ---
function register(handle, getWin) {
  handle('perf:hello', (ms) => {
    writing.clear(); // the page was (re)loaded: its recordings are over
    sample(false);
    boot = Math.round(ms) || 0;
    win = getWin();
    return true;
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
  handle('perf:programs', programs);
}

// What the page cannot tell by itself: that nobody sees it (it is never slowed
// down in the background, so it does not know), its own end, the end of the
// graphics process, the errors of the 3D engine.
function watchWindow(w) {
  win = w;
  const c = w.webContents;
  let shown = true;
  for (const k of ['minimize', 'restore', 'hide', 'show']) {
    w.on(k, () => {
      const on = w.isVisible() && !w.isMinimized();
      if (on !== shown && !c.isDestroyed()) c.send('perf:shown', (shown = on));
    });
  }
  c.on('render-process-gone', (_e, d) => error('application', `Page arrêtée : ${d.reason} (${d.exitCode})`));
  c.on('unresponsive', () => error('application', 'La page ne répondait plus'));
  c.on('console-message', (e, level, message, line, source) => {
    // (two forms of this event, by version of Electron)
    const lv = e && e.level !== undefined ? e.level : level, text = e && e.message !== undefined ? e.message : message;
    if (lv !== 'error' && lv !== 3) return;
    if (/^Uncaught/.test(text)) return; // (the page notes these itself, with their stack)
    const src = String((e && e.sourceId) || source || '').split(/[\\/]/).pop();
    error('console', text, `${src}:${(e && e.lineNumber) || line || 0}`);
  });
}
app.on('child-process-gone', (_e, d) => {
  if (d.reason !== 'clean-exit' && d.reason !== 'killed') error('application', `Processus arrêté : ${d.type} ${d.reason} (${d.exitCode})`);
});
app.whenReady().then(() => {
  try {
    powerMonitor.on('speed-limit-change', (e) => (limit = Math.round((e && e.limit) || 100)));
  } catch {
    /* not on this system */
  }
});

module.exports = { register, watchWindow, timed, compile, list };
