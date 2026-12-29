// "Parcours" screen: route library, GPX/TCX import, Strava routes, demos.
import * as group from '../cloud/group.js';
import { api } from '../api.js';
import { todayBand, wireBand } from './today.js';
import { openTour, tourBand } from './tour.js';
import { app } from '../ctx.js';
import { Route, routeMeta, miniProfile, ROUTE_META_VERSION } from '../route/route.js';
import { parseTrackFile } from '../route/gpx.js';
import { DEMO_ROUTES } from '../route/demo.js';
import { CLASSICS_CREDIT } from '../route/classics.js';
import { COLS, colOf, nameOf } from '../route/cols.js';
import { deleteCol, renameCol } from './mycol.js';
import { allCards, bindBar, COL_SORTS, colBadges, colBar, colCards, colCount, colSort, colSub, readClimbed } from './colstab.js';
import { newId } from '../workout/workout.js';
import { esc, place, toast, modal, confirmDialog, promptDialog } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum, fmtDuration, dateFormat } from '../ui/format.js';
import { mountPortions } from './portions.js';
import { reversedExtras } from '../route/portions.js';
import { toGpx } from '../route/gpx.js';
import { openSetup } from './setup.js';
import { openRideDetails } from './ridedetail.js';
import { openSegmentEditor } from './segmentedit.js';
import { openReliefDownload, restoreGpxAltitude, offerReliefOnImport } from './reliefui.js';
import { MOST, openReliefMany } from './reliefmany.js';
import { restoreTrack } from './retrack.js';
import { openTileRemoval } from './tiles3d.js';
import { CREDITS } from '../world/geodata.js';
import { fold } from '../route/folders.js';
import * as folders from './routefolders.js';
import { importReport } from './importreport.js';
import { mountCardView, cardsShown } from '../views/cards.js';
import { viewsBanner } from '../views/library.js';
import { holdDownloads, viewAdded } from '../views/manager.js';
import { bigView } from '../views/bigview.js';
import { zoomView } from '../views/zoomview.js';
import { openInvent } from './invent.js';
import { openLoops } from './loops.js';
import { placesBox } from './places.js';
import { countRoads, roadBadge, roadBox } from './roadkinds.js';
import { signsLine } from './roadsigns.js';


// into: the folder it goes to in the library (kept in the summary only), or a
// function that gives it, called once the track is known to be good. hidden: what is written
// in the summary of a route that is not shown (runup.js)
export async function saveRouteFromPoints(name, points, source = 'gpx', { folder: into = null, hidden = null, ...extra } = {}) {
  const id = newId('rt');
  const route = new Route({ id, name, points });
  const folder = typeof into === 'function' ? await into() : into;
  const doc = { id, name, createdAt: new Date().toISOString(), source, points, ...extra };
  const meta = { ...routeMeta(route), createdAt: doc.createdAt, source, prof: miniProfile(route), ...(extra.classic ? { classic: extra.classic } : {}), ...(folder ? { folder } : {}), ...hidden };
  await api.routes.save(doc, meta);
  if (!hidden) viewAdded(meta);
  return { doc, route };
}

export async function seedDemoRoutes(folder) {
  for (const make of DEMO_ROUTES.slice().reverse()) {
    const r = make();
    await saveRouteFromPoints(r.name, r.points, 'demo', { folder });
  }
}

// The first ten climbs (real roads and altitudes, IGN), added once; the ones
// already in the library are not added again. The others are in the tab « Cols ».
export async function seedClassicRoutes(folder) {
  const have = new Set((await api.routes.list()).filter((r) => r.classic).map((r) => r.classic));
  let n = 0;
  for (const c of COLS.filter((x) => x.first).reverse()) {
    if (have.has(c.id)) continue;
    await saveRouteFromPoints(nameOf(c), c.points(), 'classic', { classic: c.id, folder });
    n++;
  }
  return n;
}

// The route of a climb: the one of the library, put there now when it is not
export async function climbRoute(id) {
  const had = (await api.routes.list()).find((r) => r.classic === id);
  if (had) return had.id;
  const c = colOf(id);
  return (await saveRouteFromPoints(nameOf(c), c.points(), 'classic', { classic: id })).doc.id;
}

// Summaries written by an older version (climbing and profile from the noisy
// altitudes): computed again once, one route after the other, while the cards
// are already on the screen.
let refreshRun = 0;
async function refreshSummaries(list, onOne) {
  const run = ++refreshRun;
  for (const r of list) {
    if ((r.rv || 1) >= ROUTE_META_VERSION) continue;
    try {
      const route = new Route(await api.routes.get(r.id));
      if (run !== refreshRun) return; // the screen was drawn again: that one goes on
      // only what is computed here: a move, a new name or a relief download may
      // write the rest meanwhile
      const { id, name, ...made } = { ...routeMeta(route), prof: miniProfile(route) };
      Object.assign(r, made);
      await api.routes.patchMeta(r.id, made);
      onOne(r);
    } catch (e) {
      console.warn('summary of a route not refreshed', e);
    }
    await new Promise((next) => setTimeout(next));
    if (run !== refreshRun) return;
  }
}

// files: { name, text } or { name, read() }; folderOf: the folder each one goes
// to (else the one that is open now: another may be opened during the import)
async function importFiles(files, onChange, folderOf) {
  let ok = 0;
  const ids = [], here = folders.here();
  const report = importReport(files.length), letViewsGo = holdDownloads();
  for (const f of files) {
    if (!(await report.next(f.name))) break;
    try {
      const parsed = parseTrackFile(f.text ?? (await f.read()), f.name);
      const { route, doc } = await saveRouteFromPoints(parsed.name, parsed.points, 'gpx', { folder: folderOf ? () => folderOf(f) : here });
      ok++;
      ids.push(doc.id);
      if (!route.hasElevation && !offerReliefOnImport()) report.flat(parsed.name);
    } catch (e) {
      report.error(f.name, e);
    }
  }
  letViewsGo();
  report.done(ok);
  // real relief and satellite imagery: offered right away, in one download for all of them
  if (ids.length === 1 && offerReliefOnImport()) openReliefDownload(ids[0], { fromImport: true, onDone: (ch) => ch && onChange && onChange() });
  else if (ids.length > 1 && ids.length <= MOST && offerReliefOnImport()) openReliefMany(ids, { fromImport: true, onDone: (ch) => ch && onChange && onChange() });
  else if (ids.length > 1 && offerReliefOnImport()) toast(`Relief réel et photos aériennes : « Sélectionner », puis « Relief réel » (jusqu’à ${MOST} parcours à la fois).`, 'info', 7000);
  return ok;
}

// library view state (kept while the app runs)
const view = { q: '', filter: 'all', sort: 'recent' };
// The next visit opens on « Cols »
export const openCols = () => void ((view.filter = 'classic'), (view.q = ''));
const FILTERS = [
  { id: 'all', label: 'Tous' },
  { id: 'fav', label: 'Favoris' },
  { id: 'gpx', label: 'Mes GPX' },
  { id: 'strava', label: 'Strava' },
  { id: 'classic', label: 'Cols' },
  { id: 'friend', label: 'Du groupe' },
  { id: 'demo', label: 'Démo' },
];
const byName = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
const SORTS = [
  { id: 'recent', label: 'Ajout le plus récent', fn: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) },
  { id: 'ridden', label: 'Dernière sortie', fn: (a, b) => String(b._last || '').localeCompare(String(a._last || '')) },
  { id: 'name', label: 'Nom (A → Z)', fn: (a, b) => byName.compare(a.name, b.name) },
  { id: 'short', label: 'Distance croissante', fn: (a, b) => a.distance - b.distance },
  { id: 'long', label: 'Distance décroissante', fn: (a, b) => b.distance - a.distance },
  { id: 'climb', label: 'Dénivelé décroissant', fn: (a, b) => b.ascent - a.ascent },
];

const dayFr = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });

// rides done on each route (by id, or by name for rides saved before v1.1)
function ridesByRoute(routes, rides) {
  const out = {}, named = new Map();
  for (const r of routes) {
    out[r.id] = [];
    if (!named.has(r.name)) named.set(r.name, r.id);
  }
  for (const m of rides) {
    const at = out[m.routeId || named.get(m.routeName)];
    if (at) at.push(m);
  }
  return out;
}

function visible(list) {
  const q = fold(view.q);
  return list
    .filter((r) => {
      if (q && !fold(r.name || '').includes(q)) return false;
      if (view.filter === 'fav') return !!r.fav;
      if (view.filter === 'gpx') return r.source === 'gpx' || r.source === 'reverse';
      if (view.filter === 'strava') return r.source === 'strava';
      if (view.filter === 'friend') return r.source === 'friend' || !!r.cloud;
      if (view.filter === 'demo') return r.source === 'demo';
      if (view.filter === 'classic') return r.source === 'classic';
      return true;
    })
    .sort((SORTS.find((x) => x.id === view.sort) || SORTS[0]).fn);
}

function cardHtml(r) {
  const n = r._rides.length, col = r.source === 'classic' && r.classic;
  return `
    <div class="card route-card" data-id="${esc(r.id)}">
      <div class="prof-wrap">
        <button class="fav-btn ${r.fav ? 'on' : ''}" title="${r.fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}">${icon(r.fav ? 'starFill' : 'star', 18)}</button></div>
      <div class="card-body">
        <div class="card-top"><div class="card-title link" title="${esc(r.name)}">${esc(r.name)}</div>${r.ghost && !r.mine ? '' : `<button class="icon-btn rename" title="Renommer">${icon('edit', 14)}</button>`}</div>
        <div class="stats-row">
          <span>${icon('map', 14)} ${fmtKm(r.distance)}</span>
          <span>${icon('mountain', 14)} ${fmtNum(r.ascent)} m D+</span>
          <span>↑ ${fmtNum(r.maxEle)} m</span>
          ${r.closed ? `<span class="badge">${icon('repeat', 12)} Boucle</span>` : ''}
          ${r.source === 'demo' ? '<span class="badge dim">Démo</span>' : r.source === 'strava' ? '<span class="badge strava">Strava</span>' : r.source === 'classic' ? colBadges(r) : ''}${r.cloud ? `<span class="badge friend" title="${r.cloud.mine ? 'Vous le partagez avec le groupe' : `Partagé par ${esc(r.cloud.by || 'un ami')}`}">${icon('users', 12)} ${r.cloud.mine ? 'Partagé' : 'Du groupe'}</span>` : ''}
          ${r.terrain ? `<span class="badge sat" title="Relief réel${r.terrain.imagery ? ' et photos aériennes' : ''} téléchargés">${icon('mountain', 12)} Relief réel</span>` : ''}
          ${roadBadge(r)}
        </div>
        <div class="muted small card-sub">${col ? colSub(r) : n ? `Roulé ${n} fois · dernière sortie le ${dayFr(r._last)}` : `Ajouté le ${dayFr(r.createdAt)}`}</div>
      </div>
      <div class="card-actions">
        <button class="btn primary ride">${icon('play', 14)} Rouler</button>
        <button class="btn look" title="Se déplacer dans le décor 3D du parcours, sans rouler">${icon('eye', 15)}<span>Aperçu</span></button>
        <button class="icon-btn info" title="Détails, montées, export GPX">${icon('info', 16)}</button>
        ${r.ghost && !r.mine ? '' : `${canRetrack(r) ? `<button class="icon-btn track" title="Modifier le tracé">${icon('route', 16)}</button>` : ''}
        <button class="icon-btn del" title="Supprimer">${icon('trash', 16)}</button>`}
      </div>
    </div>`;
}

// The cards already made: route id -> { el, meta, html }. They are kept from one
// drawing to the next, and from one visit to the next: only those that come, go
// or change are touched.
const cards = new Map();
let act = null; // what the cards on show do: { paint, again }

function cardOf(meta) {
  const html = cardHtml(meta);
  let c = cards.get(meta.id);
  if (!c || c.html !== html) {
    const box = document.createElement('div');
    box.innerHTML = html;
    cards.set(meta.id, (c = { el: box.firstElementChild, html }));
    bindCard(c);
  }
  if (c.meta !== meta) {
    c.meta = meta;
    mountCardView(c.el, meta, () => details(c));
  }
  if (!meta.ghost) folders.card(c.el, meta);
  return c.el;
}

// The route of a card; a climb seen in « Cols » only goes to the library first
async function real(c) {
  if (!c.meta.ghost) return c.meta;
  const id = await climbRoute(c.meta.classic);
  await act.again();
  return (await api.routes.list()).find((r) => r.id === id);
}
const details = async (c) => routeDetails(await real(c), act.again);

function bindCard(c) {
  const on = (sel, run) => c.el.querySelector(sel) && (c.el.querySelector(sel).onclick = run);
  on('.ride', async () => openSetup((await real(c)).id));
  on('.look', async () => app.openPreview((await real(c)).id, act.again));
  on('.info', () => details(c));
  on('.card-title', () => details(c));
  // (on the screen first, then on the disk)
  on('.fav-btn', async () => {
    if (c.meta.ghost) {
      await api.routes.patchMeta((await real(c)).id, { fav: true });
      return void act.again();
    }
    const meta = c.meta, put = (fav) => {
      meta.fav = fav;
      act.paint();
    };
    put(!meta.fav);
    try {
      await api.routes.patchMeta(meta.id, { fav: meta.fav });
    } catch (e) {
      put(!meta.fav);
      throw e;
    }
  });
  on('.del', async () => {
    if (await deleteRoute(c.meta)) act.again();
  });
  on('.track', () => editTrack(c.meta.id));
  on('.rename', async () => {
    if (await renameRoute(c.meta)) act.again();
  });
}

let visit = 0, last = null; // (a drawing that comes late is for nobody)
export function dispose() {
  visit++;
  last = null;
}
export const render = (root) => (last = draw(root, ++visit));

async function draw(root, mine) {
  const [list, rides] = await Promise.all([api.routes.list(), api.rides.list(), folders.load()]);
  if (mine !== visit) return last;
  const byRoute = ridesByRoute(list, rides);
  for (const r of list) {
    r._rides = byRoute[r.id] || [];
    r._last = r._rides.length ? r._rides.map((m) => m.createdAt).sort().pop() : null;
  }
  root.innerHTML = `
    <header class="page-head">
      <div style="flex:1 1 340px;min-width:0"><h1>Parcours</h1><p class="muted">Importez vos traces GPX / TCX (Strava, Komoot, Garmin, Openrunner…) et roulez-les en 3D.</p></div>
      <div class="actions">
        <button class="btn" id="tourNew">${icon('trophy')} Mon Tour</button>
        <button class="btn" id="loopRoute" title="Pour rouler dehors : trois boucles selon la distance, la montée et le vent du jour">${icon('repeat')} Générer une boucle</button>
        <button class="btn" id="inventRoute" title="Pour rouler chez vous : des boucles au hasard sur de vraies routes">${icon('target')} Inventer un parcours</button>
        <button class="btn" id="stravaRoutes">${icon('strava')} Itinéraires Strava</button>
        <button class="btn primary" id="importGpx">${icon('upload')} Importer GPX / TCX</button>
      </div>
    </header>
    ${todayBand()}
    <div id="tourBand">${tourBand()}</div>
    <div class="dropzone" id="drop">${icon('upload', 22)} Glissez-déposez des fichiers .gpx / .tcx ici</div>
    <div class="toolbar">
      <label class="search">${icon('search', 16)}<input class="input" id="q" placeholder="Rechercher un parcours" value="${esc(view.q)}"></label>
      <div class="seg" id="filter">${FILTERS.map((f) => `<button data-v="${f.id}" class="${f.id === view.filter ? 'on' : ''}">${f.label}</button>`).join('')}</div>
      <select class="input" id="sort"></select>
      <span class="muted small" id="count"></span>
    </div>
    ${colBar()}
    <div class="cards" id="routeCards"></div>
    <div class="row gap wrap" style="margin-top:18px"><button class="btn ghost" id="addDemos">${icon('plus')} Ajouter les parcours de démonstration</button></div>
  `;

  const cardsBox = root.querySelector('#routeCards');
  // (« Cols » shows the climbs of the application too, in or out of the library)
  let inCols = null;
  const tab = () => {
    const now = view.filter === 'classic';
    if (now === inCols) return;
    inCols = now;
    const [sorts, at] = now ? [COL_SORTS, colSort()] : [SORTS, view.sort];
    root.querySelector('#sort').innerHTML = sorts.map((x) => `<option value="${x.id}"${x.id === at ? ' selected' : ''}>${x.label}</option>`).join('');
    root.querySelector('#colBar').hidden = !now;
    cardsShown(now ? allCards(list) : list);
    if (now) readClimbed(() => cardsBox.isConnected && paint());
  };
  const paint = () => {
    tab();
    if (inCols) {
      folders.scope(list);
      const climbs = colCards(list, view.q);
      if (climbs.length) place(cardsBox, climbs.map(cardOf));
      else cardsBox.innerHTML = '<div class="empty">Aucun col ne correspond à ces critères.</div>';
      folders.paint(climbs);
      root.querySelector('#count').textContent = colCount(climbs.length);
      root.querySelector('#q').placeholder = 'Rechercher un col, une ville, un massif';
      return;
    }
    const shown = visible(folders.scope(list));
    if (shown.length) place(cardsBox, shown.map(cardOf));
    else cardsBox.innerHTML = folders.emptyHtml();
    folders.paint(shown);
  };
  // (not over another screen opened meanwhile; the library itself may have been
  // drawn again since: a dialog can add several routes)
  const again = () => root.querySelector('#routeCards') && render(root);
  folders.mount(root, { list, view, paint, reload: again, importFiles: (files, folderOf) => importFiles(files, again, folderOf) });
  act = { paint, again };
  for (const id of [...cards.keys()]) if (!byRoute[id] && !id.startsWith('col:')) cards.delete(id);
  bindBar(root, () => paint());
  paint();
  viewsBanner(cardsBox, root.querySelector('#addDemos').parentElement);
  refreshSummaries(list, (r) => {
    const old = cards.get(r.id);
    cards.delete(r.id);
    if (old && old.el.isConnected) old.el.replaceWith(cardOf(r));
    folders.summaryDone();
    viewAdded(r);
  });

  // the kinds of road of those not counted yet, once the screen is at rest
  const fresh = (m) => {
    const old = cards.get(m.id);
    if (!old || !old.el.isConnected) return;
    cards.delete(m.id);
    old.el.replaceWith(cardOf(m));
  };
  setTimeout(() => void countRoads(list, () => cardsBox.isConnected && !!cardsBox.offsetParent, fresh), 6000);

  root.querySelector('#q').oninput = (e) => {
    view.q = e.target.value;
    paint();
  };
  root.querySelectorAll('#filter button').forEach((b) => (b.onclick = () => {
    view.filter = b.dataset.v;
    root.querySelectorAll('#filter button').forEach((x) => x.classList.toggle('on', x === b));
    paint();
  }));
  root.querySelector('#sort').onchange = (e) => {
    if (inCols) colSort(e.target.value);
    else view.sort = e.target.value;
    paint();
  };
  // one job at a time: a double click would do it twice
  const job = (id, run) => {
    const b = root.querySelector(id);
    b.onclick = async () => {
      b.disabled = true;
      try {
        if (await run()) again();
      } finally {
        b.disabled = false;
      }
    };
  };
  job('#importGpx', async () => {
    const files = await api.files.open({ title: 'Importer des parcours', filters: [{ name: 'Traces GPS', extensions: ['gpx', 'tcx'] }] });
    return files.length && importFiles(files, again);
  });
  job('#addDemos', async () => {
    await seedDemoRoutes(folders.here());
    return true;
  });
  wireBand(root);
  const race = () => openTour(root).catch((e) => toast(e.message, 'error', 8000)), drawTour = () => {
    root.querySelector('#tourBand').innerHTML = tourBand();
    const b = root.querySelector('[data-tour]');
    if (b) b.onclick = race;
  };
  drawTour();
  root.querySelector('#tourNew').onclick = race;
  root.querySelector('#tourBand').parentElement.addEventListener('tour', () => root.querySelector('#tourBand') && drawTour());
  root.querySelector('#loopRoute').onclick = () => openLoops({ into: folders.here(), onKept: again });
  root.querySelector('#inventRoute').onclick = () => openInvent({ into: folders.here(), onKept: again });
  root.querySelector('#stravaRoutes').onclick = () => stravaRoutesDialog(again);
}

// (a climb the rider made goes with its route: in the library or not)
const own = (meta) => (meta.classic && colOf(meta.classic) || {}).mine;

// The track of a route of the rider may be changed on the map, in place: the climbs
// of the application stay as they are (one's own have their button on the map)
const canRetrack = (r) => !r.ghost && r.source !== 'classic' && r.source !== 'demo';
function editTrack(id) {
  app.segment = { edit: id };
  app.navigate('gpxmap');
}

async function renameRoute(meta) {
  if (own(meta)) {
    if (!(await renameCol(meta.classic))) return false;
    if (!meta.ghost) meta.name = nameOf(colOf(meta.classic));
    return true;
  }
  const name = (await promptDialog('Nom du parcours', meta.name))?.trim();
  if (!name || name === meta.name) return false;
  const doc = await api.routes.get(meta.id);
  doc.name = name;
  const { _rides, _last, ...clean } = meta;
  await api.routes.save(doc, { ...clean, name });
  meta.name = name;
  return true;
}

async function deleteRoute(meta) {
  if (own(meta)) return deleteCol(meta.classic);
  if (!(await confirmDialog(`Supprimer le parcours « ${meta.name} » ? Vos sorties déjà faites dessus restent dans l’Historique.${group.sharedOf(meta).length ? ' Il est partagé : il disparaît aussi pour les autres, avec son classement.' : ''}`, { ok: 'Supprimer', danger: true }))) return false;
  await api.routes.remove(meta.id);
  void group.unshare(group.sharedOf(meta));
  return true;
}

// Details of one route: profile, map, figures, climbs, rides done on it, export.
async function routeDetails(meta, onChange) {
  const doc = await api.routes.get(meta.id);
  if (!doc) return toast('Parcours introuvable', 'error');
  let route;
  try {
    route = new Route(doc);
  } catch (e) {
    return toast(e.message, 'error');
  }
  const rides = (meta._rides || []).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const st = route.stats;
  const srcLabel = { gpx: 'Fichier GPX / TCX', strava: 'Itinéraire Strava', demo: 'Démonstration', classic: 'Col (IGN)', reverse: 'Sens inverse d’un parcours', friend: 'Parcours du groupe d’amis' }[meta.source] || meta.source || '—';
  let changed = false, portions = null, map = null, near = null, places = null, roads = null;
  const m = modal({
    title: meta.name,
    wide: true,
    onClose: () => {
      if (near) near.destroy();
      if (map) map.destroy();
      if (portions) portions.destroy();
      if (places) places.destroy();
      if (roads) roads.destroy();
      if (changed && onChange) onChange();
    },
    content: `
      <div class="rd-head">
        <div class="rd-view"></div>
        <div class="summary-grid rd-stats">
          <div><label>Distance</label><b>${fmtKm(route.length, 2)}</b></div>
          <div><label>Dénivelé +</label><b>${fmtNum(st.ascent)} m</b></div>
          <div><label>Dénivelé −</label><b>${fmtNum(st.descent)} m</b></div>
          <div><label>Pente max</label><b>${fmtNum(st.maxGrade, 1)} %</b></div>
          <div><label>Altitude</label><b>${fmtNum(st.minEle)} – ${fmtNum(st.maxEle)} m</b></div>
          <div><label>Type</label><b>${route.closed ? 'Boucle fermée' : 'Ligne'}</b></div>
          <div><label>Origine</label><b class="sm">${esc(srcLabel)}</b></div>
          <div><label>Ajouté le</label><b class="sm">${esc(dayFr(meta.createdAt))}</b></div>
        </div>
      </div>
      ${route.hasElevation ? '' : `<div class="notice warn">${icon('info', 18)} Ce fichier ne contient pas d’altitude : le parcours est plat.</div>`}
      ${doc.first ? `<div class="rd-relief" id="rdFirst"><div>${icon('route', 18)}</div><div class="grow"><b>Tracé modifié</b> le ${esc(dayFr(doc.edited || doc.first.at))}. Le tracé importé est gardé.</div><button class="btn sm">${icon('undo', 14)} Revenir au tracé d’origine</button></div>` : ''}
      ${reliefSection(doc, meta)}
      <div id="rdRoads"></div>
      <div id="rdSigns"></div>
      <div id="rdPortions"></div>
      <div id="rdPlaces" class="pl-box"></div>
      <h4>${icon('clock', 16)} Vos sorties sur ce parcours (${rides.length})</h4>
      ${rides.length ? `<div class="list">${rides.slice(0, 8).map((r) => `<div class="list-row"><div><b>${esc(dayFr(r.createdAt))}</b> <span class="muted small">${esc(r.name)}</span></div>
          <div class="stats-row" style="margin:0"><span>${icon('clock', 14)} ${fmtDuration(r.duration)}</span><span>${icon('map', 14)} ${fmtKm(r.distance)}</span><span>${icon('bolt', 14)} ${fmtNum(r.avgPower)} W</span>
          <a href="#" data-ride="${esc(r.id)}">Détails</a></div></div>`).join('')}</div>` : '<p class="muted small">Pas encore roulé.</p>'}
      <div class="row gap wrap end" style="margin-top:18px">
        <button class="btn danger" id="rdDel">${icon('trash')} Supprimer</button>
        <button class="btn" id="rdRename">${icon('edit')} Renommer</button>
        ${canRetrack(meta) ? `<button class="btn" id="rdTrack" title="Sur la carte. Vos sorties déjà faites gardent la trace roulée">${icon('route')} Modifier le tracé</button>` : ''}
        <button class="btn" id="rdReverse">${icon('swap')} Créer le sens inverse</button>
        <button class="btn" id="rdGpx">${icon('download')} Exporter en GPX</button>
        <button class="btn" id="rdWatch" title="Suivre ce parcours dehors avec une montre ou un compteur Garmin">${icon('watch')} Sur ma montre</button>
        <button class="btn" id="rdShare" title="Avec votre clan ou avec tout le monde">${icon('users')} Partager</button>
        <button class="btn" id="rdPace" title="Rouler ce parcours dehors : puissances, horaires, vent, ravitaillement">${icon('clock')} Feuille de route</button>
        <button class="btn" id="rdLook" title="Se déplacer dans le décor 3D du parcours, sans rouler">${icon('eye')} Aperçu 3D</button>
        <button class="btn primary" id="rdRide">${icon('play')} Rouler</button>
      </div>`,
  });
  const B = m.body;
  folders.sheet(m, meta);
  requestAnimationFrame(() => {
    // (the map goes with the profile of the portions)
    if (!B.isConnected) return;
    map = bigView(B.querySelector('.rd-view'), { doc, route, frame: 'sheet', prof: portions.prof, canvas: portions.canvas });
    near = zoomView(B.querySelector('.rd-view'), { route, canvas: portions.canvas });
  });
  roads = roadBox(B.querySelector('#rdRoads'), meta, route, () => (changed = true), (some) => near && near.show(some));
  places = placesBox(B.querySelector('#rdPlaces'), meta.id, route);
  void signsLine(B.querySelector('#rdSigns'), meta, route, () => {
    m.close();
    app.navigate('signs');
  }).then((list) => list && near && near.signs(list));
  // profile and list of the portions, with everything that changes them
  portions = mountPortions(B.querySelector('#rdPortions'), {
    route, doc, id: meta.id,
    onLoop: (q) => {
      m.close();
      openSetup(meta.id, { start: q.start, end: q.end, mode: 'loop' });
    },
    onSegment: (q) => openSegmentEditor({ routeId: meta.id, start: q.start, end: q.end, onSaved: () => toast('Segment créé : vos meilleurs passages sont dans l’onglet « Segments ».', 'ok', 6000) }),
  });
  B.querySelectorAll('a[data-ride]').forEach((a) => (a.onclick = (e) => {
    e.preventDefault();
    openRideDetails(a.dataset.ride);
  }));
  B.querySelector('#rdShare').onclick = async () => {
    const { openShare } = await import('./friendshare.js');
    openShare({ routeId: meta.id, onDone: () => (changed = true) }).catch((e) => toast(e.message, 'error', 8000));
  };
  B.querySelector('#rdRide').onclick = () => {
    m.close();
    openSetup(meta.id);
  };
  B.querySelector('#rdWatch').onclick = async () => (await import('./towatch.js')).openToWatch(doc, route);
  B.querySelector('#rdPace').onclick = async () => {
    m.close();
    (await import('./pacing.js')).openPacing({ routeId: meta.id }).catch((e) => toast(e.message, 'error', 8000));
  };
  B.querySelector('#rdLook').onclick = () => {
    m.close();
    app.openPreview(meta.id, () => act && act.again());
  };
  B.querySelector('#rdGpx').onclick = async () => {
    const safe = meta.name.replace(/[\\/:*?"<>|]/g, '').slice(0, 80) || 'parcours';
    try {
      const p = await api.files.save({ title: 'Exporter le parcours', defaultName: `${safe}.gpx`, filters: [{ name: 'Trace GPX', extensions: ['gpx'] }] }, toGpx(meta.name, doc.points));
      if (p) toast('Parcours exporté en GPX', 'ok');
    } catch (e) {
      toast('Échec de l’export : ' + (e.message || e), 'error');
    }
  };
  const rel = B.querySelector('#rdRelief');
  if (rel) rel.onclick = () => {
    m.close();
    openReliefDownload(meta.id, { onDone: (ch) => ch && onChange && onChange() });
  };
  const back = B.querySelector('#rdGpxEle');
  if (back) back.onclick = async () => {
    if (!(await confirmDialog('Revenir à l’altitude enregistrée dans le fichier GPX ? Le relief téléchargé reste utilisé pour le décor 3D.', { ok: 'Revenir au GPX' }))) return;
    await restoreGpxAltitude(meta.id);
    toast('Altitude du GPX rétablie', 'ok');
    changed = true;
    m.close();
  };
  if (B.querySelector('#rdTrack')) B.querySelector('#rdTrack').onclick = () => {
    m.close();
    editTrack(meta.id);
  };
  if (doc.first) B.querySelector('#rdFirst button').onclick = async () => {
    if (!(await confirmDialog('Revenir au tracé importé ? Vos sorties ne changent pas.', { ok: 'Revenir au tracé d’origine' }))) return;
    const got = await restoreTrack(meta.id);
    changed = true;
    m.close();
    toast('Tracé d’origine rétabli', 'ok');
    if (got && got.missing) openReliefDownload(meta.id, { onDone: (ch) => ch && onChange && onChange() });
  };
  if (B.querySelector('#rdTiles')) B.querySelector('#rdTiles').onclick = () => {
    m.close();
    openTileRemoval(meta.id, (done) => done && onChange && onChange());
  };
  B.querySelector('#rdReverse').onclick = async () => {
    const name = `${meta.name} (sens inverse)`;
    await saveRouteFromPoints(name, doc.points.slice().reverse(), 'reverse', { ...reversedExtras(route, doc), folder: meta.folder });
    toast(`« ${name} » ajouté à vos parcours`, 'ok');
    changed = true;
  };
  B.querySelector('#rdRename').onclick = async () => {
    if (await renameRoute(meta)) {
      m.el.querySelector('.modal-head h2').textContent = meta.name;
      changed = true;
    }
  };
  B.querySelector('#rdDel').onclick = async () => {
    if (await deleteRoute(meta)) {
      changed = true;
      m.close();
    }
  };
}

async function stravaRoutesDialog(onDone) {
  const st = await api.strava.status();
  if (!st.connected) {
    toast('Connectez d’abord votre compte Strava dans Réglages.', 'warn', 6000);
    app.navigate('settings');
    return;
  }
  const m = modal({ title: 'Mes itinéraires Strava', content: '<div class="spinner"></div>', wide: true });
  try {
    const routes = await api.strava.routes();
    if (!routes.length) {
      m.body.innerHTML = '<p class="muted">Aucun itinéraire trouvé sur votre compte Strava.</p>';
      return;
    }
    m.body.innerHTML = `<div class="list">${routes
      .map(
        (r) => `<div class="list-row"><div><b>${esc(r.name)}</b><div class="muted">${fmtKm(r.distance)} · ${fmtNum(r.elevationGain)} m D+ ${r.private ? '· privé' : ''}</div></div>
        <button class="btn primary sm" data-id="${esc(r.id)}">Importer</button></div>`
      )
      .join('')}</div>`;
    m.body.querySelectorAll('button[data-id]').forEach((b) => {
      b.onclick = async () => {
        const folder = folders.here(); // (another one may be opened before the answer)
        b.disabled = true;
        b.textContent = '…';
        try {
          const gpx = await api.strava.routeGpx(b.dataset.id);
          const parsed = parseTrackFile(gpx, 'strava.gpx');
          const r = routes.find((x) => x.id === b.dataset.id);
          await saveRouteFromPoints(r.name || parsed.name, parsed.points, 'strava', { folder });
          b.textContent = 'Importé ✓';
          onDone();
        } catch (e) {
          b.disabled = false;
          b.textContent = 'Importer';
          toast(e.message, 'error', 6000);
        }
      };
    });
  } catch (e) {
    m.body.innerHTML = `<p class="error">${esc(e.message)}</p>`;
  }
}


function reliefSection(doc, meta) {
  if (meta.source === 'demo') return '';
  const t = doc.terrain;
  return `<div class="rd-relief">
    <div>${icon('mountain', 18)}</div>
    <div class="grow">${t
      ? `<b>Relief réel${t.imagery ? ' et photos aériennes' : ''}</b> téléchargés le ${esc(dayFr(t.at))}.${doc.gpxEle ? ' Altitude du tracé recalée sur le relief.' : ''}${t.gaps ? ' Une partie des tuiles a été supprimée : « Mettre à jour » les reprend.' : ''}`
      : '<b>Décor 3D généré.</b> Téléchargez le relief réel et les photos aériennes autour du tracé : montagnes, vallées, champs et forêts à leur vraie place.'}
      <div class="muted tiny">${esc(CREDITS.dem)}${meta.source === 'classic' ? '<br>' + esc(CLASSICS_CREDIT) : ''}</div></div>
    <div class="row gap">
      ${doc.gpxEle ? '<button class="btn sm" id="rdGpxEle">Revenir à l’altitude du GPX</button>' : ''}
      ${t ? `<button class="btn sm" id="rdTiles" title="Pour gagner de la place">${icon('trash', 14)} Supprimer les tuiles 3D</button>` : ''}
      <button class="btn sm ${t ? '' : 'primary'}" id="rdRelief">${icon('download', 14)} ${t ? 'Mettre à jour' : 'Relief réel'}</button>
    </div>
  </div>`;
}
