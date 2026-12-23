// One recording, from the first picture of a ride (or of a replay) to its end:
// starts and stops the measures, gives the recorder what only comes later (the
// long pictures of the browser, the main process), writes the figures from
// time to time so that a crash leaves its trace too.
import { api } from '../api.js';
import { state } from '../state.js';
import { app } from '../ctx.js';
import { perf } from './perf.js';
import { CardTimer, spyGL, cardString } from './gpu.js';
import { watchWorld } from './worldparts.js';
import { GenSong } from '../audio/gen.js';
import { Recorder } from './recorder.js';
import { longPictures, watching, noteError, flush } from './watch.js';

const FIRST_SAVE = 15000, SAVE = 60000, PULSE = 5000; // ms
let current = null;

// kind: 'sortie' or 'replay'; info: { longueur (m), boucle, session (of the ride) }
export function startPerf(kind, world, info = {}) {
  stopPerf();
  if (!watching()) return;
  try {
    current = new Session(kind, world, info);
  } catch (e) {
    perf.stop();
    console.warn('perf', e);
  }
}

// (before the 3D world is taken apart)
export function stopPerf() {
  const c = current;
  current = null;
  if (!c) return;
  try {
    c.stop();
  } catch (e) {
    console.warn('perf', e);
  }
}

const MB = 1048576;

class Session {
  constructor(kind, world, info) {
    this.id = 'p' + Date.now().toString(36);
    this.world = world;
    this.undo = [];
    this.pulses = [];
    this.meter = 0; // time spent here (ms)
    const gl = world.renderer.getContext(), mem = performance.memory;
    const rec = (this.rec = new Recorder({ heap: mem ? () => performance.memory.usedJSHeapSize / MB : null }));
    rec.info = world.renderer.info;
    rec.timer = new CardTimer(gl);
    const auto = rec.info.autoReset;
    this.undo.push(() => (rec.info.autoReset = auto));
    this.undo.push(() => rec.timer.dispose());
    this.undo.push(spyGL(gl));
    const parts = watchWorld(world);
    this.undo.push(parts.undo);
    // the timers of the ride, measured from here too
    for (const [o, method, part, tally] of [
      [info.session, '_tick', 'physique'],
      [app.devices, '_controlTick', 'bluetooth'],
      [app.devices, '_emit', 'bluetooth', 'messages'],
      [GenSong.prototype, '_step', 'son'],
    ]) {
      const back = o ? perf.wrap(o, method, part, tally) : null;
      if (back) this.undo.push(back);
      else if (o) parts.missing.push(method);
    }
    rec.signs.long = longPictures;
    rec.hidden = rec.away = document.hidden;
    const on = (target, type, fn) => {
      target.addEventListener(type, fn);
      this.undo.push(() => target.removeEventListener(type, fn));
    };
    // what the system does with the window is not a slowdown of the ride
    const moved = (what) => () => {
      const w = rec.signs.window;
      w.push({ t: performance.now(), what });
      if (w.length > 40) w.shift();
    };
    // (the application is closed in the middle: this is an end too)
    on(window, 'pagehide', () => stopPerf());
    on(window, 'resize', moved('taille'));
    on(window, 'blur', moved('quittee'));
    on(window, 'focus', moved('revenue'));
    on(document, 'fullscreenchange', moved('plein ecran'));
    const shown = (yes) => {
      rec.hidden = !yes;
      if (rec.hidden) rec.away = true;
      moved('visible')();
    };
    on(document, 'visibilitychange', () => shown(!document.hidden));
    this.undo.push(api.perf.onShown(shown));
    on(world.canvas || gl.canvas, 'webglcontextlost', () => perf.on && noteError('3d', 'Contexte WebGL perdu : la carte graphique a arrêté la 3D'));
    const S = state.settings, d = app.devices, geo = world.field && world.field.geo;
    this.meta = {
      id: this.id,
      genre: kind,
      debut: new Date().toISOString(),
      preparation_ms: Math.round(performance.now() - perf.screenAt), // from the click to the first picture
      chargement: world.loaded || null, // (its parts, in ms: see world/warmup.js)
      carte: cardString(gl),
      mesure_carte: !!rec.timer.ext,
      mesures_absentes: parts.missing,
      reglages: {
        qualite: S.graphics.quality,
        camera: kind === 'sortie' ? S.graphics.camera : 'chase',
        rendu_logiciel: !!S.graphics.softwareGL,
        musique: !!S.music.enabled,
        appareils: d ? Object.keys(d.slots).filter((r) => d.slots[r].status === 'connected') : [], // (their kinds, never their names)
        simulateur: !!(d && d.simulator),
      },
      parcours: {
        longueur_m: Math.round((info.longueur || 0) / 100) * 100,
        boucle: !!info.boucle,
        relief: !!geo,
        photos: geo && geo.photo ? geo.photo.map((l) => l.z) : [],
        batiments: (geo && geo.nBuildings) || 0,
        routes: (geo && geo.roads && geo.roads.length) || 0,
        eau: (geo && geo.water && geo.water.length) || 0,
      },
    };
    const now = performance.now();
    this.image = imageSize(world, gl);
    this.pulseAt = now;
    this.savedAt = now - SAVE + FIRST_SAVE;
    perf.start(rec);
    this.begun = api.perf.start(this.id, this.meta).then((r) => rec.setScreen(r && r.hz)).catch((e) => console.warn('perf', e));
    this.timer = setInterval(() => this.tick(), 1000);
    this.pulse(now);
  }

  // Once a second, between two pictures.
  tick() {
    const now = performance.now();
    try {
      const rec = this.rec, first = rec.pending[0];
      this.image = imageSize(this.world, this.world.renderer.getContext());
      rec.settle(now);
      if (now - this.pulseAt > PULSE || (first && this.pulseAt < first.end)) this.pulse(now);
      if (now - this.savedAt > SAVE) {
        this.savedAt = now;
        // at a quiet moment (or a little later, whatever happens)
        requestIdleCallback(() => this.write(), { timeout: 8000 });
      }
    } catch (e) {
      perf._fail(e);
    }
    this.rec.toolMs += performance.now() - now;
  }

  // The state of the computer, asked to the main process.
  async pulse(now) {
    this.pulseAt = now;
    try {
      const r = await api.perf.pulse();
      if (!r || !this.world) return;
      const g = this.rec.signs, i = this.world.renderer.info, t = performance.now();
      for (const b of r.blocages || []) g.main.push({ at: b.at - performance.timeOrigin, ms: b.ms, canal: b.canal });
      if (g.main.length > 60) g.main.splice(0, g.main.length - 60);
      g.load.push({ t, load: r.charge, others: r.autres });
      if (g.load.length > 20) g.load.shift();
      this.pulses.push([ // (the columns are RELEVES, in recorder.js)
        Math.round((t - this.rec.t0) / 1000), r.charge, r.libre_mo,
        r.proc.principal.cpu, r.proc.page.cpu, r.proc.graphique.cpu, r.proc.principal.mo, r.proc.page.mo, r.proc.graphique.mo,
        r.retard_ms, r.batterie ? 1 : 0, r.limite, (i.programs || []).length, i.memory.textures, i.memory.geometries, r.autres,
        Math.round(100 * (this.world.pace ? this.world.pace.scale : 1)),
      ]);
    } catch (e) {
      console.warn('perf', e);
    }
  }

  write(end = false) {
    if (this.done) return null;
    this.done = end;
    const pack = this.rec.take(end);
    pack.releves = this.pulses;
    pack.image = this.image; // (its size is only known once it is on the screen)
    this.pulses = [];
    return this.begun.then(() => (end ? api.perf.finish(this.id, pack) : api.perf.append(this.id, pack))).catch((e) => console.warn('perf', e));
  }

  stop() {
    const rec = this.rec, short = rec.sum.actif < 5;
    clearInterval(this.timer);
    perf.stop();
    // (each one on its own: the 3D may already be gone)
    while (this.undo.length) {
      try {
        this.undo.pop()();
      } catch (e) {
        console.warn('perf', e);
      }
    }
    this.world = null;
    rec.settle(0, true);
    // opened by mistake, or a replay that was never played: nothing to keep
    if (short) {
      this.done = true;
      this.begun.then(() => api.perf.remove(this.id)).catch(() => {});
    } else this.write(true);
    flush();
  }
}

function imageSize(world, gl) {
  return {
    pixels: [gl.drawingBufferWidth, gl.drawingBufferHeight],
    fenetre: [window.innerWidth, window.innerHeight],
    echelle: Math.round((window.devicePixelRatio || 1) * 100) / 100,
    plein_ecran: window.innerWidth >= screen.width && window.innerHeight >= screen.height,
    taille: world.pace ? Math.round(world.pace.scale * 100) / 100 : 1, // (of what is drawn, against the screen)
  };
}
