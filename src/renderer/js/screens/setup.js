// Ride setup: portion of the route, loops / out-and-back, workout, ERG, difficulty.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { Route } from '../route/route.js';
import { RidePath } from '../route/ridepath.js';
import { PRESET_WORKOUTS, workoutStats } from '../workout/workout.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum, fmtDuration, fmtTime } from '../ui/format.js';
import { drawProfile, fitCanvas } from '../ui/charts.js';
import { attachProfileHover } from '../ui/profilehover.js';
import { bigView } from '../views/bigview.js';
import { batteryLine } from '../ui/battery.js';
import * as group from '../cloud/group.js';
import { ownRival, ownRow, ownStrava } from '../cloud/ownstrava.js';
import { LEVELS } from '../ride/field.js';
import { CHASES, bestChase } from '../ride/chase.js';
import { loadRideMetas } from '../stats/records.js';
import { daySaid, dayPicker } from '../ui/daypick.js';
import { choice, rideIn } from '../ride/daylight.js';
import { spotOf } from '../ride/outside.js';
import { filmAhead } from '../ui/filmbeside.js';
import { notShown, openStage, stage, stageNow } from '../cloud/onstage.js';

export async function openSetup(routeId, preset = {}) {
  const [doc, custom, metas] = await Promise.all([api.routes.get(routeId), api.workouts.list(), api.routes.list()]);
  const shared = ((metas.find((r) => r.id === routeId) || {}).cloud || {}).id; // (in the group of friends)
  if (!doc) return toast('Parcours introuvable', 'error');
  let route;
  try {
    route = new Route(doc);
  } catch (e) {
    return toast(e.message, 'error');
  }
  // (a session of the plan is neither a preset nor saved: it comes with its blocks)
  const extra = preset.workout && ![...PRESET_WORKOUTS, ...custom].some((w) => w.id === preset.workout.id) ? preset.workout : null;
  if (extra) custom.unshift(extra);
  const workouts = [...PRESET_WORKOUTS.map((w) => ({ id: w.id, name: w.name, preset: true })), ...custom];
  const S = state.settings;
  const L = route.length / 1000;
  const opts = {
    start: 0,
    end: route.length,
    mode: route.closed ? 'loop' : 'once',
    laps: 1,
    inf: false,
    workoutId: preset.workoutId || '',
    erg: true,
    difficulty: S.sim.difficulty,
  };
  if (opts.workoutId) {
    opts.mode = route.closed ? 'loop' : 'outback';
    opts.inf = true;
  }

  // the road before a segment (runup.js)
  const lead = preset.lead || (doc.lead ? { ...doc.lead, at: doc.lead.m, name: doc.name.replace(/ \(avec élan\)$/, '') } : null), bare = !!(doc.lead && doc.lead.relief) && (!doc.terrain || !!doc.terrain.gaps);
  if (doc.lead) opts.mode = 'once';
  const leadHtml = lead
    ? `<div class="run-up">${icon('flag', 18)}<p><b>${lead.m >= 950 ? '1 km' : `${Math.round(lead.m / 10) * 10} m`} d’élan avant la ligne</b> ${{ record: 'Par la route de votre record. ', ride: 'Par la route d’une de vos sorties. ', route: 'Par la route d’un de vos parcours. ', map: 'Par la route qui y mène, d’après la carte de l’IGN. ' }[lead.from] || ''}Vous le roulez vous-même : vous passez la ligne à votre vitesse, et le chrono part à ce moment-là.</p>${bare ? `<button class="btn sm" id="leadRelief">${icon('download', 14)} Télécharger son décor</button>` : ''}</div>`
    : '';

  let map = null, offBattery = () => {};
  const m = modal({
    title: 'Préparer la sortie',
    wide: true,
    onClose: () => {
      offBattery();
      if (map) map.destroy();
    },
    content: `
    <div class="setup">
      <div class="setup-top">
        <div class="setup-side"><h3>${esc(doc.name)}</h3><div class="muted">${fmtKm(route.length)} · ${fmtNum(route.stats.ascent)} m D+ · pente max ${fmtNum(route.stats.maxGrade, 1)} %${route.closed ? ' · circuit fermé' : ''}</div>
          <div class="setup-profbox"><canvas class="setup-prof"></canvas></div></div>
        <div class="setup-view"></div>
      </div>
      ${leadHtml}
      <div class="grid2">
        <section>
          <h4>${icon('map', 16)} Portion du parcours</h4>
          <div class="range-row"><label>Début</label><input type="range" id="pStart" min="0" max="${L}" step="0.05" value="0"><input class="input num" id="pStartN" type="number" min="0" max="${L.toFixed(2)}" step="0.1" value="0"> km</div>
          <div class="range-row"><label>Fin</label><input type="range" id="pEnd" min="0" max="${L}" step="0.05" value="${L}"><input class="input num" id="pEndN" type="number" min="0" max="${L.toFixed(2)}" step="0.1" value="${L.toFixed(2)}"> km</div>
          <div class="muted small" id="portionInfo"></div>
          <h4 style="margin-top:16px">${icon('repeat', 16)} Répétition</h4>
          <div class="seg" id="mode">
            <button data-v="once">Une fois</button>
            <button data-v="loop">En boucle</button>
            <button data-v="outback">Aller-retour</button>
          </div>
          <div class="row gap center" id="lapsRow" style="margin-top:10px">
            <label>Nombre de tours</label>
            <input class="input num" id="laps" type="number" min="1" max="99" value="1">
            <label class="check"><input type="checkbox" id="inf"> Illimité (j’arrête quand je veux)</label>
          </div>
          <div class="muted small" id="modeInfo"></div>
        </section>
        <section>
          <h4>${icon('chart', 16)} Séance d’entraînement</h4>
          <select class="input" id="workout" style="width:100%">
            <option value="">Sortie libre (pas de séance)</option>
            ${workouts.map((w) => `<option value="${esc(w.id)}">${w.preset ? '' : '★ '}${esc(w.name)}</option>`).join('')}
          </select>
          <div class="muted small" id="wInfo"></div>
          <label class="check" style="margin-top:8px"><input type="checkbox" id="erg" checked> Mode ERG : le home trainer impose la puissance de la séance</label>
          <h4 style="margin-top:16px">${icon('mountain', 16)} Ressenti des pentes</h4>
          <div class="range-row"><label>Ressenti</label><input type="range" id="diff" min="0" max="100" step="5" value="${opts.difficulty}"><b id="diffV">${opts.difficulty} %</b></div>
          <div class="muted small" id="diffT"></div>
        </section>
      </div>
      <div class="race-box">
        <label class="check"><input type="checkbox" id="race"> <b>Course</b> contre des adversaires virtuels</label>
        <div class="race-more" hidden><select class="input" id="raceN">${[2, 3, 5, 8, 11].map((n) => `<option value="${n}">${n} adversaires</option>`).join('')}</select><select class="input" id="raceL">${LEVELS.map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select></div>
        <div class="muted small" id="raceT"></div>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="chase"> <b>Échappée</b> : un peloton vous prend en chasse, combien de temps tiendrez-vous ?</label>
        <div class="race-more chase-more" hidden><select class="input" id="chaseK">${CHASES.map(([id, name, , , about]) => `<option value="${id}">${name} (${about})</option>`).join('')}</select></div>
        <div class="muted small" id="chaseT"></div>
      </div>
      <div class="race-box"><h4>${icon('sun', 16)} Heure, météo et saison <small class="muted" id="suDayT"></small></h4><div id="suDay"></div></div>
      <div class="race-box stage-line" id="suStage" hidden></div>
      <div class="gr-against" hidden></div>
      <div class="notice warn setup-battery" hidden></div>
      <div class="row end gap" style="margin-top:18px">
        <div class="muted small grow" id="devWarn"></div>
        <button class="btn ghost" id="cancel">Annuler</button>
        <button class="btn primary big" id="go">${icon('play', 16)} C’est parti !</button>
      </div>
    </div>`,
  });
  const B = m.body;
  const $ = (s) => B.querySelector(s);
  offBattery = batteryLine($('.setup-battery'));
  filmAhead();
  const profCanvas = $('.setup-prof');
  const fullPath = new RidePath(route, {});
  const fullProf = fullPath.profile(700);

  const redraw = () => {
    const { w, h, dpr } = fitCanvas(profCanvas), ctx = profCanvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    drawProfile(ctx, 0, 0, w, h, fullProf, null, { selection: [opts.start, opts.end], labels: true, labelSize: 12 * dpr, background: '#0e1526' });
    map.range(opts.start, opts.end);
  };

  const update = () => {
    const path = new RidePath(route, { start: opts.start, end: opts.end, mode: opts.mode, laps: opts.inf ? Infinity : opts.laps });
    const seg = opts.end - opts.start;
    $('#portionInfo').textContent = `Portion : ${fmtKm(seg)} · ${fmtNum(route.ascentBetween(opts.start, opts.end))} m D+`;
    B.querySelectorAll('#mode button').forEach((b) => b.classList.toggle('on', b.dataset.v === opts.mode));
    $('#lapsRow').style.display = opts.mode === 'once' ? 'none' : '';
    $('#laps').disabled = opts.inf;
    let info = '';
    if (opts.mode === 'loop') {
      info = path.teleports
        ? 'À la fin de la portion, vous repartez instantanément de son début (le début et la fin ne se touchent pas).'
        : 'Circuit fermé : les tours s’enchaînent sans coupure.';
    } else if (opts.mode === 'outback') info = 'Demi-tour au bout de la portion puis retour au départ : idéal pour répéter une montée (montée + descente).';
    info += path.infinite ? ' Distance illimitée.' : ` Distance totale : ${fmtKm(path.total)}.`;
    $('#modeInfo').textContent = opts.mode === 'once' ? '' : info;
    const w = opts.workoutId ? findWorkout(opts.workoutId) : null;
    if (w && !w.segments) $('#wInfo').textContent = ''; // (on its way)
    else if (w) {
      const st = workoutStats(w, S.profile.ftp);
      $('#wInfo').textContent = `${fmtDuration(st.total)} · ~${Math.round(st.tss)} TSS · moyenne ${Math.round(st.avg)} W (FTP ${S.profile.ftp} W)`;
    } else $('#wInfo').textContent = 'Roulez librement : la résistance suit les pentes du parcours.';
    $('#erg').parentElement.style.display = w ? '' : 'none';
    const d = app.devices;
    $('#devWarn').innerHTML = d.hasPowerSource
      ? `${icon('bt', 14)} ${esc(d.slots.trainer.name || d.slots.power.name)}`
      : `<span class="warn">${icon('bt', 14)} Aucun home trainer ni capteur de puissance connecté.</span> <a href="#" id="goDev">Connecter</a> ou <a href="#" id="useSim">utiliser le simulateur</a>`;
    const gd = $('#goDev');
    if (gd) gd.onclick = (e) => { e.preventDefault(); m.close(); app.navigate('devices'); };
    const us = $('#useSim');
    if (us) us.onclick = (e) => { e.preventDefault(); d.useSimulator(true); update(); };
    redraw();
  };

  const findWorkout = (id) => PRESET_WORKOUTS.find((w) => w.id === id) || custom.find((w) => w.id === id);
  const customDocs = {};
  const loadWorkoutDoc = async (id) => {
    const p = PRESET_WORKOUTS.find((w) => w.id === id);
    if (p) return p;
    if (extra && extra.id === id) return extra;
    if (!customDocs[id]) customDocs[id] = await api.workouts.get(id);
    return customDocs[id];
  };
  // custom metas don't contain segments: loaded for the info line while the
  // window is already in use
  const segments = async (c) => {
    const d = await api.workouts.get(c.id);
    if (!d) return;
    Object.assign(c, d);
    if (c.id === opts.workoutId && map && B.isConnected) update();
  };
  custom.filter((c) => c !== extra).forEach((c) => void segments(c).catch((e) => console.warn('workout not read', c.id, e)));

  // Friends to ride against: their best passage on each segment of this route
  const against = new Map(); // effort id -> { id, segment }
  const rivalsHere = async () => {
    const box = $('.gr-against');
    if (!shared || !(await group.where()).joined) return;
    const [{ ghosts }, detail, { me }] = await Promise.all([group.call('GET', `routes/${shared}/ghosts`), group.detailOf(shared), group.where()]), want = preset.rivals || [];
    if (preset.own) ghosts.unshift(preset.own);
    for (const id of want) if (!ghosts.some((g) => g.id === id)) ghosts.unshift(await group.call('GET', `efforts/${id}`));
    if (!B.isConnected) return;
    if (ghosts.length) show(box, ghosts, detail, want);
    if (preset.own) return;
    // (my best time of Strava, that only I see: it comes a little later)
    void (async () => {
      const q = detail.segments.find((x) => x.whole), e = q && ((await ownStrava(q, null, () => !B.isConnected)) || {}).time;
      if (e && B.isConnected && !ghosts.some((g) => g.member === me.id && g.segment === q.id && g.ms <= e.ms)) show(box, [...ghosts, ownRow(e, q.id, me)].sort((x, y) => x.ms - y.ms), detail, [...(ghosts.length ? against.keys() : want)]);
    })().catch((e) => console.warn('strava', e.message));
  };
  // want: the ones already ticked
  const show = (box, ghosts, detail, want) => {
    const name = (id) => (detail.segments.find((q) => q.id === id) || {}).name;
    const rows = ghosts.filter((g) => name(g.segment)).sort((a, b) => want.includes(b.id) - want.includes(a.id)).slice(0, 60);
    box.hidden = false;
    box.innerHTML = `<h4>${icon('users', 16)} Rouler contre <small class="muted">${group.MOST_RIVALS} fantômes au plus</small></h4><div class="gr-ghosts">${rows.map((g) => `<label class="check"><input type="checkbox" data-id="${esc(g.id)}"><i class="gr-shirt" style="background:${esc(g.shirt || '#9aa7c7')}"></i><span><b>${esc(g.name)}</b> <em>${fmtTime(g.ms / 1000)}</em><small>${g.own ? 'Strava, vous seul · ' : ''}${esc(name(g.segment))}</small></span></label>`).join('')}</div>`;
    const ticks = [...box.querySelectorAll('input')];
    const count = () => {
      against.clear();
      for (const t of ticks) if (t.checked) against.set(t.dataset.id, rows.find((g) => g.id === t.dataset.id));
      for (const t of ticks) t.disabled = !t.checked && against.size >= group.MOST_RIVALS;
    };
    for (const t of ticks) {
      t.checked = want.includes(t.dataset.id);
      t.onchange = count;
    }
    count();
  };
  const friends = rivalsHere().catch((e) => {
    console.warn('group', e.message);
    if (preset.rivals) toast(e.message, 'warn', 7000);
  });

  const setStart = (km) => {
    opts.start = Math.max(0, Math.min(km * 1000, opts.end - 100));
    $('#pStart').value = opts.start / 1000;
    $('#pStartN').value = (opts.start / 1000).toFixed(2);
    update();
  };
  const setEnd = (km) => {
    opts.end = Math.min(route.length, Math.max(km * 1000, opts.start + 100));
    $('#pEnd').value = opts.end / 1000;
    $('#pEndN').value = (opts.end / 1000).toFixed(2);
    update();
  };
  $('#pStart').oninput = (e) => setStart(+e.target.value);
  $('#pEnd').oninput = (e) => setEnd(+e.target.value);
  $('#pStartN').onchange = (e) => setStart(+e.target.value);
  $('#pEndN').onchange = (e) => setEnd(+e.target.value);
  // drag on the profile to select a portion
  let dragFrom = null;
  const kmAt = (e) => {
    const r = profCanvas.getBoundingClientRect();
    return (Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * route.length) / 1000;
  };
  profCanvas.onpointerdown = (e) => {
    dragFrom = kmAt(e);
    profCanvas.setPointerCapture(e.pointerId);
  };
  profCanvas.onpointermove = (e) => {
    if (dragFrom == null) return;
    const k = kmAt(e);
    if (Math.abs(k - dragFrom) < 0.2) return;
    opts.start = Math.min(dragFrom, k) * 1000;
    opts.end = Math.max(dragFrom, k) * 1000;
    setStart(opts.start / 1000);
    setEnd(opts.end / 1000);
  };
  profCanvas.onpointerup = () => (dragFrom = null);
  attachProfileHover(profCanvas, () => (dragFrom == null ? { prof: fullProf } : null));
  if (!B.isConnected) return; // (closed meanwhile)
  map = bigView($('.setup-view'), { doc, route, frame: 'setup', prof: fullProf, canvas: profCanvas, redraw });

  // a race has an end
  const RACE = { close: 'Ils restent près de vous : la victoire se joue à la fin.', easy: 'Un peu moins forts que vous.', same: 'Même puissance par kilo que vous, à peu près.', hard: 'Environ 10 % de plus que vous.', pro: 'Près de 6 W/kg au seuil. Bonne chance.' };
  const chaseShow = () => {
    const on = $('#chase').checked, best = bestChase(mine, $('#chaseK').value);
    if (on && $('#race').checked) ($('#race').checked = false), raceShow();
    $('.chase-more').hidden = !on;
    $('#chaseT').textContent = on ? `Vingt secondes d’avance au départ, puis il roule de plus en plus fort, avec des coups d’accélération. Même poids et même vélo que vous. ${best ? `Votre record : ${fmtTime(best)}.` : 'Pas encore de record.'}` : '';
    $('.gr-against').style.display = on ? 'none' : '';
  };
  const raceShow = () => {
    const on = $('#race').checked;
    if (on && $('#chase').checked) ($('#chase').checked = false), chaseShow();
    $('.race-more:not(.chase-more)').hidden = !on;
    $('#raceT').textContent = on ? `${RACE[$('#raceL').value]} Grimpeurs, rouleurs, puncheurs et sprinteurs : chacun a sa façon de courir. Pas d’aspiration : vos temps restent comparables à vos autres sorties.` : '';
    const box = $('.gr-against');
    box.style.display = on ? 'none' : ''; // (one or the other)
    if (on && opts.inf && opts.mode !== 'once') $('#inf').checked = opts.inf = false;
    update();
  };
  $('#raceN').value = String((S.race && S.race.many) || 5);
  $('#raceL').value = (S.race && S.race.level) || 'close';
  $('#race').onchange = $('#raceL').onchange = raceShow;
  $('#chaseK').value = S.chase || 'normal';
  $('#chase').onchange = $('#chaseK').onchange = chaseShow;
  let mine = []; // (my rides, for the record)
  void loadRideMetas().then((l) => (mine = l)).catch(() => {});
  B.querySelectorAll('#mode button').forEach((b) => (b.onclick = () => { opts.mode = b.dataset.v; update(); }));
  const G = state.settings.graphics, light = (c) => ($('#suDayT').textContent = daySaid(c));
  rideIn(route);
  dayPicker($('#suDay'), G.day, (c) => {
    G.day = choice(c);
    light(c);
    state.save();
  }, { spot: () => spotOf(route, opts.start) });
  light(G.day);
  $('#laps').oninput = (e) => { opts.laps = Math.max(1, Math.min(99, +e.target.value || 1)); update(); };
  $('#inf').onchange = (e) => { opts.inf = e.target.checked; if (opts.inf && $('#race').checked) ($('#race').checked = false), raceShow(); update(); };
  $('#workout').value = opts.workoutId;
  $('#inf').checked = opts.inf;
  $('#workout').onchange = (e) => {
    opts.workoutId = e.target.value;
    if (opts.workoutId && opts.mode === 'once') {
      opts.mode = route.closed ? 'loop' : 'outback';
      opts.inf = !$('#race').checked;
      $('#inf').checked = opts.inf;
    }
    update();
  };
  $('#erg').onchange = (e) => (opts.erg = e.target.checked);
  const feelText = () => {
    const f = opts.difficulty / 100, down = f * (S.sim.descentFactor / 100);
    $('#diffT').textContent = `Une montée à 8 % se pédale comme du ${fmtNum(8 * f, 1)}\u00a0%, une descente à −8\u00a0% comme du ${down ? '−' : ''}${fmtNum(8 * down, 1)}\u00a0%. La vitesse reste celle de la vraie pente.`;
  };
  $('#diff').oninput = (e) => {
    opts.difficulty = +e.target.value;
    $('#diffV').textContent = opts.difficulty + ' %';
    feelText();
  };
  feelText();
  $('#cancel').onclick = () => m.close();
  if (bare) $('#leadRelief').onclick = async () => {
    m.close();
    await (await import('./reliefui.js')).openReliefDownload(routeId, { onDone: () => void openSetup(routeId, preset) });
  };
  // my clan may watch me ride (js/cloud/onstage.js)
  const stageLine = async () => {
    const q = await stageNow().catch(() => null), el = $('#suStage');
    if (!q || !el) return;
    const why = notShown(doc);
    el.innerHTML = `${icon('eye', 18)}<div><b>${q.on && !why ? `« ${esc(q.clan.name)} » peut vous regarder rouler` : 'Personne ne vous regarde'}</b><small class="muted">${why || (q.on ? `En direct, avec votre vitesse, votre cadence${stage().watts ? ', vos watts' : ''}${stage().hr ? ', votre fréquence cardiaque' : ''}.` : 'Votre clan peut vous suivre en direct et vous envoyer des emojis.')}</small></div>${why ? '' : `<button class="btn sm" id="suStageGo">${q.on ? 'Modifier' : 'Me laisser regarder'}</button>`}`;
    el.hidden = false;
    if (!why) $('#suStageGo').onclick = () => openStage().then((yes) => yes && stageLine()).catch((e) => toast(e.message, 'error'));
  };
  void stageLine();
  $('#go').onclick = async () => {
    if (!app.devices.hasPowerSource) {
      toast('Connectez un home trainer / capteur de puissance, ou activez le simulateur.', 'warn', 6000);
      return;
    }
    const workout = opts.workoutId ? await loadWorkoutDoc(opts.workoutId) : null;
    if (preset.rivals) await friends; // (« Défier », then at once « C’est parti »)
    let rivals = null;
    if (against.size) {
      $('#go').disabled = true;
      try {
        const detail = await group.detailOf(shared);
        rivals = await Promise.all([...against.values()].map((e) => (e.own ? ownRival(e, detail) : group.rivalOf(e, detail))));
      } catch (e) {
        toast(`${e.message} Vous roulez sans fantôme cette fois.`, 'warn', 8000);
      }
    }
    const race = $('#race').checked ? { many: +$('#raceN').value, level: $('#raceL').value } : null;
    if (race) S.race = race;
    const chase = !race && $('#chase').checked ? $('#chaseK').value : null;
    if (chase) S.chase = chase;
    S.sim.difficulty = opts.difficulty;
    state.save();
    m.close();
    app.openRide({
      routeDoc: doc,
      route,
      pathOpts: { start: opts.start, end: opts.end, mode: opts.mode, laps: opts.inf ? Infinity : opts.laps },
      workout,
      erg: opts.erg,
      rivals: race || chase ? null : rivals,
      race,
      chase,
      lead: lead && opts.mode === 'once' && lead.at - opts.start > 20 ? { m: lead.at - opts.start, name: lead.name } : null,
    });
  };
  // portion chosen elsewhere (e.g. a climb from the route details)
  if (preset.start != null || preset.end != null) {
    if (preset.end != null) setEnd(preset.end / 1000);
    if (preset.start != null) setStart(preset.start / 1000);
  }
  if (preset.race) ($('#race').checked = true), $('#race').onchange();
  if (preset.chase) ($('#chase').checked = true), $('#chase').onchange();
  if (preset.mode) opts.mode = preset.mode;
  requestAnimationFrame(update);
}
