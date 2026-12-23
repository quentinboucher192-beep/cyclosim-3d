// Simple JSON document storage in the user's data folder.
const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');

const KINDS = ['routes', 'rides', 'workouts', 'segments'];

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
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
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
function setSettings(s) {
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
function list(kind) {
  const dir = coll(kind);
  const out = [];
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.meta.json')) continue;
    const m = readJson(path.join(dir, f), null);
    if (m) out.push(m);
  }
  out.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return out;
}
function get(kind, id) {
  return readJson(path.join(coll(kind), safeId(id) + '.json'), null);
}
function save(kind, doc, meta) {
  const id = safeId(doc.id);
  writeJson(path.join(coll(kind), id + '.json'), doc);
  writeJson(path.join(coll(kind), id + '.meta.json'), meta || { id, name: doc.name, createdAt: doc.createdAt });
  return true;
}
// Rewrites only the light summary (favourites, renames, statistics upgrades).
function saveMeta(kind, meta) {
  const id = safeId(meta && meta.id);
  if (!fs.existsSync(path.join(coll(kind), id + '.json'))) throw new Error('Élément introuvable');
  writeJson(path.join(coll(kind), id + '.meta.json'), meta);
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
  const sid = safeId(id);
  for (const f of [sid + '.json', sid + '.meta.json', sid + '.fit']) {
    try {
      fs.unlinkSync(path.join(coll(kind), f));
    } catch {
      /* ignore */
    }
  }
  return true;
}
function saveBinary(kind, id, ext, bytes) {
  const file = path.join(coll(kind), safeId(id) + '.' + ext.replace(/[^a-z0-9]/gi, ''));
  fs.writeFileSync(file, Buffer.from(bytes));
  return file;
}

module.exports = { KINDS, root, getSettings, setSettings, getSecrets, setSecrets, getFolders, setFolders, list, get, save, saveMeta, patchMeta, remove, saveBinary };
