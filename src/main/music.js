// The rider's own music files: copied into the app's data folder so the
// playlist keeps working even if the originals are moved.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');

const EXT = ['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'webm'];
const MAX_BYTES = 300 * 1024 * 1024;

function dir() {
  const d = path.join(store.root(), 'music');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function safeFile(name) {
  const s = String(name || '');
  if (!/^[A-Za-z0-9_-]{1,80}\.[a-z0-9]{2,5}$/.test(s)) throw new Error('Fichier musical invalide');
  return path.join(dir(), s);
}

// ---- ID3v2 title / artist ----------------------------------------------
function decodeText(buf) {
  if (!buf.length) return '';
  const enc = buf[0];
  let b = buf.subarray(1);
  let s;
  if (enc === 1 || enc === 2) {
    let le = enc === 1;
    if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) (le = true), (b = b.subarray(2));
    else if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) (le = false), (b = b.subarray(2));
    const n = b.length & ~1;
    const sw = Buffer.alloc(n);
    for (let i = 0; i < n; i += 2) {
      sw[i] = le ? b[i] : b[i + 1];
      sw[i + 1] = le ? b[i + 1] : b[i];
    }
    s = sw.toString('utf16le');
  } else if (enc === 3) s = b.toString('utf8');
  else s = b.toString('latin1');
  return s.split('\u0000')[0].trim();
}

function synchsafe(b, o) {
  return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
}

function readTags(buf) {
  const out = {};
  if (buf.length < 10 || buf.toString('latin1', 0, 3) !== 'ID3') return out;
  const ver = buf[3];
  const size = synchsafe(buf, 6);
  const end = Math.min(buf.length, 10 + size);
  let o = 10;
  if (buf[5] & 0x40 && ver >= 3) o += ver === 4 ? synchsafe(buf, o) : buf.readUInt32BE(o) + 4; // extended header
  const idLen = ver === 2 ? 3 : 4;
  const hdr = ver === 2 ? 6 : 10;
  const want = ver === 2 ? { TT2: 'title', TP1: 'artist' } : { TIT2: 'title', TPE1: 'artist' };
  while (o + hdr <= end) {
    const id = buf.toString('latin1', o, o + idLen);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    const len = ver === 2 ? buf.readUIntBE(o + 3, 3) : ver === 4 ? synchsafe(buf, o + 4) : buf.readUInt32BE(o + 4);
    if (len <= 0 || o + hdr + len > end) break;
    if (want[id]) out[want[id]] = decodeText(buf.subarray(o + hdr, o + hdr + len));
    if (out.title && out.artist) break;
    o += hdr + len;
  }
  return out;
}

function nameFrom(file, tags) {
  if (tags.title) return (tags.artist ? tags.artist + ' – ' : '') + tags.title;
  return path
    .basename(file, path.extname(file))
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---- API ----------------------------------------------------------------
function importFiles(paths) {
  const tracks = [];
  const errors = [];
  for (const p of paths) {
    try {
      const ext = path.extname(p).slice(1).toLowerCase();
      if (!EXT.includes(ext)) throw new Error('format non pris en charge');
      const st = fs.statSync(p);
      if (st.size > MAX_BYTES) throw new Error('fichier trop volumineux');
      const id = Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
      const file = id + '.' + ext;
      fs.copyFileSync(p, safeFile(file));
      let tags = {};
      if (ext === 'mp3') {
        const fd = fs.openSync(p, 'r');
        const head = Buffer.alloc(Math.min(st.size, 512 * 1024));
        fs.readSync(fd, head, 0, head.length, 0);
        fs.closeSync(fd);
        try {
          tags = readTags(head);
        } catch {
          tags = {};
        }
      }
      tracks.push({ id: 'file:' + id, kind: 'file', file, name: nameFrom(p, tags).slice(0, 120) || 'Morceau', on: true });
    } catch (e) {
      errors.push(path.basename(p) + ' : ' + e.message);
    }
  }
  return { tracks, errors };
}

function read(file) {
  return fs.readFileSync(safeFile(file));
}

function remove(file) {
  try {
    fs.unlinkSync(safeFile(file));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  return true;
}

module.exports = { EXT, importFiles, read, remove, readTags };
