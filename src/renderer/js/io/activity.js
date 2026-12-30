// Reads a ride recorded by a watch or a bike computer: .fit, .gpx, .tcx, or the
// .zip in which some sites wrap them. Only what a training plan needs:
// { start (ms), seconds (moving), km, up, hr (mean), maxHr, beats: {bpm: seconds}, bike,
//   track: [[lat, lon, alt]] or null }

const FIT_EPOCH = 631065600;
const GAP = 60; // s without a point: the ride was paused

export async function readActivity(name, bytes) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) [name, bytes] = await unzip(bytes);
  const isFit = bytes.length > 14 && String.fromCharCode(...bytes.subarray(8, 12)) === '.FIT';
  const r = isFit ? readFit(bytes) : readTrack(new TextDecoder().decode(bytes));
  if (!r || !(r.seconds > 60) || !Number.isFinite(r.start)) throw new Error(`Aucune sortie avec ses heures dans « ${name} »`);
  return r;
}

// The same from what Strava gives second by second (a: its activity)
export function readStreams(a, st) {
  const { time = [], distance = [], heartrate = [], altitude = [], latlng = [] } = st, t0 = Date.parse(a.start) / 1000;
  return sum(time.map((t, i) => ({ t: t0 + t, hr: heartrate[i], dist: distance[i] ?? null, alt: altitude[i] ?? null, lat: latlng[i] ? latlng[i][0] : NaN, lon: latlng[i] ? latlng[i][1] : NaN })));
}

// Only where it went: a planned route, without its hours, does too
export async function readTrackOnly(name, bytes) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const r = await readActivity(name, bytes).catch(() => null);
  if (r && r.track) return r.track;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) [name, bytes] = await unzip(bytes);
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml');
  const track = trackIn(['trkpt', 'rtept'].flatMap((tag) => Array.from(doc.getElementsByTagNameNS('*', tag))).map((p) => {
    const alt = p.getElementsByTagNameNS('*', 'ele')[0];
    return { lat: parseFloat(p.getAttribute('lat')), lon: parseFloat(p.getAttribute('lon')), alt: alt && Number.isFinite(parseFloat(alt.textContent)) ? parseFloat(alt.textContent) : null };
  }));
  if (!track) throw new Error(`Aucun parcours GPS dans « ${name} »`);
  return track;
}

async function unzip(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Archive illisible');
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0 && v.getUint32(p, true) === 0x02014b50; i--) {
    const how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), n = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + n));
    if (/\.(fit|gpx|tcx)$/i.test(name)) {
      const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), data = b.slice(from, from + size);
      if (how === 0) return [name, data];
      const out = new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')));
      return [name, new Uint8Array(await out.arrayBuffer())];
    }
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  throw new Error('Aucun fichier .fit, .gpx ou .tcx dans cette archive');
}

// Where it went: a point every 8 m at most, some thousands in all
function trackIn(points) {
  const all = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && (p.lat || p.lon));
  let length = 0;
  for (let i = 1; i < all.length; i++) length += metres([all[i - 1].lat, all[i - 1].lon], [all[i].lat, all[i].lon]);
  if (length < 200) return null; // (a home trainer)
  const step = Math.max(8, length / 8000), out = [];
  all.forEach((p, i) => {
    const at = [+p.lat.toFixed(6), +p.lon.toFixed(6), p.alt == null ? null : Math.round(p.alt * 10) / 10];
    if (!out.length || i === all.length - 1 || metres(out[out.length - 1], at) >= step) out.push(at);
  });
  return out;
}

// points: [{ t (s), hr, dist (m, from the start), alt, lat, lon }]
function sum(points) {
  points = points.filter((p) => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
  if (points.length < 2) return null;
  const beats = {};
  let seconds = 0, up = 0, low = null;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dt = b.t - a.t;
    const still = a.dist != null && b.dist != null && b.dist - a.dist < 0.4 * dt;
    if (dt > 0 && dt <= GAP && !still) {
      seconds += dt;
      if (b.hr > 30 && b.hr < 240) beats[Math.round(b.hr)] = (beats[Math.round(b.hr)] || 0) + dt;
    }
    if (b.alt == null) continue;
    if (low == null || b.alt < low) low = b.alt;
    else if (b.alt > low + 3) {
      up += b.alt - low;
      low = b.alt;
    }
  }
  const dists = points.map((p) => p.dist).filter((d) => d != null);
  // the same second by second, for the segments
  const t0 = points[0].t, streams = { time: points.map((p) => Math.round(p.t - t0)), latlng: points.map((p) => (Number.isFinite(p.lat) && Number.isFinite(p.lon) && (p.lat || p.lon) ? [p.lat, p.lon] : null)), altitude: points.map((p) => p.alt), distance: dists.length === points.length ? dists : null, heartrate: points.map((p) => p.hr), watts: points.map((p) => p.w) };
  return { streams, start: points[0].t * 1000, seconds, km: dists.length ? dists[dists.length - 1] / 1000 : null, up: Math.round(up), ...heart(beats), track: trackIn(points), bike: true };
}
function heart(beats) {
  let n = 0, s = 0, maxHr = 0;
  for (const [b, t] of Object.entries(beats)) {
    n += t;
    s += b * t;
    maxHr = Math.max(maxHr, +b);
  }
  return n > 60 ? { hr: Math.round(s / n), maxHr, beats } : { hr: null, maxHr: null, beats: null };
}

function readTrack(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return null;
  const all = (root, tag) => Array.from(root.getElementsByTagNameNS('*', tag));
  const val = (root, tag) => {
    const e = all(root, tag)[0], n = e ? parseFloat(e.textContent) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const time = (root, tag) => Date.parse((all(root, tag)[0] || { textContent: '' }).textContent.trim()) / 1000;
  const tcx = all(doc, 'Trackpoint'), nan = (v) => (v == null ? NaN : v);
  if (tcx.length) {
    const sport = (all(doc, 'Activity')[0] || doc.documentElement).getAttribute('Sport');
    const r = sum(tcx.map((p) => ({ t: time(p, 'Time'), hr: val((all(p, 'HeartRateBpm')[0] || p), 'Value'), w: val(p, 'Watts') ?? undefined, dist: val(p, 'DistanceMeters'), alt: val(p, 'AltitudeMeters'), lat: nan(val(p, 'LatitudeDegrees')), lon: nan(val(p, 'LongitudeDegrees')) })));
    return r && { ...r, bike: !/running/i.test(sport || '') };
  }
  let dist = 0, last = null;
  const r = sum(all(doc, 'trkpt').map((p) => {
    const lat = +p.getAttribute('lat'), lon = +p.getAttribute('lon');
    if (last) dist += metres(last, [lat, lon]);
    last = [lat, lon];
    return { t: time(p, 'time'), hr: val(p, 'hr'), w: val(p, 'power') ?? undefined, dist, alt: val(p, 'ele'), lat, lon };
  }));
  const type = all(doc, 'type')[0];
  return r && { ...r, bike: !/run|hik|walk|swim/i.test(type ? type.textContent : '') };
}
function metres(a, b) {
  const k = Math.PI / 180, x = (b[1] - a[1]) * k * Math.cos(((a[0] + b[0]) / 2) * k), y = (b[0] - a[0]) * k;
  return Math.hypot(x, y) * 6371000;
}

// FIT: messages described in the file itself. 20 = one point, 18 = the whole ride.
const INVALID = { 0: 0xff, 1: 0x7f, 2: 0xff, 3: 0x7fff, 4: 0xffff, 5: 0x7fffffff, 6: 0xffffffff, 10: 0, 11: 0, 12: 0 };
const SIZE = { 0: 1, 1: 1, 2: 1, 3: 2, 4: 2, 5: 4, 6: 4, 10: 1, 11: 2, 12: 4 };
function readFit(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), end = Math.min(b.length, b[0] + v.getUint32(4, true)), defs = {}, points = [], rides = [];
  let p = b[0], clock = 0;
  if (b.length < b[0] + v.getUint32(4, true)) throw new Error('Fichier incomplet : téléchargez-le à nouveau');
  while (p < end) {
    const h = b[p++], packed = h & 0x80, local = packed ? (h >> 5) & 3 : h & 15;
    if (!packed && h & 0x40) {
      const big = b[p + 1] === 1, d = { big, num: v.getUint16(p + 2, !big), fields: [], extra: 0 };
      let n = b[p + 4];
      p += 5;
      for (; n > 0; n--, p += 3) d.fields.push([b[p], b[p + 1], b[p + 2] & 0x1f]);
      if (h & 0x20) for (n = b[p++]; n > 0; n--, p += 3) d.extra += b[p + 1];
      defs[local] = d;
      continue;
    }
    const d = defs[local], m = {};
    if (!d) break;
    for (const [id, size, type] of d.fields) {
      const one = SIZE[type], le = !d.big;
      if (one && one <= size && p + size <= end) {
        const x = one === 1 ? (type === 1 ? v.getInt8(p) : v.getUint8(p)) : one === 2 ? (type === 3 ? v.getInt16(p, le) : v.getUint16(p, le)) : type === 5 ? v.getInt32(p, le) : v.getUint32(p, le);
        if (x !== INVALID[type]) m[id] = x;
      }
      p += size;
    }
    p += d.extra;
    // (a short header holds the last 5 bits of the time)
    if (packed) clock += ((h & 31) - (clock & 31) + 32) & 31;
    else if (m[253]) clock = m[253];
    if (d.num === 20) {
      const alt = m[78] ?? m[2];
      points.push({ t: clock + FIT_EPOCH, hr: m[3], w: m[7], dist: m[5] == null ? null : m[5] / 100, alt: alt == null ? null : alt / 5 - 500, lat: m[0] == null ? NaN : (m[0] * 180) / 2 ** 31, lon: m[1] == null ? NaN : (m[1] * 180) / 2 ** 31 });
    } else if (d.num === 18) rides.push(m);
  }
  const r = sum(points), s = rides[0];
  if (!s) return r;
  const all = (id) => rides.reduce((a, m) => a + (m[id] || 0), 0);
  return {
    ...(r || { beats: null, track: null }),
    start: ((s[2] || points[0]?.t - FIT_EPOCH) + FIT_EPOCH) * 1000,
    seconds: all(8) / 1000 || (r ? r.seconds : 0),
    km: all(9) ? all(9) / 100000 : r ? r.km : null,
    up: all(22) || (r ? r.up : 0),
    hr: (r && r.hr) || s[16] || null,
    maxHr: (r && r.maxHr) || s[17] || null,
    bike: s[5] == null || s[5] === 2 || s[5] === 0 || s[5] === 21,
  };
}
