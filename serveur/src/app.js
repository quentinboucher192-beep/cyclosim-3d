// The server of a group of friends: accounts by invitation, shared routes, and
// rankings on them. Written on Request/Response and on the interface of D1, so the
// same code runs at Cloudflare (index.js) and on any computer with Node (node.js).
//
// What it never receives: an e-mail, a password, a heart rate, a weight, the hours
// of a ride. A device proves who it is with a long random key, of which only the
// fingerprint is kept here.
import { unpackInts, unpackPoints } from '../../src/renderer/js/cloud/pack.js';

const DAY = 864e5;
const LIMITS = { routes: 200, segments: 30, points: 20000, routeText: 6e5, traceText: 6e4, efforts: 40, body: 9e5 };

class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const no = (status, message) => {
  throw new Refusal(status, message);
};

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const print = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const random = (n) => hex(crypto.getRandomValues(new Uint8Array(n)).buffer);
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // (32 of them, none that looks like another)
const newCode = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b, i) => (i && i % 4 === 0 ? '-' : '') + LETTERS[b % 32]).join('');
const cleanCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function text(v, least, most, what) {
  const s = String(v == null ? '' : v).normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (s.length < least || s.length > most) no(400, `${what} : de ${least} à ${most} caractères.`);
  return s;
}
const number = (v, lo, hi, what) => (typeof v === 'number' && v >= lo && v <= hi ? v : no(400, `${what} : valeur refusée.`));

// ------------------------------------------------------------------ routes --

// Heights and distances of the points, worked out here: never believed
function lineOf(points) {
  const s = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], k = Math.PI / 180, c = Math.cos(((a[0] + b[0]) / 2) * k);
    s.push(s[i - 1] + 6371008.8 * k * Math.hypot(b[0] - a[0], (b[1] - a[1]) * c));
  }
  return s;
}
function heightAt(points, s, d) {
  let lo = 0, hi = s.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (s[m] <= d) lo = m;
    else hi = m;
  }
  const w = s[hi] - s[lo];
  return points[lo][2] + (w > 0 ? ((d - s[lo]) / w) * (points[hi][2] - points[lo][2]) : 0);
}

// The pictures of a card: numbers only, of a known length
const numbers = (v, most, what) => (Array.isArray(v) && v.length <= most && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? v : no(400, `${what} : données refusées.`));
function cardOf(m, length) {
  if (!m || typeof m !== 'object') no(400, 'Résumé du parcours manquant.');
  const prof = m.prof && typeof m.prof === 'object' ? { e: numbers(m.prof.e, 400, 'Profil'), g: numbers(m.prof.g, 400, 'Profil') } : null;
  const trk = m.trk == null ? null : typeof m.trk === 'string' && /^[?-~]{6,9000}$/.test(m.trk) ? m.trk : no(400, 'Tracé : données refusées.');
  return { distance: Math.round(length), ascent: number(m.ascent, 0, 30000, 'Dénivelé'), closed: !!m.closed, prof, trk };
}

// ---------------------------------------------------------------- rankings --

// The best a human being has ever held, W/kg by duration (s), with some margin
const HUMAN = [[1, 27], [5, 25], [15, 20], [30, 16], [60, 12.2], [120, 9.8], [300, 8], [600, 7.3], [1200, 6.9], [3600, 6.5], [18000, 5.5]];
function human(sec) {
  if (sec <= 1) return HUMAN[0][1];
  for (let i = 1; i < HUMAN.length; i++) {
    const [a, x] = HUMAN[i - 1], [b, y] = HUMAN[i];
    if (sec <= b) return x + ((y - x) * Math.log(sec / a)) / Math.log(b / a);
  }
  return 5.5;
}

// Why a result is kept out of the ranking (a weight or a sensor badly set, most
// often), or null. up: metres climbed from one end to the other
export function doubtOf({ sec, wkg, length, up }) {
  const lift = (9.81 * up) / sec; // W/kg, for the height alone, without the bicycle
  if (length / sec > 25) return 'vitesse trop élevée';
  if (wkg != null && wkg > human(sec)) return 'puissance hors normes';
  if (lift > human(sec)) return 'montée trop rapide';
  if (wkg != null && lift > 0.5 && wkg < 0.9 * lift) return 'temps impossible avec cette puissance';
  return null;
}

// The trace of an effort: metres ridden every `step` seconds, from the start to
// the end of the segment
function checkTrace(raw, step, sec, length) {
  if (typeof raw !== 'string' || raw.length > LIMITS.traceText) no(400, 'Tracé du passage refusé.');
  const d = unpackInts(raw);
  if (!d || d.length < 2 || d[0] !== 0 || Math.abs((d.length - 1) * step - sec) > step + 1) no(400, 'Tracé du passage refusé.');
  for (let i = 1; i < d.length; i++) if (d[i] < d[i - 1] || d[i] - d[i - 1] > 40 * step) no(400, 'Tracé du passage impossible.');
  if (Math.abs(d[d.length - 1] - length) > 0.03 * length + 30) no(400, 'Le passage ne va pas d’un bout à l’autre.');
}

const BY = { time: ['ms', 1], watts: ['watts', -1], wkg: ['wkg', -1] };

// --------------------------------------------------------------------- api --

export async function handle(request, env) {
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
  try {
    const out = await serve(request, env);
    return new Response(JSON.stringify(out ?? { ok: true }), { headers });
  } catch (e) {
    if (!(e instanceof Refusal)) console.error(JSON.stringify({ message: 'request failed', error: String((e && e.message) || e) }));
    return new Response(JSON.stringify({ error: e instanceof Refusal ? e.message : 'Le serveur a eu un problème.' }), { status: e instanceof Refusal ? e.status : 500, headers });
  }
}

async function serve(request, env) {
  const db = env.DB, url = new URL(request.url), now = Date.now(), method = request.method;
  const way = url.pathname.split('/').filter(Boolean);
  if (way.shift() !== 'v1') return method === 'GET' && url.pathname === '/' ? { name: 'CycloSim 3D' } : no(404, 'Adresse inconnue.');
  const [what, id, sub] = way, at = `${method} ${what}${id ? '/:' : ''}${sub ? `/${sub}` : ''}`;
  if (way.length > 3) no(404, 'Adresse inconnue.');
  const one = (sql, ...v) => db.prepare(sql).bind(...v).first();
  const all = async (sql, ...v) => (await db.prepare(sql).bind(...v).all()).results;
  const run = async (sql, ...v) => (await db.prepare(sql).bind(...v).run()).meta.changes;
  const batch = (list) => db.batch(list.map(([sql, ...v]) => db.prepare(sql).bind(...v)));

  let body = {};
  if (method === 'POST' || method === 'PATCH') {
    if (+(request.headers.get('content-length') || 0) > LIMITS.body) no(413, 'Envoi trop lourd.');
    const raw = await readSome(request, LIMITS.body);
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      no(400, 'Envoi illisible.');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) no(400, 'Envoi illisible.');
  }

  // ---- without an account: a code is asked for, few tries an hour
  if (at === 'POST join' || at === 'POST enter') {
    const who = await print(`ip ${request.headers.get('cf-connecting-ip') || env.IP || ''} ${new Date(now).toISOString().slice(0, 10)}`);
    const t = await one('SELECT n, until FROM tries WHERE who = ?', who);
    if (t && t.until > now && t.n >= 10) no(429, 'Trop d’essais. Réessayez dans une heure.');
    const wrong = async (message) => {
      await batch([
        ['DELETE FROM tries WHERE until < ?', now],
        ['INSERT INTO tries (who, n, until) VALUES (?, 1, ?) ON CONFLICT (who) DO UPDATE SET n = n + 1', who, now + 36e5],
      ]);
      no(403, message);
    };
    const code = cleanCode(body.code), hash = await print(`code ${code}`);
    const token = random(32), key = await print(`token ${token}`);
    if (at === 'POST enter') {
      const c = await one("SELECT member FROM codes WHERE hash = ? AND kind = 'link' AND uses > 0 AND expires > ?", hash, now);
      if (!c || !(await run('UPDATE codes SET uses = uses - 1 WHERE hash = ? AND uses > 0', hash))) return wrong('Ce code n’est plus valable.');
      await run('INSERT INTO tokens (hash, member, created) VALUES (?, ?, ?)', key, c.member, now);
      return { token, me: await one('SELECT id, name, role, shirt FROM members WHERE id = ?', c.member) };
    }
    const name = text(body.name, 2, 24, 'Votre nom');
    // the code that was chosen when the server was put online makes the first account
    const owner = env.OWNER_CODE && cleanCode(env.OWNER_CODE).length >= 12 && hash === (await print(`code ${cleanCode(env.OWNER_CODE)}`));
    const first = owner && !(await one("SELECT id FROM members WHERE role = 'owner'"));
    const c = first ? null : await one("SELECT uses FROM codes WHERE hash = ? AND kind = 'invite' AND uses > 0 AND expires > ?", hash, now);
    if (!first && !c) return wrong('Cette invitation n’est plus valable. Demandez-en une autre.');
    if (await one('SELECT id FROM members WHERE name = ?', name)) no(409, 'Ce nom est déjà pris dans le groupe.');
    if (c && !(await run('UPDATE codes SET uses = uses - 1 WHERE hash = ? AND uses > 0', hash))) no(403, 'Cette invitation n’est plus valable. Demandez-en une autre.');
    const me = { id: random(8), name, role: first ? 'owner' : 'member', shirt: shirtOf(body.shirt) };
    await batch([
      ['INSERT INTO members (id, name, role, shirt, created) VALUES (?, ?, ?, ?, ?)', me.id, me.name, me.role, me.shirt, now],
      ['INSERT INTO tokens (hash, member, created) VALUES (?, ?, ?)', key, me.id, now],
    ]);
    return { token, me };
  }

  // ---- everything else: a member of the group
  const bearer = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('authorization') || '');
  const mine = bearer && (await print(`token ${bearer[1]}`));
  const me = mine && (await one('SELECT m.id, m.name, m.role, m.shirt, m.created FROM tokens t JOIN members m ON m.id = t.member WHERE t.hash = ?', mine));
  if (!me) no(401, 'Cet appareil n’est pas relié au groupe.');
  const boss = me.role === 'owner', only = () => boss || no(403, 'Réservé à la personne qui gère le groupe.');
  const routeOf = async (key) => (await one('SELECT id, member, name FROM routes WHERE id = ?', key)) || no(404, 'Ce parcours n’est plus partagé.');
  const mineOnly = (x) => x.member === me.id || boss || no(403, 'Ce n’est pas à vous.');
  const dropRoutes = (where, v) => [
    [`DELETE FROM efforts WHERE segment IN (SELECT s.id FROM segments s JOIN routes r ON r.id = s.route WHERE ${where})`, v],
    [`DELETE FROM reports WHERE route IN (SELECT r.id FROM routes r WHERE ${where})`, v],
    [`DELETE FROM segments WHERE route IN (SELECT r.id FROM routes r WHERE ${where})`, v],
    [`DELETE FROM routes WHERE id IN (SELECT r.id FROM routes r WHERE ${where})`, v],
  ];
  const dropMember = (member) => [
    ...dropRoutes('r.member = ?', member),
    ['DELETE FROM efforts WHERE member = ?', member],
    ['DELETE FROM efforts WHERE segment IN (SELECT id FROM segments WHERE member = ?)', member],
    ['DELETE FROM segments WHERE member = ?', member],
    ['DELETE FROM reports WHERE member = ?', member],
    ['DELETE FROM codes WHERE member = ?', member],
    ['DELETE FROM tokens WHERE member = ?', member],
    ['DELETE FROM members WHERE id = ?', member],
  ];
  const makeCode = async (kind, uses, long) => {
    const code = newCode(), expires = now + long;
    await batch([['DELETE FROM codes WHERE expires < ?', now], ['INSERT INTO codes (hash, kind, member, uses, expires) VALUES (?, ?, ?, ?, ?)', await print(`code ${cleanCode(code)}`), kind, me.id, uses, expires]]);
    return { code, uses, expires };
  };

  switch (at) {
    case 'GET me':
      return { me };
    case 'PATCH me': {
      const name = body.name == null ? me.name : text(body.name, 2, 24, 'Votre nom'), shirt = body.shirt == null ? me.shirt : shirtOf(body.shirt);
      if (await one('SELECT id FROM members WHERE name = ? AND id <> ?', name, me.id)) no(409, 'Ce nom est déjà pris dans le groupe.');
      await run('UPDATE members SET name = ?, shirt = ? WHERE id = ?', name, shirt, me.id);
      return { me: { ...me, name, shirt } };
    }
    case 'DELETE me': {
      await batch(dropMember(me.id));
      // the group is never left without anybody to manage it
      if (boss) await run("UPDATE members SET role = 'owner' WHERE id = (SELECT id FROM members ORDER BY created LIMIT 1) AND NOT EXISTS (SELECT 1 FROM members WHERE role = 'owner')");
      return null;
    }
    case 'POST leave': // this device only
      await run('DELETE FROM tokens WHERE hash = ?', mine);
      return null;
    case 'GET export':
      return {
        me,
        routes: await all('SELECT id, name, meta, points, created FROM routes WHERE member = ?', me.id),
        segments: await all('SELECT id, route, name, a, b, created FROM segments WHERE member = ?', me.id),
        efforts: await all('SELECT id, segment, ms, watts, wkg, day, doubt, trace, created FROM efforts WHERE member = ?', me.id),
        reports: await all('SELECT id, route, reason, created FROM reports WHERE member = ?', me.id),
      };
    case 'POST link': // another computer of the same rider
      return makeCode('link', 1, 15 * 6e4);
    case 'POST invites':
      only();
      return makeCode('invite', Math.round(number(body.uses ?? 1, 1, 20, 'Nombre de personnes')), 7 * DAY);
    case 'DELETE invites': // all those that were not used yet
      only();
      await run("DELETE FROM codes WHERE kind = 'invite'");
      return null;
    case 'GET members':
      return { members: await all('SELECT m.id, m.name, m.role, m.shirt, (SELECT COUNT(*) FROM routes r WHERE r.member = m.id) AS routes FROM members m ORDER BY m.name COLLATE NOCASE') };
    case 'DELETE members/:':
      only();
      if (id === me.id) no(400, 'Pour partir, supprimez votre compte.');
      await batch(dropMember(id));
      return null;

    case 'GET routes': {
      const list = await all('SELECT r.id, r.member, r.name, r.meta, r.downloads, r.created, m.name AS owner, (SELECT COUNT(DISTINCT e.member) FROM efforts e JOIN segments s ON s.id = e.segment WHERE s.route = r.id AND e.doubt IS NULL) AS riders, (SELECT COUNT(*) FROM segments s WHERE s.route = r.id AND s.whole = 0) AS segments, (SELECT MAX(s.created) FROM segments s WHERE s.route = r.id) AS last FROM routes r JOIN members m ON m.id = r.member ORDER BY r.created DESC LIMIT 500');
      return { routes: list.map(({ meta, ...r }) => ({ ...JSON.parse(meta), ...r })) };
    }
    case 'POST routes': {
      const name = text(body.name, 2, 80, 'Nom du parcours');
      if (typeof body.points !== 'string' || body.points.length > LIMITS.routeText) no(413, 'Ce parcours est trop lourd.');
      const points = unpackPoints(body.points);
      if (!points || points.length < 2 || points.length > LIMITS.points || points.some((p) => Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180 || p[2] < -500 || p[2] > 9000)) no(400, 'Ce parcours est illisible.');
      const s = lineOf(points), length = s[s.length - 1];
      if (length < 500 || length > 1.5e6) no(400, 'Un parcours partagé fait de 500 m à 1 500 km.');
      if ((await one('SELECT COUNT(*) AS n FROM routes WHERE member = ?', me.id)).n >= LIMITS.routes) no(409, `Au plus ${LIMITS.routes} parcours partagés par personne.`);
      const key = random(8), whole = random(8), card = { ...cardOf(body.card, length), maxEle: Math.round(points.reduce((a, p) => Math.max(a, p[2]), -500)) };
      await batch([
        ['INSERT INTO routes (id, member, name, meta, points, created) VALUES (?, ?, ?, ?, ?, ?)', key, me.id, name, JSON.stringify(card), body.points, now],
        ['INSERT INTO segments (id, route, member, name, a, b, up, whole, created) VALUES (?, ?, ?, ?, 0, ?, ?, 1, ?)', whole, key, me.id, 'Parcours entier', length, points[points.length - 1][2] - points[0][2], now],
      ]);
      return { id: key, whole };
    }
    case 'GET routes/:': {
      const r = (await one('SELECT r.id, r.member, r.name, r.meta, r.points, r.created, m.name AS owner FROM routes r JOIN members m ON m.id = r.member WHERE r.id = ?', id)) || no(404, 'Ce parcours n’est plus partagé.');
      const { meta, ...rest } = r;
      return { ...JSON.parse(meta), ...rest, segments: await all('SELECT id, member, name, a, b, up, whole FROM segments WHERE route = ? ORDER BY whole DESC, a', id) };
    }
    case 'GET routes/:/ghosts': // the best time of each one, on each of its segments
      await routeOf(id);
      return { ghosts: await all('SELECT e.id, e.segment, e.member, MIN(e.ms) AS ms, e.day, m.name, m.shirt FROM efforts e JOIN segments s ON s.id = e.segment JOIN members m ON m.id = e.member WHERE s.route = ? AND e.doubt IS NULL GROUP BY e.segment, e.member ORDER BY ms LIMIT 1000', id) };
    case 'PATCH routes/:':
      mineOnly(await routeOf(id));
      await run('UPDATE routes SET name = ? WHERE id = ?', text(body.name, 2, 80, 'Nom du parcours'), id);
      return null;
    case 'DELETE routes/:':
      mineOnly(await routeOf(id));
      await batch(dropRoutes('r.id = ?', id));
      return null;
    case 'POST routes/:/taken': // (counted when somebody else puts it in their library)
      await run('UPDATE routes SET downloads = downloads + 1 WHERE id = ? AND member <> ?', id, me.id);
      return null;
    case 'POST routes/:/report': {
      await routeOf(id);
      const reason = text(body.reason, 3, 300, 'Motif');
      if ((await one('SELECT COUNT(*) AS n FROM reports WHERE member = ?', me.id)).n >= 50) no(429, 'Trop de signalements en attente.');
      await run('INSERT INTO reports (id, route, member, reason, created) VALUES (?, ?, ?, ?, ?)', random(8), id, me.id, reason, now);
      return null;
    }
    case 'GET reports':
      only();
      return { reports: await all('SELECT p.id, p.reason, p.created, p.route, r.name AS routeName, m.name AS by FROM reports p JOIN routes r ON r.id = p.route JOIN members m ON m.id = p.member ORDER BY p.created') };
    case 'DELETE reports/:':
      only();
      await run('DELETE FROM reports WHERE id = ?', id);
      return null;

    case 'POST routes/:/segments': {
      const r = (await one('SELECT points FROM routes WHERE id = ?', id)) || no(404, 'Ce parcours n’est plus partagé.');
      const name = text(body.name, 2, 80, 'Nom du segment'), points = unpackPoints(r.points), s = lineOf(points), length = s[s.length - 1];
      const a = number(body.a, 0, length, 'Début'), b = number(body.b, 0, length + 1, 'Fin');
      if (b - a < 100) no(400, 'Un segment fait au moins 100 m.');
      if ((await one('SELECT COUNT(*) AS n FROM segments WHERE route = ?', id)).n > LIMITS.segments) no(409, `Au plus ${LIMITS.segments} segments par parcours.`);
      if (await one('SELECT id FROM segments WHERE route = ? AND ABS(a - ?) < 20 AND ABS(b - ?) < 20', id, a, b)) no(409, 'Ce segment existe déjà.');
      const key = random(8);
      await run('INSERT INTO segments (id, route, member, name, a, b, up, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', key, id, me.id, name, a, b, heightAt(points, s, b) - heightAt(points, s, a), now);
      return { id: key };
    }
    case 'DELETE segments/:': {
      const s = (await one('SELECT s.member, s.whole FROM segments s WHERE s.id = ?', id)) || no(404, 'Ce segment n’existe plus.');
      mineOnly(s);
      if (s.whole) no(400, 'Le classement du parcours entier part avec le parcours.');
      await batch([['DELETE FROM efforts WHERE segment = ?', id], ['DELETE FROM segments WHERE id = ?', id]]);
      return null;
    }
    case 'GET segments/:/ranking': {
      const by = BY[url.searchParams.get('by') || 'time'] || no(400, 'Classement inconnu.');
      const list = await all(`SELECT e.id, e.member, e.ms, e.watts, e.wkg, e.day, e.doubt, m.name, m.shirt FROM efforts e JOIN members m ON m.id = e.member WHERE e.segment = ? AND e.${by[0]} IS NOT NULL ORDER BY e.${by[0]} ${by[1] > 0 ? 'ASC' : 'DESC'}, e.ms, e.created LIMIT 5000`, id);
      const seen = new Set(), rows = list.filter((e) => !e.doubt && !seen.has(e.member) && seen.add(e.member));
      // (what is in doubt is only shown to its author and to the manager)
      return { rows, doubts: list.filter((e) => e.doubt && (e.member === me.id || boss)), mine: list.filter((e) => e.member === me.id && !e.doubt).slice(0, 20) };
    }
    case 'POST efforts': {
      const list = Array.isArray(body.efforts) && body.efforts.length && body.efforts.length <= 40 ? body.efforts : no(400, 'De 1 à 40 passages par envoi.');
      const segs = new Map(), puts = [], out = [];
      for (const e of list) {
        const key = String((e && e.segment) || '');
        if (!segs.has(key)) segs.set(key, await one('SELECT id, a, b, up FROM segments WHERE id = ?', key));
        const s = segs.get(key);
        if (!s) {
          out.push({ segment: key, gone: true });
          continue;
        }
        const length = s.b - s.a, sec = number(e.sec, 3, 2e5, 'Temps'), step = number(e.step, 1, 60, 'Tracé');
        const watts = e.watts == null ? null : number(e.watts, 0, 2500, 'Puissance'), wkg = e.wkg == null ? null : number(e.wkg, 0, 40, 'W/kg');
        const mark = /^[0-9a-f]{16,64}$/.test(e.mark) ? e.mark : no(400, 'Passage refusé.'), day = /^20\d\d-\d\d-\d\d$/.test(e.day) ? e.day : no(400, 'Date refusée.');
        checkTrace(e.trace, step, sec, length);
        const doubt = doubtOf({ sec, wkg, length, up: s.up });
        puts.push(['INSERT INTO efforts (id, segment, member, mark, ms, watts, wkg, day, doubt, trace, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (segment, member, mark) DO UPDATE SET ms = excluded.ms, watts = excluded.watts, wkg = excluded.wkg, doubt = excluded.doubt, trace = excluded.trace', random(8), key, me.id, mark, Math.round(sec * 1000), watts, wkg, day, doubt, `${step} ${e.trace}`, now]);
        out.push({ segment: key, doubt });
      }
      // the best ones by time, by watts and by W/kg are kept
      for (const key of new Set(out.filter((x) => !x.gone).map((x) => x.segment))) {
        const best = Object.values(BY).map(([c, way]) => `SELECT id FROM (SELECT id FROM efforts WHERE segment = ? AND member = ? ORDER BY ${c} IS NULL, ${c} ${way > 0 ? 'ASC' : 'DESC'} LIMIT ${LIMITS.efforts / 4})`).join(' UNION ');
        puts.push([`DELETE FROM efforts WHERE segment = ? AND member = ? AND id NOT IN (${best})`, key, me.id, key, me.id, key, me.id, key, me.id]);
      }
      if (puts.length) await batch(puts);
      return { efforts: out };
    }
    case 'GET efforts/:': {
      const e = (await one('SELECT e.id, e.segment, e.member, e.ms, e.day, e.trace, e.doubt, m.name, m.shirt FROM efforts e JOIN members m ON m.id = e.member WHERE e.id = ?', id)) || no(404, 'Ce passage n’est plus partagé.');
      if (e.doubt && e.member !== me.id && !boss) no(404, 'Ce passage n’est plus partagé.');
      return e;
    }
    case 'DELETE efforts/:':
      mineOnly((await one('SELECT member FROM efforts WHERE id = ?', id)) || no(404, 'Ce passage n’est plus partagé.'));
      await run('DELETE FROM efforts WHERE id = ?', id);
      return null;
    case 'DELETE efforts': // all of mine
      await run('DELETE FROM efforts WHERE member = ?', me.id);
      return null;
  }
  return no(404, 'Adresse inconnue.');
}

const shirtOf = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : null);

// The body of a request, never more than `most` bytes of it
async function readSome(request, most) {
  if (!request.body) return '';
  const reader = request.body.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > most) {
      await reader.cancel();
      no(413, 'Envoi trop lourd.');
    }
    parts.push(value);
  }
  const buf = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    buf.set(p, at);
    at += p.length;
  }
  return new TextDecoder().decode(buf);
}
