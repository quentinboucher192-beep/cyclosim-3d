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

const metaOf = (route, more) => ({ ...routeMeta(route), prof: miniProfile(route), ...more });

// Keeps the track of a ride under the id of what was sent: [[lat, lon, alt]]
export async function keepTrack(id, name, points) {
  const route = new Route({ id, name, points }), meta = metaOf(route, { createdAt: new Date().toISOString() });
  await api.tracks.save({ id, name, points }, meta);
  viewAdded(meta);
  return meta;
}
export const dropTrack = (id) => api.tracks.remove(id).catch((e) => console.warn('track not removed', e));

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

export const trackHtml = '<div class="fp-track" hidden><div class="rd-view"></div><canvas class="fp-prof"></canvas><div class="stats-row"></div></div>';

// Fills trackHtml. -> function to call when its window closes
export function mountTrack(body, meta) {
  const box = body.querySelector('.fp-track');
  let view = null, gone = false;
  (async () => {
    const doc = await (meta.kept ? api.tracks : api.routes).get(meta.id);
    if (!doc || gone) return;
    const route = new Route(doc), prof = new RidePath(route, {}).profile(900), canvas = box.querySelector('canvas');
    box.hidden = false;
    box.querySelector('.stats-row').innerHTML = `<span>${icon('map', 14)} ${fmtKm(route.length, 1)}</span>${route.hasElevation ? `<span>${icon('mountain', 14)} ${fmtNum(route.stats.ascent)} m D+</span><span>↑ ${fmtNum(route.stats.maxEle)} m</span>` : ''}${route.closed ? `<span class="badge">${icon('repeat', 12)} Boucle</span>` : ''}`;
    const draw = () => {
      const { w, h, dpr } = fitCanvas(canvas), ctx = canvas.getContext('2d');
      drawProfile(ctx, 0, 0, w, h, prof, null, { labels: true, labelSize: 12 * dpr, background: '#0e1526' });
    };
    draw();
    attachProfileHover(canvas, () => ({ prof }));
    view = bigView(box.querySelector('.rd-view'), { doc, route, frame: 'sheet', prof, canvas, redraw: draw });
  })().catch((e) => console.warn('route of a ride', e));
  return () => {
    gone = true;
    hideProfileHover();
    if (view) view.destroy();
  };
}
