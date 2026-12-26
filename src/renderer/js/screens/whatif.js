// The box « Et si… ? »
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum, fmtTime } from '../ui/format.js';
import { CDA_PRESETS } from '../ride/session.js';
import { Route } from '../route/route.js';
import { batteryOf } from '../stats/battery.js';
import { palmares } from '../stats/palmares.js';
import { loadEveryRide } from '../stats/everyride.js';
import { COLS, nameOf } from '../route/cols.js';
import { climb, climbs, riderType, roadOf, timeOn, TYPES, wattsPerKilo } from '../stats/whatif.js';

const LAST = { 5: '5 secondes', 60: '1 minute', 300: '5 minutes', 1200: '20 minutes' };
const diff = (s) => (Math.abs(s) < 1 ? '=' : `${s < 0 ? '−' : '+'}${fmtTime(Math.abs(Math.round(s)))}`);

export async function openWhatIf() {
  const S = state.settings, P = S.profile, [metas, routes] = await Promise.all([loadEveryRide(), api.routes.list()]);
  const mine = batteryOf(P.ftp, P.weightKg, metas), base = { riderKg: P.weightKg, bikeKg: P.bikeKg, cda: (CDA_PRESETS[S.sim.position] || CDA_PRESETS.hoods).cda, crr: S.sim.crr };
  const done = new Map(palmares(metas).cols.map((c) => [c.id, c])), type = riderType(metas, P.weightKg), rows = climbs().map((c) => ({ ...c, now: timeOn(c.road, mine, base) }));
  const v = { w: 0, kg: 0, bike: 0, pos: CDA_PRESETS[S.sim.position] ? S.sim.position : 'hoods' }, first = v.pos;
  const kilo = wattsPerKilo(rows[0].road, mine, base);
  const slide = (id, name, min, max, step) => `<label><span>${name} <b id="w_${id}"></b></span><input type="range" id="wi_${id}" min="${min}" max="${max}" step="${step}" value="0"></label>`;
  const m = modal({
    title: 'Et si… ?', wide: true, content: `<div class="wi">
    ${type ? `<section class="wi-type"><div class="td-i">${icon(TYPES[type.best][2], 26)}</div><div><small>Votre profil, sur vos six derniers mois</small><b>${type.even ? 'Complet' : TYPES[type.best][0]}</b><span>${type.even ? 'Aucun point faible marqué : vous êtes à l’aise sur toutes les durées.' : TYPES[type.best][1]}</span></div>
      <div class="wi-bars">${type.list.map((q) => `<div title="${fmtNum(q.wkg, 2)} W/kg"><span>${LAST[q.d]}</span><i><u style="${q.off < 0 ? 'right' : 'left'}:50%;width:${Math.min(50, Math.abs(q.off) * 160).toFixed(1)}%" class="${q.off < 0 ? 'neg' : ''}"></u></i><b>${fmtNum(q.wkg, 1)} W/kg</b></div>`).join('')}<small>À droite, vos points forts ; à gauche, ce qui l’est moins. Comparé à vous-même.</small></div></section>
      ${type.even ? '' : `<p class="muted small">Point à travailler : ${LAST[type.worst]}.${type.worst < 300 ? ' Un effort jamais tenté à fond paraît faible : essayez-en un vrai avant d’en tirer une conclusion.' : ''}</p>`}` : '<p class="muted">Votre profil de coureur apparaîtra ici après quelques sorties avec un capteur de puissance.</p>'}
    <section class="wi-set">${slide('w', 'Puissance au seuil', -40, 60, 5)}${slide('kg', 'Votre poids', -4, 6, 0.5)}${slide('bike', 'Le vélo', -3, 5, 0.5)}
      <label><span>Position</span><select class="input" id="wi_pos">${Object.entries(CDA_PRESETS).map(([k, c]) => `<option value="${k}">${esc(c.label)}</option>`).join('')}</select></label></section>
    <div class="row wrap gap">${[['+10 W', { w: 10 }], ['+25 W', { w: 25 }], ['Un vélo 1 kg plus léger', { bike: -1 }], ['Deux gourdes et une sacoche', { bike: 2.5 }]].map(([n, q]) => `<button class="btn sm" data-set='${JSON.stringify(q)}'>${n}</button>`).join('')}<button class="btn sm ghost" id="wiBack">${icon('undo', 13)} Remettre à zéro</button></div>
    <label class="wi-other">Ajouter un parcours ou un col <select class="input" id="wiRoute"><option value="">Choisir…</option>${routes.filter((r) => r.source !== 'classic').map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('')}<optgroup label="Cols">${COLS.filter((c) => !c.first).map((c) => `<option value="col:${esc(c.id)}">${esc(nameOf(c))}</option>`).join('')}</optgroup></select></label>
    <table class="rec-table wi-table"><thead><tr><th>Montée</th><th class="num">Aujourd’hui</th><th class="num">Et si…</th><th class="num">Écart</th><th class="num">Votre record</th></tr></thead><tbody></tbody></table>
    <p class="muted small">Sur l’Alpe d’Huez, un kilo de moins vaut ${fmtNum(kilo, 1)} W de plus : les watts se gagnent, eux, en mangeant assez. Temps estimés sans vent, en gérant bien son effort, d’après ${mine.own ? 'vos meilleurs efforts des trois derniers mois' : 'votre FTP et votre poids'} (${mine.cp} W tenus longtemps). Rien n’est changé dans votre profil.</p></div>` });
  const $ = (q) => m.body.querySelector(q);
  const draw = () => {
    const b = { ...mine, cp: mine.cp + v.w }, bike = { ...base, riderKg: base.riderKg + v.kg, bikeKg: Math.max(4, base.bikeKg + v.bike), cda: v.pos === first ? base.cda : CDA_PRESETS[v.pos].cda }, still = !v.w && !v.kg && !v.bike && v.pos === first;
    const sign = (x, d = 0) => (x > 0 ? '+' : x < 0 ? '−' : '') + fmtNum(Math.abs(x), d);
    $('#w_w').textContent = `${fmtNum(P.ftp + v.w)} W${v.w ? ` (${sign(v.w)})` : ''}`;
    $('#w_kg').textContent = `${fmtNum(bike.riderKg, 1)} kg${v.kg ? ` (${sign(v.kg, 1)})` : ''}`;
    $('#w_bike').textContent = `${fmtNum(bike.bikeKg, 1)} kg${v.bike ? ` (${sign(v.bike, 1)})` : ''}`;
    for (const k of ['w', 'kg', 'bike', 'pos']) $(`#wi_${k}`).value = v[k];
    $('tbody').innerHTML = rows.map((c) => {
      const t = still ? c.now : timeOn(c.road, b, bike), d = t.sec - c.now.sec, r = done.get(c.id);
      return `<tr><td><b>${esc(c.name)}</b><small>${fmtNum(c.km, 1)} km · ${fmtNum(c.up)} m</small></td><td class="num">${fmtTime(Math.round(c.now.sec))}<small>${fmtNum(c.now.watts)} W</small></td><td class="num"><b>${still ? '—' : fmtTime(Math.round(t.sec))}</b>${still ? '' : `<small>${fmtNum(t.watts)} W</small>`}</td><td class="num ${still ? '' : d < -1 ? 'gain' : d > 1 ? 'loss' : ''}">${still ? '' : diff(d)}</td><td class="num">${r && r.sec ? fmtTime(r.sec) : '<span class="muted">—</span>'}</td></tr>`;
    }).join('');
  };
  let wait = 0;
  const later = () => (cancelAnimationFrame(wait), (wait = requestAnimationFrame(draw)));
  for (const k of ['w', 'kg', 'bike']) $(`#wi_${k}`).oninput = (e) => ((v[k] = +e.target.value), later());
  $('#wi_pos').onchange = (e) => ((v.pos = e.target.value), draw());
  m.body.querySelectorAll('[data-set]').forEach((b) => (b.onclick = () => (Object.assign(v, { w: 0, kg: 0, bike: 0, pos: first }, JSON.parse(b.dataset.set)), draw())));
  $('#wiBack').onclick = () => (Object.assign(v, { w: 0, kg: 0, bike: 0, pos: first }), draw());
  $('#wiRoute').onchange = async (e) => {
    const id = e.target.value;
    if (!id || rows.some((c) => c.id === id || `col:${c.id}` === id)) return;
    if (id.startsWith('col:')) {
      const c = climb(id.slice(4));
      rows.unshift({ ...c, now: timeOn(c.road, mine, base) });
      return draw();
    }
    try {
      const doc = await api.routes.get(id), route = new Route(doc), road = roadOf(route);
      rows.unshift({ id, name: doc.name, km: route.length / 1000, up: route.stats.ascent, road, now: timeOn(road, mine, base) });
      draw();
    } catch (x) {
      toast(x.message, 'error');
    }
  };
  draw();
}
