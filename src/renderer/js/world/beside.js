// Work done beside the page, on threads of their own, while a route opens: long
// computations that only need numbers and give numbers back (the land far away, the
// drawing of its forests, the arrays of pictures of the walls; for each tile, the
// streets of its photo and the pictures of its roads: these on one thread while
// riding). The same functions as on
// the page, the same results, bit for bit: see besidework.js. The threads end by
// themselves as soon as nothing is left to do: nothing of them stays in memory.
const CORES = navigator.hardwareConcurrency || 4, MOST = Math.max(1, Math.min(CORES >= 8 ? 4 : 2, CORES - 1)), IDLE = 4000; // (threads; ms without work)
let most = 1; // (how many threads now)
let able = typeof Worker === 'function' && typeof OffscreenCanvas === 'function', timer = 0;
const threads = [], queue = [];

function end(t) {
  t.worker.terminate();
  threads.splice(threads.indexOf(t), 1);
  if (t.job) t.job.res(null);
  t.job = null;
}
function fresh() {
  const t = { worker: new Worker('beside.js'), job: null, lived: false };
  t.worker.onmessage = ({ data }) => {
    const { job } = t;
    t.job = null;
    t.lived = true;
    if (data.wrong) console.warn('beside', job && job.what, data.wrong);
    if (job) job.res(data.wrong ? null : data.out);
    next();
  };
  // (its file is not there, or may not be read: the page does it all, as before)
  t.worker.onerror = (e) => {
    e.preventDefault();
    console.warn('beside', e.message || 'no file', e.lineno || '');
    if (!t.lived) able = false;
    end(t);
    next();
  };
  threads.push(t);
  return t;
}
function next() {
  if (!able) for (const j of queue.splice(0)) j.res(null);
  while (queue.length) {
    const t = threads.find((q) => !q.job) || (threads.length < most ? fresh() : null);
    if (!t) break;
    const j = (t.job = queue.shift());
    try {
      t.worker.postMessage({ what: j.what, data: j.data }, j.give);
    } catch (e) {
      console.warn('beside', j.what, e);
      t.job = null;
      j.res(null);
    }
    j.data = null;
  }
  clearTimeout(timer);
  timer = setTimeout(() => threads.some((t) => t.job) || closeBeside(), IDLE);
}

// A promise of what `what` gives (see besidework.js), or null: it could not be done
// there, the page has to do it. give: what goes over whole (nothing of it stays here).
export function beside(what, data, give = []) {
  if (!able) return Promise.resolve(null);
  return new Promise((res) => {
    queue[what === 'land' ? 'unshift' : 'push']({ what, data, give, res }); // (the longest first)
    next();
  });
}
export const canBeside = () => able;
// Is a thread free now, for a tile? (The page does it as well, so nothing waits for the
// land far away, nor takes its processor from it. Not on a small machine.)
export const spareBeside = () => able && MOST > 2 && !queue.length && (threads.length < most || threads.some((t) => !t.job)) && !threads.some((t) => t.job && t.job.what === 'land');
// (a route opens: nothing moves yet)
export const manyBeside = () => (most = MOST);

// Nothing more is needed, now.
export function closeBeside() {
  most = 1;
  clearTimeout(timer);
  for (const j of queue.splice(0)) j.res(null);
  for (const t of [...threads]) end(t);
}

// ---------------------------------------------------------- the land far away ---
// What the ground is worked out from around (cx, cz), `half` metres on each side: only
// numbers. (The relief near it only, not that of the whole route.)
function groundOf(field, cx, cz, half) {
  const { geo, route: r } = field, out = { route: { lat0: r.lat0, lon0: r.lon0, kx: r.kx, kz: r.kz, stats: { maxEle: r.stats.maxEle } } };
  for (const k of ['hasImagery', 'hillAmp', 'mountAmp', 'sea', 'snowLine', 'treeLine', 'cs', 'gx0', 'gz0', 'nx', 'nz', 'base', 'dist', 'off']) out[k] = field[k];
  for (const k of ['noise', 'noise2']) out[k] = { ...field[k] };
  if (field.hill) out.hill = { h: field.hill.h, blocks: field.hill.blocks };
  if (geo) {
    const [n, w] = geo.latLon(cx - half, cz - half), [s, e] = geo.latLon(cx + half, cz + half);
    out.geo = { water: geo.water.length, wet: geo._wg || null, dem: geo.dem.map((L) => L.within(n, w, s, e)) };
  }
  return out;
}

// The land around (cx, cz) made and painted on another thread, while the page draws the
// photo it is painted from. null: not possible. Then paint(ctx): a promise of { L, data },
// see makeRelief and paint in farland.js, or null; drop(): it is of no use any more.
// Its thread waits in between: one of the two has to be called, whatever happens to the
// other work asked for here (with two threads and two lands, nothing else goes on).
export function landBeside({ field, cx, cz, size, ...how }) {
  if (!able || (field.geo && field.geo.water.length && !field.geo._wg)) return null;
  const { port1, port2 } = new MessageChannel(), half = how.squares[how.squares.length - 1].h + 300;
  const made = beside('land', { ...how, cx, cz, size, ground: groundOf(field, cx, cz, half), photo: port2 }, [port2]);
  const drop = () => {
    port1.postMessage(null);
    port1.close();
  };
  return {
    drop,
    async paint(ctx) {
      const all = [], give = [];
      for (let y = 0; ctx && y < size; y += 128) {
        const d = ctx.getImageData(0, y, size, 128).data;
        all.push(d);
        give.push(d.buffer);
        await new Promise((f) => setTimeout(f, 0));
      }
      port1.postMessage({ all }, give);
      const out = await made;
      port1.close();
      return out;
    },
  };
}
