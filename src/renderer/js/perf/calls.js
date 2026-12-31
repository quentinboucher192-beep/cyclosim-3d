// Every call to the main process, timed from the page. The functions stay the
// same: same arguments, same answers, same errors. What the times are used for
// is not decided here (see pagewatch.js); the arguments are never looked at.

// The recorders do not measure their own calls.
const OWN = new Set(['hello', 'start', 'append', 'finish', 'pulse', 'note', 'screen', 'look', 'day', 'saveDay'].map((k) => 'perf:' + k));
// These wait for the rider (a window of the system), for the internet or for
// Windows (the list of the programs, up to a minute).
export const waits = (name) => /^(?:files:(?:open|save)|video:choose|music:import|strava:(?!status)|updates:(?!state)|tiles:(?:estimate|download)|app:(?:setSoftwareRendering|restart)|perf:programs|loadFilm:open|cloud:(?:join|call|leave))/.test(name);

// done(name, start, end): told of each answer; idle(): then. awaited: those
// whose answer has not come, without the ones of waits(); since(t): is there
// one that was asked from then on?
export const calls = {
  done: null, idle: null, early: [], awaited: new Set(),
  since: (t) => [...calls.awaited].some((c) => c.at >= t - 1),
};

export function timedApi(raw) {
  const out = {};
  for (const group of Object.keys(raw)) {
    const g = raw[group];
    if (!g || typeof g !== 'object') {
      out[group] = g;
      continue;
    }
    out[group] = {};
    for (const k of Object.keys(g)) {
      const name = `${group}:${k}`;
      out[group][k] = typeof g[k] !== 'function' || /^on[A-Z]/.test(k) || OWN.has(name) ? g[k] : timed(name, g[k]);
    }
  }
  return out;
}

function timed(name, f) {
  const counted = !waits(name);
  return (...args) => {
    const c = { at: performance.now() }, p = f(...args);
    if (!p || typeof p.then !== 'function') return p;
    if (counted) calls.awaited.add(c);
    // (the answer goes through: an error that nobody catches is still seen)
    return p.then(
      (v) => {
        over(name, c);
        return v;
      },
      (e) => {
        over(name, c);
        throw e;
      },
    );
  };
}

function over(name, c) {
  calls.awaited.delete(c);
  try {
    if (calls.done) calls.done(name, c.at, performance.now());
    else if (calls.early.length < 200) calls.early.push([name, c.at, performance.now()]);
    if (calls.idle) calls.idle();
  } catch (e) {
    calls.done = calls.idle = null;
    console.warn('perf', e);
  }
}
