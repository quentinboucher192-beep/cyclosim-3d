// Real pictures of the places a route goes by, from Wikimedia Commons, with their author
// and their licence. Looked for and downloaded only when the rider asks, once, before
// riding: they stay in <userData>/data/places/<route>. Only points of the route are sent.
const { app, net } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const API = process.env.CYCLOSIM_PHOTOS_URL || 'https://commons.wikimedia.org/w/api.php', FROM = process.env.CYCLOSIM_PHOTOS_URL ? /^http:\/\/127\.0\.0\.1:/ : /^https:\/\/(upload|thumb)\.wikimedia\.org\/wikipedia\/commons\//;
const MOST = 24, ASKS = 26, WIDE = 960, EACH = 190000; // pictures, searches, px, bytes of one of them (about)
const AVOID = /portrait|logo|blason|coat.of.arms|\bmap\b|\bcarte\b|\bplan\b|diagram|schéma|panneau|\bsign\b|tombe|grave|plaque|intérieur|interior|inside|gravure|engraving|stamp|scan|postcard|carte postale|document|\.pdf|menu|selfie|monument aux morts|insect|flower|fleur|bird|oiseau/i;
// (landscapes and monuments before shops and machines)
const FINE = /\bvue\b|\bview\b|panorama|paysage|landscape|\bcols?\b|\bpass\b|\blac\b|\blake\b|montagne|mountain|\bpic\b|aiguille|glacier|gorge|cascade|waterfall|vallée|valley|village|château|castle|chapelle|chapel|église|church|abbaye|pont\b|bridge|canal|rivière|falaise|cliff|virage|lacet|summit|sommet|belvédère|moulin|phare|plage|dusk|sunset|coucher/i;
const DULL = /\bcar\b|voiture|harley|moto|motorcycle|camion|truck|\bbus\b|avion|aircraft|headquarters|h[oô]tel\b|restaurant|résidence|\bboard\b|parking|travaux|construction|reconstruction|drapeau|flag|station|télé|orgue|organ|close-up|détail|detail|\bprix\b|festival|concert|statue|autel|altar|vitrail|poteau|boîte|entrance|office/i;
const neat = (s) => s.replace(/\s*-\s*panoramio\b.*$/i, '').replace(/\s*@\s*/g, ', ').replace(/[\s,(]*\b(19|20)\d\d\)?$/, '').replace(/\s+\d{1,3}$|\s*\(\d{6,}\)$/, '').replace(/[\s,;:–-]+$/, '').trim();
const dir = (id) => path.join(app.getPath('userData'), 'data', 'places', crypto.createHash('sha1').update(String(id)).digest('hex').slice(0, 20));
const wait = (s) => new Promise((ok) => setTimeout(ok, s * 1000));
const plain = (v, n) => String((v && v.value) || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, '’').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
let busy = null;

// The service says how long to wait when it is asked too much: it is listened to
async function ask(url, type, stop) {
  for (let i = 0; i < 6; i++) {
    if (stop()) throw new Error('Arrêté');
    const r = await net.fetch(url, { signal: AbortSignal.timeout(25000), headers: { 'User-Agent': 'CycloSim3D/' + app.getVersion() } });
    if (r.ok) {
      if (type === 'bytes') return Buffer.from(await r.arrayBuffer());
      const j = await r.json();
      if (!j.error) return j;
    } else if (r.status !== 429 && r.status < 500) throw new Error('HTTP ' + r.status);
    await wait(Math.min(60, Math.max(+r.headers.get('retry-after') || 0, 4 * (i + 1))));
  }
  throw new Error('Wikimedia Commons est très demandé en ce moment. Réessayez un peu plus tard.');
}

const far = (a, b) => Math.hypot((b[0] - a[0]) * 111320, (b[1] - a[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180));
// One picture of the answer -> what is kept of it, or null. line: the route
function judge(p, line) {
  const i = (p.imageinfo || [])[0], at = (p.coordinates || [])[0], m = (i && i.extmetadata) || {};
  if (!i || !at || i.mime !== 'image/jpeg' || !FROM.test(i.thumburl || '') || i.width < 1000 || i.width / i.height < 1.15 || i.width / i.height > 2.4) return null;
  const name = String(p.title || '').replace(/^[^:]*:/, '').replace(/\.jpe?g$/i, '').replace(/_/g, ' '), text = plain(m.ImageDescription, 400).replace(/^500px provided description:\s*/i, '').replace(/\s*\[#.*$/, ''), by = plain(m.Artist, 70), licence = plain(m.LicenseShortName, 30);
  if (!licence || AVOID.test(name) || AVOID.test(text)) return null;
  let k = 0, d = Infinity;
  line.forEach((q, n) => {
    const x = far(q, [at.lat, at.lon]);
    if (x < d) (d = x), (k = n);
  });
  const marks = plain(m.Assessments, 60);
  const first = text.split(/(?<=[.!?])\s/)[0], camera = /^(IMG|DSC|P\d|DJI|GOPR|\d)[\w -]*$/i.test(name);
  if (camera && !text) return null;
  return {
    at: k, where: `${at.lat},${at.lon}`, away: Math.round(d), title: (neat(camera ? first : name) || first || name).slice(0, 90), text: first.slice(0, 140), by: (by.length > 48 ? `${by.slice(0, 47)}…` : by) || 'Auteur inconnu', licence, page: String(i.descriptionurl || ''), url: i.thumburl, w: i.thumbwidth, h: i.thumbheight,
    score: (/featured/.test(marks) ? 3 : 0) + (/quality/.test(marks) ? 2 : 0) + (/valued/.test(marks) ? 1 : 0) - d / 1500 + (FINE.test(name + ' ' + first) ? 1.5 : 0) - (DULL.test(name + ' ' + first) ? 2 : 0) + (text ? 0.4 : 0) + Math.min(1, i.width / 5000),
  };
}
// The best ones, spread along the way
function choose(list, line, step) {
  const kept = [], apart = Math.max(500, (line.length * step) / (MOST * 1.4)) / step;
  for (const q of [...list].sort((a, b) => b.score - a.score)) {
    if (kept.length >= MOST) break;
    if (!kept.some((k) => Math.abs(k.at - q.at) < apart || k.url === q.url)) kept.push(q);
  }
  return kept.sort((a, b) => a.at - b.at);
}

// line: [[lat, lon]] every `step` m -> { list, bytes }
async function find(id, line, step, tell) {
  if (busy) throw new Error('Une recherche est déjà en cours.');
  const job = (busy = { stop: false });
  try {
    const length = line.length * step, n = Math.max(1, Math.min(ASKS, Math.ceil(length / 1800))), radius = Math.round(Math.max(700, Math.min(4000, (length / n) * 0.55))), found = new Map();
    for (let i = 0; i < n; i++) {
      tell({ part: i / n, say: 'Recherche des photos' });
      const [la, lo] = line[Math.min(line.length - 1, Math.round(((i + 0.5) / n) * line.length))];
      const q = new URLSearchParams({
        action: 'query', format: 'json', formatversion: '2', generator: 'geosearch', ggscoord: `${la}|${lo}`, ggsradius: String(radius), ggslimit: '50', ggsnamespace: '6', prop: 'imageinfo|coordinates', colimit: '50',
        iiprop: 'url|size|mime|extmetadata', iiurlwidth: String(WIDE), iiextmetadatafilter: 'Artist|LicenseShortName|ImageDescription|Assessments', iiextmetadatalanguage: 'fr',
      });
      for (const p of ((await ask(`${API}?${q}`, 'json', () => job.stop)).query || {}).pages || []) {
        const k = judge(p, line);
        if (k && k.score > -0.6 && k.away < Math.min(2500, radius * 1.3)) found.set(p.pageid || p.title, k);
      }
      await wait(0.4);
    }
    // (many pictures at the very same point: the point is that of the town, not theirs)
    const same = {};
    for (const q of found.values()) same[q.where] = (same[q.where] || 0) + 1;
    for (const q of found.values()) if (same[q.where] > 2) q.score -= 1.2;
    const list = choose([...found.values()], line, step);
    return { list: list.map(({ score, where, ...q }) => ({ ...q, d: Math.round(q.at * step) })), bytes: list.length * EACH };
  } finally {
    busy = null;
  }
}

async function download(id, list, tell) {
  if (busy) throw new Error('Un téléchargement est déjà en cours.');
  const job = (busy = { stop: false }), to = dir(id), kept = [];
  try {
    fs.mkdirSync(to, { recursive: true });
    for (const [i, q] of list.slice(0, MOST).entries()) {
      tell({ part: i / list.length, say: 'Téléchargement' });
      if (!FROM.test(q.url)) continue;
      let jpg = null;
      try {
        jpg = await ask(q.url, 'bytes', () => job.stop);
      } catch (e) {
        if (job.stop) throw e;
        continue; // (one that is missing does not stop the others)
      }
      if (!(jpg.length > 500 && jpg.length < 4e6 && jpg.readUInt16BE(0) === 0xffd8)) continue;
      const file = `${String(kept.length + 1).padStart(2, '0')}.jpg`;
      fs.writeFileSync(path.join(to, file), jpg);
      const { d, away, title, text, by, licence, page, w, h } = q;
      kept.push({ d, away, title, text, by, licence, page, w, h, file, bytes: jpg.length });
      await wait(0.25);
    }
    if (!kept.length) throw new Error('Aucune photo n’a pu être téléchargée. Réessayez plus tard.');
    const tmp = path.join(to, 'list.tmp');
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, id, at: new Date().toISOString(), list: kept }));
    fs.renameSync(tmp, path.join(to, 'list.json'));
    return kept;
  } finally {
    busy = null;
  }
}
const list = (id) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir(id), 'list.json'), 'utf8')).list || [];
  } catch {
    return [];
  }
};
const image = (id, n) => {
  const q = list(id)[n];
  return q && /^\d\d\.jpg$/.test(q.file) ? new Uint8Array(fs.readFileSync(path.join(dir(id), q.file))) : null;
};
// The track of the route has changed: the new distance of each picture, in the
// order of the list (null: the route no longer goes by, it is not shown any more).
function move(id, at) {
  const file = path.join(dir(id), 'list.json');
  if (!Array.isArray(at) || !fs.existsSync(file)) return false;
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc.list = (doc.list || []).map((q, i) => (Number.isFinite(at[i]) ? { ...q, d: Math.round(at[i]) } : null)).filter(Boolean).sort((a, b) => a.d - b.d);
  if (!doc.list.length) return drop(id), true;
  fs.writeFileSync(file + '.tmp', JSON.stringify(doc));
  fs.renameSync(file + '.tmp', file);
  return true;
}
const drop = (id) => fs.rmSync(dir(id), { recursive: true, force: true });
const stop = () => busy && (busy.stop = true);
module.exports = { find, download, list, image, drop, move, stop, judge, choose };
