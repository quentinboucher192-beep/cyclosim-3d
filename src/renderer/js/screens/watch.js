// The side of the road: a member of my clan rides, and I watch them in 3D, on their
// road, with the figures they let their clan see (js/cloud/onstage.js), and I send
// emojis. Nothing is recorded here.
import { api } from '../api.js';
import { state } from '../state.js';
import { Route } from '../route/route.js';
import { RidePath } from '../route/ridepath.js';
import { CAMERA_MODES, animCadence, worldsGone } from '../world/world.js';
import { createWorld, goFirst, lost as fell, cardGone } from './world3d.js';
import { qualityNow, NONE } from '../world/losses.js';
import { preloadTrees } from '../world/trees3d.js';
import { preloadGround } from '../world/ground.js';
import { preloadRider } from '../world/rider.js';
import { loadGeoData } from '../world/geodata.js';
import { rideClock } from '../world/signals.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum, fmtTime } from '../ui/format.js';
import { drawProfile, drawMinimap, fitCanvas } from '../ui/charts.js';
import { gradeTxt } from '../ui/profilehover.js';
import { perf } from '../perf/perf.js';
import { startPerf, stopPerf } from '../perf/session.js';
import { loadingScreen } from '../ui/loading.js';
import { qualityBadge } from '../ui/quality.js';
import { changeAt, dayAt, rideIn } from '../ride/daylight.js';
import { lookOutside, spotOf } from '../ride/outside.js';
import { cheers, emojiBar, EMOJIS } from '../ui/cheers.js';
import { openStand } from '../cloud/standlink.js';
import { unpackPoints } from '../cloud/pack.js';
import { lengths } from '../cloud/mask.js';

const FAR = 90, NEAR = 260, WAIT = 20000; // m: beyond, it is another place; ground that must be there; ms at most for it
const LATE = 6000; // ms without news while they ride: said on the screen

// id: the member who rides; onExit(): back to the screen before
export async function openWatch(root, id, onExit) {
  let stand = null;
  try {
    stand = await openStand(id);
  } catch (e) {
    toast(e.message, 'info', 6000);
    return onExit();
  }
  perf.screen('apercu');
  const S = state.settings, c = stand.card, points = unpackPoints(c.points);
  // what is known of them: [m on this road, m/s, turns a minute, state, watts, beats, metres ridden, sec, hidden + 2 back, when]
  let at = null, on = false, over = '', eyes = [];
  const leave = () => {
    stand.close();
    root.innerHTML = '';
    onExit();
  };
  let path = null;
  try {
    path = new RidePath(new Route({ id: `live-${id}`, name: c.route, points }), c.look.back ? { mode: 'outback', laps: Infinity } : {});
  } catch (e) {
    toast(e.message, 'error');
    return leave();
  }
  const { route } = path, L = route.length, back = !!c.look.back;
  root.innerHTML = `
  <div class="ride-screen pv watch">
    <div class="world-box" id="wWorld"></div>
    <div class="hud">
      <div class="glass pv-top watch-top">
        <div class="watch-who"><i class="gr-shirt" style="background:${/^#[0-9a-f]{6}$/i.test(c.shirt || '') ? c.shirt : '#9aa7c7'}"></i><b>${esc(c.name)}</b><span class="live-dot" id="wLive">En direct</span></div>
        <div class="muted small" title="${esc(c.route)}">${esc(c.route)}${c.look.sim ? ' · simulateur' : ''}</div>
        <div class="watch-fig"><div><b id="wV">–</b><small>km/h</small></div><div id="wWbox" hidden><b id="wW">–</b><small>watts</small></div><div><b id="wC">–</b><small>tr/min</small></div><div id="wHbox" hidden><b id="wH">–</b><small>bpm</small></div></div>
        <div class="pv-facts"><span>Roulé <b id="wM">–</b> km</span><span>Temps <b id="wT">–</b></span></div>
        <div class="pv-facts"><span>Pente <span id="wG">–</span></span><span>Altitude <b id="wA">–</b> m</span></div>
        <div class="muted small" id="wEyes"></div>
      </div>
      <div class="glass watch-say" id="wSay" role="status" hidden></div>
      <canvas class="glass hud-map" id="wMap"></canvas>
      <button class="q-badge hud-q" id="wQ" hidden></button>
      <div class="glass hud-bottom"><canvas id="wProfile"></canvas></div>
      ${emojiBar()}
      <div class="hud-controls">
        <select class="ctrl-select" id="wCam" title="Caméra (C)">${CAMERA_MODES.map((m) => `<option value="${m.id}">${m.label}</option>`).join('')}<option value="free">Libre (souris)</option></select>
        <button class="ctrl" id="wFull" title="Plein écran (F11)">${icon('expand', 18)}</button>
        <button class="ctrl danger" id="wClose" title="Fermer (Échap)">${icon('x', 18)} Fermer</button>
      </div>
      <div class="pv-veil" id="wVeil"><div><span>Le décor se construit…</span><div class="progress"><div class="bar" id="wVeilBar"></div></div></div></div>
    </div>
  </div>`;
  const $ = (q) => root.querySelector(q), pop = cheers($('.hud'));

  // --------------------------------------------------------- the news ---
  const onNews = (e) => {
    const m = e.detail;
    if ('on' in m) on = !!m.on;
    if (m.at) at = m.at;
    if (m.eyes) eyes = m.eyes;
    if (m.e) pop(...m.e);
    if (m.end) over = `${c.name} a terminé sa sortie.`;
  };
  const onEnd = (e) => (over ||= e.detail || 'Le direct est fini.');
  onNews({ detail: stand.hello });
  stand.on.addEventListener('news', onNews);
  stand.on.addEventListener('end', onEnd);
  // (the length of this road as the rider measured it, before it was smoothed for the 3D)
  const shared = lengths(points).pop() || L;
  const place = () => (at ? (back && at[8] & 2 ? 2 * L - (at[0] / shared) * L : (at[0] / shared) * L) : 0);

  // ---------------------------------------------------- the landscape ---
  const load = loadingScreen($('.ride-screen'), `${c.name} · ${c.route}`), notFirst = goFirst();
  const quit = () => {
    notFirst();
    load.close();
    leave();
  };
  await worldsGone();
  preloadTrees();
  preloadGround(S.graphics.quality, route).catch(() => {});
  const geo = await loadGeoData(route, { settings: S, onProgress: (a, b) => load.show((0.12 * a) / b, 'Chargement du relief et des photos') });
  load.show(0.12, 'Chargement des images');
  await Promise.all([preloadTrees(), preloadGround(qualityNow(S.graphics.quality), route), preloadRider(qualityNow(S.graphics.quality), c.look.model)]);
  if (load.stopped) return quit();
  load.show(0.15, 'Tracé de la route');
  await load.painted();
  const day = await lookOutside(api.weather.along, spotOf(route), S.graphics.day, () => {});
  rideIn(route);
  const world = await createWorld($('#wWorld'), path, { quality: S.graphics.quality, cameraMode: 'chase', colors: { ...c.look, jersey: c.look.jersey || c.shirt || '#9aa7c7' }, geo, wait: true, day: dayAt([changeAt(0, day)], 0) }, quit, load.part(0.15, 0.18), () => load.stopped);
  if (!world) return load.close();
  let down = !!world.lost, reopen = null;
  world.onLost = () => {
    down = true;
    if (reopen) reopen();
  };
  const top = back ? 2 * L : L, between = (v) => Math.max(0, Math.min(top, v));
  let s = between(place());
  world.setState(s, 0, 0, 0);
  if (!load.stopped) await world.prepare(load.part(0.18, 1), () => load.stopped);
  if (load.stopped) {
    world.release();
    return quit();
  }
  load.close();
  startPerf('apercu', world, { longueur: path.cycleLength, boucle: false });

  // ---------------------------------------------------------- the eye ---
  const box = $('#wWorld'), cam = $('#wCam');
  let grip = null, closed = false;
  $('.hud').style.pointerEvents = 'none';
  const setCamera = (v) => {
    world.setCameraMode(v);
    cam.value = world.cameraMode;
  };
  cam.value = 'chase';
  cam.onchange = () => {
    setCamera(cam.value);
    cam.blur();
  };
  box.onpointerdown = (e) => {
    if (e.button > 2) return;
    grip = [e.clientX, e.clientY];
    box.setPointerCapture(e.pointerId);
  };
  box.onpointermove = (e) => {
    if (!grip) return;
    const k = world.cameraMode === 'fpv' ? -0.003 : 0.005, dx = e.clientX - grip[0], dy = e.clientY - grip[1];
    grip = [e.clientX, e.clientY];
    if (!dx && !dy) return;
    world.goRound(dx * k, dy * k * (k < 0 ? -1 : 1));
    cam.value = world.cameraMode;
  };
  box.onpointerup = box.onpointercancel = () => (grip = null);
  box.oncontextmenu = (e) => e.preventDefault();
  box.addEventListener('wheel', (e) => {
    e.preventDefault();
    world.goRound(0, 0, Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * 0.0014));
    cam.value = world.cameraMode;
  }, { passive: false });
  $('#wFull').onclick = () => api.app.toggleFullscreen();

  // ------------------------------------------------------- the emojis ---
  let nextAt = 0;
  const cheer = (k) => {
    const t = performance.now(), b = root.querySelector(`[data-e="${k}"]`);
    if (!EMOJIS[k] || t < nextAt) return;
    if (over || !on || !stand.say({ e: k })) return void toast(over || `${c.name} ne peut pas le recevoir pour l’instant.`, 'info', 3000);
    nextAt = t + 720; // (as many as the server lets through)
    pop('Vous', S.profile.jersey, k);
    b.classList.remove('sent');
    void b.offsetWidth;
    b.classList.add('sent');
  };
  $('.cheer-bar').onclick = (e) => {
    const b = e.target.closest('[data-e]');
    if (!b) return;
    b.blur();
    cheer(+b.dataset.e);
  };
  const onKey = (e) => {
    if (document.querySelector('.modal-back') || e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT' || e.ctrlKey || e.altKey || e.metaKey) return;
    const n = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (n) cheer(+n[1] - 1);
    else if (e.key.toLowerCase() === 'c') setCamera(CAMERA_MODES[(CAMERA_MODES.findIndex((q) => q.id === world.cameraMode) + 1) % CAMERA_MODES.length].id);
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey);

  // ---------------------------------------------------------- figures ---
  const quality = qualityBadge($('#wQ'), 'La qualité de l’image se choisit dans les Réglages.'), strip = $('#wProfile'), map = $('#wMap');
  const prof = new RidePath(route, {}).profile(1200), text = (q, v) => $(q).textContent !== v && ($(q).textContent = v), show = (q, yes) => $(q).hidden === yes && ($(q).hidden = !yes);
  let drawn = '';
  const said = () => {
    if (over) return over;
    if (!stand.connected) return 'Connexion perdue, on revient dès que possible…';
    if (!on) return at ? `${c.name} n’est plus connecté pour l’instant…` : `${c.name} arrive…`;
    if (!at) return 'En attente de sa position…';
    if (at[3] === 0) return `${c.name} n’est pas encore parti.`;
    if (at[3] === 2) return `${c.name} est en pause.`;
    if (at[3] === 3) return `${c.name} est à l’arrivée !`;
    if (at[8] & 1) return 'Ce bout du parcours reste privé.';
    return stand.time() - at[9] > LATE ? 'Sa position arrive en retard…' : '';
  };
  const figures = () => {
    const words = said(), run = at && at[3] === 1 && !over, d = path.locate(s, {}), here = path.sample(s, {});
    text('#wSay', words);
    show('#wSay', !!words);
    $('#wLive').classList.toggle('off', !on || !!over || !stand.connected);
    text('#wV', at ? fmtNum(run ? at[1] * 3.6 : 0, 1) : '–');
    text('#wC', at ? String(run ? at[2] : 0) : '–');
    show('#wWbox', !!at && at[4] !== null);
    show('#wHbox', !!at && at[5] !== null);
    if (at && at[4] !== null) text('#wW', String(run ? at[4] : 0));
    if (at && at[5] !== null) text('#wH', String(at[5]));
    text('#wM', at ? fmtNum(at[6] / 1000, 2) : '–');
    // (the seconds go on between two messages)
    text('#wT', at ? fmtTime(at[7] + (run && on ? Math.max(0, Math.min(10, (stand.time() - at[9]) / 1000)) : 0)) : '–');
    text('#wA', fmtNum(path.elevationAt(s)));
    const g = gradeTxt(here.grade);
    if ($('#wG').innerHTML !== g) $('#wG').innerHTML = g;
    text('#wEyes', eyes.length > 1 ? `${eyes.length} personnes regardent : ${eyes.map((x) => x[0]).slice(0, 6).join(', ')}${eyes.length > 6 ? '…' : ''}` : '');
    const key = `${d.d.toFixed(0)} ${strip.clientWidth} ${strip.clientHeight} ${map.clientWidth}`;
    if (key === drawn) return;
    drawn = key;
    const a = fitCanvas(strip), ctx = strip.getContext('2d');
    ctx.clearRect(0, 0, a.w, a.h);
    drawProfile(ctx, 0, 0, a.w, a.h, prof, d.d, { foot: 5 * a.dpr, whole: true, labels: true, labelSize: 11 * a.dpr });
    const b = fitCanvas(map), c2 = map.getContext('2d');
    c2.clearRect(0, 0, b.w, b.h);
    drawMinimap(c2, 0, 0, b.w, b.h, route, d.d, { range: [0, L] });
  };

  // --------------------------------------------------------- pictures ---
  const there = (v) => {
    const p = path.sample(v, {});
    return world.terrain.there(p.x, p.z, NEAR);
  };
  let raf = 0, last = performance.now(), figuresAt = 0, covered = 0, v = 0;
  const veil = (yes) => {
    covered = yes ? performance.now() : 0;
    $('#wVeil').classList.toggle('on', yes);
    $('#wVeilBar').style.width = '0%';
  };
  const lamps = rideClock(true);
  const loop = () => {
    raf = requestAnimationFrame(loop);
    // (a computer that draws slowly still follows them: their road is made in real time)
    const now = performance.now(), gone = Math.min(1, (now - last) / 1000), dt = Math.min(0.1, gone), run = !!at && at[3] === 1 && on && !over;
    last = now;
    perf.frame(world.s, s, !run);
    if (at) {
      // Where they must be by now: the last place, and the way made since then
      const since = Math.max(0, Math.min(4, (stand.time() - at[9]) / 1000)), want = between(place() + (run && !(at[8] & 1) ? at[1] * since : 0)), gap = want - s;
      if (Math.abs(gap) > FAR) {
        s = want;
        v = run ? at[1] : 0;
        world.snap();
        if (!there(s)) veil(true);
      } else {
        // (the wheels turn as fast as they really roll, a little more or less to meet them; more
        // when far: a rider whose computer is out of breath rolls slower than the clock)
        const most = 2.5 + 0.25 * Math.max(0, Math.abs(gap) - 8);
        const to = run && !(at[8] & 1) ? Math.max(0, at[1] + Math.max(-most, Math.min(most, gap * 0.6))) : Math.abs(gap) > 0.5 ? Math.max(0, Math.min(6, gap)) : 0;
        v += (to - v) * (1 - Math.exp(-gone * 4));
        if (v < 0.03) v = 0;
        s = between(s + v * gone);
      }
    }
    const rolls = v > 0.4;
    world.setState(s, rolls ? v : 0, run && rolls ? animCadence(at[2], at[4] ?? 180) : 0, run ? at[4] ?? 180 : 0, at ? at[5] : null, at ? lamps(at[7] + 0.5 + (run ? Math.max(0, Math.min(10, (stand.time() - at[9]) / 1000)) : 0), dt, run) : null); // (whole seconds came)
    world.update(dt);
    if (covered) {
      const p = path.sample(s, {});
      world.terrain.update(p.x, p.z, 24, 24);
      const part = world.terrain.share(p.x, p.z, 2 * NEAR);
      $('#wVeilBar').style.width = `${Math.round(part * 100)}%`;
      if (part > 0.995 || (now - covered > WAIT && there(s))) {
        world.snap();
        world.render();
        veil(false);
      }
    } else {
      perf.draw();
      world.render();
      perf.drawEnd();
    }
    if (now - figuresAt > 150) {
      figuresAt = now;
      figures();
      quality(world.shown);
    }
    perf.frameEnd();
  };
  raf = requestAnimationFrame(loop);

  // ---------------------------------------------------------- the end ---
  function cleanup() {
    closed = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
    stand.on.removeEventListener('news', onNews);
    stand.on.removeEventListener('end', onEnd);
    stand.close();
    stopPerf();
    root.innerHTML = '';
    if (window.__cycloWatch === inspected) delete window.__cycloWatch;
    return world.release().then(notFirst);
  }
  function close() {
    if (closed) return;
    cleanup();
    onExit();
  }
  reopen = () => {
    if (closed) return;
    const todo = fell(world, 'en regardant quelqu’un');
    cleanup();
    if (todo !== NONE) return void openWatch(root, id, onExit);
    onExit();
    cardGone();
  };
  $('#wClose').onclick = close;
  const inspected = { get s() { return s; }, get v() { return v; }, get at() { return at; }, get eyes() { return eyes; }, get place() { return place(); }, stand, cheer };
  window.__cycloWatch = inspected; // inspected by the automated tests
  if (down) reopen();
}
