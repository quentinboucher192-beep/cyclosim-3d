// "La séance sur un parcours": a route is chosen, the session lays its own
// stretches on it, and everything can be looked at before riding: where each
// effort is, how steep, how fast, and the place itself in 3D.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { Route } from '../route/route.js';
import { RidePath } from '../route/ridepath.js';
import { layOut, pathOf } from '../workout/onroute.js';
import { stepWatts, zoneColor, workoutStats } from '../workout/workout.js';
import { CDA_PRESETS } from '../ride/session.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtDuration, fmtKm, fmtNum, fmtTime } from '../ui/format.js';
import { drawProfile, drawWorkout, fitCanvas } from '../ui/charts.js';
import { attachProfileHover, hideProfileHover } from '../ui/profilehover.js';
import { attachWorkoutHover, hideWorkoutHover } from '../ui/workouthover.js';

// The choice of a route, the rider's own first
export function routeSelect(routes, id) {
  const option = (r) => `<option value="${esc(r.id)}">${esc(r.name)} · ${fmtKm(r.distance)} · ${fmtNum(r.ascent)} m D+</option>`;
  const group = (label, list) => (list.length ? `<optgroup label="${label}">${list.map(option).join('')}</optgroup>` : '');
  return `<label class="so-pick">Parcours de la séance<select class="input" id="${id}">${group('Mes parcours', routes.filter((r) => !r.classic))}${group('Grands classiques', routes.filter((r) => r.classic))}</select></label>`;
}

// The stretches painted on a profile: [{ start, to (m), colour, hard, text }]
export function paintSpots(x, W, H, dpr, length, spots) {
  for (const p of spots) {
    const a = (p.start / length) * W, b = Math.max(a + 2, (p.to / length) * W);
    x.globalAlpha = p.hard ? 0.3 : 0.12;
    x.fillStyle = p.colour;
    x.fillRect(a, 0, b - a, H);
    x.globalAlpha = 1;
    x.fillRect(a, 0, b - a, 5 * dpr);
    if (!p.text) continue;
    x.font = `700 ${13 * dpr}px "Segoe UI", sans-serif`;
    const wide = x.measureText(p.text).width, at = Math.max(wide / 2 + 6 * dpr, Math.min(W - wide / 2 - 6 * dpr, (a + b) / 2));
    x.fillStyle = 'rgba(10,14,26,.85)';
    x.fillRect(at - wide / 2 - 6 * dpr, 10 * dpr, wide + 12 * dpr, 20 * dpr);
    x.fillStyle = '#fff';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(p.text, at, 20.5 * dpr);
    x.textAlign = 'start';
    x.textBaseline = 'alphabetic';
  }
}

// was: { routeId, picks, erg, top }: as it was left to look at the landscape
export async function openOnRoute(w, was = {}) {
  const routes = await api.routes.list(), S = state.settings;
  if (!routes.length) return toast('Importez d’abord un parcours.', 'warn');
  const { ftp, weightKg, bikeKg } = S.profile, rider = { ftp, weightKg, bikeKg, cda: (CDA_PRESETS[S.sim.position] || CDA_PRESETS.hoods).cda, crr: S.sim.crr };
  const first = [was.routeId, S.sessionRoute].find((id) => routes.some((r) => r.id === id)) || (routes.find((r) => r.ascent > 250) || routes[0]).id;
  const v = { routeId: first, picks: was.picks || {}, erg: was.erg !== false };
  const st = workoutStats(w, ftp);
  const m = modal({
    title: w.name,
    wide: true,
    onClose: () => {
      hideProfileHover();
      hideWorkoutHover();
    },
    content: `<div class="so">
      ${routeSelect(routes, 'soRoute')}
      <div class="muted small">Portions et puissances calculées pour votre FTP de <b>${ftp} W</b> et vos ${fmtNum(weightKg, 1)} kg. Si l’un des deux change, elles se recalculent toutes seules.</div>
      <div class="notice" id="soNote" hidden></div>
      <h4>Où vous roulez</h4><canvas id="soProf"></canvas>
      <h4>Votre séance, minute par minute</h4><canvas id="soPow"></canvas><canvas id="soRoad"></canvas>
      <div class="muted small" id="soSum"></div>
      <div class="so-list" id="soList"></div>
      <div class="so-foot">
        <label class="check"><input type="checkbox" id="soErg"${v.erg ? ' checked' : ''}> Mode ERG : le home trainer impose la puissance</label>
        <div class="muted small grow" id="soDev"></div>
        <button class="btn ghost" id="soFree">Choisir la portion moi-même</button>
        <button class="btn" id="soSee">${icon('eye', 16)} Visiter en 3D</button>
        <button class="btn primary big" id="soGo">${icon('play', 16)} Rouler</button>
      </div></div>`,
  });
  const B = m.body, $ = (q) => B.querySelector(q);
  $('#soRoute').value = v.routeId;
  let doc = null, route = null, plan = null, prof = null, asked = 0;

  const watts = (q) => {
    const all = q.list.filter((x) => x.from != null).flatMap((x) => [stepWatts(x, 0, ftp), stepWatts(x, 1, ftp)]).map(Math.round);
    if (!all.length) return 'puissance libre';
    const a = Math.min(...all), b = Math.max(...all);
    return a === b ? `${a} W` : `${a} à ${b} W`;
  };
  const colour = (q) => zoneColor(q.watts, ftp);
  const place = (q) => `km ${fmtNum(q.start / 1000, 1)} à ${fmtNum(q.to / 1000, 1)}`;
  const turns = (q) => (q.turns <= 1.02 ? 'd’une traite' : `en boucle, ${fmtNum(q.turns, 1)} tours`);
  // the same stretch ridden several times is one place on the profile
  const spots = () => {
    const out = [];
    for (const q of plan.legs) {
      const p = out.find((x) => x.start === q.start && x.to === q.to);
      if (p) p.legs.push(q);
      else out.push({ start: q.start, to: q.to, legs: [q] });
    }
    return out;
  };

  function draw() {
    if (!plan || !B.isConnected) return;
    let c = $('#soProf'), { w: W, h: H, dpr } = fitCanvas(c), x = c.getContext('2d');
    x.clearRect(0, 0, W, H);
    drawProfile(x, 0, 0, W, H, prof, null, { labels: true, labelSize: 12 * dpr, background: '#0e1526' });
    paintSpots(x, W, H, dpr, route.length, spots().map((p) => ({ ...p, colour: colour(p.legs[0]), hard: p.legs.some((q) => q.hard), text: p.legs.filter((q) => q.hard).map((q) => q.no).join(', ') })));
    c = $('#soPow');
    ({ w: W, h: H } = fitCanvas(c));
    x = c.getContext('2d');
    x.clearRect(0, 0, W, H);
    drawWorkout(x, 0, 0, W, H, w, ftp, null, { background: '#0e1526', steps: plan.legs.flatMap((q) => q.list), total: plan.time });
    c = $('#soRoad');
    ({ w: W, h: H } = fitCanvas(c));
    x = c.getContext('2d');
    x.clearRect(0, 0, W, H);
    drawProfile(x, 0, 0, W, H, plan.road, null, { background: '#0e1526' });
  }

  function lay() {
    plan = layOut(route, w, rider, v.picks);
    const hard = plan.legs.filter((q) => q.hard), up = plan.legs.reduce((a, q) => a + q.up, 0);
    const wall = !hard.length && plan.legs[0].mean >= 4;
    $('#soNote').hidden = plan.climbs && !wall;
    $('#soNote').textContent = wall ? 'Ce parcours ne fait que monter : pour de l’endurance, une route plus douce est plus agréable.' : 'Ce parcours est presque plat : les puissances seront bonnes, mais sans vraie montée. Pour travailler en côte, prenez un parcours plus vallonné ou un grand classique.';
    $('#soSum').textContent = `${fmtDuration(plan.time)} · environ ${fmtKm(plan.dist)} et ${fmtNum(up)} m de montée · ~${Math.round(st.tss)} TSS. En bas, la route comme vous la sentirez, montée après montée.`;
    $('#soList').innerHTML = plan.legs.map((q, i) => `<div class="so-leg${q.hard ? ' hard' : ''}" style="--k:${colour(q)}">
      <div class="so-when"><b>${fmtTime(q.from)}</b><small>${fmtDuration(q.sec)}</small></div>
      <div class="so-what"><b>${esc(q.name)} · ${watts(q)}</b>
        <span>${place(q)}, ${fmtNum(q.mean, 1)} % de moyenne, ${turns(q)}, vers ${fmtNum(q.speed * 3.6)} km/h${q.hard ? `, ${fmtNum(q.up)} m de montée` : ''}</span>
        ${q.hard && q.hardest.grade > q.mean + 0.5 ? `<span class="so-tip">Le plus raide : ${fmtNum(q.hardest.grade, 1)} % au km ${fmtNum(q.hardest.d / 1000, 1)}. ${v.erg ? 'Les watts ne changent pas : gardez votre cadence et votre souffle.' : 'Passez plus petit avant, sans forcer.'}</span>` : ''}</div>
      <div class="so-do">${q.hard && q.choices > 1 ? `<button class="btn sm" data-other="${q.key}">Autre portion</button>` : ''}<button class="btn sm" data-see="${i}">${icon('eye', 14)} Voir</button></div></div>`).join('');
    B.querySelectorAll('[data-see]').forEach((b) => (b.onclick = () => see(plan.legs[+b.dataset.see].start)));
    B.querySelectorAll('[data-other]').forEach((b) => (b.onclick = () => {
      v.picks = { ...v.picks, [b.dataset.other]: (v.picks[b.dataset.other] || 0) + 1 };
      lay();
    }));
    $('#soSee').disabled = $('#soGo').disabled = false;
    const d = app.devices;
    $('#soDev').innerHTML = d.hasPowerSource ? '' : '<span class="warn">Aucun home trainer connecté.</span> <a href="#" id="soCon">Connecter</a> ou <a href="#" id="soSim">utiliser le simulateur</a>';
    if (!d.hasPowerSource) {
      $('#soCon').onclick = (e) => { e.preventDefault(); m.close(); app.navigate('devices'); };
      $('#soSim').onclick = (e) => { e.preventDefault(); d.useSimulator(true); $('#soDev').innerHTML = ''; };
    }
    draw();
  }

  async function take(id) {
    const n = ++asked;
    v.routeId = id;
    $('#soSee').disabled = $('#soGo').disabled = true;
    try {
      const got = await api.routes.get(id);
      if (n !== asked || !B.isConnected) return;
      if (!got) throw new Error('Parcours introuvable');
      doc = got;
      route = new Route(doc);
      prof = new RidePath(route, {}).profile(900);
      S.sessionRoute = id;
      state.save();
      lay();
    } catch (e) {
      toast(esc(e.message), 'error');
    }
  }

  // The landscape of the session, then back here
  function see(at) {
    const tour = spots().sort((a, b) => a.start - b.start).map((p) => {
      const hard = p.legs.filter((q) => q.hard), q = hard[0] || p.legs[0];
      return { start: p.start, end: p.to, length: p.to - p.start, kind: q.mean >= 2.5 ? 'climb' : q.mean <= -2.5 ? 'descent' : 'flat', name: `${hard.length > 1 ? `Efforts ${hard.map((x) => x.no).join(', ')}` : q.name} · ${watts(q)}` };
    });
    const back = { ...v, top: B.scrollTop };
    m.close();
    app.openPreview(v.routeId, () => openOnRoute(w, back), { at, tour });
  }

  attachProfileHover($('#soProf'), () => (prof ? { prof } : null));
  attachWorkoutHover($('#soPow'), () => ({ workout: w, ftp, weight: weightKg }));
  $('#soRoute').onchange = (e) => {
    v.picks = {};
    take(e.target.value);
  };
  $('#soErg').onchange = (e) => {
    v.erg = e.target.checked;
    if (plan) lay();
  };
  $('#soSee').onclick = () => see((plan.legs.find((q) => q.hard) || plan.legs[0]).start);
  $('#soFree').onclick = async () => {
    m.close();
    const { openSetup } = await import('./setup.js');
    openSetup(v.routeId, { workoutId: w.id, workout: w });
  };
  $('#soGo').onclick = () => {
    if (!app.devices.hasPowerSource) return void toast('Connectez un home trainer ou un capteur de puissance, ou activez le simulateur.', 'warn', 6000);
    m.close();
    app.openRide({ routeDoc: doc, route, pathOpts: pathOf(plan.legs), workout: w, erg: v.erg });
  };
  await take(v.routeId);
  requestAnimationFrame(() => {
    draw();
    if (was.top) B.scrollTop = was.top;
  });
  new ResizeObserver(draw).observe($('#soProf'));
}
