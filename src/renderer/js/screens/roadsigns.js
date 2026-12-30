// « Feux et stops »: for each route, where one will have to stop outside, on the map, on
// the profile and in a list; from there, the same place in 3D.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { Route } from '../route/route.js';
import { countOf, covered, KINDS, SIGNS, signsOf } from '../route/signs.js';
import { attachProfileHover } from '../ui/profilehover.js';
import { drawProfile, fitCanvas } from '../ui/charts.js';
import { esc } from '../ui/dom.js';
import { fmtKm, fmtNum } from '../ui/format.js';
import { icon } from '../ui/icons.js';
import { signSvg } from '../ui/signmark.js';
import { zoomView } from '../views/zoomview.js';

const SORTS = [['few', 'Le moins d’arrêts'], ['many', 'Le plus d’arrêts'], ['long', 'Du plus long au plus court'], ['name', 'Par nom']];
const memo = { id: null, sort: 'few', off: [], cols: false };
let visit = 0, wish = null, off = () => {};

/** The place to show when the tab opens */
export const askFor = (id) => (wish = id);

const far = (m) => (m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : fmtKm(m));
const plural = (n, one, many) => `${fmtNum(n)} ${n > 1 ? many : one}`;
export const saySigns = (c) => [c.light ? plural(c.light, 'feu', 'feux') : '', c.stop ? plural(c.stop, 'stop', 'stops') : ''].filter(Boolean).join(' · ') || 'aucun feu ni stop';
const counted = (m) => !!m.signs && m.signs.v === SIGNS && Math.abs(m.signs.len - m.distance) < 60;

/** The longest stretch without a light or a stop: [from, to] (m) */
export function freeRun(list, length) {
  let best = [0, 0], last = 0;
  for (const d of [...list.map((q) => q.d), length]) {
    if (d - last > best[1] - best[0]) best = [last, d];
    last = d;
  }
  return best;
}

// Counted once for each route, then kept with it
export async function countSigns(m, route = null) {
  if (!route) {
    const doc = await api.routes.get(m.id);
    if (!doc) return null;
    try {
      route = new Route(doc);
    } catch {
      return null;
    }
  }
  const list = await signsOf(route), c = countOf(list);
  if (!counted(m) || m.signs.light !== c.light || m.signs.stop !== c.stop) {
    m.signs = { v: SIGNS, len: Math.round(route.length), ...c };
    await api.routes.patchMeta(m.id, { signs: m.signs });
  }
  return { route, list };
}

export function dispose() {
  visit++;
  off();
  off = () => {};
}

export async function render(root) {
  const mine = ++visit, live = () => mine === visit;
  off();
  const all = await api.routes.list();
  if (!live()) return;
  root.innerHTML = `<header class="page-head"><div><h1>Feux et stops</h1><p class="muted">Où vous devrez vous arrêter dehors, dans votre sens de marche. Ils sont aussi au bord de la route en 3D, et ne changent jamais votre vitesse.</p></div></header>
    ${all.length ? `<div class="fst"><aside class="fst-side card">
        <input class="input" type="search" id="sgFind" placeholder="Chercher un parcours" aria-label="Chercher un parcours">
        <select class="input" id="sgSort" aria-label="Trier">${SORTS.map(([v, t]) => `<option value="${v}"${v === memo.sort ? ' selected' : ''}>${t}</option>`).join('')}</select>
        ${all.some((m) => m.source === 'classic') ? `<label class="check small"><input type="checkbox" id="sgCols"${memo.cols ? ' checked' : ''}> Montrer aussi les cols</label>` : ''}
        <div class="fst-list" id="sgList"></div></aside>
      <section class="fst-main" id="sgMain"></section></div>` : '<div class="empty">Importez un parcours dans l’onglet « Parcours » : ses feux et ses stops s’afficheront ici.</div>'}
    <p class="muted small fst-credit">Feux et stops : © les contributeurs d’OpenStreetMap (licence ODbL), par Overture Maps, décembre 2026. Il peut en manquer, ou en rester d’anciens : dehors, fiez-vous toujours à la route.</p>`;
  if (!all.length) return;
  const $ = (s) => root.querySelector(s);
  let find = '', close = () => {};
  const rate = (m) => (counted(m) ? (m.signs.light + m.signs.stop) / Math.max(1, m.distance / 10000) : null);
  const seen = () => {
    const key = (m) => ({ few: rate(m) ?? 1e9, many: -(rate(m) ?? -1e9), long: -m.distance, name: 0 })[memo.sort];
    return all.filter((m) => (memo.cols || m.source !== 'classic' || m.id === memo.id) && (!find || m.name.toLowerCase().includes(find)))
      .sort((a, b) => key(a) - key(b) || a.name.localeCompare(b.name, 'fr', { numeric: true }));
  };
  const row = (m) => `<button class="fst-row${m.id === memo.id ? ' on' : ''}" data-id="${esc(m.id)}"><b>${esc(m.name)}</b><small>${fmtKm(m.distance)}${counted(m) ? ` · ${m.signs.light + m.signs.stop ? `${fmtNum(rate(m), 1)} pour 10 km` : 'aucun arrêt'}` : ''}</small>
    <span class="fst-n">${counted(m) ? `${signSvg('light', 15)}${m.signs.light} ${signSvg('stop', 15)}${m.signs.stop}` : '…'}</span></button>`;
  const list = () => {
    const some = seen(), L = $('#sgList'), at = L.scrollTop;
    L.innerHTML = some.length ? some.map(row).join('') : '<p class="muted small">Aucun parcours à ce nom.</p>';
    L.scrollTop = at;
  };
  $('#sgList').onclick = (e) => {
    const b = e.target.closest('[data-id]');
    if (b) void open(b.dataset.id);
  };
  $('#sgFind').oninput = (e) => ((find = e.target.value.trim().toLowerCase()), list());
  $('#sgSort').onchange = (e) => ((memo.sort = e.target.value), list());
  if ($('#sgCols')) $('#sgCols').onchange = (e) => ((memo.cols = e.target.checked), list(), void rest());

  // ---- one route
  async function open(id) {
    const m = all.find((x) => x.id === id), box = $('#sgMain');
    if (!m) return;
    memo.id = id;
    close();
    close = () => {};
    list();
    box.innerHTML = '<p class="muted">Lecture du parcours…</p>';
    const got = await countSigns(m).catch(() => null);
    if (!live() || memo.id !== id) return;
    if (!got) {
      box.innerHTML = '<div class="empty">Ce parcours n’a pas pu être lu.</div>';
      return;
    }
    list();
    const { route, list: signs } = got, c = countOf(signs), [a, b] = freeRun(signs, route.length), total = c.light + c.stop;
    box.innerHTML = `<div class="fst-head"><div class="grow"><h2>${esc(m.name)}</h2><p class="muted">${total ? `${saySigns(c)}, soit un arrêt tous les ${far(route.length / total)} en moyenne` : covered(route) ? 'Aucun feu ni stop connu sur ce parcours.' : 'Ce parcours sort de la région connue (la France et ses abords).'}</p></div>
        <button class="btn" id="sgLook">${icon('eye')} Aperçu 3D</button></div>
      ${total ? `<p class="fst-free">${icon('route', 16)} Plus longue portion sans arrêt : <b>${far(b - a)}</b>, du km ${fmtNum(a / 1000, 1)} au km ${fmtNum(b / 1000, 1)}</p>` : ''}
      <div class="fst-map" id="sgMap"></div><canvas class="fst-prof" id="sgProf"></canvas>
      ${total ? `<div class="gm-chips" id="sgKinds">${Object.entries(KINDS).filter(([k]) => c[k]).map(([k, v]) => `<button class="gm-chip" data-k="${k}" aria-pressed="${!memo.off.includes(k)}">${signSvg(k, 16)} ${v.many[0].toUpperCase() + v.many.slice(1)} (${c[k]})</button>`).join('')}</div>
      <div class="fst-places" id="sgPlaces"></div>` : ''}`;
    const canvas = $('#sgProf'), s = Array.from({ length: 900 }, (_, i) => (i * route.length) / 899), prof = { s, e: s.map((d) => route.elevationAt(d)), g: s.map((d) => route.gradeAt(d)), length: route.length };
    let shown = [], at = -1;
    const draw = () => {
      const { w, h, dpr } = fitCanvas(canvas), ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, w, h);
      drawProfile(ctx, 0, 0, w, h, prof, null, { background: '#0e1526', labels: route.hasElevation, labelSize: 12 * dpr, signs: shown.map((q) => ({ s: q.d, kind: q.kind })), signSize: 8 * dpr });
    };
    const map = zoomView($('#sgMap'), { route, canvas, fixed: true, onSign: (i) => pick(i) });
    const size = new ResizeObserver(draw);
    size.observe(canvas);
    attachProfileHover(canvas, () => ({ prof }));
    close = () => (size.disconnect(), map.destroy());
    off = () => close();
    const look = (d) => app.openPreview(id, () => app.navigate('signs'), { at: d });
    const pick = (i, go = false) => {
      at = i;
      map.signs(shown, i);
      if (go) map.look(shown[i].d);
      const P = $('#sgPlaces');
      P.querySelectorAll('.on').forEach((x) => x.classList.remove('on'));
      const line = P.querySelector(`[data-i="${i}"]`);
      if (!line) return;
      line.classList.add('on');
      if (!go) line.scrollIntoView({ block: 'nearest' });
    };
    const show = () => {
      shown = signs.filter((q) => !memo.off.includes(q.kind));
      at = -1;
      map.signs(shown);
      draw();
      if (!total) return;
      $('#sgPlaces').innerHTML = shown.length ? shown.map((q, i) => `<div class="fst-place" data-i="${i}"><button class="fst-go" title="Voir sur la carte">${signSvg(q.kind, 22)}<b>km ${fmtNum(q.d / 1000, 1)}</b><span>${KINDS[q.kind].name}</span><small>${i ? `${far(q.d - shown[i - 1].d)} après le précédent` : `à ${far(q.d)} du départ`}</small></button><button class="btn ghost sm" data-look title="Voir cet endroit en 3D">${icon('eye', 14)} 3D</button></div>`).join('') : '<p class="muted small">Tout est masqué.</p>';
    };
    if (total) {
      $('#sgPlaces').onclick = (e) => {
        const p = e.target.closest('[data-i]');
        if (!p) return;
        // (a little before it, to see it come)
        if (e.target.closest('[data-look]')) look(Math.max(0, shown[+p.dataset.i].d - 45));
        else pick(+p.dataset.i, true);
      };
      $('#sgKinds').onclick = (e) => {
        const k = e.target.closest('[data-k]');
        if (!k) return;
        memo.off = memo.off.includes(k.dataset.k) ? memo.off.filter((x) => x !== k.dataset.k) : [...memo.off, k.dataset.k];
        k.setAttribute('aria-pressed', !memo.off.includes(k.dataset.k));
        show();
      };
    }
    $('#sgLook').onclick = () => look(at >= 0 ? Math.max(0, shown[at].d - 45) : 0);
    show();
  }

  // ---- the others, quietly
  let busy = false;
  async function rest() {
    if (busy) return;
    busy = true;
    for (const m of seen()) {
      if (!live()) return;
      if (counted(m)) continue;
      await countSigns(m).catch(() => null);
      if (!live()) return;
      list();
      await new Promise((r) => setTimeout(r, 30));
    }
    busy = false;
  }
  const first = wish && all.some((m) => m.id === wish) ? wish : all.some((m) => m.id === memo.id) ? memo.id : (seen()[0] || all[0]).id;
  wish = null;
  await open(first);
  if (live()) void rest();
}

/** In the sheet of a route: how many, and the way to the tab */
export async function signsLine(el, meta, route, go) {
  const got = await countSigns(meta, route).catch(() => null);
  if (!got || !el.isConnected) return null;
  const c = countOf(got.list), total = c.light + c.stop, [a, b] = freeRun(got.list, route.length);
  el.innerHTML = `<h4>${icon('lights', 16)} Feux et stops</h4><div class="row gap wrap center"><p class="muted small grow" style="margin:0">${total ? `${signSvg('light', 15)} <b>${c.light}</b> ${signSvg('stop', 15)} <b>${c.stop}</b> dans votre sens de marche. Plus longue portion sans arrêt : <b>${far(b - a)}</b>.` : covered(route) ? 'Aucun feu ni stop connu sur ce parcours.' : 'Ce parcours sort de la région connue (la France et ses abords).'}</p>${total ? '<button class="btn sm">Voir où</button>' : ''}</div>`;
  if (total) el.querySelector('button').onclick = () => {
    askFor(meta.id);
    go();
  };
  return got.list;
}
