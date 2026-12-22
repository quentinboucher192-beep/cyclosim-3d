// Creation of a segment: choose one of your GPX, mark the beginning and the
// end on its profile (or start from one of its climbs), adjust to 10 m, name.
import { api } from '../api.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum } from '../ui/format.js';
import { drawProfile, drawMinimap, fitCanvas, gradeColor } from '../ui/charts.js';
import { attachProfileHover } from '../ui/profilehover.js';
import { Route } from '../route/route.js';
import { RidePath } from '../route/ridepath.js';
import { findClimbs } from '../route/climbs.js';
import { computeSections, placeFinder } from '../route/sections.js';
import { SEGMENT_MIN, segmentFacts } from '../stats/segments.js';
import { saveSegment } from '../stats/segmentlib.js';

let lastRoute = null; // the GPX of the last segment made

// The climbs of a route, then its other sections: ready-made segments.
export function suggestions(route, doc) {
  const sections = computeSections((d) => route.elevationAt(d), route.length, { placeAt: placeFinder(doc.places && doc.places.list) });
  const out = [];
  let k = 0;
  for (const c of findClimbs(route)) {
    k++;
    // the name of the section that covers the most of it
    let name = null, most = 0.5;
    for (const q of sections) {
      if (q.kind !== 'climb') continue;
      const share = (Math.min(q.end, c.end) - Math.max(q.start, c.start)) / Math.max(q.length, c.length);
      if (share > most) (most = share), (name = q.name);
    }
    out.push({ start: c.start, end: c.end, avg: c.avg, climb: true, name: name || `Montée n°${k}` });
  }
  // a section that is nearly the same portion as a climb is not proposed twice
  const alike = (a, b) => (Math.min(a.end, b.end) - Math.max(a.start, b.start)) / (Math.max(a.end, b.end) - Math.min(a.start, b.start)) > 0.85;
  for (const q of sections) {
    if (out.some((o) => alike(o, q))) continue;
    out.push({ start: q.start, end: q.end, avg: q.avg, climb: q.kind === 'climb', name: q.name });
  }
  return out.filter((o) => o.end - o.start >= SEGMENT_MIN).sort((a, b) => b.climb - a.climb || a.start - b.start);
}

// "Alpe d’Huez (depuis Le Bourg-d’Oisans)" -> "Alpe d’Huez"
const shortName = (t) => String(t || '').replace(/\s*\([^)]*\)\s*$/, '').trim() || String(t || '');

/**
 * @param {{routeId?:string, start?:number, end?:number, old?:object, onSaved?:Function}} opts
 *   old: the summary of the segment whose limits are changed
 */
export async function openSegmentEditor(opts = {}) {
  const { old = null, onSaved = null } = opts;
  const routes = (await api.routes.list()).sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
  if (!routes.length) return toast('Importez d’abord un GPX dans « Parcours » : les segments se choisissent dessus.', 'warn', 6000);
  // your own GPX first, then the classics and the demos
  const own = routes.filter((r) => r.source !== 'classic' && r.source !== 'demo'), rest = routes.filter((r) => !own.includes(r));
  const wanted = opts.routeId || (old && old.routeId) || lastRoute;
  let routeId = routes.some((r) => r.id === wanted) ? wanted : (own[0] || rest[0]).id;
  const options = (list) => list.map((r) => `<option value="${esc(r.id)}">${esc(r.name)} · ${fmtKm(r.distance)}</option>`).join('');

  const m = modal({
    title: old ? `Limites du segment « ${old.name} »` : 'Nouveau segment',
    wide: true,
    onClose: () => window.removeEventListener('resize', redraw),
    content: `
    <div class="setup sg-edit">
      <div class="sg-edit-head">
        <label class="inline-label">Parcours<select class="input" id="sgRoute">${own.length ? `<optgroup label="Mes GPX">${options(own)}</optgroup>` : ''}${rest.length ? `<optgroup label="Classiques et démo">${options(rest)}</optgroup>` : ''}</select></label>
        <label class="inline-label">Nom du segment<input class="input" id="sgName" maxlength="90"></label>
      </div>
      <h4>${icon('map', 16)} Le parcours entier</h4>
      <div class="sg-edit-top">
        <canvas class="setup-prof" id="sgProf"></canvas>
        <canvas class="setup-map" id="sgMap"></canvas>
      </div>
      <div class="muted small">Faites glisser la souris sur le profil, du début à la fin de votre segment, ou choisissez une portion :</div>
      <div class="sg-sug" id="sgSug"></div>
      <h4>${icon('target', 16)} Votre segment</h4>
      <canvas class="setup-prof sg-zoom" id="sgZoom"></canvas>
      <div class="muted small">Tirez les deux bords orange pour ajuster.</div>
      <div class="sg-limits">
        ${['Début', 'Fin'].map((t, i) => `<div class="sg-step"><label for="sg${i}">${t}</label>
          <button class="btn sm" data-e="${i}" data-d="-100">− 100 m</button><button class="btn sm" data-e="${i}" data-d="-10">− 10 m</button>
          <input class="input num" id="sg${i}" type="number" step="0.01" min="0"> km
          <button class="btn sm" data-e="${i}" data-d="10">+ 10 m</button><button class="btn sm" data-e="${i}" data-d="100">+ 100 m</button></div>`).join('')}
      </div>
      <div class="sg-facts" id="sgFacts"></div>
      <div class="row end gap" style="margin-top:16px">
        <div class="muted small grow">Le segment compte dans le sens du parcours. Vos anciennes sorties qui passent dessus sont retrouvées, même faites avec un autre GPX de la même route.</div>
        <button class="btn ghost" id="sgCancel">Annuler</button>
        <button class="btn primary" id="sgSave">${icon('check', 16)} ${old ? 'Enregistrer' : 'Créer le segment'}</button>
      </div>
    </div>`,
  });
  const B = m.body, $ = (s) => B.querySelector(s);
  const full = $('#sgProf'), zoom = $('#sgZoom'), map = $('#sgMap'), nameEl = $('#sgName');
  let doc = null, route = null, prof = null, sug = [];
  let start = 0, end = 0;
  let named = !!old; // the rider typed a name: it is not replaced any more
  if (old) nameEl.value = old.name;

  // the part of the road shown around the segment, fixed while it is dragged
  let win = [0, 1];
  const frame = () => {
    const room = Math.max(150, (end - start) * 0.15);
    win = [Math.max(0, start - room), Math.min(route.length, end + room)];
  };

  function redraw() {
    if (!route || !full.isConnected) return;
    let { w, h, dpr } = fitCanvas(full);
    let ctx = full.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    drawProfile(ctx, 0, 0, w, h, prof, null, { selection: [start, end], labels: true, background: '#0e1526' });
    ({ w, h, dpr } = fitCanvas(zoom));
    ctx = zoom.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const fine = fineProfile();
    drawProfile(ctx, 0, 0, w, h, fine, null, { from: win[0] - fine.off, to: win[1] - fine.off, selection: [start - fine.off, end - fine.off], labels: true, background: '#0e1526', minRange: 20 });
    for (const d of [start, end]) {
      const x = ((d - win[0]) / (win[1] - win[0])) * w;
      ctx.fillStyle = '#ff6a2b';
      ctx.beginPath();
      ctx.roundRect(x - 5 * dpr, h / 2 - 17 * dpr, 10 * dpr, 34 * dpr, 4 * dpr);
      ctx.fill();
      ctx.fillStyle = '#ffffffcc';
      for (const o of [-1.5, 1.5]) ctx.fillRect(x + o * dpr - 0.5 * dpr, h / 2 - 7 * dpr, dpr, 14 * dpr);
    }
    ({ w, h } = fitCanvas(map));
    ctx = map.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    drawMinimap(ctx, 0, 0, w, h, route, start, { range: [start, end], background: '#0e1526' });
  }

  // profile of the window at full resolution (the whole route has few points)
  let fineKey = '', fineP = null;
  function fineProfile() {
    const key = win.join();
    if (key !== fineKey) {
      const n = 600, s = [], e = [], g = [], len = win[1] - win[0];
      for (let i = 0; i < n; i++) {
        const d = win[0] + (len * i) / (n - 1);
        s.push(d - win[0]);
        e.push(route.elevationAt(d));
        g.push(route.meanGrade(Math.max(0, d - len / n / 2), Math.min(route.length, d + len / n / 2)));
      }
      fineKey = key;
      fineP = { s, e, g, length: len, off: win[0] };
    }
    return fineP;
  }

  const autoName = () => {
    const near = sug.find((o) => Math.abs(o.start - start) < 0.04 * (end - start) + 30 && Math.abs(o.end - end) < 0.04 * (end - start) + 30);
    const whole = start < 30 && end > route.length - 30;
    const what = whole ? 'Parcours entier' : near ? near.name : `Km ${fmtNum(start / 1000, 1)} à ${fmtNum(end / 1000, 1)}`;
    return `${shortName(doc.name)} · ${what}`.slice(0, 90);
  };

  const update = () => {
    const f = segmentFacts(route, start, end);
    $('#sg0').value = (start / 1000).toFixed(2);
    $('#sg1').value = (end / 1000).toFixed(2);
    $('#sgFacts').innerHTML = `<span><label>Longueur</label><b>${fmtKm(f.length, 2)}</b></span><span><label>Dénivelé +</label><b>${fmtNum(f.gain)} m</b></span>
      <span><label>Pente moyenne</label><b><i class="swatch" style="background:${gradeColor(f.avg)}"></i>${fmtNum(f.avg, 1)} %</b></span><span><label>Pente max</label><b>${fmtNum(f.max, 1)} %</b></span>
      <span><label>Altitude</label><b>${fmtNum(f.e0)} → ${fmtNum(f.e1)} m</b></span>`;
    if (!named) nameEl.value = autoName();
    B.querySelectorAll('#sgSug button').forEach((b) => {
      const o = sug[+b.dataset.i];
      b.classList.toggle('on', Math.abs(o.start - start) < 6 && Math.abs(o.end - end) < 6);
    });
    redraw();
  };
  // edge: 0 = the beginning, 1 = the end; the other one never moves
  const setEdge = (edge, d, keep = false) => {
    if (!route) return; // still loading
    if (edge === 0) start = Math.max(0, Math.min(d, end - SEGMENT_MIN));
    else end = Math.min(route.length, Math.max(d, start + SEGMENT_MIN));
    if (!keep) frame();
    update();
  };
  const setBoth = (a, b, keep = false) => {
    a = Math.max(0, Math.min(a, route.length - SEGMENT_MIN));
    start = a;
    end = Math.min(route.length, Math.max(b, a + SEGMENT_MIN));
    if (!keep) frame();
    update();
  };

  async function load(id, a, b) {
    const d = await api.routes.get(id);
    let r;
    try {
      r = new Route(d);
    } catch (e) {
      return toast(e.message || 'Parcours illisible', 'error');
    }
    if (r.length < SEGMENT_MIN * 2) return toast('Ce parcours est trop court pour un segment.', 'warn');
    doc = d;
    route = r;
    routeId = id;
    fineKey = '';
    prof = new RidePath(route, {}).profile(700);
    sug = suggestions(route, doc);
    $('#sgRoute').value = id;
    $('#sgSug').innerHTML = sug.slice(0, 24).map((o, i) => `<button class="btn sm" data-i="${i}"><i class="swatch" style="background:${gradeColor(o.avg)}"></i>${esc(o.name)}<small>${fmtKm(o.end - o.start, 1)} à ${fmtNum(o.avg, 1)} %</small></button>`).join('');
    B.querySelectorAll('#sgSug button').forEach((btn) => (btn.onclick = () => setBoth(sug[+btn.dataset.i].start, sug[+btn.dataset.i].end)));
    const first = sug.filter((o) => o.climb).sort((p, q) => (q.end - q.start) * q.avg - (p.end - p.start) * p.avg)[0];
    if (a == null) [a, b] = first ? [first.start, first.end] : [0, route.length];
    setBoth(a, b);
  }

  // choice on the whole route: from the first point to the point dragged to
  const at = (c, e, from, to) => {
    const r = c.getBoundingClientRect();
    return from + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (to - from);
  };
  let from = null;
  full.onpointerdown = (e) => {
    if (!route) return;
    from = at(full, e, 0, route.length);
    full.setPointerCapture(e.pointerId);
  };
  full.onpointermove = (e) => {
    if (from == null) return;
    const d = at(full, e, 0, route.length);
    if (Math.abs(d - from) < Math.max(SEGMENT_MIN, route.length * 0.004)) return;
    setBoth(Math.min(from, d), Math.max(from, d));
  };
  full.onpointerup = full.onpointercancel = () => (from = null);
  attachProfileHover(full, () => (from == null && prof ? { prof } : null));
  // the two edges, on the close-up
  let edge = null;
  zoom.onpointerdown = (e) => {
    if (!route) return;
    const d = at(zoom, e, win[0], win[1]);
    edge = Math.abs(d - start) <= Math.abs(d - end) ? 0 : 1;
    zoom.setPointerCapture(e.pointerId);
    setEdge(edge, d, true);
  };
  zoom.onpointermove = (e) => {
    if (edge != null) setEdge(edge, at(zoom, e, win[0], win[1]), true);
  };
  zoom.onpointerup = zoom.onpointercancel = () => {
    if (edge == null) return;
    edge = null;
    frame();
    update();
  };
  attachProfileHover(zoom, () => {
    if (edge != null || !route) return null;
    const p = fineProfile();
    return { prof: p, offset: p.off };
  });
  zoom.style.cursor = 'ew-resize';

  for (const i of [0, 1]) $('#sg' + i).onchange = (e) => Number.isFinite(+e.target.value) && setEdge(i, +e.target.value * 1000);
  B.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => setEdge(+b.dataset.e, (b.dataset.e === '0' ? start : end) + +b.dataset.d)));
  nameEl.oninput = () => (named = nameEl.value.trim() !== '');
  $('#sgRoute').onchange = (e) => load(e.target.value);
  $('#sgCancel').onclick = () => m.close();
  $('#sgSave').onclick = async () => {
    if (!route) return;
    const btn = $('#sgSave');
    btn.disabled = true;
    try {
      const meta = await saveSegment({ name: nameEl.value.trim() || autoName(), route, routeDoc: doc, start, end, old });
      lastRoute = routeId;
      m.close();
      toast(old ? 'Segment modifié' : 'Segment créé : recherche de vos passages…', 'ok');
      if (onSaved) onSaved(meta);
    } catch (e) {
      btn.disabled = false;
      toast('Le segment n’a pas pu être enregistré : ' + (e.message || e), 'error', 6000);
    }
  };
  window.addEventListener('resize', redraw);
  const given = opts.start != null && opts.end != null ? [opts.start, opts.end] : old && old.routeId === routeId ? [old.start, old.end] : [null, null];
  await new Promise((ok) => requestAnimationFrame(ok));
  await load(routeId, ...given);
}
