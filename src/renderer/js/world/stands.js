// A forest is made of stands: the trees of a kind, and of an age, together, by patches
// of 100 to 500 m with a ragged edge. The trees that are sown (terrain.js) and the picture
// of the land beyond them (farland.js) ask the same thing at the same place.
// noise: of the route; h: the altitude (m).
const hold = (v) => (v < 0.03 ? 0.03 : v > 0.97 ? 0.97 : v);
// the share of the firs among the trees there (as many in all as without the stands)
export const firsAt = (noise, x, z, h) => hold(0.5 + 6 * ((h > 1300 ? 0.88 : h > 800 ? 0.66 : 0.34) - 0.5 + 0.7 * noise.fbm(x / 170 + 9.3, z / 170, 2) + 0.4 * noise.noise(x / 460, z / 460 - 7.9)));
// spruces among the firs, oaks among the others
export const firstAt = (noise, x, z, h) => hold(0.5 + 6 * ((h > 900 ? 0.44 : 0.5) - 0.5 + 0.9 * noise.fbm(x / 140, z / 140 + 5.1, 2)));
// their tone (-1 old and dark, 1 young and pale)
export const toneAt = (noise, x, z) => Math.max(-1, Math.min(1, 3 * noise.fbm(x / 230 - 4.7, z / 230 + 2.2, 2) + 0.8 * noise.noise(x / 610 + 3.3, z / 610)));
