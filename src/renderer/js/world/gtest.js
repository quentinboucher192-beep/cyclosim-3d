// (test only) the picture bench of look/ with ghosts: a shot may have
// ghosts: { looks: [{ jersey }], at: [{ ds, side, cadence, … }], opacity, moves }
const wrap = (name, make) => {
  let f = null;
  Object.defineProperty(window, name, { configurable: true, get: () => f, set(g) { f = make(g); } });
};
let looks = '';
wrap('shot', (old) => async (v) => {
  const W = window.W, G = v.ghosts;
  if (!G) {
    if (W.ghosts) await W.setGhosts(null);
    looks = '';
    delete W.render;
    return old(v);
  }
  const log = {}, info = W.renderer.info, programs = info.programs.length, t0 = performance.now(), seen = [];
  if (JSON.stringify(G.looks) !== looks) {
    log.ok = await W.setGhosts(G.looks, (k) => seen.push(+k.toFixed(2)));
    looks = JSON.stringify(G.looks);
    log.made = Math.round(performance.now() - t0);
    log.report = seen.length;
  }
  log.programs = info.programs.length - programs;
  log.names = info.programs.slice(programs).map((p) => p.name || p.type).join(' ');
  W.ghosts.opacity = G.opacity ?? 0.55;
  const proto = Object.getPrototypeOf(W), states = () => G.at.map((a) => ({ speed: 8, cadence: 85, power: 220, shown: 1, ...a, s: W.s + (a.ds || 0) }));
  let n = 0, moved = 0, drawn = [];
  const add = (o, k, name) => {
    const real = Object.getPrototypeOf(o)[k];
    o[k] = function (...a) {
      const c = info.render.calls, t = info.render.triangles, at = performance.now(), r = real.apply(this, a);
      drawn.push([name, info.render.calls - c, info.render.triangles - t, +(performance.now() - at).toFixed(2)]);
      return r;
    };
  };
  add(W.ghosts, 'draw', 'draw');
  add(W.ghosts, 'lay', 'lay');
  W.render = function () {
    // (each at another point of its stroke)
    if (!n++) W.ghosts.move(states(), 0.05);
    for (let i = 0; i < (G.moves ?? 24); i++) {
      const t = performance.now();
      W.ghosts.move(states().map((o, j) => ({ ...o, cadence: o.cadence + 9 * j })), 0.05);
      moved += performance.now() - t;
    }
    drawn = [];
    return proto.render.call(this);
  };
  const r = await old(v);
  if (G.again) {
    // (the card has said what it saw)
    W._dt = 0.016;
    await new Promise((ok) => setTimeout(ok, 60));
    W.render();
  }
  log.move = +(moved / n / (G.moves ?? 24)).toFixed(3);
  log.drawn = drawn;
  log.picture = [W.ghosts.picture.width, W.ghosts.picture.height];
  log.places = W.ghosts.places().map((p) => ({ x: +p.x.toFixed(3), y: +p.y.toFixed(3), shown: p.shown, far: +p.far.toFixed(1) }));
  r.stats = { ...r.stats, ghosts: log };
  return r;
});
