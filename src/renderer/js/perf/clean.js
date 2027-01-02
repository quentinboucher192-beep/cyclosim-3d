// Takes out of a text what could tell who the rider is or where they live:
// error messages and stacks hold the folders of the computer (so the name of
// the account), sometimes the name of a file, of a route, of a device, a place.
// When in doubt it goes: a hole in a message costs less than a name.
const HIDE = '…';

// The only files whose name stays, with the position in them.
const OWN = String.raw`(?:app|main|preload|store|perf|programs|greedy|priority|tiles|vectiles|music|strava|updater|views|index)\.(?:js|cjs|html)`;
const PLACE = new RegExp(String.raw`(?<![\w.\\/-])${OWN}(?::\d+){0,2}(?!\w)`, 'g');
const OWN_TAIL = new RegExp(`^${OWN}(?::\\d+){0,2}`);

// The files of the rider say where they ride, and with whom: the whole name
// goes, whatever its length. The others: their last word.
const THEIRS = 'gpx|tcx|fit|kml|kmz|geojson|zwo|erg|mrc|csv|mp4|webm|mov|mp3|m4a|aac|wav|ogg|oga|opus|flac|wma';
const FILES = THEIRS + '|js|cjs|mjs|map|css|html?|node|wasm|asar|glb|gltf|bin|hdr|ktx2|jsonl?|xml|zip|gz|jpe?g|png|webp|gif|heic|txt|pdf|bak|tmp|lnk|exe|dll|ini|log|dat|db';
const FILE = new RegExp(String.raw`(?<=^|[:|(«"“\n])(?:[^:|(«»"“”\n]|\([^()|\n]*\))*?\.(${THEIRS})(?![\p{L}\p{N}_])`, 'giu');
const FILE2 = new RegExp(String.raw`(?<![\p{L}\p{N}_.…-])[\p{L}\p{N}_.-]+\.(${FILES})(?![\p{L}\p{N}_])`, 'giu');
const NAMED = /((?:Fichier (?:illisible|trop volumineux) :|Aucun point GPS trouvé dans)\s)[^|\n]*[^|\s]/gi; // (messages of the application)

// A path of Windows, macOS or Linux. The names in it may hold spaces,
// apostrophes and parentheses: it goes on to its last folder, then to an
// extension that is known, or to the end of the sentence.
const DIRS = String.raw`(?:(?:[^:*?"<>|«»\r\n]|:(?=[^\s\\/:]{1,40}[\\/]))*[\\/])?`;
const CHAR = String.raw`(?:[^:*?"'’<>|«»\r\n\\/()]|(?<=[\p{L}\p{N}])['’](?=[\p{L}\p{N}])|\([^()\\/:*?"<>|\r\n]*\))`;
const LAST = String.raw`(?:${CHAR}*?\.(?:${FILES})(?![\p{L}\p{N}_])(?::\d+){0,2}|${CHAR}*)`;
const PATHS = [
  String.raw`\bfile:[\\/]*(?:[A-Za-z]:[\\/]+)?`,
  String.raw`(?<![\p{L}\p{N}])[A-Za-z]:[\\/]+`,
  String.raw`\\{2,}[^\\/:*?"<>|\s]+[\\/]+`, // \\computer\folder
  String.raw`(?<![\p{L}\p{N}_.])(?:~|[\\/]+(?:Users|home|root|Volumes|media|mnt|private|var|tmp|opt|srv|data|run|usr|etc|Applications|Library|System|Utilisateurs))[\\/]+`,
].map((s) => new RegExp(s + DIRS + LAST, 'giu'));

const BRAND = 'KICKR|TICKR|ELEMNT|Wahoo|Tacx|Suito|Direto|Drivo|Justo|Tuo|Rivo|Zumo|Garmin|Suunto|Coros|Favero|Assioma|Saris|JetBlack|Magene|Coospo|Bkool|4iiii|Quarq|DZero|InPower|2INpower|Xplova|Minoura|Thinkrider|Bushido|Van ?Rysel';
const MODEL = String.raw`(?:[ _:-]{0,2}(?:[A-Z]{0,5}\d[A-Z0-9]*|CORE|SNAP|BIKE|SHIFT|MOVE|ROLLR|TRAINER|SMART|DUO|DUAL|PRO|PLUS|XR|FIT|T|S|Neo|Flux|Vortex)(?![\p{L}\p{N}]))`;
const DEVICE = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:(?:${BRAND})${MODEL}*|(?:HRM|Elite|Polar|Stages|Zwift|Kinetic|Shimano|Rotor|Rally|Neo|Flux|Vortex|Volt)${MODEL}+)(?![\p{L}\p{N}])`, 'giu');
const MIME = String.raw`(?:image|audio|video|text|application|font|model)\/[\w.+-]+`;
const CODE = new RegExp(String.raw`^(?:…(?:\.\w+)?|[\w$.<>[\]\u0001\u0002-]{0,40}|${MIME})$`);
const TYPE = new RegExp(`^${MIME}$`);

// words: what secretWords() gives, names to remove wherever they are
const NONE = [];
export function clean(text, words = NONE) {
  const s = String(text ?? '');
  if (!s) return s;
  // (the same texts come back all along a ride)
  let memo = done.get(words);
  if (!memo || memo.size > 5000) done.set(words, (memo = new Map()));
  let out = memo.get(s);
  if (out === undefined) memo.set(s, (out = cleanOne(s, words)));
  return out;
}
const done = new WeakMap();

function cleanOne(s, words) {
  // our own files, with the position in them, are put aside until the end
  const kept = [], halved = CUT.has(s.length);
  const keep = (m) => `\u0001${kept.push(m) - 1}\u0002`;
  const name = (m) => {
    const tail = m.replace(/[?#].*$/, '').split(/[\\/]/).pop() || '', own = OWN_TAIL.exec(tail);
    if (own) return keep(own[0]);
    const ext = KNOWN.exec(tail);
    return HIDE + (ext ? '.' + ext[1].toLowerCase() : '');
  };
  s = s.replace(/[\u0001\u0002]/g, '');
  if (halved) s = s.replace(/[^\s|]*$/, '');
  s = s.replace(PLACE, keep);
  s = s.replace(/data:[^\s'")]+/gi, 'data:' + HIDE);
  // addresses, as they are written (no space in them)…
  s = s.replace(/\b(?!file:)[a-z][a-z0-9+.-]{1,20}:\/\/(?:[^\s'"«»<>()|]|\([^\s()|]*\))*/gi, name);
  s = s.replace(URL_FILE, name);
  // …then the same letters written in other ways, and the folders
  s = readable(s);
  for (const re of PATHS) s = s.replace(re, name);
  s = s.replace(/(['"])([^'"\n]*[\\/][^'"\n]*)\1/g, (m, q, a) => (TYPE.test(a) ? m : q + name(a) + q));
  s = s.replace(/(^|[\s'"«(=:,[])((?:~|\.{0,2})\/(?:[^\s'"«»<>()|:/]+\/)*[^\s'"«»<>()|:]*)/g, (m, a, b) => (b.length < 3 ? m : a + name(b)));
  s = s.replace(/(^|[\s'"«(=:,[])((?:[^\s'"«»<>()|:\\/]+\\)+[^\s'"«»<>()|:\\/]*)/g, (m, a, b) => a + name(b));
  s = s.replace(/[\p{L}\p{N}_.+-]+@[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)+/gu, HIDE);
  if (halved) s = whole(s, words);
  s = hide(s, words);
  s = s.replace(NAMED, `$1${HIDE}`).replace(FILE, (m, ext) => (/…\.\w+$/.test(m) ? m : `${/^\s/.test(m) ? ' ' : ''}${HIDE}.${ext.toLowerCase()}`)).replace(FILE2, (m, ext) => `${HIDE}.${ext.toLowerCase()}`);
  s = s.replace(DEVICE, HIDE);
  // what is quoted is often a name; a plain word of the code is kept
  s = s.replace(/«([^»]*)(?:»|$)/g, `« ${HIDE} »`);
  s = s.replace(/"([^"\n]*)"|“([^”\n]*)”|(?<!\p{L})'([^'\n]*)'(?!\p{L})/gu, (m, a, b, c, at, all) => (CODE.test(a ?? b ?? c ?? '') || /remote method $/.test(all.slice(0, at)) ? m : m[0] + HIDE + m[m.length - 1]));
  s = s.replace(/(?<!\w)(?:[0-9A-F]{2}[:-]){5}[0-9A-F]{2}(?!\w)/gi, HIDE); // addresses of devices…
  s = s.replace(/(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?![\w.])|(?<![\w:])(?:[0-9a-f]{0,4}:){3,7}[0-9a-f]{0,4}(?![\w:])/gi, HIDE); // …and of computers
  // identifiers and keys (GL_INVALID_FRAMEBUFFER_OPERATION is not one)
  s = s.replace(/[A-Za-z0-9+/_-]{28,}={0,2}/g, (m) => (/\d/.test(m) && !/^[A-Z][A-Za-z]*(?:_[A-Za-z0-9]{1,14})+$/.test(m) ? HIDE : m));
  s = s.replace(/(?<!\w)[\w$-]{1,8}~\d(?:\.\w{1,3})?(?!\w)/g, HIDE); // the short names of Windows
  s = s.replace(/[-+]?\d{1,3}[.,]\d{2,}\s*[,;/ ]\s*[-+]?\d{1,3}[.,]\d{2,}|[-+]?\d{1,3}[.,]\d{4,}/g, HIDE); // coordinates…
  s = s.replace(/\b\d{1,2}([\\/_ -])\d{3,7}\1\d{3,7}\b/g, HIDE); // …and squares of a map
  s = s.replace(/(?<![\w.])\d{7,}(?!\w)/g, HIDE); // (the number of an account, of a ride)
  s = s.replace(/(?<![\w.,])\d+(?:[.,]\d+)?\s?(?:W\/kg|watts?|W|bpm|kg|kcal)(?!\p{L})/giu, HIDE);
  return s.replace(/…(?:[\s_,-]*…(?!\.\w))+/g, HIDE).replace(/\u0001(\d+)\u0002/g, (m, i) => kept[+i]);
}
const KNOWN = new RegExp(`\\.(${FILES})(?::\\d+)*$`, 'i');
const URL_FILE = new RegExp(String.raw`\bfile:[\\/]*[^\s'"«»<>()|]*\.(?:${FILES})(?::\d+){0,2}(?=$|[\s'"«»<>()|,;])`, 'gi');

// %C3%A9, \u00e9, &eacute; and Ã© are all é.
function readable(s) {
  for (let i = 0; i < 2; i++) {
    s = s.replace(/(?:%[0-9a-f]{2})+/gi, (m) => {
      try {
        return decodeURIComponent(m);
      } catch {
        return m.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
      }
    });
    s = s.replace(/\\u\{([0-9a-f]{1,5})\}|\\u([0-9a-f]{4})|\\x([0-9a-f]{2})/gi, (_, a, b, c) => String.fromCodePoint(parseInt(a || b || c, 16)));
    s = s.replace(/&#(?:x([0-9a-f]{2,5})|(\d{2,6}));/gi, (_, a, b) => String.fromCodePoint(a ? parseInt(a, 16) : +b));
  }
  s = s.replace(/&(\w)(?:acute|grave|circ|uml|cedil|tilde|ring|slash|caron);/g, '$1').replace(/&(\w+);/g, (m, k) => ENTITIES[k] || m);
  s = s.replace(LATIN, (m) => {
    try {
      return UTF8.decode(Uint8Array.from(m, (c) => (c.charCodeAt(0) < 256 ? c.charCodeAt(0) : 128 + WINDOWS.indexOf(c))));
    } catch {
      return m;
    }
  });
  return s.replace(/[\u0000\u0003-\u0008\u200b-\u200f\u2060\ufeff]/g, '').normalize('NFC');
}

const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—', laquo: '«', raquo: '»', oelig: 'œ', OElig: 'Œ', aelig: 'æ', szlig: 'ß' };
// (UTF-8 read as if it were Latin, or the Latin of Windows)
const WINDOWS = '€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ', NEXT = '[\\u0080-\\u00bf€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]';
const LATIN = new RegExp(`[\\u00c2-\\u00df]${NEXT}|[\\u00e0-\\u00ef]${NEXT}{2}|[\\u00f0-\\u00f4]${NEXT}{3}`, 'g'), UTF8 = new TextDecoder('utf-8', { fatal: true });

// The main process cuts long texts at these lengths before they come here:
// what is left of a name at the end would not be recognised.
const CUT = new Set([300, 400, 600, 1500, 3000]);
function whole(s, words) {
  words = listed(words);
  const all = squash(s);
  let most = 3;
  for (const { key } of words) for (let k = Math.min(key.length - 1, all.length); k > most; k--) if (all.endsWith(key.slice(0, k))) most = k;
  if (most < 4) return s;
  let i = s.length;
  while (i > 0 && most > 0) if (/[\p{L}\p{N}]/u.test(s[--i])) most--;
  return s.slice(0, i) + HIDE;
}
export const cut = (text, max) => (text.length <= max ? text : text.slice(0, max).replace(/[^\s|]*$/, '') + HIDE);

// Letters and figures only, without accents: « Tour du lac », tour-du-lac and
// TourDuLac are the same.
const squash = (t) => String(t).normalize('NFD').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').replace(/ß/g, 'ss').replace(/ø/gi, 'o').replace(/ł/gi, 'l').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// Only the given names. There can be thousands of them: only those whose first
// letters are in the text are looked for.
export function hide(text, words) {
  words = listed(words);
  let s = String(text ?? ''), all = squash(s);
  for (const o of candidates(all, words)) {
    if (!all.includes(o.key)) continue;
    const t = s.replace((o.re = o.re || pattern(o)), HIDE);
    if (t !== s) all = squash((s = t));
  }
  return s;
}

const indexes = new WeakMap(), FIRST = 4;
function candidates(all, words) {
  if (words.length < 40) return words;
  let by = indexes.get(words);
  if (!by) {
    indexes.set(words, (by = new Map()));
    words.forEach((o, i) => {
      const k = o.key.length < FIRST ? '' : o.key.slice(0, FIRST);
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(i);
    });
  }
  const found = new Set(by.get(''));
  for (let i = 0; i + FIRST <= all.length; i++) for (const w of by.get(all.slice(i, i + FIRST)) || []) found.add(w);
  return [...found].sort((a, b) => a - b).map((i) => words[i]); // (the longest first)
}

const LIKE = { a: 'aàáâãäåāăą', c: 'cçćč', d: 'dďđ', e: 'eèéêëēėęě', g: 'gğ', i: 'iìíîïī', l: 'lł', n: 'nñńň', o: 'oòóôõöøōő', r: 'rř', s: 'sśşš', t: 'tťţ', u: 'uùúûüūůű', y: 'yýÿ', z: 'zźżž' };
const letter = (c) => (LIKE[c] ? `[${LIKE[c]}]` : escape(c));
const escape = (w) => w.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
// The name with any accents, and any signs (or none) between its words. Stuck
// to other letters on one side it is still a name, when it is somebody's.
function pattern({ text, key, person, exact }) {
  const start = '(?<![\\p{L}\\p{N}])', end = '(?![\\p{L}\\p{N}])';
  if (exact || key.length < 3) return new RegExp(start + escape(text) + end, 'gu'); // (as it is written: « Jo », not « JO »)
  const parts = text.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').split(/[^\p{L}\p{N}\p{M}]+/u).map(squash).filter(Boolean);
  const body = parts.map((p) => p.replace(/oe|ae|ss|./gu, (c) => ({ oe: `(?:${letter('o')}${letter('e')}|œ)`, ae: `(?:${letter('a')}${letter('e')}|æ)`, ss: `(?:${letter('s')}{2}|ß)` })[c] || letter(c))).join('[^\\p{L}\\p{N}\\r\\n|\\u0001\\u0002]{0,4}');
  return new RegExp(person && key.length > 4 ? `${start}${body}|${body}${end}` : `${start}${body}${end}`, 'giu');
}

// (names given as plain texts, not by secretWords: never let through in silence)
const lists = new WeakMap();
function listed(words) {
  if (typeof words[0] !== 'string') return words;
  if (!lists.has(words)) lists.set(words, secretWords({ people: words }));
  return lists.get(words);
}

// The names to remove, the longest first. people: rider, account, computer, with
// each word of their names (« de » or « van » alone is nobody); names: routes,
// rides, devices…, with the proper nouns in them (« Montée de chez Mamie »).
const LITTLE = /^(?:de|du|des|la|le|les|van|von|der|den|da|di|do|dos|el|al|ben|bin|san|st|saint|and|the|et|pc)$/i;
const EXT = new RegExp(`\\.(?:${FILES})$`, 'i');
export function secretWords({ people = [], names = [] }) {
  const out = new Map();
  const put = (w, person, exact = false) => {
    const text = String(w ?? '').normalize('NFC').trim(), key = squash(text), id = key.length < 3 ? text : key;
    if (key.length > (person ? 1 : 2) && (!out.has(id) || person || (out.get(id).exact && !exact))) out.set(id, { text, key, person, exact });
  };
  for (const w of names) {
    const s = String(w ?? '').normalize('NFC');
    put(s, false);
    put(s.replace(EXT, ''), false);
    for (const [n] of s.matchAll(/(?<=[^\p{L}\p{N}])\p{Lu}\p{Ll}{3,}(?![\p{L}\p{N}])/gu)) put(n, false, true);
  }
  for (const p of people) {
    put(p, true);
    for (const w of String(p ?? '').split(/[\s._-]+/)) if (!LITTLE.test(w)) put(w, true);
  }
  return [...out.values()].sort((a, b) => b.key.length - a.key.length);
}
