// Test tile server: real Terrarium elevation tiles (fetched once with curl,
// cached on disk) and SIMULATED imagery tiles coloured from the elevation.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { execFileSync } = require('child_process');
const CACHE = '/tmp/claude-0/s/259764356174/scratchpad/tiles-cache';
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); }
function encodePng(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function decodePng(buf) {
  let p = 8, w, h, ct, idat = [];
  while (p < buf.length) { const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len); if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } if (type === 'IDAT') idat.push(d); p += 12 + len; }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), out = Buffer.alloc(w * h * bpp), st = w * bpp;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)], line = raw.subarray(y * (st + 1) + 1, (y + 1) * (st + 1));
    for (let x = 0; x < st; x++) {
      const a = x >= bpp ? out[y * st + x - bpp] : 0, b = y ? out[(y - 1) * st + x] : 0, c = x >= bpp && y ? out[(y - 1) * st + x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1; else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * st + x] = v & 255;
    }
  }
  return { w, h, bpp, data: out };
}
function demTile(z, x, y) {
  const f = path.join(CACHE, 'dem', `${z}-${x}-${y}.png`);
  if (!fs.existsSync(f)) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    execFileSync('curl', ['-sf', '-o', f, `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`]);
  }
  return fs.readFileSync(f);
}
const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function imgTile(z, x, y) {
  // simulated imagery: elevation of the parent DEM tile -> fields, forests, rock, snow
  const dz = Math.min(z, 13), sh = z - dz, dx = x >> sh, dy = y >> sh;
  const dem = decodePng(demTile(dz, dx, dy));
  const W = 256, rgb = Buffer.alloc(W * W * 3), sub = 1 << sh, ox = (x - (dx << sh)) * (256 / sub), oy = (y - (dy << sh)) * (256 / sub);
  const elev = (px, py) => { const i = (Math.min(255, Math.max(0, py)) * dem.w + Math.min(255, Math.max(0, px))) * dem.bpp; return dem.data[i] * 256 + dem.data[i + 1] + dem.data[i + 2] / 256 - 32768; };
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const px = Math.floor(ox + i / sub), py = Math.floor(oy + j / sub), e = elev(px, py);
    const slope = Math.abs(elev(px + 1, py) - elev(px - 1, py)) + Math.abs(elev(px, py + 1) - elev(px, py - 1));
    const gx = ((x << 8) + i) >> Math.max(0, z - 10), gy = ((y << 8) + j) >> Math.max(0, z - 10);
    const field = hash(gx >> 1, gy >> 1);
    let c;
    if (e > 2500) c = [228, 232, 236];
    else if (e > 1900 || slope > 160) c = [128, 122, 110];
    else if (e > 1500) c = [104, 122, 70];
    else if (e > 420 || slope > 40 || field < 0.25) c = [38 + field * 14, 64 + field * 16, 36];
    else c = field < 0.5 ? [120, 150, 70] : field < 0.75 ? [176, 168, 104] : [146, 120, 86];
    const n = (hash(gx * 7 + i, gy * 13 + j) - 0.5) * 14;
    rgb[(j * W + i) * 3] = Math.max(0, Math.min(255, c[0] + n)); rgb[(j * W + i) * 3 + 1] = Math.max(0, Math.min(255, c[1] + n)); rgb[(j * W + i) * 3 + 2] = Math.max(0, Math.min(255, c[2] + n));
  }
  return encodePng(W, W, rgb);
}
// real photo tiles (IGN orthophotos, EOX Sentinel-2) proxied and cached on disk
const { execFile } = require('child_process');
const PHOTO = {
  ign: (z, x, y) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&FORMAT=image/jpeg`,
  s2: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`,
};
function photoTile(s, z, x, y, cb) {
  const f = path.join(CACHE, s, `${z}-${x}-${y}.jpg`);
  if (fs.existsSync(f)) return cb(null, fs.readFileSync(f));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  execFile('curl', ['-sf', '--retry', '2', '-o', f + '.part', PHOTO[s](z, x, y)], (e) => {
    if (e) return cb(e);
    fs.renameSync(f + '.part', f);
    cb(null, fs.readFileSync(f));
  });
}
// IGN BD TOPO buildings / place names, built with the app's own module
// (of the project under test, so that its map tiles are those of the application)
const vectiles = require([process.argv[2], '/tmp/claude-0/s/259764356174/scratchpad/snap/r321'].map((d) => d + '/src/main/vectiles.js').find((f) => fs.existsSync(f)));
const curlText = (u) => new Promise((res, rej) => execFile('curl', ['-sf', '--retry', '2', '-m', '90', u], { maxBuffer: 1 << 28 }, (e, out) => (e ? rej(e) : res(out))));
const vecPending = new Map();
function vecTile(z, x, y, cb) {
  const f = path.join(CACHE, 'vec', `${z}-${x}-${y}.json`);
  // (kept only if it is as new as those the project makes: an older one has neither the lanes nor the fields,
  // and the same scene was drawn with or without them according to the copy at hand)
  if (fs.existsSync(f) && (process.env.VEC_V1 || +(/^\{"v":(\d+)/.exec(fs.readFileSync(f, 'latin1').slice(0, 12)) || [])[1] >= vectiles.VEC_VERSION)) return cb(null, fs.readFileSync(f));
  const k = f;
  if (!vecPending.has(k)) vecPending.set(k, vectiles.buildVecTile(z, x, y, async (u) => { const t = await curlText(u); return { json: JSON.parse(t), bytes: Buffer.byteLength(t) }; }).then(({ data }) => {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify(data));
    return fs.readFileSync(f);
  }).finally(() => vecPending.delete(k)));
  vecPending.get(k).then((b) => cb(null, b), (e) => cb(e));
}
let requests = 0;
function handle(req, res) {
  const v = req.url.match(/^\/tiles\/vec\/(\d+)\/(\d+)\/(\d+)\.json/);
  if (v) {
    requests++;
    vecTile(+v[1], +v[2], +v[3], (e, body) => {
      if (e) { res.writeHead(502); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': body.length });
      res.end(req.method === 'HEAD' ? undefined : body);
    });
    return true;
  }
  const p = req.url.match(/^\/tiles\/(ign|s2)\/(\d+)\/(\d+)\/(\d+)\.jpg/);
  if (p) {
    requests++;
    photoTile(p[1], +p[2], +p[3], +p[4], (e, body) => {
      if (e) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': body.length });
      res.end(req.method === 'HEAD' ? undefined : body);
    });
    return true;
  }
  const m = req.url.match(/^\/tiles\/(dem|img)\/(\d+)\/(\d+)\/(\d+)\.png/);
  if (!m) return false;
  requests++;
  try {
    const body = m[1] === 'dem' ? demTile(+m[2], +m[3], +m[4]) : imgTile(+m[2], +m[3], +m[4]);
    res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (e) { res.writeHead(502); res.end(); }
  return true;
}
module.exports = { handle, encodePng, decodePng, count: () => requests };
