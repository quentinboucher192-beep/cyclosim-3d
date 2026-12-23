// Reads a ride recorded by a watch or a bike computer: .fit, .gpx, .tcx, or the
// .zip in which some sites wrap them. Only what a training plan needs:
// { start (ms), seconds (moving), km, up, hr (mean), maxHr, beats: {bpm: seconds}, bike }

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

// points: [{ t (s), hr, dist (m, from the start), alt }]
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
  return { start: points[0].t * 1000, seconds, km: dists.length ? dists[dists.length - 1] / 1000 : null, up: Math.round(up), ...heart(beats), bike: true };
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
  const tcx = all(doc, 'Trackpoint');
  if (tcx.length) {
    const sport = (all(doc, 'Activity')[0] || doc.documentElement).getAttribute('Sport');
    const r = sum(tcx.map((p) => ({ t: time(p, 'Time'), hr: val((all(p, 'HeartRateBpm')[0] || p), 'Value'), dist: val(p, 'DistanceMeters'), alt: val(p, 'AltitudeMeters') })));
    return r && { ...r, bike: !/running/i.test(sport || '') };
  }
  let dist = 0, last = null;
  const r = sum(all(doc, 'trkpt').map((p) => {
    const lat = +p.getAttribute('lat'), lon = +p.getAttribute('lon');
    if (last) dist += metres(last, [lat, lon]);
    last = [lat, lon];
    return { t: time(p, 'time'), hr: val(p, 'hr'), dist, alt: val(p, 'ele') };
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
      points.push({ t: clock + FIT_EPOCH, hr: m[3], dist: m[5] == null ? null : m[5] / 100, alt: alt == null ? null : alt / 5 - 500 });
    } else if (d.num === 18) rides.push(m);
  }
  const r = sum(points), s = rides[0];
  if (!s) return r;
  const all = (id) => rides.reduce((a, m) => a + (m[id] || 0), 0);
  return {
    ...(r || { beats: null }),
    start: ((s[2] || points[0]?.t - FIT_EPOCH) + FIT_EPOCH) * 1000,
    seconds: all(8) / 1000 || (r ? r.seconds : 0),
    km: all(9) ? all(9) / 100000 : r ? r.km : null,
    up: all(22) || (r ? r.up : 0),
    hr: (r && r.hr) || s[16] || null,
    maxHr: (r && r.maxHr) || s[17] || null,
    bike: s[5] == null || s[5] === 2 || s[5] === 0 || s[5] === 21,
  };
}
