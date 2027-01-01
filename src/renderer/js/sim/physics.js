// Cycling physics: virtual speed from measured power and the road gradient.
// m·a = F_drive − m·g·sinθ − Crr·m·g·cosθ − ½·ρ·CdA·v²

export const G = 9.80665;

export class BikePhysics {
  constructor(params = {}) {
    this.v = 0; // m/s
    this.setParams(params);
  }

  setParams({ riderKg = 75, bikeKg = 8.5, cda = 0.32, crr = 0.004, efficiency = 0.976 } = {}) {
    this.mass = riderKg + bikeKg;
    this.inertialMass = this.mass + 1.4; // rotating wheels
    this.cda = cda;
    this.crr = crr;
    this.eff = efficiency;
  }

  static airDensity(altitude) {
    return 1.225 * Math.exp(-Math.max(-400, altitude) / 8434);
  }

  // All that holds the bike back at speed v (N); under 0 on a descent that goes by itself.
  force(v, gradePct, altitude = 0, shelter = 0) {
    const theta = Math.atan(gradePct / 100), m = this.mass;
    return m * G * Math.sin(theta) + this.crr * m * G * Math.cos(theta) + 0.5 * BikePhysics.airDensity(altitude) * this.cda * (1 - shelter) * v * v;
  }

  // Advance by dt seconds; returns distance travelled during the step.
  // shelter: share of the resistance of the air taken away by a rider in front (draft.js)
  step(dt, power, gradePct, altitude = 0, shelter = 0) {
    const theta = Math.atan(gradePct / 100);
    const m = this.mass;
    const rho = BikePhysics.airDensity(altitude);
    const v = this.v;
    const fGrav = m * G * Math.sin(theta);
    const fRoll = this.crr * m * G * Math.cos(theta) * (v > 0.05 ? 1 : 0);
    const fAero = 0.5 * rho * this.cda * (1 - shelter) * v * v;
    const fDrive = (Math.max(0, power) * this.eff) / Math.max(v, 1.2);
    let a = (fDrive - fGrav - fRoll - fAero) / this.inertialMass;
    let nv = v + a * dt;
    if (nv < 0) nv = 0; // no rolling backwards
    this.v = Math.min(nv, 33); // 120 km/h safety cap
    return ((v + this.v) / 2) * dt;
  }

  // Some watts, or what it takes to go on at 5 km/h where the road is steeper than they allow
  enough(watts, gradePct, altitude = 0) {
    return gradePct > 0 ? Math.max(watts, this.powerFor(1.4, gradePct, altitude)) : watts;
  }

  // Steady-state power needed to hold speed v (used by the "virtual rider" demo).
  powerFor(v, gradePct, altitude = 0) {
    const theta = Math.atan(gradePct / 100);
    const m = this.mass;
    const rho = BikePhysics.airDensity(altitude);
    const f = m * G * Math.sin(theta) + this.crr * m * G * Math.cos(theta) + 0.5 * rho * this.cda * v * v;
    return Math.max(0, (f * v) / this.eff);
  }
}
