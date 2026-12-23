// The permanent watch of the screens, on the side of the main process: one
// small file for each day and version (the page adds up, here it is only kept),
// the time that the requests of each screen hold this process, and the steps of
// the start of the application.
const { app } = require('electron');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const store = require('./store');

const DAYS = 14;
const KEY = /^\d{4}-\d\d-\d\d_[\w.-]{0,30}$/;
const FILE = /^ecrans_(\d{4}-\d\d-\d\d_[\w.-]{0,30})\.json$/;

const dir = () => {
  const d = path.join(store.root(), 'perf');
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const file = (key) => {
  if (!KEY.test(String(key))) throw new Error('Identifiant invalide');
  return path.join(dir(), `ecrans_${key}.json`);
};

// ------------------------------------------------------------ the files ---
let writing = Promise.resolve(), turns = {}, pruned = '';
function saveDay(key, text, last) {
  const f = file(key), mine = (turns[key] = (turns[key] || 0) + 1);
  if (typeof text !== 'string' || text.length > 1e6) return false;
  if (last) {
    // (at once: the application is closing)
    try {
      fs.writeFileSync(f + '.fin', text);
      fs.renameSync(f + '.fin', f);
    } finally {
      fs.rmSync(f + '.fin', { force: true }); // (a full disk: the half that was written)
    }
    return true;
  }
  writing = writing
    .then(async () => {
      await fsp.writeFile(f + '.tmp', text);
      // (a newer one was written meanwhile, or everything was erased)
      if (mine === turns[key]) await fsp.rename(f + '.tmp', f);
      else await fsp.rm(f + '.tmp', { force: true });
      if (pruned !== key) await prune((pruned = key));
    })
    .catch((e) => {
      console.warn('perf', e);
      return fsp.rm(f + '.tmp', { force: true }).catch(() => {});
    });
  return writing.then(() => true);
}

const keys = async () => (await fsp.readdir(dir())).map((n) => (FILE.exec(n) || [])[1]).filter(Boolean).sort();

async function prune(key) {
  const d = new Date(`${key.slice(0, 10)}T12:00:00`);
  d.setDate(d.getDate() - DAYS + 1);
  const first = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  for (const k of await keys()) if (k.slice(0, 10) < first) await fsp.rm(file(k), { force: true });
  // (what a computer that was switched off left half written)
  for (const n of await fsp.readdir(dir())) if (/^ecrans_.*\.(?:tmp|fin)$/.test(n)) await fsp.rm(path.join(dir(), n), { force: true });
}

const day = (key) => fsp.readFile(file(key), 'utf8').catch(() => null);

async function days() {
  await writing;
  const out = [];
  for (const k of await keys()) {
    try {
      out.push(JSON.parse(await fsp.readFile(file(k), 'utf8')));
    } catch {
      /* damaged: left out */
    }
  }
  return out;
}

async function clearDays() {
  turns = {};
  await writing;
  for (const k of await keys()) await fsp.rm(file(k), { force: true });
  return true;
}

// ------------------------------------ the requests, by screen and channel ---
// (nothing between two rides: the name is empty while one is recorded)
const OWN = new Set(['hello', 'start', 'append', 'finish', 'pulse', 'note', 'screen', 'look', 'day', 'saveDay'].map((k) => 'perf:' + k)); // (the recorders themselves)
let shown = 'demarrage', held = {};
function screen(id) {
  shown = /^[\w-]{0,40}$/.test(String(id)) ? String(id) : '';
  return true;
}
// [n, ms, worst, until the answer (ms), the longest]. Returns what is told once
// the answer is ready: the disk, the queue of the files, the internet (null:
// this one is not counted).
function busy(channel, ms) {
  if (!shown || OWN.has(channel)) return null;
  const o = held[shown] || (held[shown] = {}), t = o[channel] || (o[channel] = [0, 0, 0, 0, 0]);
  t[0]++;
  t[1] += ms;
  if (ms > t[2]) t[2] = ms;
  return (all) => {
    t[3] += all;
    if (all > t[4]) t[4] = all;
  };
}
function taken() {
  const o = held;
  held = {};
  return o;
}

// --------------------------------------------- start of the application ---
// (told once: a page that is loaded again is not a start)
let start = { cree: Math.round(process.getCreationTime() || 0), pret: 0, fenetre: 0 };
app.whenReady().then(() => start && (start.pret = Date.now()));
const windowMade = () => start && !start.fenetre && (start.fenetre = Date.now());
function begun() {
  const s = start;
  start = null;
  return s;
}

module.exports = { saveDay, day, days, clearDays, screen, busy, taken, windowMade, begun };
