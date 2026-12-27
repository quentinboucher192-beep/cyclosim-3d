// The roads between two points, the altitudes along them and the place of a town,
// for the GPX drawn on the map: services of the Géoplateforme (IGN, France).
const { app, net } = require('electron');
const BASE = process.env.CYCLOSIM_GEO_URL || 'https://data.geopf.fr';

async function json(url, opts = {}, ms = 12000) {
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), ms);
  try {
    const r = await net.fetch(BASE + url, { ...opts, signal: ac.signal, headers: { 'User-Agent': 'CycloSim3D/' + app.getVersion(), ...opts.headers } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}
const deg = (v, most) => {
  if (!Number.isFinite(v) || Math.abs(v) > most) throw new Error('Position invalide');
  return v.toFixed(6);
};
const at = (p) => `${deg(p[1], 180)},${deg(p[0], 90)}`;

// a, b: [lat, lon] -> [[lat, lon], …] by the roads (ways: also the paths)
async function road(a, b, ways = false) {
  const r = await json(`/navigation/itineraire?resource=bdtopo-osrm&start=${at(a)}&end=${at(b)}&profile=${ways ? 'pedestrian' : 'car'}&optimization=shortest&getSteps=false`);
  return ((r.geometry && r.geometry.coordinates) || []).map((c) => [c[1], c[0]]);
}

// Through all these points, in their order; quick: by the main roads, else by the
// shortest ones. Never by a motorway.
async function loop(pts, quick = false) {
  if (!Array.isArray(pts) || pts.length < 2 || pts.length > 12) throw new Error('Position invalide');
  const never = encodeURIComponent('{"constraintType":"banned","key":"waytype","operator":"=","value":"autoroute"}');
  const r = await json(`/navigation/itineraire?resource=bdtopo-osrm&start=${at(pts[0])}&end=${at(pts[pts.length - 1])}&intermediates=${encodeURIComponent(pts.slice(1, -1).map(at).join('|'))}&profile=car&optimization=${quick ? 'fastest' : 'shortest'}&getSteps=false&constraints=${never}`, {}, 25000);
  return ((r.geometry && r.geometry.coordinates) || []).map((c) => [c[1], c[0]]);
}

// [[lat, lon], …] -> their altitudes (null where there is none)
async function altitudes(pts) {
  const list = (Array.isArray(pts) ? pts : []).slice(0, 20000), out = [];
  for (let i = 0; i < list.length; i += 2000) {
    const c = list.slice(i, i + 2000);
    const r = await json('/altimetrie/1.0/calcul/alti/rest/elevation.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resource: 'ign_rge_alti_wld', lon: c.map((p) => deg(p[1], 180)).join('|'), lat: c.map((p) => deg(p[0], 90)).join('|'), delimiter: '|', zonly: 'true' }),
    }, 25000);
    for (let k = 0; k < c.length; k++) out.push(r.elevations && r.elevations[k] > -1000 ? r.elevations[k] : null);
  }
  return out;
}

async function find(text) {
  const r = await json(`/geocodage/search?index=address&limit=5&q=${encodeURIComponent(String(text).slice(0, 100))}`);
  return (r.features || []).map((f) => ({ name: f.properties.label, about: f.properties.context, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], town: f.properties.type === 'municipality' }));
}

module.exports = { road, loop, altitudes, find };
