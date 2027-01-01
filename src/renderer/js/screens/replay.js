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
import { drawOverlay, drawTag, gapText, gapWords, spreadTags } from '../ui/overlay.js';
import { zoneColor } from '../workout/workout.js';
import { RESOLUTIONS, bitrateOf } from '../export/video.js';
import { makeFilm, longFor, weight as megabytes } from '../export/make.js';
import { esc, toast, modal } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtTime, fmtDate, fmtNum, parseTime, fmtKg, dateFormat } from '../ui/format.js';
import { fitCanvas } from '../ui/charts.js';
import { openCorrectRide, updatedRelief } from './correctride.js';
import { draftedIn, listSegments, samePassages, updateRide } from '../stats/segmentlib.js';
import { jerseys, Together } from '../stats/compare.js';
import { openReliefDownload } from './reliefui.js';
import { ownRoad } from './retrack.js';
import { showHoverTip, hideProfileHover, gradeTxt } from '../ui/profilehover.js';
import { perf } from '../perf/perf.js';
import { startPerf, stopPerf } from '../perf/session.js';
import { loadingScreen } from '../ui/loading.js';
import { qualityBadge } from '../ui/quality.js';
import { changeAt, dayAt, rideIn } from '../ride/daylight.js';
import { AFTERNOON } from '../world/day.js';
import { dayPanel } from '../ui/daypick.js';
import { fxSelect } from '../ui/effects.js';
import { placeSound } from '../audio/place.js';
import { soundPanel } from '../ui/soundpick.js';
import { rideMeta } from '../ride/session.js';
import { photoTitle } from '../ride/photos.js';
import { openStory } from './story.js';
import { openPhone } from '../ui/phonebox.js';
import { STORY } from '../ui/storyart.js';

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

const AROUND = 3; // s shown before and after a passage
const HANDLE = 10; // px, those of the portion on the time line
const SIDES = [-0.9, 0.9, -1.8, -2.7, -3.6]; // m to the right of the one that is followed
const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
// « 5 min 01 » (a name of a file has no « : »)
const inWords = (sec) => {
  const [s, m, h] = fmtTime(sec).split(':').reverse();
  return h ? `${h} h ${m} min ${s}` : +m ? `${m} min ${s}` : `${+s} s`;
};

// What the picture says of a passage: from the line of the start, not from the
// start of the ride. race: the passages (see stats/compare.js)
function passageView(path, { s0, length }) {
  const at = (n, fn) => Float64Array.from({ length: n }, (_, i) => fn((length * i) / (n - 1)));
  const n = Math.max(2, Math.min(600, Math.ceil(length / 5)));
  // its own small map: this part of the route, and a little of what goes on
  const { route } = path, seen = at(80, (s) => path.locate(s0 + s).d), d0 = Math.min(...seen), d1 = Math.max(...seen), more = Math.max(60, (d1 - d0) * 0.12);
  const i0 = Math.max(0, Math.floor((d0 - more) / route.ds)), i1 = Math.min(route.n - 1, Math.ceil((d1 + more) / route.ds));
  const x = route.x.slice(i0, i1 + 1), z = route.z.slice(i0, i1 + 1), side = [x, z].map((v) => [v.reduce((p, q) => Math.min(p, q)), v.reduce((p, q) => Math.max(p, q))]);
  const from = i0 * route.ds, between = (v, a, b) => Math.max(a, Math.min(b, v));
  return {
    prof: { s: at(n, (s) => s), e: at(n, (s) => path.elevationAt(s0 + s)), g: at(n, (s) => path.gradeAt(s0 + s)), length },
    map: { x, z, n: x.length, ds: route.ds, minX: side[0][0], maxX: side[0][1], minZ: side[1][0], maxZ: side[1][1] },
    range: [d0 - from, d1 - from],
    // (of one of the passages, each with what its own ride has measured)
    figures: (st, { sec, long, climbed: [low, high] }) => ({
      distance: between(st.own, 0, long),
      time: between(st.tau, 0, sec),
      ascent: between(st.ascent, low, high) - low,
      sProfile: between(st.u, 0, 1) * length,
      dRoute: path.locate(st.s).d - from,
    }),
  };
}

// opts: passage { id (of the segment), name, t0, sec }: the replay opens on this
//   part of the ride, at its real speed, and plays; others: [{ ride, t0, sec }] more
//   passages over the same segment, that cross its line at the same moment (their
//   riders are ghosts: world/ghosts.js); film: it waits instead, with the export in
//   view; afterRelief: opened again after a download of the relief; cut [start, end]:
//   the portion of a whole ride that was chosen for the film; at: where it was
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
  // What is ridden: this ride, or a passage of it, then those that it is compared
  // with. who: the one that is followed; the others are ghosts, each has its place
  // among them (slots) and keeps its jersey.
  const P = opts.passage || null, runs = [{ doc, replay, t0: P ? P.t0 : 0, sec: P ? P.sec : replay.duration }];
  for (const o of (P && opts.others) || []) {
    const same = runs.find((r) => r.doc.id === o.ride), d = same ? same.doc : await api.rides.get(o.ride).catch(() => null);
    if (d) runs.push({ doc: d, replay: same ? same.replay : new Replay(d), t0: o.t0, sec: o.sec });
    else toast('Une des sorties cochées est introuvable : son passage n’est pas montré.', 'error');
  }
  const race = P && new Together(runs), part = P && passageView(path, race), slots = runs.map((_, i) => i).slice(1), many = slots.length > 0;
  const ranked = runs.slice().sort((a, b) => a.sec - b.sec), colours = jerseys(S.profile.jersey);
  ranked.forEach((r, i) => Object.assign(r, { jersey: colours[i % colours.length], shown: true, when: day(r.doc.createdAt || r.doc.startedAt), weight: r.doc.profile?.weightKg || S.profile.weightKg, ftp: r.doc.profile?.ftp || S.profile.ftp }));
  // (over the ghosts: « 25 nov. », with the year or the time when two would be the same)
  const years = new Set(runs.map((r) => r.when.slice(-4))).size > 1, short = (r) => (years ? r.when : r.when.replace(/ \d{4}$/, ''));
  for (const r of runs) r.tag = short(r) + (runs.some((x) => x !== r && x.when === r.when) ? ` (${fmtTime(r.sec)})` : '');
  let who = 0;
  // the one that is followed, v seconds after the start of this ride (at: all of them)
  const stateAt = (v) => {
    if (!P) return replay.stateAt(v);
    const at = runs.map((_, i) => race.at(i, v - P.t0));
    return { ...at[who], at };
  };
  // (a passage: a little before its line, a little after)
  const from = P ? Math.max(0, P.t0 - AROUND) : 0, to = P ? Math.min(many ? Infinity : replay.duration, P.t0 + ranked[ranked.length - 1].sec + AROUND) : replay.duration;
  let t = Math.max(from, Math.min(to, opts.at ?? from)), playing = false, speed = P ? 1 : 4, inT = from, outT = to;
  // the part of the ride that the time line shows, with what the film takes
  const span = () => [Math.min(from, inT), Math.max(to, outT)];
  const clock = (v) => (P ? Math.max(0, Math.min(runs[who].sec, v - P.t0)) : v);
  // a time as it is written, and typed: of a passage, since its line (« −0:03 »)
  const written = (v) => (P && Math.round(v - P.t0) < 0 ? '−' : '') + fmtTime(P ? Math.abs(v - P.t0) : v);
  const typed = (text) => {
    const v = parseTime(text.replace(/^\s*[-−]/, ''));
    return v == null || !P ? v : P.t0 + (/^\s*[-−]/.test(text) ? -v : v);
  };
  const title = P ? P.name : doc.name;

  root.innerHTML = `
  <div class="replay-screen">
    <div class="replay-main">
      <div class="stage-area" id="stageArea"><div class="stage" id="stage"><div class="world-box" id="rWorld"></div><canvas class="overlay-canvas" id="rOverlay"></canvas>${many ? '<canvas class="overlay-canvas" id="rTags"></canvas>' : ''}</div></div>
      <div class="replay-bar glass">
        <button class="ctrl" id="rPlay">${icon('play', 20)}</button>
        <span class="mono" id="rTime">0:00 / 0:00</span>
        <select class="ctrl-select" id="rSpeed">${[1, 2, 4, 8, 16, 32, 64].map((x) => `<option value="${x}" ${x === speed ? 'selected' : ''}>×${x}</option>`).join('')}</select>
        <button class="ctrl" id="rDay"></button>
        <button class="ctrl" id="rSound"></button>
        <select class="ctrl-select" id="rCam">${CAMERA_MODES.map((c) => `<option value="${c.id}">${c.label}</option>`).join('')}</select>
        <select class="ctrl-select" id="rFx"></select>
        <button class="ctrl" id="rPhoto" title="Enregistre l’image affichée avec les photos de la sortie. En pause, elle est plus fine.">Photo</button>
        ${P ? '' : '<button class="ctrl" id="rStory" title="Une image ou dix secondes de vidéo, pour Instagram">Story</button>'}
        <button class="q-badge" id="rQ" hidden></button>
        <canvas id="rTimeline" class="timeline"></canvas>
        <button class="ctrl" id="rBack">Retour</button>
      </div>
    </div>
    <aside class="replay-panel">
      <h3>${esc(title)}</h3>
      ${many ? `<div class="rp-pass"><b>${runs.length} passages</b> comparés</div><div class="muted small">Écarts à l’arrivée avec le passage suivi</div><div class="cmp" id="rCmp"></div>
      <label class="cmp-op">Opacité des fantômes <input type="range" id="rGhosts" min="10" max="100" step="5" value="${ov.ghosts}"><b id="rGhostsV">${ov.ghosts} %</b></label>` : P ? `<div class="rp-pass"><b>${fmtTime(P.sec)}</b> · ${runs[0].when}</div>
      <div class="muted small">Passage sur ce segment pendant la sortie « ${esc(doc.name)} » · ${fmtKg(doc.profile?.weightKg)}</div>` : `<div class="muted small">${fmtDate(doc.startedAt)} · ${fmtNum(doc.summary.distance / 1000, 1)} km · ${fmtTime(doc.summary.duration)} · ${fmtKg(doc.profile?.weightKg)}</div>`}
      ${doc.corrected && !many ? `<div class="fix-note small">Recalculée avec ${fmtKg(doc.corrected.weightKg)}${doc.corrected.relief ? ' et le nouveau relief' : ''}</div>` : ''}
      <button class="btn sm" id="rFix"${many ? ' hidden' : ''} title="Recalculer la sortie (et donc la vidéo) avec le bon poids ou le relief mis à jour du parcours">${icon('edit', 14)} Corriger poids / relief</button>
      <div class="rp-relief" id="rRelief" hidden></div>
      <h4>Données affichées sur la vidéo</h4>
      <div class="checks">${OVERLAY_FIELDS.map((f) => `<label class="check"><input type="checkbox" data-f="${f.id}" ${ov.fields[f.id] ? 'checked' : ''}> ${f.label}</label>`).join('')}
        <label class="check"><input type="checkbox" data-o="profile" ${ov.profile ? 'checked' : ''}> Profil d’altitude</label>
        <label class="check"><input type="checkbox" data-o="minimap" ${ov.minimap ? 'checked' : ''}> Mini-carte</label>
        <label class="check"><input type="checkbox" data-o="title" ${ov.title ? 'checked' : ''}> Titre et date</label>
        ${many ? `<label class="check"><input type="checkbox" data-o="compare" ${ov.compare ? 'checked' : ''}> Comparaison</label>` : ''}
      </div>
      <div class="form two">
        <label>Disposition<select class="input" id="oLayout"><option value="bottom">Bandeau en bas</option><option value="left">Colonne à gauche</option></select></label>
        <label>Taille du texte<select class="input" id="oScale">${[80, 90, 100, 115, 130].map((x) => `<option value="${x}">${x} %</option>`).join('')}</select></label>
      </div>
      <h4>Exporter en MP4</h4>
      ${P ? '' : `<div class="seg rp-cut" id="vCut"><button data-v="all" class="on">Toute la sortie</button><button data-v="part">Une portion</button></div>`}
      <div class="rp-part" id="vPart"${P ? '' : ' hidden'}>
        ${P ? '' : `<select class="input" id="vSeg" aria-label="Portion d’un de mes segments" hidden></select>
        <div class="muted small">Faites glisser les deux poignées orange de la frise, sous l’image, ou écrivez les temps.</div>`}
        <div class="form two">
          <label>Début<input class="input" id="vIn" value="${written(inT)}"></label>
          <label>Fin<input class="input" id="vOut" value="${written(outT)}"></label>
        </div>
        <div class="row gap"><button class="btn sm" id="setIn" title="Le film commence à l’image affichée">Début ici</button><button class="btn sm" id="setOut" title="Le film finit à l’image affichée">Fin ici</button><button class="btn sm" id="vTry" title="Voir ce qui sera dans le film">${icon('play', 13)} Voir</button></div>
      </div>
      <div class="form two">
        <label style="grid-column:1/-1">Qualité<select class="input" id="vQual" title="Express : chaque image est dessinée une fois, comme en jeu. Fine et Excellente : tous les détails du paysage, même si vous roulez en qualité basse ou moyenne, mais bien plus long."><option value="express">Express : comme en jeu, le plus rapide</option><option value="quick">Fine : tous les détails, long</option><option value="best">Excellente : très long</option></select></label>
        <label>Résolution<select class="input" id="vRes"><option value="720">HD 720p</option><option value="1080">Full HD 1080p</option><option value="1440">2K 1440p</option><option value="2160">4K 2160p</option><option value="vertical">Vertical (Stories)</option></select></label>
        <label>Images/s<select class="input" id="vFps"><option value="30">30</option><option value="60">60</option></select></label>
        <label style="grid-column:1/-1">Accéléré<select class="input" id="vSpeed">${[1, 2, 4, 5, 10, 15, 20, 30, 60, 120].map((x) => `<option value="${x}">×${x}${x === 1 ? ' (temps réel)' : ''}</option>`).join('')}</select></label>
      </div>
      <div class="muted small" id="vInfo" style="margin-top:8px"></div>
      <button class="btn primary big" id="vExport" style="width:100%;margin-top:12px">${icon('film', 18)} Exporter la vidéo MP4</button>
    </aside>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const load = loadingScreen(root.querySelector('.replay-screen'), P ? `${title} · ${many ? `${runs.length} passages` : fmtTime(P.sec)}` : title);
  let notFirst = goFirst();
  // The riders of the other passages, in this 3D (again after a film)
  const looks = () => slots.map((i) => ({ jersey: runs[i].jersey }));
  const ghosts = async (report) => {
    if (!many) return;
    report(0, 'Vos autres passages');
    await world.setGhosts(looks(), report);
    if (world.ghosts) world.ghosts.opacity = ov.ghosts / 100;
  };
  // where they are; pedal: they turn the pedals (on pause they do not)
  const ghostsAt = (st, pedal) => slots.map((i, k) => {
    const x = st.at[i];
    return { s: x.s, side: SIDES[k], speed: x.speed, cadence: pedal ? animCadence(x.cadence, x.power) : 0, power: x.power, heart: x.hr, shown: runs[i].shown ? x.shown : 0 };
  });
  const leave = () => {
    notFirst();
    load.close();
    root.innerHTML = '';
    onExit && onExit();
  };
  await worldsGone();
  // (the pictures of the trees and of the ground come while the relief is read)
  preloadTrees();
  preloadGround(S.graphics.quality, route).catch(() => {});
  const geo = await loadGeoData(route, { settings: S, onProgress: (a, b) => load.show((0.12 * a) / b, 'Chargement du relief et des photos') });
  load.show(0.12, 'Chargement des images');
  await Promise.all([preloadTrees(), preloadGround(qualityNow(S.graphics.quality), route), preloadRider(qualityNow(S.graphics.quality), riderLook(S).model)]);
  if (load.stopped) return leave();
  load.show(0.15, 'Tracé de la route');
  await load.painted();
  // the light of the ride, or another one
  let relit = null;
  rideIn(route, doc.startedAt);
  const lightAt = (v) => relit || dayAt(doc.day, v) || AFTERNOON;
  let world = await createWorld($('#rWorld'), path, { day: lightAt(t), quality: S.graphics.quality, cameraMode: 'chase', colors: riderLook(S), geo, wait: true }, leave, load.part(0.15, 0.18), () => load.stopped);
  if (!world) return load.close();
  // The graphics card lost everything (its driver restarted, for instance): the
  // replay opens once more. (A film being made has a world of its own.)
  let lost = false, stopExport = null, reopen = null;
  const onLost = () => {
    lost = true;
    if (!stopExport && reopen) reopen(P, opts.others, true);
  };
  world.onLost = onLost;
  if (world.lost) lost = true; // (already)
  if (P) {
    const st = stateAt(t); // (the landscape is prepared there)
    world.setState(st.s, st.speed, 0, 0, st.hr, st.t);
  }
  if (!load.stopped) await world.prepare(load.part(0.18, many ? 0.94 : 1), () => load.stopped);
  if (!load.stopped) await ghosts(load.part(0.94, 1));
  if (load.stopped) {
    world.release();
    return leave();
  }
  load.close();
  const watch = () => startPerf('replay', world, { longueur: path.cycleLength, boucle: path.infinite || path.laps > 1 });
  watch();
  $('#rCam').value = 'chase';
  dayPanel($('#rDay'), () => ({ pace: 0, real: false, ...lightAt(t) }), (c) => {
    relit = dayAt([changeAt(0, c)], 0);
  }, { pace: false, real: false, note: 'Change la lumière de « Revoir » et de la vidéo, jamais la sortie elle-même.' });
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
  $('#vSpeed').value = String(P ? 1 : vs.speed);
  // The quality of the film: what was chosen by hand; else the best one for a few
  // seconds of film, express for a long one (thousands of pictures to draw).
  const usualLook = () => {
    if (!vs.chosen) $('#vQual').value = ((Math.max(0, outT - inT) / +$('#vSpeed').value) * +$('#vFps').value > 1800 ? 'express' : 'best');
  };
  $('#vQual').value = vs.chosen || 'best';

  const overlayOpts = () => ({ fields: ov.fields, layout: ov.layout, profile: ov.profile, minimap: ov.minimap, title: ov.title, compare: many && ov.compare, scale: ov.scale });
  const dated = `${fmtDate(doc.startedAt)} · CycloSim 3D`; // (once: writing a date is slow)
  const dates = (r) => (P ? `${fmtTime(r.sec)} · ${r.when} · CycloSim 3D` : dated);
  // the lines of the comparison: the fastest first, they do not move
  const compared = (st) => ranked.filter((r) => r.shown).map((r) => {
    const i = runs.indexOf(r), tau = st.at[i].tau, gap = race.gap(i, who, tau);
    return { color: i === who ? S.profile.jersey : r.jersey, label: r.tag, me: i === who, gap: i === who ? '' : gapText(gap), before: Math.abs(gap) < 0.05 ? 0 : -Math.sign(gap), right: tau >= r.sec ? fmtTime(r.sec) : `${fmtNum(st.at[i].power / r.weight, 1)} W/kg` };
  });
  // where the others are, on the profile and on the small map
  const othersOf = (st) => slots.filter((i) => runs[i].shown).map((i) => {
    const f = part.figures(st.at[i], race.list[i]);
    return { s: f.sProfile, d: f.dRoute, color: runs[i].jersey };
  });
  // the labels over the ghosts, from where they are in the picture (world.ghosts.places)
  const tagsOf = (st, places) => (ov.compare ? places : []).map((p, k) => ({ ...p, k, label: runs[slots[k]].tag, gap: gapText(race.gap(slots[k], who, st.tau)), color: runs[slots[k]].jersey })).filter((p) => p.shown && runs[slots[p.k]].shown);
  const overlayData = (st) => ({
    power: st.power,
    wkg: st.power / runs[who].weight,
    hr: st.hr,
    cadence: st.cadence,
    speed: st.speed,
    distance: st.s,
    time: st.t,
    grade: st.grade,
    altitude: st.alt,
    ascent: st.ascent,
    target: runs[who].doc.workout ? st.target : null,
    ftp: runs[who].ftp,
    title,
    subtitle: dates(runs[who]),
    profile: prof,
    sProfile: path.infinite ? st.s % path.cycleLength : st.s,
    route,
    dRoute: path.locate(st.s).d,
    range: [path.start, path.end],
    workout: runs[who].doc.workout,
    workoutT: st.t,
    ...(part && { profile: part.prof, route: part.map, range: part.range, ...part.figures(st, race.list[who]) }),
    ...(many && { compare: compared(st), others: othersOf(st) }),
  });

  // the labels of the ghosts, over each picture
  const showTags = (st) => {
    const canvas = $('#rTags'), { w, h } = fitCanvas(canvas), ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    if (world.ghosts) for (const g of spreadTags(tagsOf(st, world.ghosts.places()), w, h, ov.scale)) drawTag(ctx, g, w, h, ov.scale);
  };
  // in the panel: which ones are shown, which one is followed
  const listCompared = () => {
    $('#rCmp').innerHTML = ranked.map((r) => {
      const i = runs.indexOf(r), me = i === who;
      return `<div class="cmp-row${me ? ' me' : ''}" data-i="${i}"><input type="checkbox"${r.shown ? ' checked' : ''}${me ? ' disabled' : ''} aria-label="Montrer le passage du ${r.when}" title="${me ? 'Le passage suivi est toujours là' : 'Montrer ou cacher ce fantôme'}">
        <button title="${me ? 'C’est le passage suivi par la caméra' : 'Suivre ce passage : la caméra et les données sont les siennes'}"><i style="background:${me ? S.profile.jersey : r.jersey}"></i><span>${r.when}<small>${esc(r.doc.name)}</small></span><b>${fmtTime(r.sec)}<small>${me ? 'suivi' : gapWords(r.sec - runs[who].sec)}</small></b></button></div>`;
    }).join('');
    $('#rCmp').querySelectorAll('.cmp-row').forEach((row) => {
      const i = +row.dataset.i;
      row.querySelector('input').onchange = (e) => (runs[i].shown = e.target.checked);
      row.querySelector('button').onclick = () => follow(i);
    });
  };
  const follow = (i) => {
    if (i === who || exporting) return;
    // (it leaves its place among the ghosts to the one that was followed)
    slots[slots.indexOf(i)] = who;
    who = i;
    runs[i].shown = true;
    listCompared();
    world.setGhosts(looks());
    world.snap();
  };
  if (many) {
    listCompared();
    $('#rGhosts').oninput = (e) => {
      ov.ghosts = +e.target.value;
      $('#rGhostsV').textContent = `${ov.ghosts} %`;
      if (world.ghosts) world.ghosts.opacity = ov.ghosts / 100;
    };
    $('#rGhosts').onchange = () => state.save();
  }

  const info = () => {
    usualLook();
    const sp = +$('#vSpeed').value, fps = +$('#vFps').value;
    const dur = Math.max(0, outT - inT) / sp;
    const [w, h] = RESOLUTIONS[$('#vRes').value], look = $('#vQual').value;
    // (how long the last one took on this computer, for a picture)
    const took = vs.took && vs.took[look], long = took ? ` Export : environ ${longFor((dur * fps * took.ms * ((w * h) / took.size) ** 0.8) / 1000 + 60)} sur cet ordinateur.` : '';
    const rate = bitrateOf(look, w, h, fps, sp, dur), tight = w * h > 2073600 && rate < bitrateOf(look, w, h, fps, sp) * 0.5;
    // (every picture is drawn again: a whole ride in real time takes hours)
    const hint = tight ? ' Pour un film aussi long, le Full HD 1080p sera plus net et bien plus rapide.' : look !== 'express' && dur * fps > 3600 ? ' Film long : l’export peut durer des heures dans cette qualité, « Express » est bien plus rapide.' : '';
    $('#vInfo').textContent = `Vidéo de ${fmtTime(dur)} (${Math.round(dur * fps)} images, ${w}×${h}) couvrant ${written(inT)} → ${written(outT)} ${P ? 'du passage' : 'de la sortie'}. Fichier : jusqu’à ${megabytes((rate * dur) / 8e6)}.${long}${hint}`;
  };
  const saveVideoSettings = () => {
    vs.resolution = $('#vRes').value;
    vs.fps = +$('#vFps').value;
    if (!P) vs.speed = +$('#vSpeed').value; // (a passage has its own: the usual one stays)
    state.save();
    info();
    layoutStage();
  };
  ['#vRes', '#vFps', '#vSpeed'].forEach((s) => ($(s).onchange = saveVideoSettings));
  $('#vQual').onchange = () => {
    vs.chosen = $('#vQual').value;
    saveVideoSettings();
  };
  const setIn = (v) => {
    inT = Math.max(0, Math.min(v, outT - 1));
    $('#vIn').value = written(inT);
    info();
  };
  const setOut = (v) => {
    outT = Math.min(Math.max(replay.duration, to), Math.max(v, inT + 1));
    $('#vOut').value = written(outT);
    info();
  };
  // The film of a whole ride can be only a portion of it (cut): chosen with the two
  // handles of the time line, by its times, or as a passage over a segment.
  let cut = !!P, chosen = null, name = ''; // (chosen: the last one; name: of its segment)
  const byHand = (set, v) => {
    set(v);
    name = '';
    if (!P) $('#vSeg').value = '';
  };
  $('#vIn').onchange = (e) => byHand(setIn, typed(e.target.value) ?? inT);
  $('#vOut').onchange = (e) => byHand(setOut, typed(e.target.value) ?? outT);
  $('#setIn').onclick = () => byHand(setIn, t);
  $('#setOut').onclick = () => byHand(setOut, t);
  const take = (a, b) => {
    // (its start first, then its end: neither holds the other back)
    inT = 0;
    setOut(b);
    setIn(a);
  };
  const cutTo = (on) => {
    if (cut && !on) chosen = [inT, outT, name];
    cut = on;
    $('#vPart').hidden = !on;
    $('#vCut').querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b.dataset.v === 'part') === on));
    if (!on) {
      name = '';
      return take(from, to);
    }
    // (two minutes from here at first, less on a short ride)
    const long = Math.min(to, Math.max(20, Math.min(120, to / 4))), a = Math.max(0, Math.min(t, to - long));
    take(...(chosen || [a, a + long]));
    name = (chosen && chosen[2]) || '';
    passages();
  };
  // the passages of this ride over the rider's segments, looked for once
  let looked = false;
  const passages = async () => {
    if (looked) return;
    looked = true;
    try {
      const all = await listSegments(), segs = await updateRide(all, doc), box = $('#vSeg');
      // (those that are no record can be seen again too)
      const mine = [...segs.map((s) => ({ seg: s, passes: s.efforts.filter((e) => e.ride === rideId) })), ...(await draftedIn(all, doc))];
      const list = mine.flatMap((q) => q.passes.map((e) => ({ name: q.seg.name, t0: e.t0, sec: e.sec }))).sort((a, b) => a.t0 - b.t0);
      if (!box || !list.length) return;
      box.innerHTML = `<option value="">Un de mes segments…</option>${list.map((e, i) => `<option value="${i}">${esc(e.name)} · ${fmtTime(e.sec)}</option>`).join('')}`;
      box.hidden = false;
      box.onchange = () => {
        const e = list[box.value];
        if (!e) return;
        take(e.t0 - AROUND, e.t0 + e.sec + AROUND);
        name = e.name;
        t = inT;
        world.snap();
      };
    } catch (e) {
      console.warn('segments of the ride', e);
    }
  };
  if (!P) $('#vCut').querySelectorAll('button').forEach((b) => (b.onclick = () => (b.dataset.v === 'part') !== cut && cutTo(b.dataset.v === 'part')));
  if (!P && opts.cut) {
    chosen = opts.cut;
    cutTo(true);
  }
  info();

  root.querySelectorAll('[data-f]').forEach((c) => (c.onchange = () => { ov.fields[c.dataset.f] = c.checked; state.save(); }));
  root.querySelectorAll('[data-o]').forEach((c) => (c.onchange = () => { ov[c.dataset.o] = c.checked; state.save(); }));
  $('#oLayout').onchange = (e) => { ov.layout = e.target.value; state.save(); };
  $('#oScale').onchange = (e) => { ov.scale = +e.target.value; state.save(); };
  $('#rSpeed').onchange = (e) => { speed = +e.target.value; e.target.blur(); };
  const nextFx = fxSelect($('#rFx')), turnSounds = soundPanel($('#rSound'), 'S');
  $('#rCam').onchange = (e) => { world.setCameraMode(e.target.value); e.target.blur(); };
  // A picture of what is on the screen, with the figures that are ticked. The canvas
  // of the 3D only holds it just after it was drawn: the loop calls takePhoto.
  let shoot = false, posing = 0;
  // Just after a jump a part of the scenery is still on its way, houses and trees
  // with the photographs of the ground. (A slow download does not hold for ever.)
  const whole = async () => {
    const land = world.terrain, was = land._film;
    await land.whenDraped(15000);
    land._film = was; // (the replay goes on as before, not as a film)
  };
  // (the grass stands on a picture of the ground that is made a little at a time
  // while one rides: at once here)
  const planted = () => {
    const { meadow } = world;
    if (!meadow) return;
    meadow.version = world.terrain.version;
    meadow.update(world.renderer, world.camera);
  };
  // The 3D upright, at the time v: the same picture is drawn until it is fine. The
  // loop waits meanwhile. (Asked for again before the end: null for the first one.)
  let poses = Promise.resolve(null), asked = 0;
  const pose = (v, camera) => {
    const mine = ++asked;
    const run = async () => {
      if (mine !== asked || closed || exporting || world.lost) return null;
      const st = stateAt(v), [w, h] = STORY;
      posing++;
      try {
        world.setCameraMode(camera);
        $('#rCam').value = camera;
        world.beginExport(w, h);
        world.finest = true;
        world.setState(st.s, st.speed, animCadence(st.cadence, st.power), st.power, st.hr, st.t);
        world.snap();
        let t0 = performance.now();
        for (let i = 0; i < 24 && !(i > 7 && performance.now() - t0 > 6000); i++) {
          world.update(i ? 0 : 0.03, { ride: i ? 0 : 0.03, sync: true });
          planted();
          world.render();
          await (i ? new Promise((r) => setTimeout(r)) : whole());
          if (!i) t0 = performance.now();
          if (mine !== asked || closed || world.lost) return null;
        }
        world.render();
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        c.getContext('2d').drawImage(world.canvas, 0, 0, w, h);
        return c;
      } finally {
        if (!closed && !world.lost) {
          world.endExport();
          world.snap();
        }
        posing--;
        last = performance.now();
      }
    };
    return (poses = poses.catch(() => null).then(run));
  };
  const story = () => {
    if (exporting) return;
    setPlaying(false);
    void openStory({ doc, at: t, cameras: CAMERA_MODES, camera: $('#rCam').value, pose, stateAt, film: storyFilm, records: opts.records || null }).catch((e) => toast(e.message, 'error', 8000));
  };
  if ($('#rStory')) $('#rStory').onclick = story;
  $('#rPhoto').onclick = (e) => {
    e.currentTarget.disabled = shoot = true;
    e.currentTarget.blur();
  };
  const takePhoto = async (st) => {
    shoot = false;
    const c = document.createElement('canvas'), ctx = c.getContext('2d'), d = runs[who].doc;
    const gone = () => closed || exporting || world.lost, free = () => $('#rPhoto') && ($('#rPhoto').disabled = false);
    // (the same picture is drawn until all of it is there, and the loop waits)
    posing++;
    const slow = setTimeout(() => toast('Photo : le décor finit d’arriver…', 'info', 4000), 1500);
    try {
      world.finest = true;
      let t0 = performance.now();
      for (let i = 0; i < 24 && !(i > 7 && performance.now() - t0 > 6000); i++) {
        world.update(0, { sync: true });
        planted();
        world.render();
        await (i ? new Promise((r) => setTimeout(r)) : whole());
        if (!i) t0 = performance.now();
        if (gone()) return void free();
      }
      world.render();
      c.width = world.canvas.width;
      c.height = world.canvas.height;
      ctx.drawImage(world.canvas, 0, 0);
      if (many) showTags(st);
    } finally {
      clearTimeout(slow);
      posing--;
      last = performance.now();
    }
    drawOverlay(ctx, c.width, c.height, overlayData(st), overlayOpts());
    if (many) ctx.drawImage($('#rTags'), 0, 0, c.width, c.height);
    try {
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
      const dir = await api.photos.add(d.photos || null, photoTitle(d), new Uint8Array(await blob.arrayBuffer()));
      if (dir !== d.photos) {
        d.photos = dir;
        const kept = await api.rides.get(d.id);
        kept.photos = dir;
        await api.rides.save(kept, rideMeta(kept));
      }
      toast('Photo ajoutée à la sortie.', 'ok', 5000, { label: 'Ouvrir le dossier', run: () => api.photos.open(dir) });
    } catch (e) {
      toast(e.message, 'error', 8000);
    }
    free();
  };
  let stopAt = null; // (only the portion of the film is played)
  const setPlaying = (p, until = null) => {
    playing = p;
    stopAt = p ? until : null;
    $('#rPlay').innerHTML = icon(playing ? 'pause' : 'play', 20);
  };
  $('#rPlay').onclick = () => {
    if (t >= span()[1]) {
      t = span()[0];
      world.snap();
    }
    setPlaying(!playing);
  };

  $('#vTry').onclick = () => {
    t = inT;
    world.snap();
    setPlaying(true, outT);
  };

  // timeline: power area + altitude line, in/out range, cursor
  const tl = $('#rTimeline');
  let tlKey = ''; // (what it shows: drawn again only when that changes)
  const drawTimeline = () => {
    const { w, h } = fitCanvas(tl);
    // (its samples have the times of their own ride)
    const { replay: R, ftp } = runs[who], Sm = R.S, own = P ? P.t0 - runs[who].t0 : 0, T = (i) => Sm.t[i] + own;
    const [a, b] = span(), D = Math.max(1, b - a), X = (v) => ((v - a) / D) * w, key = [w, h, Math.round(X(t) * 2), inT, outT, cut, who, ...runs.map((r) => r.shown)].join();
    if (key === tlKey) return;
    tlKey = key;
    const ctx = tl.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    let pmax = 1, amin = Infinity, amax = -Infinity, i0 = 0, n = R.n;
    while (i0 < n - 1 && T(i0 + 1) <= a) i0++;
    while (n > i0 + 1 && T(n - 1) > b) n--;
    for (let i = i0; i < n; i++) {
      pmax = Math.max(pmax, Sm.power[i]);
      amin = Math.min(amin, Sm.alt[i]);
      amax = Math.max(amax, Sm.alt[i]);
    }
    const step = Math.max(1, Math.floor((n - i0) / w));
    for (let i = i0; i < n; i += step) {
      const x = X(T(i));
      const ph = (Sm.power[i] / pmax) * h * 0.85;
      ctx.fillStyle = zoneColor(Sm.power[i], ftp);
      ctx.globalAlpha = 0.55;
      ctx.fillRect(x, h - ph, Math.max(1, (step / (n - i0)) * w + 0.5), ph);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = i0; i < n; i += step) {
      const x = X(T(i)), y = h - 4 - ((Sm.alt[i] - amin) / Math.max(10, amax - amin)) * (h - 8);
      i > i0 ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, X(inT), h);
    ctx.fillRect(X(outT), 0, w - X(outT), h);
    // (the two lines of the segment)
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    for (const v of P ? [P.t0, P.t0 + runs[who].sec] : []) ctx.fillRect(Math.round(X(v)), 0, 1, h);
    // (when each of the others is at the end)
    for (const i of slots) {
      ctx.fillStyle = runs[i].jersey;
      if (runs[i].shown) ctx.fillRect(Math.round(X(P.t0 + runs[i].sec)) - 1, 0, 2, h);
    }
    ctx.fillStyle = '#ff6a2b';
    ctx.fillRect(X(t) - 1.5, 0, 3, h);
    // (the handles of the portion, each on its outer side)
    for (const x of cut ? [Math.max(0, X(inT) - HANDLE), Math.min(w, X(outT) + HANDLE) - HANDLE] : []) {
      ctx.fillStyle = '#ff6a2b';
      ctx.fillRect(x, 0, HANDLE, h);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillRect(x + HANDLE / 2 - 1, h / 2 - 7, 2, 14);
    }
  };
  let scrubbing = false, held = null; // (held: setIn or setOut, the handle in the hand)
  const handleAt = (e) => {
    if (!cut) return null;
    const r = tl.getBoundingClientRect(), [a, b] = span(), x = e.clientX - r.left, X = (v) => ((v - a) / Math.max(1, b - a)) * r.width;
    // (at the very edge of the line it is on the inner side)
    const i = Math.max(HANDLE / 2, X(inT) - HANDLE / 2), o = Math.min(r.width - HANDLE / 2, X(outT) + HANDLE / 2), di = Math.abs(x - i), do_ = Math.abs(x - o);
    return Math.min(di, do_) > HANDLE ? null : di < do_ ? setIn : setOut;
  };
  // the time under the mouse
  const under = (e) => {
    const r = tl.getBoundingClientRect(), [a, b] = span();
    return a + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (b - a);
  };
  const seek = (e) => {
    t = under(e);
    stopAt = null;
    if (held) {
      byHand(held, t);
      t = held === setIn ? inT : outT;
    }
    world.snap();
  };
  tl.onpointerdown = (e) => {
    scrubbing = true;
    held = handleAt(e);
    if (held) setPlaying(false);
    tl.setPointerCapture(e.pointerId);
    seek(e);
  };
  tl.onpointermove = (e) => {
    if (scrubbing) seek(e);
    tl.style.cursor = held || handleAt(e) ? 'ew-resize' : '';
    // read-out under the mouse: time, power, altitude, gradient
    const th = under(e), { replay: R, t0 } = runs[who], own = P ? th - P.t0 + t0 : th, far = (d) => Math.max(0, d - (P ? race.list[who].s : 0));
    const Sm = R.S;
    let lo = 0, hi = R.n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (Sm.t[m] <= own) lo = m; else hi = m; }
    const i = lo;
    const g = Sm.grade && Sm.grade[i] != null ? Sm.grade[i] : null;
    showHoverTip(tl, e, `<div class="wk-n">${fmtTime(clock(th))}${Sm.dist && Sm.dist[i] != null ? ` · km ${(far(Sm.dist[i]) / 1000).toFixed(2).replace('.', ',')}` : ''}</div>
      <div class="wk-w">${Math.round(Sm.power[i] || 0)} W<span>${Sm.alt && Sm.alt[i] != null ? Math.round(Sm.alt[i]) + ' m' : ''}</span></div>
      ${g != null ? `<div class="muted">pente ${gradeTxt(g)}</div>` : ''}`);
  };
  tl.onpointerleave = hideProfileHover;
  tl.onpointerup = tl.onpointercancel = () => {
    scrubbing = false;
    held = null;
  };

  const onKey = (e) => {
    if (document.querySelector('.modal-back') || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.key === ' ') {
      e.preventDefault();
      $('#rPlay').click();
    } else if (e.key === 'ArrowRight') {
      t = Math.min(span()[1], t + 10);
      world.snap();
    } else if (e.key === 'ArrowLeft') {
      t = Math.max(span()[0], t - 10);
      world.snap();
    } else if (e.key === 'x' || e.key === 'X') nextFx();
    else if (e.key === 's' || e.key === 'S') toast(turnSounds() ? 'Sons du décor' : 'Sons du décor coupés', 'info', 1800);
  };
  window.addEventListener('keydown', onKey);

  // On pause nothing has to be quick any more: after a moment all of the landscape
  // is drawn, then the picture stays as it is.
  const quality = qualityBadge($('#rQ'), 'En pause, tout le décor revient. La vidéo MP4, elle, n’est jamais allégée.');
  let calm = 0, calmKey = '', drawnAt = 0;
  const isStill = (now) => {
    const key = [t, $('#rCam').value, $('#rFx').value, world.canvas.width, world.canvas.height, who, many && [ov.ghosts, ov.compare, ov.scale, ...runs.map((r) => r.shown)]].join();
    if (playing || scrubbing || key !== calmKey) calm = now;
    calmKey = key;
    return now - calm > 500;
  };
  let raf = 0, last = performance.now(), tlAt = 0, exporting = false, ovAt = 0, ovKey = '', ovSaid = '';
  const loop = () => {
    raf = requestAnimationFrame(loop);
    if (exporting || posing) return;
    perf.frame(world.s, t, !playing);
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (playing) {
      t += dt * speed;
      const end = stopAt ?? span()[1];
      if (t >= end) {
        t = end;
        setPlaying(false);
      }
    }
    const st = stateAt(t), still = isStill(now), calmFor = now - calm;
    world.finest = still;
    world.setState(st.s, st.speed, playing ? animCadence(st.cadence, st.power) : 0, st.power, st.hr, st.t);
    if (world.setDay(lightAt(t), true)) calm = now;
    world.update(still ? 0 : dt * Math.min(speed, 3), { ride: still ? 0 : dt * speed });
    if (world.ghosts) world.ghosts.move(ghostsAt(st, playing), still ? 0 : dt * Math.min(speed, 3));
    // (a still picture gets finer and finer for a while; then what is left to come
    // are the photographs of the ground)
    if (shoot || !still || calmFor < 4000 || now - drawnAt > (calmFor < 12000 ? 250 : 1500)) {
      drawnAt = now;
      perf.draw();
      world.render();
      perf.drawEnd();
      if (many) showTags(st);
      if (shoot) void takePhoto(st).catch((e) => toast(e.message, 'error', 8000));
    }
    perf.begin('incrustation');
    // (the figures: ten times a second are enough, and only when they change)
    if (now - ovAt >= 95) {
      const { w, h } = fitCanvas(overlayCanvas), opts = overlayOpts(), key = [t, w, h, JSON.stringify(opts), who, ...runs.map((r) => r.shown)].join();
      if (key !== ovKey) {
        ovAt = now;
        ovKey = key;
        const ctx = overlayCanvas.getContext('2d');
        ctx.clearRect(0, 0, w, h);
        drawOverlay(ctx, w, h, overlayData(st), opts);
        const said = `${fmtTime(clock(t))} / ${fmtTime(P ? runs[who].sec : replay.duration)}`;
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
  // (what one heard there, while it plays; a film has no sound)
  const sounds = placeSound({
    world: () => (exporting || lost ? null : world),
    ride: () => {
      if (!playing || exporting || posing || closed) return { rest: true };
      const st = stateAt(t);
      return { v: st.speed };
    },
  });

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
    const load = loadingScreen(root.querySelector('.replay-screen'), title), box = $('#rWorld');
    const away = () => {
      load.close();
      cleanup();
      onExit && onExit();
      return false;
    };
    await worldsGone();
    await Promise.all([preloadTrees(), preloadGround(qualityNow(S.graphics.quality), route), preloadRider(qualityNow(S.graphics.quality), riderLook(S).model)]);
    forgetPhotos(); // (those of the film)
    await load.painted();
    if (load.stopped) return away();
    const w = await createWorld(box, newPath(), { day: lightAt(t), quality: S.graphics.quality, cameraMode: $('#rCam').value, colors: riderLook(S), geo, wait: true }, away);
    if (!w) return false;
    box.replaceChildren(w.canvas);
    const st = stateAt(t);
    lost = !!w.lost;
    world = w;
    world.onLost = onLost;
    world.setState(st.s, st.speed, 0, 0, st.hr, st.t);
    await world.prepare(load.part(0.05, many ? 0.93 : 1), () => load.stopped);
    if (!load.stopped) await ghosts(load.part(0.93, 1));
    if (load.stopped) return away();
    load.close();
    watch();
    return true;
  };
  $('#vExport').onclick = () => {
    if (exporting) return;
    saveVideoSettings();
    return toMp4();
  };
  const storyFilm = (job) => toMp4(job);
  // The film as the panel has it, or that of a story (screens/story.js)
  const toMp4 = async (story = null) => {
    if (exporting) return;
    setPlaying(false);
    await poses.catch(() => null);
    const size = story ? STORY : RESOLUTIONS[vs.resolution], safe = (many ? `${title.slice(0, 60)} - ${runs.length} passages comparés` : P ? `${title.slice(0, 50)} - ${inWords(P.sec)} - ${runs[0].when}` : cut ? `${title.slice(0, 45)} - ${name || `${inWords(inT)} à ${inWords(outT)}`}` : title).replace(/[\\/:*?"<>|]/g, '').slice(0, 90);
    const video = story ? { ...vs, fps: 30, look: 'best', speed: 1 } : { ...vs, look: $('#vQual').value, speed: +$('#vSpeed').value };
    exporting = true;
    notFirst(); // (a long work in the background: the computer stays usable)
    world.render(); // (its picture stays in the dialog until the first one of the film)
    let gone = false;
    try {
      const res = await makeFilm({
        name: story ? story.name : `${safe}.mp4`,
        size,
        video,
        from: story ? story.from : inT,
        to: story ? story.to : outT,
        stateAt: (rt) => {
          const st = stateAt(rt);
          return { ...st, day: lightAt(rt), cadence: animCadence(st.cadence, st.power), figures: st, ...(many && { ghosts: ghostsAt(st, true), opacity: ov.ghosts / 100 }) };
        },
        write: (ctx, W, H, st, w) => {
          if (story) return story.write(ctx, W, H, st.figures);
          drawOverlay(ctx, W, H, overlayData(st.figures), overlayOpts());
          if (many && w.ghosts) for (const g of spreadTags(tagsOf(st.figures, w.ghosts.places()), W, H, ov.scale)) drawTag(ctx, g, W, H, ov.scale);
        },
        path: () => {
          const p = newPath();
          p.route.stops = route.stops; // (the lights and the stops of the game)
          return p;
        },
        quality: S.graphics.quality,
        world: { geo, colors: riderLook(S), cameraMode: story ? story.camera : $('#rCam').value, ghosts: many ? looks() : null, fx: S.graphics.fx, animals: S.graphics.animals !== false },
        still: world.canvas,
        leave: leaveWorld,
        onStop: (f, left) => {
          stopExport = f;
          gone = !!left;
        },
      });
      if (video.took) vs.took = video.took;
      state.save();
      if (res) {
        toast(`Vidéo exportée (${res.codec.startsWith('avc') ? 'H.264' : 'VP9'}) ✓`, 'ok', 6000);
        const m2 = modal({
          title: 'Vidéo prête',
          content: `<p>${esc(res.path)}</p><p class="muted small">${size[0]}×${size[1]}, ${video.fps} images par seconde, ${megabytes(res.megabytes)}</p>${story ? `<p>${story.note}</p>` : ''}${res.plain ? '<p>La carte graphique n’a pas pu préparer la qualité maximale : cette vidéo a été faite avec la qualité choisie dans les réglages.</p>' : ''}<div class="row end gap"><button class="btn" id="toPhone">${icon('phone', 16)} La prendre sur mon téléphone</button><button class="btn" id="open">Afficher dans le dossier</button><button class="btn primary" id="ok">OK</button></div>`,
        });
        m2.body.querySelector('#toPhone').onclick = () => openPhone(res.path);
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
        if (lost) reopen(P, opts.others, true);
      }
    }
  };

  const cleanup = () => {
    closed = true;
    sounds.close(0.8);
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
  reopen = (passage = P, others = opts.others, down = false) => {
    if (closed) return;
    const todo = down ? fell(world, 'replay') : 0;
    cleanup();
    if (todo !== NONE) return openReplay(root, rideId, onExit, { ...opts, passage, others, afterRelief: false, cut: !P && cut ? [inT, outT, name] : null, at: down ? t : undefined });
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
    openCorrectRide(doc, async (d) => {
      // reload the replay with the recalculated ride (its passage is at another
      // time, or is not one any more; those of this ride that it is compared with too)
      const list = [P, ...(opts.others || []).filter((o) => o.ride === rideId)], now = P ? await samePassages(d, list).catch(() => []) : [];
      const p = now[0] || null, others = [...(opts.others || []).filter((o) => o.ride !== rideId), ...now.slice(1).filter(Boolean)];
      if (P && !p) toast('Avec ces valeurs, la sortie ne finit plus le segment : la voici en entier.', 'info', 8000);
      if (!closed) reopen(p, others);
    });
  };
  // (asked for a film: the export in view, also when the block of the relief has come)
  const toFilm = () => P && opts.film && ($('.replay-panel').scrollTop = 1e5);
  // the real relief of the route, downloaded (or updated) from here: the
  // replay then reopens on the real landscape, and if the route's altitude
  // changed, the ride (and so the video) can be recalculated right away
  (async () => {
    const rdoc = doc.routeId ? await api.routes.get(doc.routeId).catch(() => null) : null;
    const box = $('#rRelief');
    // (its route was deleted, or its track changed: the scenery of the road that was ridden)
    const track = rdoc && rdoc.source === 'demo' ? null : await ownRoad(doc);
    if (!box || (!track && (!rdoc || rdoc.source === 'demo' || !Array.isArray(rdoc.points)))) return;
    const t = track ? geo && { imagery: geo.hasImg } : rdoc.terrain;
    box.innerHTML = `<div class="small">${icon('mountain', 15)} ${t
      ? `Relief réel${t.imagery ? ' et photos aériennes' : ''} ${t.at ? `téléchargés le ${esc(fmtDate(t.at))}` : 'de la route roulée'}.`
      : '<b>Décor 3D généré.</b> Téléchargez le relief réel et les photos aériennes du parcours : le replay et la vidéo montreront les vrais paysages.'}</div>
      <button class="btn sm ${t ? '' : 'primary'}" id="rReliefGo">${icon('download', 14)} ${t ? 'Mettre à jour le relief' : 'Relief réel et photos'}</button>`;
    box.hidden = false;
    toFilm();
    $('#rReliefGo').onclick = () => {
      if (exporting) return;
      setPlaying(false);
      openReliefDownload(doc.routeId, {
        track,
        onDone: (changed) => {
          if (!changed) return;
          cleanup();
          openReplay(root, rideId, onExit, { ...opts, afterRelief: true, cut: !P && cut ? [inT, outT, name] : null });
        },
      });
    };
    if (opts.afterRelief && (await updatedRelief(doc))) $('#rFix').onclick();
  })();
  if (P && !opts.afterRelief) {
    if (!opts.film) setPlaying(true);
    else {
      toFilm();
      $('#vExport').classList.add('rp-lit');
    }
  }
  if (lost) reopen(P, opts.others, true);
  else if (opts.story && !P) story();
  return {
    cleanup,
    replay,
    get world() {
      return world;
    },
  };
}
