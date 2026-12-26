// Creation of a segment: choose one of your GPX, mark the beginning and the
// end on its profile (or start from one of its climbs), adjust to 10 m, name.
import { api } from '../api.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum } from '../ui/format.js';
import { gradeColor } from '../ui/charts.js';
import { closeupHtml, overviewHtml, rangeEditor } from '../ui/rangeedit.js';
import { Route } from '../route/route.js';
import { portionsOf } from '../route/portions.js';
import { SEGMENT_MIN, segmentFacts } from '../stats/segments.js';
import { saveSegment } from '../stats/segmentlib.js';

let lastRoute = null; // the GPX of the last segment made

// The portions of a route (the rider's own list when there is one), its climbs
// first: ready-made segments.
export function suggestions(route, doc) {
  return portionsOf(route, doc).list
    .filter((q) => q.end - q.start >= SEGMENT_MIN)
    .map((q) => ({ start: q.start, end: q.end, avg: q.avg, climb: q.kind === 'climb', name: q.name }))
    .sort((a, b) => b.climb - a.climb || a.start - b.start);
}

const byName = new Intl.Collator('fr', { sensitivity: 'base' }).compare;
// "Alpe d’Huez (depuis Le Bourg-d’Oisans)" -> "Alpe d’Huez"
const shortName = (t) => String(t || '').replace(/\s*\([^)]*\)\s*$/, '').trim() || String(t || '');

/**
 * @param {{routeId?:string, start?:number, end?:number, old?:object, onSaved?:Function}} opts
 *   old: the summary of the segment whose limits are changed
 */
export async function openSegmentEditor(opts = {}) {
  const { old = null, onSaved = null } = opts;
  const routes = (await api.routes.list()).sort((a, b) => byName(a.name, b.name));
  if (!routes.length) return toast('Importez d’abord un GPX dans « Parcours » : les segments se choisissent dessus.', 'warn', 6000);
  // your own GPX first, then the classics and the demos
  const own = routes.filter((r) => r.source !== 'classic' && r.source !== 'demo'), rest = routes.filter((r) => !own.includes(r));
  const wanted = opts.routeId || (old && old.routeId) || lastRoute;
  let routeId = routes.some((r) => r.id === wanted) ? wanted : (own[0] || rest[0]).id;
  const options = (list) => list.map((r) => `<option value="${esc(r.id)}">${esc(r.name)} · ${fmtKm(r.distance)}</option>`).join('');

  const m = modal({
    title: old ? `Limites du segment « ${old.name} »` : 'Nouveau segment',
    wide: true,
    onClose: () => range.destroy(),
    content: `
    <div class="setup sg-edit">
      <div class="sg-edit-head">
        <label class="inline-label">Parcours<select class="input" id="sgRoute">${own.length ? `<optgroup label="Mes GPX">${options(own)}</optgroup>` : ''}${rest.length ? `<optgroup label="Classiques et démo">${options(rest)}</optgroup>` : ''}</select></label>
        <label class="inline-label">Nom du segment<input class="input" id="sgName" maxlength="90"></label>
      </div>
      <h4>${icon('map', 16)} Le parcours entier</h4>
      ${overviewHtml}
      <div class="muted small">Faites glisser la souris sur le profil, du début à la fin de votre segment, ou choisissez une portion :</div>
      <div class="sg-sug" id="sgSug"></div>
      <h4>${icon('target', 16)} Votre segment</h4>
      ${closeupHtml}
      <div class="row end gap" style="margin-top:16px">
        <div class="muted small grow">Le segment compte dans le sens du parcours. Vos anciennes sorties qui passent dessus sont retrouvées, même faites avec un autre GPX de la même route.</div>
        <button class="btn ghost" id="sgCancel">Annuler</button>
        <button class="btn primary" id="sgSave">${icon('check', 16)} ${old ? 'Enregistrer' : 'Créer le segment'}</button>
      </div>
    </div>`,
  });
  const B = m.body, $ = (s) => B.querySelector(s);
  const nameEl = $('#sgName');
  let doc = null, route = null, sug = [];
  let named = !!old; // the rider typed a name: it is not replaced any more
  if (old) nameEl.value = old.name;

  const autoName = () => {
    const { start, end } = range;
    const near = sug.find((o) => Math.abs(o.start - start) < 0.04 * (end - start) + 30 && Math.abs(o.end - end) < 0.04 * (end - start) + 30);
    const whole = start < 30 && end > route.length - 30;
    const what = whole ? 'Parcours entier' : near ? near.name : `Km ${fmtNum(start / 1000, 1)} à ${fmtNum(end / 1000, 1)}`;
    const name = shortName(doc.name), plain = (t) => t.toLowerCase().replace(/’/g, "'");
    // ("Montée du col du Galibier" says already where it is)
    return (plain(what).includes(plain(name)) ? what : `${name} · ${what}`).slice(0, 90);
  };

  const range = rangeEditor(B, {
    min: SEGMENT_MIN,
    facts: (start, end) => {
      const f = segmentFacts(route, start, end);
      return `<span><label>Longueur</label><b>${fmtKm(f.length, 2)}</b></span><span><label>Dénivelé +</label><b>${fmtNum(f.gain)} m</b></span>
      <span><label>Pente moyenne</label><b><i class="swatch" style="background:${gradeColor(f.avg)}"></i>${fmtNum(f.avg, 1)} %</b></span><span><label>Pente max</label><b>${fmtNum(f.max, 1)} %</b></span>
      <span><label>Altitude</label><b>${fmtNum(f.e0)} → ${fmtNum(f.e1)} m</b></span>`;
    },
    onChange: () => {
      if (!named) nameEl.value = autoName();
      B.querySelectorAll('#sgSug button').forEach((b) => {
        const o = sug[+b.dataset.i];
        b.classList.toggle('on', Math.abs(o.start - range.start) < 6 && Math.abs(o.end - range.end) < 6);
      });
    },
  });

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
    range.load(route);
    sug = suggestions(route, doc);
    $('#sgRoute').value = id;
    $('#sgSug').innerHTML = sug.slice(0, 24).map((o, i) => `<button class="btn sm" data-i="${i}"><i class="swatch" style="background:${gradeColor(o.avg)}"></i>${esc(o.name)}<small>${fmtKm(o.end - o.start, 1)}${o.avg == null ? '' : ` à ${fmtNum(o.avg, 1)} %`}</small></button>`).join('');
    B.querySelectorAll('#sgSug button').forEach((btn) => (btn.onclick = () => range.set(sug[+btn.dataset.i].start, sug[+btn.dataset.i].end)));
    const first = sug.filter((o) => o.climb).sort((p, q) => (q.end - q.start) * q.avg - (p.end - p.start) * p.avg)[0];
    if (a == null) [a, b] = first ? [first.start, first.end] : [0, route.length];
    range.set(a, b);
  }

  nameEl.oninput = () => (named = nameEl.value.trim() !== '');
  $('#sgRoute').onchange = (e) => load(e.target.value);
  $('#sgCancel').onclick = () => m.close();
  $('#sgSave').onclick = async () => {
    if (!route) return;
    const btn = $('#sgSave');
    btn.disabled = true;
    try {
      const meta = await saveSegment({ name: nameEl.value.trim() || autoName(), route, routeDoc: doc, start: range.start, end: range.end, old });
      lastRoute = routeId;
      m.close();
      toast(old ? 'Segment modifié' : 'Segment créé : recherche de vos passages…', 'ok');
      if (onSaved) onSaved(meta);
    } catch (e) {
      btn.disabled = false;
      toast('Le segment n’a pas pu être enregistré : ' + (e.message || e), 'error', 6000);
    }
  };
  const given = opts.start != null && opts.end != null ? [opts.start, opts.end] : old && old.routeId === routeId ? [old.start, old.end] : [null, null];
  await new Promise((ok) => requestAnimationFrame(ok));
  await load(routeId, ...given);
}
