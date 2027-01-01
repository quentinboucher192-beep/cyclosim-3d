// Position of the rider on the screen.
//
// The ride advances 20 times a second while the picture is drawn 60 times or
// more. Drawn as it is, the rider would stand still for a few pictures, then
// jump (40 cm at 30 km/h) while the camera glides: he seems to teleport on
// himself. Here he moves in every picture at his own speed, and the small
// difference with the ride itself is made up without being seen.

export class RiderMotion {
  constructor(s = 0) {
    this.s = s;
  }

  // Jump to a position (lap restart, resumed ride).
  set(s) {
    this.s = s;
  }

  /**
   * @param {number} dt     seconds since the last picture
   * @param {number} truth  where the ride is at the time of this picture (m)
   * @param {number} v      speed (m/s), 0 when the ride is paused
   */
  update(dt, truth, v) {
    const next = this.s + v * dt; // where the speed alone leads
    const err = truth - next;
    // far away: the application was held up, or the ride was moved
    if (Math.abs(err) > Math.max(5, v * 1.5)) return (this.s = truth);
    let fix = err * (1 - Math.exp(-3 * dt));
    // stopped: the last centimetres are not left to a glide that never ends
    if (v < 0.5) fix = Math.sign(err) * Math.min(Math.abs(err), Math.max(Math.abs(fix), 0.25 * dt));
    this.s = Math.max(this.s, next + fix); // never backwards
    return this.s;
  }
}

// Camera (or any point) that follows a moving target with a delay of 1/k s:
// exact for a target at constant speed during the picture, so the distance kept
// does not depend on the time each picture took.
export function follow(pos, from, to, k, dt) {
  if (!(dt > 0)) return pos;
  const e = Math.exp(-k * dt), c = (1 - e) / (k * dt);
  pos.x = to.x + (pos.x - from.x) * e - (to.x - from.x) * c;
  pos.y = to.y + (pos.y - from.y) * e - (to.y - from.y) * c;
  pos.z = to.z + (pos.z - from.z) * e - (to.z - from.z) * c;
  return pos;
}
