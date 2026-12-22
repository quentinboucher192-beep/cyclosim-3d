// "Parcours" screen: route library, GPX/TCX import, Strava routes, demos.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { Route, routeMeta, miniProfile, ROUTE_META_VERSION } from '../route/route.js';
import { parseTrackFile } from '../route/gpx.js';
import { DEMO_ROUTES } from '../route/demo.js';
import { CLASSICS, CLASSICS_CREDIT } from '../route/classics.js';
import { newId } from '../workout/workout.js';
import { esc, toast, modal, confirmDialog, promptDialog } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum, fmtDuration } from '../ui/format.js';
import { gradeColor, fillProfile, drawProfile, drawMinimap, fitCanvas } from '../ui/charts.js';
import { RidePath } from '../route/ridepath.js';
import { findClimbs } from '../route/climbs.js';
import { computeSections, catLabel, placeFinder } from '../route/sections.js';
import { toGpx } from '../route/gpx.js';
import { openSetup } from './setup.js';
import { openRideDetails } from './ridedetail.js';
import { openSegmentEditor } from './segmentedit.js';
import { openReliefDownload, restoreGpxAltitude, offerReliefOnImport } from './reliefui.js';
import { CREDITS } from '../world/geodata.js';
import { attachProfileHover, miniToProfile } from '../ui/profilehover.js';


export async function saveRouteFromPoints(name, points, source = 'gpx', extra = {}) {
  const id = newId('rt');
  const route = new Route({ id, name, points });
  const doc = { id, name, createdAt: new Date().toISOString(), source, points, ...extra };
  await api.routes.save(doc, { ...routeMeta(route), createdAt: doc.createdAt, source, prof: miniProfile(route), ...(extra.classic ? { classic: extra.classic } : {}) });
  return { doc, route };
}

export async function seedDemoRoutes() {
  for (const make of DEMO_ROUTES.slice().reverse()) {
    const r = make();
    await saveRouteFromPoints(r.name, r.points, 'demo');
  }
}

// The great classic climbs (real roads and altitudes, IGN), added once; the
// ones already in the library are not added again.
export async function seedClassicRoutes() {
  const have = new Set((await api.routes.list()).filter((r) => r.classic).map((r) => r.classic));
  let n = 0;
  for (const c of CLASSICS.slice().reverse()) {
    if (have.has(c.id)) continue;
    const name = `${c.name} ${c.from.replace(/^depuis /, '(depuis ')})`;
    await saveRouteFromPoints(name, c.points(), 'classic', { classic: c.id });
    n++;
  }
  return n;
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
      const { _rides, _last, ...old } = r;
      const meta = { ...old, ...routeMeta(route), name: r.name, prof: miniProfile(route) };
      Object.assign(r, meta);
      await api.routes.saveMeta(meta);
      onOne(r);
    } catch (e) {
      console.warn('summary of a route not refreshed', e);
    }
    await new Promise((next) => setTimeout(next));
    if (run !== refreshRun) return;
  }
}

async function importFiles(files, onChange) {
  let ok = 0;
  const ids = [];
  for (const f of files) {
    try {
      const parsed = parseTrackFile(f.text, f.name);
      const { route, doc } = await saveRouteFromPoints(parsed.name, parsed.points, 'gpx');
      ok++;
      ids.push(doc.id);
      if (!route.hasElevation && !offerReliefOnImport()) toast(`« ${parsed.name} » ne contient pas d’altitude : le parcours sera plat.`, 'warn', 7000);
    } catch (e) {
      toast(e.message, 'error', 6000);
    }
  }
  if (ok) toast(`${ok} parcours importé${ok > 1 ? 's' : ''}`, 'ok');
  // real relief and satellite imagery: offered right away for one file
  if (ids.length === 1 && offerReliefOnImport()) openReliefDownload(ids[0], { fromImport: true, onDone: (ch) => ch && onChange && onChange() });
  else if (ids.length > 1 && offerReliefOnImport()) toast('Relief réel et photos aériennes : bouton « Relief réel » dans la fiche de chaque parcours.', 'info', 7000);
  return ok;
}

function drawMini(canvas, prof) {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = canvas.clientWidth * dpr;
  canvas.height = canvas.clientHeight * dpr;
  const ctx = canvas.getContext('2d');
  const { e, g } = prof;
  let lo = Math.min(...e), hi = Math.max(...e);
  if (hi - lo < 30) { const c = (hi + lo) / 2; lo = c - 15; hi = c + 15; }
  const W = canvas.width, H = canvas.height;
  const X = (i) => (i / (e.length - 1)) * W;
  const Y = (v) => H - 4 - ((v - lo) / (hi - lo)) * (H - 10);
  fillProfile(ctx, 0, e.length - 1, X, (i) => Y(e[i]), (i) => g[i], H);
}

// library view state (kept while the app runs)
const view = { q: '', filter: 'all', sort: 'recent' };
const FILTERS = [
  { id: 'all', label: 'Tous' },
  { id: 'fav', label: 'Favoris' },
  { id: 'gpx', label: 'Mes GPX' },
  { id: 'strava', label: 'Strava' },
  { id: 'classic', label: 'Grands classiques' },
  { id: 'demo', label: 'Démo' },
];
const SORTS = [
  { id: 'recent', label: 'Ajout le plus récent', fn: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) },
  { id: 'ridden', label: 'Dernière sortie', fn: (a, b) => String(b._last || '').localeCompare(String(a._last || '')) },
  { id: 'name', label: 'Nom (A → Z)', fn: (a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }) },
  { id: 'short', label: 'Distance croissante', fn: (a, b) => a.distance - b.distance },
  { id: 'long', label: 'Distance décroissante', fn: (a, b) => b.distance - a.distance },
  { id: 'climb', label: 'Dénivelé décroissant', fn: (a, b) => b.ascent - a.ascent },
];

const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const dayFr = (iso) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

// rides done on each route (by id, or by name for rides saved before v1.1)
function ridesByRoute(routes, rides) {
  const out = {};
  for (const r of routes) out[r.id] = [];
  for (const m of rides) {
    const r = m.routeId ? routes.find((x) => x.id === m.routeId) : routes.find((x) => x.name === m.routeName);
    if (r) out[r.id].push(m);
  }
  return out;
}

function visible(list) {
  const q = norm(view.q);
  return list
    .filter((r) => {
      if (q && !norm(r.name).includes(q)) return false;
      if (view.filter === 'fav') return !!r.fav;
      if (view.filter === 'gpx') return r.source === 'gpx' || r.source === 'reverse';
      if (view.filter === 'strava') return r.source === 'strava';
      if (view.filter === 'demo') return r.source === 'demo';
      if (view.filter === 'classic') return r.source === 'classic';
      return true;
    })
    .sort((SORTS.find((x) => x.id === view.sort) || SORTS[0]).fn);
}

function cardHtml(r) {
  const n = r._rides.length;
  return `
    <div class="card route-card" data-id="${esc(r.id)}">
      <div class="prof-wrap"><canvas class="mini-prof"></canvas>
        <button class="fav-btn ${r.fav ? 'on' : ''}" title="${r.fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}">${icon(r.fav ? 'starFill' : 'star', 18)}</button></div>
      <div class="card-body">
        <div class="card-title link" title="${esc(r.name)}">${esc(r.name)}</div>
        <div class="stats-row">
          <span>${icon('map', 14)} ${fmtKm(r.distance)}</span>
          <span>${icon('mountain', 14)} ${fmtNum(r.ascent)} m D+</span>
          <span>↑ ${fmtNum(r.maxEle)} m</span>
          ${r.closed ? `<span class="badge">${icon('repeat', 12)} Boucle</span>` : ''}
          ${r.source === 'demo' ? '<span class="badge dim">Démo</span>' : r.source === 'strava' ? '<span class="badge strava">Strava</span>' : r.source === 'classic' ? '<span class="badge classic">Classique</span>' : ''}
          ${r.terrain ? `<span class="badge sat" title="Relief réel${r.terrain.imagery ? ' et photos aériennes' : ''} téléchargés">${icon('mountain', 12)} Relief réel</span>` : ''}
        </div>
        <div class="muted small card-sub">${n ? `Roulé ${n} fois · dernière sortie le ${dayFr(r._last)}` : `Ajouté le ${dayFr(r.createdAt)}`}</div>
      </div>
      <div class="card-actions">
        <button class="btn primary ride">${icon('play', 14)} Rouler</button>
        <button class="icon-btn info" title="Détails, montées, export GPX">${icon('info', 16)}</button>
        <button class="icon-btn rename" title="Renommer">${icon('edit', 16)}</button>
        <button class="icon-btn del" title="Supprimer">${icon('trash', 16)}</button>
      </div>
    </div>`;
}

export async function render(root) {
  const [list, rides] = await Promise.all([api.routes.list(), api.rides.list()]);
  const byRoute = ridesByRoute(list, rides);
  for (const r of list) {
    r._rides = byRoute[r.id] || [];
    r._last = r._rides.length ? r._rides.map((m) => m.createdAt).sort().pop() : null;
  }
  root.innerHTML = `
    <header class="page-head">
      <div><h1>Parcours</h1><p class="muted">Importez vos traces GPX / TCX (Strava, Komoot, Garmin, Openrunner…) et roulez-les en 3D.</p></div>
      <div class="actions">
        <button class="btn" id="stravaRoutes">${icon('strava')} Itinéraires Strava</button>
        <button class="btn primary" id="importGpx">${icon('upload')} Importer GPX / TCX</button>
      </div>
    </header>
    <div class="dropzone" id="drop">${icon('upload', 22)} Glissez-déposez un ou plusieurs fichiers .gpx / .tcx ici</div>
    <div class="toolbar">
      <label class="search">${icon('search', 16)}<input class="input" id="q" placeholder="Rechercher un parcours" value="${esc(view.q)}"></label>
      <div class="seg" id="filter">${FILTERS.map((f) => `<button data-v="${f.id}" class="${f.id === view.filter ? 'on' : ''}">${f.label}</button>`).join('')}</div>
      <select class="input" id="sort">${SORTS.map((x) => `<option value="${x.id}"${x.id === view.sort ? ' selected' : ''}>${x.label}</option>`).join('')}</select>
      <span class="muted small" id="count"></span>
    </div>
    <div class="cards" id="routeCards"></div>
    <div class="row gap wrap" style="margin-top:18px"><button class="btn ghost" id="addClassics">${icon('mountain')} Ajouter les grands classiques</button><button class="btn ghost" id="addDemos">${icon('plus')} Ajouter les parcours de démonstration</button></div>
  `;

  const cardsBox = root.querySelector('#routeCards');
  const paint = () => {
    const shown = visible(list);
    root.querySelector('#count').textContent = `${shown.length} / ${list.length} parcours`;
    cardsBox.innerHTML = list.length
      ? shown.length
        ? shown.map(cardHtml).join('')
        : '<div class="empty">Aucun parcours ne correspond à la recherche.</div>'
      : '<div class="empty">Aucun parcours. Importez un fichier GPX ou ajoutez les parcours de démonstration.</div>';
    cardsBox.querySelectorAll('.route-card').forEach((card) => bindCard(card, list.find((r) => r.id === card.dataset.id)));
  };
  // the card of one route drawn again, the others left alone
  const paintCard = (card, meta) => {
    const box = document.createElement('div');
    box.innerHTML = cardHtml(meta);
    const fresh = box.firstElementChild;
    card.replaceWith(fresh);
    bindCard(fresh, meta);
  };
  const bindCard = (card, meta) => {
    if (meta.prof) {
      requestAnimationFrame(() => drawMini(card.querySelector('canvas'), meta.prof));
      const mp = miniToProfile(meta.prof, meta.distance || 0);
      if (meta.distance) attachProfileHover(card.querySelector('canvas'), () => ({ prof: mp }));
    }
    card.querySelector('.ride').onclick = () => openSetup(meta.id);
    card.querySelector('.info').onclick = () => routeDetails(meta, () => render(root));
    card.querySelector('.card-title').onclick = () => routeDetails(meta, () => render(root));
    card.querySelector('.fav-btn').onclick = async () => {
      meta.fav = !meta.fav;
      const { _rides, _last, ...clean } = meta;
      await api.routes.saveMeta(clean);
      paint();
    };
    card.querySelector('.del').onclick = async () => {
      if (await deleteRoute(meta)) render(root);
    };
    card.querySelector('.rename').onclick = async () => {
      if (await renameRoute(meta)) render(root);
    };
  };
  paint();
  refreshSummaries(list, (r) => {
    const old = [...cardsBox.querySelectorAll('.route-card')].find((c) => c.dataset.id === r.id);
    if (old) paintCard(old, r);
  });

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
    view.sort = e.target.value;
    paint();
  };
  root.querySelector('#importGpx').onclick = async () => {
    const files = await api.files.open({ title: 'Importer des parcours', filters: [{ name: 'Traces GPS', extensions: ['gpx', 'tcx'] }] });
    if (files.length && (await importFiles(files, () => render(root)))) render(root);
  };
  root.querySelector('#addClassics').onclick = async () => {
    const n = await seedClassicRoutes();
    toast(n ? `${n} grand${n > 1 ? 's' : ''} classique${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''} : relief réel et photos dans la fiche de chacun.` : 'Les grands classiques sont déjà dans vos parcours.', n ? 'ok' : 'info', 6000);
    view.filter = 'classic';
    render(root);
  };
  root.querySelector('#addDemos').onclick = async () => {
    await seedDemoRoutes();
    render(root);
  };
  root.querySelector('#stravaRoutes').onclick = () => stravaRoutesDialog(() => render(root));
  const drop = root.querySelector('#drop');
  drop.ondragover = (e) => {
    e.preventDefault();
    drop.classList.add('over');
  };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = async (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    const files = [];
    for (const f of e.dataTransfer.files) if (/\.(gpx|tcx)$/i.test(f.name)) files.push({ name: f.name, text: await f.text() });
    if (!files.length) return toast('Seuls les fichiers .gpx et .tcx sont acceptés', 'warn');
    if (await importFiles(files, () => render(root))) render(root);
  };
}

async function renameRoute(meta) {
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
  if (!(await confirmDialog(`Supprimer le parcours « ${meta.name} » ? Vos sorties déjà faites dessus restent dans l’Historique.`, { ok: 'Supprimer', danger: true }))) return false;
  await api.routes.remove(meta.id);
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
  const prof = new RidePath(route, { start: 0, end: route.length, mode: 'once', laps: 1 }).profile(700);
  const finder = placeFinder(doc.places && doc.places.list);
  const sections = computeSections((d) => route.elevationAt(d), route.length, { placeAt: finder });
  // climbs: those found on the profile, plus the climbing sections (the same
  // list as during the ride, never a contradiction between the two)
  const climbs = findClimbs(route);
  for (const q of sections) {
    if (q.kind !== 'climb' || climbs.some((c) => c.start < q.end && c.end > q.start)) continue;
    climbs.push({ start: q.start, end: q.end, length: q.length, gain: q.gain, avg: q.avg, max: q.max, top: q.top });
  }
  climbs.sort((a, b) => a.start - b.start);
  const rides = (meta._rides || []).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const st = route.stats;
  const srcLabel = { gpx: 'Fichier GPX / TCX', strava: 'Itinéraire Strava', demo: 'Démonstration', classic: 'Grand classique (IGN)', reverse: 'Sens inverse d’un parcours' }[meta.source] || meta.source || '—';
  let changed = false;
  const m = modal({
    title: meta.name,
    wide: true,
    onClose: () => changed && onChange && onChange(),
    content: `
      <div class="rd-head">
        <canvas class="rd-map"></canvas>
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
      <canvas class="rd-prof"></canvas>
      ${reliefSection(doc, meta)}
      <h4>${icon('mountain', 16)} Montées (${climbs.length})</h4>
      ${climbs.length ? `<table class="rec-table"><thead><tr><th>Départ</th><th class="num">Longueur</th><th class="num">D+</th><th class="num">Pente moy.</th><th class="num">Pente max</th><th class="num">Sommet</th><th></th></tr></thead><tbody>
        ${climbs.map((c, i) => `<tr data-climb="${i}"><td>km ${fmtNum(c.start / 1000, 1)}</td><td class="num">${fmtKm(c.length, 1)}</td><td class="num">${fmtNum(c.gain)} m</td>
          <td class="num"><i class="swatch" style="background:${gradeColor(c.avg)}"></i>${fmtNum(c.avg, 1)} %</td><td class="num">${fmtNum(c.max, 1)} %</td><td class="num">${fmtNum(c.top)} m</td>
          <td class="num"><button class="btn sm" data-seg-climb="${i}" title="Suivre vos meilleurs passages sur cette montée">${icon('flag', 12)} Créer un segment</button> <button class="btn sm" data-ride-climb="${i}">${icon('repeat', 12)} Rouler en boucle</button></td></tr>`).join('')}
        </tbody></table>` : '<p class="muted small">Pas de montée notable (au moins 25 m de dénivelé à 3 % de moyenne).</p>'}
      <h4>${icon('flag', 16)} Sections (${sections.length})</h4>
      <p class="muted small">Découpage automatique : en roulant, chaque nouvelle section est annoncée et un bandeau indique la distance jusqu’à la suivante.${finder ? '' : ' Les noms des lieux (villages, cols) arrivent avec le relief réel, en France.'}</p>
      ${sections.length ? `<table class="rec-table sec-table"><thead><tr><th>#</th><th>Section</th><th>Départ</th><th class="num">Longueur</th><th class="num">Pente moy.</th><th class="num">D+ / D−</th></tr></thead><tbody>
        ${sections.map((q) => `<tr><td><span class="sec-k k-${q.kind}">${q.i + 1}</span></td><td><b>${esc(q.name)}</b>${q.cat ? ` <span class="badge">${catLabel(q.cat)}</span>` : ''}</td><td>km ${fmtNum(q.start / 1000, 1)}</td>
          <td class="num">${fmtKm(q.length, 1)}</td><td class="num"><i class="swatch" style="background:${gradeColor(q.avg)}"></i>${fmtNum(q.avg, 1)} %</td><td class="num">${fmtNum(Math.round(q.gain))} / ${fmtNum(Math.round(q.loss))} m</td></tr>`).join('')}
        </tbody></table>` : ''}
      <h4>${icon('clock', 16)} Vos sorties sur ce parcours (${rides.length})</h4>
      ${rides.length ? `<div class="list">${rides.slice(0, 8).map((r) => `<div class="list-row"><div><b>${esc(dayFr(r.createdAt))}</b> <span class="muted small">${esc(r.name)}</span></div>
          <div class="stats-row" style="margin:0"><span>${icon('clock', 14)} ${fmtDuration(r.duration)}</span><span>${icon('map', 14)} ${fmtKm(r.distance)}</span><span>${icon('bolt', 14)} ${fmtNum(r.avgPower)} W</span>
          <a href="#" data-ride="${esc(r.id)}">Détails</a></div></div>`).join('')}</div>` : '<p class="muted small">Pas encore roulé.</p>'}
      <div class="row gap wrap end" style="margin-top:18px">
        <button class="btn danger" id="rdDel">${icon('trash')} Supprimer</button>
        <button class="btn" id="rdRename">${icon('edit')} Renommer</button>
        <button class="btn" id="rdReverse">${icon('swap')} Créer le sens inverse</button>
        <button class="btn" id="rdGpx">${icon('download')} Exporter en GPX</button>
        <button class="btn primary" id="rdRide">${icon('play')} Rouler</button>
      </div>`,
  });
  const B = m.body;
  requestAnimationFrame(() => {
    const pc = B.querySelector('.rd-prof');
    let { w, h } = fitCanvas(pc);
    drawProfile(pc.getContext('2d'), 0, 0, w, h, prof, null, { labels: true, background: '#0e1526', sections });
    attachProfileHover(pc, () => ({ prof, sections }));
    const mc = B.querySelector('.rd-map');
    ({ w, h } = fitCanvas(mc));
    drawMinimap(mc.getContext('2d'), 0, 0, w, h, route, 0, { background: '#0e1526' });
  });
  B.querySelectorAll('[data-ride-climb]').forEach((b) => (b.onclick = () => {
    const c = climbs[+b.dataset.rideClimb];
    m.close();
    openSetup(meta.id, { start: c.start, end: c.end, mode: 'loop' });
  }));
  B.querySelectorAll('[data-seg-climb]').forEach((b) => (b.onclick = () => {
    const c = climbs[+b.dataset.segClimb];
    openSegmentEditor({ routeId: meta.id, start: c.start, end: c.end, onSaved: () => toast('Segment créé : vos meilleurs passages sont dans l’onglet « Segments ».', 'ok', 6000) });
  }));
  B.querySelectorAll('a[data-ride]').forEach((a) => (a.onclick = (e) => {
    e.preventDefault();
    openRideDetails(a.dataset.ride);
  }));
  B.querySelector('#rdRide').onclick = () => {
    m.close();
    openSetup(meta.id);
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
  B.querySelector('#rdReverse').onclick = async () => {
    const name = `${meta.name} (sens inverse)`;
    await saveRouteFromPoints(name, doc.points.slice().reverse(), 'reverse');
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
        b.disabled = true;
        b.textContent = '…';
        try {
          const gpx = await api.strava.routeGpx(b.dataset.id);
          const parsed = parseTrackFile(gpx, 'strava.gpx');
          const r = routes.find((x) => x.id === b.dataset.id);
          await saveRouteFromPoints(r.name || parsed.name, parsed.points, 'strava');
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
      ? `<b>Relief réel${t.imagery ? ' et photos aériennes' : ''}</b> téléchargés le ${esc(dayFr(t.at))}.${doc.gpxEle ? ' Altitude du tracé recalée sur le relief.' : ''}`
      : '<b>Décor 3D généré.</b> Téléchargez le relief réel et les photos aériennes autour du tracé : montagnes, vallées, champs et forêts à leur vraie place.'}
      <div class="muted tiny">${esc(CREDITS.dem)}${meta.source === 'classic' ? '<br>' + esc(CLASSICS_CREDIT) : ''}</div></div>
    <div class="row gap">
      ${doc.gpxEle ? '<button class="btn sm" id="rdGpxEle">Revenir à l’altitude du GPX</button>' : ''}
      <button class="btn sm ${t ? '' : 'primary'}" id="rdRelief">${icon('download', 14)} ${t ? 'Mettre à jour' : 'Relief réel'}</button>
    </div>
  </div>`;
}
