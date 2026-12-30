// Bluetooth LE fitness protocols: parsers and command builders (pure functions).

export const UUID = {
  FTMS: 0x1826,
  FTMS_INDOOR_BIKE_DATA: 0x2ad2,
  FTMS_CONTROL_POINT: 0x2ad9,
  FTMS_STATUS: 0x2ada,
  FTMS_FEATURE: 0x2acc,
  CPS: 0x1818,
  CPS_MEASUREMENT: 0x2a63,
  CSC: 0x1816,
  CSC_MEASUREMENT: 0x2a5b,
  HRS: 0x180d,
  HR_MEASUREMENT: 0x2a37,
  BATTERY: 0x180f,
  FEC: '6e40fec1-b5a3-f393-e0a9-e50e24dcca9e',
  FEC_NOTIFY: '6e40fec2-b5a3-f393-e0a9-e50e24dcca9e',
  FEC_WRITE: '6e40fec3-b5a3-f393-e0a9-e50e24dcca9e',
  // (inside the Cycling Power service of the Wahoo trainers)
  WAHOO_CONTROL: 'a026e005-0a7d-4ab3-97fa-f1500f9feb8b',
};

export const ALL_SERVICES = [UUID.FTMS, UUID.CPS, UUID.CSC, UUID.HRS, UUID.FEC, UUID.BATTERY];

// ---------------------------------------------------------------- FTMS ---
// Indoor Bike Data (0x2AD2)
export function parseIndoorBikeData(dv) {
  const flags = dv.getUint16(0, true);
  let o = 2;
  const r = {};
  if (!(flags & 0x0001)) { r.speed = dv.getUint16(o, true) / 100; o += 2; } // km/h
  if (flags & 0x0002) o += 2; // average speed
  if (flags & 0x0004) { r.cadence = dv.getUint16(o, true) / 2; o += 2; }
  if (flags & 0x0008) o += 2; // average cadence
  if (flags & 0x0010) { r.distance = dv.getUint16(o, true) | (dv.getUint8(o + 2) << 16); o += 3; }
  if (flags & 0x0020) { r.resistance = dv.getInt16(o, true); o += 2; }
  if (flags & 0x0040) { r.power = dv.getInt16(o, true); o += 2; }
  if (flags & 0x0080) o += 2; // average power
  if (flags & 0x0100) o += 5; // energy
  if (flags & 0x0200) { r.hr = dv.getUint8(o); o += 1; }
  return r;
}

export const FTMS_OP = {
  REQUEST_CONTROL: 0x00,
  RESET: 0x01,
  SET_TARGET_POWER: 0x05,
  START: 0x07,
  STOP: 0x08,
  SET_SIM: 0x11,
  RESPONSE: 0x80,
};

// Result codes of the control point response (0x80, op, result)
export const FTMS_RESULT = { 1: 'acceptée', 2: 'non prise en charge', 3: 'paramètre invalide', 4: 'échec', 5: 'contrôle refusé' };

// Fitness Machine Feature (0x2ACC): what the trainer says it can do.
export function parseFtmsFeatures(dv) {
  const machine = dv.getUint32(0, true);
  const target = dv.byteLength >= 8 ? dv.getUint32(4, true) : 0;
  return {
    machine,
    target,
    power: !!(target & (1 << 3)), // Power Target Setting
    resistance: !!(target & (1 << 2)),
    sim: !!(target & (1 << 13)), // Indoor Bike Simulation Parameters
  };
}

// (the wind sent to the trainer is always 0: the wind of the landscape is only
// for the eyes, it never touches the ride)
export function ftmsSimCommand({ grade = 0, crr = 0.004, cw = 0.51 }) {
  const b = new DataView(new ArrayBuffer(7));
  b.setUint8(0, FTMS_OP.SET_SIM);
  b.setInt16(1, 0, true); // wind speed: none
  b.setInt16(3, Math.round(clamp(grade, -40, 40) * 100), true);
  b.setUint8(5, Math.round(clamp(crr, 0, 0.0255) * 10000));
  b.setUint8(6, Math.round(clamp(cw, 0, 2.55) * 100));
  return new Uint8Array(b.buffer);
}

export function ftmsTargetPowerCommand(watts) {
  const b = new DataView(new ArrayBuffer(3));
  b.setUint8(0, FTMS_OP.SET_TARGET_POWER);
  b.setInt16(1, Math.round(clamp(watts, 0, 4000)), true);
  return new Uint8Array(b.buffer);
}

// ------------------------------- Wahoo's own control (KICKR, KICKR SNAP) ---
// Used by the Wahoo trainers made before FTMS. One command at a time on a single
// characteristic: the operation, then 16-bit little-endian numbers.
export const WAHOO_OP = { UNLOCK: 0x20, ERG: 0x42, SIM: 0x43, GRADE: 0x46, WIND: 0x47 };

function wahooCommand(op, ...numbers) {
  const b = new DataView(new ArrayBuffer(1 + numbers.length * 2));
  b.setUint8(0, op);
  numbers.forEach((n, i) => b.setUint16(1 + i * 2, clamp(Math.round(n), 0, 65535), true));
  return new Uint8Array(b.buffer);
}

export const wahooUnlock = () => new Uint8Array([WAHOO_OP.UNLOCK, 0xee, 0xfc]);

export const wahooTargetPower = (watts) => wahooCommand(WAHOO_OP.ERG, clamp(watts, 0, 4000));

// Weight of the rider and the bike, tyres, air (density × frontal area). The
// applications that know this command do not agree on the unit of the tyres (a
// thousandth or a ten-thousandth): 0 is the same in both, and the tyres are
// added to the slope (wahooGrade).
export const wahooSimulation = ({ kg = 80, tyres = 0, cw = 0.51 }) => wahooCommand(WAHOO_OP.SIM, kg * 100, tyres, cw * 1000);

// Slope from −100 % (0) to +100 % (65535), flat = 32768. Tyres with a rolling
// resistance of 0.004 hold back like a slope of 0.4 %.
export const wahooGrade = (grade, crr = 0) => wahooCommand(WAHOO_OP.GRADE, (clamp(grade + crr * 100, -100, 100) / 100 + 1) * 32768);

// (always none: the wind of the landscape is only for the eyes)
export const wahooNoWind = () => wahooCommand(WAHOO_OP.WIND, 32768);

// Answer to a command: [1 = done, operation, …]
export function parseWahooAnswer(dv) {
  if (dv.byteLength < 2) return null;
  return { done: dv.getUint8(0) === 1, code: dv.getUint8(0), op: dv.getUint8(1) };
}

// ------------------------------------------------------ Cycling Power ---
export function parseCyclingPower(dv) {
  const flags = dv.getUint16(0, true);
  const r = { power: dv.getInt16(2, true) };
  let o = 4;
  if (flags & 0x0001) o += 1; // pedal power balance
  if (flags & 0x0004) o += 2; // accumulated torque
  if (flags & 0x0010) {
    r.wheelRevs = dv.getUint32(o, true);
    r.wheelTime = dv.getUint16(o + 4, true); // 1/2048 s
    o += 6;
  }
  if (flags & 0x0020) {
    r.crankRevs = dv.getUint16(o, true);
    r.crankTime = dv.getUint16(o + 2, true); // 1/1024 s
    o += 4;
  }
  return r;
}

// ------------------------------------------------ Speed & Cadence (CSC) ---
export function parseCsc(dv) {
  const flags = dv.getUint8(0);
  let o = 1;
  const r = {};
  if (flags & 0x01) {
    r.wheelRevs = dv.getUint32(o, true);
    r.wheelTime = dv.getUint16(o + 4, true); // 1/1024 s
    o += 6;
  }
  if (flags & 0x02) {
    r.crankRevs = dv.getUint16(o, true);
    r.crankTime = dv.getUint16(o + 2, true);
    o += 4;
  }
  return r;
}

// Cadence from cumulative crank revolutions (handles 16-bit roll-over).
export class CrankCadence {
  constructor() {
    this.last = null;
    this.cadence = 0;
    this.lastChange = 0;
  }
  update(revs, time1024, now = performance.now()) {
    if (this.last) {
      const dRev = (revs - this.last.revs + 65536) % 65536;
      const dT = ((time1024 - this.last.time + 65536) % 65536) / 1024;
      if (dRev > 0 && dT > 0) {
        const c = (dRev / dT) * 60;
        if (c < 250) this.cadence = c;
        this.lastChange = now;
      } else if (now - this.lastChange > 2500) this.cadence = 0;
    } else this.lastChange = now;
    this.last = { revs, time: time1024 };
    return this.cadence;
  }
}

// Speed of a wheel (km/h) from its cumulative revolutions, times in 1/2048 s.
export class WheelSpeed {
  constructor(circumference = 2.1) {
    this.circumference = circumference;
    this.last = null;
    this.speed = 0;
    this.lastChange = 0;
  }
  update(revs, time2048, now = performance.now()) {
    if (this.last) {
      const dRev = (revs - this.last.revs + 4294967296) % 4294967296;
      const dT = ((time2048 - this.last.time + 65536) % 65536) / 2048;
      if (dRev > 0 && dT > 0) {
        const v = ((dRev * this.circumference) / dT) * 3.6;
        if (v < 150) this.speed = v;
        this.lastChange = now;
      } else if (now - this.lastChange > 2500) this.speed = 0;
    } else this.lastChange = now;
    this.last = { revs, time: time2048 };
    return this.speed;
  }
}

// ------------------------------------------------------- Heart rate ---
export function parseHeartRate(dv) {
  const flags = dv.getUint8(0);
  return { hr: flags & 0x01 ? dv.getUint16(1, true) : dv.getUint8(1) };
}

// ---------------------------------------- ANT+ FE-C over BLE (Tacx) ---
export function fecMessage(page) {
  const msg = new Uint8Array(13);
  msg[0] = 0xa4; // sync
  msg[1] = 0x09; // length
  msg[2] = 0x4f; // acknowledged data
  msg[3] = 0x05; // channel
  msg.set(page, 4);
  let x = 0;
  for (let i = 0; i < 12; i++) x ^= msg[i];
  msg[12] = x;
  return msg;
}

// Page 51 – track resistance (grade, rolling resistance)
export function fecTrackResistance(grade, crr = 0.004) {
  const g = Math.round((clamp(grade, -200, 200) + 200) * 100);
  return fecMessage([0x33, 0xff, 0xff, 0xff, 0xff, g & 0xff, (g >> 8) & 0xff, Math.round(clamp(crr, 0, 0.0127) / 0.00005)]);
}

// Page 49 – target power (ERG), 0.25 W units
export function fecTargetPower(watts) {
  const p = Math.round(clamp(watts, 0, 4000) * 4);
  return fecMessage([0x31, 0xff, 0xff, 0xff, 0xff, 0xff, p & 0xff, (p >> 8) & 0xff]);
}

// Page 50 – air resistance: no wind (127 = 0 km/h), nobody to draft behind
export function fecWindResistance(cw = 0.51) {
  return fecMessage([0x32, 0xff, 0xff, 0xff, 0xff, Math.round(cw * 100), 127, 100]);
}

// Page 70 – ask the trainer to send back one of its data pages (used to
// confirm the gradient / target power it really holds).
export function fecRequestPage(page) {
  return fecMessage([0x46, 0xff, 0xff, 0xff, 0xff, 0x02, page & 0xff, 0x01]);
}

// Page 55 – user configuration (weights)
export function fecUserConfig(userKg, bikeKg) {
  const u = Math.round(clamp(userKg, 0, 655) * 100);
  const b = Math.round(clamp(bikeKg, 0, 50) / 0.05);
  return fecMessage([0x37, u & 0xff, (u >> 8) & 0xff, 0xff, ((b & 0x0f) << 4) | 0x0, (b >> 4) & 0xff, 70, 0x00]);
}

export function parseFecMessage(dv) {
  if (dv.byteLength < 12 || dv.getUint8(0) !== 0xa4) return null;
  const page = dv.getUint8(4);
  const r = { page };
  if (page === 0x10) {
    r.speed = (dv.getUint16(8, true) / 1000) * 3.6; // km/h
    const hr = dv.getUint8(10);
    if (hr > 0 && hr < 255) r.hr = hr;
  } else if (page === 0x33) {
    r.grade = Math.round((dv.getUint16(9, true) * 0.01 - 200) * 100) / 100; // echo of page 51
  } else if (page === 0x31) {
    r.targetPower = dv.getUint16(10, true) / 4; // echo of page 49
  } else if (page === 0x19) {
    const cad = dv.getUint8(6);
    if (cad !== 0xff) r.cadence = cad;
    r.power = dv.getUint8(9) | ((dv.getUint8(10) & 0x0f) << 8);
    if (r.power === 0xfff) delete r.power;
  }
  return r;
}

export function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}
