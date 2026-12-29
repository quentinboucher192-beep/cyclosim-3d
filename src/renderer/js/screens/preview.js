// Preview of a route: its whole landscape in 3D with the rider, as in a ride, to
// look around without riding. The rider goes where one clicks on the profile or
// on the small map; the mouse turns the eye around him. Nothing is recorded.
import { api } from '../api.js';
import { state, riderLook } from '../state.js';
import { Route } from '../route/route.js';
import { signsOf, signsOnPath } from '../route/signs.js';
import { RidePath } from '../route/ridepath.js';
import { portionsOnPath } from '../route/portions.js';
import { CAMERA_MODES, animCadence } from '../world/world.js';
import { rest } from '../world/again.js';
import { createWorld, goFirst, lost as fell, cardGone, stillThere } from './world3d.js';
import { qualityNow, NONE } from '../world/losses.js';
import { preloadTrees } from '../world/trees3d.js';
import { preloadGround } from '../world/ground.js';
import { preloadRider } from '../world/rider.js';
import { loadGeoData } from '../world/geodata.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum, fmtKm } from '../ui/format.js';
import { drawProfile, drawMinimap, fitCanvas } from '../ui/charts.js';
import { attachProfileHover, hideProfileHover, gradeTxt } from '../ui/profilehover.js';
import { openReliefDownload } from './reliefui.js';
import { openSetup } from './setup.js';
import { perf } from '../perf/perf.js';
import { startPerf, stopPerf } from '../perf/session.js';
import { loadingScreen } from '../ui/loading.js';
import { qualityBadge } from '../ui/quality.js';
import { change, changeAt, choice, dayAt, rideIn } from '../ride/daylight.js';
import { lookOutside, spotOf } from '../ride/outside.js';
import { dayPanel, nextHour } from '../ui/daypick.js';
import { fxSelect } from '../ui/effects.js';
import { placeSound } from '../audio/place.js';
import { soundPanel } from '../ui/soundpick.js';

const SPEEDS = [15, 30, 60, 120, 200]; // km/h
const NEAR = 320; // m of ground that must be there before the rider is shown at a place
const FINE = 28; // (Photo HD: how many drawings make it)
// How large it is: what the memory of the computer allows; smaller for good once
// the graphics card gave up on one.
const SMALLER = 'cyclo:photo', SIZES = [3840, 2560, 1920];
const photoWidth = () => SIZES[Math.min(SIZES.length - 1, (navigator.deviceMemory >= 16 ? 0 : 1) + (+localStorage.getItem(SMALLER) || 0))];
const WAIT = 20000; // ms, at most, for the landscape of a new place
const hop = (e, m) => (e.shiftKey ? 10 * m : m);

// onExit(then): then is what comes next, once the screen before is back
// opts: at (m): where it was; tour: the stretches of a session [{ start, end, name, kind, length }],
//   shown instead of the portions; ride(): what « Rouler » does then
export async function openPreview(root, routeId, onExit, opts = {}) {
  perf.screen('apercu');
  const S = state.settings;
  const doc = await api.routes.get(routeId).catch(() => null);
  let path = null;
  try {
    if (!doc) throw new Error('Parcours introuvable');
    path = new RidePath(new Route(doc), {});
  } catch (e) {
    toast(e.message, 'error');
    return onExit();
  }
  const { route } = path, L = path.total;
  root.innerHTML = `
  <div class="ride-screen pv">
    <div class="world-box" id="pWorld"></div>
    <div class="hud">
      <div class="glass pv-top">
        <div class="hud-route-name" title="${esc(doc.name)}">${esc(doc.name)}</div>
        <div class="muted small">Aperçu · rien n’est enregistré</div>
        <div class="pv-now"><small>km</small><b id="pKm">0,00</b><small>/ ${fmtNum(L / 1000, 2)}</small></div>
        <div class="pv-facts"><span>Altitude <b id="pAlt"></b></span><span>Pente <span id="pGrade"></span></span></div>
        <div class="pv-in" id="pIn"></div>
        <div class="pv-relief" id="pRelief" hidden></div>
      </div>
      <div class="glass pv-help" id="pHelp"><b>Cliquez sur le profil ou la carte</b> pour aller où vous voulez · <b>glissez dans l’image</b> pour regarder autour · <b>molette</b> pour zoomer</div>
      <canvas class="glass hud-map" id="pMap" title="Cliquez pour aller à cet endroit"></canvas>
      <button class="q-badge hud-q" id="pQ" hidden></button>
      <div class="glass hud-bottom"><canvas id="pProfile"></canvas></div>
      <div class="hud-controls">
        <button class="ctrl" id="pBack10" title="Reculer de 100 m (←, avec Maj : 1 km)">${icon('prev', 18)}</button>
        <button class="ctrl" id="pPlay" title="Avancer tout seul (Espace)">${icon('play', 20)}</button>
        <button class="ctrl" id="pFwd10" title="Avancer de 100 m (→, avec Maj : 1 km)">${icon('next', 18)}</button>
        <select class="ctrl-select" id="pSpeed" title="Vitesse">${SPEEDS.map((v) => `<option value="${v}"${v === 30 ? ' selected' : ''}>${v} km/h</option>`).join('')}</select>
        <select class="ctrl-select" id="pCam" title="Caméra (C)">${CAMERA_MODES.map((c) => `<option value="${c.id}">${c.label}</option>`).join('')}<option value="free">Libre (souris)</option></select>
        <select class="ctrl-select" id="pFx"></select>
        <select class="ctrl-select" id="pGo" title="Aller à une portion" style="max-width:190px"></select>
        <button class="ctrl" id="pDay"></button>
        <button class="ctrl" id="pSound"></button>
        <button class="ctrl" id="pPhoto" title="Photo HD : l’image affichée, bien plus fine que l’écran (P)">${icon('photo', 18)}</button>
        <button class="ctrl" id="pBare" title="Cacher les panneaux (H)">${icon('eye', 18)}</button>
        <button class="ctrl" id="pFull" title="Plein écran (F11)">${icon('expand', 18)}</button>
        <button class="ctrl" id="pRide">${icon('bike', 18)} Rouler</button>
        <button class="ctrl danger" id="pClose" title="Fermer (Échap)">${icon('x', 18)} Fermer</button>
      </div>
      <div class="pv-veil" id="pVeil"><div><span>Le décor se construit…</span><div class="progress"><div class="bar" id="pVeilBar"></div></div></div></div>
    </div>
  </div>`;
  const $ = (q) => root.querySelector(q);

  // ------------------------------------------------- the landscape ---
  const load = loadingScreen($('.ride-screen'), doc.name);
  const notFirst = goFirst();
  const leave = () => {
    notFirst();
    load.close();
    root.innerHTML = '';
    onExit();
  };
  const lastWorld = await stillThere(route); // (see ride.js)
  preloadTrees();
  preloadGround(S.graphics.quality, route).catch(() => {});
  const geo = (lastWorld && lastWorld.geo) || await loadGeoData(route, { settings: S, onProgress: (a, b) => load.show((0.12 * a) / b, 'Chargement du relief et des photos') });
  load.show(0.12, 'Chargement des images');
  await Promise.all([preloadTrees(), preloadGround(qualityNow(S.graphics.quality), route), preloadRider(qualityNow(S.graphics.quality), riderLook(S).model)]);
  if (load.stopped) return leave();
  load.show(0.15, 'Tracé de la route');
  await load.painted();
  S.graphics.day = await lookOutside(api.weather.along, spotOf(route), S.graphics.day, (text) => toast(text, 'warn', 7000));
  rideIn(route);
  const light = dayAt([changeAt(0, S.graphics.day)], 0);
  const world = await createWorld($('#pWorld'), path, { quality: S.graphics.quality, cameraMode: 'chase', colors: riderLook(S), geo, wait: true, day: light }, leave, load.part(0.15, 0.18), () => load.stopped);
  if (!world) return load.close();
  let down = !!world.lost, reopen = null; // (down: the graphics card lost everything)
  world.onLost = () => {
    down = true;
    if (reopen) reopen(true);
  };
  const between = (v) => Math.max(0, Math.min(L, v));
  let s = between(opts.at || 0), want = s; // (m: where the rider is, where he is asked to be)
  world.setState(s, 0, 0, 0);
  if (!load.stopped) await world.prepare(load.part(0.18, 1), () => load.stopped);
  if (load.stopped) {
    rest(world, path);
    return leave();
  }
  load.close();
  startPerf('apercu', world, { longueur: path.cycleLength, boucle: false });

  // ------------------------------------------------------ the place ---
  const prof = path.profile(1200), portions = opts.tour || portionsOnPath(path, doc);
  const bands = portions.map((q) => ({ start: q.start, end: q.end, name: q.name, kind: q.kind }));
  let playing = false, holding = false, askedAt = 0, covered = 0, moved = true;
  const setPlaying = (on) => {
    playing = on;
    $('#pPlay').innerHTML = icon(on ? 'pause' : 'play', 20);
  };
  const go = (v) => {
    want = between(v);
    askedAt = performance.now();
    moved = true;
  };
  const step = (m) => go(want + m);
  $('#pPlay').onclick = () => {
    if (!playing && want >= L) go(0);
    setPlaying(!playing);
  };
  $('#pBack10').onclick = (e) => step(-hop(e, 100));
  $('#pFwd10').onclick = (e) => step(hop(e, 100));
  $('#pSpeed').onchange = (e) => e.target.blur();
  const list = $('#pGo');
  list.innerHTML = `<option value="">Aller à…</option><option value="0">Départ</option>${portions.map((q) => `<option value="${q.start}">km ${fmtNum(q.start / 1000, 1)} · ${esc(q.name)}</option>`).join('')}<option value="${L}">Arrivée</option>`;
  list.onchange = () => {
    if (list.value !== '') go(+list.value);
    list.value = '';
    list.blur();
  };

  const strip = $('#pProfile'), map = $('#pMap');
  attachProfileHover(strip, () => ({ prof, sections: bands }));
  const signs = S.graphics.signs === false ? [] : await signsOf(route), signsS = signsOnPath(path, signs);
  strip.style.cursor = '';
  const along = (e) => {
    const r = strip.getBoundingClientRect();
    go(((e.clientX - r.left) / r.width) * L);
  };
  strip.onpointerdown = (e) => {
    if (e.button) return;
    holding = true;
    strip.setPointerCapture(e.pointerId);
    along(e);
  };
  strip.onpointermove = (e) => {
    if (holding) along(e);
  };
  strip.onpointerup = strip.onpointercancel = () => (holding = false);
  strip.addEventListener('wheel', (e) => {
    e.preventDefault();
    step(-Math.sign(e.deltaY) * hop(e, 20));
  }, { passive: false });
  // (the point of the route nearest to the click; the map is laid out as in drawMinimap)
  const onMap = (e) => {
    const w = map.clientWidth, h = map.clientHeight, r = map.getBoundingClientRect(), pad = Math.min(w, h) * 0.08, sx = route.maxX - route.minX || 1, sz = route.maxZ - route.minZ || 1;
    const k = Math.min((w - 2 * pad) / sx, (h - 2 * pad) / sz), x = route.minX + (e.clientX - r.left - map.clientLeft - (w - sx * k) / 2) / k, z = route.minZ + (e.clientY - r.top - map.clientTop - (h - sz * k) / 2) / k;
    let best = 0, d = Infinity;
    for (let i = 0; i < route.n; i++) {
      const q = (route.x[i] - x) ** 2 + (route.z[i] - z) ** 2;
      if (q < d) [d, best] = [q, i];
    }
    go(best * route.ds - path.start);
  };
  map.onpointerdown = (e) => {
    if (e.button) return;
    holding = true;
    map.setPointerCapture(e.pointerId);
    onMap(e);
  };
  map.onpointermove = (e) => {
    if (holding) onMap(e);
  };
  map.onpointerup = map.onpointercancel = () => (holding = false);

  // -------------------------------------------------------- the eye ---
  const box = $('#pWorld'), hud = $('.hud'), cam = $('#pCam');
  hud.style.pointerEvents = 'none';
  const helped = () => $('#pHelp').classList.add('gone');
  const helpEnds = setTimeout(helped, 14000);
  let grip = null;
  const turned = () => {
    cam.value = world.cameraMode;
    moved = true;
  };
  box.onpointerdown = (e) => {
    if (e.button > 2) return;
    grip = [e.clientX, e.clientY];
    box.setPointerCapture(e.pointerId);
    box.classList.add('held');
  };
  box.onpointermove = (e) => {
    if (!grip) return;
    const dx = e.clientX - grip[0], dy = e.clientY - grip[1];
    if (!dx && !dy) return;
    grip = [e.clientX, e.clientY];
    // (in the view of the rider the landscape follows the hand)
    const k = world.cameraMode === 'fpv' ? -0.003 : 0.005;
    world.goRound(dx * k, dy * k * (k < 0 ? -1 : 1));
    helped();
    turned();
  };
  box.onpointerup = box.onpointercancel = () => {
    grip = null;
    box.classList.remove('held');
  };
  box.oncontextmenu = (e) => e.preventDefault();
  box.addEventListener('wheel', (e) => {
    e.preventDefault();
    world.goRound(0, 0, Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * 0.0014));
    turned();
  }, { passive: false });
  const setCamera = (id) => {
    world.setCameraMode(id);
    turned();
  };
  cam.value = 'chase';
  cam.onchange = () => {
    setCamera(cam.value);
    cam.blur();
  };
  const nextFx = fxSelect($('#pFx')), turnSounds = soundPanel($('#pSound'), 'S');
  const bare = () => {
    const off = $('.pv').classList.toggle('bare');
    if (off) toast('Panneaux cachés : touche H pour les remettre.', 'info', 3500);
    hideProfileHover();
  };
  $('#pBare').onclick = (e) => {
    e.currentTarget.blur();
    bare();
  };
  const setLight = (c) => {
    S.graphics.day = choice({ ...c, pace: choice(S.graphics.day).pace });
    state.save();
    world.setDay(dayAt([changeAt(0, S.graphics.day)], 0), true);
    moved = true;
  };
  const day = dayPanel($('#pDay'), () => S.graphics.day, setLight, { pace: false, key: 'J', spot: () => spotOf(route), note: 'La prochaine sortie aura cette lumière.' });
  $('#pFull').onclick = () => api.app.toggleFullscreen();

  const onKey = (e) => {
    if (document.querySelector('.modal-back') || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    if (k === ' ') $('#pPlay').click();
    else if (k === 'arrowright' || k === 'arrowup') step(hop(e, k === 'arrowup' ? 10 : 100));
    else if (k === 'arrowleft' || k === 'arrowdown') step(-hop(e, k === 'arrowdown' ? 10 : 100));
    else if (k === 'home') go(0);
    else if (k === 'end') go(L);
    else if (k === 'c') setCamera(CAMERA_MODES[(CAMERA_MODES.findIndex((c) => c.id === world.cameraMode) + 1) % CAMERA_MODES.length].id);
    else if (k === 'x') nextFx();
    else if (k === 's') toast(turnSounds() ? 'Sons du décor' : 'Sons du décor coupés', 'info', 1800);
    else if (k === 'p') $('#pPhoto').click();
    else if (k === 'h') bare();
    else if (k === 'j') {
      const c = { ...choice(S.graphics.day), real: false, hour: nextHour(dayAt([changeAt(0, S.graphics.day)], 0).hour) };
      setLight(c);
      day.paint(c);
      day.again();
    }
    else if (k === 'escape') {
      if ($('.pv').classList.contains('bare')) bare();
      else close();
    } else return;
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey);

  // A picture of what the eye sees, larger and finer than the screen: the same
  // place is drawn until nothing in it gets finer. The loop waits meanwhile.
  let taking = false, shotAt = -1e9, last = performance.now(), closed = false;
  const over = () => closed || down || !world.renderer || world.renderer.getContext().isContextLost();
  // (one drawing at a time for the graphics card, never a long list of them)
  const drawn = async () => {
    const gl = world.renderer.getContext(), f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    do await new Promise((r) => setTimeout(r, 2));
    while (!over() && gl.clientWaitSync(f, 0, 0) === gl.TIMEOUT_EXPIRED);
    if (!over()) gl.deleteSync(f);
  };
  const takePhoto = async () => {
    if (taking || covered || closed || down) return;
    taking = true;
    setPlaying(false);
    const b = $('#pPhoto'), w = photoWidth(), h = Math.round((w * box.clientHeight) / box.clientWidth / 2) * 2;
    b.disabled = true;
    $('.pv').classList.add('taking');
    const c = document.createElement('canvas');
    try {
      await world.terrain.whenDraped(6000);
      world.beginExport(w, h);
      world.finest = true;
      world.setState(s, 0, 0, 0);
      const t0 = performance.now();
      for (let i = 0; i < FINE && !(i > 7 && performance.now() - t0 > 9000); i++) {
        world.update(0, { sync: true });
        world.render();
        await drawn();
        if (over()) return;
      }
      world.render(); // (the canvas only holds it just after it was drawn)
      c.width = w;
      c.height = h;
      c.getContext('2d', { alpha: false }).drawImage(world.canvas, 0, 0, w, h);
      if (over()) return;
      world.endExport();
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
      if (!blob) throw new Error('l’image n’a pas pu être écrite');
      const file = await api.photos.view(`${doc.name} km ${fmtNum(s / 1000, 1)}`, new Uint8Array(await blob.arrayBuffer()));
      if (file) toast(`Photo HD enregistrée ✓ ${w} × ${h}`, 'ok', 8000, { label: 'Ouvrir le dossier', run: () => api.shell.reveal(file) });
    } catch (e) {
      toast(`Photo impossible : ${e.message}`, 'error', 8000);
    } finally {
      c.width = c.height = 0;
      taking = false;
      shotAt = performance.now(); // (the card says a little later that it gave up)
      if (!closed) {
        if (!over() && world.exportSize) world.endExport();
        $('.pv').classList.remove('taking');
        b.disabled = false;
        moved = true;
        last = performance.now();
      }
    }
  };
  $('#pPhoto').onclick = (e) => {
    e.currentTarget.blur();
    void takePhoto();
  };

  // ------------------------------------------------------- pictures ---
  const quality = qualityBadge($('#pQ'), 'À l’arrêt, tout le décor est dessiné en détail ; quand le cycliste avance, vous voyez l’image exacte d’une sortie.');
  const placeOf = (v) => path.sample(v, {});
  // Is the ground there? (Otherwise the rider would be shown over a hole.)
  const there = (v) => {
    const p = placeOf(v);
    return world.terrain.there(p.x, p.z, NEAR);
  };
  let figuresAt = 0, figuresKey = '';
  const figures = () => {
    const sizes = [strip, map].map((c) => [c.clientWidth, c.clientHeight]).join(), key = `${want.toFixed(1)} ${sizes}`;
    if (key === figuresKey) return;
    figuresKey = key;
    const q = placeOf(want), at = portions.findLast((p) => want >= p.start && want < p.end);
    $('#pKm').textContent = fmtNum(want / 1000, 2);
    $('#pAlt').textContent = `${fmtNum(path.elevationAt(want))} m`;
    $('#pGrade').innerHTML = gradeTxt(q.grade);
    $('#pIn').textContent = at ? `${at.name} · ${fmtKm(at.length, at.length < 995 ? 2 : 1)}` : '';
    if ($('.pv').classList.contains('bare')) return void (figuresKey = '');
    const a = fitCanvas(strip), ctx = strip.getContext('2d');
    ctx.clearRect(0, 0, a.w, a.h);
    drawProfile(ctx, 0, 0, a.w, a.h, prof, want, { sections: bands, foot: 5 * a.dpr, whole: true, labels: true, labelSize: 11 * a.dpr, signs: signsS });
    const b = fitCanvas(map), c2 = map.getContext('2d');
    c2.clearRect(0, 0, b.w, b.h);
    drawMinimap(c2, 0, 0, b.w, b.h, route, q.d, { range: [path.start, path.end], signs });
  };
  const veil = (on) => {
    covered = on ? performance.now() : 0;
    $('#pVeil').classList.toggle('on', on);
    $('#pVeilBar').style.width = '0%';
  };
  let raf = 0, calm = last, drawnAt = 0, sizeKey = '';
  const loop = () => {
    raf = requestAnimationFrame(loop);
    if (taking) return;
    perf.frame(world.s, s, !playing);
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000), v = +$('#pSpeed').value / 3.6;
    last = now;
    if (want !== s) {
      // To another place: at once when its ground is there; else, when the hand
      // rests, behind a veil while the landscape is made.
      const ready = there(want);
      if (ready || !holding || now - askedAt > 250) {
        s = want;
        world.snap();
        if (!ready) veil(true);
      }
    } else if (playing && !covered) {
      s = want = s + v * dt;
      if (s >= L) {
        s = want = L;
        setPlaying(false);
      }
    }
    const runs = playing && !covered;
    world.setState(s, runs ? v : 0, runs ? animCadence(85) : 0, runs ? 200 : 0);
    const size = `${world.canvas.width} ${world.canvas.height}`;
    if (runs || moved || holding || grip || covered || size !== sizeKey) calm = now;
    sizeKey = size;
    moved = false;
    const calmFor = now - calm, still = calmFor > 700;
    world.finest = still;
    world.update(still ? 0 : dt);
    if (covered) {
      const p = placeOf(s);
      world.terrain.update(p.x, p.z, 24, 24); // (nothing else to do meanwhile)
      const part = world.terrain.share(p.x, p.z, 2 * NEAR);
      $('#pVeilBar').style.width = `${Math.round(part * 100)}%`;
      if (part > 0.995 || (now - covered > WAIT && there(s))) {
        world.snap();
        world.render(); // (the first picture of a place is the longest)
        veil(false);
      }
    } else if (!still || calmFor < 4000 || now - drawnAt > (calmFor < 12000 ? 250 : 1500)) {
      // (a still picture gets finer for a while; then only the photographs of the
      // ground may still come)
      drawnAt = now;
      perf.draw();
      world.render();
      perf.drawEnd();
    }
    perf.begin('incrustation');
    if (now - figuresAt >= 60) {
      figuresAt = now;
      figures();
      quality(world.shown);
    }
    perf.end('incrustation');
    perf.frameEnd();
  };
  raf = requestAnimationFrame(loop);
  // (what one hears there; while he stands still, only the place)
  const sounds = placeSound({ world: () => (down ? null : world), ride: () => ({ v: playing && !covered ? +$('#pSpeed').value / 3.6 : 0, rest: taking || closed }) });

  // -------------------------------------------------------- the end ---
  const cleanup = () => {
    closed = true;
    sounds.close(0.8);
    clearTimeout(helpEnds);
    hideProfileHover();
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
    stopPerf();
    root.innerHTML = '';
    rest(world, path).then(notFirst);
  };
  const close = (then) => {
    if (closed) return;
    cleanup();
    onExit(then);
  };
  reopen = (wasLost) => {
    if (closed) return;
    // (lost over a photo, far larger than the game: the photo is to blame, not the
    // quality of the landscape)
    const shot = wasLost && (taking || performance.now() - shotAt < 8000) && (+localStorage.getItem(SMALLER) || 0) < SIZES.length - 1;
    if (shot) {
      localStorage.setItem(SMALLER, (+localStorage.getItem(SMALLER) || 0) + 1);
      toast('Photo trop grande pour la carte graphique : la prochaine sera plus petite.', 'info', 9000);
    }
    const todo = wasLost && !shot ? fell(world, 'aperçu') : 0;
    cleanup();
    if (todo !== NONE) return openPreview(root, routeId, onExit, { ...opts, at: want });
    onExit();
    cardGone();
  };
  $('#pClose').onclick = () => close();
  $('#pRide').onclick = () => close(opts.tour ? undefined : () => openSetup(routeId)); // (a session: back to it, it has its own « Rouler »)
  // the real relief and the photographs of this route, when they are not there yet
  if (!doc.terrain && doc.source !== 'demo') {
    const el = $('#pRelief');
    el.innerHTML = `<b>Décor généré.</b> Le relief réel et les photos aériennes montrent les vrais paysages.<br><button class="btn sm primary">${icon('download', 14)} Relief réel et photos</button>`;
    el.hidden = false;
    el.querySelector('button').onclick = () => {
      setPlaying(false);
      openReliefDownload(routeId, { onDone: (changed) => changed && reopen() });
    };
  }
  if (down) reopen(true);
}
