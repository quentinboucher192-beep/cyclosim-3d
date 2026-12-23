// Replay of a recorded ride in 3D with the data overlay, and MP4 export.
import { api } from '../api.js';
import { state, OVERLAY_FIELDS, riderLook } from '../state.js';
import { Route } from '../route/route.js';
import { RidePath } from '../route/ridepath.js';
import { CAMERA_MODES, animCadence, worldsGone } from '../world/world.js';
import { createWorld, goFirst, lost as fell, cardGone } from './world3d.js';
import { qualityNow, NONE } from '../world/losses.js';
import { preloadTrees } from '../world/trees3d.js';
import { preloadGround } from '../world/ground.js';
import { preloadRider } from '../world/rider.js';
import { forgetPhotos } from '../world/photomats.js';
import { loadGeoData } from '../world/geodata.js';
import { drawOverlay } from '../ui/overlay.js';
import { zoneColor } from '../workout/workout.js';
import { RESOLUTIONS, bitrateOf } from '../export/video.js';
import { makeFilm, longFor, weight as megabytes } from '../export/make.js';
import { esc, toast, modal } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtTime, fmtDate, fmtNum, parseTime, fmtKg } from '../ui/format.js';
import { fitCanvas } from '../ui/charts.js';
import { openCorrectRide, updatedRelief } from './correctride.js';
import { openReliefDownload } from './reliefui.js';
import { showHoverTip, hideProfileHover, gradeTxt } from '../ui/profilehover.js';
import { perf } from '../perf/perf.js';
import { startPerf, stopPerf } from '../perf/session.js';
import { loadingScreen } from '../ui/loading.js';
import { qualityBadge } from '../ui/quality.js';

// How far the rider has gone, for the eye. The recorder keeps the distance once a
// second, at whole seconds and to the nearest 10 cm: followed to the letter, the
// landscape goes by in little pulls, one a second. The speed is much finer: it
// gives the movement, and the distances, put together over some seconds, keep
// it where it was. (null: no speed to go by)
export function smoothWay({ t, dist, speed }, n) {
  if (n < 4 || !speed) return null;
  const run = new Float64Array(n), gap = new Float64Array(n), at = new Float64Array(n), pace = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (!(speed[i] >= 0) || !(dist[i] >= 0)) return null;
    if (i) run[i] = run[i - 1] + ((speed[i] + speed[i - 1]) / 2) * (t[i] - t[i - 1]);
    gap[i] = dist[i] - run[i];
    if (i && Math.abs(gap[i] - gap[i - 1]) > 12) return null; // (it was put elsewhere)
  }
  for (let i = 0; i < n; i++) {
    let s = 0, w = 0;
    for (let j = Math.max(0, i - 8); j <= Math.min(n - 1, i + 8); j++) {
      const k = Math.exp(-((t[j] - t[i]) ** 2) / 18);
      s += gap[j] * k;
      w += k;
    }
    at[i] = run[i] + s / w;
    if (i && (at[i] < at[i - 1] || (!speed[i] && !speed[i - 1]))) at[i] = at[i - 1]; // (never backwards, still when stopped)
  }
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), gone = t[b] > t[a] ? (at[b] - at[a] - run[b] + run[a]) / (t[b] - t[a]) : 0;
    // (no more than three times what the seconds around it go through: the curve
    // never turns back)
    pace[i] = Math.max(0, speed[i] + gone);
    for (const [p, q] of [[a, i], [i, b]]) if (t[q] > t[p]) pace[i] = Math.min(pace[i], (3 * (at[q] - at[p])) / (t[q] - t[p]));
  }
  // (a curve that leaves each second at the speed it came with)
  return (i, j, f, span) => {
    const g = 1 - f;
    return at[i] * g * g * (1 + 2 * f) + at[j] * f * f * (3 - 2 * f) + span * f * g * (pace[i] * g - pace[j] * f);
  };
}

export class Replay {
  constructor(doc) {
    this.doc = doc;
    const S = (this.S = doc.samples);
    this.n = S.t.length;
    this.duration = this.n ? S.t[this.n - 1] : 0;
    this.asc = new Float64Array(this.n);
    for (let i = 1; i < this.n; i++) {
      const dz = S.alt[i] - S.alt[i - 1];
      this.asc[i] = this.asc[i - 1] + (dz > 0 && dz < 30 ? dz : 0);
    }
    this.way = smoothWay(S, this.n);
  }

  stateAt(t) {
    const S = this.S;
    const n = this.n;
    if (!n) return { t: 0, s: 0, speed: 0, power: 0 };
    t = Math.max(0, Math.min(this.duration, t));
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (S.t[mid] <= t) lo = mid;
      else hi = mid;
    }
    const span = S.t[hi] - S.t[lo];
    const f = span > 0 ? Math.max(0, Math.min(1, (t - S.t[lo]) / span)) : 0;
    const L = (arr) => (arr[lo] == null || arr[hi] == null ? arr[lo] ?? arr[hi] : arr[lo] + (arr[hi] - arr[lo]) * f);
    // 3-second power for a steadier display
    let ps = 0, pn = 0;
    for (let i = Math.max(0, lo - 2); i <= lo; i++) {
      ps += S.power[i];
      pn++;
    }
    return {
      t,
      s: this.way ? this.way(lo, hi, f, span) : L(S.dist),
      speed: L(S.speed),
      power: pn ? ps / pn : S.power[lo],
      cadence: L(S.cad),
      hr: L(S.hr),
      grade: L(S.grade),
      alt: L(S.alt),
      ascent: this.asc[lo] + (this.asc[hi] - this.asc[lo]) * f,
      target: S.target ? S.target[lo] : null,
    };
  }
}

export async function openReplay(root, rideId, onExit, opts = {}) {
  perf.screen('replay');
  const doc = await api.rides.get(rideId);
  if (!doc) {
    toast('Sortie introuvable', 'error');
    onExit && onExit();
    return;
  }
  const S = state.settings;
  const ov = S.overlay;
  const vs = S.video;
  const po = doc.pathOpts || {};
  // (each 3D world has its own: it leads the route round the roundabouts)
  const newPath = () => new RidePath(new Route({ id: doc.routeId, name: doc.route.name, points: doc.route.points }), { ...po, laps: po.laps === 'inf' ? Infinity : po.laps });
  const path = newPath(), route = path.route;
  const replay = new Replay(doc);
  const prof = path.profile(800);
  const weight = doc.profile?.weightKg || S.profile.weightKg;
  const ftp = doc.profile?.ftp || S.profile.ftp;
  let t = 0, playing = false, speed = 4, inT = 0, outT = replay.duration;

  root.innerHTML = `
  <div class="replay-screen">
    <div class="replay-main">
      <div class="stage-area" id="stageArea"><div class="stage" id="stage"><div class="world-box" id="rWorld"></div><canvas class="overlay-canvas" id="rOverlay"></canvas></div></div>
      <div class="replay-bar glass">
        <button class="ctrl" id="rPlay">${icon('play', 20)}</button>
        <span class="mono" id="rTime">0:00 / 0:00</span>
        <select class="ctrl-select" id="rSpeed">${[1, 2, 4, 8, 16, 32, 64].map((x) => `<option value="${x}" ${x === speed ? 'selected' : ''}>×${x}</option>`).join('')}</select>
        <select class="ctrl-select" id="rCam">${CAMERA_MODES.map((c) => `<option value="${c.id}">${c.label}</option>`).join('')}</select>
        <button class="q-badge" id="rQ" hidden></button>
        <canvas id="rTimeline" class="timeline"></canvas>
        <button class="ctrl" id="rBack">Retour</button>
      </div>
    </div>
    <aside class="replay-panel">
      <h3>${esc(doc.name)}</h3>
      <div class="muted small">${fmtDate(doc.startedAt)} · ${fmtNum(doc.summary.distance / 1000, 1)} km · ${fmtTime(doc.summary.duration)} · ${fmtKg(doc.profile?.weightKg)}</div>
      ${doc.corrected ? `<div class="fix-note small">Recalculée avec ${fmtKg(doc.corrected.weightKg)}${doc.corrected.relief ? ' et le nouveau relief' : ''}</div>` : ''}
      <button class="btn sm" id="rFix" title="Recalculer la sortie (et donc la vidéo) avec le bon poids ou le relief mis à jour du parcours">${icon('edit', 14)} Corriger poids / relief</button>
      <div class="rp-relief" id="rRelief" hidden></div>
      <h4>Données affichées sur la vidéo</h4>
      <div class="checks">${OVERLAY_FIELDS.map((f) => `<label class="check"><input type="checkbox" data-f="${f.id}" ${ov.fields[f.id] ? 'checked' : ''}> ${f.label}</label>`).join('')}
        <label class="check"><input type="checkbox" data-o="profile" ${ov.profile ? 'checked' : ''}> Profil d’altitude</label>
        <label class="check"><input type="checkbox" data-o="minimap" ${ov.minimap ? 'checked' : ''}> Mini-carte</label>
        <label class="check"><input type="checkbox" data-o="title" ${ov.title ? 'checked' : ''}> Titre et date</label>
      </div>
      <div class="form two">
        <label>Disposition<select class="input" id="oLayout"><option value="bottom">Bandeau en bas</option><option value="left">Colonne à gauche</option></select></label>
        <label>Taille du texte<select class="input" id="oScale">${[80, 90, 100, 115, 130].map((x) => `<option value="${x}">${x} %</option>`).join('')}</select></label>
      </div>
      <h4>Exporter en MP4</h4>
      <div class="form two">
        <label style="grid-column:1/-1">Qualité<select class="input" id="vQual" title="La vidéo est toujours redessinée avec tous les détails du paysage, même si vous roulez en qualité basse ou moyenne."><option value="best">Excellente (plus long)</option><option value="quick">Rapide</option></select></label>
        <label>Résolution<select class="input" id="vRes"><option value="720">HD 720p</option><option value="1080">Full HD 1080p</option><option value="1440">2K 1440p</option><option value="2160">4K 2160p</option><option value="vertical">Vertical 1080×1920 (Stories)</option></select></label>
        <label>Images/s<select class="input" id="vFps"><option value="30">30</option><option value="60">60</option></select></label>
        <label style="grid-column:1/-1">Accéléré<select class="input" id="vSpeed">${[1, 2, 4, 5, 10, 15, 20, 30, 60, 120].map((x) => `<option value="${x}">×${x}${x === 1 ? ' (temps réel)' : ''}</option>`).join('')}</select></label>
        <label>Début<input class="input" id="vIn" value="0:00"></label>
        <label>Fin<input class="input" id="vOut" value="${fmtTime(replay.duration)}"></label>
      </div>
      <div class="row gap"><button class="btn sm" id="setIn">Début = position</button><button class="btn sm" id="setOut">Fin = position</button></div>
      <div class="muted small" id="vInfo"></div>
      <button class="btn primary big" id="vExport" style="width:100%;margin-top:12px">${icon('film', 18)} Exporter la vidéo MP4</button>
    </aside>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const load = loadingScreen(root.querySelector('.replay-screen'), doc.name);
  let notFirst = goFirst();
  const leave = () => {
    notFirst();
    load.close();
    root.innerHTML = '';
    onExit && onExit();
  };
  await worldsGone();
  const geo = await loadGeoData(route, { settings: S, onProgress: (a, b) => load.show((0.12 * a) / b, 'Chargement du relief et des photos') });
  load.show(0.12, 'Chargement des images');
  await Promise.all([preloadTrees(), preloadGround(qualityNow(S.graphics.quality), route), preloadRider(qualityNow(S.graphics.quality))]);
  if (load.stopped) return leave();
  load.show(0.15, 'Tracé de la route');
  await load.painted();
  let world = await createWorld($('#rWorld'), path, { quality: S.graphics.quality, cameraMode: 'chase', colors: riderLook(S), geo, wait: true }, leave, load.part(0.15, 0.18), () => load.stopped);
  if (!world) return load.close();
  // The graphics card lost everything (its driver restarted, for instance): the
  // replay opens once more. (A film being made has a world of its own.)
  let lost = false, stopExport = null, reopen = null;
  const onLost = () => {
    lost = true;
    if (!stopExport && reopen) reopen(true);
  };
  world.onLost = onLost;
  if (world.lost) lost = true; // (already)
  if (!load.stopped) await world.prepare(load.part(0.18, 1), () => load.stopped);
  if (load.stopped) {
    world.release();
    return leave();
  }
  load.close();
  const watch = () => startPerf('replay', world, { longueur: path.cycleLength, boucle: path.infinite || path.laps > 1 });
  watch();
  $('#rCam').value = 'chase';
  const overlayCanvas = $('#rOverlay');
  // the preview keeps the aspect ratio of the exported video (what you see is what you get)
  const layoutStage = () => {
    const [vw, vh] = RESOLUTIONS[$('#vRes').value] || [16, 9];
    const area = $('#stageArea');
    const sc = Math.min(area.clientWidth / vw, area.clientHeight / vh);
    $('#stage').style.width = Math.floor(vw * sc) + 'px';
    $('#stage').style.height = Math.floor(vh * sc) + 'px';
  };
  const stageRO = new ResizeObserver(layoutStage);
  stageRO.observe($('#stageArea'));
  $('#oLayout').value = ov.layout;
  $('#oScale').value = String(ov.scale);
  $('#vRes').value = vs.resolution;
  $('#vFps').value = String(vs.fps);
  $('#vSpeed').value = String(vs.speed);
  $('#vQual').value = vs.look === 'quick' ? 'quick' : 'best';

  const overlayOpts = () => ({ fields: ov.fields, layout: ov.layout, profile: ov.profile, minimap: ov.minimap, title: ov.title, scale: ov.scale });
  const dated = `${fmtDate(doc.startedAt)} · CycloSim 3D`; // (once: writing a date is slow)
  const overlayData = (st) => ({
    power: st.power,
    wkg: st.power / weight,
    hr: st.hr,
    cadence: st.cadence,
    speed: st.speed,
    distance: st.s,
    time: st.t,
    grade: st.grade,
    altitude: st.alt,
    ascent: st.ascent,
    target: doc.workout ? st.target : null,
    ftp,
    title: doc.name,
    subtitle: dated,
    profile: prof,
    sProfile: path.infinite ? st.s % path.cycleLength : st.s,
    route,
    dRoute: path.locate(st.s).d,
    range: [path.start, path.end],
    workout: doc.workout,
    workoutT: st.t,
  });

  const info = () => {
    const sp = +$('#vSpeed').value, fps = +$('#vFps').value;
    const dur = Math.max(0, outT - inT) / sp;
    const [w, h] = RESOLUTIONS[$('#vRes').value], look = $('#vQual').value;
    // (how long the last one took on this computer, for a picture)
    const took = vs.took && vs.took[look], long = took ? ` Export : environ ${longFor((dur * fps * took.ms * ((w * h) / took.size) ** 0.8) / 1000 + 60)} sur cet ordinateur.` : '';
    const rate = bitrateOf(look, w, h, fps, sp, dur), tight = w * h > 2073600 && rate < bitrateOf(look, w, h, fps, sp) * 0.5;
    // (every picture is drawn again: a whole ride in real time takes hours)
    const hint = tight ? ' Pour un film aussi long, le Full HD 1080p sera plus net et bien plus rapide.' : dur * fps > 27000 && sp < 10 ? ' Film long : l’export peut durer plusieurs heures. En ×10, il en prend dix fois moins.' : '';
    $('#vInfo').textContent = `Vidéo de ${fmtTime(dur)} (${Math.round(dur * fps)} images, ${w}×${h}) couvrant ${fmtTime(inT)} → ${fmtTime(outT)} de la sortie. Fichier : jusqu’à ${megabytes((rate * dur) / 8e6)}.${long}${hint}`;
  };
  const saveVideoSettings = () => {
    vs.resolution = $('#vRes').value;
    vs.fps = +$('#vFps').value;
    vs.speed = +$('#vSpeed').value;
    vs.look = $('#vQual').value;
    state.save();
    info();
    layoutStage();
  };
  ['#vRes', '#vFps', '#vSpeed', '#vQual'].forEach((s) => ($(s).onchange = saveVideoSettings));
  const setIn = (v) => {
    inT = Math.max(0, Math.min(v, outT - 1));
    $('#vIn').value = fmtTime(inT);
    info();
  };
  const setOut = (v) => {
    outT = Math.min(replay.duration, Math.max(v, inT + 1));
    $('#vOut').value = fmtTime(outT);
    info();
  };
  $('#vIn').onchange = (e) => setIn(parseTime(e.target.value) ?? inT);
  $('#vOut').onchange = (e) => setOut(parseTime(e.target.value) ?? outT);
  $('#setIn').onclick = () => setIn(t);
  $('#setOut').onclick = () => setOut(t);
  info();

  root.querySelectorAll('[data-f]').forEach((c) => (c.onchange = () => { ov.fields[c.dataset.f] = c.checked; state.save(); }));
  root.querySelectorAll('[data-o]').forEach((c) => (c.onchange = () => { ov[c.dataset.o] = c.checked; state.save(); }));
  $('#oLayout').onchange = (e) => { ov.layout = e.target.value; state.save(); };
  $('#oScale').onchange = (e) => { ov.scale = +e.target.value; state.save(); };
  $('#rSpeed').onchange = (e) => { speed = +e.target.value; e.target.blur(); };
  $('#rCam').onchange = (e) => { world.setCameraMode(e.target.value); e.target.blur(); };
  const setPlaying = (p) => {
    playing = p;
    $('#rPlay').innerHTML = icon(playing ? 'pause' : 'play', 20);
  };
  $('#rPlay').onclick = () => {
    if (t >= replay.duration) t = 0;
    setPlaying(!playing);
  };

  // timeline: power area + altitude line, in/out range, cursor
  const tl = $('#rTimeline');
  let tlKey = ''; // (what it shows: drawn again only when that changes)
  const drawTimeline = () => {
    const { w, h } = fitCanvas(tl);
    const Sm = replay.S, n = replay.n, D = Math.max(1, replay.duration), key = [w, h, Math.round((t / D) * w * 2), inT, outT].join();
    if (key === tlKey) return;
    tlKey = key;
    const ctx = tl.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    let pmax = 1, amin = Infinity, amax = -Infinity;
    for (let i = 0; i < n; i++) {
      pmax = Math.max(pmax, Sm.power[i]);
      amin = Math.min(amin, Sm.alt[i]);
      amax = Math.max(amax, Sm.alt[i]);
    }
    const step = Math.max(1, Math.floor(n / w));
    for (let i = 0; i < n; i += step) {
      const x = (Sm.t[i] / D) * w;
      const ph = (Sm.power[i] / pmax) * h * 0.85;
      ctx.fillStyle = zoneColor(Sm.power[i], ftp);
      ctx.globalAlpha = 0.55;
      ctx.fillRect(x, h - ph, Math.max(1, (step / n) * w + 0.5), ph);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < n; i += step) {
      const x = (Sm.t[i] / D) * w, y = h - 4 - ((Sm.alt[i] - amin) / Math.max(10, amax - amin)) * (h - 8);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, (inT / D) * w, h);
    ctx.fillRect((outT / D) * w, 0, w - (outT / D) * w, h);
    ctx.fillStyle = '#ff6a2b';
    ctx.fillRect((t / D) * w - 1.5, 0, 3, h);
  };
  let scrubbing = false;
  const seek = (e) => {
    const r = tl.getBoundingClientRect();
    t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * replay.duration;
    world.snap();
  };
  tl.onpointerdown = (e) => {
    scrubbing = true;
    tl.setPointerCapture(e.pointerId);
    seek(e);
  };
  tl.onpointermove = (e) => {
    if (scrubbing) seek(e);
    // read-out under the mouse: time, power, altitude, gradient
    const r = tl.getBoundingClientRect();
    const th = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * replay.duration;
    const Sm = replay.S;
    let lo = 0, hi = replay.n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (Sm.t[m] <= th) lo = m; else hi = m; }
    const i = lo;
    const g = Sm.grade && Sm.grade[i] != null ? Sm.grade[i] : null;
    showHoverTip(tl, e, `<div class="wk-n">${fmtTime(th)}${Sm.dist && Sm.dist[i] != null ? ` · km ${(Sm.dist[i] / 1000).toFixed(2).replace('.', ',')}` : ''}</div>
      <div class="wk-w">${Math.round(Sm.power[i] || 0)} W<span>${Sm.alt && Sm.alt[i] != null ? Math.round(Sm.alt[i]) + ' m' : ''}</span></div>
      ${g != null ? `<div class="muted">pente ${gradeTxt(g)}</div>` : ''}`);
  };
  tl.onpointerleave = hideProfileHover;
  tl.onpointerup = () => (scrubbing = false);

  const onKey = (e) => {
    if (document.querySelector('.modal-back') || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.key === ' ') {
      e.preventDefault();
      $('#rPlay').click();
    } else if (e.key === 'ArrowRight') {
      t = Math.min(replay.duration, t + 10);
      world.snap();
    } else if (e.key === 'ArrowLeft') {
      t = Math.max(0, t - 10);
      world.snap();
    }
  };
  window.addEventListener('keydown', onKey);

  // On pause nothing has to be quick any more: after a moment all of the landscape
  // is drawn, then the picture stays as it is.
  const quality = qualityBadge($('#rQ'), 'En pause, tout le décor revient. La vidéo MP4, elle, n’est jamais allégée.');
  let calm = 0, calmKey = '', drawnAt = 0;
  const isStill = (now) => {
    const key = [t, $('#rCam').value, world.canvas.width, world.canvas.height].join();
    if (playing || scrubbing || key !== calmKey) calm = now;
    calmKey = key;
    return now - calm > 500;
  };
  let raf = 0, last = performance.now(), tlAt = 0, exporting = false, ovAt = 0, ovKey = '', ovSaid = '';
  const loop = () => {
    raf = requestAnimationFrame(loop);
    if (exporting) return;
    perf.frame(world.s, t, !playing);
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (playing) {
      t += dt * speed;
      if (t >= replay.duration) {
        t = replay.duration;
        setPlaying(false);
      }
    }
    const st = replay.stateAt(t), still = isStill(now), calmFor = now - calm;
    world.finest = still;
    world.setState(st.s, st.speed, playing ? animCadence(st.cadence, st.power) : 0, st.power, st.hr);
    world.update(still ? 0 : dt * Math.min(speed, 3), { ride: still ? 0 : dt * speed });
    // (a still picture gets finer and finer for a while; then what is left to come
    // are the photographs of the ground)
    if (!still || calmFor < 4000 || now - drawnAt > (calmFor < 12000 ? 250 : 1500)) {
      drawnAt = now;
      perf.draw();
      world.render();
      perf.drawEnd();
    }
    perf.begin('incrustation');
    // (the figures: ten times a second are enough, and only when they change)
    if (now - ovAt >= 95) {
      const { w, h } = fitCanvas(overlayCanvas), opts = overlayOpts(), key = [t, w, h, JSON.stringify(opts)].join();
      if (key !== ovKey) {
        ovAt = now;
        ovKey = key;
        const ctx = overlayCanvas.getContext('2d');
        ctx.clearRect(0, 0, w, h);
        drawOverlay(ctx, w, h, overlayData(st), opts);
        const said = `${fmtTime(t)} / ${fmtTime(replay.duration)}`;
        if (said !== ovSaid) $('#rTime').textContent = ovSaid = said;
      }
    }
    if (now - tlAt > 200) {
      tlAt = now;
      drawTimeline();
      quality(world.shown);
    }
    perf.end('incrustation');
    perf.frameEnd();
  };
  raf = requestAnimationFrame(loop);

  // The preview gives its place to the landscape of a film (two of them do not
  // fit in the memory of every computer)…
  const leaveWorld = async () => {
    stopPerf();
    world.still();
    world.release();
    await worldsGone();
  };
  // …and comes back where it was. (false: the rider has left the replay)
  let closed = false;
  const backWorld = async () => {
    if (closed) return false;
    const load = loadingScreen(root.querySelector('.replay-screen'), doc.name), box = $('#rWorld');
    const away = () => {
      load.close();
      cleanup();
      onExit && onExit();
      return false;
    };
    await worldsGone();
    await Promise.all([preloadTrees(), preloadGround(qualityNow(S.graphics.quality), route), preloadRider(qualityNow(S.graphics.quality))]);
    forgetPhotos(); // (those of the film)
    await load.painted();
    if (load.stopped) return away();
    const w = await createWorld(box, newPath(), { quality: S.graphics.quality, cameraMode: $('#rCam').value, colors: riderLook(S), geo, wait: true }, away);
    if (!w) return false;
    box.replaceChildren(w.canvas);
    const st = replay.stateAt(t);
    lost = !!w.lost;
    world = w;
    world.onLost = onLost;
    world.setState(st.s, st.speed, 0, 0, st.hr);
    await world.prepare(load.part(0.05, 1), () => load.stopped);
    if (load.stopped) return away();
    load.close();
    watch();
    return true;
  };
  $('#vExport').onclick = async () => {
    if (exporting) return;
    saveVideoSettings();
    setPlaying(false);
    const size = RESOLUTIONS[vs.resolution], safe = doc.name.replace(/[\\/:*?"<>|]/g, '').slice(0, 70);
    exporting = true;
    notFirst(); // (a long work in the background: the computer stays usable)
    world.render(); // (its picture stays in the dialog until the first one of the film)
    let gone = false;
    try {
      const res = await makeFilm({
        name: `${safe}.mp4`,
        size,
        video: vs,
        from: inT,
        to: outT,
        stateAt: (rt) => {
          const st = replay.stateAt(rt);
          return { ...st, cadence: animCadence(st.cadence, st.power), figures: st };
        },
        write: (ctx, W, H, st) => drawOverlay(ctx, W, H, overlayData(st.figures), overlayOpts()),
        path: newPath,
        quality: S.graphics.quality,
        world: { geo, colors: riderLook(S), cameraMode: $('#rCam').value },
        still: world.canvas,
        leave: leaveWorld,
        onStop: (f, left) => {
          stopExport = f;
          gone = !!left;
        },
      });
      state.save();
      if (res) {
        toast(`Vidéo exportée (${res.codec.startsWith('avc') ? 'H.264' : 'VP9'}) ✓`, 'ok', 6000);
        const m2 = modal({
          title: 'Vidéo prête',
          content: `<p>${esc(res.path)}</p><p class="muted small">${size[0]}×${size[1]}, ${vs.fps} images par seconde, ${megabytes(res.megabytes)}</p>${res.plain ? '<p>La carte graphique n’a pas pu préparer la qualité maximale : cette vidéo a été faite avec la qualité choisie dans les réglages.</p>' : ''}<div class="row end gap"><button class="btn" id="open">Afficher dans le dossier</button><button class="btn primary" id="ok">OK</button></div>`,
        });
        m2.body.querySelector('#open').onclick = () => api.shell.reveal(res.path);
        m2.body.querySelector('#ok').onclick = () => m2.close();
      } else toast('Export annulé', 'info');
    } catch (e) {
      const full = /ENOSPC/.test(e.message);
      toast(full ? 'Export arrêté : il n’y a plus de place sur le disque.' : 'Erreur pendant l’export : ' + e.message, 'error', 9000);
    } finally {
      notFirst = goFirst();
      if (!gone || (await backWorld())) {
        exporting = false;
        last = performance.now();
        info();
        perf.skip();
        world.snap();
        if (lost) reopen(true);
      }
    }
  };

  const cleanup = () => {
    closed = true;
    hideProfileHover();
    stageRO.disconnect();
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
    stopPerf();
    if (stopExport) stopExport();
    root.innerHTML = '';
    world.release().then(notFirst);
  };
  // down: the card has let go of the 3D (after a few times it does not start
  // again: world/losses.js)
  reopen = (down) => {
    if (closed) return;
    const todo = down === true ? fell(world, 'replay') : 0;
    cleanup();
    if (todo !== NONE) return openReplay(root, rideId, onExit);
    if (onExit) onExit();
    cardGone();
  };
  $('#rBack').onclick = () => {
    if (exporting) return;
    cleanup();
    onExit && onExit();
  };
  $('#rFix').onclick = () => {
    if (exporting) return;
    setPlaying(false);
    openCorrectRide(doc, () => {
      // reload the replay with the recalculated ride
      reopen();
    });
  };
  // the real relief of the route, downloaded (or updated) from here: the
  // replay then reopens on the real landscape, and if the route's altitude
  // changed, the ride (and so the video) can be recalculated right away
  (async () => {
    const rdoc = doc.routeId ? await api.routes.get(doc.routeId).catch(() => null) : null;
    const box = $('#rRelief');
    if (!box || !rdoc || rdoc.source === 'demo' || !Array.isArray(rdoc.points)) return;
    const t = rdoc.terrain;
    box.innerHTML = `<div class="small">${icon('mountain', 15)} ${t
      ? `Relief réel${t.imagery ? ' et photos aériennes' : ''} téléchargés le ${esc(fmtDate(t.at))}.`
      : '<b>Décor 3D généré.</b> Téléchargez le relief réel et les photos aériennes du parcours : le replay et la vidéo montreront les vrais paysages.'}</div>
      <button class="btn sm ${t ? '' : 'primary'}" id="rReliefGo">${icon('download', 14)} ${t ? 'Mettre à jour le relief' : 'Relief réel et photos'}</button>`;
    box.hidden = false;
    $('#rReliefGo').onclick = () => {
      if (exporting) return;
      setPlaying(false);
      openReliefDownload(doc.routeId, {
        onDone: (changed) => {
          if (!changed) return;
          cleanup();
          openReplay(root, rideId, onExit, { afterRelief: true });
        },
      });
    };
    if (opts.afterRelief && (await updatedRelief(doc))) $('#rFix').onclick();
  })();
  if (lost) reopen(true);
  return {
    cleanup,
    replay,
    get world() {
      return world;
    },
  };
}
