// Views from above of the routes: one JPEG per route, <userData>/views/<id>.jpg,
// made once by the page from map tiles. What it shows (box on the map, source)
// is written in the file itself, as a JPEG comment: a picture can never be
// drawn with the box of another one.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const store = require('./store');
const cloud = require('./cloud');

const MARK = 'CycloSim view ';
const MAX_BYTES = 4 * 1024 * 1024;

const dir = () => path.join(app.getPath('userData'), 'views');
// (grp-…: a route shared in the group, that is not in the library)
const routeExists = (id, shared = cloud.sharedIds()) => (/^grp-/.test(id) ? shared.has(id.slice(4)) : ['routes', 'tracks'].some((d) => fs.existsSync(path.join(store.root(), d, id + '.json'))));
function file(id) {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(String(id))) throw new Error('Identifiant invalide');
  return path.join(dir(), id + '.jpg');
}

// The comment is the first segment of the file: a short read is enough. null:
// not one of ours, or cut short (made again).
function readInfo(f) {
  const fd = fs.openSync(f, 'r');
  try {
    const b = Buffer.alloc(1024), n = fs.readSync(fd, b, 0, b.length, 0), end = Buffer.alloc(2);
    if (n < 20 || b.readUInt32BE(0) !== 0xffd8fffe) return null;
    fs.readSync(fd, end, 0, 2, fs.fstatSync(fd).size - 2);
    if (end.readUInt16BE(0) !== 0xffd9) return null;
    const text = b.toString('utf8', 6, Math.min(n, 4 + b.readUInt16BE(4)));
    return text.startsWith(MARK) ? JSON.parse(text.slice(MARK.length)) : null;
  } catch {
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

// { routeId: info } of every picture (those of routes that are gone are removed)
function list() {
  const out = {}, shared = cloud.sharedIds();
  let names = [];
  try {
    names = fs.readdirSync(dir());
  } catch {
    return out; // none yet
  }
  for (const n of names) {
    const id = n.slice(0, -4);
    try {
      if (n.endsWith('.part')) fs.rmSync(path.join(dir(), n)); // (the computer went off in the middle)
      if (!n.endsWith('.jpg')) continue;
      const info = routeExists(id, shared) ? readInfo(path.join(dir(), n)) : fs.rmSync(path.join(dir(), n));
      if (info) out[id] = info;
    } catch {
      /* unreadable: made again */
    }
  }
  return out;
}

function read(id) {
  try {
    return new Uint8Array(fs.readFileSync(file(id)));
  } catch {
    return null;
  }
}

function save(id, info, bytes) {
  const f = file(id), jpg = Buffer.from(bytes);
  if (jpg.length < 200 || jpg.length > MAX_BYTES || jpg.readUInt16BE(0) !== 0xffd8) throw new Error('Image invalide');
  // (deleted while its picture was being made)
  if (!routeExists(id)) return false;
  const text = Buffer.from(MARK + JSON.stringify(info), 'utf8');
  if (text.length > 900) throw new Error('Image invalide');
  const head = Buffer.alloc(6);
  head.writeUInt32BE(0xffd8fffe, 0);
  head.writeUInt16BE(text.length + 2, 4);
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = f + '.part';
  fs.writeFileSync(tmp, Buffer.concat([head, text, jpg.subarray(2)]));
  try {
    fs.renameSync(tmp, f);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  return true;
}

// (a picture that another program holds never prevents a route from being
// deleted: list() removes it at the next start)
function remove(id) {
  try {
    fs.rmSync(file(id), { force: true });
  } catch (e) {
    console.warn('view not removed', e.message);
  }
  return true;
}

module.exports = { list, read, save, remove };
