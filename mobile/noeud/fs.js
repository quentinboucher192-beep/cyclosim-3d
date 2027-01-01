// Files of the application, on the phone. Reading: at /__fs (the page waits when it must);
// writing: through the bridge.
import { Buffer } from 'buffer';
import { b64, page } from './reseau.js';
const oops = (code, op, p) => Object.assign(new Error(`${code}: ${op} '${p}'`), { code });
const ask = (op, a, b = '', data = '') => {
  const r = window.Pont.fichier(op, String(a), String(b), data);
  if (r[0] === '!') throw oops(r.slice(1) || 'EIO', op, a);
  return r;
};
const at = (p) => `/__fs?p=${encodeURIComponent(p)}&t=${Date.now()}`;
const shape = (b, enc) => {
  const e = typeof enc === 'string' ? enc : enc && enc.encoding;
  return e ? b.toString(e) : b;
};
export function readFileSync(p, enc) {
  const x = new XMLHttpRequest();
  x.open('GET', at(p), false);
  x.overrideMimeType('text/plain; charset=x-user-defined');
  try {
    x.send();
  } catch {
    throw oops('ENOENT', 'open', p);
  }
  if (x.status !== 200) throw oops('ENOENT', 'open', p);
  const s = x.responseText, b = Buffer.allocUnsafe(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255;
  return shape(b, enc);
}
async function readFile(p, enc) {
  const r = await page(at(p)).catch(() => null);
  if (!r || r.status !== 200) throw oops('ENOENT', 'open', p);
  return shape(Buffer.from(await r.arrayBuffer()), enc);
}
const put = (p, data, add, only) => {
  if (typeof data === 'string') return void ask(add ? 'ajoute' : only ? 'cree' : 'ecrit', p, 'texte', data);
  const u = data instanceof Uint8Array ? data : new Uint8Array(data.buffer || data), PART = 3 << 20;
  for (let i = 0; i === 0 || i < u.length; i += PART) ask(i || add ? 'ajoute' : only ? 'cree' : 'ecrit', p, '', b64(u.subarray(i, i + PART)));
};
export const writeFileSync = (p, d, o) => put(p, d, false, o && o.flag === 'wx');
export const mkdirSync = (p) => void ask('dossier', p);
export const renameSync = (a, b) => void ask('renomme', a, b);
export const copyFileSync = (a, b) => void ask('copie', a, b);
export const unlinkSync = (p) => void ask('efface', p);
export const rmSync = (p, o = {}) => {
  try {
    ask('efface', p, o.recursive ? 'tout' : '');
  } catch (e) {
    if (!(o.force && e.code === 'ENOENT')) throw e;
  }
};
export const rmdirSync = (p) => void ask('efface', p);
export function statSync(p) {
  const [size, mtimeMs, dir] = ask('etat', p).split(' ').map(Number);
  return { size, mtimeMs, mtime: new Date(mtimeMs), isDirectory: () => !!dir, isFile: () => !dir };
}
export const existsSync = (p) => {
  try {
    return !!statSync(p);
  } catch {
    return false;
  }
};
export function readdirSync(p, o) {
  const list = JSON.parse(ask('liste', p));
  if (o && o.withFileTypes) return list.map(([name, d]) => ({ name, isDirectory: () => !!d, isFile: () => !d }));
  return list.map((x) => x[0]);
}
// (an open file is held whole: only small ones are opened that way)
const open = new Map();
let fd = 10;
export function openSync(p, how = 'r') {
  open.set(++fd, how[0] === 'r' ? { p, b: readFileSync(p), at: 0 } : { p, w: (how[0] === 'w' && put(p, ''), true) });
  return fd;
}
export const closeSync = (n) => void open.delete(n);
export const fstatSync = (n) => statSync(open.get(n).p);
export function readSync(n, to, off = 0, len = to.length - off, pos = null) {
  const f = open.get(n), from = pos ?? f.at, got = f.b.copy(to, off, from, Math.min(f.b.length, from + len));
  if (pos == null) f.at += got;
  return got;
}
export const writeSync = (n, data) => (put(open.get(n).p, data, true), data.length);
const later = (f) => async (...a) => f(...a);
export const promises = {
  readFile,
  writeFile: later(writeFileSync),
  appendFile: later((p, d) => put(p, d, true)),
  readdir: later(readdirSync),
  rm: later(rmSync),
  rmdir: later(rmdirSync),
  unlink: later(unlinkSync),
  rename: later(renameSync),
  copyFile: later(copyFileSync),
  stat: later(statSync),
  mkdir: later(mkdirSync),
  statfs: async () => ({ bavail: 1e6, bsize: 4096 }),
  async open(p, how = 'r') {
    const r = how[0] === 'r', b = r ? await readFile(p) : null;
    if (how[0] === 'w') put(p, '');
    return {
      stat: async () => (r ? { size: b.length } : statSync(p)),
      read: async (to, off, len, pos) => ({ bytesRead: b.copy(to, off, pos, Math.min(b.length, pos + len)) }),
      write: async (d) => put(p, d, true),
      appendFile: async (d) => put(p, d, true),
      sync: async () => {},
      datasync: async () => {},
      close: async () => {},
    };
  },
};
export const rm = (p, o, done) => promises.rm(p, o).then(() => done && done(null), (e) => done && done(e));
export default { readFileSync, writeFileSync, mkdirSync, renameSync, copyFileSync, unlinkSync, rmSync, rmdirSync, statSync, existsSync, readdirSync, openSync, closeSync, fstatSync, readSync, writeSync, promises, rm };
