// The box of « Mon Tour »: to make one, to ride its stages, its rankings.
import { app } from '../ctx.js';
import { api } from '../api.js';
import { state } from '../state.js';
import { confirmDialog, esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtKm, fmtNum, fmtTime } from '../ui/format.js';
import { CDA_PRESETS } from '../ride/session.js';
import { castOf, LEVELS } from '../ride/field.js';
import { Route } from '../route/route.js';
import { portionsOf } from '../route/portions.js';
import { closeStage, drawStages, KINDS, LENGTHS, nextStage, nth, SHAPES, STAGES, standings, topsOf } from '../stats/tour.js';

const day = dateFormat({ day: 'numeric', month: 'short' });
const hm = (sec) => (sec < 3570 ? `${Math.round(sec / 60)} min` : `${Math.floor(Math.round(sec / 60) / 60)} h ${String(Math.round(sec / 60) % 60).padStart(2, '0')}`);
const gapOf = (g) => (g < 60 ? `+${fmtNum(g, 1)} s` : `+${fmtTime(g)}`);
const bikeOf = (S) => ({ riderKg: S.profile.weightKg, bikeKg: S.profile.bikeKg, cda: (CDA_PRESETS[S.sim.position] || CDA_PRESETS.hoods).cda, crr: S.sim.crr });

export function tourBand() {
  const T = state.settings.tour;
  if (!T) return '';
  const i = nextStage(T), q = standings(T), me = q.general.findIndex((r) => r.k === 0) + 1;
  return `<div class="td-band to-band">${icon('trophy', 22)}<div><b>${esc(T.name)} · ${i < 0 ? 'terminé' : `étape ${i + 1} sur ${T.stages.length}`}</b><span>${q.done ? `Vous êtes ${nth(me)} au général${me > 1 ? `, à ${gapOf(q.general[me - 1].gap).slice(1)}` : ' : le maillot de leader est à vous'}.` : 'Le départ est donné quand vous voulez.'}</span></div><button class="btn" data-tour>${icon('flag', 14)} ${i < 0 ? 'Le classement final' : 'Voir le Tour'}</button></div>`;
}

const profile = (meta, s) => {
  const E = meta && meta.prof && meta.prof.e;
  if (!E) return '<svg class="to-prof"></svg>';
  const a = Math.floor((s.start / meta.distance) * (E.length - 1)), P = E.slice(a), lo = Math.min(...P), hi = Math.max(lo + 120, ...P);
  return `<svg class="to-prof" viewBox="0 0 100 40" preserveAspectRatio="none" style="color:${KINDS[s.kind][1]}"><path d="M0 40${P.map((e, i) => `L${((100 * i) / (P.length - 1)).toFixed(1)} ${(36 - (32 * (e - lo)) / (hi - lo)).toFixed(1)}`).join('')}L100 40Z"/></svg>`;
};
const facts = (s) => `${KINDS[s.kind][0]} · ${fmtKm(s.length)} · ${fmtNum(s.up)} m de dénivelé · environ ${hm(s.time)}${s.back ? ` · ${s.laps > 1 ? `${s.laps} allers-retours` : 'aller-retour'}` : s.laps > 1 ? ` · ${s.laps} tours` : s.start ? ` · à partir du km ${fmtNum(s.start / 1000, 1)}` : ''}`;

export async function openTour(root = null) {
  const S = state.settings, routes = await api.routes.list(), byId = new Map(routes.map((r) => [r.id, r]));
  const m = modal({ title: 'Mon Tour', wide: true, content: '<div class="to"></div>' }), box = m.body.querySelector('.to'), again = () => root && root.isConnected && root.dispatchEvent(new CustomEvent('tour'));
  const want = { count: 5, minutes: 45, shape: 'mixed', level: 'same', many: 11, seed: Date.now() % 1e9, skip: {}, ...(S.tourWish || {}) };
  let view = 'general';

  const make = () => {
    const stages = drawStages({ routes, ...want, watts: (S.profile.ftp || 200) * 0.88, bike: bikeOf(S) }), pick = (id, list) => `<div class="seg" data-k="${id}">${list.map(([v, n]) => `<button type="button" data-v="${v}" class="${String(want[id]) === String(v) ? 'on' : ''}">${n}</button>`).join('')}</div>`;
    box.innerHTML = `<p class="muted">Une course par étapes, à votre rythme : une étape quand vous voulez, toujours contre les mêmes coureurs. Les temps s’additionnent, il y a des points aux arrivées et au sommet des côtes.</p>
      <div class="to-wish"><label>Étapes ${pick('count', STAGES.map((n) => [n, n]))}</label><label>Durée d’une étape ${pick('minutes', LENGTHS.map((n) => [n, hm(n * 60)]))}</label><label>Terrain ${pick('shape', SHAPES)}</label><label>Adversaires <select class="input" id="toLevel">${LEVELS.map(([v, n]) => `<option value="${v}"${v === want.level ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
      ${stages.length ? `<div class="to-list">${stages.map((s, i) => `<div class="to-one"><b class="to-n">${i + 1}</b>${profile(byId.get(s.routeId), s)}<div class="to-t"><b>${esc(s.name)}</b><small>${facts(s)}</small></div><button class="icon-btn" data-other="${i}" title="Une autre route pour cette étape">${icon('shuffle', 16)}</button></div>`).join('')}</div>` : '<div class="empty">Aucun parcours ne convient à cette durée. Essayez une autre durée, ou importez des GPX.</div>'}
      ${S.ftpPlan && S.ftpPlan.event ? '<div class="notice">Une étape est une vraie course. Avec votre plan d’entraînement, roulez-la à la place d’une séance dure, pas en plus.</div>' : ''}
      ${(S.tours || []).length ? `<small class="muted">Vos Tours passés : ${S.tours.map((t) => `${esc(t.name)}, ${nth(t.place)} sur ${t.many}`).join(' ; ')}.</small>` : ''}
      <div class="row between wrap gap"><button class="btn" id="toMix">${icon('shuffle', 16)} Tout redessiner</button><button class="btn primary big" id="toStart"${stages.length ? '' : ' disabled'}>${icon('flag', 16)} Prendre le départ</button></div>`;
    box.querySelectorAll('[data-k] [data-v]').forEach((b) => (b.onclick = () => {
      const k = b.parentElement.dataset.k;
      want[k] = k === 'shape' ? b.dataset.v : +b.dataset.v;
      want.skip = {};
      make();
    }));
    box.querySelector('#toLevel').onchange = (e) => (want.level = e.target.value);
    box.querySelectorAll('[data-other]').forEach((b) => (b.onclick = () => ((want.skip = { ...want.skip, [b.dataset.other]: (want.skip[b.dataset.other] || 0) + 1 }), make())));
    box.querySelector('#toMix').onclick = () => ((want.seed = (want.seed * 7919 + 13) % 1e9), (want.skip = {}), make());
    box.querySelector('#toStart').onclick = async () => {
      const { count, minutes, shape, level, many } = want, me = { ftp: S.profile.ftp || 200, kg: S.profile.weightKg || 70, bikeKg: S.profile.bikeKg || 8 }, cast = want.seed + 1;
      S.tourWish = { count, minutes, shape, level };
      // (the rivals are those of the first day until the end, even if my threshold changes)
      S.tour = { id: `t${Date.now()}`, name: `Tour n° ${(S.tours || []).length + 1}`, from: new Date().toISOString(), level, many, cast, me, shirt: S.profile.jersey, riders: castOf({ many, level, me, cast }), stages };
      await state.save();
      again();
      show();
    };
  };

  const show = () => {
    const T = S.tour, q = standings(T), at = nextStage(T), over = at < 0, me = q.general.findIndex((r) => r.k === 0) + 1, name = (k) => (k === 0 ? 'vous' : (T.riders.find((r) => r.k === k) || {}).name);
    const badge = (k) => `${k === q.lead ? '<em class="to-j lead" title="Premier au général">Leader</em>' : ''}${k === q.green ? '<em class="to-j pts" title="Le plus de points aux arrivées">Points</em>' : ''}${k === q.climber ? '<em class="to-j top" title="Le plus de points aux sommets">Grimpeur</em>' : ''}`;
    const list = q[view], unit = { general: (r, i) => (i ? gapOf(r.gap) : fmtTime(r.sec)), points: (r) => `${r.pts} pts`, climbs: (r) => `${r.top} pts` }[view];
    const say = over ? (me === 1 ? 'Vous avez gagné le Tour !' : me <= 3 ? `Sur le podium : ${nth(me)} du Tour !` : `Tour terminé à la ${me}e place.`) : q.done ? `${nth(me)} au général${me > 1 ? `, à ${gapOf(q.general[me - 1].gap).slice(1)} de ${name(q.lead)}` : `, ${gapOf(q.general[1].gap).slice(1)} d’avance`}` : 'Tout le monde part à égalité.';
    box.innerHTML = `<div class="to-head"><div><small>${esc(T.name)} · ${T.many + 1} coureurs</small><b>${say}</b>${badge(0)}</div>${over ? `<button class="btn primary" id="toNew">${icon('flag', 16)} Un nouveau Tour</button>` : `<button class="btn primary big" id="toGo">${icon('play', 16)} Rouler l’étape ${at + 1}</button>`}</div>
      <div class="to-cols"><div class="to-list">${T.stages.map((s, i) => {
    const mine = s.done ? s.done.rows.findIndex((r) => r[0] === 0) + 1 : 0;
    return `<div class="to-one${i === at ? ' now' : ''}${s.done ? ' done' : ''}"><b class="to-n">${i + 1}</b>${profile(byId.get(s.routeId), s)}<div class="to-t"><b>${esc(s.name)}</b><small>${facts(s)}</small>${s.done ? `<small class="to-res">${day(s.done.at)} : vous finissez ${nth(mine)}${mine > 1 ? `, victoire de ${esc(name(s.done.rows[0][0]))}` : ', victoire d’étape !'}${s.done.tops.some((t) => t.first === 0) ? ` · ${s.done.tops.filter((t) => t.first === 0).length} sommet en tête` : ''}</small>` : ''}</div></div>`;
  }).join('')}</div>
      <div><div class="seg to-tabs">${[['general', 'Général'], ['points', 'Points'], ['climbs', 'Montagne']].map(([v, n]) => `<button type="button" data-view="${v}" class="${v === view ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="race-rows">${q.done && list.length ? list.map((r, i) => `<div class="race-row to-row${r.k ? '' : ' me'}"><small>${i + 1}</small><i style="background:${esc(r.shirt || '#9aa7c7')}"></i><span>${esc(r.name)}${r.kind ? ` <em>${esc(r.kind)}</em>` : ''}</span><b>${unit(r, i)}</b></div>`).join('') : `<div class="muted small" style="padding:14px">${q.done ? 'Pas encore de point distribué.' : 'Le classement apparaît après la première étape.'}</div>`}</div></div></div>
      ${over ? '' : `<div class="row"><button class="btn ghost" id="toQuit">Abandonner ce Tour</button></div>`}`;
    box.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => ((view = b.dataset.view), show())));
    const on = (id, f) => box.querySelector(id) && (box.querySelector(id).onclick = f);
    on('#toGo', () => rideStage(T, at, () => m.close()).catch((e) => toast(e.message, 'error', 9000)));
    on('#toNew', () => ((S.tour = null), (want.seed = Date.now() % 1e9), state.save(), again(), make()));
    on('#toQuit', async () => {
      if (!(await confirmDialog('Abandonner ce Tour ? Son classement sera perdu ; vos sorties restent dans l’historique.', { ok: 'Abandonner', danger: true }))) return;
      S.tour = null;
      await state.save();
      again();
      make();
    });
  };
  if (S.tour) show();
  else make();
}

async function rideStage(T, i, leave) {
  if (!app.devices.hasPowerSource) return toast('Connectez un home trainer / capteur de puissance, ou activez le simulateur.', 'warn', 6000);
  const s = T.stages[i], doc = await api.routes.get(s.routeId);
  if (!doc) {
    // (its route was deleted: another one takes its place)
    const routes = await api.routes.list(), S = state.settings, [other] = drawStages({ routes, count: 1, minutes: s.time / 60, shape: s.kind === 'mountain' ? 'mountain' : 'flat', seed: Date.now() % 1e9, watts: T.me.ftp * 0.88, bike: bikeOf(S) });
    if (!other) throw new Error('Le parcours de cette étape n’existe plus, et aucun autre ne convient.');
    T.stages[i] = other;
    await state.save();
    toast(`Le parcours de l’étape n’existe plus : elle se court sur « ${other.name} ».`, 'info', 8000);
    return rideStage(T, i, leave);
  }
  const route = new Route(doc), end = Math.min(route.length, s.end), tops = topsOf({ ...s, end }, portionsOf(route, doc).list.filter((p) => p.kind === 'climb'));
  leave();
  await app.openRide({ routeDoc: doc, route, pathOpts: { start: s.start, end, mode: s.back ? 'outback' : s.laps > 1 ? 'loop' : 'once', laps: s.laps }, workout: null, erg: false, race: { many: T.many, level: T.level, cast: T.cast, me: T.me, lead: standings(T).lead, marks: tops.map((t) => t.at), tour: { id: T.id, stage: i, tops } } });
}

/** A stage has just been finished. rows: see closeStage -> what the ride keeps of it, or null */
export function stageDone({ id, stage, tops }, rows) {
  const S = state.settings, T = S.tour;
  if (!T || T.id !== id || !T.stages[stage] || T.stages[stage].done) return null;
  const was = standings(T).lead;
  T.stages[stage].done = { at: new Date().toISOString(), ...closeStage(rows, tops) };
  const q = standings(T), place = q.general.findIndex((r) => r.k === 0) + 1, last = nextStage(T) < 0;
  if (last) S.tours = [...(S.tours || []), { name: T.name, place, many: T.many + 1, date: new Date().toISOString() }].slice(-30);
  void state.save();
  return { name: T.name, stage: stage + 1, of: T.stages.length, place, gap: q.general[place - 1].gap, last, took: was !== 0 && q.lead === 0 };
}
export const tourSays = (t) => (t.last ? (t.place === 1 ? `Vous gagnez le ${t.name} !` : `${t.name} terminé : ${nth(t.place)} au classement final.`) : t.took ? 'Vous prenez le maillot de leader du Tour !' : `Au général, vous êtes ${nth(t.place)}${t.gap ? `, à ${gapOf(t.gap).slice(1)}` : ''}.`);
