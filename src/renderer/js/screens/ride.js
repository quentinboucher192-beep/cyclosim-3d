// Ride screen: 3D world + live HUD + workout panel + end-of-ride summary.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { applyTest } from '../workout/planftp.js';
import { state, riderLook } from '../state.js';
import { RidePath } from '../route/ridepath.js';
import { signsAhead, signsOf, signsOnPath } from '../route/signs.js';
import { CDA_PRESETS, RideSession, rideMeta } from '../ride/session.js';
import { RiderMotion } from '../ride/motion.js';
import { CAMERA_MODES, animCadence, worldsGone } from '../world/world.js';
import { rest } from '../world/again.js';
import { rideClock } from '../world/signals.js';
import { createWorld, goFirst, lost, cardThere, stillThere } from './world3d.js';
import { lightSince, qualityNow, forgetLight, tryAgain, lastGuilty, refused, PACKED, SAME, LIGHT, NONE } from '../world/losses.js';
import { preloadTrees } from '../world/trees3d.js';
import { preloadGround } from '../world/ground.js';
import { preloadRider } from '../world/rider.js';
import { zoneColor } from '../workout/workout.js';
import { esc, toast, confirmDialog } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtTime, fmtNum, fmtKm } from '../ui/format.js';
import { drawProfile, drawMinimap, drawWorkout, gradeColor, fitCanvas } from '../ui/charts.js';
import { showRideDetails } from './ridedetail.js';
import { loadEveryRide } from '../stats/everyride.js';
import { loadRideMetas, newRecords } from '../stats/records.js';
import { withSent } from '../workout/allrides.js';
import { powerCurve } from '../stats/power.js';
import { getMusic } from '../audio/player.js';
import { placeSound } from '../audio/place.js';
import { soundPanel, soundsOn } from '../ui/soundpick.js';
import { loadGeoData } from '../world/geodata.js';
import { catLabel, KIND_LABEL } from '../route/sections.js';
import { kindMark as secIcon, portionHud } from '../ride/portionhud.js';
import { portionsOnPath } from '../route/portions.js';
import { figures } from '../ui/figures.js';
import { attachProfileHover } from '../ui/profilehover.js';
import { resistanceGauge, paintResistance } from '../ui/resistance.js';
import { boxHolds, boxOf, segmentLine } from '../stats/segments.js';
import { listSegments, updateEfforts } from '../stats/segmentlib.js';
import { SegmentWatch, recordOf, segmentCategory, segmentKind, segmentsOnPath } from '../ride/segmentwatch.js';
import { perf } from '../perf/perf.js';
import { fpsMeter } from '../ui/fps.js';
import { qualityBadge, nameOf } from '../ui/quality.js';
import { change, changeAt, choice, dayAt, rideIn } from '../ride/daylight.js';
import { lookOutside, outside, spotOf } from '../ride/outside.js';
import { dayPanel, daySaid, nextHour } from '../ui/daypick.js';
import { fxSelect } from '../ui/effects.js';
import { startPerf, stopPerf } from '../perf/session.js';
import { loadingScreen } from '../ui/loading.js';
import { photoTitle, RidePhotos } from '../ride/photos.js';
import * as group from '../cloud/group.js';
import { startDuel } from '../ride/duel.js';
import { startTogether } from '../ride/together.js';
import { stageDone, tourSays } from './tour.js';
import { questsWon } from './weekbox.js';
import { garageSays } from './garage.js';
import { voyageSays } from './voyage.js';
import { Battery, batteryOf } from '../stats/battery.js';
import { linesOf } from '../stats/trace.js';
import { bestChase, openChase } from '../ride/chase.js';
import { fieldRanking, openField } from '../ride/field.js';
import { townHud } from '../ride/townhud.js';
import { partsHud, partsSaid } from '../ride/partshud.js';
import { placeHud } from '../ride/placehud.js';
import { rideVoice } from '../voice/ridevoice.js';
import { rideJournal } from '../ride/journal.js';
import { lookAgain } from '../ui/resume.js';
import { METALS, broughtBy, rewards } from '../stats/palmares.js';
import { award, garageOf, shedOf, wonText } from '../stats/parts.js';
import { openPhone, phoneRide } from '../ui/phonebox.js';
import { screensButton, screensHome, screensRide, screensVoice } from '../ui/screens.js';
import { onAir } from '../ride/onair.js';
import { goLive, stageNow } from '../cloud/onstage.js';
import { simulated, SIM_WORDS } from '../stats/simulated.js';
import { coachSettings, rideCoach } from '../voice/coach.js';
import { fuelHud } from '../ride/fuelhud.js';

export async function openRide(root, { routeDoc, route, pathOpts, workout, erg, rivals = null, meet = null, race = null, chase = null, lead = null, resume = null }, onExit) {
  group.rest(true); // (nothing goes to the group during a ride)
  perf.screen('sortie');
  await screensRide(); // (a television used at each ride)
  const S = state.settings;
  const devices = app.devices;
  const path = new RidePath(route, pathOpts);
  if (resume && resume.st.legs && path.legs) path.back(resume.st.legs);
  root.innerHTML = `
  <div class="ride-screen">
    <div class="world-box" id="worldBox"></div>
    <div class="hud">
      <div class="glass hud-route">
        <div class="hud-route-name">${esc(routeDoc.name)}</div>
        <div class="muted small">${esc(path.describe())}</div>
        <div class="progress"><div class="bar" id="hProg"></div></div>
        <div class="small" id="hProgTxt"></div>
        ${lead && !resume ? `<div class="hud-sec hud-lead" id="hLead"><span class="sec-ico">${icon('flag', 20)}</span><div class="sec-txt"><b>Élan : le chrono part dans <span id="hLeadM"></span></b><span>Départ de « ${esc(lead.name)} »</span></div></div>` : ''}
        <div class="hud-sec" id="hSec" hidden></div>
        <div class="hud-sec hud-seg" id="hSeg" hidden><span class="sec-ico">${icon('trophy', 20)}</span><div class="sec-txt"><b id="hSegName"></b><span id="hSegNow"></span></div></div>
      </div>
      <div class="seg-ann" id="segAnn"></div>
      <div class="town-sign" id="townSign" role="status"></div>
      <div class="place-card" id="placeCard" role="status"></div>
      <div class="part-tag" id="partTag" hidden></div>
      <div class="part-card" id="partCard" role="status"></div>
      <div class="glass hud-power">
        <div class="hp-line"><div class="hp-main"><span id="hPower">0</span><small>W</small></div>
        <div class="hp-sub"><div><span id="hWkg">0,0</span> W/kg</div><div id="hP3">3 s</div></div></div>
        <div class="hp-target" id="hTarget"></div>
        <div class="hp-res" id="hRsv" title="Réserve estimée : ce que vous pouvez encore dépenser au-dessus du seuil" hidden><i><u></u></i><span></span></div>
      </div>
      <canvas class="glass hud-map" id="hMap"></canvas>
      <div class="glass hud-fps" id="hFps" title="Images par seconde — F pour masquer ou afficher" hidden><b id="fpsN">--</b><small>FPS</small><em id="fpsJerk"></em></div>
      <button class="q-badge hud-q" id="hQ" hidden></button>
      <div class="hud-col left">
        <div class="glass tile"><label>Vitesse</label><b id="hSpeed">0,0</b><small>km/h</small></div>
        <div class="glass tile"><label>Distance</label><b id="hDist">0,00</b><small>km</small></div>
        <div class="glass tile"><label>Temps</label><b id="hTime">0:00</b></div>
        <div class="glass tile"><label>Dénivelé +</label><b id="hAsc">0</b><small>m</small></div>
      </div>
      <div class="hud-col right">
        <div class="glass tile grade"><label>Pente</label><b id="hGrade">0,0</b><small>%</small><div id="hRes">${resistanceGauge()}</div><div class="muted small" id="hTrainer"></div></div>
        <div class="glass tile"><label>Cardio</label><b id="hHr">--</b><small>bpm</small></div>
        <div class="glass tile"><label>Cadence</label><b id="hCad">--</b><small>rpm</small></div>
        <div class="glass tile"><label>Altitude</label><b id="hAlt">0</b><small>m</small></div>
      </div>
      <div class="glass hud-workout" id="hWorkout" style="display:none">
        <div class="row between"><b id="wStep"></b><span class="muted small" id="wNext"></span></div>
        <div class="w-main"><div><label>Objectif</label><b id="wTarget">--</b><small>W</small></div><div><label>Reste</label><b id="wRemain">0:00</b></div></div>
        <div class="progress"><div class="bar" id="wBar"></div></div>
        <canvas id="wChart"></canvas>
        <div class="row gap wrap small">
          <button class="btn sm" id="wMinus">−5 %</button><span id="wInt">100 %</span><button class="btn sm" id="wPlus">+5 %</button>
          <label class="check" title="Coché : le home trainer impose les watts, la pente ne se sent plus. Décoché : vous sentez les côtes et tenez les watts vous-même. (E)"><input type="checkbox" id="wErg"> ERG</label>
          <button class="btn sm" id="wSkip">${icon('skip', 14)} Passer</button>
        </div>
      </div>
      <div class="glass hud-bottom">
        <canvas id="hProfile"></canvas>
        <div class="hud-zoom"><canvas id="hZoom"></canvas><div class="muted small">2 prochains km</div></div>
      </div>
      <div class="hud-controls">
        <button class="ctrl" id="cPause" title="Pause (Espace)">${icon('pause', 20)}</button>
        <select class="ctrl-select" id="cCam" title="Caméra (C)">${CAMERA_MODES.map((c) => `<option value="${c.id}">${c.label}</option>`).join('')}</select>
        <button class="ctrl" id="cDay"></button>
        <select class="ctrl-select fx-pick" id="cFx"></select>
        <div class="ctrl-group" title="Ressenti des pentes (+ / −)"><button class="ctrl sm" id="cDm">−</button><span id="cDiff"></span><button class="ctrl sm" id="cDp">+</button></div>
        <div class="ctrl-group" id="cSim" style="display:none" title="Puissance simulée (↑ / ↓)"><button class="ctrl sm" id="cSm">−</button><span id="cSimV"></span><button class="ctrl sm" id="cSp">+</button></div>
        <div class="ctrl-group music-ctrl" id="cMusic" title="Musique — M lecture / pause · K précédent · L suivant · O / P volume">
          <span class="mc-note">${icon('music', 16)}</span>
          <span class="mc-title"><b id="mcName">Musique</b><small id="mcSub"></small></span>
          <button class="ctrl sm" id="mcPrev" title="Morceau précédent (K)">${icon('prev', 14)}</button>
          <button class="ctrl sm" id="mcPlay" title="Lecture / pause (M)">${icon('play', 14)}</button>
          <button class="ctrl sm" id="mcNext" title="Morceau suivant (L)">${icon('next', 14)}</button>
          <input type="range" min="0" max="100" step="1" id="mcVol" title="Volume (O / P)">
        </div>
        <button class="ctrl" id="cSound"></button>
        <button class="ctrl" id="cVoice" hidden></button>
        <button class="ctrl" id="cCoach"></button>
        <button class="ctrl" id="cPhone" title="Téléphone : compteur et télécommande">${icon('phone', 20)}</button>
        <button class="ctrl" id="cTv"></button>
        <button class="ctrl" id="cFull" title="Plein écran (F11)">${icon('expand', 20)}</button>
        <button class="ctrl danger" id="cEnd" title="Terminer (Échap)">${icon('flag', 20)} Terminer</button>
      </div>
      <div class="voice-said" id="voiceSaid" role="status"></div>
      <div class="center-msg" id="centerMsg"></div>
      <div class="glass no-3d" id="no3d" hidden></div>
      <div class="fade" id="fade"></div>
    </div>
  </div>`;
  const $ = (s) => root.querySelector(s);

  // Everything is ready before the start: nothing left to prepare on the road.
  const load = loadingScreen(root.querySelector('.ride-screen'), routeDoc.name);
  const notFirst = goFirst();
  // a race against riders of the computer: they are shown as friends are
  if (race && !path.infinite) {
    const live = openField(path, { me: { ftp: S.profile.ftp || 200, kg: S.profile.weightKg || 70, bikeKg: S.profile.bikeKg || 8 }, ...race });
    meet = { live, from: 0, name: 'Vous' };
    rivals = null;
  } else race = null;
  // a breakaway: a bunch of the computer is after me
  if (chase && !race && !meet) {
    const sim = S.sim, live = openChase(path, { kind: chase, counts: !simulated({ sim: !!app.devices.simulator }), best: bestChase(await loadRideMetas().catch(() => []), chase), me: { ftp: S.profile.ftp || 200, kg: S.profile.weightKg || 70, bikeKg: S.profile.bikeKg || 8, cda: (CDA_PRESETS[sim.position] || CDA_PRESETS.hoods).cda, crr: sim.crr } });
    meet = { live, from: 0, name: 'Vous' };
    rivals = null;
  } else chase = null;
  const duel = rivals && rivals.length ? startDuel(root, path, rivals) : null;
  // others, live: they all leave at the same moment
  const together = meet ? startTogether(root, meet.live, { from: meet.from, name: meet.name, shirt: S.profile.jersey, quality: S.graphics.quality }) : null;
  const leave = () => {
    if (resume) lookAgain(); // (not given up: it is proposed again)
    if (together) together.close();
    group.rest(false);
    notFirst();
    load.close();
    root.innerHTML = '';
    onExit && onExit();
  };
  const lastWorld = await stillThere(route); // (the 3D of the last ride, on the same route: its landscape is there)
  // (the pictures of the trees and of the ground come while the relief is read)
  preloadTrees();
  preloadGround(S.graphics.quality, route).catch(() => {});
  // (« Comme dehors »: the sky there now, asked meanwhile)
  const skyNow = resume && resume.st.day ? S.graphics.day : lookOutside(api.weather.along, spotOf(route, 0, path), S.graphics.day, (text) => toast(text, 'warn', 7000));
  // real relief / satellite imagery, when downloaded for this route
  const geo = (lastWorld && lastWorld.geo) || await loadGeoData(route, { settings: S, onProgress: (a, b) => load.show((0.12 * a) / b, 'Chargement du relief et des photos') });
  load.show(0.12, 'Chargement des images');
  const pictures = () => [preloadGround(qualityNow(S.graphics.quality), route), preloadRider(qualityNow(S.graphics.quality), riderLook(S).model)];
  const before = lightSince(); // (it did not hold in the last rides)
  await Promise.all([preloadTrees(), ...pictures()]);
  if (load.stopped) return leave();
  load.show(0.15, 'Tracé de la route');
  await load.painted();
  let where = () => (resume ? resume.st.s : 0); // (m: the place whose landscape is made first)
  let world = null, ready = false, missed = false, camera = S.graphics.camera; // (ready: the 3D can be drawn)
  // the hour and the weather: what was chosen, and its changes on the way
  S.graphics.day = choice(await skyNow);
  rideIn(route);
  const light = { list: resume && resume.st.day ? resume.st.day : [changeAt(0, S.graphics.day)], t: () => 0 };
  const lightNow = () => dayAt(light.list, light.t());
  let started = false, ended = false, raced = null, chased = null; // (raced: the ranking of the race; chased: how long the breakaway lasted)
  const make = async (quiet, making, report, stopped) => {
    world = await createWorld($('#worldBox'), path, { quality: S.graphics.quality, cameraMode: camera, colors: riderLook(S), geo, wait: true, quiet, day: lightNow() }, leave, making, stopped);
    if (!world || stopped()) return;
    world.onLost = () => again();
    if (world.lost) missed = true; // (already)
    if (where()) world.setState(where(), 0, 0, 0);
    await world.prepare(report, stopped, app.version);
    if (!(duel || together) || stopped() || world.lost) return;
    await world.setGhosts(duel ? duel.looks : together.looks()).catch((e) => console.warn('ghosts', e));
    if (world.ghosts) world.ghosts.opacity = duel ? 0.55 : 1;
  };
  const setCamera = (id) => {
    camera = id;
    $('#cCam').value = id;
    if (ready) world.setCameraMode(id);
  };
  await make(false, load.part(0.15, 0.18), load.part(0.18, 1), () => load.stopped);
  if (!world) return load.close();
  if (load.stopped) {
    rest(world, path);
    return leave();
  }
  load.close();
  $('#cCam').value = S.graphics.camera;
  const session = new RideSession({ path, devices, settings: S, workout, erg, routeDoc });
  session.bike = shedOf(S).on;
  const shedWas = garageOf(S);
  if (resume) session.restore(resume);
  where = () => session.s;
  const measure = () => startPerf('sortie', world, { longueur: path.cycleLength, boucle: path.infinite || path.laps > 1, session });
  measure();
  const ftp = S.profile.ftp;
  let prof = path.legs ? path.legProfile() : path.profile(800);
  // the portions of the route on the road of this ride: strip, profile, banner
  const portions = portionHud({ root, path, routeDoc, session, segments: () => watch });
  const towns = S.towns !== false ? townHud({ root, route, path, session, onTown: (n) => coach.town(n), count: !((app.devices.trainer || {}).kind === 'sim') }) : null;
  const places = S.places !== false && routeDoc.id ? placeHud({ root, routeId: routeDoc.id, path, session }) : null;
  // (as for the trophies, a ride on the simulator does not count)
  const parts = S.partsOn !== false && ((app.devices.trainer || {}).kind !== 'sim' || app.quiet) ? partsHud({ root, path, session }) : null;
  attachProfileHover($('#hProfile'), () => ({ prof, sections: portions.bands }));
  // the traffic lights and the stops, on the profile and on the small map
  let signs = [], signsS = [];
  if (S.graphics.signs !== false) void signsOf(route).then((list) => ((signs = list), (signsS = signsOnPath(path, list))));
  attachProfileHover($('#hZoom'), () => ({ prof: zoomProfile(path, session.s), offset: session.s }));
  let raf = 0, partsOver = false, onStage = null;
  let lastFrame = performance.now();
  let autosaveAt = performance.now() + 60000;
  const rideId = resume ? resume.head.id : 'r' + Date.now().toString(36);
  const journal = rideJournal(session, { id: rideId, routeDoc, pathOpts, workout, others: !!(rivals || meet || race || chase) }, !!resume);
  api.power.keepAwake(true);

  const msg = (html, ms = 0) => {
    const el = $('#centerMsg');
    el.innerHTML = html;
    el.classList.toggle('show', !!html);
    if (ms) setTimeout(() => el.innerHTML === html && el.classList.remove('show'), ms);
  };
  // what stays in the middle of the screen: how to start, the pause, or nothing
  const waiting = () => {
    const left = together.left, many = together.many;
    if (left === Infinity) return `<div class="big-msg">Pédalez pour donner le départ</div><div class="muted">ou appuyez sur Espace. ${many - 1} adversaire${many > 2 ? 's vous attendent' : ' vous attend'} sur la ligne.</div>`;
    if (left > 0 && left < 10.05) return `<div class="big-msg count">${Math.ceil(left)}</div>`;
    return left > 0 ? `<div class="big-msg">Départ dans ${fmtTime(Math.ceil(left))}</div><div class="muted">${many > 1 ? `Vous êtes ${many} au départ` : 'Personne d’autre pour l’instant'}. Tout le monde part en même temps.</div>` : '<div class="big-msg">Pédalez pour rejoindre les autres</div><div class="muted">ou appuyez sur Espace</div>';
  };
  const standing = () => msg(!started && chase ? '<div class="big-msg">Pédalez pour vous échapper</div><div class="muted">Vous avez 20 secondes d’avance. Le peloton accélère sans cesse : tenez le plus longtemps possible.</div>' : !started && together ? waiting() : !started ? `<div class="big-msg">${resume ? `Pédalez pour repartir du km ${fmtNum(session.s / 1000, 1)}` : 'Pédalez pour démarrer'}</div><div class="muted">ou appuyez sur Espace</div>` : session.paused ? '<div class="big-msg">Pause</div><div class="muted">Espace pour reprendre</div>' : '');
  standing();

  // workout panel
  if (workout) {
    $('#hWorkout').style.display = '';
    $('#wErg').checked = session.erg;
    $('#wErg').disabled = !devices.canControl;
    $('#wErg').onchange = (e) => session.setErg(e.target.checked);
    $('#wMinus').onclick = () => (session.workout.intensity = Math.max(50, session.workout.intensity - 5));
    $('#wPlus').onclick = () => (session.workout.intensity = Math.min(150, session.workout.intensity + 5));
    $('#wSkip').onclick = () => skipStep();
  }
  // on a whole route: where the next part begins, or until where it goes
  function afterThis(w) {
    const i = w.idx + 1, km = (m) => `km ${fmtNum(m / 1000, 1)}`;
    if (w.toPlace(i)) return i === w.steps.length - 1 ? 'jusqu’à l’arrivée' : `jusqu’au ${km(w.marks[i + 1])}`;
    return `(${fmtTime(w.next.duration)})${w.toPlace() ? ` au ${km(w.marks[i])}` : ''}`;
  }
  // ramp test: N / "Fin du test" stops the ramp, anywhere else it skips a block
  function skipStep() {
    const w = session.workout;
    if (w.inRamp) session.endRamp('manual');
    else w.skip();
  }
  session.addEventListener('rampDone', (e) => {
    const r = e.detail;
    if (r.valid) msg(`<div class="big-msg">Test terminé ! FTP estimée : ${r.ftp} W</div><div class="muted">Meilleure minute ${r.best1min} W${r.lastStepW ? ` · palier ${r.lastStepW} W tenu ${r.lastStepSec} s` : ''} · retour au calme</div>`, 9000);
    else msg('<div class="big-msg">Test arrêté</div><div class="muted">Trop court pour estimer la FTP (au moins 3 minutes de rampe)</div>', 6000);
  });
  session.addEventListener('workoutDone', () => {
    msg('<div class="big-msg">Séance terminée ! 🎉</div><div class="muted">Continuez à rouler librement ou terminez la sortie.</div>', 6000);
  });
  session.addEventListener('lap', (e) => msg(`<div class="big-msg">Tour ${e.detail}${path.infinite ? '' : ' / ' + path.laps}</div>`, 2500));
  // a session laid on the route: where its next part is ridden
  const place = (q) => `km ${fmtNum(q.start / 1000, 1)} à ${fmtNum(q.to / 1000, 1)} · pente ${fmtNum(route.meanGrade(q.start, q.to), 1)} %`;
  session.addEventListener('leg', (e) => {
    const q = path.legs[e.detail];
    prof = path.legProfile();
    delete drawnAt.profile;
    delete drawnAt.map;
    msg(`<div class="big-msg">${esc(q.name)}</div><div class="muted">${place(q)} · ${fmtTime(q.sec)}</div>`, 5000);
  });
  session.addEventListener('teleport', () => {
    const f = $('#fade');
    f.classList.add('on');
    setTimeout(() => f.classList.remove('on'), 450);
    motion.set(session.s);
    if (!ready) return;
    world.snap();
    const p = path.sample(session.s);
    world.terrain.ensure(p.x, p.z, 800);
  });
  session.addEventListener('finish', () => {
    coach.end();
    const placed = together ? together.arrived(session.s) : '';
    if (chase && (chased = meet.live.end(true)) && chased.won) toast(`Échappée victorieuse ! Le peloton ne vous a jamais repris en ${fmtTime(chased.sec)}.`, 'ok', 15000);
    if (race) {
      const rows = fieldRanking(meet.live.field, together.sec, { name: 'Vous', shirt: S.profile.jersey });
      raced = { level: race.level, place: rows.findIndex((r) => r.mine) + 1, rows };
      if (race.tour) {
        const { t, dist } = session.samples, over = race.marks.map((x) => t[dist.findIndex((d) => d >= x)] || 0), bots = meet.live.field.bots;
        const tour = stageDone(race.tour, rows.map((r) => ({ k: r.mine ? 0 : r.k, sec: r.sec, tops: r.mine ? over : bots.find((b) => b.k === r.k).over })));
        if (tour) raced.tour = tour;
      }
    }
    msg(`<div class="big-msg">Arrivée ! 🏁</div>${placed ? `<div class="muted">${placed}</div>` : ''}`, 2500);
    if (placed) toast(placed, 'ok', 15000);
    setTimeout(() => finish(), 1800);
  });
  // what happens in the breakaway
  if (chase) meet.live.on.addEventListener('chase', (e) => {
    if (ended || session.finished) return;
    const [text, type, voice] = {
      go: ['Le peloton est parti à votre poursuite !', 'info', 'Le peloton est parti. À vous de jouer !'],
      surge: ['Coup d’accélération du peloton !', 'warn', 'Ils accélèrent !'],
      close: ['Ils sont tout près : relancez !', 'warn', 'Ils reviennent, relancez !'],
      free: ['Vous reprenez de l’avance.', 'ok', 'Bien joué, vous reprenez de l’avance.'],
      record: ['Votre plus longue échappée : chaque seconde est un record !', 'ok', 'Nouveau record, tenez bon !'],
      caught: [`Rattrapé après ${fmtTime(meet.live.chase.caught ? meet.live.chase.caught.sec : 0)}. Repartez quand vous voulez, ou finissez tranquillement.`, 'info', 'Le peloton vous a repris. Belle échappée.'],
    }[e.detail];
    toast(text, type, e.detail === 'caught' ? 9000 : 4000);
    coach.say(voice, e.detail === 'caught' || e.detail === 'record' ? 7 : 5);
  });
  session.addEventListener('pause', (e) => {
    $('#cPause').innerHTML = icon(e.detail ? 'play' : 'pause', 20);
    if (ready || !$('#no3d').hidden) standing(); // (otherwise the 3D is being made: how far it is)
    if (!S.music.pauseWithRide || ended) return;
    if (e.detail && music.playing) {
      musicHeldByPause = true;
      music.pause();
    } else if (!e.detail && musicHeldByPause) {
      musicHeldByPause = false;
      music.resume();
    }
  });

  const start = () => {
    if (!started && race && together.left === Infinity) return meet.live.arm(5);
    if (!started && chase && together.left === Infinity) meet.live.arm(0);
    if (started || (together && together.left > 0)) return;
    started = true;
    air.go();
    // (my clan may watch, when I asked for it)
    void stageNow().then((q) => {
      if (q && q.on && !ended) onStage = goLive({ hud: $('.hud'), doc: routeDoc, route, path, session, sim: (app.devices.trainer || {}).kind === 'sim', now: () => (session.finished ? 3 : session.paused ? 2 : 1) });
    }).catch((e) => console.warn('live', e.message));
    session.start();
    msg(`<div class="big-msg">${resume ? 'On repart !' : 'C’est parti !'}</div>`, 1500);
    portions.hold(1700);
    if (S.music.enabled) music.start();
  };

  // ------------------------------------------------------------ music ---
  const music = getMusic();
  let musicHeldByPause = false; // paused because the ride is paused
  let volSave = 0;
  // (the rhythm of the ambience, when it follows the legs or gives them the cadence)
  const beatText = () => {
    const t = S.music.tempo === 'hold' ? `Cadence à tenir : ${Math.round(music.rpm)}` : `Suit vos jambes · ${Math.round(music.rpm)}`;
    if ($('#mcSub').textContent !== t) $('#mcSub').textContent = t;
  };
  // ---------------------------------------------------------- reserve ---
  let battery = null, spent = 0, flat = false, mean = 0, wrote = 0;
  const cell = S.reserve === false ? null : batteryOf(S.profile.ftp, S.profile.weightKg, withSent(S.ftpPlan, await loadRideMetas().catch(() => [])));
  if (cell) (battery = new Battery(cell)), ($('#hRsv').hidden = false);
  const reserve = () => {
    const W = session.samples.power;
    for (; spent < W.length; spent++) battery.step(W[spent]), (mean += ((W[spent] || 0) - mean) * 0.15);
    if (performance.now() - wrote < 480) return;
    wrote = performance.now();
    const k = battery.share, t = session.paused || !started ? 0 : battery.time(mean), box = $('#hRsv'), say = `Réserve ${Math.round(k * 100)} %${t > 0 && t < 600 ? ` · ${fmtTime(Math.max(1, Math.round(t)))} à ce rythme` : t < 0 && t > -1800 ? ` · pleine dans ${fmtTime(Math.round(-t / 5) * 5)}` : ''}`;
    box.className = `hp-res${k < 0.25 ? ' low' : k < 0.55 ? ' mid' : ''}`;
    box.querySelector('u').style.width = `${(k * 100).toFixed(1)}%`;
    if (box.lastElementChild.textContent !== say) box.lastElementChild.textContent = say;
    if (!flat && k < 0.25) (flat = true), coach.say('Votre réserve est presque vide, relâchez un peu.');
    else if (flat && k > 0.85) (flat = false), coach.say('Réserve refaite, vous pouvez y retourner.');
  };
  const drawMusic = () => {
    const n = music.nowPlaying;
    $('#cMusic').classList.toggle('playing', !!n.playing);
    $('#mcName').textContent = n.track ? n.label : 'Musique';
    $('#mcSub').textContent = n.track ? (n.playing ? n.kind : 'En pause') : S.music.enabled ? 'Démarre avec la sortie' : 'Coupée · M pour lancer';
    $('#mcPlay').innerHTML = icon(n.playing ? 'pause' : 'play', 14);
    $('#mcVol').value = S.music.volume;
  };
  const musicVolume = (v) => {
    music.setVolume(v);
    $('#mcVol').value = S.music.volume;
    clearTimeout(volSave);
    volSave = setTimeout(() => state.save(), 800);
  };
  const musicToggle = () => {
    musicHeldByPause = false;
    music.toggle();
  };
  const onMusicError = (e) => toast(e.detail, 'error', 5000);
  const onMusicEmpty = () => toast('Playlist vide : activez des morceaux dans Réglages › Musique', 'warn', 6000);
  music.addEventListener('change', drawMusic);
  music.addEventListener('error', onMusicError);
  music.addEventListener('empty', onMusicEmpty);
  $('#mcPlay').onclick = musicToggle;
  $('#mcPrev').onclick = () => music.prev();
  $('#mcNext').onclick = () => music.next();
  $('#mcVol').oninput = (e) => musicVolume(+e.target.value);
  $('#mcVol').onchange = (e) => e.target.blur();
  drawMusic();

  // simulator controls
  const simAdjust = (delta) => {
    if (!devices.simulator) return;
    devices.simulator.adjust(delta);
  };
  if (devices.simulator) $('#cSim').style.display = '';
  $('#cSm').onclick = () => simAdjust(-10);
  $('#cSp').onclick = () => simAdjust(10);

  const setDiff = (v) => {
    session.difficulty = Math.max(0, Math.min(100, v));
    const el = $('#cDiff');
    el.textContent = `Ressenti ${session.difficulty} %`;
    el.title = `Part de la pente envoyée au home trainer : une montée à 8 % se pédale comme du ${fmtNum((8 * session.difficulty) / 100, 1)} %. La vitesse ne change pas.`;
    if (S.sim.difficulty !== session.difficulty) {
      S.sim.difficulty = session.difficulty; // (kept for the next rides)
      state.save();
    }
  };
  setDiff(session.difficulty);
  $('#cDm').onclick = () => setDiff(session.difficulty - 10);
  $('#cDp').onclick = () => setDiff(session.difficulty + 10);
  $('#cCam').onchange = (e) => {
    setCamera(e.target.value);
    e.target.blur();
  };
  // the hour and the weather, changed while riding
  session.day = light.list;
  light.t = () => session.elapsed;
  const chosen = () => {
    const now = lightNow(), last = light.list[light.list.length - 1];
    return { ...choice(S.graphics.day), hour: now.hour, sky: now.sky, pace: last[3] };
  };
  const setLight = (c) => {
    change(light.list, session.elapsed, c);
    S.graphics.day = choice(c);
    state.save();
    out.soon();
  };
  const spot = () => spotOf(route, session.s, path);
  // (every quarter of an hour, where one is by then; its sky comes slowly)
  const out = outside({ ask: api.weather.along, spot, chosen, seen: !(resume && resume.st.day), fail: (text) => toast(text, 'warn', 7000), change: (c) => {
    change(light.list, session.elapsed, c, undefined, true);
    S.graphics.day = choice(c);
    state.save();
    day.paint(c);
  } });
  const day = dayPanel($('#cDay'), chosen, setLight, { key: 'J', spot });
  const say = (more) => {
    const c = { ...chosen(), real: false, ...(more.sky ? { live: false } : {}), ...more };
    setLight(c);
    day.paint(c);
    return daySaid(c);
  };
  const nextFx = fxSelect($('#cFx')), turnSounds = soundPanel($('#cSound'), 'S');
  $('#cPause').onclick = () => (started ? session.togglePause() : start());
  $('#cFull').onclick = () => api.app.toggleFullscreen();
  $('#cEnd').onclick = () => askEnd();

  const onKey = (e) => {
    if (document.querySelector('.modal-back')) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    const k = e.key;
    if (k === ' ') {
      e.preventDefault();
      started ? session.togglePause() : start();
    } else if (k === 'ArrowUp') {
      e.preventDefault();
      simAdjust(e.shiftKey ? 50 : 10);
    } else if (k === 'ArrowDown') {
      e.preventDefault();
      simAdjust(e.shiftKey ? -50 : -10);
    } else if (k === 'c' || k === 'C') {
      const i = CAMERA_MODES.findIndex((c) => c.id === camera);
      setCamera(CAMERA_MODES[(i + 1) % CAMERA_MODES.length].id);
    } else if (k === 'j' || k === 'J') toast(say({ hour: nextHour(chosen().hour) }), 'info', 2000);
    else if (k === '+' || k === '=') setDiff(session.difficulty + 10);
    else if (k === '-') setDiff(session.difficulty - 10);
    else if ((k === 'n' || k === 'N') && session.workout) skipStep();
    else if ((k === 'e' || k === 'E') && session.workout && devices.canControl) {
      session.setErg(!session.erg);
      $('#wErg').checked = session.erg;
    } else if ((k === 'g' || k === 'G') && started && !ended) toast(fuel.take('eat'), 'ok', 2000);
    else if ((k === 'b' || k === 'B') && started && !ended) toast(fuel.take('drink'), 'ok', 2000);
    else if (k === 'm' || k === 'M') musicToggle();
    else if (k === 'l' || k === 'L') music.next();
    else if (k === 'k' || k === 'K') music.prev();
    else if (k === 'p' || k === 'P') musicVolume(S.music.volume + 5);
    else if (k === 'o' || k === 'O') musicVolume(S.music.volume - 5);
    else if (k === 'f' || k === 'F') {
      S.graphics.fps = S.graphics.fps === false;
      state.save();
    } else if (k === 'x' || k === 'X') nextFx();
    else if (k === 's' || k === 'S') toast(turnSounds() ? 'Sons du décor' : 'Sons du décor coupés', 'info', 1800);
    else if (k === 'Escape') askEnd();
  };
  window.addEventListener('keydown', onKey);

  // ------------------------------------------------------------ voice ---
  // what a command said to the microphone does -> what is written of it
  const spoken = (id) => {
    if (ended || session.finished) return null;
    if (id.startsWith('cam:')) {
      const i = CAMERA_MODES.findIndex((c) => c.id === camera), c = id === 'cam:next' ? CAMERA_MODES[(i + 1) % CAMERA_MODES.length] : CAMERA_MODES.find((q) => q.id === id.slice(4));
      setCamera(c.id);
      return `Caméra : ${c.label}`;
    }
    if (id.startsWith('day:')) return say({ hour: +id.slice(4) });
    if (id.startsWith('sky:')) return say({ sky: id.slice(4), ...(id === 'sky:clear' && (chosen().hour < 7 || chosen().hour > 18) ? { hour: 12 } : {}) });
    const w = session.workout, volume = (v) => (musicVolume(S.music.volume + v), `Volume ${S.music.volume} %`);
    const effort = (v) => {
      if (w && !w.done && !w.inRamp) {
        w.intensity = Math.max(50, Math.min(150, w.intensity + 5 * v));
        return `Intensité ${w.intensity} %`;
      }
      setDiff(session.difficulty + 10 * v);
      return `Ressenti des pentes ${session.difficulty} %`;
    };
    if (id === 'ate' || id === 'drank') return started ? fuel.take(id === 'ate' ? 'eat' : 'drink') : null;
    if (id === 'pause') return started && !session.paused ? (session.togglePause(), 'Pause') : null;
    if (id === 'go') return !started ? (start(), 'C’est parti') : session.paused ? (session.togglePause(), 'On repart') : null;
    if (id === 'harder') return effort(1);
    if (id === 'easier') return effort(-1);
    if (id === 'erg:on' || id === 'erg:off') {
      const on = id === 'erg:on';
      if (!w || w.done) return 'ERG : seulement pendant une séance';
      if (!devices.canControl) return 'ERG : le home trainer n’est pas piloté';
      session.setErg(on);
      $('#wErg').checked = session.erg;
      return on ? 'ERG activé : le home trainer tient les watts' : 'ERG coupé : vous sentez les pentes';
    }
    if (id === 'skip') return w && !w.done && started && !session.paused ? (skipStep(), 'Étape suivante') : null;
    if (id === 'next') return music.next(), 'Musique suivante';
    if (id === 'prev') return music.prev(), 'Musique précédente';
    if (id === 'quiet') return music.playing ? (musicToggle(), 'Musique coupée') : null;
    if (id === 'music') return music.playing ? null : (musicToggle(), 'Musique');
    if (id === 'place:on' || id === 'place:off') return soundsOn(id === 'place:on') ? 'Sons du décor' : 'Sons du décor coupés';
    if (id === 'mic:on' || id === 'mic:off') return together && together.talk ? together.talk.mic(id === 'mic:on') : null;
    if (id === 'tv:on' || id === 'tv:off') return screensVoice(id === 'tv:on');
    if (id === 'louder') return volume(10);
    if (id === 'softer') return volume(-10);
    return null;
  };
  const voice = rideVoice({ button: $('#cVoice'), line: $('#voiceSaid'), act: spoken });
  const coach = rideCoach({ session, path, ftp, watch: portions.watch, feeds: () => fuel.on() });
  const fuel = fuelHud({ root, S, session, path, workout, say: (text) => coach.say(text, 2) });
  if (meet) meet.live.on.addEventListener('attack', (e) => coach.attack(e.detail));
  const coachButton = () => {
    $('#cCoach').innerHTML = icon('talk', 20);
    $('#cCoach').classList.toggle('listening', coach.on);
    $('#cCoach').title = coach.on ? 'Coach vocal : il parle. Cliquez pour le faire taire.' : 'Coach vocal : muet. Cliquez pour l’écouter.';
  };
  // the phone: the same figures, the same commands as those said to the microphone
  const phone = phoneRide({
    act: spoken,
    tell: () => {
      const w = session.workout && !session.workout.done ? session.workout : null, c = w && w.current, round = (v) => (v == null ? null : Math.round(v));
      return {
        name: routeDoc.name, w: Math.round(session.power3s), kg: S.profile.weightKg, ftp: ftp || 200, v: session.speed * 3.6, hr: round(session.hr), cad: round(session.cadence), g: path.gradeAt(session.s),
        s: session.s, left: path.infinite || path.legs ? null : Math.max(0, path.total - session.s), t: session.elapsed, run: started, pause: session.paused, music: music.playing,
        ...(together && together.many > 1 ? { place: together.place, all: together.many } : {}),
        step: c && { name: c.label, w: w.target, left: w.toPlace() ? null : w.stepRemaining, metres: w.metresLeft, i: w.intensity, next: w.next ? w.next.label : '' },
      };
    },
  });
  $('#cPhone').onclick = () => {
    $('#cPhone').blur();
    void openPhone();
  };
  // the other screens of the home
  const air = onAir({ name: routeDoc.name, path, session, together, kg: S.profile.weightKg, ftp }), noTv = screensButton($('#cTv'));
  coachButton();
  $('#cCoach').onclick = () => {
    coach.set(!coach.on);
    S.coach = { ...coachSettings(), on: coach.on };
    state.save();
    coachButton();
    if (coach.on) coach.say('Je vous accompagne.');
    $('#cCoach').blur();
  };

  // ------------------------------------------------------------ loops ---
  const motion = new RiderMotion(session.s);
  const photos = S.photos !== false ? new RidePhotos(routeDoc.name) : null;
  // (the top of a real climb)
  const tops = photos ? portionsOnPath(path, routeDoc).filter((q) => q.kind === 'climb' && q.cat).map((q) => q.end - 30) : [];
  let lastTop = session.s;
  if (tops.length) session.addEventListener('tick', () => {
    const at = path.infinite ? session.s % path.cycleLength : session.s;
    if (tops.some((s) => lastTop < s && at >= s)) photos.soon(session.elapsed);
    lastTop = at;
  });
  // t: time of this picture; the ride itself advances in its own steps
  const fps = fpsMeter($('#hFps'), $('#fpsN'), $('#fpsJerk'), () => S.graphics.fps !== false);
  const lamps = rideClock();
  const frame = (t) => {
    raf = requestAnimationFrame(frame);
    fps(t);
    perf.frame(session.s, session.elapsed, !started || ended || session.paused || session.finished);
    const dt = Math.max(0, t - lastFrame) / 1000;
    lastFrame = t;
    const s = motion.update(dt, session.positionAt(t), session.paused || session.finished ? 0 : session.speed);
    if (!ready) return;
    world.setState(s, session.speed, session.paused ? 0 : animCadence(session.cadence, session.power), session.power, session.hr, lamps(session.elapsed, dt, started && !session.paused && !session.finished));
    world.setDay(lightNow(), true);
    void out.tick(session.elapsed);
    world.update(dt);
    if (duel) duel.move(world, dt, session.elapsed, !started || session.paused || session.finished);
    if (together) together.move(world, dt);
    perf.draw();
    world.render();
    if (duel) duel.names(world);
    if (together) together.names(world);
    if (parts) parts.draw(world, s);
    if (photos && started && !ended && !session.paused) photos.look(world.canvas, session.elapsed, { power: session.power3s, kg: S.profile.weightKg, speed: session.speed, grade: path.gradeAt(session.s), s: session.s });
    air.look(world.canvas, t);
    perf.drawEnd();
    perf.frameEnd();
  };
  ready = true;
  raf = requestAnimationFrame(frame);
  // the sounds of the place, beside the pictures (they rest with the ride)
  const sounds = placeSound({
    world: () => (ready ? world : null),
    ride: () => ({ v: session.speed, rest: ended || (started && session.paused) }),
    mic: () => !!(together && together.talk && together.talk.open),
  });

  // The graphics card lost everything (its driver restarted, for instance): the
  // 3D is built again, and the ride goes on meanwhile. When it does not hold, it
  // comes back lighter, then no more (world/losses.js): the ride goes on without.
  // asked: the rider wants to see it again.
  async function again(asked) {
    if (ended) return;
    if (!ready && !asked) {
      missed = true;
      return;
    }
    ready = missed = false;
    $('#no3d').hidden = true;
    stopPerf();
    const todo = asked ? SAME : lost(world, started ? 'sortie' : 'avant le départ'), light = todo === LIGHT, out = !asked && todo === SAME && lastGuilty() && lastGuilty().leave;
    const why = out ? 'Votre carte graphique refuse un élément du décor : CycloSim recommence sans lui.' : light ? 'La carte graphique n’a pas tenu : la 3D revient plus légère.' : '';
    // (a card that falls while the 3D is prepared: not « 100 % », it goes on below)
    const fell = () => !!world && (missed || world.lost || (!!world.renderer && world.renderer.getContext().isContextLost()));
    const say = (k) => fell() || msg(`<div class="big-msg">La 3D redémarre… ${Math.round(k * 100)} %</div><div class="muted">${why ? why + '<br>' : ''}${started ? 'La sortie continue pendant ce temps.' : 'Vous pouvez déjà partir.'}</div>`);
    if (world) {
      const old = world;
      world = null;
      if (todo !== NONE) say(0);
      old.release();
      await worldsGone();
    }
    if (ended) return;
    if (todo === NONE) return without();
    await Promise.all(pictures());
    if (ended) return;
    await make(true, (k) => say(0.05 * k), (k) => say(0.05 + 0.95 * k), () => ended);
    if (world && ended) world.release(); // (it comes too late)
    if (ended) return;
    if (!world) return without();
    ready = true;
    standing();
    if (world.cameraMode !== camera) world.setCameraMode(camera);
    measure();
    if (missed) again();
  }
  // No 3D: the figures, the profile and the trainer go on.
  function without() {
    const el = $('#no3d'), there = cardThere();
    el.innerHTML = `<b>La 3D est arrêtée</b><p>La carte graphique a lâché plusieurs fois. Votre sortie continue et s’enregistre normalement.</p>${there ? '<button class="btn primary" id="again3d">Réessayer la 3D</button>' : '<p class="muted small">La 3D reviendra en relançant CycloSim, une fois la sortie terminée.</p>'}`;
    el.hidden = false;
    standing();
    if (there)
      $('#again3d').onclick = () => {
        tryAgain();
        again(true);
      };
  }
  if (missed) again();
  else if ([...refused()].some((n) => n !== PACKED))
    toast('Une partie du décor est laissée de côté : votre carte graphique la refuse. Le détail est dans « Performances logicielles ».', 'warn', 12000);
  else if (before && S.graphics.quality !== 'low')
    toast(`Qualité basse pour cette sortie : en ${nameOf(S.graphics.quality)}, la carte graphique n’a pas tenu la dernière fois.`, 'warn', 12000, {
      label: `Revenir en ${nameOf(S.graphics.quality)}`,
      run: () => {
        forgetLight();
        toast(`Votre prochaine sortie sera en ${nameOf(S.graphics.quality)}.`, 'ok', 5000);
      },
    });

  const quality = qualityBadge($('#hQ'));
  const shown = figures(root); // (written only when they change)
  let early = false, told = -1;
  const hudTimer = setInterval(() => {
    const $ = shown;
    if (together) {
      const left = together.left;
      if (left > 0) early = true;
      // (who was there leaves with the others, pedalling or not; who comes later leaves when ready)
      if (!started && !left && early) start();
      if (!started && (ready || !document.getElementById('no3d').hidden) && Math.ceil(left) !== told) (told = Math.ceil(left)), standing();
      const lane = ready && world && world.lane && !meet.live.virtual ? world.lane.room(path.sample(session.s, {})) : undefined;
      together.tell(started ? session.positionAt(performance.now()) : session.s, session.speed, session.cadence, !started ? 0 : session.finished ? 3 : session.paused ? 2 : 1, { w: session.power3s, phys: session.physics, grade: session.grade, altitude: session.altitude }, lane);
      session.follow(started && !session.paused ? together.draft : null);
      together.figures({ save: session.shelter, watts: session.savedWatts });
      if (started && !chase && !session.finished && !session.paused && together.many > 1) coach.rank(together.place, together.many);
    }
    if (!started && devices.getPower() > 25) start();
    if (ready) quality(world.shown);
    perf.begin('chiffres');
    const p3 = Math.round(session.power3s);
    // music follows the effort: ~40 % FTP = calm, ~120 % FTP = full energy
    music.setCadence(session.cadence, session.paused || !started);
    if (music.rpm && music.playing && (music.current || {}).song) beatText();
    music.setEnergy(session.paused || !started ? 0.15 : (p3 / Math.max(ftp, 50) - 0.4) / 0.8);
    $('#hPower').textContent = p3;
    $('#hPower').style.color = zoneColor(p3, ftp);
    $('#hWkg').textContent = fmtNum(p3 / S.profile.weightKg, 1);
    $('#hP3').textContent = `${Math.round(session.power)} W inst.`;
    if (battery) reserve();
    $('#hSpeed').textContent = fmtNum(session.speed * 3.6, 1);
    $('#hDist').textContent = fmtNum(session.s / 1000, 2);
    $('#hTime').textContent = fmtTime(session.elapsed);
    $('#hAsc').textContent = fmtNum(session.ascent);
    const g = path.gradeAt(session.s);
    $('#hGrade').textContent = fmtNum(g, 1);
    $('#hGrade').style.color = gradeColor(g);
    trainerStatus();
    $('#hHr').textContent = session.hr ? Math.round(session.hr) : '--';
    $('#hCad').textContent = session.cadence != null ? Math.round(session.cadence) : '--';
    $('#hAlt').textContent = fmtNum(session.altitude);
    if (duel) duel.figures(session.s, session.elapsed);
    if (lead && !lead.over && !resume) {
      const left = lead.m - session.s;
      if (left > 0) $('#hLeadM').textContent = left >= 995 ? `${fmtNum(left / 1000, 1)} km` : `${Math.ceil(left / 10) * 10} m`;
      else root.querySelector('#hLead').hidden = lead.over = true;
    }
    const loc = path.locate(session.s);
    if (path.legs) {
      const q = path.legs[path.now], len = q.to - q.start, r = Math.min(len, path.along(session.s));
      $('#hProg').style.width = ((r / len) * 100).toFixed(1) + '%';
      $('#hProgTxt').textContent = `${q.name} · ${place(q)}${loc.turn ? ` · tour ${loc.turn + 1}` : ''}`;
    } else if (path.infinite) {
      const sc = session.s % path.cycleLength;
      $('#hProg').style.width = ((sc / path.cycleLength) * 100).toFixed(1) + '%';
      $('#hProgTxt').textContent = `Tour ${loc.lap} · ${fmtKm(sc)} / ${fmtKm(path.cycleLength)}`;
    } else {
      $('#hProg').style.width = ((session.s / path.total) * 100).toFixed(1) + '%';
      $('#hProgTxt').textContent = `${fmtKm(session.s)} / ${fmtKm(path.total)} · reste ${fmtKm(path.total - session.s)}${path.laps > 1 ? ` · Tour ${loc.lap}/${path.laps}` : ''}`;
    }
    if (devices.simulator) $('#cSimV').textContent = `Sim. ${devices.simulator.mode === 'erg' ? 'ERG' : devices.simulator.manualPower + ' W'}`;
    perf.begin('segments');
    portions.update();
    updateSegment();
    perf.end('segments');
    // workout
    const w = session.workout;
    if (w) {
      const cur = w.current;
      const tgt = session.target;
      $('#wStep').textContent = w.done ? 'Séance terminée' : cur ? cur.label : '';
      $('#wNext').textContent = w.next ? `Ensuite : ${w.next.label} ${afterThis(w)}` : w.marks && !w.done ? 'Jusqu’à l’arrivée' : '';
      $('#wTarget').textContent = tgt != null ? tgt : cur && cur.from == null ? 'Libre' : '--';
      $('#wTarget').style.color = tgt != null ? zoneColor(tgt, ftp) : '#fff';
      const left = w.metresLeft;
      $('#wRemain').textContent = left == null ? fmtTime(w.stepRemaining) : fmtKm(left, left < 10000 ? 2 : 1);
      $('#wBar').style.width = cur ? (((w.t - cur.start) / cur.duration) * 100).toFixed(1) + '%' : '100%';
      $('#wInt').textContent = `Intensité ${w.intensity} %`;
      // ramp test: the skip button stops the test while the ramp is running
      const skipMode = w.inRamp ? 'ramp' : 'skip';
      if ($('#wSkip').dataset.mode !== skipMode) {
        $('#wSkip').dataset.mode = skipMode;
        $('#wSkip').innerHTML = skipMode === 'ramp' ? `${icon('flag', 14)} Fin du test` : `${icon('skip', 14)} Passer`;
        $('#wSkip').title = skipMode === 'ramp' ? 'Arrêter la rampe et passer au retour au calme (N)' : 'Passer au bloc suivant (N)';
      }
      if (tgt != null) {
        const diff = p3 - tgt;
        $('#hTarget').innerHTML = `Objectif <b style="color:${zoneColor(tgt, ftp)}">${tgt} W</b> <span class="${Math.abs(diff) <= Math.max(10, tgt * 0.05) ? 'ok' : diff > 0 ? 'over' : 'under'}">${diff > 0 ? '+' : ''}${diff}</span>`;
      } else $('#hTarget').innerHTML = '';
    }
    perf.end('chiffres');
    if (started && !ended) journal.step();
    if (performance.now() > autosaveAt && started) {
      autosaveAt = performance.now() + 60000;
      perf.begin('sauvegarde');
      saveRide(true);
      perf.end('sauvegarde');
    }
  }, 100);

  // ------------------------------------------------------ own segments ---
  // The rider's segments on this road: announced in the middle of the screen
  // with the record to beat, followed on the left, summed up at their end.
  let watch = null;
  const seen = { s: session.s, t: session.elapsed }; // what the watch already knows of the ride
  const km = (m) => fmtNum(m / 1000, m < 10000 ? 2 : 1);
  const facts = (e) => `<b>${fmtNum(e.wkg, 2)} W/kg</b> · ${fmtNum(e.w)} W · ${fmtNum(e.kmh, 1)} km/h`;
  async function loadSegments() {
    const all = await listSegments();
    const pts = routeDoc.points || [];
    if (!all.length || pts.length < 2) return;
    const box = boxOf(pts.map((p) => p[0]), pts.map((p) => p[1]));
    const list = [];
    for (const seg of all) {
      if (!boxHolds(box, seg.box)) continue;
      const doc = await api.segments.get(seg.id);
      if (doc && doc.points && doc.points.length > 1) list.push({ seg, line: segmentLine(doc.points) });
    }
    const places = segmentsOnPath(path, list);
    if (!places.length || ended) return;
    watch = new SegmentWatch(places, path.infinite ? path.cycleLength : null);
    // the records, with the rides made since the Segments tab was last opened
    await updateEfforts([...new Set(places.map((p) => p.seg))], await loadRideMetas(), null, () => ended);
  }
  loadSegments().catch((e) => console.warn('segments', e));
  if (duel) session.addEventListener('tick', () => duel.step(session.s, session.elapsed));
  let sheltered = -9; // when somebody was in front of me for the last time
  session.addEventListener('tick', () => {
    if (!watch) return;
    perf.begin('segments');
    if (session.behind) (watch.shelter(), (sheltered = session.elapsed));
    const events = watch.step(seen.s, seen.t, session.s, session.elapsed, session.power);
    if (session.elapsed - sheltered < 1) watch.shelter();
    seen.s = session.s;
    seen.t = session.elapsed;
    for (const e of events) (e.type === 'in' ? segmentIn : segmentOut)(e);
    perf.end('segments');
  });
  const segTop = (seg, kind) => {
    const cat = catLabel(segmentCategory(seg));
    return `<div class="sa-top">${secIcon(kind)} Segment · ${KIND_LABEL[kind]}${cat ? ` · <b class="sa-cat">${cat}</b>` : ''}</div><div class="sb-name">${esc(seg.name)}</div>`;
  };
  // (nothing done on the simulator is a record)
  const played = () => simulated({ sim: !!devices.simulator, devices: { start: session.devicesAtStart, end: session.devicesAtEnd } });
  function segmentIn({ place: { seg } }) {
    const kind = segmentKind(seg), rec = recordOf(seg);
    coach.segmentIn(seg.name, rec && rec.time ? rec.time.sec : null);
    const best = rec && (rec.power || rec.time);
    const same = rec && best === rec.time;
    portions.segment(
      kind,
      `${segTop(seg, kind)}
      <div class="sb-facts"><span><b>${fmtNum(seg.avg, 1)}</b> %</span><span><b>${km(seg.length)}</b> km</span>${seg.gain >= 5 ? `<span>D+ <b>${fmtNum(seg.gain)}</b> m</span>` : ''}</div>
      <div class="sb-rec">${icon('trophy', 18)} ${rec ? `Record : ${best.wkg != null ? facts(best) : `${fmtNum(best.w)} W · ${fmtNum(best.kmh, 1)} km/h`}${same ? ` · <b>${fmtTime(best.sec)}</b>` : `<br>Meilleur temps : <b>${fmtTime(rec.time.sec)}</b>`}` : played() ? `${SIM_WORDS}.` : 'Pas encore de record : à vous de l’établir !'}</div>`,
      9000,
    );
  }
  function segmentOut({ place: { seg }, sec, w, drafted }) {
    if (photos) photos.soon(session.elapsed);
    const kind = segmentKind(seg), rec = recordOf(seg);
    const e = { ride: rideId, sec, w, wkg: w / S.profile.weightKg, kmh: (seg.length / sec) * 3.6 };
    const news = [];
    const sim = played();
    if (!drafted && !sim) coach.segmentOut(sec, rec ? rec.time.sec - sec : null);
    if (drafted) news.push('Quelqu’un était devant vous : ce passage ne compte pas pour les records');
    else if (sim) news.push(`${SIM_WORDS}.`);
    else if (!rec) news.push('Premier passage : c’est votre record à battre');
    else {
      const dT = sec - rec.time.sec, dW = rec.power ? e.wkg - rec.power.wkg : null;
      const t = Math.abs(dT) < 60 ? `${fmtNum(Math.abs(dT), 1)} s` : fmtTime(Math.abs(dT));
      if (dW != null && dW >= 0.005) news.push(`Nouveau record : +${fmtNum(dW, 2)} W/kg`);
      if (dT <= -0.1) news.push(`Meilleur temps battu de ${t}`);
      if (!news.length) news.push(`À ${t} de votre meilleur temps${dW != null ? ` et ${fmtNum(Math.max(0, -dW), 2)} W/kg du record` : ''}`);
    }
    const won = !drafted && !sim && (!rec || news[0].startsWith('Nouveau') || news[0].startsWith('Meilleur'));
    portions.segment(kind, `${segTop(seg, kind)}
      <div class="sb-facts"><span><b>${fmtTime(sec)}</b></span></div>
      <div class="sb-sum">${facts(e)}</div>
      <div class="sb-rec${won ? ' won' : ''}">${icon('trophy', 18)} ${news.join('<br>')}</div>`, 10000);
    if (!drafted && !sim) (seg.efforts = seg.efforts || []).push(e); // to beat on the next lap
  }
  function updateSegment() {
    const o = watch && watch.current, $ = shown;
    $('#hSeg').hidden = !o;
    if (o) {
      const { seg, s0, s1 } = o.place;
      const left = Math.max(0, s1 - s0 - (session.s - o.from));
      const rec = recordOf(seg);
      $('#hSegName').textContent = seg.name;
      $('#hSegNow').innerHTML = `<em>${fmtTime(o.sec)}</em> · encore ${left < 1000 ? `${Math.round(left / 10) * 10} m` : fmtKm(left, 1)}${o.sec > 5 ? ` · <em>${fmtNum(o.joules / o.sec / S.profile.weightKg, 2)}</em> W/kg` : ''}${rec && rec.power ? ` (record ${fmtNum(rec.power.wkg, 2)})` : ''}`;
    }
  }

  // Resistance status under the gradient: ✓ only when the trainer confirmed it.
  let warnedControl = false, gauge = '';
  function trainerStatus() {
    const ci = devices.controlInfo();
    const el = $('#hTrainer');
    const gTxt = `${fmtNum(session.trainerGrade, 1)} %`;
    let txt, cls = '';
    if (ci.type === 'sim') txt = session.erg && session.target != null ? 'Simulateur ERG' : `Simulateur : ${gTxt}`;
    else if (session.erg && session.target != null) {
      txt = ci.state === 'ok' ? 'ERG actif ✓' : 'ERG ' + ci.text;
      cls = ci.state === 'ok' ? 'ok' : 'warn';
    } else if (ci.state === 'ok') {
      txt = `Home trainer : ${gTxt} ✓`;
      cls = 'ok';
    } else if (ci.state === 'pending' || ci.state === 'noack') {
      txt = `Home trainer : ${gTxt} (non confirmé)`;
      cls = 'warn';
    } else {
      txt = '⚠ Résistance ' + ci.text;
      cls = 'bad';
    }
    if (el.textContent !== txt) el.textContent = txt;
    cls = 'muted small trainer-state ' + cls;
    if (el.className !== cls) el.className = cls;
    if (el.title !== (ci.message || '')) el.title = ci.message || '';
    // (no gauge when nothing can brake: the warning above says why)
    shown('#hRes').hidden = ci.type !== 'sim' && ci.state === 'none';
    const name = devices.simulator ? '' : devices.slots.trainer.name, kg = S.profile.weightKg + S.profile.bikeKg, erg = session.erg && session.target != null ? session.target : null;
    const now = [session.trainerGrade.toFixed(1), name, kg, erg].join();
    if (now !== gauge) paintResistance($('#hRes'), session.trainerGrade, { name, kg, crr: S.sim.crr, erg });
    gauge = now;
    if (!warnedControl && started && session.elapsed > 10 && ci.type !== 'sim' && ci.state !== 'ok') {
      warnedControl = true;
      toast(`Résistance du home trainer ${ci.text}. ${ci.message || ''} Détails dans « Appareils ».`, 'warn', 15000);
    }
  }

  const actual = [];
  // (a drawing is made again when the rider has moved by half a pixel on it, or
  // when its size has changed)
  const drawnAt = {}, moved = (id, w, h, at) => {
    const now = `${w} ${h} ${Math.round(at * 2)}`, was = drawnAt[id];
    drawnAt[id] = now;
    return now !== was;
  };
  const chartTimer = setInterval(() => {
    perf.begin('cartes');
    let ctx, { w, h } = fitCanvas($('#hProfile'));
    const sProf = path.legs ? Math.min(prof.length, path.along(session.s)) : path.infinite ? session.s % path.cycleLength : session.s;
    if (moved('profile', w, h, (sProf / prof.length) * w)) {
      ctx = $('#hProfile').getContext('2d');
      ctx.clearRect(0, 0, w, h);
      drawProfile(ctx, 0, 0, w, h, prof, sProf, { labels: true, labelSize: Math.max(10, Math.round(h / 7)), sections: portions.bands, foot: Math.round(h / 24), signs: signsS });
    }
    ({ w, h } = fitCanvas($('#hZoom')));
    const zoom = zoomProfile(path, session.s);
    if (moved('zoom', w, h, (session.s / zoom.length) * w)) {
      ctx = $('#hZoom').getContext('2d');
      ctx.clearRect(0, 0, w, h);
      drawProfile(ctx, 0, 0, w, h, zoom, 0, { minRange: 20, signs: signsAhead(path, signsS, signs, session.s, zoom.length), signSize: h / 9 });
    }
    ({ w, h } = fitCanvas($('#hMap')));
    const d = path.locate(session.s).d;
    if (moved('map', w, h, d * Math.min(w / (route.maxX - route.minX || 1), h / (route.maxZ - route.minZ || 1)))) {
      ctx = $('#hMap').getContext('2d');
      ctx.clearRect(0, 0, w, h);
      drawMinimap(ctx, 0, 0, w, h, route, d, { range: [path.start, path.end], signs });
    }
    if (session.workout) {
      if (started && !session.paused) actual.push({ t: session.workout.t, p: session.power3s });
      ({ w, h } = fitCanvas($('#wChart')));
      ctx = $('#wChart').getContext('2d');
      ctx.clearRect(0, 0, w, h);
      drawWorkout(ctx, 0, 0, w, h, workout, ftp, session.workout.t, { intensity: session.workout.intensity, actual, steps: session.workout.steps, total: session.workout.total });
    }
    perf.end('cartes');
  }, 500);

  // --------------------------------------------------------------- end ---
  async function askEnd() {
    if (ended) return;
    if (!started || session.elapsed < 5) {
      if (await confirmDialog('Quitter sans enregistrer ?', { ok: 'Quitter' })) cleanup(true);
      return;
    }
    const wasPaused = session.paused;
    session.pause();
    if (await confirmDialog('Terminer et enregistrer la sortie ?', { ok: 'Terminer' })) finish();
    else if (!wasPaused) session.resume();
  }

  let savedDoc = null, kept = false; // (kept: the whole ride is on its way to the disk)
  // the window closed in the middle of the ride: what was ridden is not lost
  const onClosed = () => started && !kept && session.elapsed >= 5 && saveRide(true);
  window.addEventListener('pagehide', onClosed);
  async function saveRide(partial = false) {
    const doc = session.toRideDoc();
    doc.id = rideId;
    if (session.prs) doc.prs = session.prs;
    if (chase && !partial) chased = chased || meet.live.end(false);
    if (chased) doc.chase = chased;
    if (cell) doc.battery = { cp: cell.cp, w: cell.w };
    if (raced) {
      const me = raced.rows.find((r) => r.mine);
      me.wkg = Math.round((doc.summary.avgPower / (S.profile.weightKg || 70)) * 100) / 100;
      doc.race = raced;
    }
    if (partial) doc.name += ' (en cours)';
    try {
      await api.rides.save(doc, rideMeta(doc));
      if (!partial) journal.end();
    } catch (e) {
      if (!partial) toast('Erreur d’enregistrement : ' + e.message, 'error', 8000);
    }
    return doc;
  }

  async function finish() {
    if (ended) return;
    ended = true;
    stopPerf();
    session.stop();
    music.stop(4);
    air.end();
    // the 3D stops here: its last picture stays behind the summary
    stopTimers();
    if (ready) world.still();
    if (world) rest(world, path).then(notFirst);
    else notFirst();
    // personal records beaten during this ride (compared with every other ride)
    let prs = [];
    try {
      const others = withSent(S.ftpPlan, await loadRideMetas()).filter((m) => m.id !== rideId);
      prs = played() ? [] : newRecords(powerCurve(session.samples.power).curve, others);
    } catch (e) {
      console.warn(e);
    }
    session.prs = prs;
    // ramp test stopped with "Terminer": compute the result from what was done
    if (session.workout?.isRamp && !session.rampResult) session.endRamp('end');
    kept = true;
    savedDoc = await saveRide(false);
    if (photos && photos.all.length) {
      try {
        savedDoc.photos = await api.photos.save(photoTitle(savedDoc), await photos.bytes());
        await api.rides.save(savedDoc, rideMeta(savedDoc));
      } catch (e) {
        console.warn('photos', e); // (the ride itself is saved)
      }
    }
    if (session.rampResult) await offerFtp(session.rampResult);
    else if (session.workout) await applyTest().catch((e) => console.warn(e));
    api.rides.saveFit && api.rides.saveFit(savedDoc.id, (await import('../io/fit.js')).encodeFit(savedDoc)).catch(() => {});
    showSummary(savedDoc);
    if (parts && parts.found.length) toast(partsSaid(parts.found), 'ok', 14000);
    if (raced && raced.tour) toast(tourSays(raced.tour), 'ok', 20000);
    try {
      const rides = [...(await loadEveryRide()).filter((m) => m.id !== rideId), rideMeta(savedDoc)], won = award(S, rewards(rides));
      if (won.length) await state.save();
      for (const k of won) toast(wonText(k), 'ok', 14000);
      const got = broughtBy(rides, rideId, garageOf(S), shedWas);
      for (const c of got.cols) toast(`Col gravi : ${c} !`, 'ok', 12000);
      for (const t of got.trophies.slice(0, 4)) toast(`Trophée « ${t.name} » : ${METALS[t.metal].toLowerCase()} !`, 'ok', 12000);
      if (got.level) toast(`Niveau ${got.level.n} atteint : ${got.level.rank}`, 'ok', 12000);
      const meta = rideMeta(savedDoc);
      for (const q of questsWon(rides, rideId)) toast(`Défi de la semaine réussi : « ${q} » !`, 'ok', 12000);
      await garageSays(meta);
      await voyageSays(meta);
      // (« Ma carte », once it has been opened)
      if (meta.trace && !meta.sim && (await api.towns.names()).length) {
        const { fresh, all } = await api.towns.ride(rideId, linesOf(meta.trace));
        if (fresh.length) toast(`${fresh.length > 1 ? `${fresh.length} nouvelles communes` : 'Nouvelle commune'} sur votre carte : ${fresh.slice(0, 3).join(', ')}${fresh.length > 3 ? '…' : ''} (${all} au total)`, 'ok', 12000);
      }
    } catch (e) {
      console.warn('trophies', e);
    }
  }

  async function offerFtp(r) {
    if (!r.valid) {
      toast('Test en rampe trop court pour estimer la FTP (au moins 3 minutes de rampe).', 'warn', 8000);
      return;
    }
    const cur = S.profile.ftp;
    const diff = r.ftp - cur;
    const ok = await confirmDialog(
      `Résultat du test en rampe : FTP estimée ${r.ftp} W (75 % de votre meilleure minute, ${r.best1min} W${r.lastStepW ? ` ; dernier palier ${r.lastStepW} W tenu ${r.lastStepSec} s` : ''}). FTP actuelle du profil : ${cur} W (${diff >= 0 ? '+' : ''}${diff} W). Mettre à jour votre FTP ?`,
      { ok: `Mettre à jour (${r.ftp} W)`, cancel: `Garder ${cur} W` },
    );
    if (ok) {
      S.profile.ftp = r.ftp;
      await state.save();
      toast(`FTP mise à jour : ${r.ftp} W`, 'ok', 6000);
    }
  }

  function showSummary(doc) {
    showRideDetails(doc, {
      endOfRide: true,
      onReplay: (how) => {
        cleanup(false);
        app.openReplay(doc.id, how);
      },
      onClose: () => cleanup(true),
    });
  }

  function stopTimers() {
    sounds.close(2.5);
    if (together) together.close();
    if (onStage) onStage.end();
    cancelAnimationFrame(raf);
    clearInterval(hudTimer);
    clearInterval(chartTimer);
    portions.destroy();
    if (towns) towns.destroy();
    if (places) places.destroy();
    if (parts && !partsOver) {
      partsOver = true;
      parts.close();
      void state.save();
    }
    voice.destroy();
    fuel.destroy();
    coach.destroy();
    phone.destroy();
    air.destroy();
    noTv();
  }

  function cleanup(exit) {
    ended = true;
    if (started && !kept) journal.end(); // (not wanted)
    else if (resume && !started) lookAgain();
    group.rest(false);
    group.soon(8000);
    session.stop();
    stopTimers();
    void screensHome();
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('pagehide', onClosed);
    music.removeEventListener('change', drawMusic);
    music.removeEventListener('error', onMusicError);
    music.removeEventListener('empty', onMusicEmpty);
    if (music.playing || music.current) music.stop(2);
    clearTimeout(volSave);
    state.save();
    stopPerf();
    api.power.keepAwake(false);
    // (the next screen first, then what the 3D held)
    root.innerHTML = '';
    if (exit) onExit && onExit();
    if (world) rest(world, path).then(notFirst);
    else notFirst(); // (no 3D any more)
  }

  return { cleanup, session, get world() { return world; } };
}

function zoomProfile(path, s) {
  const n = 80, len = 2000;
  const S = new Float64Array(n), E = new Float64Array(n), G = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = s + (len * i) / (n - 1);
    S[i] = (len * i) / (n - 1);
    const vv = path.infinite ? v : Math.min(v, path.total);
    E[i] = path.elevationAt(vv);
    G[i] = path.gradeAt(vv);
  }
  return { s: S, e: E, g: G, length: len };
}
