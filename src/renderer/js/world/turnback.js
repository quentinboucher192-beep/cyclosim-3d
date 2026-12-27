// A half-turn on the spot between the points i and i + 1 (out and back on one
// road): the road goes as far as the rider does and ends there in a half-circle.
const HALF_TURN = 2; // (radians)
export const turnsBack = (route, i) => i + 1 < route.n && Math.abs(Math.atan2(route.tx[i] * route.tz[i + 1] - route.tz[i] * route.tx[i + 1], route.tx[i] * route.tx[i + 1] + route.tz[i] * route.tz[i + 1])) > HALF_TURN;
// ahead: metres from the point i to where the rider turns; y(d): the height d
// metres after the point i; along: how far ahead the point i + 1 is
export function turningPlace(route, i) {
  const vx = route.x[i + 1] - route.x[i], vz = route.z[i + 1] - route.z[i], along = vx * route.tx[i] + vz * route.tz[i], up = route.y[i + 1] - route.y[i];
  return { ahead: Math.max(0, Math.min(route.ds, (route.ds + along) / 2)), along, aside: Math.abs(vx * route.tz[i] - vz * route.tx[i]), y: (d) => route.y[i] + (along > 0.3 ? up * Math.min(1, d / along) : 0) };
}
// A roundabout has no shoulders: from the point before it to the one after it,
// the rims of the road go down into the ground (0 or 1).
export const atRing = (route, i) => (route.onRing && (route.onRing[i] || route.onRing[i - 1] || route.onRing[i + 1]) ? 1 : 0);
