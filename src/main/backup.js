// The whole of the rider's data in one file, an ordinary .zip: made by hand or once a
// week, put back by adding what is missing. The keys (Strava, clans) are never in it.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const { promisify } = require('util');
const store = require('./store');

const deflate = promisify(zlib.deflateRaw), inflate = promisify(zlib.inflateRaw);
const NOTE = 'cyclosim.json', KEEP = 4, WEEK = 7 * 864e5, MAX = 4e9, BIG = 4e8;
const ALONE = ['settings.json', 'folders.json'], ITEM = /^(routes|rides|workouts|segments|tracks|outside)\/([A-Za-z0-9_-]{1,80})(\.meta\.json|\.json|\.fit)$/;
const conf = () => path.join(store.root(), 'sauvegarde.json');
let busy = false;

function getConf() {
  try {
    return { auto: false, dir: '', last: 0, files: [], ...JSON.parse(fs.readFileSync(conf(), 'utf8')) };
  } catch {
    return { auto: false, dir: '', last: 0, files: [] };
  }
}
function setConf(q) {
  const c = { ...getConf(), ...q };
  fs.writeFileSync(conf() + '.new', JSON.stringify(c));
  fs.renameSync(conf() + '.new', conf());
  return c;
}

async function names() {
  const out = ALONE.filter((f) => fs.existsSync(path.join(store.root(), f)));
  for (const k of store.KINDS) for (const f of await fsp.readdir(path.join(store.root(), k))) if (ITEM.test(`${k}/${f}`)) out.push(`${k}/${f}`);
  return out;
}

const head = (e, local) => {
  const name = Buffer.from(e.name), b = Buffer.alloc((local ? 30 : 46) + name.length);
  b.writeUInt32LE(local ? 0x04034b50 : 0x02014b50, 0);
  let p = 4;
  if (!local) p = b.writeUInt16LE(20, p);
  for (const v of [20, 0x800, 8, e.time, e.date]) p = b.writeUInt16LE(v, p);
  for (const v of [e.crc, e.packed, e.size]) p = b.writeUInt32LE(v, p);
  b.writeUInt16LE(name.length, p);
  if (!local) b.writeUInt32LE(e.at, 42);
  name.copy(b, local ? 30 : 46);
  return b;
};

/** Writes the backup to `to` (whole under that name, or not at all). tell(0..1) -> { file, bytes, counts } */
async function make(to, version, tell = () => {}) {
  if (busy) throw new Error('Une sauvegarde est déjà en cours.');
  busy = true;
  const tmp = to + '.en-cours';
  let out = null;
  try {
    const list = await names(), now = new Date(), counts = {}, dir = [];
    for (const n of list) if (/\/.*(?<!\.meta)\.json$/.test(n)) counts[n.split('/')[0]] = (counts[n.split('/')[0]] || 0) + 1;
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    out = await fsp.open(tmp, 'w');
    let at = 0;
    const add = async (name, raw) => {
      const data = await deflate(raw), e = { name, crc: zlib.crc32(raw), packed: data.length, size: raw.length, at, time, date }, h = head(e, true);
      if (at + data.length > MAX || dir.length > 65000) throw new Error('Vos données dépassent ce qu’un seul fichier peut contenir.');
      await out.write(Buffer.concat([h, data]));
      at += h.length + data.length;
      dir.push(e);
    };
    await add(NOTE, Buffer.from(JSON.stringify({ app: 'CycloSim 3D', v: 1, version, date: now.toISOString(), counts })));
    for (let i = 0; i < list.length; i++) {
      let raw = null;
      try {
        raw = await fsp.readFile(path.join(store.root(), ...list[i].split('/')));
      } catch (e) {
        if (e.code !== 'ENOENT') throw e; // (taken away meanwhile: not a fault)
      }
      if (raw) await add(list[i], raw);
      tell((i + 1) / list.length);
    }
    const all = Buffer.concat(dir.map((e) => head(e, false))), end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(dir.length, 8);
    end.writeUInt16LE(dir.length, 10);
    end.writeUInt32LE(all.length, 12);
    end.writeUInt32LE(at, 16);
    await out.write(Buffer.concat([all, end]));
    await out.sync();
    await out.close();
    out = null;
    await fsp.rename(tmp, to);
    return { file: to, bytes: at + all.length + 22, counts };
  } catch (e) {
    if (out) await out.close().catch(() => {});
    await fsp.rm(tmp, { force: true }).catch(() => {});
    if (e.code === 'ENOSPC') throw new Error('Il n’y a plus assez de place sur ce disque.');
    throw e;
  } finally {
    busy = false;
  }
}

const NOT = 'Ce fichier n’est pas une sauvegarde de CycloSim 3D, ou il est abîmé.';
// The list of what a backup holds, and a reader that checks each piece
async function open(file) {
  const f = await fsp.open(file, 'r');
  try {
    const size = (await f.stat()).size, read = async (at, n) => {
      if (at < 0 || n < 0 || at + n > size) throw new Error(NOT);
      const b = Buffer.alloc(n);
      await f.read(b, 0, n, at);
      return b;
    };
    const tail = await read(Math.max(0, size - 22), Math.min(22, size));
    if (tail.length < 22 || tail.readUInt32LE(0) !== 0x06054b50) throw new Error(NOT);
    const many = tail.readUInt16LE(10), all = await read(tail.readUInt32LE(16), tail.readUInt32LE(12)), entries = new Map();
    for (let i = 0, p = 0; i < many; i++) {
      if (p + 46 > all.length || all.readUInt32LE(p) !== 0x02014b50) throw new Error(NOT);
      const n = all.readUInt16LE(p + 28), name = all.toString('utf8', p + 46, p + 46 + n);
      if (name === NOTE || ALONE.includes(name) || ITEM.test(name)) entries.set(name, { how: all.readUInt16LE(p + 10), crc: all.readUInt32LE(p + 16), packed: all.readUInt32LE(p + 20), size: all.readUInt32LE(p + 24), at: all.readUInt32LE(p + 42) });
      p += 46 + n + all.readUInt16LE(p + 30) + all.readUInt16LE(p + 32);
    }
    const get = async (name) => {
      const e = entries.get(name);
      if (!e || e.how !== 8 || e.size > BIG) throw new Error(NOT);
      const h = await read(e.at, 30), raw = await inflate(await read(e.at + 30 + h.readUInt16LE(26) + h.readUInt16LE(28), e.packed), { maxOutputLength: e.size + 1 });
      if (raw.length !== e.size || zlib.crc32(raw) !== e.crc) throw new Error(NOT);
      return raw;
    };
    const note = JSON.parse((await get(NOTE)).toString('utf8'));
    if (note.app !== 'CycloSim 3D' || note.v !== 1) throw new Error(NOT);
    return { note, entries, get, close: () => f.close() };
  } catch (e) {
    await f.close();
    throw e instanceof SyntaxError || e.code === 'Z_DATA_ERROR' ? new Error(NOT) : e;
  }
}
const itemsOf = (z) => [...z.entries.keys()].map((n) => ITEM.exec(n)).filter((m) => m && m[3] === '.json').map((m) => ({ kind: m[1], id: m[2] }));
// The great climbs and the examples are put in every new library, under other ids:
// the same one is not added twice. -> Map(id in the backup -> summary of the one that is here)
async function twins(z) {
  const out = new Map(), key = (m) => (m.classic ? 'c:' + m.classic : m.source === 'demo' ? 'd:' + m.name : ''), mine = new Map((await store.list('routes')).map((m) => [key(m), m]));
  for (const q of itemsOf(z)) {
    if (q.kind !== 'routes' || here(q) || !z.entries.has(`routes/${q.id}.meta.json`)) continue;
    const k = key(JSON.parse((await z.get(`routes/${q.id}.meta.json`)).toString('utf8')) || {});
    if (k && mine.has(k)) out.set(q.id, mine.get(k));
  }
  return out;
}
const AS_MADE = ['id', 'name', 'createdAt', 'source', 'classic', 'points'];
// (nothing of the rider's in it: no ride, no folder, no star, no portion, not shared)
function untouched(m, rides) {
  const doc = store.get('routes', m.id);
  return !!doc && !m.fav && !m.folder && !m.cloud && !rides.some((r) => r.routeId === m.id) && Object.keys(doc).every((k) => AS_MADE.includes(k));
}
const here = (q) => fs.existsSync(path.join(store.root(), q.kind, q.id + '.json'));

/** What putting it back would do: { file, date, version, counts, fresh: { rides, routes… }, settings } */
async function look(file) {
  const z = await open(file);
  try {
    const counts = {}, fresh = {}, same = await twins(z);
    for (const q of itemsOf(z)) {
      counts[q.kind] = (counts[q.kind] || 0) + 1;
      if (!here(q) && !(q.kind === 'routes' && same.has(q.id))) fresh[q.kind] = (fresh[q.kind] || 0) + 1;
    }
    return { file, date: z.note.date, version: z.note.version, counts, fresh, settings: z.entries.has('settings.json') };
  } finally {
    await z.close();
  }
}

/** Adds what is missing; what is already there is never changed. settings: those of the backup take the place of the present ones (kept aside). */
async function restore(file, { settings = false } = {}, tell = () => {}) {
  if (busy) throw new Error('Une sauvegarde est déjà en cours.');
  busy = true;
  const z = await open(file), added = {};
  let bad = 0;
  try {
    const next = settings && z.entries.has('settings.json') ? JSON.parse((await z.get('settings.json')).toString('utf8')) : null;
    // (the folders first: an item never points to one that does not exist)
    if (z.entries.has('folders.json')) {
      const now = store.getFolders() || { folders: [] }, old = JSON.parse((await z.get('folders.json')).toString('utf8')), has = new Set(now.folders.map((f) => f.id));
      const more = (Array.isArray(old.folders) ? old.folders : []).filter((f) => f && typeof f.id === 'string' && !has.has(f.id));
      if (more.length) store.setFolders({ ...now, folders: [...now.folders, ...more] });
    }
    // On a new computer (settings taken too) the backup's own copy of a great climb, the one
    // its rides are tied to, takes the place of the new one; otherwise it is left out.
    const same = await twins(z), rides = await store.list('rides');
    const swap = new Map([...same].filter(([, m]) => next && untouched(m, rides)));
    const list = itemsOf(z).filter((q) => !here(q) && !(q.kind === 'routes' && same.has(q.id) && !swap.has(q.id)));
    for (let i = 0; i < list.length; i++) {
      const { kind, id } = list[i], base = `${kind}/${id}`;
      try {
        const doc = JSON.parse((await z.get(base + '.json')).toString('utf8'));
        if (!doc || doc.id !== id) throw new Error(NOT);
        const meta = z.entries.has(base + '.meta.json') ? JSON.parse((await z.get(base + '.meta.json')).toString('utf8')) : null;
        if (z.entries.has(base + '.fit')) store.saveBinary(kind, id, 'fit', await z.get(base + '.fit'));
        store.save(kind, doc, meta && meta.id === id ? meta : null);
        if (kind === 'routes' && swap.has(id)) store.remove('routes', swap.get(id).id);
        else added[kind] = (added[kind] || 0) + 1;
      } catch (e) {
        if (e.code === 'ENOSPC') throw new Error('Il n’y a plus assez de place sur ce disque.');
        bad++;
        console.warn('backup: item left out', base, e.message);
      }
      tell((i + 1) / list.length);
    }
    if (next && typeof next === 'object') {
      const s = path.join(store.root(), 'settings.json');
      if (fs.existsSync(s)) fs.copyFileSync(s, s + '.avant');
      // (the way the 3D is drawn belongs to this computer, not to the other one)
      const mine = (store.getSettings().graphics || {}).softwareGL;
      store.setSettings({ ...next, graphics: { ...(next.graphics || {}), softwareGL: mine } });
      store.holdSettings();
    }
    return { added, bad, settings: !!next };
  } finally {
    busy = false;
    await z.close();
  }
}

const nameOf = (d) => `CycloSim 3D - sauvegarde ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.zip`;
// Once a week, in the folder that was chosen. Only the files made here are ever taken away.
async function weekly(version, now = new Date()) {
  const c = getConf();
  if (!c.auto || !c.dir || now - c.last < WEEK) return null;
  if (!fs.existsSync(c.dir)) return { missing: c.dir };
  const r = await make(path.join(c.dir, nameOf(now)), version), files = [...c.files.filter((f) => f !== r.file), r.file];
  while (files.length > KEEP) await fsp.rm(files.shift(), { force: true }).catch(() => {});
  setConf({ last: +now, files });
  return r;
}

module.exports = { make, look, restore, weekly, getConf, setConf, nameOf };
