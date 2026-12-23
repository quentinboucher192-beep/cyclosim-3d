// What the heaviest moments of a ride are made of: how many orders the graphics
// card gets and how many triangles, for each pass of the picture and for each
// kind of thing, and the time of the card for each pass. They are counted one by one, for one landscape only (one to
// three pictures), just after a second that is among the heaviest so far. The
// rest of the time nothing is looked at: the renderer has its own method back.
import { familyOf, kindOf } from './materials.js';

const MOST = 5; // moments kept
const APART = 20; // between two of them (s)
const START = 8; // (s) not while everything is still arriving

export class HeavyPictures {
  // seq(): the number of the picture in progress. timer(): the CardTimer, or null
  constructor(world, seq, timer = () => null) {
    this.world = world;
    this.seq = seq;
    this.timer = timer;
    this.list = []; // { t, m, carte_ms, images, appels, triangles_k, passes, familles }
    this.last = -Infinity;
    this.recent = []; // the last ones, kept or not: the times of the card come later
    this.undo = null;
    this.kinds = new Map(); // by material
  }

  // Once a second: the last one. { t, m, card (ms), calls, tris (thousands) }
  second(x) {
    if (this.undo || !(x.calls > 0) || x.t < START || x.t - this.last < APART) return;
    x.score = x.card > 0 ? x.card : (x.calls + x.tris) / 1000;
    const least = this.list.length < MOST ? -1 : Math.min(...this.list.map((o) => o.score));
    if (x.score > least * 1.05) this.count(x);
  }

  count({ t, m, card, score }) {
    const w = this.world, r = w.renderer, draw = r.renderBufferDirect, info = r.info.render, seq = this.seq;
    if (typeof draw !== 'function') return;
    const images = Math.max(1, (w.two && w.two.on && w.two.turns) || 1), from = seq() + 1; // (the next picture, whole)
    const o = { t, m, score, carte_ms: card > 0 ? Math.round(card * 10) / 10 : -1, images, appels: 0, triangles_k: 0, passes: {}, familles: {}, from, steps: {}, timed: 0 };
    this.last = t;
    let timer = this.timer(), at = -1, step = '';
    this.recent = [...this.recent.slice(-7), o];
    if (timer) timer.told = (n, l) => this.times(n, l);
    const places = [[w.rider, 'cycliste'], [w.road && w.road.group, 'route'], [w.props && w.props.group, 'bord de la route'], [w.birds && w.birds.group, 'oiseaux'], [w.meadow && w.meadow.group, 'herbe'], [w.terrain && w.terrain.group, 'sol']].filter(([g]) => g);
    const own = Object.prototype.hasOwnProperty.call(r, 'renderBufferDirect');
    const mine = (...a) => {
      const n = seq();
      if (n >= from + images) {
        this.stop();
        this.keep(o);
      }
      if (n < from || n >= from + images) return draw.apply(r, a);
      const calls = info.calls, tris = info.triangles, [camera, scene, , material, object] = a, pass = this.pass(camera, scene);
      if (timer && (n !== at || pass !== step)) {
        // (nothing of this may stop the drawing)
        try {
          if (timer.step(pass)) [at, step] = [n, pass];
        } catch {
          timer = null;
        }
      }
      draw.apply(r, a);
      const c = info.calls - calls, k = (info.triangles - tris) / 1000;
      const shown = scene === null ? (Array.isArray(object.material) ? object.material[0] : object.material) : material; // (a shadow is drawn with a material that says nothing)
      let kind = this.kinds.get(shown);
      if (kind === undefined) this.kinds.set(shown, (kind = familyOf(shown)));
      if (!kind) kind = scene && w.pipe && scene === w.pipe.quad ? 'image' : kindOf(object, shown, places);
      for (const [box, name] of [[o.passes, pass], [o.familles, kind]]) {
        const b = box[name] || (box[name] = [0, 0]);
        b[0] += c;
        b[1] += k;
      }
      o.appels += c;
      o.triangles_k += k;
      return undefined;
    };
    r.renderBufferDirect = mine;
    this.undo = () => {
      if (r.renderBufferDirect !== mine) return;
      if (own) r.renderBufferDirect = draw;
      else delete r.renderBufferDirect;
    };
  }

  // Which part of the picture is being drawn.
  pass(camera, scene) {
    const w = this.world, two = w.two, of = (l) => l && l.shadow && l.shadow.camera;
    if (scene === null) return camera === of(w.sun) ? 'ombres proches' : camera === of(w.sunFar) ? 'ombres lointaines' : 'ombres du cycliste';
    if (w.pipe && scene === w.pipe.quad) return 'effets de l’image';
    if (scene === w.scene) return camera === w.camera || (two && camera === two.land) ? 'décor' : camera.isPerspectiveCamera ? 'reflets dans l’eau' : 'cartes du sol';
    if (two && scene === two.stage) return 'cycliste';
    return 'cartes préparées (sol, herbe, lumière)';
  }

  keep(o) {
    if (!o.appels) return;
    const whole = (box) => Object.fromEntries(Object.entries(box).sort((a, b) => b[1][1] - a[1][1]).map(([k, [c, t]]) => [k, [c, Math.round(t * 10) / 10]]));
    Object.assign(o, { triangles_k: Math.round(o.triangles_k), passes: whole(o.passes), familles: whole(o.familles) });
    this.list.push(o);
    this.list.sort((a, b) => b.score - a.score).splice(MOST);
  }

  // How long the card worked on each step of picture n: [[step, ms], …]
  times(n, l) {
    const o = this.recent.find((x) => n >= x.from && n < x.from + x.images);
    if (!o) return;
    for (const [name, ms] of l) o.steps[name] = (o.steps[name] || 0) + ms;
    o.timed++;
  }

  stop() {
    if (this.undo) this.undo();
    this.undo = null;
  }

  // For the report, in the order of the ride. (The times of the card come a few
  // pictures later: a third figure for each pass once they are all there; -1: drawn
  // before the picture itself, not measured)
  figures() {
    return this.list.map(({ score, from, steps, timed, ...o }) => {
      if (timed === o.images) o.passes = Object.fromEntries(Object.entries(o.passes).map(([k, x]) => [k, [...x, k in steps ? Math.round(steps[k] * 100) / 100 : -1]]));
      return o;
    }).sort((a, b) => a.t - b.t);
  }
}
