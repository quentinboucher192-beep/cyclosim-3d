// Simple JSON document storage in the user's data folder.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { app, safeStorage } = require('electron');

// (tracks: the routes of the rides sent to the plan, not in the library)
// (outside: rides made on the road, second by second, for the segments)
const KINDS = ['routes', 'rides', 'workouts', 'segments', 'tracks', 'outside'];

let base = null;
function root() {
  if (!base) {
    base = path.join(app.getPath('userData'), 'data');
    for (const d of KINDS) fs.mkdirSync(path.join(base, d), { recursive: true });
  }
  return base;
}

function safeId(id) {
  const s = String(id);
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(s)) throw new Error('Identifiant invalide');
  return s;
}

function readJson(file, fallback) {
  try {
    return parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}
// (a text editor may have put a mark at the beginning of the file)
const parse = (text) => JSON.parse(text.replace(/^\uFEFF/, ''));

function writeJson(file, data) {
  const tmp = file + '.tmp', text = JSON.stringify(data);
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
  return text;
}

// ---- Settings -----------------------------------------------------------
const settingsFile = () => path.join(root(), 'settings.json');
let spare = false; // the settings this start began with are kept aside
function getSettings() {
  const file = settingsFile();
  const s = readJson(file, null);
  if (s && typeof s === 'object') {
    if (!spare) {
      spare = true;
      copy(file, file + '.bak');
    }
    return s;
  }
  if (!fs.existsSync(file)) return {};
  // damaged (changed by hand, a power cut…): kept, and those of the last good
  // start are used instead: the weight, the FTP and the rest are not lost
  copy(file, file + '.damaged');
  return readJson(file + '.bak', {});
}
let held = false; // (settings just put back: those the page still has in memory must not cover them before the restart)
const holdSettings = () => (held = true);
function setSettings(s) {
  if (held) return true;
  writeJson(settingsFile(), s || {});
  return true;
}
function copy(from, to) {
  try {
    fs.copyFileSync(from, to);
  } catch {
    /* only a spare copy */
  }
}

// ---- Secrets (Strava tokens / client secret), encrypted when possible ---
function secretsFile() {
  return path.join(root(), 'secrets.bin');
}
function getSecrets() {
  try {
    const buf = fs.readFileSync(secretsFile());
    if (buf[0] === 0x7b /* '{' plain json */) return JSON.parse(buf.toString('utf8'));
    if (safeStorage.isEncryptionAvailable()) return JSON.parse(safeStorage.decryptString(buf));
  } catch {
    /* none */
  }
  return {};
}
function setSecrets(obj) {
  const json = JSON.stringify(obj || {});
  const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(json) : Buffer.from(json, 'utf8');
  fs.writeFileSync(secretsFile(), data);
}

// ---- Folders of the routes: one small tree, see renderer route/folders.js --
function readFolders(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null; // no folder yet
    throw e; // in use for a moment: not to be taken for an empty tree and overwritten
  }
  try {
    const tree = parse(text);
    return tree && Array.isArray(tree.folders) ? tree : undefined;
  } catch {
    return undefined; // damaged
  }
}
function getFolders() {
  const file = path.join(root(), 'folders.json');
  const tree = readFolders(file);
  if (tree !== undefined) return tree;
  // damaged (a power cut…): a copy is kept, and the tree before the last change
  // is used: a few folders to put right, not the whole library
  try {
    fs.copyFileSync(file, file + '.damaged');
    return readFolders(file + '.bak') || null;
  } catch {
    return null;
  }
}
function setFolders(tree) {
  if (!tree || !Array.isArray(tree.folders)) throw new Error('Dossiers invalides');
  const file = path.join(root(), 'folders.json');
  try {
    if (readFolders(file)) fs.copyFileSync(file, file + '.bak');
  } catch {
    /* only a spare copy */
  }
  writeJson(file, tree);
  return true;
}

// ---- Collections (routes / rides / workouts / segments) ----------------
// Each item = <id>.json (full document) + <id>.meta.json (light summary for lists)
function coll(kind) {
  if (!KINDS.includes(kind)) throw new Error('Collection inconnue');
  return path.join(root(), kind);
}
// The summaries stay in memory: every tab asks for a list when it opens, and
// hundreds of small files are long to read again (0.1 s and more on a laptop,
// everything else waiting). They are read once, without holding the program up,
// then each of our writes goes to both places. The disk still decides: a folder
// whose date has changed without us (a file added or taken away by hand) is read
// again, and so is one that had a file in use.
const shelves = new Map(); // kind -> { at, metas: id -> summary, list, reading, later }
const END = '.meta.json';
function dateOf(kind) {
  try {
    return fs.statSync(coll(kind)).mtimeMs;
  } catch {
    return -1;
  }
}
const known = (kind) => {
  const s = shelves.get(kind);
  return s && s.at === dateOf(kind) ? s : null;
};
function shelf(kind) {
  let s = known(kind);
  if (s) return s;
  s = { at: dateOf(kind), metas: new Map(), list: null, reading: null, later: [] };
  shelves.set(kind, s);
  s.reading = fill(kind, s).then(
    () => (s.reading = null),
    (e) => {
      if (shelves.get(kind) === s) shelves.delete(kind);
      throw e;
    }
  );
  return s;
}
async function fill(kind, s) {
  const dir = coll(kind), files = (await fsp.readdir(dir)).filter((f) => f.endsWith(END));
  const some = async () => {
    for (let f; (f = files.pop()); ) {
      try {
        const m = parse(await fsp.readFile(path.join(dir, f), 'utf8'));
        if (m) s.metas.set(f.slice(0, -END.length), m);
      } catch (e) {
        if (!(e instanceof SyntaxError)) s.at = 0; // (in use for a moment: read again next time)
      }
    }
  };
  await Promise.all(Array.from({ length: 12 }, some));
  for (const [id, meta] of s.later) put(s, id, meta); // (written meanwhile)
}
function put(s, id, meta) {
  if (meta) s.metas.set(id, meta);
  else s.metas.delete(id);
  s.list = null;
}
// One of our writes (meta null: taken away). s: the shelf as it was just before.
function wrote(kind, s, id, meta) {
  if (!s) return void shelves.delete(kind);
  if (s.reading) s.later.push([id, meta]);
  else put(s, id, meta);
  s.at = dateOf(kind);
}
async function list(kind) {
  const s = shelf(kind);
  if (s.reading) await s.reading;
  return (s.list ||= [...s.metas]
    .sort((a, b) => String(b[1].createdAt || '').localeCompare(String(a[1].createdAt || '')) || (a[0] < b[0] ? -1 : 1))
    .map((x) => x[1]));
}
// While the window loads its page: the first tab finds its lists ready.
function warm() {
  for (const kind of KINDS) list(kind).catch((e) => console.warn('summaries not read', kind, e.message));
}
function get(kind, id) {
  return readJson(path.join(coll(kind), safeId(id) + '.json'), null);
}
function save(kind, doc, meta) {
  const id = safeId(doc.id), s = known(kind);
  writeJson(path.join(coll(kind), id + '.json'), doc);
  writeMeta(kind, s, id, meta || { id, name: doc.name, createdAt: doc.createdAt });
  return true;
}
function writeMeta(kind, s, id, meta) {
  const text = writeJson(path.join(coll(kind), id + END), meta);
  wrote(kind, s, id, JSON.parse(text)); // (as it would be read)
}
// Rewrites only the light summary (favourites, renames, statistics upgrades).
function saveMeta(kind, meta) {
  const id = safeId(meta && meta.id), s = known(kind);
  if (!fs.existsSync(path.join(coll(kind), id + '.json'))) throw new Error('Élément introuvable');
  writeMeta(kind, s, id, meta);
  return true;
}
// Changes some fields of a summary (null: taken out) and leaves the others as
// they are on the disk, whoever has just written them.
function patchMeta(kind, id, patch) {
  const now = readJson(path.join(coll(kind), safeId(id) + '.meta.json'), null);
  if (!now) throw new Error('Résumé illisible'); // (writing the rest without it would lose it)
  const meta = { ...now, ...patch, id };
  for (const k in patch) if (patch[k] === null) delete meta[k];
  return saveMeta(kind, meta);
}
function remove(kind, id) {
  const sid = safeId(id), s = known(kind);
  let gone = true;
  for (const f of [sid + '.json', sid + '.meta.json', sid + '.fit']) {
    try {
      fs.unlinkSync(path.join(coll(kind), f));
    } catch (e) {
      if (f.endsWith(END) && e.code !== 'ENOENT') gone = false; // (it is still there)
    }
  }
  wrote(kind, gone ? s : null, sid, null);
  return true;
}
function saveBinary(kind, id, ext, bytes) {
  const file = path.join(coll(kind), safeId(id) + '.' + ext.replace(/[^a-z0-9]/gi, '')), s = known(kind);
  fs.writeFileSync(file, Buffer.from(bytes));
  if (s) s.at = dateOf(kind);
  return file;
}

module.exports = { KINDS, root, getSettings, setSettings, holdSettings, getSecrets, setSecrets, getFolders, setFolders, list, warm, get, save, saveMeta, patchMeta, remove, saveBinary };
