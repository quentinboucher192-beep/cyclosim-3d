// The communes a route goes through, in France: names and outlines of the IGN
// (ADMIN EXPRESS COG CARTO, Licence Ouverte). About ten kilobytes for a route,
// asked for once: the answer stays in <userData>/data/towns.
const { app, net } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const WFS = process.env.CYCLOSIM_WFS_URL || 'https://data.geopf.fr/wfs/ows';
const LAYER = 'ADMINEXPRESS-COG-CARTO.LATEST:commune';
const PART = 100; // points of the line in one request
const SHORT = 6; // points: a commune touched for less than that is left out

async function crossed(line, what = 'nom_officiel,population,geometrie') {
  const at = line.map((p) => `${p[0].toFixed(5)} ${p[1].toFixed(5)}`).join(',');
  const url = `${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${LAYER}&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326&COUNT=300` +
    `&PROPERTYNAME=${what}&CQL_FILTER=${encodeURIComponent(`INTERSECTS(geometrie,LINESTRING(${at}))`)}`;
  const r = await net.fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'CycloSim3D/' + app.getVersion() } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return (await r.json()).features || [];
}

// f: [{ id, properties, geometry }] -> [{ name, people, polys, box }]
function shapes(features) {
  const out = new Map();
  for (const f of features) {
    const g = f.geometry, p = f.properties || {};
    if (!g || !p.nom_officiel || out.has(f.id)) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const q of polys) for (const [x, y] of q[0]) (box[0] = Math.min(box[0], x)), (box[1] = Math.min(box[1], y)), (box[2] = Math.max(box[2], x)), (box[3] = Math.max(box[3], y));
    out.set(f.id, { name: String(p.nom_officiel).slice(0, 80), people: Number(p.population) || 0, polys, box });
  }
  return [...out.values()];
}

function inRing(r, x, y) {
  let on = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) on = !on;
  }
  return on;
}
const holds = (t, x, y) => x >= t.box[0] && x <= t.box[2] && y >= t.box[1] && y <= t.box[3] && t.polys.some((q) => inRing(q[0], x, y) && !q.slice(1).some((h) => inRing(h, x, y)));

// Which commune each point is in -> [[first point, name, people], ...] in the order
// of the line; the name is '' where there is none (abroad, on a lake).
function runs(pts, towns) {
  let list = [], last = null;
  pts.forEach(([la, lo], i) => {
    const t = last && holds(last, lo, la) ? last : towns.find((q) => holds(q, lo, la)) || null;
    if (!i || t !== last) list.push([i, t]);
    last = t;
  });
  // a road along a boundary goes from one side to the other: the long stays only
  const long = (k) => (k + 1 < list.length ? list[k + 1][0] : pts.length) - list[k][0] >= SHORT;
  const kept = list.filter((q, k) => long(k));
  list = kept.length ? kept : list.slice(0, 1);
  return list.filter((q, k) => !k || q[1] !== list[k - 1][1]).map(([i, t]) => [i, t ? t.name : '', t ? t.people : 0]);
}

const dir = () => path.join(app.getPath('userData'), 'data', 'towns');

// pts: [[lat, lon], ...] at even distances (about 40 m)
async function along(pts) {
  pts = (Array.isArray(pts) ? pts : []).slice(0, 30000).map((p) => [Number(p[0]), Number(p[1])]);
  if (pts.length < 2 || pts.some((p) => !(Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180))) return [];
  const key = crypto.createHash('sha1').update(pts.map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join(';')).digest('hex');
  const file = path.join(dir(), key + '.json');
  try {
    const had = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(had)) return had;
  } catch {}
  const parts = [], line = pts.filter((p, i) => i % 5 === 0 || i === pts.length - 1);
  for (let i = 0; i < line.length - 1; i += PART - 1) parts.push(line.slice(i, i + PART));
  const found = [];
  const ask = async (list) => {
    for (let i = 0; i < list.length; i += 3) for (const f of await Promise.all(list.slice(i, i + 3).map((l) => crossed(l)))) found.push(...f);
  };
  await ask(parts);
  let list = runs(pts, shapes(found));
  // (a corner cut by the lighter line: the stretches without a name, point by point)
  const holes = found.length ? list.map((q, k) => [q, k + 1 < list.length ? list[k + 1][0] : pts.length]).filter(([q]) => !q[1]).slice(0, 6).map(([q, end]) => pts.slice(q[0], Math.min(end, q[0] + PART))) : [];
  if (holes.some((h) => h.length > 1)) {
    await ask(holes.filter((h) => h.length > 1));
    list = runs(pts, shapes(found));
  }
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(list));
  return list;
}

// The commune of each of a few places, in one request -> [[name, people] or null, …]
async function at(pts) {
  pts = (Array.isArray(pts) ? pts : []).slice(0, 90).map((p) => [Number(p[0]), Number(p[1])]);
  if (!pts.length || pts.some((p) => !(Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180))) return [];
  const url = `${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${LAYER}&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326&COUNT=100` +
    `&PROPERTYNAME=nom_officiel,population,geometrie&CQL_FILTER=${encodeURIComponent(`INTERSECTS(geometrie,MULTIPOINT(${pts.map((p) => `(${p[0].toFixed(3)} ${p[1].toFixed(3)})`).join(',')}))`)}`;
  const r = await net.fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'CycloSim3D/' + app.getVersion() } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const towns = shapes((await r.json()).features || []);
  return pts.map((p) => {
    const t = towns.find((q) => holds(q, p[1], p[0]));
    return t ? [t.name, t.people] : null;
  });
}

module.exports = { along, at, runs, shapes, crossed, holds };
