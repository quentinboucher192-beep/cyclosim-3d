// In the sheet of a ride: the heart, the cadence and the speed under its power,
// and the segments that it went over, with their place in the rider's ranking.
import { app } from '../ctx.js';
import { esc } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtKm, fmtNum, fmtTime } from '../ui/format.js';
import { gradeColor } from '../ui/charts.js';
import { axisChoice, Curves, powerHead } from '../ui/curves.js';
import { rideCurves, standing } from '../stats/passage.js';
import { batteryOf } from '../stats/battery.js';
import { outsideRuns } from '../stats/outside.js';
import { draftedIn, listSegments, rideFacts, unread, updateEfforts, updateRide, withRides } from '../stats/segmentlib.js';
import { simulated } from '../stats/simulated.js';
import { againHtml, Passages, passageOf, showPassage, wireAgain } from './segmentcurves.js';

const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
const dash = '<span class="muted">—</span>';
const nb = '\u00a0';
const MANY = 12, FEW = 8; // more passages than MANY: only the FEW first ones, the others on a click
const th = (n) => (n === 1 ? '1er' : `${n}e`);
const plural = (n, one, many = one + 's') => `${n}${nb}${n > 1 ? many : one}`;

// The other quantities under the chart of the power (a RideChart), with its
// horizontal axis and its line. body: the sheet. Returns { dispose }.
export function curvesUnder(body, doc, chart) {
  const box = body.querySelector('#rdRows'), s = doc.summary, P = doc.profile || {}, data = rideCurves(doc.samples, s, doc.battery || (P.ftp ? batteryOf(P.ftp, P.weightKg) : null));
  if (!data) return { dispose() {} };
  body.querySelector('#rdPower').innerHTML = powerHead(s.avgPower, s.maxPower);
  axisChoice(body.querySelector('#rdAxis'), 'ride');
  chart.mean = s.avgPower;
  const curves = new Curves(box, {
    kind: 'ride',
    data,
    choice: false,
    above: { el: body.querySelector('#rdPower'), chart },
  });
  chart.onPoint = (f) => curves.point(f);
  return { dispose: () => curves.dispose() };
}

// ------------------------------------------------------------- segments ---

// Its place: a trophy, a medal, or a number, with what it lacks to the best time.
// (null: other rides are still to be read, nobody knows yet)
function placeHtml(p) {
  if (!p) return '<span class="rs-place wait">Classement en cours…</span>';
  const small = [], late = p.gap ? `+${p.gap < 1 ? `${fmtNum(p.gap, 1)}${nb}s` : fmtTime(p.gap)}` : '';
  let main;
  if (p.place === 1) {
    main = `<span class="rs-place p1">${icon('trophy', 14)} Record personnel</span>`;
    small.push(p.of > 1 ? `sur ${p.of} passages` : 'votre premier passage');
  } else {
    main = p.place < 4 ? `<span class="rs-place p${p.place}">${icon('medal', 14)} ${th(p.place)} meilleur temps</span>` : `<span class="rs-place">${th(p.place)} sur ${p.of}</span>`;
    if (late) small.push(`<span title="Temps perdu sur votre record (${fmtTime(p.best.sec)}, ${day(p.best.date)})">${late}</span>`);
    if (p.place < 4) small.push(`sur ${p.of}`);
  }
  if (p.wkg != null && p.wkg !== p.place) small.push(`${th(p.wkg)} en W/kg`);
  return `${main}<small>${small.join(' · ')}</small>`;
}

const lineHtml = ({ s, e, k, n, place, sure }, i) => `<tr data-k="${i}">
  <td><b title="${esc(s.name)}">${esc(s.name)}</b><small><i class="swatch" style="background:${gradeColor(s.avg)}"></i>${fmtKm(s.length, s.length < 10000 ? 2 : 1)} · ${fmtNum(s.avg, 1).replace('-', '−')}${nb}%${n > 1 ? ` · ${th(k)} passage sur ${n}` : ''}</small></td>
  <td class="num"><b>${fmtTime(e.sec)}</b></td>
  <td class="num">${fmtNum(e.kmh, 1)}${nb}km/h</td>
  <td class="num">${fmtNum(e.w)}${nb}W</td>
  <td class="num">${e.wkg ? fmtNum(e.wkg, 2) : dash}</td>
  <td class="num">${e.hr ? `${e.hr}${nb}bpm` : dash}</td>
  <td>${placeHtml(sure ? place : null)}</td>
  <td>${againHtml(false)}<button class="icon-btn crv-chev" aria-expanded="false" title="Voir les courbes de ce passage">${icon('chevron', 15)}</button></td></tr>`;

/**
 * The segments of a ride, in its sheet: one line for each passage, in the order
 * of the ride. A line opens with the curves of the passage and those of the
 * record behind.
 * @param {HTMLElement} box
 * @param {object} doc the ride, with its samples
 * @param {object} o
 *   metas: summaries of all the rides; portion: { t0, name } the passage to open at once
 *   frame(mark | null): shows on the power of the ride where the open passage is
 *   leave(fn): closes the sheet, then fn()
 *   again(passage, film, { portion, whole }): a passage in 3D, or its film, with what
 *     the list shows: the one that is open, and whether they are all there
 *   whole: show them all at once; painted(): the list is there
 */
export function rideSegments(box, doc, { metas, portion = null, whole = !!portion, frame, leave, again, painted }) {
  let gone = false, open = null, lines = [], segs = [], searched = false;
  const passages = new Passages(() => segs), now = rideFacts(doc);
  if (!now.box) return { dispose() {} }; // (no route: nowhere for a segment to be)
  const rides = new Map(metas.map((m) => [m.id, m]));
  rides.set(doc.id, { ...rides.get(doc.id), ...now }); // (corrected meanwhile, or not saved yet)

  box.innerHTML = `<div class="row between wrap gap rs-head"><h3>${icon('flag')} Segments <span class="badge" hidden></span></h3><span class="muted small" role="status"></span></div><div class="rs-box"></div>`;
  const list = box.querySelector('.rs-box'), state = box.querySelector('[role=status]'), badge = box.querySelector('.badge');
  const say = (t) => !gone && (state.textContent = t);
  // what: { id } the card of a segment, or { routeId } to make one on this route
  const toTab = (what) => leave(() => {
    app.segment = what;
    app.navigate('segments');
  });

  const nothing = (any) => {
    list.className = 'rs-box rs-none';
    list.innerHTML = `<span>${any ? 'Aucun de vos segments sur cette sortie.' : 'Pas encore de segment : choisissez une montée ou une portion de route, chaque passage y sera chronométré et classé.'}</span><button class="btn sm">${icon('plus', 14)} Créer un segment</button>`;
    list.querySelector('button').onclick = () => toTab({ routeId: doc.routeId || null });
  };

  const shut = () => {
    if (!open) return;
    open.view.dispose();
    open.row.remove();
    if (open.tr) (open.tr.classList.remove('open'), open.tr.querySelector('.crv-chev').setAttribute('aria-expanded', false));
    open = null;
  };
  // the line of the table, and the curves under it, that are open
  const lit = (tr) => {
    open.tr = tr;
    tr.classList.add('open');
    tr.querySelector('.crv-chev').setAttribute('aria-expanded', true);
    tr.after(open.row);
  };
  const toggle = (l, quiet = false) => {
    const same = open && open.id === l.id;
    shut();
    if (same) return frame(null);
    const row = document.createElement('tr'), { s, e, place: { best } } = l, first = best.ride === e.ride && best.t0 === e.t0;
    row.className = 'rs-opened';
    row.innerHTML = `<td colspan="8"><div></div><div class="rs-foot"><span class="muted small">${first ? 'C’est votre meilleur temps sur ce segment.' : `Votre record : ${fmtTime(best.sec)}, le ${day(best.date)}${best.ride === doc.id ? ', pendant cette sortie' : ` (${esc(best.name)})`}.`}</span><button class="btn sm">${icon('flag', 14)} Voir le segment et tous vos passages</button></div></td>`;
    row.querySelector('button').onclick = () => toTab({ id: s.id });
    open = { id: l.id, row, best: best.ride + best.t0 };
    lit(list.querySelector(`tr[data-k="${lines.indexOf(l)}"]`));
    open.view = showPassage(row.querySelector('div'), s, e, {
      title: `<b>${esc(s.name)}</b>`,
      names: ['Ce passage', `Votre record (${fmtTime(best.sec)})`],
      best: first ? null : best,
      passages,
      first: true,
    });
    if (!quiet) frame({ d: Math.max(2, Math.round(e.sec)), t0: e.t0, watts: Math.round(e.w), name: s.name });
  };
  const isOpen = () => {
    const l = open && lines.find((x) => x.id === open.id);
    return l ? { t0: l.e.t0, sec: l.e.sec, name: l.s.name, watts: Math.round(l.e.w) } : null;
  };

  const paint = () => {
    lines = segs.flatMap((s) => {
      const all = withRides(s, rides), sure = searched || !unread(s, rides.values()), mine = all.filter((e) => e.ride === doc.id).sort((a, b) => a.t0 - b.t0);
      return mine.map((e, i) => ({ id: s.id + e.t0, s, e, k: i + 1, n: mine.length, place: standing(all, e), sure }));
    }).sort((a, b) => a.e.t0 - b.e.t0 || b.e.sec - a.e.sec);
    const records = lines.filter((l) => l.sure && l.place.place === 1 && l.place.of > 1).length;
    badge.hidden = !records;
    badge.innerHTML = `${icon('trophy', 12)} ${plural(records, 'record personnel', 'records personnels')}`;
    list.innerHTML = `<table class="rec-table rs-table"><thead><tr><th>Segment</th><th class="num">Temps</th><th class="num">Vitesse</th><th class="num">Puissance</th><th class="num">W/kg</th><th class="num">FC moy.</th><th title="Par le temps, parmi tous vos passages">Votre classement</th><th></th></tr></thead><tbody>${lines.map(lineHtml).join('')}</tbody></table>`;
    // (twenty times the same climb)
    const rest = whole || lines.length <= MANY ? [] : [...list.querySelectorAll('tr[data-k]')].slice(FEW);
    if (rest.length) {
      rest.forEach((tr) => (tr.hidden = true));
      list.insertAdjacentHTML('beforeend', `<button class="rs-more">Voir les ${rest.length} autres passages ${icon('chevron', 14)}</button>`);
      list.lastElementChild.onclick = () => {
        whole = true;
        rest.forEach((tr) => (tr.hidden = false));
        list.lastElementChild.remove();
      };
    }
    list.querySelectorAll('tr[data-k]').forEach((tr) => {
      const l = lines[tr.dataset.k];
      tr.onclick = () => window.getSelection().isCollapsed && toggle(l);
      wireAgain(tr, (film) => again(passageOf(l.s, l.e), film, { portion: isOpen(), whole }));
    });
    if (!open) return;
    // (the places have changed: the line that is open stays so, unless its record is another one)
    const l = lines.find((x) => x.id === open.id);
    if (l && open.best === l.place.best.ride + l.place.best.t0) return lit(list.querySelector(`tr[data-k="${lines.indexOf(l)}"]`));
    open.tr = null;
    shut();
    if (l) toggle(l, true);
  };

  (async () => {
    const all = await listSegments();
    for (const m of await outsideRuns(metas)) rides.set(m.id, m);
    segs = await updateRide(all, doc);
    const others = await draftedIn(all, doc);
    if (gone) return;
    if (!segs.length && !others.length) return nothing(all.length > 0);
    if (others.length) box.insertAdjacentHTML('afterend', `<p class="muted small">Non comptés dans les records, car ${simulated(doc) ? 'la sortie est au simulateur' : 'quelqu’un était devant vous'} : ${esc(others.map((o) => `${o.seg.name} (${o.passes.map((e) => fmtTime(e.sec)).join(', ')})`).join(' · '))}.</p>`);
    if (!segs.length) return box.replaceChildren();
    passages.take(doc);
    paint();
    const wanted = portion && lines.find((l) => l.s.name === portion.name && Math.abs(l.e.t0 - portion.t0) < 1);
    if (wanted) toggle(wanted, true);
    painted();
    // the other rides that were not read since: the places are put right
    const moved = await updateEfforts(segs, [...rides.values()], (i, n) => say(`Recherche de vos autres passages… sortie ${i} / ${n}`), () => gone, true);
    if (gone) return;
    searched = true;
    if (moved.size || lines.some((l) => !l.sure)) paint();
    say(plural(new Set(lines.map((l) => l.s.id)).size, 'segment') + (lines.length > segs.length ? ` · ${plural(lines.length, 'passage')}` : ''));
  })().catch((e) => {
    console.warn('segments of the ride', e);
    if (!gone && !lines.length) box.replaceChildren();
  });

  return {
    dispose() {
      gone = true;
      if (open) open.view.dispose();
      passages.close();
    },
  };
}
