// « Palmarès »: the level, the trophies, the great climbs, and the year in pages.
import { state } from '../state.js';
import { esc, soon } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtNum, fmtTime } from '../ui/format.js';
import { loadRideMetas } from '../stats/records.js';
import { METALS, palmares, yearOf, yearsOf } from '../stats/palmares.js';
import { BIKES, garageOf } from '../stats/parts.js';
import { openYear } from './yearstory.js';
import { openWeek, questCards, questsNow } from './weekbox.js';
import { CDA_PRESETS } from '../ride/session.js';
import { batteryOf } from '../stats/battery.js';
import { loadOutside } from '../stats/colrides.js';
import { app } from '../ctx.js';
import { climb, timeOn } from '../stats/whatif.js';
import { openRideDetails } from './ridedetail.js';

const day = dateFormat({ day: 'numeric', month: 'long', year: 'numeric' });
let visit = 0, story = null;
export function dispose() {
  visit++;
  if (story) story.close();
  story = null;
}

export async function render(root) {
  dispose();
  const mine = visit;
  const all = await soon(loadRideMetas, root, () => mine === visit, {
    page: '<header class="page-head"><div><h1>Palmarès</h1><p class="muted">Votre niveau, vos trophées, vos grands cols.</p></div></header><div class="spinner"></div><p class="muted center-text" id="upg"></p>',
    say: (i, n) => `Lecture des anciennes sorties… ${i} / ${n}`,
  });
  await loadOutside(all).catch((e) => console.warn('climbs of the plan', e));
  if (mine === visit) draw(root, all);
}

// The time each climb would take: the page is there first, then one road after the other.
async function guesses(root, guess) {
  const mine = visit;
  for (const el of root.querySelectorAll('[data-guess]')) {
    await new Promise((go) => setTimeout(go, 30));
    if (mine !== visit) return;
    const sec = guess(el.dataset.guess);
    el.textContent = ` · environ ${fmtTime(Math.round(sec / 60) * 60).replace(/:00$/, sec < 3570 ? ' min' : '')} pour vous`;
  }
}

const amount = (t, v) => `${fmtNum(v, t.digits && v % 1 ? t.digits : 0)}${t.unit ? ` ${t.unit}` : ''}`;

function trophy(t) {
  const n = t.got.length, last = t.got[n - 1], to = t.steps[n], from = n ? t.steps[n - 1] : 0, part = to ? Math.max(0, Math.min(1, (t.value - from) / (to - from))) : 1;
  return `<div class="pm-tro m${n}">
    <div class="pm-disc" aria-hidden="true">${icon(t.icon, 26)}</div>
    <div class="pm-what"><b>${esc(t.name)}</b><span class="muted small">${esc(t.what)} : <b class="pm-val">${fmtNum(t.value, t.digits)}${t.unit ? ` ${t.unit}` : ''}</b></span>
      <div class="pm-steps">${t.steps.map((s, i) => `<span class="${i < n ? `on m${i + 1}` : ''}" title="${METALS[i]} : ${amount(t, s)}${t.got[i] && t.got[i].at ? `, le ${day(new Date(t.got[i].at))}` : ''}"></span>`).join('')}</div>
      <div class="pm-bar"><i style="width:${(part * 100).toFixed(1)}%"></i></div>
      <span class="muted tiny">${to ? `${METALS[n]} à ${amount(t, to)}` : 'Tout est gagné'}${last && last.at ? ` · ${METALS[n - 1]} depuis le ${day(new Date(last.at))}` : ''}</span></div></div>`;
}

function draw(root, all) {
  const S = state.settings, B = batteryOf(S.profile.ftp, S.profile.weightKg, all), bike = { riderKg: S.profile.weightKg, bikeKg: S.profile.bikeKg, cda: (CDA_PRESETS[S.sim.position] || CDA_PRESETS.hoods).cda, crr: S.sim.crr }, guess = (id) => timeOn(climb(id).road, B, bike).sec;
  const P = palmares(all, garageOf(S)), L = P.level, years = yearsOf(all), gifts = P.trophies.filter((t) => t.bikes && BIKES.some((k) => k.reward && k.cat === t.id)), climbed = P.cols.filter((c) => c.first).length;
  root.innerHTML = `
    <header class="page-head"><div><h1>Palmarès</h1><p class="muted">Votre niveau, vos trophées, vos grands cols, d’après ${P.rides > 1 ? `vos ${fmtNum(P.rides)} sorties enregistrées` : 'vos sorties enregistrées'}.</p></div>
      ${years.length ? `<div class="row gap center"><button class="btn" id="pmWeek">${icon('chart', 16)} Ma semaine</button>${years.length > 1 ? `<select class="input" id="pmYear" aria-label="Année">${years.map((y) => `<option>${y}</option>`).join('')}</select>` : ''}<button class="btn primary" id="pmGo">${icon('play', 16)} <span>Mon année ${years[0]}</span></button></div>` : ''}</header>
    <section class="card pad pm-level">
      <div class="pm-n"><small>Niveau</small><b>${L.n}</b></div>
      <div class="grow"><h2>${esc(L.rank)}</h2><div class="pm-bar big"><i style="width:${((100 * (L.points - L.from)) / (L.to - L.from)).toFixed(1)}%"></i></div>
        <div class="row between wrap gap small"><span>${fmtNum(L.points)} points</span><span class="muted">niveau ${L.n + 1} dans ${fmtNum(Math.max(1, L.to - L.points))} points</span></div>
        <p class="muted small">1 point par kilomètre, 1 point par 10 m de dénivelé. Les sorties faites au simulateur ne comptent pas.</p></div>
      <div class="pm-count"><b>${P.won}</b><span class="muted small">trophées sur ${P.most}</span></div>
    </section>
    ${questCards(questsNow(all))}
    <h3 class="pm-h">${icon('trophy', 18)} Trophées</h3>
    <div class="pm-grid">${P.trophies.filter((t) => !t.bikes && !t.cols).map(trophy).join('')}</div>
    <h3 class="pm-h">${icon('mountain', 18)} Cols</h3>
    <p class="muted small">Ici ou dehors : une activité importée de Strava, avec ou sans capteur de puissance, valide chaque col qu’elle monte du pied au sommet. Un col a parfois plusieurs montées, une par versant.</p>
    <div class="pm-grid">${P.trophies.filter((t) => t.cols).map(trophy).join('')}</div>
    <h3 class="pm-h">${icon('bike', 18)} Vélos</h3>
    <p class="muted small">L’or ${gifts.length > 1 ? 'des trophées' : 'du trophée'} ${gifts.map((t) => `« ${esc(t.name)} »`).join(', ').replace(/, ([^,]*)$/, ' et $1')} donne un vélo qui ne se construit pas avec des pièces.</p>
    <div class="pm-grid">${P.trophies.filter((t) => t.bikes).map(trophy).join('')}</div>
    <h3 class="pm-h">${icon('mountain', 18)} Carnet de cols <span class="muted small">${climbed} sur ${P.cols.length}</span></h3>
    <div class="row between gap wrap"><p class="muted small">${climbed ? 'Vos cols gravis, puis les plus célèbres qu’il vous reste.' : 'Les plus célèbres, pour commencer.'}</p><button class="btn sm" id="pmCols">${icon('mountain', 15)} Voir les ${P.cols.length} montées</button></div>
    <div class="pm-cols">${[...P.cols.filter((c) => c.first).sort((a, b) => a.rank - b.rank), ...P.cols.filter((c) => !c.first).slice(0, climbed > 20 ? 3 : 10)].map((c) => `<${c.first && !c.ride.startsWith('plan:') ? `button data-ride="${esc(c.ride)}"` : 'div'} class="pm-col ${c.first ? 'on' : ''}"><b>${esc(c.name)} <span class="badge cat c${c.cat}">${c.cat === 'HC' ? 'HC' : `Cat. ${c.cat}`}</span></b><span class="muted small">${esc(c.from)} · ${fmtNum(c.km, 1)} km à ${fmtNum(c.avg, 1)} % · ${fmtNum(c.up)} m</span>
      <span class="small">${c.first ? `${icon('check', 14)} ${c.sec ? fmtTime(c.sec) : 'Gravi'}${c.times > 1 ? ` · ${c.times} fois` : ''}` : `<span class="muted">À gravir<span data-guess="${esc(c.id)}"></span></span>`}</span></${c.first && !c.ride.startsWith('plan:') ? 'button' : 'div'}>`).join('')}</div>`;
  void guesses(root, guess);
  const $ = (q) => root.querySelector(q);
  $('#pmCols').onclick = async () => ((await import('./routes.js')).openCols(), app.navigate('routes'));
  if ($('#pmYear')) $('#pmYear').onchange = (e) => ($('#pmGo span').textContent = `Mon année ${e.target.value}`);
  if ($('#pmWeek')) $('#pmWeek').onclick = () => void openWeek();
  if ($('#pmGo')) $('#pmGo').onclick = () => {
    const y = $('#pmYear') ? +$('#pmYear').value : years[0];
    story = openYear(yearOf(all, y), { name: state.settings.profile.name === 'Cycliste' ? '' : state.settings.profile.name || '', onClose: () => (story = null) });
  };
  root.querySelectorAll('[data-ride]').forEach((b) => (b.onclick = () => openRideDetails(b.dataset.ride)));
}
