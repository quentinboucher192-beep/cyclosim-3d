// The questions asked to the phone whose answer comes later (a file to choose…)
let n = 0;
const waiting = new Map();
window.__natif = (id, v) => {
  const f = waiting.get(id);
  waiting.delete(id);
  if (f) f(v);
};
export const native = {
  ouvrir: (u) => window.Pont.ouvrir(String(u)),
  demander: (what, o) => new Promise((done) => {
    const id = `q${++n}`;
    waiting.set(id, done);
    window.Pont.demander(id, what, JSON.stringify(o || {}));
  }),
};
