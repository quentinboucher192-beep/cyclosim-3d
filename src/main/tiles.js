// Map tiles for the 3D terrain: real relief (elevation tiles) and satellite
// imagery, downloaded once and kept in <userData>/tiles/<source>/z/x/y.
const { app, net } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const vectiles = require('./vectiles');

// Elevation: "Terrain Tiles" (Mapzen / AWS Open Data), Terrarium PNG encoding.
const DEM_URL = process.env.CYCLOSIM_DEM_URL || 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
// Photos: IGN aerial photos (France, Licence Ouverte), Sentinel-2 cloudless
// 2016 by EOX (CC BY 4.0) elsewhere, or the rider's own source.
const IGN_URL = process.env.CYCLOSIM_IGN_URL || 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/jpeg';
// the map with the roads and the names, for the GPX on the map
const PLAN_URL = process.env.CYCLOSIM_PLAN_URL || 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png';
const IMG_DEFAULT = process.env.CYCLOSIM_S2_URL || 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg';
// Typical sizes, used when the server does not give them.
const AVG = { dem: 130000, ign: 15000, plan: 40000, s2: 30000, custom: 25000, vec: 300000 };
const CONCURRENCY = 6;

function customUrl() {
  const s = store.getSettings() || {};
  const u = process.env.CYCLOSIM_IMG_URL || (s.terrain && s.terrain.imageryUrl) || '';
  return validTemplate(u) ? u : IMG_DEFAULT;
}

function validTemplate(u) {
  return typeof u === 'string' && u.length < 500 && /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(u) && /\{z\}/.test(u) && /\{x\}/.test(u) && /\{y\}/.test(u);
}

function source(kind) {
  if (kind === 'dem') return { url: DEM_URL, dir: 'terrarium', ext: 'png' };
  if (kind === 'ign') return { url: IGN_URL, dir: 'ign-ortho', ext: 'jpg' };
  if (kind === 'plan') return { url: PLAN_URL, dir: 'ign-plan', ext: 'png' };
  if (kind === 's2') return { url: IMG_DEFAULT, dir: 's2cloudless', ext: 'jpg' };
  // buildings and place names (IGN BD TOPO, France)
  if (kind === 'vec') return { vec: true, dir: 'bdtopo', ext: 'json' };
  if (kind === 'custom') {
    const url = customUrl();
    const h = crypto.createHash('sha1').update(url).digest('hex').slice(0, 10);
    return { url, dir: 'img-' + h, ext: 'img' };
  }
  throw new Error('Source inconnue');
}

function root() {
  return path.join(app.getPath('userData'), 'tiles');
}

function check(t) {
  const z = t.z | 0, x = t.x | 0, y = t.y | 0, n = 2 ** z;
  if (z !== t.z || x !== t.x || y !== t.y || z < 0 || z > 19 || x < 0 || y < 0 || x >= n || y >= n) throw new Error('Tuile invalide');
  return { s: t.s, z, x, y };
}

function file(src, t) {
  return path.join(root(), src.dir, String(t.z), String(t.x), t.y + '.' + src.ext);
}

function urlOf(src, t) {
  return src.url.replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y);
}

function has(src, t) {
  try {
    const f = file(src, t);
    if (!src.vec) return fs.statSync(f).size > 0;
    // map data of an older version: to download again (it is still read)
    const fd = fs.openSync(f, 'r');
    const b = Buffer.alloc(16);
    fs.readSync(fd, b, 0, 16, 0);
    fs.closeSync(fd);
    const m = /"v":(\d+)/.exec(b.toString('latin1'));
    return !!m && +m[1] >= vectiles.VEC_VERSION;
  } catch {
    return false;
  }
}

async function getJson(url) {
  const r = await fetchWithTimeout(url, {}, 90000);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const t = await r.text();
  // the server compresses (gzip, ~1/6): count what really came over the network
  const cl = +r.headers.get('content-length');
  return { json: JSON.parse(t), bytes: cl > 0 ? cl : Math.round(Buffer.byteLength(t) / 6.5) };
}

async function getText(url) {
  const r = await fetchWithTimeout(url, {}, 30000);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.text();
}

async function fetchWithTimeout(url, opts = {}, ms = 30000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    return await net.fetch(url, { ...opts, signal: opts.signal ? AbortSignal.any([ac.signal, opts.signal]) : ac.signal, headers: { 'User-Agent': 'CycloSim3D/' + app.getVersion() } });
  } finally {
    clearTimeout(timer);
  }
}

// How much is left to download: count of tiles already cached and an
// estimate of the size of the others (a few HEAD requests per source).
async function estimate(list) {
  const res = { total: 0, cached: 0, missing: 0, bytes: 0, sources: {} };
  const by = {}, had = await hasTiles(list);
  for (const [i, raw] of (list || []).entries()) {
    const t = check(raw);
    res.total++;
    const r = (res.sources[t.s] = res.sources[t.s] || { total: 0, missing: 0, bytes: 0, avg: AVG[t.s] });
    r.total++;
    if (had[i]) res.cached++;
    else {
      res.missing++;
      r.missing++;
      (by[t.s] = by[t.s] || []).push(t);
    }
  }
  // a few sample sizes per zoom level (tiles of the near levels are smaller
  // or larger than the far ones); the estimate errs on the generous side
  const head = async (src, t) => {
    try {
      const r = await fetchWithTimeout(urlOf(src, t), { method: 'HEAD' }, 10000);
      const n = +r.headers.get('content-length');
      return r.ok && n > 0 ? n : null;
    } catch {
      return null;
    }
  };
  for (const [kind, tiles] of Object.entries(by)) {
    const src = source(kind);
    const r = res.sources[kind];
    if (src.vec) {
      const k = Math.min(4, tiles.length);
      const sizes = (
        await Promise.all(
          Array.from({ length: k }, (_, i) => tiles[Math.floor(((i + 0.5) * tiles.length) / k)]).map((t) => vectiles.estimateVecTile(t.z, t.x, t.y, getText).catch(() => null)),
        )
      ).filter((n) => n);
      r.reachable = sizes.length > 0;
      if (sizes.length) r.avg = sizes.reduce((x, y) => x + y, 0) / sizes.length;
      r.bytes = Math.round(r.avg * r.missing * 1.08);
      res.bytes += r.bytes;
      continue;
    }
    const byZ = {};
    for (const t of tiles) (byZ[t.z] = byZ[t.z] || []).push(t);
    const levels = await Promise.all(
      Object.values(byZ).map(async (zt) => {
        const k = Math.min(3, zt.length);
        const sample = [];
        for (let i = 0; i < k; i++) sample.push(zt[Math.floor(((i + 0.5) * zt.length) / k)]);
        const sizes = (await Promise.all(sample.map((t) => head(src, t)))).filter((n) => n);
        return { n: zt.length, sizes };
      }),
    );
    const all = levels.flatMap((L) => L.sizes);
    r.reachable = all.length > 0;
    if (all.length) r.avg = all.reduce((x, y) => x + y, 0) / all.length;
    r.bytes = Math.round(
      levels.reduce((sum, L) => sum + L.n * (L.sizes.length ? L.sizes.reduce((x, y) => x + y, 0) / L.sizes.length : r.avg), 0) * 1.08,
    );
    res.bytes += r.bytes;
  }
  return res;
}

const jobs = new Map();
// The tiles that are coming, for all the jobs: file -> promise. Two routes that
// share a road, two downloads at the same time: each tile is asked for once.
const coming = new Map();

async function download(jobId, list, send) {
  const tiles = (list || []).map(check);
  const job = { canceled: false, stop: new AbortController() };
  jobs.set(jobId, job);
  const st = { jobId, total: tiles.length, done: 0, bytes: 0, failed: 0, failedBy: {}, skipped: 0, answers: 0, none: 0 };
  let last = 0;
  const progress = (force) => {
    const now = Date.now();
    if (force || now - last > 120) {
      last = now;
      send({ ...st });
    }
  };
  let next = 0;
  const worker = async () => {
    while (!job.canceled && next < tiles.length) {
      const t = tiles[next++];
      const src = source(t.s);
      const f = file(src, t);
      while (coming.has(f)) await coming.get(f);
      if (job.canceled) break;
      if (has(src, t)) st.skipped++;
      else {
        let ok = false, come;
        coming.set(f, new Promise((done) => (come = done)));
        for (let attempt = 0; attempt < 3 && !ok && !job.canceled; attempt++) {
          try {
            let buf, nb;
            if (src.vec) {
              const { data, bytes } = await vectiles.buildVecTile(t.z, t.x, t.y, getJson);
              buf = Buffer.from(JSON.stringify(data));
              nb = bytes;
            } else {
              const r = await fetchWithTimeout(urlOf(src, t), { signal: job.stop.signal });
              st.answers++; // (whatever it says: the server can be reached)
              if (r.status === 404) {
                st.none++;
                break; // outside the source's coverage
              }
              if (!r.ok) throw new Error('HTTP ' + r.status);
              buf = Buffer.from(await r.arrayBuffer());
              nb = buf.length;
            }
            if (!buf.length) throw new Error('vide');
            fs.mkdirSync(path.dirname(f), { recursive: true });
            const tmp = f + '.part';
            fs.writeFileSync(tmp, buf);
            fs.renameSync(tmp, f);
            sized = null;
            st.bytes += nb;
            ok = true;
          } catch (e) {
            if (attempt < 2) await new Promise((res) => setTimeout(res, 500 * (attempt + 1)));
          }
        }
        coming.delete(f);
        come();
        if (!ok && !job.canceled) {
          st.failed++;
          st.failedBy[t.s] = (st.failedBy[t.s] || 0) + 1;
        }
      }
      st.done++;
      progress(false);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  jobs.delete(jobId);
  st.canceled = job.canceled;
  progress(true);
  return st;
}

// Stops at once, the requests under way too (a ride may be starting).
function cancel(jobId) {
  const j = jobs.get(jobId);
  if (j) {
    j.canceled = true;
    j.stop.abort();
  }
  return !!j;
}

// Whether each tile is on the computer. Thousands of them for one route: the
// list of each folder is read once, and the rest of the application goes on
// meanwhile. (No tile is written half-way: see download.)
async function hasTiles(list) {
  const kinds = {}, folders = new Map();
  const inFolder = (dir) => {
    if (!folders.has(dir)) folders.set(dir, fs.promises.readdir(dir).then((names) => new Set(names), () => new Set()));
    return folders.get(dir);
  };
  return Promise.all(
    (list || []).map(async (raw) => {
      const t = check(raw), src = kinds[t.s] || (kinds[t.s] = source(t.s)), f = file(src, t);
      if (!(await inFolder(path.dirname(f))).has(path.basename(f))) return false;
      return src.vec ? has(src, t) : true; // (few of them)
    }),
  );
}

// Cached tiles as bytes (null when absent), several at a time.
async function read(list) {
  const kinds = {};
  return Promise.all(
    (list || []).map(async (raw) => {
      const t = check(raw), src = kinds[t.s] || (kinds[t.s] = source(t.s));
      try {
        return new Uint8Array(await fs.promises.readFile(file(src, t)));
      } catch {
        return null;
      }
    }),
  );
}

// (tens of thousands of files: a few at a time, the other calls go in between)
async function dirSize(d) {
  let bytes = 0, files = 0;
  const entries = await fs.promises.readdir(d, { withFileTypes: true }).catch(() => []), plain = entries.filter((e) => !e.isDirectory());
  for (let i = 0; i < plain.length; i += 32) {
    for (const s of await Promise.all(plain.slice(i, i + 32).map((e) => fs.promises.stat(path.join(d, e.name)).catch(() => null)))) {
      if (!s) continue;
      bytes += s.size;
      files++;
    }
  }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const s = await dirSize(path.join(d, e.name));
    bytes += s.bytes;
    files += s.files;
  }
  return { bytes, files };
}

// Counted once, then again after a download or a clearing.
let sized = null;
async function cacheInfo() {
  const mine = (sized = sized || dirSize(root()));
  return { ...(await mine), customUrl: customUrl(), imageryDefault: IMG_DEFAULT, demUrl: DEM_URL };
}

// Every tile on the computer, folder by folder:
// { custom: the folder of the rider's own source, folders: { name: Int32Array
// [z, x, y, bytes, z, x, y, bytes, …] } }
const FOLDER = /^(terrarium|ign-ortho|ign-plan|s2cloudless|bdtopo|img-[0-9a-f]{10})$/;
const EXT = { terrarium: 'png', 'ign-ortho': 'jpg', 'ign-plan': 'png', s2cloudless: 'jpg', bdtopo: 'json' };
const names = (d) => fs.promises.readdir(d).catch(() => []);
async function inventory() {
  const out = {};
  for (const dir of (await names(root())).filter((n) => FOLDER.test(n))) {
    const list = [], end = '.' + (EXT[dir] || 'img');
    for (const z of await names(path.join(root(), dir))) {
      for (const x of /^\d+$/.test(z) ? await names(path.join(root(), dir, z)) : []) {
        const at = path.join(root(), dir, z, x), files = /^\d+$/.test(x) ? (await names(at)).filter((n) => n.endsWith(end) && /^\d+$/.test(n.slice(0, -end.length))) : [];
        for (let i = 0; i < files.length; i += 32) {
          const part = files.slice(i, i + 32), sizes = await Promise.all(part.map((n) => fs.promises.stat(path.join(at, n)).then((s) => s.size, () => 0)));
          part.forEach((n, k) => sizes[k] && list.push(+z, +x, +n.slice(0, -end.length), sizes[k]));
        }
      }
    }
    if (list.length) out[dir] = Int32Array.from(list);
  }
  return { custom: source('custom').dir, folders: out };
}

// Takes tiles away. what: { name of the folder: [z, x, y, z, x, y, …] }
// -> { files, bytes, left } (left: held by another program, or coming right now)
async function remove(what) {
  const out = { files: 0, bytes: 0, left: 0 };
  sized = null;
  for (const [dir, list] of Object.entries(what || {})) {
    if (!FOLDER.test(dir)) throw new Error('Dossier inconnu');
    const ext = EXT[dir] || 'img', all = [], from = new Set();
    for (let i = 0; i + 2 < list.length; i += 3) {
      const t = check({ z: list[i], x: list[i + 1], y: list[i + 2] });
      all.push(file({ dir, ext }, t));
    }
    for (let i = 0; i < all.length; i += 32) {
      await Promise.all(all.slice(i, i + 32).map(async (f) => {
        if (coming.has(f)) return void out.left++;
        try {
          const { size } = await fs.promises.stat(f);
          await fs.promises.unlink(f);
          out.files++;
          out.bytes += size;
          from.add(path.dirname(f));
        } catch (e) {
          if (e.code !== 'ENOENT') out.left++;
        }
      }));
    }
    // (the folders that are empty now; the others refuse)
    for (const d of from) await fs.promises.rmdir(d).catch(() => {});
  }
  sized = null;
  return out;
}

async function clearCache() {
  sized = null;
  await fs.promises.rm(root(), { recursive: true, force: true });
  sized = null;
  return cacheInfo();
}

module.exports = { estimate, download, cancel, read, has: hasTiles, cacheInfo, clearCache, inventory, remove, validTemplate, IMG_DEFAULT };
