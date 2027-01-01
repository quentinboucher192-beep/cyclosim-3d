// Lists of whole numbers as short text (differences, zigzag, 5 bits a character):
// the points of a route and the traces of the rides travel this way. Used by the
// application and by the server (serveur/).

export function packInts(list) {
  let out = '', last = 0;
  for (const x of list) {
    let v = x - last;
    last = x;
    v = v < 0 ? -v * 2 - 1 : v * 2;
    while (v >= 32) {
      out += String.fromCharCode(63 + 32 + (v % 32));
      v = Math.floor(v / 32);
    }
    out += String.fromCharCode(63 + v);
  }
  return out;
}

// Null: this is not such a text
export function unpackInts(text) {
  const out = [];
  let last = 0, v = 0, k = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i) - 63;
    if (!(c >= 0 && c < 64) || k > 2 ** 40) return null;
    v += (c % 32) * k;
    if (c >= 32) {
      k *= 32;
      continue;
    }
    last += v % 2 ? -(v + 1) / 2 : v / 2;
    out.push(last);
    v = 0;
    k = 1;
  }
  return k === 1 ? out : null;
}

// Points [lat, lon, alt]: 1e-6 degree (11 cm) and 10 cm of altitude
export const packPoints = (points) => [0, 1, 2].map((k) => packInts(points.map((p) => Math.round((p[k] || 0) * (k === 2 ? 10 : 1e6))))).join(' ');
export function unpackPoints(text) {
  const parts = String(text).split(' ').map(unpackInts);
  if (parts.length !== 3 || parts.some((p) => !p || p.length !== parts[0].length)) return null;
  return parts[0].map((v, i) => [v / 1e6, parts[1][i] / 1e6, parts[2][i] / 10]);
}
