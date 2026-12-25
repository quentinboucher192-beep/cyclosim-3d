// The samples of a ride in little room: whole numbers, each one as what it adds
// to the one before (null: no measure). One sample a second. Pure.
const HOW = { lat: 1e5, lon: 1e5, alt: 10, dist: 10, speed: 100, hr: 1, cad: 1, power: 1 };

export function pack(S, blind = false) {
  const out = { n: S.t.length };
  for (const k of Object.keys(HOW)) {
    if (!S[k] || (blind && k === 'power') || !S[k].some((v) => v != null)) continue;
    let last = 0;
    out[k] = Array.from(S[k], (v) => {
      if (v == null || !Number.isFinite(v)) return null;
      const x = Math.round(v * HOW[k]), d = x - last;
      last = x;
      return d;
    });
  }
  return out;
}

export function unpack(P) {
  const S = { t: Array.from({ length: P.n }, (_, i) => i) };
  for (const k of Object.keys(HOW)) {
    if (!P[k]) continue;
    let last = 0;
    S[k] = P[k].map((d) => (d == null ? null : (last += d) / HOW[k]));
  }
  return S;
}
