// The traffic lights and the stop signs of France and of the regions beside it
// (© the contributors of OpenStreetMap, ODbL; by way of Overture Maps), kept in the
// application: assets/signs/signs.bin.br, made by tools/signs. Nothing is asked for
// on the network.
//   "FST1", number of squares; for each one: key, number of signs; then the signs of
//   the squares, one after the other: x, y in the square (16 bits each), what it is.
// A square is a tenth of a degree. What it is: 128 for a light, plus the direction one
// rides in when it applies (in steps of 3°), 120: from everywhere, 121: both ways.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const FILE = path.join(__dirname, '../../assets/signs/signs.bin.br');
const REST = 60000; // ms, then its memory is given back
let book = null, timer = 0;

function open() {
  clearTimeout(timer);
  timer = setTimeout(() => (book = null), REST);
  if (timer.unref) timer.unref();
  if (book) return book;
  const buf = zlib.brotliDecompressSync(fs.readFileSync(FILE));
  if (buf.toString('latin1', 0, 4) !== 'FST1') throw new Error('signs');
  const n = buf.readUInt32LE(4), at = new Map();
  let off = 8 + 8 * n;
  for (let i = 0; i < n; i++) {
    const count = buf.readUInt32LE(12 + 8 * i);
    at.set(buf.readUInt32LE(8 + 8 * i), [off, count]);
    off += 5 * count;
  }
  return (book = { buf, at });
}

/** boxes: [[south, west, north, east]] -> [lat, lon, what, …], each sign once */
function within(boxes) {
  if (!Array.isArray(boxes) || boxes.length > 5000) return [];
  const { buf, at } = open(), squares = new Map(), out = [];
  for (const b of boxes) {
    if (!Array.isArray(b) || !b.every(Number.isFinite)) continue;
    const [s, w, n, e] = b;
    if (n - s > 3 || e - w > 4) continue;
    for (let y = Math.floor((s + 90) * 10); y <= Math.floor((n + 90) * 10); y++) {
      for (let x = Math.floor((w + 180) * 10); x <= Math.floor((e + 180) * 10); x++) {
        const key = y * 4096 + x;
        if (at.has(key)) squares.get(key)?.push(b) || squares.set(key, [b]);
      }
    }
  }
  for (const [key, list] of squares) {
    const [off, count] = at.get(key), y0 = Math.floor(key / 4096) / 10 - 90, x0 = (key % 4096) / 10 - 180;
    for (let i = 0; i < count; i++) {
      const p = off + 5 * i, lon = x0 + buf.readUInt16LE(p) / 655350, lat = y0 + buf.readUInt16LE(p + 2) / 655350;
      if (list.some((b) => lat >= b[0] && lat <= b[2] && lon >= b[1] && lon <= b[3])) out.push(lat, lon, buf[p + 4]);
    }
  }
  return out;
}

module.exports = { within };
