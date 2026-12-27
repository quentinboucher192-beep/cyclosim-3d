// A forest is made of stands: the trees of a kind, and of an age, together, by patches
// of 100 to 300 m with a ragged edge. The trees that are sown (terrain.js) and the picture
// of the land beyond them (farland.js) ask the same thing at the same place.
// noise: of the route; h: the altitude (m).
const hold = (v) => (v < 0.04 ? 0.04 : v > 0.96 ? 0.96 : v);
// the share of the firs among the trees there (as many in all as without the stands)
export const firsAt = (noise, x, z, h) => hold(0.5 + 4.5 * ((h > 1300 ? 0.9 : h > 800 ? 0.68 : 0.32) - 0.5 + 0.85 * noise.fbm(x / 170 + 9.3, z / 170, 2)));
// spruces among the firs, oaks among the others
export const firstAt = (noise, x, z, h) => hold(0.5 + 4.5 * ((h > 900 ? 0.44 : 0.5) - 0.5 + 0.9 * noise.fbm(x / 120, z / 120 + 5.1, 2)));
// their tone (-1 old and dark, 1 young and pale)
export const toneAt = (noise, x, z) => Math.max(-1, Math.min(1, 3.4 * noise.fbm(x / 210 - 4.7, z / 210 + 2.2, 2)));
