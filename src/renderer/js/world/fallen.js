// What the rain and the snow have left, and what is falling: each from 0 to 1, over the
// seconds of the ride. The road is wet within half a minute, and dries more slowly; the snow
// settles, then melts and leaves the road wet. Only told by the changes of the weather: a
// replay finds the same at the same place.
export const DRY = Object.freeze({ rain: 0, flakes: 0, wet: 0, snow: 0 });
const TIMES = { rain: [5, 4], flakes: [7, 6], wet: [22, 75], snow: [50, 45] }; // (s) to come, to go
const goal = (sky) => ({ rain: sky === 'rain' ? 1 : 0, flakes: sky === 'snow' ? 1 : 0, wet: sky === 'rain' ? 1 : sky === 'snow' ? 0.3 : 0, snow: sky === 'snow' ? 1 : 0 });

// (it had been so for long)
export const settled = (sky) => goal(sky);

// The same after s more seconds of this weather. toward: to come closer to these levels
// instead, no faster than they change.
export function fallen(L, sky, s, toward = null) {
  const G = toward || goal(sky), out = {}, thaw = L.snow > 0.02 && G.snow < L.snow;
  for (const k in TIMES) {
    // (snow that melts keeps the ground wet)
    const g = k === 'wet' && thaw && !toward ? Math.max(G.wet, 0.75) : G[k], d = g - L[k];
    out[k] = L[k] + Math.sign(d) * Math.min(Math.abs(d), Math.max(0, s) / TIMES[k][d > 0 ? 0 : 1]);
  }
  return out;
}

// list: the changes of a ride (see ride/daylight.js), t: now. null: never any of it.
export function fallenAt(list, t) {
  if (!list.some((c) => c[2] === 'rain' || c[2] === 'snow')) return null;
  // (150 s of the same weather: nothing is left of the one before)
  const until = (i) => Math.min(t, i + 1 < list.length ? list[i + 1][0] : t);
  let i = 0;
  for (let k = 1; k < list.length; k++) if (list[k][0] <= t && until(k) - list[k][0] >= 150) i = k;
  let L = settled(list[i][2]);
  for (i++; i < list.length && list[i][0] < t; i++) {
    // (in small steps: one of them waits for another, see thaw)
    for (let s = Math.min(150, until(i) - list[i][0]); s > 0; s -= 5) L = fallen(L, list[i][2], Math.min(5, s));
  }
  return L;
}
