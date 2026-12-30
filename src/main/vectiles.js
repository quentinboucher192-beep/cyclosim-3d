// Map data of France from the IGN BD TOPO (Licence Ouverte), by web-mercator
// tile (zoom 14): buildings (outline, wall height, roof height, use), named
// places (villages, hamlets) and mountain passes. Stored compact:
//   { v: 2, o: [west, north], b: [[wall, roof, use, nature, dx0, dy0, dx1, dy1, ...], ...],
//     n: [[name, lat, lon, importance], ...], c: [[name, lat, lon], ...],
//     w: [[id, kind, dx0, dy0, ...], ...] (rivers, lakes),
//     r: [[id, kind, width (dm), level, dx0, dy0, ...], ...] (roads, v2),
//     f: [[crop, dx0, dy0, ...], ...] (what is sown in the fields, v3) }
// where dx / dy are the offsets of the outline points from the tile's
// north-west corner in millionths of a degree.
const WFS = process.env.CYCLOSIM_WFS_URL || 'https://data.geopf.fr/wfs/ows';
const PAGE = 5000;
// v2: + roads. A v1 tile is still read (buildings, rivers) but downloaded
// again by an update of the relief. v3: + the fields. v4: + the lanes of the roads.
const VEC_VERSION = 4;

function tileBBox(z, x, y) {
  const n = 2 ** z;
  const lat = (yy) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * yy) / n))) * 180) / Math.PI;
  return { w: (x / n) * 360 - 180, e: ((x + 1) / n) * 360 - 180, n: lat(y), s: lat(y + 1) };
}

function wfsUrl(layer, bb, props, start = 0, hits = false) {
  return (
    `${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${layer}` +
    (hits ? '&RESULTTYPE=hits' : `&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326&COUNT=${PAGE}&STARTINDEX=${start}`) +
    `&BBOX=${bb.s.toFixed(7)},${bb.w.toFixed(7)},${bb.n.toFixed(7)},${bb.e.toFixed(7)},urn:ogc:def:crs:EPSG::4326` +
    (props && !hits ? `&PROPERTYNAME=${props}` : '')
  );
}

const USE = { Résidentiel: 'R', Agricole: 'A', 'Commercial et services': 'C', Industriel: 'I', Religieux: 'E', Sportif: 'S', Annexe: 'X' };
const NATURE = { Eglise: 'e', Chapelle: 'e', 'Tour, donjon': 't', Château: 'k', Serre: 's', Silo: 'o', 'Industriel, agricole ou commercial': 'i', 'Arc de triomphe': 'a', Fort: 'k', 'Monument': 'm' };

function outerRing(geom) {
  if (!geom) return null;
  if (geom.type === 'Polygon') return geom.coordinates[0];
  if (geom.type === 'MultiPolygon') {
    let best = null, ba = -1;
    for (const poly of geom.coordinates) {
      const r = poly[0];
      let a = 0;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
      if (Math.abs(a) > ba) {
        ba = Math.abs(a);
        best = r;
      }
    }
    return best;
  }
  return null;
}

function centroid(r) {
  let x = 0, y = 0;
  const n = r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.length - 1 : r.length;
  for (let i = 0; i < n; i++) {
    x += r[i][0];
    y += r[i][1];
  }
  return [x / n, y / n];
}

function compactBuilding(f, bb) {
  const p = f.properties || {};
  const r = outerRing(f.geometry);
  if (!r || r.length < 4) return null;
  const [cx, cy] = centroid(r);
  // keep each building in one tile only (the one holding its centre)
  if (cx < bb.w || cx >= bb.e || cy <= bb.s || cy > bb.n) return null;
  const sol = p.altitude_minimale_sol, t0 = p.altitude_minimale_toit, t1 = p.altitude_maximale_toit;
  let wall = Number.isFinite(t0) && Number.isFinite(sol) && t0 - sol > 1.5 ? t0 - sol : Number.isFinite(p.hauteur) && p.hauteur > 1.5 ? p.hauteur : 0;
  let roof = Number.isFinite(t1) && Number.isFinite(t0) ? t1 - t0 : -1;
  wall = Math.round(Math.min(wall, 150) * 10) / 10;
  roof = roof < 0 ? -1 : Math.round(Math.min(roof, 20) * 10) / 10;
  const out = [wall, roof, USE[p.usage_1] || 'U', NATURE[p.nature] || ''];
  const n = r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.length - 1 : r.length;
  for (let i = 0; i < n; i++) out.push(Math.round((r[i][0] - bb.w) * 1e6), Math.round((bb.n - r[i][1]) * 1e6));
  return out;
}

// Roads (BD TOPO "tronçons de route"): kind 1 road, 2 dual carriageway,
// 3 roundabout, 4 slip road, 5 motorway, 6 gravel road, 7 track, 8 cycle path.
// Paths and stairs are left out. width: carriageway in decimetres (0: unknown);
// level: -1 tunnel, 0 ground, 1 bridge. Its number of lanes, when the map has it,
// is kept with the kind: kind + 10 x lanes (none in the tiles of before).
const ROAD_KIND = { 'Route à 1 chaussée': 1, 'Route à 2 chaussées': 2, 'Rond-point': 3, Bretelle: 4, 'Type autoroutier': 5, 'Route empierrée': 6, Chemin: 7, 'Piste cyclable': 8 };
const ROAD_W = { 1: 55, 2: 70, 3: 70, 4: 45, 5: 75, 6: 35, 7: 28, 8: 25 };

function compactRoad(f, bb) {
  const p = f.properties || {};
  const kind = ROAD_KIND[p.nature];
  if (!kind || p.fictif === true || (p.etat_de_l_objet && p.etat_de_l_objet !== 'En service')) return null;
  const g = f.geometry;
  const lines = !g ? [] : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
  const out = [];
  const lvl = Math.max(-1, Math.min(1, Math.round(Number(p.position_par_rapport_au_sol) || 0)));
  let w = Number(p.largeur_de_chaussee);
  w = Number.isFinite(w) && w >= 2 && w <= 30 ? Math.round(w * 10) : ROAD_W[kind] * (kind <= 2 && Number(p.nombre_de_voies) >= 3 ? 1.5 : 1) | 0;
  const lanes = kind === 3 || kind > 5 ? 0 : Math.max(0, Math.min(9, Math.round(Number(p.nombre_de_voies)) || 0));
  lines.forEach((ln, k) => {
    if (!ln || ln.length < 2) return;
    const r = [String(f.id || p.cleabs || '') + (k ? '/' + k : ''), kind + 10 * lanes, w, lvl];
    for (const c of ln) r.push(Math.round((c[0] - bb.w) * 1e6), Math.round((bb.n - c[1]) * 1e6));
    out.push(r);
  });
  return out;
}

// What the farmers sowed in each field (RPG, the graphic register of the parcels,
// Licence Ouverte): w wheat, barley and the like, c rape, m maize, s sunflower,
// v vineyard, g sown meadow, p pasture. The other ones are left out.
const CROP = { v: 'VRC VRT VRN', m: 'MIS MIE MID', s: 'TRN', c: 'CZH CZP CZA', w: 'BTH BTP BTA BDH BDP BDT BTN ORH ORP ORA TTH TTP TTA SGH SGP SGA AVH AVP AVA EPE MCR MCS', g: 'PTR LUZ TRE LDH LDP MLG SAI RGA', p: 'PPH' };
const CROP_OF = new Map(Object.entries(CROP).flatMap(([k, l]) => l.split(' ').map((c) => [c, k])));

function compactField(f, bb) {
  const crop = CROP_OF.get((f.properties || {}).code_cultu), r = crop && outerRing(f.geometry);
  if (!r || r.length < 4) return null;
  // (in the one tile that holds its centre)
  const [cx, cy] = centroid(r);
  if (cx < bb.w || cx >= bb.e || cy <= bb.s || cy > bb.n) return null;
  const out = [crop], n = r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.length - 1 : r.length;
  for (let i = 0; i < n; i++) out.push(Math.round((r[i][0] - bb.w) * 1e6), Math.round((bb.n - r[i][1]) * 1e6));
  return out;
}

// getJson(url) -> { json, bytes } (bytes received from the network)
async function buildVecTile(z, x, y, getJson) {
  const bb = tileBBox(z, x, y);
  let bytes = 0;
  const b = [];
  for (let start = 0; start < 200000; start += PAGE) {
    const { json, bytes: nb } = await getJson(wfsUrl('BDTOPO_V3:batiment', bb, 'geometrie,hauteur,altitude_minimale_sol,altitude_minimale_toit,altitude_maximale_toit,usage_1,nature', start));
    bytes += nb;
    const fs = (json && json.features) || [];
    for (const f of fs) {
      const c = compactBuilding(f, bb);
      if (c) b.push(c);
    }
    if (fs.length < PAGE) break;
  }
  const n = [];
  {
    const { json, bytes: nb } = await getJson(wfsUrl('BDTOPO_V3:zone_d_habitation', bb, 'toponyme,nature,importance,geometrie'));
    bytes += nb;
    for (const f of (json && json.features) || []) {
      const p = f.properties || {};
      if (!p.toponyme || /Ruines|Grange/.test(p.nature || '')) continue;
      const r = outerRing(f.geometry);
      const c = r ? centroid(r) : f.geometry && f.geometry.type === 'Point' ? f.geometry.coordinates : null;
      if (!c) continue;
      n.push([p.toponyme, Math.round(c[1] * 1e6) / 1e6, Math.round(c[0] * 1e6) / 1e6, Number(p.importance) || 5]);
    }
  }
  const c = [];
  {
    const { json, bytes: nb } = await getJson(wfsUrl('BDTOPO_V3:detail_orographique', bb, 'toponyme,nature,geometrie'));
    bytes += nb;
    for (const f of (json && json.features) || []) {
      const p = f.properties || {};
      if (!p.toponyme || p.nature !== 'Col') continue;
      const g = f.geometry;
      const pt = g && g.type === 'Point' ? g.coordinates : g && g.type === 'MultiPoint' ? g.coordinates[0] : null;
      if (!pt) continue;
      c.push([p.toponyme, Math.round(pt[1] * 1e6) / 1e6, Math.round(pt[0] * 1e6) / 1e6]);
    }
  }
  // rivers and lakes (permanent water), whole polygons (deduplicated by id
  // when read: a river crosses many tiles)
  const w = [];
  {
    const { json, bytes: nb } = await getJson(wfsUrl('BDTOPO_V3:surface_hydrographique', bb, 'nature,persistance,position_par_rapport_au_sol,geometrie'));
    bytes += nb;
    for (const f of (json && json.features) || []) {
      const p = f.properties || {};
      if (p.persistance === 'Intermittent') continue;
      // (a stream piped under a street or a square is not seen)
      if (Number(p.position_par_rapport_au_sol) < 0) continue;
      const r = outerRing(f.geometry);
      if (!r || r.length < 4) continue;
      const kind = /Lac|Retenue|Réservoir|Plan d'eau|Mare/i.test(p.nature || '') ? 'l' : 'r';
      const out = [String(f.id || ''), kind];
      const m = r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.length - 1 : r.length;
      for (let i = 0; i < m; i++) out.push(Math.round((r[i][0] - bb.w) * 1e6), Math.round((bb.n - r[i][1]) * 1e6));
      w.push(out);
    }
  }
  // roads, whole lines (deduplicated by id when read)
  const rd = [];
  for (let start = 0; start < 100000; start += PAGE) {
    const { json, bytes: nb } = await getJson(wfsUrl('BDTOPO_V3:troncon_de_route', bb, 'nature,largeur_de_chaussee,nombre_de_voies,position_par_rapport_au_sol,fictif,etat_de_l_objet,geometrie', start));
    bytes += nb;
    const fs = (json && json.features) || [];
    for (const f of fs) {
      const r = compactRoad(f, bb);
      if (r) rd.push(...r);
    }
    if (fs.length < PAGE) break;
  }
  // the fields (without them the tile is still good; an update asks again)
  const fd = [];
  let v = VEC_VERSION;
  try {
    for (let start = 0; start < 20000; start += PAGE) {
      const { json, bytes: nb } = await getJson(wfsUrl('RPG.LATEST:parcelles_graphiques', bb, 'code_cultu,geom', start));
      bytes += nb;
      const fs = (json && json.features) || [];
      for (const f of fs) {
        const c = compactField(f, bb);
        if (c) fd.push(c);
      }
      if (fs.length < PAGE) break;
    }
  } catch (e) {
    console.warn('fields', e && e.message);
    v = 2;
  }
  return { data: { v, o: [bb.w, bb.n], b, n, c, w, r: rd, f: fd }, bytes };
}

// Size to download for a tile, from the number of buildings (WFS "hits").
async function estimateVecTile(z, x, y, getText) {
  const bb = tileBBox(z, x, y);
  const xml = await getText(wfsUrl('BDTOPO_V3:batiment', bb, null, 0, true));
  const m = /numberMatched="(\d+)"/.exec(xml || '');
  const nb = m ? +m[1] : 300;
  // ~600 bytes of GeoJSON per building, compressed about 6 times by the
  // server, the roads (~30 kB a tile) and the fields (~20 kB)
  return Math.round(nb * 100 + 58000);
}

module.exports = { buildVecTile, estimateVecTile, tileBBox, VEC_VERSION };
