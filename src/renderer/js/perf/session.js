// One recording, from the first picture of a ride (or of a replay) to its end:
// starts and stops the measures, gives the recorder what only comes later (the
// long pictures of the browser, the main process), writes the figures from
// time to time so that a crash leaves its trace too.
import { presetOf, effectsOf } from '../world/effects.js';
import { api } from '../api.js';
import { state } from '../state.js';
import { app } from '../ctx.js';
import { perf } from './perf.js';
import { CardTimer, spyGL, cardString } from './gpu.js';
import { watchWorld } from './worldparts.js';
import { GenSong } from '../audio/gen.js';
import { Recorder } from './recorder.js';
import { longPictures, watching, watchMemory, noteError, flush } from './watch.js';
import { stacks } from './stacks.js';
import { AutoChanges } from './autochanges.js';
import { HeavyPictures } from './heavy.js';
import { lastFilm } from '../ui/filmbeside.js';

const FIRST_SAVE = 15000, SAVE = 60000, PULSE = 5000; // ms
let current = null;

// kind: 'sortie' or 'replay'; info: { longueur (m), boucle, session (of the ride) }
export function startPerf(kind, world, info = {}) {
  stopPerf();
  if (!watching()) return;
  const c = new Session(world);
  try {
    c.start(kind, info);
    current = c;
  } catch (e) {
    // (the ride goes on without the measures: nothing of them stays in its way)
    c.release();
    console.warn('perf', e);
    noteError('mesure', (e && e.message) || e, (e && e.stack) || '');
  }
}

// (before the 3D world is taken apart; closing: the page is going away)
export function stopPerf(closing = false) {
  const c = current;
  current = null;
  if (!c) return;
  try {
    c.stop(closing);
  } catch (e) {
    console.warn('perf', e);
  }
}

// What the application changed by itself in the picture since the beginning, for
// who wants to show it: [{ t, de, a, ms, raison }], see autochanges.js.
export const changesNow = () => (current ? current.auto.list : []);

const MB = 1048576;

class Session {
  constructor(world) {
    this.id = 'p' + Date.now().toString(36);
    this.world = world;
    this.undo = [];
    this.pulses = [];
    this.image = null;
    this.timer = 0;
    this.weighedAt = -Infinity;
    this.auto = new AutoChanges(() => (this.rec.t0 ? (performance.now() - this.rec.t0) / 1000 : 0));
  }

  start(kind, info) {
    const { world } = this, gl = world.renderer.getContext();
    const rec = (this.rec = new Recorder());
    stacks.figures(true).then((f) => (this.before = f)); // (the functions of the loading)
    rec.info = world.renderer.info;
    rec.timer = new CardTimer(gl);
    const auto = rec.info.autoReset;
    this.undo.push(() => (rec.info.autoReset = auto));
    this.undo.push(() => rec.timer && rec.timer.dispose());
    this.undo.push(spyGL(gl));
    let parts = watchWorld(world);
    this.undo.push(() => parts.undo());
    this.auto.follow(world.pace);
    this.undo.push(() => this.auto.follow(null));
    this.heavy = new HeavyPictures(world, () => rec.seq, () => rec.timer);
    this.undo.push(() => this.heavy.stop());
    // the timers of the ride, measured from here too
    for (const [o, name, method, part, tally] of [
      [info.session, 'session', '_tick', 'physique'],
      [app.devices, 'devices', '_controlTick', 'bluetooth'],
      [app.devices, 'devices', '_emit', 'bluetooth', 'messages'],
      [GenSong.prototype, 'GenSong', '_step', 'son'],
    ]) {
      const back = o ? perf.wrap(o, method, part, tally, `${name}.${method}`) : null;
      if (back) this.undo.push(back);
      else if (o) parts.missing.push(method);
    }
    rec.signs.long = longPictures;
    rec.signs.stacks = (start, end, ev) => stacks.want(start, end, ev);
    this.undo.push(watchMemory((t) => {
      rec.signs.memory.push(t);
      if (rec.signs.memory.length > 20) rec.signs.memory.shift();
      this.weigh(500);
    }));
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
    on(window, 'pagehide', () => stopPerf(true));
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
    // (a driver that hangs is started again by the system: the 3D then makes
    // all its objects again, with new counters)
    const canvas = world.canvas || gl.canvas;
    on(canvas, 'webglcontextlost', () => {
      if (!perf.on) return;
      perf.count('carteArretee', 1);
      rec.lost(performance.now(), rec.info, null);
      noteError('3d', 'Contexte WebGL perdu : la carte graphique a arrêté la 3D');
    });
    on(canvas, 'webglcontextrestored', () => {
      try {
        parts.undo();
        parts = watchWorld(world);
        rec.lost(performance.now(), world.renderer.info, new CardTimer(gl));
      } catch (e) {
        perf._fail(e);
      }
    });
    const S = state.settings, d = app.devices, geo = world.field && world.field.geo;
    this.meta = {
      id: this.id,
      genre: kind,
      debut: new Date().toISOString(),
      preparation_ms: Math.round(performance.now() - perf.screenAt), // from the click to the first picture
      chargement: world.loaded ? { ...world.loaded, film: lastFilm } : null, // (its parts, in ms: see world/warmup.js)
      carte: cardString(gl),
      mesure_carte: !!rec.timer.ext,
      mesures_absentes: parts.missing,
      reglages: {
        qualite: S.graphics.quality,
        camera: kind === 'sortie' ? S.graphics.camera : 'chase',
        rendu_logiciel: !!S.graphics.softwareGL,
        effets: presetOf(S.graphics.fx) || effectsOf(S.graphics.fx),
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
      rec.settle(now);
      this.auto.follow(this.world.pace); // (a new one once the 3D was built again)
      const s = rec.lastSecond();
      if (s) this.heavy.second(s);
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

  // The memory in use. Asked at a quiet moment, and not often: the answer can
  // take several milliseconds on a busy computer.
  weigh(timeout) {
    if (performance.memory) requestIdleCallback(() => this.rec.memory(performance.memory.usedJSHeapSize / MB), { timeout });
  }

  // The state of the computer, asked to the main process.
  async pulse(now) {
    this.pulseAt = now;
    if (now - this.weighedAt > PULSE - 500) {
      this.weighedAt = now;
      this.weigh(2000);
    }
    try {
      const r = await api.perf.pulse();
      if (!r || !this.world) return;
      const g = this.rec.signs, i = this.world.renderer.info, t = performance.now(), zero = Date.now() - t;
      for (const b of r.blocages || []) g.main.push({ at: b.at - zero, ms: b.ms, canal: b.canal });
      if (g.main.length > 60) g.main.splice(0, g.main.length - 60);
      for (const v of r.veilles || []) g.window.push({ t: v.at - zero, ms: v.ms, what: 'veille' });
      this.rec.load(r.charge, r.autres);
      this.pulses.push([ // (the columns are RELEVES, in recorder.js)
        Math.round((t - this.rec.t0) / 1000), r.charge, r.libre_mo,
        r.proc.principal.cpu, r.proc.page.cpu, r.proc.graphique.cpu, r.proc.principal.mo, r.proc.page.mo, r.proc.graphique.mo,
        r.retard_ms, r.batterie ? 1 : 0, r.limite, (i.programs || []).length, i.memory.textures, i.memory.geometries, r.autres,
        Math.round(100 * (this.world.pace ? this.world.pace.scale : 1)), ...drawnAs(this.world),
      ]);
    } catch (e) {
      console.warn('perf', e);
    }
  }

  async write(end = false, closing = false) {
    if (this.done) return null;
    this.done = end;
    if (this.world) this.image = imageSize(this.world);
    // (and those of the slowdowns; a page that is closing waits for nothing)
    const fonctions = closing ? stacks.known() : await stacks.figures(end);
    const pack = this.rec.take(end);
    if (fonctions) pack.bilan.fonctions = { ...fonctions, chargement: this.before };
    if (this.auto.list.length) pack.bilan.reglages_automatiques = this.auto.list;
    if (this.heavy.list.length) pack.bilan.images_lourdes = this.heavy.figures();
    pack.releves = this.pulses;
    pack.image = this.image;
    this.pulses = [];
    return this.begun.then(() => (end ? api.perf.finish(this.id, pack) : api.perf.append(this.id, pack))).catch((e) => console.warn('perf', e));
  }

  // Everything that was measured is put back as it was.
  release() {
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
  }

  stop(closing) {
    const rec = this.rec, short = rec.sum.actif < 5;
    this.undo.push(() => (this.image = imageSize(this.world)));
    this.release();
    // (what comes now, the saving and the summary, is no longer the ride)
    if (this.meta.genre === 'sortie') perf.screen('bilan');
    rec.settle(0, true);
    // opened by mistake, or a replay that was never played: nothing to keep
    if (short) {
      this.done = true;
      this.begun.then(() => api.perf.remove(this.id)).catch(() => {});
    } else this.write(true, closing);
    flush();
  }
}

// Only asked when the figures are written: the size of the window makes the
// browser lay the page out at once.
function imageSize(world) {
  const gl = world.renderer.getContext();
  return {
    pixels: [gl.drawingBufferWidth, gl.drawingBufferHeight],
    fenetre: [window.innerWidth, window.innerHeight],
    echelle: Math.round((window.devicePixelRatio || 1) * 100) / 100,
    plein_ecran: window.innerWidth >= screen.width && window.innerHeight >= screen.height,
    taille: world.pace ? Math.round(world.pace.scale * 100) / 100 : 1, // (of what is drawn, against the screen)
    images_par_decor: drawnAs(world)[0],
    allegement: drawnAs(world)[1],
  };
}

// Pictures of the screen for one drawing of the landscape, and how much lighter
// it was made (0 to 2) to follow the card.
const drawnAs = (world) => [world.two && world.two.on ? world.two.turns : 1, world.light || 0];
