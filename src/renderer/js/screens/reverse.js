// A route the other way round: a new one in the library, or a GPX file. The one it
// comes from never changes.
import { api } from '../api.js';
import { sameWay } from '../route/retrack.js';
import { reversedExtras } from '../route/portions.js';
import { miniProfile, Route, routeMeta } from '../route/route.js';
import { toGpx } from '../route/gpx.js';
import { viewAdded } from '../views/manager.js';
import { newId } from '../workout/workout.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum } from '../ui/format.js';

const TAIL = ' (sens inverse)';
export const reverseName = (name) => (name.endsWith(TAIL) ? name.slice(0, -TAIL.length) : name + TAIL);
export const CARE = 'Les sens uniques et les ronds-points ne sont pas vérifiés : regardez le tracé avant de le suivre dehors.';

const WAYS = ['le nord', 'le nord-est', 'l’est', 'le sud-est', 'le sud', 'le sud-ouest', 'l’ouest', 'le nord-ouest'];
/** « vers le nord-ouest », or '' round a loop */
export function headed(route) {
  if (route.closed) return '';
  const a = {}, b = {};
  route.sample(0, a);
  route.sample(route.length, b);
  return `vers ${WAYS[Math.round((Math.atan2(b.x - a.x, -(b.z - a.z)) * 4) / Math.PI + 8) % 8]}`;
}

/** The meta of a route of the library that already goes this way, or null */
async function twin(doc, route, list) {
  const back = doc.points.slice().reverse();
  for (const m of list) {
    if (m.id === doc.id || Math.abs(m.distance - route.length) > 40) continue;
    const d = await api.routes.get(m.id);
    if (d && sameWay(d.points, back)) return m;
  }
  return null;
}

/** Puts it in the library, or finds it there. -> { id, name, distance, ascent, had } */
export async function keepReverse(doc, route) {
  const list = await api.routes.list(), had = await twin(doc, route, list);
  if (had) return { id: had.id, name: had.name, distance: had.distance, ascent: had.ascent, had: true };
  const from = list.find((m) => m.id === doc.id) || {}, id = newId('rt'), name = reverseName(from.name || doc.name), points = doc.points.slice().reverse(), r = new Route({ id, name, points });
  // (the same places: the scenery that was downloaded is there already)
  const land = { ...(doc.terrain ? { terrain: doc.terrain } : {}), ...(doc.gpxEle ? { gpxEle: doc.gpxEle.slice().reverse(), relief: doc.relief } : {}) };
  const next = { id, name, createdAt: new Date().toISOString(), source: 'reverse', points, ...reversedExtras(route, doc), ...land };
  const meta = { ...routeMeta(r), createdAt: next.createdAt, source: 'reverse', prof: miniProfile(r), terrain: next.terrain || null, reliefFromDem: !!next.gpxEle, ...(from.folder ? { folder: from.folder } : {}) };
  await api.routes.save(next, meta);
  viewAdded(meta);
  return { id, name, distance: r.length, ascent: r.stats.ascent, had: false };
}

export async function saveReverseGpx(doc) {
  const name = reverseName(doc.name), safe = name.replace(/[\\/:*?"<>|]/g, '').slice(0, 80) || 'parcours';
  try {
    if (await api.files.save({ title: 'Enregistrer le parcours dans l’autre sens', defaultName: `${safe}.gpx`, filters: [{ name: 'Trace GPX', extensions: ['gpx'] }] }, toGpx(name, doc.points.slice().reverse()))) toast('Fichier GPX enregistré, dans l’autre sens', 'ok');
  } catch (e) {
    toast('Échec de l’enregistrement : ' + (e.message || e), 'error');
  }
}

/** From the library. done(): a route was added */
export async function openReverse(id, done) {
  const doc = await api.routes.get(id);
  if (!doc) return toast('Parcours introuvable', 'error');
  const route = new Route(doc), back = new Route({ id: 'back', name: doc.name, points: doc.points.slice().reverse() }), row = (what, r) => `<div class="turnway-row"><b>${what}</b><span>${headed(r) || 'boucle'}</span><span>${fmtKm(r.length)}</span><span>${fmtNum(r.stats.ascent)} m D+</span></div>`;
  const m = modal({
    title: 'Dans l’autre sens',
    content: `<div class="turnway"><p>Un nouveau parcours est créé. « ${esc(doc.name)} » ne change pas.</p>
      ${row('Sens actuel', route)}${row('Dans l’autre sens', back)}
      <div class="muted small">${CARE}</div>
      <div class="row gap wrap end"><button class="btn" id="rvGpx">${icon('download')} Enregistrer en GPX</button><button class="btn primary" id="rvKeep">${icon('swap')} Ajouter à mes parcours</button></div></div>`,
  });
  m.body.querySelector('#rvGpx').onclick = () => saveReverseGpx(doc);
  m.body.querySelector('#rvKeep').onclick = async (e) => {
    e.currentTarget.disabled = true;
    try {
      const got = await keepReverse(doc, route);
      m.close();
      toast(got.had ? `Ce sens existe déjà : « ${got.name} »` : `« ${got.name} » ajouté à vos parcours`, got.had ? 'info' : 'ok');
      if (!got.had && done) done();
    } catch (err) {
      toast(err.message || String(err), 'error');
      if (m.body.isConnected) m.body.querySelector('#rvKeep').disabled = false;
    }
  };
}
