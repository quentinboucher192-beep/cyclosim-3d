// Long work cut in slices, a few milliseconds of it in each picture, so that no
// picture waits for a piece of landscape. A job is a generator: it yields where
// it can be interrupted, every millisecond or two. A word that it yields names
// the part of the work that comes next, for the recorder (see perf.js).
import { perf } from '../perf/perf.js';

export class Slices {
  constructor() {
    this.jobs = [];
    this.now = false; // everything at once (loading, video)
  }

  get busy() {
    return this.jobs.length > 0;
  }

  // One more job, after the others: a promise of what it returns. dead(): it is
  // no longer worth going on with.
  do(gen, part, dead = null) {
    return new Promise((res, rej) => {
      this.jobs.push({ gen, part, dead, res, rej });
      if (this.now) this.run(Infinity);
    });
  }

  // Works for `ms`. True when nothing is left.
  run(ms) {
    if (this.running) return false; // (a job that asks for another one)
    this.running = true;
    const end = performance.now() + ms;
    try {
      while (this.jobs.length) {
        const j = this.jobs[0];
        let left = false;
        if (j.dead && j.dead()) {
          this.jobs.shift();
          j.gen.return();
          j.res();
          continue;
        }
        perf.begin(j.part);
        try {
          for (;;) {
            const r = j.gen.next();
            if (r.done) {
              this.jobs.shift();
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
          this.jobs.shift();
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
