// « Accueil »: the day at a glance. Nothing is decided here: each block leads to its screen.
import { api } from '../api.js';
import { state } from '../state.js';
import { VOYAGES } from '../route/voyages.js';
import { usedOf, wheels } from '../stats/garage.js';
import { fitness, nearest, planToday, weekNow } from '../stats/home.js';
import { METALS, counts } from '../stats/palmares.js';
import { garageOf } from '../stats/parts.js';
import { loadEveryRide } from '../stats/everyride.js';
import { ideas, legsNow, TIMES } from '../stats/today.js';
import { linesOf } from '../stats/trace.js';
import { nextStage, nth, standings } from '../stats/tour.js';
import { voyageOf, whereAmI } from '../stats/voyage.js';
import { CDA_PRESETS } from '../ride/session.js';
import { drawWorkout, fitCanvas } from '../ui/charts.js';
import { esc } from '../ui/dom.js';
import { dateFormat, fmtDuration, fmtKm, fmtNum, fmtTime } from '../ui/format.js';
import { icon } from '../ui/icons.js';
import { goTo } from './finder.js';
import { openRideDetails } from './ridedetail.js';
import { questsNow } from './weekbox.js';

const long = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' }), at = (k) => new Date(`${k}T12:00:00`), first = (t) => t.replace(/(^|\s)1 (?=\p{L})/u, '$11er '), day = (d) => first(long(d));
const cap = (t) => t[0].toUpperCase() + t.slice(1), hm = (m) => fmtDuration(Math.round(m) * 60).replace(/ 00$/, ''), s = (n) => (n > 1 ? 's' : '');
let visit = 0, onSize = null;
export function dispose() {
  visit++;
  if (onSize) window.removeEventListener('resize', onSize);
  onSize = null;
}

const head = (i, title, more = '') => `<div class="ho-h">${icon(i, 17)}<b>${title}</b>${more}</div>`;
const bar = (share) => `<div class="pm-bar"><i style="width:${Math.max(0, Math.min(100, share * 100)).toFixed(1)}%"></i></div>`;
const go = (tab, label, press = '') => `<button class="btn sm" data-tab="${tab}"${press ? ` data-press="${press}"` : ''}>${label}</button>`;

function dayBlock(P, S, metas, routes, now) {
  const legs = legsNow(metas, S, now), line = `<p class="ho-legs ${legs.form}"><i></i>${esc(legs.why)}</p>`;
  const times = `<div class="ho-times"><span class="muted small">Autre envie ? J’ai</span><div class="seg">${TIMES.map((t) => `<button data-min="${t}">${t < 60 ? `${t} min` : hm(t)}</button>`).join('')}</div></div>`;
  if (P && P.started) {
    const q = P.today, n = P.next, what = (x) => `${esc(x.title)}${x.title.includes(hm(x.min)) ? '' : ` · ${hm(x.min)}`}${x.out ? ', dehors' : ''}`;
    if (q) return { html: `${head('target', 'Aujourd’hui, dans votre plan')}<h2>${esc(q.title)}</h2><p class="muted">${q.name ? `${esc(q.name)} · ` : ''}${hm(q.min)}${q.out ? ' · dehors' : ' · sur le home trainer'}</p>${q.workout ? '<canvas id="hoWork"></canvas>' : ''}${q.note ? `<p class="small">${esc(q.note)}</p>` : line}
      <div class="row gap wrap"><button class="btn primary" data-tab="plan"${q.out ? '' : ' data-press="#fpRide"'}>${q.out ? `${icon('target', 15)} Voir la sortie` : `${icon('play', 15)} Rouler`}</button>${go('plan', 'Tout le plan')}</div>${times}`, workout: q.workout };
    return { html: `${head('target', P.did ? 'C’est fait pour aujourd’hui' : 'Aujourd’hui, repos')}<h2>${P.did ? 'Séance faite, bravo !' : 'Laissez les jambes se refaire'}</h2><p class="muted">${n ? `Ensuite, ${day(at(n.date))} : ${what(n)}.` : 'Le plan est terminé.'}</p>${n && n.workout ? '<canvas id="hoWork"></canvas>' : ''}${line}<div class="row gap wrap">${go('plan', 'Voir le plan')}</div>${times}`, workout: n && n.workout };
  }
  const bike = { riderKg: S.profile.weightKg, bikeKg: S.profile.bikeKg, cda: (CDA_PRESETS[S.sim.position] || CDA_PRESETS.hoods).cda, crr: S.sim.crr };
  const x = ideas({ minutes: 60, metas, routes, S, bike, now }).list[0];
  return { html: `${head('clock', 'Pour aujourd’hui')}<h2>${esc(x ? x.title : 'À vous de choisir')}</h2><p class="muted">${esc(x ? x.why : '')}</p>${x && x.workout ? '<canvas id="hoWork"></canvas>' : ''}${line}<div class="row gap wrap"><button class="btn primary" data-min="60">${icon('play', 15)} Voir les propositions</button>${go('routes', 'Tous les parcours')}</div>${times}`, workout: x && x.workout };
}

function weekBlock(W, P) {
  const top = Math.max(60, ...W.days.map((d) => d.min)), plan = P && P.started && P.week.min ? P.week : null;
  return `${head('chart', 'Cette semaine')}<div class="ho-big"><b>${W.min ? hm(W.min) : '0 min'}</b>${plan ? `<span class="muted">sur ${hm(plan.min)} prévues</span>` : ''}</div>
    <div class="ho-days">${W.days.map((d, i) => `<div class="${d.now ? 'now' : d.next ? 'next' : ''}" title="${cap(day(at(d.key)))} : ${d.min ? hm(d.min) : 'pas de sortie'}"><i style="height:${d.min ? Math.max(8, (d.min / top) * 100).toFixed(0) : 0}%"></i><small>${'LMMJVSD'[i]}</small></div>`).join('')}</div>
    <p class="muted small">${W.rides} sortie${s(W.rides)} · ${fmtNum(W.km)} km · ${fmtNum(W.up)} m de dénivelé${plan ? ` · ${plan.done} séance${s(plan.done)} du plan sur ${plan.many}` : ''}</p>`;
}

function fitBlock(F) {
  if (!F) return `${head('trend', 'Votre condition')}<p class="muted">Roulez une semaine : la courbe de votre condition s’affichera ici.</p>${go('progress', 'Progression')}`;
  const c = F.change;
  return `${head('trend', 'Votre condition')}<div class="ho-big"><b>${F.now}</b><span class="${c > 0 ? 'ho-up' : 'muted'}">${c > 0 ? '+' : c < 0 ? '−' : ''}${c ? `${Math.abs(c)} en ${Math.round(F.pts.length / 7)} semaine${s(Math.round(F.pts.length / 7))}` : 'stable'}</span></div><canvas id="hoFit"></canvas><div class="row between center gap"><span class="muted small">Plus c’est haut, plus vous encaissez.</span>${go('progress', 'Détail')}</div>`;
}

// What goes on besides: one line each, the most pressing first
function onTheWay(S, metas, every, now) {
  const out = [], sent = (S.ftpPlan && S.ftpPlan.sent) || [], add = (i, name, text, share, tab, press = '') => out.push({ i, name, text, share, tab, press });
  if (S.garage) {
    const all = wheels(metas, sent), worn = S.garage.map((p) => [p, usedOf(p, all, now)]).filter(([, u]) => u.share >= 1);
    if (worn.length) add('bike', 'Votre vélo', `À vérifier : ${worn.slice(0, 3).map(([p]) => p.name.toLowerCase()).join(', ')}${worn.length > 3 ? '…' : ''}`, null, 'profile', '');
  }
  if (S.tour) {
    const i = nextStage(S.tour), q = standings(S.tour), me = q.general.findIndex((r) => r.k === 0) + 1;
    if (i >= 0) add('trophy', S.tour.name, `Étape ${i + 1} à courir${q.done ? ` · vous êtes ${nth(me)}` : ''}`, i / S.tour.stages.length, 'routes', '#tourNew');
  }
  const V0 = S.voyage && VOYAGES.find((v) => v.id === S.voyage.id);
  if (V0) {
    const V = voyageOf(V0), w = whereAmI(S.voyage, V, metas, sent, now);
    add('map', V.name, w.done ? 'Vous êtes au bout !' : `Vous êtes à ${w.town}${w.next ? ` · ${w.next.name} dans ${fmtNum(w.next.left, w.next.left < 10 ? 1 : 0)} km` : ''}`, w.share, 'mymap', '#voGo');
  }
  const t = nearest(every, garageOf(S));
  if (t) add('medal', `Trophée « ${t.name} »`, `${METALS[t.metal]} : encore ${fmtNum(t.left, t.left < 10 && t.left % 1 ? 1 : 0)}${t.unit ? ` ${t.unit}` : ''}`, t.share, 'palmares');
  if (!V0) add('map', 'Le grand voyage', 'Vos kilomètres peuvent vous faire traverser la France.', null, 'mymap', '#voGo');
  return out.slice(0, 4);
}

function drawTrace(c, lines) {
  const { w, h } = fitCanvas(c), g = c.getContext('2d'), all = lines.flat();
  if (all.length < 2) return;
  const la = all.map((p) => p[0]), lo = all.map((p) => p[1]), a = Math.min(...la), b = Math.max(...la), l = Math.min(...lo), r = Math.max(...lo), k = Math.cos((((a + b) / 2) * Math.PI) / 180), pad = 12;
  const z = Math.min((w - 2 * pad) / Math.max(1e-6, (r - l) * k), (h - 2 * pad) / Math.max(1e-6, b - a)), X = (p) => w / 2 + (p[1] - (l + r) / 2) * k * z, Y = (p) => h / 2 - (p[0] - (a + b) / 2) * z;
  g.lineWidth = 3;
  g.lineJoin = g.lineCap = 'round';
  g.strokeStyle = '#ff6a2b';
  for (const line of lines) {
    g.beginPath();
    line.forEach((p, i) => (i ? g.lineTo(X(p), Y(p)) : g.moveTo(X(p), Y(p))));
    g.stroke();
  }
}
function drawFit(c, pts) {
  const { w, h } = fitCanvas(c), g = c.getContext('2d'), lo = Math.min(...pts), hi = Math.max(lo + 5, ...pts), X = (i) => 4 + (i / (pts.length - 1)) * (w - 8), Y = (v) => h - 5 - ((v - lo) / (hi - lo)) * (h - 10);
  g.beginPath();
  pts.forEach((v, i) => (i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v))));
  g.lineWidth = 2.5;
  g.lineJoin = 'round';
  g.strokeStyle = '#338ced';
  g.stroke();
  g.lineTo(X(pts.length - 1), h);
  g.lineTo(X(0), h);
  g.closePath();
  g.fillStyle = '#338ced24';
  g.fill();
}

export async function render(root) {
  dispose();
  const mine = visit, S = state.settings, now = new Date();
  // (every: with the rides that only the plan has; what takes them from the plan itself gets the others)
  const [every, routes] = await Promise.all([loadEveryRide(), api.routes.list()]), metas = every.filter((m) => !m.sent);
  if (mine !== visit) return;
  const P = planToday(S, metas, now), W = weekNow(metas, (S.ftpPlan && S.ftpPlan.sent) || [], now), F = fitness(every, now), Q = questsNow(every), D = dayBlock(P, S, metas, routes, now);
  const real = every.filter((m) => counts(m) || m.sent), last = real.reduce((a, m) => (!a || m.createdAt > a.createdAt ? m : a), null), way = onTheWay(S, metas, every, now), name = (S.profile.name || '').trim(), hour = now.getHours();
  root.innerHTML = `<div class="ho"><header><div><h1>${hour >= 18 || hour < 5 ? 'Bonsoir' : 'Bonjour'}${name && name !== 'Cycliste' ? ` ${esc(name)}` : ''} !</h1><p class="muted">${cap(day(now))}</p></div>${P && P.km && P.left >= 0 ? `<button class="ho-left" data-tab="plan"><b>${P.left ? `J − ${P.left}` : 'Jour J'}</b><span>${P.left ? 'avant ' : ''}vos ${fmtNum(P.km)} km</span></button>` : ''}</header>
    <div class="ho-grid"><section class="ho-c ho-day">${D.html}</section><section class="ho-c">${weekBlock(W, P)}</section><section class="ho-c">${fitBlock(F)}</section>
    <section class="ho-c">${head('check', 'Défis de la semaine', `<span class="muted small">encore ${Q.left} jour${s(Q.left)}</span>`)}<div class="ho-list">${Q.list.map((c) => `<button data-tab="palmares" class="${c.done ? 'done' : ''}">${icon(c.done ? 'check' : c.icon, 18)}<span><b>${esc(c.name)}</b><small class="muted">${esc(c.text)}</small>${bar(c.value / c.goal)}</span></button>`).join('')}</div></section>
    <section class="ho-c">${head('flag', 'En chemin')}<div class="ho-list">${way.map((x) => `<button data-tab="${x.tab}"${x.press ? ` data-press="${x.press}"` : ''}>${icon(x.i, 18)}<span><b>${esc(x.name)}</b><small class="muted">${esc(x.text)}</small>${x.share == null ? '' : bar(x.share)}</span></button>`).join('')}</div></section>
    <section class="ho-c">${head('bike', 'Dernière sortie')}${last ? `<button class="ho-last" id="hoLast"><canvas></canvas><span><b>${esc(last.name)}</b><small class="muted">${cap(day(new Date(last.createdAt)))}</small><small>${fmtKm(last.distance)} · ${fmtTime(last.duration)}${last.avgPower ? ` · ${fmtNum(last.avgPower)} W` : ''}</small></span></button>` : '<p class="muted">Votre première sortie s’affichera ici.</p>'}<div class="row gap wrap">${go('history', 'Historique')}${go('mymap', 'Ma carte')}</div></section></div></div>`;
  const paint = () => {
    const w = root.querySelector('#hoWork'), f = root.querySelector('#hoFit'), l = root.querySelector('#hoLast canvas');
    if (w) {
      const q = fitCanvas(w);
      drawWorkout(w.getContext('2d'), 0, 0, q.w, q.h, D.workout, S.profile.ftp, null, { background: '#0e1526' });
    }
    if (f) drawFit(f, F.pts);
    if (l) drawTrace(l, linesOf(last.trace));
  };
  paint();
  window.addEventListener('resize', (onSize = paint));
  root.querySelector('.ho').onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'hoLast') return void openRideDetails(last.id, () => visit === mine && render(root));
    if (b.dataset.min) return void (await import('./today.js')).openToday(+b.dataset.min);
    if (b.dataset.tab) void goTo({ tab: b.dataset.tab, press: b.dataset.press || '' });
  };
}

/** The first screen: this one once there is something to say, the routes before that */
export async function opening() {
  if (state.settings.home === false) return 'routes';
  const list = await api.rides.list().catch(() => []);
  return list.some(counts) || ((state.settings.ftpPlan || {}).sent || []).length ? 'home' : 'routes';
}
