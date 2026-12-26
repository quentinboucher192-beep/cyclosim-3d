// Minimal FIT activity encoder (file_id, event, record, lap, session, activity).
// The activity is flagged as cycling / virtual_activity so Strava imports it
// as a "Virtual Ride".

export const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z in unix seconds

const T = {
  enum: [0x00, 1],
  uint8: [0x02, 1],
  sint16: [0x83, 2],
  uint16: [0x84, 2],
  sint32: [0x85, 4],
  uint32: [0x86, 4],
  uint32z: [0x8c, 4],
  text: [0x07, 32], // UTF-8, ends with a zero
};
const INVALID = { 0x00: 0xff, 0x02: 0xff, 0x83: 0x7fff, 0x84: 0xffff, 0x85: 0x7fffffff, 0x86: 0xffffffff, 0x8c: 0 };

const CRC_TABLE = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];
export function fitCrc(bytes, crc = 0) {
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    let tmp = CRC_TABLE[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ CRC_TABLE[b & 0xf];
    tmp = CRC_TABLE[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ CRC_TABLE[(b >> 4) & 0xf];
  }
  return crc;
}

class Writer {
  constructor() {
    this.buf = new Uint8Array(1 << 16);
    this.dv = new DataView(this.buf.buffer);
    this.len = 0;
  }
  ensure(n) {
    if (this.len + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.len + n) size *= 2;
    const nb = new Uint8Array(size);
    nb.set(this.buf.subarray(0, this.len));
    this.buf = nb;
    this.dv = new DataView(nb.buffer);
  }
  u8(v) { this.ensure(1); this.dv.setUint8(this.len, v); this.len += 1; }
  text(size, v) {
    const b = new Uint8Array(size);
    // (whole characters only)
    new TextEncoder().encodeInto(String(v || ''), b.subarray(0, size - 1));
    this.ensure(size);
    this.buf.set(b, this.len);
    this.len += size;
  }
  value(base, v, room) {
    if (base === 0x07) return this.text(room, v);
    const size = { 0x00: 1, 0x02: 1, 0x83: 2, 0x84: 2, 0x85: 4, 0x86: 4, 0x8c: 4 }[base];
    this.ensure(size);
    const inv = v == null || !Number.isFinite(v);
    const o = this.len;
    switch (base) {
      case 0x00: case 0x02: this.dv.setUint8(o, inv ? INVALID[base] : Math.max(0, Math.min(254, Math.round(v)))); break;
      case 0x83: this.dv.setInt16(o, inv ? INVALID[base] : Math.max(-32767, Math.min(32766, Math.round(v))), true); break;
      case 0x84: this.dv.setUint16(o, inv ? INVALID[base] : Math.max(0, Math.min(65534, Math.round(v))), true); break;
      case 0x85: this.dv.setInt32(o, inv ? INVALID[base] : Math.round(v), true); break;
      case 0x86: this.dv.setUint32(o, inv ? INVALID[base] : Math.max(0, Math.min(4294967294, Math.round(v))), true); break;
      case 0x8c: this.dv.setUint32(o, inv ? 0 : Math.round(v) >>> 0, true); break;
    }
    this.len += size;
  }
  bytes() { return this.buf.subarray(0, this.len); }
}

// Message definitions: [global number, [[fieldNum, type, key], ...]]
const MSG = {
  course: [31, [[4, T.enum, 'sport'], [5, T.text, 'name']]],
  course_lap: [19, [
    [253, T.uint32, 'timestamp'], [2, T.uint32, 'start_time'], [3, T.sint32, 'start_lat'], [4, T.sint32, 'start_lon'], [5, T.sint32, 'end_lat'], [6, T.sint32, 'end_lon'],
    [7, T.uint32, 'total_elapsed_time'], [8, T.uint32, 'total_timer_time'], [9, T.uint32, 'total_distance'], [21, T.uint16, 'total_ascent'], [22, T.uint16, 'total_descent'],
  ]],
  course_record: [20, [[253, T.uint32, 'timestamp'], [0, T.sint32, 'lat'], [1, T.sint32, 'lon'], [2, T.uint16, 'altitude'], [5, T.uint32, 'distance']]],
  course_point: [32, [[254, T.uint16, 'message_index'], [1, T.uint32, 'timestamp'], [2, T.sint32, 'lat'], [3, T.sint32, 'lon'], [4, T.uint32, 'distance'], [5, T.enum, 'type'], [6, T.text, 'name']]],
  file_id: [0, [[0, T.enum, 'type'], [1, T.uint16, 'manufacturer'], [2, T.uint16, 'product'], [3, T.uint32z, 'serial'], [4, T.uint32, 'time_created']]],
  event: [21, [[253, T.uint32, 'timestamp'], [0, T.enum, 'event'], [1, T.enum, 'event_type'], [4, T.uint8, 'event_group']]],
  record: [20, [
    [253, T.uint32, 'timestamp'], [0, T.sint32, 'lat'], [1, T.sint32, 'lon'], [2, T.uint16, 'altitude'],
    [3, T.uint8, 'heart_rate'], [4, T.uint8, 'cadence'], [5, T.uint32, 'distance'], [6, T.uint16, 'speed'],
    [7, T.uint16, 'power'], [9, T.sint16, 'grade'],
  ]],
  lap: [19, [
    [254, T.uint16, 'message_index'], [253, T.uint32, 'timestamp'], [0, T.enum, 'event'], [1, T.enum, 'event_type'],
    [2, T.uint32, 'start_time'], [3, T.sint32, 'start_lat'], [4, T.sint32, 'start_lon'], [5, T.sint32, 'end_lat'], [6, T.sint32, 'end_lon'],
    [7, T.uint32, 'total_elapsed_time'], [8, T.uint32, 'total_timer_time'], [9, T.uint32, 'total_distance'],
    [11, T.uint16, 'total_calories'], [13, T.uint16, 'avg_speed'], [14, T.uint16, 'max_speed'],
    [15, T.uint8, 'avg_heart_rate'], [16, T.uint8, 'max_heart_rate'], [17, T.uint8, 'avg_cadence'], [18, T.uint8, 'max_cadence'],
    [19, T.uint16, 'avg_power'], [20, T.uint16, 'max_power'], [21, T.uint16, 'total_ascent'], [22, T.uint16, 'total_descent'],
    [24, T.enum, 'lap_trigger'], [25, T.enum, 'sport'], [39, T.enum, 'sub_sport'],
  ]],
  session: [18, [
    [254, T.uint16, 'message_index'], [253, T.uint32, 'timestamp'], [0, T.enum, 'event'], [1, T.enum, 'event_type'],
    [2, T.uint32, 'start_time'], [3, T.sint32, 'start_lat'], [4, T.sint32, 'start_lon'], [5, T.enum, 'sport'], [6, T.enum, 'sub_sport'],
    [7, T.uint32, 'total_elapsed_time'], [8, T.uint32, 'total_timer_time'], [9, T.uint32, 'total_distance'],
    [11, T.uint16, 'total_calories'], [14, T.uint16, 'avg_speed'], [15, T.uint16, 'max_speed'],
    [16, T.uint8, 'avg_heart_rate'], [17, T.uint8, 'max_heart_rate'], [18, T.uint8, 'avg_cadence'], [19, T.uint8, 'max_cadence'],
    [20, T.uint16, 'avg_power'], [21, T.uint16, 'max_power'], [22, T.uint16, 'total_ascent'], [23, T.uint16, 'total_descent'],
    [25, T.uint16, 'first_lap_index'], [26, T.uint16, 'num_laps'], [28, T.enum, 'trigger'], [34, T.uint16, 'normalized_power'],
  ]],
  activity: [34, [[253, T.uint32, 'timestamp'], [0, T.uint32, 'total_timer_time'], [1, T.uint16, 'num_sessions'], [2, T.enum, 'type'], [3, T.enum, 'event'], [4, T.enum, 'event_type'], [5, T.uint32, 'local_timestamp']]],
};

export const semi = (deg) => (deg == null ? null : Math.round((deg * 2147483648) / 180));

// A file: write(name of the message, its values) as often as needed, then finish().
export function fitWriter() {
  const w = new Writer();
  const locals = {};
  let nextLocal = 0;
  const write = (name, values) => {
    const [global, fields] = MSG[name];
    if (!(name in locals)) {
      const local = nextLocal++;
      locals[name] = local;
      w.u8(0x40 | local);
      w.u8(0);
      w.u8(0); // little endian
      w.u8(global & 0xff);
      w.u8(global >> 8);
      w.u8(fields.length);
      for (const [num, [base, size]] of fields) {
        w.u8(num);
        w.u8(size);
        w.u8(base);
      }
    }
    w.u8(locals[name]);
    for (const [, [base, size], key] of fields) w.value(base, values[key], size);
  };
  return { write, finish: () => fitFile(w.bytes()) };
}

export function encodeFit(ride) {
  const { write, finish } = fitWriter();

  const S = ride.samples;
  const n = S.t.length;
  const start = Math.floor(new Date(ride.startedAt).getTime() / 1000) - FIT_EPOCH;
  const sum = ride.summary;
  const end = start + Math.round(sum.duration || (n ? S.t[n - 1] : 0));
  const tzOffset = -new Date(ride.startedAt).getTimezoneOffset() * 60;

  write('file_id', { type: 4, manufacturer: 255, product: 1, serial: 12345 + (start % 100000), time_created: start });
  write('event', { timestamp: start, event: 0, event_type: 0, event_group: 0 });
  for (let i = 0; i < n; i++) {
    write('record', {
      timestamp: start + Math.round(S.t[i]),
      lat: semi(S.lat[i]),
      lon: semi(S.lon[i]),
      altitude: S.alt[i] == null ? null : (S.alt[i] + 500) * 5,
      heart_rate: S.hr[i] || null,
      cadence: S.cad[i] == null ? null : S.cad[i],
      distance: S.dist[i] * 100,
      speed: S.speed[i] * 1000,
      power: S.power[i],
      grade: S.grade[i] * 100,
    });
  }
  write('event', { timestamp: end, event: 0, event_type: 4, event_group: 0 });
  const common = {
    timestamp: end, start_time: start,
    start_lat: semi(S.lat[0]), start_lon: semi(S.lon[0]), end_lat: semi(S.lat[n - 1]), end_lon: semi(S.lon[n - 1]),
    total_elapsed_time: (sum.duration || 0) * 1000, total_timer_time: (sum.duration || 0) * 1000,
    total_distance: (sum.distance || 0) * 100, total_calories: sum.kcal,
    avg_speed: (sum.avgSpeed || 0) * 1000, max_speed: (sum.maxSpeed || 0) * 1000,
    avg_heart_rate: sum.avgHr || null, max_heart_rate: sum.maxHr || null,
    avg_cadence: sum.avgCadence || null, max_cadence: sum.maxCadence || null,
    avg_power: sum.avgPower, max_power: sum.maxPower,
    total_ascent: sum.ascent, total_descent: sum.descent,
    sport: 2, sub_sport: 58, event_type: 1, message_index: 0,
  };
  write('lap', { ...common, event: 9, lap_trigger: 7 });
  write('session', { ...common, event: 8, first_lap_index: 0, num_laps: 1, trigger: 0, normalized_power: sum.np });
  write('activity', { timestamp: end, total_timer_time: (sum.duration || 0) * 1000, num_sessions: 1, type: 0, event: 26, event_type: 1, local_timestamp: end + tzOffset });

  return finish();
}

function fitFile(data) {
  const header = new Uint8Array(14);
  const hv = new DataView(header.buffer);
  hv.setUint8(0, 14);
  hv.setUint8(1, 0x20);
  hv.setUint16(2, 2140, true);
  hv.setUint32(4, data.length, true);
  header.set([0x2e, 0x46, 0x49, 0x54], 8); // ".FIT"
  hv.setUint16(12, fitCrc(header.subarray(0, 12)), true);
  const out = new Uint8Array(14 + data.length + 2);
  out.set(header, 0);
  out.set(data, 14);
  const crc = fitCrc(out.subarray(0, 14 + data.length));
  out[14 + data.length] = crc & 0xff;
  out[15 + data.length] = crc >> 8;
  return out;
}
