// « Prêt pour la grande sortie ? » in « Mon plan »: the landmarks, the day itself, the list.
import { state } from '../state.js';
import { CHECKS, driftWord, heartOf, readiness } from '../stats/ready.js';
import { esc, modal } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtDuration, fmtNum } from '../ui/format.js';
import { LineChart, SERIES } from '../ui/statcharts.js';
import { dayIndex, dayDate } from '../stats/progress.js';

const WORD = { ok: 'En place', mid: 'En bonne voie', low: 'À construire', none: 'Pas encore de mesure' };
const NAME = { long: 'La plus longue sortie', hours: 'La régularité', heart: 'Le cœur dans la durée' };
const lasts = (min) => fmtDuration(Math.round(min) * 60);

function say(q, r) {
  if (q.id === 'long') return q.best ? [`${fmtNum(q.best.km)} km`, q.tone === 'ok' ? `Plus de la moitié de la distance (${fmtNum(q.half)} km) : le corps connaît ces durées.` : `Repère habituel : avoir roulé une fois la moitié, ${fmtNum(q.half)} km, dans les huit dernières semaines${r.left > 10 ? '' : '. Il est trop tard pour l’ajouter : gardez la fraîcheur'}.`] : ['—', 'Aucune sortie dans les huit dernières semaines.'];
  if (q.id === 'hours') return [`${lasts(q.week)} par semaine`, q.asked ? `${lasts(q.same)} faites sur ${lasts(q.asked)} prévues dans le plan ces quatre dernières semaines.` : 'En moyenne sur quatre semaines. La comparaison avec le plan viendra avec ses premières séances.'];
  return q.drift == null ? ['—', 'Une sortie régulière de 45 min ou plus, avec cardio et capteur de puissance, montre si le cœur monte alors que les watts ne bougent pas.'] : [`${fmtNum(q.drift, 1)} % de dérive`, q.tone === 'ok' ? 'À puissance égale, le cœur reste calme : bonne base d’endurance.' : `À puissance égale, le cœur monte dans la seconde moitié. ${q.tone === 'low' ? 'Des sorties longues et faciles, boire davantage et un ventilateur aident.' : 'Sous 5 %, l’endurance est solide.'}`];
}

const facts = (o) => readiness({ ...o, sent: o.plan.sent || [], km: o.plan.km });

export function readyCard(o) {
  const r = facts(o);
  if (r.left < 0) return '';
  const list = o.plan.list || {}, ids = CHECKS(r).flatMap((g) => g[1].map((q) => q[0])), have = ids.filter((i) => list[i]).length;
  return `<section class="card pad re-card"><div class="row between wrap gap"><h3>${icon('target')} Objectif ${fmtNum(o.plan.km)} km : où en êtes-vous ?</h3><button class="btn sm" id="reMore">${icon('check', 14)} Le jour J et la liste <small class="muted">${have} sur ${ids.length}</small></button></div>
    <div class="re-items">${r.items.map((q) => {
      const [value, text] = say(q, r);
      return `<div class="re-item ${q.tone}"><div class="row between"><span class="muted small">${NAME[q.id]}</span><span class="re-word">${WORD[q.tone]}</span></div><b>${value}</b><i><em style="width:${Math.round(q.part * 100)}%"></em></i><small class="muted">${text}</small></div>`;
    }).join('')}</div></section>`;
}

export function openReady(o, onChange) {
  const r = facts(o), groups = CHECKS(r), heart = heartOf(o.rides), h = (s) => fmtDuration(Math.round(s / 600) * 600);
  const m = modal({
    title: `Le jour J : ${fmtNum(o.plan.km)} km`, wide: true,
    onClose: () => (chart.dispose(), onChange()),
    content: `<div class="summary-grid">
      <div><label>À rouler, environ</label><b>${h(r.time.sec)}</b></div><div><label>À votre allure</label><b>${fmtNum(r.time.kmh, 1)} km/h</b></div>
      <div><label>Durée du jour</label><b>${h(r.light)}</b></div><div><label>De nuit, avec les arrêts</label><b>${r.dark > 600 ? h(r.dark) : 'aucune'}</b></div>
      <div><label>Glucides</label><b>${r.food.per} g/h</b></div><div><label>À boire</label><b>${fmtNum(r.food.water, 1)} L</b></div></div>
      <p class="muted small">${r.time.own ? `D’après vos ${r.time.n > 1 ? `${r.time.n} sorties` : 'sortie'} dehors de ces huit semaines (${fmtNum(r.time.own, 1)} km/h de moyenne), ralenties parce que la journée est bien plus longue.` : 'Allure supposée de 26 km/h : envoyez vos sorties faites dehors pour qu’elle devienne la vôtre.'} Le relief et le vent changent beaucoup ce temps : la « Feuille de route » d’un parcours les compte montée par montée.</p>
      <div class="re-lists">${groups.map(([name, list]) => `<div><h4>${name}</h4>${list.map(([id, text]) => `<label class="check"><input type="checkbox" data-check="${id}"${(o.plan.list || {})[id] ? ' checked' : ''}> <span>${text}</span></label>`).join('')}</div>`).join('')}</div>
      <div class="row end"><button class="btn sm ghost" id="reNone">${icon('undo', 13)} Tout décocher</button></div>
      <h4>${icon('heart', 16)} La dérive cardiaque de vos sorties régulières</h4><div id="reHeart"></div>
      <p class="muted small">De combien le cœur monte, à puissance égale, entre la première et la seconde moitié de la sortie. Sous 5 % : solide ; au-dessus de 8 % : fatigue, chaleur, soif ou endurance à construire. Sorties de 40 min ou plus, sans gros à-coups ; ce n’est pas un avis médical.</p>`,
  });
  const B = m.body, chart = new LineChart(B.querySelector('#reHeart'), {
    height: 200, yFmt: (v) => fmtNum(v, 1), yUnit: '%', empty: 'Pas encore de sortie régulière avec cardio et puissance.',
    ...(heart.length ? { xTicks: [...new Set([heart[0], heart[heart.length - 1]].map((x) => dayIndex(new Date(x.date + 'T12:00:00'))))], xFmt: (d) => dayDate(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }), tipTitle: (d) => dayDate(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) } : {}), zero: true,
  });
  chart.setData([{ name: 'Dérive', color: SERIES[0], points: heart.map((x) => [dayIndex(new Date(x.date + 'T12:00:00')), x.drift, `${driftWord(x.drift)} · ${x.name}`]) }]);
  const put = (list) => ((o.plan.list = list), state.save());
  B.querySelectorAll('[data-check]').forEach((c) => (c.onchange = () => put({ ...o.plan.list, [c.dataset.check]: c.checked })));
  B.querySelector('#reNone').onclick = () => (put({}), B.querySelectorAll('[data-check]').forEach((c) => (c.checked = false)));
}
export const driftLine = (m) => (m && m.drift != null ? `<div title="De combien le cœur monte à puissance égale entre les deux moitiés de la sortie. Sous 5 % : endurance solide."><label>Dérive cardiaque</label><b>${esc(fmtNum(m.drift, 1))} %</b></div>` : '');
