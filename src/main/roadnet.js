// The roads around a place, to make loops on them (« Générer une boucle »): the network of
// the BD TOPO of the IGN (Licence Ouverte, France), square by square, one request after the
// other. A square stays on the disk: another loop from there asks for nothing.
const { app, net } = require('electron');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { promisify } = require('util');

const WFS = process.env.CYCLOSIM_WFS_URL || 'https://data.geopf.fr/wfs/ows';
const PAGE = 5000, PAGES = 6; // (the service gives no more in one answer; answers for one square)
const APART = process.env.CYCLOSIM_WFS_URL ? 20 : 1100; // ms from one request to the next: one a second is what the service allows
const WIDE = 0.25, HIGH = 0.2, NEAR = 0.02; // degrees: a square (about 19 x 22 km), and half of the one around the start (2 km)
const DAYS = 90, KEEP = 400, MOST = 60; // days on the disk, files, squares in one go
const PROPS = 'nature,importance,cpx_numero,largeur_de_chaussee,sens_de_circulation,urbain,vitesse_moyenne_vl,position_par_rapport_au_sol,periode_de_fermeture,acces_vehicule_leger,prive,etat_de_l_objet,geometrie';
const PAVED = "nature IN ('Route à 1 chaussée','Route à 2 chaussées','Rond-point','Bretelle')";
// far from the start: the roads that go somewhere; around it: all those with a surface
const MAIN = `${PAVED} AND (importance IN ('2','3') OR (importance='4' AND (cpx_numero IS NOT NULL OR nature='Rond-point' OR (urbain=false AND largeur_de_chaussee>=4.5))) OR (importance='5' AND urbain=false AND largeur_de_chaussee>=4.5))`;
const ALL = `${PAVED} AND importance IN ('2','3','4','5')`;
const NATURE = { 'Route à 1 chaussée': 1, 'Route à 2 chaussées': 2, 'Rond-point': 3, Bretelle: 4 };

const gzip = promisify(zlib.gzip), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const dir = () => path.join(app.getPath('userData'), 'data', 'roadnet');
const jobs = new Map(); // job -> { stop, ac }
let last = 0, line = Promise.resolve();

// One request at a time, whoever asks, and not too soon after the one before
function ask(url, job) {
  const run = line.then(async () => {
    for (let i = 0; ; i++) {
      await wait(Math.max(0, last + APART - Date.now()));
      if (job.stop) throw new Error('Arrêté');
      last = Date.now();
      job.calls++;
      const ac = (job.ac = new AbortController()), timer = setTimeout(() => ac.abort(), 60000);
      let r = null;
      try {
        r = await net.fetch(url, { signal: ac.signal, headers: { 'User-Agent': 'CycloSim3D/' + app.getVersion() } });
        if (r.ok) return await r.json();
      } catch (e) {
        if (job.stop) throw new Error('Arrêté');
        if (i >= 1) throw new Error(net.isOnline() ? 'silent' : 'offline');
      } finally {
        clearTimeout(timer);
      }
      if (r && r.status !== 429 && r.status < 500) throw new Error('refused');
      if (i >= 2) throw new Error(r && r.status === 429 ? 'busy' : 'silent');
      await wait(Math.min(20000, Math.max((r && +r.headers.get('retry-after') * 1000) || 0, 3000 * (i + 1))));
    }
  });
  line = run.catch(() => {});
  return run;
}

// A road of the answer -> [id, importance, width (dm), number, nature, way, town, km/h, level,
// winter, positions (millionths of a degree and decimetres, each from the one before)]
function row(f) {
  const p = f.properties || {}, g = f.geometry, kind = NATURE[p.nature];
  if (!kind || !g || p.prive === true || (p.etat_de_l_objet && p.etat_de_l_objet !== 'En service')) return null;
  if (p.acces_vehicule_leger && p.acces_vehicule_leger !== 'Libre') return null;
  const c = g.type === 'LineString' ? g.coordinates : g.type === 'MultiLineString' ? g.coordinates[0] : null;
  if (!c || c.length < 2) return null;
  const at = [];
  let x = 0, y = 0, z = 0;
  for (const q of c) {
    const a = Math.round(q[0] * 1e6), b = Math.round(q[1] * 1e6), h = q[2] > -100 && q[2] < 5000 ? Math.round(q[2] * 10) : -9999;
    at.push(a - x, b - y, h - z);
    (x = a), (y = b), (z = h);
  }
  const way = p.sens_de_circulation === 'Sens direct' ? 1 : p.sens_de_circulation === 'Sens inverse' ? -1 : 0, level = parseInt(p.position_par_rapport_au_sol, 10) || 0;
  return [String(f.id).replace(/^.*\./, ''), +p.importance, Math.round((p.largeur_de_chaussee || 0) * 10), p.cpx_numero || '', kind, way, p.urbain ? 1 : 0, p.vitesse_moyenne_vl || 0, level, /hiver/i.test(p.periode_de_fermeture || '') ? 1 : 0, at];
}

async function square(box, want, job) {
  const rows = [];
  for (let n = 0; n < PAGES; n++) {
    const cql = `BBOX(geometrie,${box.map((v) => v.toFixed(4)).join(',')},'EPSG:4326') AND ${want}`;
    const d = await ask(`${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:troncon_de_route&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326&COUNT=${PAGE}&STARTINDEX=${n * PAGE}&SORTBY=cleabs&PROPERTYNAME=${PROPS}&CQL_FILTER=${encodeURIComponent(cql)}`, job);
    if (!Array.isArray(d.features)) throw new Error('refused');
    for (const f of d.features) {
      const r = row(f);
      if (r) rows.push(r);
    }
    if (d.features.length < PAGE) break;
  }
  return rows;
}

// The oldest files go when there are too many of them
async function tidy() {
  const list = await Promise.all((await fs.promises.readdir(dir()).catch(() => [])).map(async (n) => ({ n, at: (await fs.promises.stat(path.join(dir(), n)).catch(() => ({ mtimeMs: 0 }))).mtimeMs })));
  for (const f of list.sort((a, b) => b.at - a.at).slice(KEEP)) await fs.promises.rm(path.join(dir(), f.n), { force: true }).catch(() => {});
}

/**
 * keys: 'x_y' (a square of the grid) or 'd_lat_lon' (all the roads around a start).
 * -> { squares: [bytes (gzip of the rows)], calls }; step({ job, done, all, calls }) as they come
 */
async function squares(id, keys, step = () => {}) {
  if (!Array.isArray(keys) || !keys.length || keys.length > MOST) throw new Error('Zone invalide');
  const list = keys.map((k) => {
    const m = /^(d_)?(-?\d{1,5})_(-?\d{1,5})$/.exec(k);
    if (!m) throw new Error('Zone invalide');
    const a = +m[2], b = +m[3];
    // (the start: hundredths of a degree)
    return m[1] ? { k, want: ALL, box: [b / 100 - NEAR * 1.4, a / 100 - NEAR, b / 100 + NEAR * 1.4, a / 100 + NEAR] } : { k, want: MAIN, box: [a * WIDE, b * HIGH, (a + 1) * WIDE, (b + 1) * HIGH] };
  });
  const job = { stop: false, ac: null, calls: 0 }, out = [];
  jobs.set(String(id), job);
  try {
    await fs.promises.mkdir(dir(), { recursive: true });
    for (const q of list) {
      if (job.stop) throw new Error('Arrêté');
      const file = path.join(dir(), `v1_${q.k}.gz`), had = await fs.promises.stat(file).catch(() => null);
      let bytes = null;
      if (had && had.size && Date.now() - had.mtimeMs < DAYS * 864e5) bytes = await fs.promises.readFile(file).catch(() => null);
      if (!bytes) {
        try {
          bytes = await gzip(JSON.stringify(await square(q.box, q.want, job)));
          await fs.promises.writeFile(`${file}.tmp`, bytes).then(() => fs.promises.rename(`${file}.tmp`, file)).catch(() => {});
        } catch (e) {
          // (an old square is better than none)
          bytes = had && had.size && e.message !== 'Arrêté' ? await fs.promises.readFile(file).catch(() => null) : null;
          if (!bytes) throw e;
        }
      }
      out.push(bytes);
      step({ job: String(id), done: out.length, all: list.length, calls: job.calls });
    }
    if (job.calls) tidy().catch(() => {});
    return { squares: out, calls: job.calls };
  } finally {
    jobs.delete(String(id));
  }
}

function stop(id) {
  const job = jobs.get(String(id));
  if (!job) return;
  job.stop = true;
  if (job.ac) job.ac.abort();
}

// The roads under a line, [[lat, lon], …] (some 8 km): what the sheet of a route counts.
// -> [[id, nature, importance, width (m) or null, [lat, lon, lat, lon, …]], …]
async function under(id, line) {
  const ok = Array.isArray(line) && line.length > 1 && line.length <= 400 && line.every((p) => Array.isArray(p) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180);
  if (!ok) throw new Error('Zone invalide');
  const job = { stop: false, ac: null, calls: 0 }, rows = [];
  jobs.set(String(id), job);
  try {
    const cql = `DWITHIN(geometrie,SRID=4326;LINESTRING(${line.map((p) => `${(+p[1]).toFixed(5)} ${(+p[0]).toFixed(5)}`).join(',')}),30,meters)`;
    const d = await ask(`${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:troncon_de_route&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326&COUNT=${PAGE}&PROPERTYNAME=nature,importance,largeur_de_chaussee,etat_de_l_objet,geometrie&CQL_FILTER=${encodeURIComponent(cql)}`, job);
    if (!Array.isArray(d.features)) throw new Error('refused');
    for (const f of d.features) {
      const p = f.properties || {}, g = f.geometry, c = !g ? null : g.type === 'LineString' ? g.coordinates : g.type === 'MultiLineString' ? g.coordinates[0] : null;
      if (!c || c.length < 2 || !p.nature || (p.etat_de_l_objet && p.etat_de_l_objet !== 'En service')) continue;
      rows.push([String(f.id).replace(/^.*\./, ''), String(p.nature), +p.importance || 0, +p.largeur_de_chaussee || null, c.flatMap((q) => [q[1], q[0]])]);
    }
    return rows;
  } finally {
    jobs.delete(String(id));
  }
}

module.exports = { squares, under, stop, WIDE, HIGH };
