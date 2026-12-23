// Long work cut in slices, a few milliseconds of it in each picture, so that no
// picture waits for a piece of landscape. A job is a generator: it yields where
// it can be interrupted, every millisecond or two. A word that it yields names
// the part of the work that comes next, for the recorder (see perf.js).
import { perf } from '../perf/perf.js';

export class Slices {
  constructor() {
    this.jobs = [];
    this.now = false; // everything at once (loading, video)
    this.late = false; // something is missing around the rider: the mountains wait
  }

  get busy() {
    return this.jobs.length > 0;
  }

  // Nothing is being made, but perhaps the mountains.
  get free() {
    return this.jobs.every((j) => j.far);
  }

  // One more job, after the others: a promise of what it returns. dead(): it is
  // no longer worth going on with.
  do(gen, part, dead = null) {
    return new Promise((res, rej) => {
      this.jobs.push({ gen, part, dead, res, rej, far: part === 'horizon' });
      if (this.now) this.run(Infinity);
    });
  }

  // (the mountains share no list with the tiles: they alone can be left half made)
  _next() {
    return (this.late && this.jobs.find((j) => !j.far)) || this.jobs[0];
  }

  _drop(j) {
    this.jobs.splice(this.jobs.indexOf(j), 1);
  }

  // Works for `ms`. True when nothing is left.
  run(ms) {
    if (this.running) return false; // (a job that asks for another one)
    this.running = true;
    const end = performance.now() + ms;
    try {
      while (this.jobs.length) {
        const j = this._next();
        let left = false;
        if (j.dead && j.dead()) {
          this._drop(j);
          j.gen.return();
          j.res();
          continue;
        }
        perf.begin(j.part);
        try {
          for (;;) {
            const r = j.gen.next();
            if (r.done) {
              this._drop(j);
              j.res(r.value);
              break;
            }
            if (typeof r.value === 'string' && r.value !== j.part) {
              perf.end(j.part);
              perf.begin((j.part = r.value));
            }
            if (performance.now() >= end) {
              left = true;
              break;
            }
          }
        } catch (e) {
          this._drop(j);
          j.rej(e);
        }
        perf.end(j.part);
        if (left || performance.now() >= end) break;
      }
    } finally {
      this.running = false;
    }
    return !this.jobs.length;
  }

  // Drops what was not finished.
  clear() {
    for (const j of this.jobs.splice(0)) j.gen.return();
  }
}

// The whole of a job at once.
export function atOnce(gen) {
  for (;;) {
    const r = gen.next();
    if (r.done) return r.value;
  }
}

// A turn for the page: it answers, and draws its progress bar when it is time.
// (A message, not a timer: nothing is waited for.)
let ring = null;
export const turn = () =>
  new Promise((res) => {
    if (!ring) {
      const { port1, port2 } = new MessageChannel(), next = [];
      port1.onmessage = () => next.shift()();
      ring = (f) => {
        next.push(f);
        port2.postMessage(0);
      };
    }
    ring(res);
  });

// A job on its own, `ms` at a time, a turn for the page in between. A number
// that it yields says how far it is: report(0 to 1).
export async function spread(gen, report = () => {}, ms = 6) {
  for (;;) {
    const end = performance.now() + ms;
    do {
      const r = gen.next();
      if (r.done) return r.value;
      if (typeof r.value === 'number') report(r.value);
    } while (performance.now() < end);
    await turn();
  }
}

// The pictures that the page paints itself (walls, waves, tufts of grass): at
// once, unless a 3D is being made. They are then put on its list, and painted
// while the graphics card writes the programs (see warmup.js).
let list = null;
export const painting = {
  // which 3D is being made (a picture it has already asked for is not there yet)
  get for() {
    return list;
  },
  // f() with what it wants painted put on the list `l`
  on(l, f) {
    list = l;
    try {
      return f();
    } finally {
      list = null;
    }
  },
};
// (part: of the work, for the recorder)
export function paint(job, part) {
  if (list) list.push([job, part]);
  else atOnce(job);
}
// What was put on such a list is now painted with the landscape, before it.
export function paintWith(slices, l) {
  for (const [job, part] of l) slices.do(job, part).catch((e) => console.warn(part, e));
}
