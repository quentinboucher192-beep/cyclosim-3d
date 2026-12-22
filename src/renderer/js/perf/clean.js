// Takes out of a text what could tell who the rider is: error messages and
// stacks hold the folders of the computer (so the name of the account),
// sometimes the name of a route, of a device, a place.
const HIDE = '…';

// words: names to remove wherever they are (rider, routes, devices, account)
export function clean(text, words = []) {
  let s = String(text ?? '');
  if (!s) return s;
  s = s.replace(/data:[^\s'")]+/gi, 'data:' + HIDE);
  // web addresses and paths: only the name of our own files stays
  s = s.replace(/(['"])([^'"\n]*[\\/][^'"\n]*)\1/g, (m, q, a) => q + name(a) + q); // (they may hold spaces)
  s = s.replace(/\b(?:file|https?|wss?|blob|ftp):\/*[^\s'"«»<>()|]*/gi, name);
  s = s.replace(/\b[A-Za-z]:[\\/][^:*?"'<>|«»\r\n()]*/g, name);
  s = s.replace(/\\\\[^:*?"'<>|«»\r\n()\s]+/g, name);
  s = s.replace(/(^|[\s'"«(=:,])((?:~|\.{0,2})\/(?:[^\s'"«»<>()|:/]+\/)*[^\s'"«»<>()|:]*)/g, (m, a, b) => (b.length < 3 ? m : a + name(b)));
  s = s.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, HIDE);
  s = hide(s, words);
  // what is quoted is often a name; a plain word of the code is kept
  s = s.replace(/«([^»]*)»/g, `« ${HIDE} »`);
  s = s.replace(/"([^"\n]*)"|“([^”\n]*)”|(?<![\p{L}])'([^'\n]*)'(?![\p{L}])/gu, (m, a, b, c) => {
    const v = a ?? b ?? c ?? '';
    return /^(?:…(?:\.\w+)?|[\w$.<>[\]-]{0,40})$/.test(v) ? m : m[0] + HIDE + m[m.length - 1];
  });
  s = s.replace(/\b(?:[0-9A-F]{2}[:-]){5}[0-9A-F]{2}\b/gi, HIDE); // addresses of devices
  s = s.replace(/[A-Za-z0-9+/_-]{28,}={0,2}/g, HIDE); // identifiers, keys
  s = s.replace(/[-+]?\d{1,3}[.,]\d{4,}/g, HIDE); // coordinates
  s = s.replace(/\b\d+(?:[.,]\d+)?\s?(?:W\/kg|W|bpm|kg)(?![\p{L}])/gu, HIDE);
  return s;
}

// Only the given words.
export function hide(text, words) {
  let s = String(text ?? '');
  for (const w of words) if (w && w.length > 2) s = s.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(w)}(?![\\p{L}\\p{N}])`, 'giu'), HIDE);
  return s;
}

// C:\Users\…\app.js:10:5 -> app.js:10:5; any other file: its extension only
function name(m) {
  const tail = m.replace(/[?#].*$/, '').split(/[\\/]/).pop() || '';
  const own = /^((?:app|main|preload|store|perf|tiles|music|strava|updater|views|index)\.(?:js|cjs|html))((?::\d+){0,2})/.exec(tail);
  if (own) return own[0];
  const ext = /\.([a-z0-9]{1,5})\b/i.exec(tail);
  return HIDE + (ext ? '.' + ext[1].toLowerCase() : '');
}
const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Every text of an object goes through clean(), at any depth.
export function cleanAll(v, words = []) {
  if (typeof v === 'string') return clean(v, words);
  if (Array.isArray(v)) return v.map((x) => cleanAll(x, words));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanAll(x, words)]));
  return v;
}

// The names to remove: the full ones, and each word of the names of people.
export function secretWords({ people = [], names = [] }) {
  const out = new Set();
  const put = (w) => {
    const t = String(w ?? '').trim();
    if (t.length > 2) out.add(t);
  };
  for (const p of people) {
    put(p);
    for (const w of String(p ?? '').split(/[\s._-]+/)) put(w);
  }
  names.forEach(put);
  return [...out].sort((a, b) => b.length - a.length);
}
