// Ride screen: 3D world + live HUD + workout panel + end-of-ride summary.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state, riderLook } from '../state.js';
import { RidePath } from '../route/ridepath.js';
import { RideSession, rideMeta } from '../ride/session.js';
import { RiderMotion } from '../ride/motion.js';
import { CAMERA_MODES, animCadence, worldsGone } from '../world/world.js';
import { createWorld, goFirst } from './world3d.js';
import { preloadTrees } from '../world/trees3d.js';
import { preloadGround } from '../world/ground.js';
import { zoneColor } from '../workout/workout.js';
import { esc, toast, confirmDialog } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtTime, fmtNum, fmtKm } from '../ui/format.js';
import { drawProfile, drawMinimap, drawWorkout, gradeColor, fitCanvas } from '../ui/charts.js';
import { showRideDetails } from './ridedetail.js';
import { loadRideMetas, newRecords } from '../stats/records.js';
import { powerCurve } from '../stats/power.js';
import { getMusic } from '../audio/player.js';
import { loadGeoData } from '../world/geodata.js';
import { computeSections, sectionFacts, catLabel, placeFinder, KIND_LABEL } from '../route/sections.js';
import { attachProfileHover } from '../ui/profilehover.js';
import { resistanceGauge, paintResistance } from '../ui/resistance.js';
import { boxHolds, boxOf, segmentLine } from '../stats/segments.js';
import { listSegments, updateEfforts } from '../stats/segmentlib.js';
import { SegmentWatch, recordOf, segmentCategory, segmentKind, segmentsOnPath } from '../ride/segmentwatch.js';
import { perf } from '../perf/perf.js';
import { fpsMeter } from '../ui/fps.js';
import { startPerf, stopPerf } from '../perf/session.js';
import { loadingScreen } from '../ui/loading.js';

export async function openRide(root, { routeDoc, route, pathOpts, workout, erg }, onExit) {
  perf.screen('sortie');
  const S = state.settings;
  const devices = app.devices;
  const path = new RidePath(route, pathOpts);
  root.innerHTML = `
  <div class="ride-screen">
    <div class="world-box" id="worldBox"></div>
    <div class="hud">
      <div class="glass hud-route">
        <div class="hud-route-name">${esc(routeDoc.name)}</div>
        <div class="muted small">${esc(path.describe())}</div>
        <div class="progress"><div class="bar" id="hProg"></div></div>
        <div class="small" id="hProgTxt"></div>
        <div class="hud-sec" id="hSec" hidden><span class="sec-ico" id="hSecIco"></span><div class="sec-txt"><b id="hSecName"></b><span id="hSecNext"></span></div></div>
        <div class="hud-sec hud-seg" id="hSeg" hidden><span class="sec-ico">${icon('trophy', 20)}</span><div class="sec-txt"><b id="hSegName"></b><span id="hSegNow"></span></div></div>
      </div>
      <div class="sec-ann" id="secAnn"></div>
      <div class="seg-ann" id="segAnn"></div>
      <div class="glass hud-power">
        <div class="hp-main"><span id="hPower">0</span><small>W</small></div>
        <div class="hp-sub"><span id="hWkg">0,0</span> W/kg · <span id="hP3">3 s</span></div>
        <div class="hp-target" id="hTarget"></div>
      </div>
      <canvas class="glass hud-map" id="hMap"></canvas>
      <div class="glass hud-fps" id="hFps" title="Images par seconde — F pour masquer ou afficher" hidden><b id="fpsN">--</b><small>FPS</small><em id="fpsJerk"></em></div>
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
          <label class="check"><input type="checkbox" id="wErg"> ERG</label>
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
        <button class="ctrl" id="cFull" title="Plein écran (F11)">${icon('expand', 20)}</button>
        <button class="ctrl danger" id="cEnd" title="Terminer (Échap)">${icon('flag', 20)} Terminer</button>
      </div>
      <div class="center-msg" id="centerMsg"></div>
      <div class="fade" id="fade"></div>
    </div>
  </div>`;
  const $ = (s) => root.querySelector(s);

  // Everything is ready before the start: nothing left to prepare on the road.
  const load = loadingScreen(root.querySelector('.ride-screen'), routeDoc.name);
  const notFirst = goFirst();
  const leave = () => {
    notFirst();
    load.close();
    root.innerHTML = '';
    onExit && onExit();
  };
  await worldsGone();
  // real relief / satellite imagery, when downloaded for this route
  const geo = await loadGeoData(route, { settings: S, onProgress: (a, b) => load.show((0.12 * a) / b, 'Chargement du relief et des photos') });
  load.show(0.12, 'Chargement des images');
  await Promise.all([preloadTrees(), preloadGround(S.graphics.quality)]);
  if (load.stopped) return leave();
  load.show(0.15, 'Tracé de la route');
  await load.painted();
  let world = null, ready = false, missed = false; // (ready: the 3D can be drawn)
  const make = async (camera, report, stopped) => {
    world = createWorld($('#worldBox'), path, { quality: S.graphics.quality, cameraMode: camera, colors: riderLook(S), geo, wait: true }, leave);
    if (!world) return;
    world.onLost = again;
    await world.prepare(report, stopped, app.version);
  };
  await make(S.graphics.camera, load.part(0.18, 1), () => load.stopped);
  if (!world) return load.close();
  if (load.stopped) {
    world.release();
    return leave();
  }
  load.close();
  $('#cCam').value = S.graphics.camera;
  const session = new RideSession({ path, devices, settings: S, workout, erg, routeDoc });
  const measure = () => startPerf('sortie', world, { longueur: path.cycleLength, boucle: path.infinite || path.laps > 1, session });
  measure();
  const ftp = S.profile.ftp;
  const prof = path.profile(800);
  // automatic sections of one cycle of the ride (climbs, descents, flats)
  const finder = placeFinder(routeDoc.places && routeDoc.places.list);
  const sections = computeSections((s) => path.elevationAt(s), path.cycleLength, {
    placeAt: finder ? (s, kind) => finder(path.locate(Math.min(s, path.cycleLength - 0.1)).d, kind) : null,
  });
  let secIdx = -1;
  let annTimer = 0;
  // the same sections on every lap of the profile
  const profSections = [];
  for (let k = 0; sections.length && k * path.cycleLength < path.displayLength - 1; k++) {
    for (const q of sections) profSections.push({ start: q.start + k * path.cycleLength, end: q.end + k * path.cycleLength, name: q.name });
  }
  attachProfileHover($('#hProfile'), () => ({ prof, sections: profSections }));
  attachProfileHover($('#hZoom'), () => ({ prof: zoomProfile(path, session.s), offset: session.s }));
  let started = false;
  let ended = false;
  let raf = 0;
  let lastFrame = performance.now();
  let autosaveAt = performance.now() + 60000;
  const rideId = 'r' + Date.now().toString(36);
  api.power.keepAwake(true);

  const msg = (html, ms = 0) => {
    const el = $('#centerMsg');
    el.innerHTML = html;
    el.classList.toggle('show', !!html);
    if (ms) setTimeout(() => el.innerHTML === html && el.classList.remove('show'), ms);
  };
  msg(`<div class="big-msg">Pédalez pour démarrer</div><div class="muted">ou appuyez sur Espace</div>`);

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
    msg('<div class="big-msg">Arrivée ! 🏁</div>', 2500);
    setTimeout(() => finish(), 1800);
  });
  session.addEventListener('pause', (e) => {
    $('#cPause').innerHTML = icon(e.detail ? 'play' : 'pause', 20);
    if (e.detail) msg('<div class="big-msg">Pause</div><div class="muted">Espace pour reprendre</div>');
    else msg('');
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
    if (started) return;
    started = true;
    session.start();
    msg('<div class="big-msg">C’est parti !</div>', 1500);
    if (S.music.enabled) music.start();
  };

  // ------------------------------------------------------------ music ---
  const music = getMusic();
  let musicHeldByPause = false; // paused because the ride is paused
  let volSave = 0;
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
    world.setCameraMode(e.target.value);
    e.target.blur();
  };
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
      const i = CAMERA_MODES.findIndex((c) => c.id === world.cameraMode);
      const next = CAMERA_MODES[(i + 1) % CAMERA_MODES.length].id;
      world.setCameraMode(next);
      $('#cCam').value = next;
    } else if (k === '+' || k === '=') setDiff(session.difficulty + 10);
    else if (k === '-') setDiff(session.difficulty - 10);
    else if ((k === 'n' || k === 'N') && session.workout) skipStep();
    else if ((k === 'e' || k === 'E') && session.workout && devices.canControl) {
      session.setErg(!session.erg);
      $('#wErg').checked = session.erg;
    } else if (k === 'm' || k === 'M') musicToggle();
    else if (k === 'l' || k === 'L') music.next();
    else if (k === 'k' || k === 'K') music.prev();
    else if (k === 'p' || k === 'P') musicVolume(S.music.volume + 5);
    else if (k === 'o' || k === 'O') musicVolume(S.music.volume - 5);
    else if (k === 'f' || k === 'F') {
      S.graphics.fps = S.graphics.fps === false;
      state.save();
    } else if (k === 'Escape') askEnd();
  };
  window.addEventListener('keydown', onKey);

  // ------------------------------------------------------------ loops ---
  const motion = new RiderMotion(session.s);
  // t: time of this picture; the ride itself advances in its own steps
  const fps = fpsMeter($('#hFps'), $('#fpsN'), $('#fpsJerk'), () => S.graphics.fps !== false);
  const frame = (t) => {
    raf = requestAnimationFrame(frame);
    fps(t);
    perf.frame(session.s, session.elapsed, !started || ended || session.paused || session.finished);
    const dt = Math.max(0, t - lastFrame) / 1000;
    lastFrame = t;
    const s = motion.update(dt, session.positionAt(t), session.paused || session.finished ? 0 : session.speed);
    if (!ready) return;
    world.setState(s, session.speed, session.paused ? 0 : animCadence(session.cadence, session.power), session.power);
    world.update(dt);
    perf.draw();
    world.render();
    perf.drawEnd();
    perf.frameEnd();
  };
  ready = true;
  raf = requestAnimationFrame(frame);

  // The graphics card lost everything (its driver restarted, for instance): the
  // 3D is built again, and the ride goes on meanwhile.
  async function again() {
    if (ended) return;
    if (!ready) {
      missed = true;
      return;
    }
    ready = missed = false;
    const camera = world.cameraMode, say = (k) => msg(`<div class="big-msg">La 3D redémarre… ${Math.round(k * 100)} %</div><div class="muted">La sortie continue pendant ce temps.</div>`);
    stopPerf();
    say(0);
    world.release();
    await worldsGone();
    await preloadGround(S.graphics.quality);
    if (ended) return;
    await make(camera, say, () => ended);
    if (!world || ended) return;
    msg('');
    ready = true;
    measure();
    if (missed) again();
  }
  if (missed) again();

  const hudTimer = setInterval(() => {
    if (!started && devices.getPower() > 25) start();
    perf.begin('chiffres');
    const p3 = Math.round(session.power3s);
    // music follows the effort: ~40 % FTP = calm, ~120 % FTP = full energy
    music.setEnergy(session.paused || !started ? 0.15 : (p3 / Math.max(ftp, 50) - 0.4) / 0.8);
    $('#hPower').textContent = p3;
    $('#hPower').style.color = zoneColor(p3, ftp);
    $('#hWkg').textContent = fmtNum(p3 / S.profile.weightKg, 1);
    $('#hP3').textContent = `${Math.round(session.power)} W inst.`;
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
    const loc = path.locate(session.s);
    if (path.infinite) {
      const sc = session.s % path.cycleLength;
      $('#hProg').style.width = (sc / path.cycleLength) * 100 + '%';
      $('#hProgTxt').textContent = `Tour ${loc.lap} · ${fmtKm(sc)} / ${fmtKm(path.cycleLength)}`;
    } else {
      $('#hProg').style.width = (session.s / path.total) * 100 + '%';
      $('#hProgTxt').textContent = `${fmtKm(session.s)} / ${fmtKm(path.total)} · reste ${fmtKm(path.total - session.s)}${path.laps > 1 ? ` · Tour ${loc.lap}/${path.laps}` : ''}`;
    }
    if (devices.simulator) $('#cSimV').textContent = `Sim. ${devices.simulator.mode === 'erg' ? 'ERG' : devices.simulator.manualPower + ' W'}`;
    perf.begin('segments');
    updateSections();
    updateSegment();
    perf.end('segments');
    // workout
    const w = session.workout;
    if (w) {
      const cur = w.current;
      const tgt = session.target;
      $('#wStep').textContent = w.done ? 'Séance terminée' : cur ? cur.label : '';
      $('#wNext').textContent = w.next ? `Ensuite : ${w.next.label} (${fmtTime(w.next.duration)})` : '';
      $('#wTarget').textContent = tgt != null ? tgt : cur && cur.from == null ? 'Libre' : '--';
      $('#wTarget').style.color = tgt != null ? zoneColor(tgt, ftp) : '#fff';
      $('#wRemain').textContent = fmtTime(w.stepRemaining);
      $('#wBar').style.width = cur ? ((w.t - cur.start) / cur.duration) * 100 + '%' : '100%';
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
    if (performance.now() > autosaveAt && started) {
      autosaveAt = performance.now() + 60000;
      perf.begin('sauvegarde');
      saveRide(true);
      perf.end('sauvegarde');
    }
  }, 100);

  // ---------------------------------------------------------- sections ---
  // Announce each new section; the mini banner shows what is left of the
  // current one and what comes next.
  const SEC_ICON = { climb: 'mountain', descent: 'down', flat: 'flat', up: 'up', down: 'down', rolling: 'wave' };
  function secIcon(kind) {
    return `<span class="sec-k k-${kind}">${kind === 'climb' ? '▲' : kind === 'descent' ? '▼' : kind === 'up' ? '◢' : kind === 'down' ? '◣' : kind === 'rolling' ? '∿' : '▬'}</span>`;
  }
  function announce(q) {
    const el = $('#secAnn');
    if ($('#segAnn').classList.contains('show')) return; // one banner at a time
    const cat = catLabel(q.cat);
    el.innerHTML = `<div class="sa-top">${secIcon(q.kind)} Section ${q.i + 1} / ${sections.length}${cat ? ` · <b class="sa-cat">${cat}</b>` : ''}</div>
      <div class="sa-name">${esc(q.name)}</div>
      <div class="sa-facts">${esc(sectionFacts(q, fmtNum))}</div>`;
    el.className = 'sec-ann show k-' + q.kind;
    clearTimeout(annTimer);
    annTimer = setTimeout(() => el.classList.remove('show'), 6500);
  }
  // test hook: show the announcement of the current section again
  window.__cycloAnnounce = () => secIdx >= 0 && announce(sections[secIdx]);
  function updateSections() {
    if (!sections.length) return;
    const sc = path.infinite || path.laps > 1 ? session.s % path.cycleLength : Math.min(session.s, path.cycleLength - 0.01);
    let k = sections.findIndex((q) => sc >= q.start && sc < q.end);
    if (k < 0) k = sections.length - 1;
    const q = sections[k];
    if (k !== secIdx) {
      const first = secIdx < 0;
      secIdx = k;
      $('#hSec').hidden = false;
      $('#hSecIco').innerHTML = secIcon(q.kind);
      $('#hSecName').textContent = q.name;
      if (started && !(first && session.s < 5)) announce(q);
      else if (first) setTimeout(() => started && secIdx === k && announce(q), 1600);
    }
    const left = q.end - sc;
    const dist = (m) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : fmtKm(m, 1));
    const nxt = sections[k + 1] || (path.infinite || path.laps > 1 ? sections[0] : null);
    $('#hSecNext').innerHTML = nxt
      ? `<em>encore ${dist(left)}</em> · puis ${esc(KIND_LABEL[nxt.kind].toLowerCase())}${nxt.kind === 'climb' || nxt.kind === 'descent' ? ` de ${fmtNum(nxt.length / 1000, 1)} km à ${fmtNum(Math.abs(nxt.avg), 1)} %` : ''}`
      : `<em>encore ${dist(left)}</em> · arrivée`;
  }

  // ------------------------------------------------------ own segments ---
  // The rider's segments on this road: announced in the middle of the screen
  // with the record to beat, followed on the left, summed up at their end.
  let watch = null;
  let segTimer = 0;
  const seen = { s: 0, t: 0 }; // what the watch already knows of the ride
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
  session.addEventListener('tick', () => {
    if (!watch) return;
    perf.begin('segments');
    const events = watch.step(seen.s, seen.t, session.s, session.elapsed, session.power);
    seen.s = session.s;
    seen.t = session.elapsed;
    for (const e of events) (e.type === 'in' ? segmentIn : segmentOut)(e);
    perf.end('segments');
  });
  function showSegment(kind, html, ms, wait = 0) {
    const el = $('#segAnn');
    clearTimeout(segTimer);
    segTimer = setTimeout(() => {
      $('#secAnn').classList.remove('show');
      el.innerHTML = html;
      el.className = 'seg-ann show k-' + kind;
      segTimer = setTimeout(() => el.classList.remove('show'), ms);
    }, wait);
  }
  const segTop = (seg, kind) => {
    const cat = catLabel(segmentCategory(seg));
    return `<div class="sa-top">${secIcon(kind)} Segment · ${KIND_LABEL[kind]}${cat ? ` · <b class="sa-cat">${cat}</b>` : ''}</div><div class="sb-name">${esc(seg.name)}</div>`;
  };
  function segmentIn({ place: { seg } }) {
    const kind = segmentKind(seg), rec = recordOf(seg);
    const best = rec && (rec.power || rec.time);
    const same = rec && best === rec.time;
    showSegment(
      kind,
      `${segTop(seg, kind)}
      <div class="sb-facts"><span><b>${fmtNum(seg.avg, 1)}</b> %</span><span><b>${km(seg.length)}</b> km</span>${seg.gain >= 5 ? `<span>D+ <b>${fmtNum(seg.gain)}</b> m</span>` : ''}</div>
      <div class="sb-rec">${icon('trophy', 18)} ${rec ? `Record : ${best.wkg != null ? facts(best) : `${fmtNum(best.w)} W · ${fmtNum(best.kmh, 1)} km/h`}${same ? ` · <b>${fmtTime(best.sec)}</b>` : `<br>Meilleur temps : <b>${fmtTime(rec.time.sec)}</b>`}` : 'Pas encore de record : à vous de l’établir !'}</div>`,
      9000,
      session.elapsed < 1.5 ? 1700 : 0, // after « C'est parti ! »
    );
  }
  function segmentOut({ place: { seg }, sec, w }) {
    const kind = segmentKind(seg), rec = recordOf(seg);
    const e = { ride: rideId, sec, w, wkg: w / S.profile.weightKg, kmh: (seg.length / sec) * 3.6 };
    const news = [];
    if (!rec) news.push('Premier passage : c’est votre record à battre');
    else {
      const dT = sec - rec.time.sec, dW = rec.power ? e.wkg - rec.power.wkg : null;
      const t = Math.abs(dT) < 60 ? `${fmtNum(Math.abs(dT), 1)} s` : fmtTime(Math.abs(dT));
      if (dW != null && dW >= 0.005) news.push(`Nouveau record : +${fmtNum(dW, 2)} W/kg`);
      if (dT <= -0.1) news.push(`Meilleur temps battu de ${t}`);
      if (!news.length) news.push(`À ${t} de votre meilleur temps${dW != null ? ` et ${fmtNum(Math.max(0, -dW), 2)} W/kg du record` : ''}`);
    }
    const won = !rec || news[0].startsWith('Nouveau') || news[0].startsWith('Meilleur');
    showSegment(kind, `${segTop(seg, kind)}
      <div class="sb-facts"><span><b>${fmtTime(sec)}</b></span></div>
      <div class="sb-sum">${facts(e)}</div>
      <div class="sb-rec${won ? ' won' : ''}">${icon('trophy', 18)} ${news.join('<br>')}</div>`, 10000);
    (seg.efforts = seg.efforts || []).push(e); // to beat on the next lap
  }
  function updateSegment() {
    const o = watch && watch.current;
    const turned = $('#hSeg').hidden !== !o;
    $('#hSeg').hidden = !o;
    if (o) {
      const { seg, s0, s1 } = o.place;
      const left = Math.max(0, s1 - s0 - (session.s - o.from));
      const rec = recordOf(seg);
      $('#hSegName').textContent = seg.name;
      $('#hSegNow').innerHTML = `<em>${fmtTime(o.sec)}</em> · encore ${left < 1000 ? `${Math.round(left / 10) * 10} m` : fmtKm(left, 1)}${o.sec > 5 ? ` · <em>${fmtNum(o.joules / o.sec / S.profile.weightKg, 2)}</em> W/kg` : ''}${rec && rec.power ? ` (record ${fmtNum(rec.power.wkg, 2)})` : ''}`;
    }
    if (!turned) return;
    // the box above grew or shrank: the tiles below it make room
    const col = $('.hud-col.left'), box = $('.hud-route');
    col.style.top = '';
    if (o) col.style.top = Math.max(col.offsetTop, box.offsetTop + box.offsetHeight + 10) + 'px';
  }

  // Resistance status under the gradient: ✓ only when the trainer confirmed it.
  let warnedControl = false;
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
    el.className = 'muted small trainer-state ' + cls;
    el.title = ci.message || '';
    // (no gauge when nothing can brake: the warning above says why)
    $('#hRes').hidden = ci.type !== 'sim' && ci.state === 'none';
    paintResistance($('#hRes'), session.trainerGrade, {
      name: devices.simulator ? '' : devices.slots.trainer.name,
      kg: S.profile.weightKg + S.profile.bikeKg,
      crr: S.sim.crr,
      erg: session.erg && session.target != null ? session.target : null,
    });
    if (!warnedControl && started && session.elapsed > 10 && ci.type !== 'sim' && ci.state !== 'ok') {
      warnedControl = true;
      toast(`Résistance du home trainer ${ci.text}. ${ci.message || ''} Détails dans « Appareils ».`, 'warn', 15000);
    }
  }

  const actual = [];
  const chartTimer = setInterval(() => {
    perf.begin('cartes');
    let { w, h } = fitCanvas($('#hProfile'));
    let ctx = $('#hProfile').getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const sProf = path.infinite ? session.s % path.cycleLength : session.s;
    drawProfile(ctx, 0, 0, w, h, prof, sProf, { labels: true, sections: profSections });
    ({ w, h } = fitCanvas($('#hZoom')));
    ctx = $('#hZoom').getContext('2d');
    ctx.clearRect(0, 0, w, h);
    drawProfile(ctx, 0, 0, w, h, zoomProfile(path, session.s), 0, { minRange: 20 });
    ({ w, h } = fitCanvas($('#hMap')));
    ctx = $('#hMap').getContext('2d');
    ctx.clearRect(0, 0, w, h);
    drawMinimap(ctx, 0, 0, w, h, route, path.locate(session.s).d, { range: [path.start, path.end] });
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

  let savedDoc = null;
  async function saveRide(partial = false) {
    const doc = session.toRideDoc();
    doc.id = rideId;
    if (session.prs) doc.prs = session.prs;
    if (partial) doc.name += ' (en cours)';
    try {
      await api.rides.save(doc, rideMeta(doc));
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
    // the 3D stops here: its last picture stays behind the summary
    stopTimers();
    if (ready) world.still();
    world.release().then(notFirst);
    // personal records beaten during this ride (compared with every other ride)
    let prs = [];
    try {
      const others = (await loadRideMetas()).filter((m) => m.id !== rideId);
      prs = newRecords(powerCurve(session.samples.power).curve, others);
    } catch (e) {
      console.warn(e);
    }
    session.prs = prs;
    // ramp test stopped with "Terminer": compute the result from what was done
    if (session.workout?.isRamp && !session.rampResult) session.endRamp('end');
    savedDoc = await saveRide(false);
    if (session.rampResult) await offerFtp(session.rampResult);
    api.rides.saveFit && api.rides.saveFit(savedDoc.id, (await import('../io/fit.js')).encodeFit(savedDoc)).catch(() => {});
    showSummary(savedDoc);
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
      onReplay: () => {
        cleanup(false);
        app.openReplay(doc.id);
      },
      onClose: () => cleanup(true),
    });
  }

  function stopTimers() {
    cancelAnimationFrame(raf);
    clearInterval(hudTimer);
    clearInterval(chartTimer);
    clearTimeout(segTimer);
    clearTimeout(annTimer);
    delete window.__cycloAnnounce;
  }

  function cleanup(exit) {
    ended = true;
    session.stop();
    stopTimers();
    window.removeEventListener('keydown', onKey);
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
    world.release().then(notFirst);
  }

  return { cleanup, session, world };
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
