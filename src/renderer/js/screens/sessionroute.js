// "La séance sur un parcours": a route is chosen, the session lays its own
// stretches on it, and everything can be looked at before riding: where each
// effort is, how steep, how fast, and the place itself in 3D.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { Route } from '../route/route.js';
import { RidePath } from '../route/ridepath.js';
import { layOut, layWhole, pathOf } from '../workout/onroute.js';
import { stepWatts, zoneColor, workoutStats } from '../workout/workout.js';
import { CDA_PRESETS } from '../ride/session.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtDuration, fmtKm, fmtNum, fmtTime } from '../ui/format.js';
import { weatherBox } from './weatherbox.js';
import { drawProfile, drawWorkout, fitCanvas } from '../ui/charts.js';
import { attachProfileHover, hideProfileHover } from '../ui/profilehover.js';
import { attachWorkoutHover, hideWorkoutHover } from '../ui/workouthover.js';

export const routeOption = (r) => `<option value="${esc(r.id)}">${esc(r.name)} · ${fmtKm(r.distance)} · ${fmtNum(r.ascent)} m D+</option>`;
// The choice of a route, the rider's own first
export function routeSelect(routes, id) {
  const group = (label, list) => (list.length ? `<optgroup label="${label}">${list.map(routeOption).join('')}</optgroup>` : '');
  return `<label class="so-pick">Parcours de la séance<select class="input" id="${id}">${group('Mes parcours', routes.filter((r) => !r.classic))}${group('Cols', routes.filter((r) => r.classic))}</select></label>`;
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

// A route chosen in advance for a session of the plan
export const prepButtons = (prep) => `${prep.saved ? '<button class="btn ghost" data-drop>Retirer ce choix</button>' : ''}<button class="btn${prep.next ? '' : ' primary'}" data-keep>${icon('check', 16)} Garder ce parcours</button>${prep.next ? `<button class="btn primary" data-keep="next">Garder, puis séance suivante ${icon('skip', 14)}</button>` : ''}`;
export function wirePrep(body, m, prep, choice) {
  body.querySelectorAll('[data-keep]').forEach((b) => (b.onclick = () => {
    const c = choice();
    m.close();
    prep.keep(c);
    if (b.dataset.keep) prep.next();
  }));
  const drop = body.querySelector('[data-drop]');
  if (drop) drop.onclick = () => {
    m.close();
    prep.drop();
  };
}

// Where the time is over, on the profile
function finish(x, W, H, dpr, f, text) {
  const at = f * W;
  x.fillStyle = '#fff';
  x.fillRect(at - dpr, 0, 2 * dpr, H);
  x.font = `700 ${13 * dpr}px "Segoe UI", sans-serif`;
  const wide = x.measureText(text).width + 16 * dpr, left = at + wide + 6 * dpr < W ? at + 5 * dpr : at - wide - 5 * dpr;
  x.fillRect(left, 12 * dpr, wide, 24 * dpr);
  x.fillStyle = '#10172b';
  x.textBaseline = 'middle';
  x.fillText(text, left + 8 * dpr, 24.5 * dpr);
  x.textBaseline = 'alphabetic';
}

// was: { routeId, picks, erg, top }: as it was left to look at the landscape
// prep: chosen in advance, from the plan: { when, saved, keep(choice), drop(), next() or null }
export async function openOnRoute(w, was = {}, prep = null) {
  const routes = await api.routes.list(), S = state.settings;
  if (!routes.length) return toast('Importez d’abord un parcours.', 'warn');
  const { ftp, weightKg, bikeKg } = S.profile, rider = { ftp, weightKg, bikeKg, cda: (CDA_PRESETS[S.sim.position] || CDA_PRESETS.hoods).cda, crr: S.sim.crr };
  const first = [was.routeId, S.sessionRoute].find((id) => routes.some((r) => r.id === id)) || (routes.find((r) => r.ascent > 250) || routes[0]).id;
  const v = { routeId: first, picks: was.picks || {}, erg: was.erg !== false, whole: !!was.whole && !w.segments.some((b) => b.type === 'ramptest') };
  const st = workoutStats(w, ftp);
  let sky = null;
  const m = modal({
    title: prep ? `${w.name} · ${prep.when}` : w.name,
    wide: true,
    onClose: () => {
      if (sky) sky.close();
      hideProfileHover();
      hideWorkoutHover();
    },
    content: `<div class="so">
      ${routeSelect(routes, 'soRoute')}
      <div class="so-pick"${w.segments.some((b) => b.type === 'ramptest') ? ' hidden' : ''}>Que faire de ce parcours ?<div class="seg" id="soMode"><button data-k="">Durée prévue · ${fmtDuration(st.total)}</button><button data-k="1">Parcours en entier</button></div></div>
      <div class="muted small">Portions et puissances calculées pour votre FTP de <b>${ftp} W</b> et vos ${fmtNum(weightKg, 1)} kg. Si l’un des deux change, elles se recalculent toutes seules.</div>
      <div class="notice" id="soNote" hidden></div>
      <div class="so-say" id="soSum"></div>
      <h4>Sur le parcours <small id="soWhere"></small></h4><canvas id="soProf"></canvas>
      <h4>Pendant la séance <small>vos watts, et dessous la route au même moment</small></h4><canvas id="soPow"></canvas><canvas id="soRoad"></canvas>
      <div class="so-axis" id="soAxis"></div>
      <div id="soSky"></div>
      <div class="so-list" id="soList"></div>
      <div class="so-foot">
        <label class="check"><input type="checkbox" id="soErg"${v.erg ? ' checked' : ''}> Mode ERG : le home trainer impose la puissance, vous ne sentez plus les côtes</label>
        <div class="muted small grow" id="soDev"></div>
        ${prep ? '' : '<button class="btn ghost" id="soFree">Choisir la portion moi-même</button>'}
        <button class="btn" id="soSee">${icon('eye', 16)} Visiter en 3D</button>
        ${prep ? prepButtons(prep) : `<button class="btn primary big" id="soGo">${icon('play', 16)} Rouler</button>`}
      </div></div>`,
  });
  const B = m.body, $ = (q) => B.querySelector(q);
  sky = weatherBox($('#soSky'), { date: prep ? prep.date : null, folded: true, inside: true, use: async (r) => {
    // (the same road the other way round, just put in the library)
    const list = $('#soRoute');
    if (![...list.options].some((x) => x.value === r.id)) list.options[list.selectedIndex].insertAdjacentHTML('afterend', routeOption(r));
    list.value = r.id;
    v.picks = {};
    await take(r.id);
  } });
  $('#soRoute').value = v.routeId;
  let doc = null, route = null, plan = null, prof = null, asked = 0;

  const watts = (q) => {
    const all = q.list.filter((x) => x.from != null).flatMap((x) => [stepWatts(x, 0, ftp), stepWatts(x, 1, ftp)]).map(Math.round);
    if (!all.length) return 'puissance libre';
    const a = Math.min(...all), b = Math.max(...all);
    return a === b ? `${a} W` : `${a} à ${b} W`;
  };
  const colour = (q) => zoneColor(q.watts, ftp);
  const place = (q) => `km ${fmtNum(q.start / 1000, 1)} à ${fmtNum((q.stop ?? q.to) / 1000, 1)}`;
  const turns = (q) => (q.turns <= 1.02 ? 'd’une traite' : `en boucle, ${fmtNum(q.turns, 1)} tours`);
  // the same stretch ridden several times is one place on the profile
  const spots = () => {
    const out = [];
    for (const q of plan.legs) {
      const p = out.find((x) => x.start === q.start && x.to === (q.stop ?? q.to));
      if (p) p.legs.push(q);
      else out.push({ start: q.start, to: q.stop ?? q.to, legs: [q] });
    }
    return out;
  };

  function draw() {
    if (!plan || !B.isConnected) return;
    let c = $('#soProf'), { w: W, h: H, dpr } = fitCanvas(c), x = c.getContext('2d');
    x.clearRect(0, 0, W, H);
    drawProfile(x, 0, 0, W, H, prof, null, { labels: true, labelSize: 12 * dpr, background: '#0e1526' });
    // what is not ridden is in the dark
    const used = spots().sort((a, b) => a.start - b.start), dark = (a, b) => b > a && x.fillRect((a / route.length) * W, 0, ((b - a) / route.length) * W, H);
    let from = 0;
    x.fillStyle = 'rgba(10,14,26,.78)';
    for (const p of used) {
      dark(from, p.start);
      from = Math.max(from, p.to);
    }
    dark(from, route.length);
    paintSpots(x, W, H, dpr, route.length, spots().map((p) => ({ ...p, colour: colour(p.legs[0]), hard: p.legs.some((q) => q.hard), text: p.legs.filter((q) => q.hard).map((q) => q.no).join(', ') })));
    const { stop } = plan.legs[plan.legs.length - 1];
    if (stop) finish(x, W, H, dpr, stop / route.length, `Fin de la séance · ${fmtDuration(plan.time)} · km ${fmtNum(stop / 1000, 1)}`);
    c = $('#soPow');
    ({ w: W, h: H } = fitCanvas(c));
    x = c.getContext('2d');
    x.clearRect(0, 0, W, H);
    drawWorkout(x, 0, 0, W, H, plan.workout || w, ftp, null, { background: '#0e1526', steps: plan.legs.flatMap((q) => q.list), total: plan.time });
    c = $('#soRoad');
    ({ w: W, h: H } = fitCanvas(c));
    x = c.getContext('2d');
    x.clearRect(0, 0, W, H);
    drawProfile(x, 0, 0, W, H, plan.road, null, { background: '#0e1526' });
  }

  function wholeText(p) {
    const more = p.time - st.total;
    if (p.cut) return `Le parcours est plus court que la séance (${fmtDuration(st.total)}) : elle s’arrête à l’arrivée. Pour la faire en entier, choisissez « Durée prévue ».`;
    return `Tout le parcours, une fois. ${Math.abs(more) < 90 ? 'La durée ne change presque pas' : `La séance passe de ${fmtDuration(st.total)} à ${fmtDuration(p.time)}`}${p.legs.some((q) => q.hard) ? p.spread ? ' : les efforts gardent leur durée et leurs watts, ils sont répartis sur tout le parcours, dans les montées quand il y en a, avec de l’endurance entre eux. Pendant la sortie, chaque effort commence à l’endroit indiqué, quelle que soit votre vitesse' : ' : les efforts gardent leur durée et leurs watts, le reste se roule en endurance' : ', aux mêmes watts'}.${more > 3600 ? ' C’est bien plus que prévu au plan : prévoyez de la récupération après.' : ''}`;
  }

  function lay() {
    plan = v.whole ? layWhole(route, w, rider) : layOut(route, w, rider, v.picks);
    B.querySelectorAll('#soMode button').forEach((b) => b.classList.toggle('on', !!b.dataset.k === v.whole));
    const load = Math.round(plan.whole ? workoutStats(plan.workout, ftp).tss : st.tss);
    const hard = plan.legs.filter((q) => q.hard), up = plan.legs.reduce((a, q) => a + q.up, 0);
    const wall = !plan.whole && !hard.length && plan.legs[0].mean >= 4;
    $('#soNote').hidden = plan.climbs && !wall;
    $('#soNote').textContent = wall ? 'Ce parcours ne fait que monter : pour de l’endurance, une route plus douce est plus agréable.' : 'Ce parcours est presque plat : les puissances seront bonnes, mais sans vraie montée. Pour travailler en côte, prenez un parcours plus vallonné ou un grand classique.';
    const only = !plan.whole && plan.legs.length === 1 ? plan.legs[0] : null, all = fmtKm(route.length, 1);
    $('#soSum').innerHTML = `<b>Vous roulez ${fmtDuration(plan.time)}, soit environ ${fmtKm(plan.dist, 1)}.</b> <span>${plan.whole ? wholeText(plan) : only && only.stop
      ? `C’est le temps qui décide, pas la distance : la séance finit vers le km ${fmtNum(only.stop / 1000, 1)}, avant la fin du parcours (${all}).`
      : only ? `C’est le temps qui décide, pas la distance : le parcours (${all}) est refait en boucle, ${fmtNum(only.turns, 1)} tours, jusqu’à la fin de la séance.`
        : `C’est le temps qui décide, pas la distance : vous ne faites pas tout le parcours (${all}). Chaque partie de la séance a sa portion, et vous passez de l’une à l’autre tout seul.`}</span>
      <small>${fmtNum(up)} m de montée · ~${load} TSS</small>`;
    $('#soWhere').textContent = plan.whole ? 'du départ à l’arrivée' : `en clair, ce que vous roulez${only && !only.stop ? '' : ' ; en sombre, le reste'}`;
    $('#soAxis').innerHTML = [0, 0.25, 0.5, 0.75, 1].map((f) => `<span><b>${f ? fmtDuration(f * plan.time) : 'Départ'}</b>${fmtKm(plan.ridden(f * plan.time), 1)}</span>`).join('');
    $('#soList').innerHTML = plan.legs.map((q, i) => `<div class="so-leg${q.hard ? ' hard' : ''}" style="--k:${colour(q)}">
      <div class="so-when"><b>${fmtTime(q.from)}</b><small>${fmtDuration(q.sec)}</small></div>
      <div class="so-what"><b>${esc(q.name)} · ${watts(q)}</b>
        <span>${place(q)}, ${fmtNum(q.mean, 1)} % de moyenne, ${turns(q)}, vers ${fmtNum(q.speed * 3.6)} km/h${q.hard ? `, ${fmtNum(q.up)} m de montée` : ''}</span>
        ${q.hard && q.hardest && q.hardest.grade > q.mean + 0.5 ? `<span class="so-tip">Le plus raide : ${fmtNum(q.hardest.grade, 1)} % au km ${fmtNum(q.hardest.d / 1000, 1)}. ${v.erg ? 'Les watts ne changent pas : gardez votre cadence et votre souffle.' : 'Passez plus petit avant, sans forcer.'}</span>` : ''}</div>
      <div class="so-do">${q.hard && q.choices > 1 ? `<button class="btn sm" data-other="${q.key}">Autre portion</button>` : ''}<button class="btn sm" data-see="${i}">${icon('eye', 14)} Voir</button></div></div>`).join('');
    B.querySelectorAll('[data-see]').forEach((b) => (b.onclick = () => see(plan.legs[+b.dataset.see].start)));
    B.querySelectorAll('[data-other]').forEach((b) => (b.onclick = () => {
      v.picks = { ...v.picks, [b.dataset.other]: (v.picks[b.dataset.other] || 0) + 1 };
      lay();
    }));
    B.querySelectorAll('#soSee, #soGo, [data-keep]').forEach((b) => (b.disabled = false));
    if (prep) return void draw();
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
    B.querySelectorAll('#soSee, #soGo, [data-keep]').forEach((b) => (b.disabled = true));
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
      sky.route(doc, route);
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
    app.openPreview(v.routeId, () => openOnRoute(w, back, prep), { at, tour });
  }

  attachProfileHover($('#soProf'), () => (prof ? { prof } : null));
  attachWorkoutHover($('#soPow'), () => ({ workout: (plan && plan.workout) || w, ftp, weight: weightKg }));
  $('#soRoute').onchange = (e) => {
    v.picks = {};
    take(e.target.value);
  };
  B.querySelectorAll('#soMode button').forEach((b) => (b.onclick = () => {
    v.whole = !!b.dataset.k;
    if (route) lay();
  }));
  $('#soErg').onchange = (e) => {
    v.erg = e.target.checked;
    if (plan) lay();
  };
  $('#soSee').onclick = () => see((plan.legs.find((q) => q.hard) || plan.legs[0]).start);
  if (prep) wirePrep(B, m, prep, () => ({ routeId: v.routeId, whole: v.whole, picks: v.picks, erg: v.erg, sec: Math.round(plan.time), dist: Math.round(plan.dist), load: Math.round(workoutStats(plan.workout || w, ftp).tss), ftp, kg: weightKg }));
  else $('#soFree').onclick = async () => {
    m.close();
    const { openSetup } = await import('./setup.js');
    openSetup(v.routeId, { workoutId: w.id, workout: w });
  };
  if (!prep) $('#soGo').onclick = () => {
    if (!app.devices.hasPowerSource) return void toast('Connectez un home trainer ou un capteur de puissance, ou activez le simulateur.', 'warn', 6000);
    m.close();
    app.openRide({ routeDoc: doc, route, pathOpts: plan.whole ? { start: 0, end: route.length, mode: 'once', laps: 1 } : pathOf(plan.legs), workout: plan.workout || w, erg: v.erg });
  };
  await take(v.routeId);
  requestAnimationFrame(() => {
    draw();
    if (was.top) B.scrollTop = was.top;
  });
  new ResizeObserver(draw).observe($('#soProf'));
}
