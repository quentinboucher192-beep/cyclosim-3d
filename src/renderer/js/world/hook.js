// (test only) the picture bench of look/ with ghosts: a shot may have
// ghosts: { looks: [{ jersey }], at: [{ ds, side, cadence, … }], opacity, moves }
const wrap = (name, make) => {
  let f = null;
  Object.defineProperty(window, name, { configurable: true, get: () => f, set(g) { f = make(g); } });
};
let looks = '';
// a film: v.movie = { land, w, h, n (pictures), dt, ghosts: { looks, at, opacity } }. The last picture comes back.
const movie = async (v) => {
  const { openFilm } = await import('./film.js'), W = window.W, M = v.movie, log = { say: [] }, s0 = W.s, G = M.ghosts, t0 = performance.now();
  const opts = window.filmOpts, box = document.createElement('div');
  box.style.cssText = `width:${M.w}px;height:${M.h}px`;
  document.body.appendChild(box);
  const state = (i) => ({ s: s0 + 8 * i * (M.dt || 1 / 30), speed: 8, cadence: 85, power: 220, hr: 140, ...(G ? { opacity: G.opacity, ghosts: G.at.map((a, j) => ({ speed: 8, cadence: 85 + 9 * j, power: 220, shown: 1, ...a, s: s0 + 8 * i * (M.dt || 1 / 30) + (a.ds || 0) })) } : {}) });
  const film = await openFilm(box, W.path, { geo: W.field.geo, colors: {}, cameraMode: M.cam || 'chase', land: M.land || 'game', quality: M.quality || 'medium', first: state(0), w: M.w, h: M.h, quick: M.quick !== false, ghosts: G && G.looks, stopped: () => false, say: (k, what) => (log.say = [what]) });
  log.made = Math.round(performance.now() - t0);
  log.draws = film.draws;
  log.samples = film.pipe.scene.samples;
  const dt = M.dt || 1 / 30, n = M.n || 30, places = [];
  for (let i = 0; i < n; i++) await film.go(state(i), { dt, jump: !i, time: 2000 + i * dt });
  for (let i = n; i < n + (M.shots || 2); i++) {
    const t = performance.now();
    await film.go(state(i), { dt, time: 2000 + i * dt });
    places.push(film.world.ghosts ? film.world.ghosts.places().map((p) => [+p.x.toFixed(3), +p.y.toFixed(3), p.shown, +p.far.toFixed(1)]) : 0);
    film.write(() => {});
    log.done = await film.picture(i === n ? null : dt);
    log.ms = Math.round(performance.now() - t);
  }
  log.places = places;
  log.calls = film.world.renderer.info.render.calls;
  await film._drawn();
  const { w, h } = film, px = new Uint16Array(w * h * 4), r = film.world.renderer, c = document.createElement('canvas'), im = new ImageData(w, h), half = window.THREE.DataUtils.fromHalfFloat;
  r.readRenderTargetPixels(film.sum, 0, 0, w, h, px);
  const code = (x) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = ((h - 1 - y) * w + x) * 4, b = (y * w + x) * 4;
    for (let k = 0; k < 3; k++) im.data[b + k] = code(half(px[a + k]));
    im.data[b + 3] = 255;
  }
  c.width = w;
  c.height = h;
  c.getContext('2d').putImageData(im, 0, 0);
  const err = r.getContext().getError();
  await film.close();
  box.remove();
  return { img: c.toDataURL('image/png'), ms: log.ms, err, stats: log };
};
// Is anything of a ghost cut off by its box? Points at the border of its picture, where the screen does not end.
const cut = () => {
  const { renderer, ghosts, canvas } = window.W, half = window.THREE.DataUtils.fromHalfFloat, out = [];
  for (const g of ghosts.seen) {
    const { x, y, z: w, w: h } = g.cam.viewport, px = new Uint16Array(w * h * 4), [X, Y, DX, DY] = g.at;
    renderer.readRenderTargetPixels(ghosts.picture, x, y, w, h, px);
    let n = 0, all = 0;
    const a = (i, j) => (half(px[(j * w + i) * 4 + 3]) > 0.02 ? 1 : 0);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) all += a(i, j);
    for (let i = 0; i < w; i++) n += (Y > 0 ? a(i, 0) : 0) + (Y + DY < canvas.height ? a(i, h - 1) : 0);
    for (let j = 0; j < h; j++) n += (X > 0 ? a(0, j) : 0) + (X + DX < canvas.width ? a(w - 1, j) : 0);
    let sides = [0, 0, 0, 0];
    for (let i = 0; i < w; i++) { sides[0] += a(i, 0); sides[1] += a(i, h - 1); }
    for (let j = 0; j < h; j++) { sides[2] += a(0, j); sides[3] += a(w - 1, j); }
    out.push([n, Math.round((100 * all) / (w * h)), ...(n ? [g.k, g.at.join(' '), g.size.join('x'), 'bottom top left right ' + sides.join(' ')] : [])]);
  }
  return out;
};
// all the postures: leaning, standing, in the drops, seen by each camera
const poses = async (v) => {
  const W = window.W, G = v.poses, c = document.createElement('canvas'), x = c.getContext('2d'), log = { bad: [], fill: [], seen: 0 }, cams = ['chase', 'close', 'side', 'front', 'drone', 'fpv'];
  await W.setGhosts(G.looks);
  looks = JSON.stringify(G.looks);
  W.ghosts.opacity = 1;
  W.time = 2000;
  c.width = 640 * 3;
  c.height = 336 * cams.length;
  for (const [ci, cam] of cams.entries()) {
    W.setCameraMode(cam);
    for (let i = 0; i < 6; i++) W.update(0.02, { sync: true });
    let col = 0;
    for (const lean of [-0.5, 0, 0.5]) for (const [k, st] of [{ speed: 14, power: 200, grade: 0 }, { speed: 4, power: 380, grade: 9 }].entries()) {
      const states = () => G.at.map((a, j) => ({ cadence: 70 + 9 * j, shown: 1, ...st, ...a, s: W.s + (a.ds || 0) }));
      for (const g of W.ghosts.list) g.set = false;
      W.ghosts.move(states(), 0);
      for (const g of W.ghosts.list) { g.rider._standTimer = 0; g.rider.standing = !!k; }
      for (let i = 0; i < 40; i++) {
        for (const g of W.ghosts.list) g.rider._standTimer = 9;
        W.ghosts.move(states(), 0.05);
      }
      for (let p = 0; p < 8; p++) {
        for (const g of W.ghosts.list) g.lean = lean;
        for (const [j, g] of W.ghosts.list.entries()) g.rider.crankAngle = (p * Math.PI) / 4 + j;
        W.ghosts.move(states(), 0);
        W.ghosts.draw(W.camera, W.canvas.width, W.canvas.height);
        for (const [n, all, ...more] of cut()) { log.seen++; log.fill.push(all); if (n) log.bad.push([cam, lean, k, p, n, ...more]); }
      }
      if (!k) continue;
      W.render();
      x.drawImage(W.canvas, 0, 0, W.canvas.width, W.canvas.height, 640 * col++, 336 * ci, 640, 336);
    }
  }
  log.fill = Math.round(log.fill.reduce((a, b) => a + b, 0) / log.fill.length);
  log.nbad = log.bad.length;
  log.bad = log.bad.slice(0, 4);
  log.size = [W.ghosts.picture.width, W.ghosts.picture.height];
  return { img: c.toDataURL('image/png'), ms: 0, err: W.renderer.getContext().getError(), stats: log };
};
// what the making costs: bytes sent, longest stop of the page; then a ride without and with them, page time
const cost = async (v) => {
  const W = window.W, G = v.cost, gl = W.renderer.getContext(), P = Object.getPrototypeOf(gl), log = {}, n = { buffers: 0, bufferCalls: 0, texUploads: 0, texBytes: 0, targets: 0 }, size = (a) => (a && a.byteLength) || 0;
  const wrapGl = (k, f) => {
    const real = P[k];
    gl[k] = function (...a) { f(...a); return real.apply(this, a); };
  };
  wrapGl('bufferData', (t, d) => { n.buffers += typeof d === 'number' ? d : size(d); n.bufferCalls++; });
  for (const k of ['texSubImage2D', 'texImage2D', 'compressedTexSubImage2D', 'compressedTexImage2D']) wrapGl(k, (...a) => { const d = a[a.length - 1]; const b = size(d) || (d && d.width ? d.width * d.height * 4 : 0); n.texUploads++; n.texBytes += b; if (b > 3e5) (n.big = n.big || []).push([k[0], a[1], a[4], a[5], b, (new Error().stack.split('\n').slice(3, 12).map((l) => l.trim().split(' ')[1]).join('<'))]); });
  const mem = () => ({ ...W.renderer.info.memory, programs: W.renderer.info.programs.length });
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const state = (s, m = G.at.length) => G.at.map((a, j) => ({ speed: 8, cadence: 85 + 9 * j, power: 220, shown: 1, ...a, s: s + (a.ds || 0) }));
  const ride = (frames, ghosts) => {
    let s = W.s, all = 0, moves = 0, calls = 0, tris = 0, worst = 0;
    const s0 = s;
    for (let i = 0; i < frames; i++) {
      s += 8 * 0.016;
      W.setState(s, 8, 85, 220);
      W.update(0.016, { sync: true });
      const t = performance.now();
      if (ghosts) W.ghosts.move(state(s), 0.016);
      const u = performance.now();
      W.render();
      const e = performance.now();
      moves += u - t;
      all += e - u;
      worst = Math.max(worst, e - t);
      calls += W.renderer.info.render.calls;
      tris += W.renderer.info.render.triangles;
      gl.finish();
    }
    W.setState(s0, 8, 85, 220);
    W.snap();
    return { move: +(moves / frames).toFixed(3), render: +(all / frames).toFixed(3), worst: +worst.toFixed(2), calls: Math.round(calls / frames), ktri: Math.round(tris / frames / 1000) };
  };
  W.setCameraMode('chase');
  W.two.turns = 2;
  ride(20, false);
  log.before = mem();
  log.earlier = { ...n };
  Object.assign(n, { buffers: 0, bufferCalls: 0, texUploads: 0, texBytes: 0, big: [] });
  // the longest stop
  let last = performance.now(), gap = 0, on = true;
  const ch = new MessageChannel();
  ch.port1.onmessage = () => { const t = performance.now(); gap = Math.max(gap, t - last); last = t; if (on) ch.port2.postMessage(0); };
  ch.port2.postMessage(0);
  const t0 = performance.now(), gaps = [];
  log.ok = await W.setGhosts(G.looks, () => { gaps.push(+gap.toFixed(1)); gap = 0; });
  log.made = Math.round(performance.now() - t0);
  on = false;
  log.gaps = gaps.join(' ');
  log.sent = { ...n };
  log.after = mem();
  const geos = (b) => b.geometries || b.children.map((o) => o.geometry), list = W.ghosts.list, uniq = new Set(), own = new Set(Object.values(geos(W.rider.bike)).flatMap((g) => Object.values(g.attributes)));
  for (const g of geos(list[0].rider.bike)) for (const a of [...Object.values(g.attributes), g.index]) if (a && !own.has(a)) uniq.add(a);
  log.bikeKB = Math.round([...uniq].reduce((k, a) => k + a.array.byteLength, 0) / 1024);
  log.textures = list[0].rider.bike.textures.map((t) => (t.image ? t.image.width + 'x' + t.image.height : '?')).join(' ');
  W.setState(W.s, 8, 85, 220);
  W.snap();
  log.with = [ride(10, true)];
  log.programsAfterRide = W.renderer.info.programs.length;
  const g0 = W.ghosts;
  W.ghosts = null;
  log.without = [ride(10, false)];
  W.ghosts = g0;
  log.with.push(ride(10, true));
  W.ghosts = null;
  log.without.push(ride(10, false));
  W.ghosts = g0;
  // each of its parts
  const parts = { draw: 0, lay: 0, update: 0, matrices: 0 };
  const time = (o, k, name) => {
    const f = o[k];
    o[k] = function (...a) { const t = performance.now(), r = f.apply(this, a); parts[name] += performance.now() - t; return r; };
  };
  time(g0, 'draw', 'draw');
  time(g0, 'lay', 'lay');
  for (const g of g0.list) { time(g.rider, 'update', 'update'); time(g.rider, 'updateMatrixWorld', 'matrices'); }
  ride(10, true);
  for (const k of Object.keys(parts)) parts[k] = +(parts[k] / 60).toFixed(3);
  log.parts = parts;
  // other colours, fewer, none; twice at once; again
  const t1 = performance.now();
  log.swap = [await W.setGhosts([...G.looks].reverse()), Math.round(performance.now() - t1)];
  log.fewer = [await W.setGhosts(G.looks.slice(0, 2)), W.ghosts.list.length];
  const a = W.setGhosts(G.looks), b = W.setGhosts(G.looks.slice(0, 3));
  log.twice = [await a, await b, W.ghosts.list.length];
  W.ghosts.move(state(W.s), 0.016);
  W.render();
  log.none = [await W.setGhosts(null), W.ghosts];
  await wait(4500);
  log.end = mem();
  const c = W.setGhosts(G.looks), d = W.setGhosts(null);
  log.given = [await c, await d, W.ghosts];
  W.render();
  await wait(4500);
  log.end2 = mem();
  for (const k of ['bufferData', 'texSubImage2D', 'texImage2D', 'compressedTexSubImage2D', 'compressedTexImage2D']) delete gl[k];
  W.two.turns = 1;
  return { img: W.canvas.toDataURL('image/png'), ms: 0, err: gl.getError(), stats: log };
};
// a ride: v.trip = { cam, turns, speed, dts, moments, crop: [w, h], follow, ghosts }: at each moment what the
// ride shows (left) and the same moment drawn whole (right)
const trip = async (v) => {
  const W = window.W, T = v.trip, G = T.ghosts, c = document.createElement('canvas'), x = c.getContext('2d'), [cw, ch] = T.crop, log = { hidden: [], turns: T.turns };
  log.ok = await W.setGhosts(G.looks);
  looks = JSON.stringify(G.looks);
  W.ghosts.opacity = G.opacity ?? 0.55;
  W.time = 2000;
  W.setCameraMode(T.cam || 'chase');
  if (W.two) W.two.turns = T.turns || 2;
  let s = v.s0 ?? W.s;
  const state = () => G.at.map((a, j) => ({ speed: T.speed, cadence: 85 + 9 * j, power: 220, shown: 1, ...a, s: s + (a.ds || 0) }));
  W.setState(s, T.speed, 85, 220);
  W.snap();
  W.update(0.02, { sync: true });
  c.width = 2 * cw;
  c.height = T.moments.length * ch;
  const W0 = W.s;
  for (let i = 0; i <= Math.max(...T.moments); i++) {
    const dt = T.dts[i % T.dts.length], k = T.moments.indexOf(i);
    s += T.speed * dt;
    W.setState(s, T.speed, 85, 220);
    W.update(dt, { sync: true });
    W.ghosts.move(state(), dt);
    W.render();
    if (k >= 0) {
      const p = T.follow == null ? { x: 0.5, y: 0.5 } : W.ghosts.places()[T.follow], w = W.canvas.width, h = W.canvas.height, X = Math.max(0, Math.min(w - cw, p.x * w - cw / 2)), Y = Math.max(0, Math.min(h - ch, p.y * h - ch * (T.follow == null ? 0.5 : 0.2)));
      x.drawImage(W.canvas, X, Y, cw, ch, 0, k * ch, cw, ch);
      if (W.two) W.two.fresh = true;
      W.render();
      x.drawImage(W.canvas, X, Y, cw, ch, cw, k * ch, cw, ch);
    }
    await new Promise((ok) => setTimeout(ok, 1));
    log.hidden.push(W.ghosts.list.map((g) => (g.hidden ? 1 : 0)).join(''));
  }
  if (W.two) W.two.turns = 1;
  W.setState(W0, 8, 85, 220);
  W.snap();
  return { img: c.toDataURL('image/png'), ms: 0, err: W.renderer.getContext().getError(), stats: log };
};
wrap('shot', (old) => async (v) => {
  const W = window.W, G = v.ghosts;
  if (v.movie) return movie(v);
  if (v.trip) return trip(v);
  if (v.cost) { delete W.render; return cost(v); }
  if (v.poses) return poses(v);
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
  log.cut = cut();
  log.picture = [W.ghosts.picture.width, W.ghosts.picture.height];
  log.places = W.ghosts.places().map((p) => ({ x: +p.x.toFixed(3), y: +p.y.toFixed(3), shown: p.shown, far: +p.far.toFixed(1) }));
  r.stats = { ...r.stats, ghosts: log };
  return r;
});
