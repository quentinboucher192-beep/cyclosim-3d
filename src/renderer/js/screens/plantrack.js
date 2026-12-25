// The route that was ridden, in "Mon plan": from above with its profile, as on
// the cards of the library. It comes from the file that was sent, or from the
// route of the library when the ride was made here.
import { api } from '../api.js';
import { Route, routeMeta, miniProfile } from '../route/route.js';
import { RidePath } from '../route/ridepath.js';
import { bigView } from '../views/bigview.js';
import { cellView } from '../views/cards.js';
import { viewAdded, loadIndex, pictureOf } from '../views/manager.js';
import { drawProfile, fitCanvas } from '../ui/charts.js';
import { attachProfileHover, hideProfileHover } from '../ui/profilehover.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum } from '../ui/format.js';
import { state } from '../state.js';
import { traceOf } from '../stats/trace.js';
import { fromPlan } from '../workout/allrides.js';
import { dropRun } from '../stats/outside.js';

const metaOf = (route, more) => ({ ...routeMeta(route), prof: miniProfile(route), ...more });

// Keeps the track of a ride under the id of what was sent: [[lat, lon, alt]]
export async function keepTrack(id, name, points) {
  const route = new Route({ id, name, points }), meta = metaOf(route, { createdAt: new Date().toISOString() });
  meta.trace = traceOfPoints(points);
  await api.tracks.save({ id, name, points }, meta);
  viewAdded(meta);
  return meta;
}
// (the ride of a file goes with it; one of the Strava account is still there)
export const dropTrack = (id) => (/^f/.test(id) && dropRun(id), api.tracks.remove(id).catch((e) => console.warn('track not removed', e)));

const traceOfPoints = (points) => traceOf({ lat: points.map((p) => p[0]), lon: points.map((p) => p[1]) });

// The rides that only « Mon plan » has, for « Ma carte »: as summaries of the History,
// with the road they took ('' without a GPS track)
export async function planRides(rides) {
  const only = fromPlan(state.settings.ftpPlan, rides), kept = new Map(only.length ? (await api.tracks.list()).map((t) => [t.id, t]) : []), out = [];
  for (const r of only) {
    const t = kept.get(r.sent.id);
    if (t && t.trace === undefined) {
      // (kept before its road was written with it)
      const doc = await api.tracks.get(t.id).catch(() => null);
      t.trace = doc ? traceOfPoints(doc.points) : '';
      await api.tracks.patchMeta(t.id, { trace: t.trace }).catch((e) => console.warn('track', e));
    }
    out.push({ ...r, trace: (t && t.trace) || '' });
  }
  return out;
}

// -> of({ sent, ride }): the summary of the route that was ridden, or null
export async function loadPlanTracks() {
  const [tracks, routes] = await Promise.all([api.tracks.list(), api.routes.list(), loadIndex()]);
  const kept = new Map(tracks.map((t) => [t.id, { ...t, kept: true }])), byId = new Map(routes.map((r) => [r.id, r]));
  return ({ sent = null, ride = null }) => (sent && kept.get(sent.id)) || (ride && (byId.get(ride.routeId) || routes.find((r) => r.name === ride.routeName))) || null;
}

// The pictures of the calendar: each [data-track] cell gets the view of its
// route. -> function that takes them away
export function mountCells(root, metaFor) {
  const views = [...root.querySelectorAll('[data-track]')].map((host) => {
    const meta = metaFor(host.dataset.track);
    // (sent while the views were not downloaded, or its tiles did not come)
    if (meta.kept && !pictureOf(meta)) viewAdded(meta);
    return cellView(host, meta);
  });
  return () => views.forEach((v) => v.destroy());
}

// Greys what was not ridden of a profile, and marks where the ride stopped
function veil(ctx, w, h, parts, length) {
  const X = (d) => Math.max(0, Math.min(w, (d / length) * w));
  let from = 0;
  ctx.save();
  for (const [a, b] of [...parts, [length, length]]) {
    ctx.fillStyle = '#0e1526d0';
    ctx.fillRect(X(from), 0, X(a) - X(from), h);
    ctx.fillStyle = '#fff';
    if (from > 0) ctx.fillRect(X(from) - w / 900, 0, w / 450, h);
    if (a > 60 && a < length) ctx.fillRect(X(a) - w / 900, 0, w / 450, h);
    from = b;
  }
  ctx.restore();
}

export const trackHtml = '<div class="fp-track" hidden><div class="rd-view"></div><canvas class="fp-prof"></canvas><div class="stats-row"></div></div>';

// Fills trackHtml. -> function to call when its window closes
export function mountTrack(body, meta) {
  const box = body.querySelector('.fp-track');
  const parts = meta.parts; // (only a part of it was ridden)
  let view = null, gone = false;
  (async () => {
    const doc = await (meta.kept ? api.tracks : api.routes).get(meta.id);
    if (!doc || gone) return;
    const route = new Route(doc), prof = new RidePath(route, {}).profile(900), canvas = box.querySelector('canvas');
    box.hidden = false;
    if (parts) box.insertAdjacentHTML('afterbegin', `<div class="notice fp-part">${icon('info', 18)}<div><b>${fmtNum(meta.rode / 1000, 1)} km roulés sur les ${fmtNum(route.length / 1000, 1)} km du parcours (${Math.round((100 * meta.rode) / route.length)} %)</b><br>En orange sur la carte et en couleur sur le profil : ce que vous avez fait. Le reste est grisé.</div></div>`);
    box.querySelector('.stats-row').innerHTML = `${parts ? '<b>Parcours entier</b>' : ''}<span>${icon('map', 14)} ${fmtKm(route.length, 1)}</span>${route.hasElevation ? `<span>${icon('mountain', 14)} ${fmtNum(route.stats.ascent)} m D+</span><span>↑ ${fmtNum(route.stats.maxEle)} m</span>` : ''}${route.closed ? `<span class="badge">${icon('repeat', 12)} Boucle</span>` : ''}`;
    const draw = () => {
      const { w, h, dpr } = fitCanvas(canvas), ctx = canvas.getContext('2d');
      drawProfile(ctx, 0, 0, w, h, prof, null, { labels: true, labelSize: 12 * dpr, background: '#0e1526' });
      if (parts) veil(ctx, w, h, parts, route.length);
    };
    draw();
    attachProfileHover(canvas, () => ({ prof }));
    view = bigView(box.querySelector('.rd-view'), { doc, route, frame: 'sheet', prof, canvas, redraw: draw });
    if (parts) view.parts(parts);
  })().catch((e) => console.warn('route of a ride', e));
  return () => {
    gone = true;
    hideProfileHover();
    if (view) view.destroy();
  };
}
