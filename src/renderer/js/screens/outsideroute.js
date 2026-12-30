// A ride outside of the plan on a chosen route: where each part of it falls, by
// heart rate and feel (no power meter there), and its climbs in 3D beforehand.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { Route } from '../route/route.js';
import { RidePath } from '../route/ridepath.js';
import { findClimbs } from '../route/climbs.js';
import { layOutside } from '../workout/onroute.js';
import { CDA_PRESETS } from '../ride/session.js';
import { routeOption, routeSelect, paintSpots, prepButtons, wirePrep } from './sessionroute.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtDuration, fmtKm, fmtNum, fmtTime } from '../ui/format.js';
import { weatherBox } from './weatherbox.js';
import { drawProfile, fitCanvas } from '../ui/charts.js';
import { attachProfileHover, hideProfileHover } from '../ui/profilehover.js';

const HARD = '#f97316', CLIMB = '#22c55e', EASY = '#3b82f6';

// s: { title, out: { min, steps } }; was: as it was left to look at the landscape
export async function openOutside(s, was = {}, prep = null) {
  const routes = await api.routes.list(), S = state.settings;
  if (!routes.length) return toast('Importez d’abord un parcours.', 'warn');
  const { ftp, weightKg, bikeKg, maxHr } = S.profile, rider = { ftp, weightKg, bikeKg, cda: (CDA_PRESETS[S.sim.position] || CDA_PRESETS.hoods).cda, crr: S.sim.crr };
  // (at first: the one whose length is closest to the time that is planned)
  const near = routes.slice().sort((a, b) => Math.abs(a.distance - s.out.min * 430) - Math.abs(b.distance - s.out.min * 430))[0].id;
  const v = { routeId: [was.routeId, S.outsideRoute].find((id) => routes.some((r) => r.id === id)) || near, pick: was.pick || 0 };
  let sky = null;
  const m = modal({
    title: `${s.title}${prep ? ` · ${prep.when}` : ' : le parcours'}`,
    wide: true,
    onClose: () => (sky ? sky.close() : hideProfileHover()),
    content: `<div class="so">${routeSelect(routes, 'ouRoute')}
      <div class="muted small">Dehors, sans capteur de puissance : suivez le cardio et le ressenti. Les durées sont des estimations pour votre forme du moment (FTP ${ftp} W, ${fmtNum(weightKg, 1)} kg), sans vent ni arrêts.</div>
      <div class="notice" id="ouNote" hidden></div>
      <canvas id="ouProf"></canvas><div class="muted small" id="ouSum"></div><div id="ouSky"></div><div class="so-list" id="ouList"></div>
      <div class="so-foot"><span class="grow"></span><button class="btn" id="ouOther" hidden>Autres montées</button><button class="btn${prep ? '' : ' primary'}" id="ouSee">${icon('eye', 16)} Visiter en 3D</button>${prep ? prepButtons(prep) : ''}</div></div>`,
  });
  const B = m.body, $ = (q) => B.querySelector(q);
  sky = weatherBox($('#ouSky'), { date: s.date || (prep && prep.date) || null, use: async (r) => {
    // (the same road the other way round, just put in the library)
    const list = $('#ouRoute');
    if (![...list.options].some((x) => x.value === r.id)) list.options[list.selectedIndex].insertAdjacentHTML('afterend', routeOption(r));
    list.value = r.id;
    v.pick = 0;
    await take(r.id);
  } });
  $('#ouRoute').value = v.routeId;
  let route = null, plan = null, prof = null, climbs = [], asked = 0;
  const colour = (p) => (p.climb ? CLIMB : p.hard ? HARD : EASY);
  const bpm = (p) => `${Math.round((p.step.hr[0] / 100) * maxHr)} à ${Math.round((p.step.hr[1] / 100) * maxHr)} bpm`;
  const place = (p) => `km ${fmtNum(p.start / 1000, 1)} à ${fmtNum(p.to / 1000, 1)}`;

  function draw() {
    if (!plan || !B.isConnected) return;
    const c = $('#ouProf'), { w: W, h: H, dpr } = fitCanvas(c), x = c.getContext('2d');
    x.clearRect(0, 0, W, H);
    drawProfile(x, 0, 0, W, H, prof, null, { labels: true, labelSize: 12 * dpr, background: '#0e1526' });
    paintSpots(x, W, H, dpr, route.length, plan.parts.map((p) => ({ ...p, colour: colour(p), text: p.hard && !p.climb ? p.name.replace(/^Efforts? /, '') : '' })));
  }

  function lay() {
    plan = layOutside(route, s.out, rider, climbs, v.pick);
    const short = plan.left > 0.15 * s.out.min * 60, over = plan.left < -0.2 * s.out.min * 60, lots = !s.out.steps.some((x) => x.label === 'Échauffement');
    const what = plan.poor ? 'Ce parcours n’a pas de montée assez longue pour ces efforts : prenez-en un plus vallonné, ou faites-les face au vent, au même ressenti.'
      : lots && plan.laps > 1 ? `Un tour dure environ ${fmtDuration(plan.time)} : pour ${fmtDuration(s.out.min * 60)}, faites-en ${plan.laps}.`
        : short ? `Ce parcours dure environ ${fmtDuration(plan.time)}. Il manque ${fmtDuration(plan.left)} pour arriver à ${fmtDuration(s.out.min * 60)} : ajoutez du plat tranquille à la fin.`
          : over ? `Ce parcours dure environ ${fmtDuration(plan.time)}, plus que les ${fmtDuration(s.out.min * 60)} prévues : coupez au plus court après les efforts, ou prenez-en un moins long.` : '';
    $('#ouNote').hidden = !what;
    $('#ouNote').textContent = what;
    $('#ouSum').textContent = `Environ ${fmtDuration(plan.time)} pour ${fmtKm(plan.dist)}, ${fmtNum(route.stats.ascent)} m de montée sur le parcours.`;
    $('#ouList').innerHTML = plan.parts.map((p, i) => `<div class="so-leg${p.hard ? ' hard' : ''}" style="--k:${colour(p)}">
      <div class="so-when"><b>${fmtTime(p.from)}</b><small>${fmtDuration(p.sec)}</small></div>
      <div class="so-what"><b>${esc(p.name)} · ${bpm(p)}, effort ${esc(p.step.feel)} sur 10</b>
        <span>${place(p)}, ${fmtNum(p.mean, 1)} % de moyenne, ${fmtNum(p.up)} m de montée</span>
        ${p.times > 1 ? `<span class="so-tip">La même montée ${p.times} fois : ${fmtDuration(p.one)} pour monter, puis demi-tour et redescente tranquille d’environ ${fmtDuration(p.down)}.</span>` : ''}</div>
      <div class="so-do"><button class="btn sm" data-see="${i}">${icon('eye', 14)} Voir</button></div></div>`).join('');
    B.querySelectorAll('[data-see]').forEach((b) => (b.onclick = () => see(plan.parts[+b.dataset.see].start)));
    $('#ouOther').hidden = lots;
    B.querySelectorAll('#ouSee, [data-keep]').forEach((b) => (b.disabled = false));
    draw();
  }

  async function take(id) {
    const n = ++asked;
    v.routeId = id;
    B.querySelectorAll('#ouSee, [data-keep]').forEach((b) => (b.disabled = true));
    try {
      const doc = await api.routes.get(id);
      if (n !== asked || !B.isConnected) return;
      if (!doc) throw new Error('Parcours introuvable');
      route = new Route(doc);
      prof = new RidePath(route, {}).profile(900);
      climbs = findClimbs(route);
      S.outsideRoute = id;
      state.save();
      lay();
      sky.route(doc, route);
    } catch (e) {
      toast(esc(e.message), 'error');
    }
  }

  function see(at) {
    const tour = plan.parts.map((p) => ({ start: p.start, end: p.to, length: p.to - p.start, kind: p.mean >= 2.5 ? 'climb' : p.mean <= -2.5 ? 'descent' : 'flat', name: `${p.name} · ${bpm(p)}` }));
    m.close();
    app.openPreview(v.routeId, () => openOutside(s, v, prep), { at, tour });
  }
  attachProfileHover($('#ouProf'), () => (prof ? { prof } : null));
  $('#ouRoute').onchange = (e) => {
    v.pick = 0;
    take(e.target.value);
  };
  $('#ouOther').onclick = () => {
    v.pick++;
    lay();
  };
  $('#ouSee').onclick = () => see((plan.parts.find((p) => p.hard) || plan.parts[0]).start);
  if (prep) wirePrep(B, m, prep, () => ({ routeId: v.routeId, pick: v.pick }));
  await take(v.routeId);
  requestAnimationFrame(draw);
  new ResizeObserver(draw).observe($('#ouProf'));
}
