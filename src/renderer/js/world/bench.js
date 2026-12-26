// What a picture costs on this computer, part by part, measured once at the end
// of a loading: the whole picture at three sizes, then without each part. The
// graphics card gives its own times (never waited for: they are read at the
// end). It tells where the time goes on a computer that nobody here can see,
// and which size of picture to begin with (see pace.js).
const KEY = 'cyclo:mesure', DAYS = 30 * 864e5;
const TIMES = 4; // pictures for each measure (the first one does not count)
const LONGEST = 6000; // (ms)
const SOFT = /swiftshader|basic render|llvmpipe|software/i; // (no graphics card: nothing to learn)

const breathe = () =>
  new Promise((res) => {
    const t = setTimeout(res, 50);
    requestAnimationFrame(() => {
      clearTimeout(t);
      setTimeout(res, 0);
    });
  });
const median = (v) => (v.length ? v.sort((a, b) => a - b)[v.length >> 1] : -1);
const round = (v) => Math.round(v * 100) / 100;

function kept() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || null;
  } catch {
    return null;
  }
}

// Every object that is drawn, by the part of the picture it belongs to.
function partsOf(world) {
  const { terrain: T, rider, road, props, water, birds, meadow, sky } = world, by = new Map();
  const homes = new Map();
  const home = (root, name) => root && homes.set(root, name);
  home(rider, 'cycliste');
  home(road.group, 'route');
  home(props.group, 'panneaux');
  for (const o of [...(water.meshes || []), ...(water.pieces || []).map((x) => x.group)]) home(o, 'eau');
  home(birds.group, 'oiseaux');
  home(meadow && meadow.group, 'herbe');
  home(T.near && T.near.group, 'arbres_3d');
  home(T.crowd && T.crowd.group, 'arbres_images');
  home(T.mid && T.mid.mesh, 'lointain');
  home(T.far && T.far.mesh, 'lointain');
  home(sky.dome, 'ciel');
  const grounds = new Set([...T.tiles.values()].map((t) => t.mesh)), b = T.bmats, walls = b ? [...b.walls, b.roof, b.fronts.solid, b.fronts.cut] : [];
  const walk = (o, name) => {
    name = homes.get(o) || name;
    if (o.isMesh || o.isPoints || o.isSprite || o.isLine) {
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      const part = name || (grounds.has(o) ? 'sol' : walls.includes(m) ? 'batiments' : m === T.trees.material ? 'arbres_images' : 'autres');
      (by.get(part) || by.set(part, []).get(part)).push(o);
    }
    for (const c of o.children) walk(c, name);
  };
  walk(world.scene, '');
  if (world.two && world.two.on) walk(world.two.stage, '');
  return by;
}

// Returns { taille, entiere, …, parties: { sol: [card ms, processor ms, calls], … } }
// or null (nothing to measure with, or done already).
export async function bench(world, version, card, report, over) {
  const gl = world.renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), { pipe, renderer } = world;
  if (!ext || !pipe || world.exportSize || (SOFT.test(card) && !localStorage.getItem(KEY + '-quand-meme'))) return null;
  const name = [version, card, world.quality, world.canvas.width, world.canvas.height].join('|'), old = kept();
  if (old && old.name === name && Date.now() - old.at < DAYS) return { ...old.table, le: old.at };
  const parts = partsOf(world), runs = [], t0 = performance.now(), was = pipe.scale, two = world.two && world.two.on ? world.two : null, turns = two && two.turns;
  const hide = (list) => list.forEach((o) => ((o.userData.mask = o.layers.mask), (o.layers.mask = 0)));
  const show = (list) => list.forEach((o) => ((o.layers.mask = o.userData.mask), delete o.userData.mask));
  const run = async (what, scale, hidden) => {
    if (over() || performance.now() - t0 > LONGEST) return;
    const r = { what, q: [], cpu: [], calls: 0 };
    pipe.setSize(world.canvas.width, world.canvas.height, scale);
    hide(hidden);
    try {
      for (let i = 0; i < TIMES; i++) {
        const q = gl.createQuery(), t = performance.now();
        gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
        world.render();
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        r.cpu.push(performance.now() - t);
        r.q.push(q);
      }
    } finally {
      show(hidden);
    }
    r.calls = renderer.info.render.calls;
    gl.flush();
    runs.push(r);
    report(runs.length / (parts.size + 6));
    await breathe();
  };
  try {
    if (two) two.turns = 1; // (whole landscapes)
    await run('entiere', 1, []);
    await run('trois_quarts', 0.75, []);
    await run('moitie', 0.5, []);
    for (const [part, list] of parts) await run(part, 0.5, list);
    await run('passes', 0.5, [...parts.values()].flat());
    if (two) {
      // (what is drawn at every picture: the rider, and the landscape carried)
      two.still = true;
      await run('vue', 0.5, []);
      two.still = false;
    }
    // (the card works behind: its times come a little later; the processor may
    // have waited for it: its shortest time is the true one)
    const end = performance.now() + 3000, last = runs.length && runs[runs.length - 1].q[TIMES - 1];
    while (last && !gl.getQueryParameter(last, gl.QUERY_RESULT_AVAILABLE) && performance.now() < end && !over()) await breathe();
    const broken = gl.getParameter(ext.GPU_DISJOINT_EXT), out = {};
    for (const r of runs) {
      const ms = r.q.slice(1).filter((q) => gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)).map((q) => gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      out[r.what] = [broken ? -1 : round(median(ms)), round(Math.min(...r.cpu)), r.calls];
    }
    const half = out.moitie;
    if (!half) return null;
    const table = { taille: [world.canvas.width, world.canvas.height], ms: Math.round(performance.now() - t0), entiere: out.entiere, trois_quarts: out.trois_quarts, moitie: half, passes: out.passes, ...(out.vue ? { vue: out.vue } : {}), parties: {} };
    // (what the picture gains without this part)
    for (const part of parts.keys()) if (out[part]) table.parties[part] = [out[part][0] < 0 || half[0] < 0 ? -1 : round(half[0] - out[part][0]), round(half[1] - out[part][1]), half[2] - out[part][2]];
    try {
      localStorage.setItem(KEY, JSON.stringify({ name, at: Date.now(), table }));
    } catch {}
    return table;
  } finally {
    for (const r of runs) for (const q of r.q) gl.deleteQuery(q);
    pipe.setSize(world.canvas.width, world.canvas.height, was);
    if (two) Object.assign(two, { turns, still: false });
  }
}
