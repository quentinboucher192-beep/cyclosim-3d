// « Ma semaine »: what was ridden from Monday to Sunday, beside the weeks before; and the
// cards of the challenges.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtKm, fmtNum, fmtTime } from '../ui/format.js';
import { openPhone } from '../ui/phonebox.js';
import { drawWeek } from '../ui/weekart.js';
import { mondayKey, quests, weekReport } from '../stats/quests.js';
import { loadEveryRide } from '../stats/everyride.js';
import { addDays } from '../workout/ftpplan.js';
import { formLabel, loadSeries } from '../stats/progress.js';
import { openRideDetails } from './ridedetail.js';

const short = dateFormat({ day: 'numeric', month: 'long' }), D = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
const at = (key) => new Date(key + 'T12:00'), titleOf = (key) => `Du ${short(at(key))} au ${short(at(addDays(key, 6)))}`;
const hm = (sec) => (sec < 3600 ? `${Math.round(sec / 60)} min` : `${Math.floor(Math.round(sec / 60) / 60)} h ${String(Math.round(sec / 60) % 60).padStart(2, '0')}`);

export function questCards(q) {
  return `<h3 class="pm-h">${icon('target', 18)} Défis de la semaine <span class="muted small">encore ${q.left} jour${q.left > 1 ? 's' : ''}${q.total ? ` · ${q.total} réussi${q.total > 1 ? 's' : ''} en tout` : ''}${q.streak > 1 ? ` · ${q.streak} semaines de suite` : ''}</span></h3>
    <div class="pm-grid">${q.list.map((c) => {
    const n = c.goal > 1 || c.unit ? `${fmtNum(Math.min(c.value, 1e6), c.unit === 'km' && c.value < 100 && c.value % 1 ? 1 : 0)} / ${fmtNum(c.goal)}${c.unit && c.unit !== '/100' ? ` ${c.unit}` : ''}` : c.done ? 'Fait' : 'À faire';
    return `<div class="qu${c.done ? ' done' : ''}"><div class="qu-i">${icon(c.done ? 'check' : c.icon, 24)}</div><div><b>${esc(c.name)}</b><span>${esc(c.text)}</span><div class="pm-bar"><i style="width:${Math.min(100, (100 * c.value) / c.goal).toFixed(1)}%"></i></div><small>${c.done ? 'Réussi' : n}${c.done && (c.goal > 1 || c.unit) ? ` · ${n}` : ''}</small></div></div>`;
  }).join('')}</div>`;
}

export async function openWeek(key = null) {
  const metas = await loadEveryRide(), last = metas.filter((m) => !m.sim).reduce((a, m) => (mondayKey(m.createdAt) > a ? mondayKey(m.createdAt) : a), '');
  let w = weekReport(metas, key || last);
  if (!w) return toast('Pas encore de sortie à raconter.', 'info', 5000);
  const m = modal({ title: 'Ma semaine', wide: true, content: '<div class="wk"></div>' }), box = m.body.querySelector('.wk');
  const draw = () => {
    const top = Math.max(...w.days.map((d) => d.duration), 1), U = w.usual, load = loadSeries(metas).filter((l) => l.day <= Math.floor((Date.parse(addDays(w.key, 6) + 'T00:00Z')) / 864e5)).pop();
    const than = (v, u) => {
      if (!U || !u) return '';
      const p = Math.round((100 * (v - u)) / u);
      return `<small class="${p > 0 ? 'up' : ''}">${p ? `${fmtNum(Math.abs(p))} % de ${p > 0 ? 'plus' : 'moins'} que d’habitude` : 'comme d’habitude'}</small>`;
    };
    const facts = [];
    facts.push(`Votre plus longue sortie : <button class="wk-link" data-ride="${esc(w.long.id)}">${esc(w.long.name)}</button>, ${hm(w.long.duration)}.`);
    for (const p of w.power) if (p.best && p.w > p.best) facts.push(`${icon('star', 14)} Record sur ${p.d < 60 ? `${p.d} s` : `${p.d / 60} min`} : <b>${fmtNum(p.w)} W</b>, contre ${fmtNum(p.best)} W avant.`);
    if (w.cols) facts.push(`${w.cols} grand${w.cols > 1 ? 's' : ''} col${w.cols > 1 ? 's' : ''} gravi${w.cols > 1 ? 's' : ''}.`);
    if (U && w.tss > U.tss * 1.5 && w.tss > 250) facts.push('Une charge bien plus forte que d’habitude : prévoyez quelques jours plus légers.');
    if (load && load.ctl > 5) facts.push(`Fraîcheur en fin de semaine : ${load.tsb > 0 ? '+' : ''}${Math.round(load.tsb)}. ${esc(formLabel(load.tsb).text)}.`);
    box.innerHTML = `<div class="row between center gap wk-top"><button class="icon-btn" id="wkP" title="Semaine précédente"${w.prev ? '' : ' disabled'}>${icon('prev', 16)}</button><h2>${titleOf(w.key)}</h2><button class="icon-btn" id="wkN" title="Semaine suivante"${w.after ? '' : ' disabled'}>${icon('next', 16)}</button></div>
      <div class="stat-tiles"><div class="stat"><label>Distance</label><b>${fmtKm(w.distance, 0)}</b>${than(w.distance, U && U.distance)}</div><div class="stat"><label>Temps</label><b>${hm(w.duration)}</b>${than(w.duration, U && U.duration)}</div><div class="stat"><label>Dénivelé</label><b>${fmtNum(w.ascent)} m</b>${than(w.ascent, U && U.ascent)}</div><div class="stat"><label>Charge (TSS)</label><b>${fmtNum(w.tss)}</b>${than(w.tss, U && U.tss)}</div></div>
      <div class="wk-days">${w.days.map((d, i) => `<div><em>${d.duration ? hm(d.duration) : ''}</em><i style="height:${d.duration ? Math.max(6, (150 * d.duration) / top) : 3}px"${d.duration ? ' class="on"' : ''}></i><span>${D[i]}</span></div>`).join('')}</div>
      <ul class="wk-facts">${facts.map((f) => `<li>${f}</li>`).join('')}</ul>
      <div class="row gap wrap"><button class="btn primary" id="wkSave">${icon('download', 16)} Enregistrer l’image</button><button class="btn" id="wkPhone">${icon('phone', 16)} Sur mon téléphone</button></div>`;
    const $ = (q) => box.querySelector(q), go = (k) => () => ((w = weekReport(metas, k)), draw());
    if (w.prev) $('#wkP').onclick = go(w.prev);
    if (w.after) $('#wkN').onclick = go(w.after);
    box.querySelectorAll('[data-ride]').forEach((b) => (b.onclick = () => (m.close(), openRideDetails(b.dataset.ride))));
    const save = async () => {
      const cv = document.createElement('canvas'), n = (state.settings.profile.name || '').trim();
      cv.width = 1080;
      cv.height = 1920;
      drawWeek(cv.getContext('2d'), w, { title: titleOf(w.key), name: n === 'Cycliste' ? '' : n });
      const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.94));
      return api.photos.story(`Ma semaine ${w.key}`, new Uint8Array(await blob.arrayBuffer()));
    };
    const press = (q, then) => ($(q).onclick = () => save().then(then, (e) => toast(e.message, 'error', 8000)));
    press('#wkSave', (f) => toast('Image enregistrée ✓', 'ok', 8000, { label: 'Ouvrir le dossier', run: () => api.shell.reveal(f) }));
    press('#wkPhone', (f) => openPhone(f));
  };
  draw();
}

// The first time the application opens in a new week: last week is ready to be read
export async function offerWeek() {
  const S = state.settings, now = mondayKey(new Date()), last = addDays(now, -7);
  if (S.weekSeen === now) return;
  const w = weekReport(await loadEveryRide(), last);
  S.weekSeen = now;
  await state.save();
  if (w) toast(`Votre semaine est prête : ${fmtKm(w.distance, 0)}, ${hm(w.duration)}, ${fmtNum(w.ascent)} m de dénivelé.`, 'info', 20000, { label: 'Voir', run: () => void openWeek(last) });
}

// What a ride that has just ended won -> [text]
export function questsWon(metas, ride) {
  const q = quests(state.settings, metas), was = quests({ ...state.settings }, metas.filter((m) => m.id !== ride));
  if (q.changed) void state.save();
  return q.list.filter((c, i) => c.done && !(was.list[i] && was.list[i].kind === c.kind && was.list[i].done)).map((c) => c.name);
}
export function questsNow(metas) {
  const q = quests(state.settings, metas);
  if (q.changed) void state.save();
  return q;
}
