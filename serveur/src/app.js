// The server of the riders: accounts by invitation or free (open.js), clans (clans.js), routes shared
// with one's clan or with everybody, and rankings on them. Written on Request/Response and on the interface of D1, so the
// same code runs at Cloudflare (index.js) and on any computer with Node (node.js).
//
// What it never receives: an e-mail, a password, a heart rate, a weight, the hours
// of a ride. A device proves who it is with a long random key, of which only the
// fingerprint is kept here.
import { installsOf } from './installs.js';
import { unpackInts, unpackPoints } from '../../src/renderer/js/cloud/pack.js';
import { clansOf } from './clans.js';
import { page } from './legal.js';
import { livesOf } from './lives.js';
import { meetsOf } from './meets.js';
import { openOf } from './open.js';
import { seasonOf } from './season.js';
import { ridesOf } from './rides.js';
import { talksOf, tell } from './talks.js';
import { cleanCode, newCode, no, number, print, random, Refusal, seen, shirtOf, text } from './tools.js';

const DAY = 864e5;
const LIMITS = { page: 60, ranking: 100, routes: 200, segments: 30, points: 20000, routeText: 6e5, traceText: 6e4, efforts: 40, body: 9e5 };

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
const RIDERS = "UPDATE routes SET riders = (SELECT COUNT(DISTINCT b.member) FROM segments s JOIN bests b ON b.segment = s.id AND b.kind = 'time' WHERE s.route = routes.id) WHERE id IN (SELECT value FROM json_each(?))";

// --------------------------------------------------------------------- api --

export const handle = (request, env) => answer(() => serve(request, env));
// What work() gives, or why not
export async function answer(work) {
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
  try {
    const out = await work();
    if (out instanceof Response) return out;
    return new Response(JSON.stringify(out ?? { ok: true }), { headers });
  } catch (e) {
    if (!(e instanceof Refusal)) console.error(JSON.stringify({ message: 'request failed', error: String((e && e.message) || e) }));
    return new Response(JSON.stringify({ error: e instanceof Refusal ? e.message : 'Le serveur a eu un problème.' }), { status: e instanceof Refusal ? e.status : 500, headers });
  }
}

async function serve(request, env) {
  const db = env.DB, url = new URL(request.url), now = Date.now(), method = request.method;
  const way = url.pathname.split('/').filter(Boolean);
  const root = way.shift();
  if (root !== 'v1' && (method !== 'GET' || root)) no(404, 'Adresse inconnue.');
  const [what, id, sub] = way, at = `${method} ${what}${id ? '/:' : ''}${sub ? `/${sub}` : ''}`;
  if (way.length > 3) no(404, 'Adresse inconnue.');
  const one = (sql, ...v) => db.prepare(sql).bind(...v).first();
  const all = async (sql, ...v) => (await db.prepare(sql).bind(...v).all()).results;
  const run = async (sql, ...v) => (await db.prepare(sql).bind(...v).run()).meta.changes;
  const batch = (list) => db.batch(list.map(([sql, ...v]) => db.prepare(sql).bind(...v)));

  const base = { one, all, run, batch, now, env, url }, tools = { ...base, spend: (...v) => openOf(base).spend(...v) };
  if (!root) { // the address alone, in a browser
    const o = openOf(base), parts = o.words(await o.settings());
    return parts ? new Response(page(parts), { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' } }) : { name: 'CycloSim 3D' };
  }
  if (at === 'GET open') {
    const o = openOf(base);
    return { ...(await o.look()), parts: o.words(await o.settings()) };
  }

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

  // ---- the computers that have the application (their user agreed; no account)
  const installs = installsOf(tools);
  if (at === 'POST installs') return installs.count(body, request.cf || env.PLACE, await print(`ip ${request.headers.get('cf-connecting-ip') || env.IP || ''} ${new Date(now).toISOString().slice(0, 10)}`));
  if (at === 'DELETE installs/:') return installs.forget(id);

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
    const gate = openOf({ ...base, body });
    const code = cleanCode(body.code), hash = await print(`code ${code}`);
    const token = random(32), key = await print(`token ${token}`);
    if (at === 'POST enter') {
      const c = await one("SELECT member FROM codes WHERE hash = ? AND kind = 'link' AND uses > 0 AND expires > ?", hash, now);
      const back = c ? null : await gate.rescued(body.code), whose = c || back;
      if (!whose || (c && !(await run('UPDATE codes SET uses = uses - 1 WHERE hash = ? AND uses > 0', hash)))) return wrong('Ce code n’est plus valable.');
      await run('INSERT INTO tokens (hash, member, created) VALUES (?, ?, ?)', key, whose.member, now);
      return { token, me: await one('SELECT id, name, role, shirt, clan, rank FROM members WHERE id = ?', whose.member) };
    }
    const name = seen(body.name, 2, 24, 'Votre nom', true);
    // the code that was chosen when the server was put online makes the first account
    const owner = env.OWNER_CODE && cleanCode(env.OWNER_CODE).length >= 12 && hash === (await print(`code ${cleanCode(env.OWNER_CODE)}`));
    const first = owner && !(await one("SELECT id FROM members WHERE role = 'owner'"));
    const free = !code && (await gate.freeJoin(who));
    const c = first || free ? null : await one("SELECT uses, clan FROM codes WHERE hash = ? AND kind = 'invite' AND uses > 0 AND expires > ?", hash, now);
    if (!first && !free && !c) return wrong('Cette invitation n’est plus valable. Demandez-en une autre.');
    if (await one('SELECT id FROM members WHERE name = ?', name)) no(409, 'Ce nom est déjà pris.');
    if (c && !(await run('UPDATE codes SET uses = uses - 1 WHERE hash = ? AND uses > 0', hash))) no(403, 'Cette invitation n’est plus valable. Demandez-en une autre.');
    if (free) await free();
    const saved = body.rescue === true ? await gate.rescue() : null;
    const me = { id: random(8), name, role: first ? 'owner' : 'member', shirt: shirtOf(body.shirt) };
    await batch([
      ['INSERT INTO members (id, name, role, shirt, created, seen, rescue, agreed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', me.id, me.name, me.role, me.shirt, now, now, saved && saved.hash, /^[\d-]{10}$/.test(body.agreed || '') ? body.agreed : null],
      ['INSERT INTO tokens (hash, member, created) VALUES (?, ?, ?)', key, me.id, now],
    ]);
    // (an invitation to a clan that is full, or gone: the account is made all the same)
    if (c && c.clan) await clansOf({ ...tools, me }).enter(c.clan, me.id).then(() => Object.assign(me, { clan: c.clan, rank: 'member' }), () => {});
    return { token, me, ...(saved ? { rescue: saved.code } : {}) };
  }

  // ---- everything else: a member of the group
  const bearer = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('authorization') || '');
  const mine = bearer && (await print(`token ${bearer[1]}`));
  const me = mine && (await one('SELECT m.id, m.name, m.role, m.shirt, m.created, m.clan, m.rank, m.since, m.heard, m.told, m.pm, m.off, m.seen, m.rescue IS NOT NULL AS saved FROM tokens t JOIN members m ON m.id = t.member WHERE t.hash = ?', mine));
  if (!me) no(401, 'Cet appareil n’est relié à aucun compte.');
  if (me.off && !['GET me', 'GET export', 'DELETE me', 'POST leave', 'GET legal'].includes(at)) no(403, `Votre compte est suspendu : ${me.off}`);
  // boss: who manages the whole server. lead: the chief of my clan and the deputies
  const boss = me.role === 'owner', lead = !!me.clan && me.rank !== 'member', only = (yes) => yes || no(403, 'Réservé à la personne qui gère.');
  const gate = openOf({ ...base, me, body, id, boss }), clans = clansOf({ ...tools, me, body, id });
  // What I may see: what is for everybody, for my clan, and what is mine
  const SEE = '(r.clan IS NULL OR r.clan = ? OR r.member = ?)', eyes = [me.clan || '?', me.id];
  const routeOf = async (key) => {
    const r = await one('SELECT id, member, name, clan, kind, (SELECT COUNT(*) FROM reports p WHERE p.route = r.id) AS told FROM routes r WHERE id = ?', key);
    // (the manager of the server opens a route of a clan only when somebody reported it)
    return r && (r.clan === null || r.clan === me.clan || r.member === me.id || (boss && r.told)) ? r : no(404, 'Ce parcours n’est plus partagé.');
  };
  const season = seasonOf(base), meets = meetsOf({ ...tools, me, body, id }), talks = talksOf({ ...tools, me, body, id }), rides = ridesOf({ ...tools, me, body, id }), lives = livesOf({ ...tools, me, body, id });
  if (at === 'GET installs') return only(boss) && installs.list();
  const keeper = (r) => boss || (lead && r.clan === me.clan); // (may put order there)
  const mineOnly = (x, more) => x.member === me.id || more || no(403, 'Ce n’est pas à vous.');
  const dropSegments = (where, v) => [
    [`DELETE FROM season WHERE segment IN (SELECT s.id FROM segments s JOIN routes r ON r.id = s.route WHERE ${where})`, v],
    [`DELETE FROM bests WHERE segment IN (SELECT s.id FROM segments s JOIN routes r ON r.id = s.route WHERE ${where})`, v],
    [`DELETE FROM efforts WHERE segment IN (SELECT s.id FROM segments s JOIN routes r ON r.id = s.route WHERE ${where})`, v],
    [`DELETE FROM segments WHERE id IN (SELECT s.id FROM segments s JOIN routes r ON r.id = s.route WHERE ${where})`, v],
  ];
  const dropRoutes = (where, v) => [
    ...meets.drop(`route IN (SELECT r.id FROM routes r WHERE ${where})`, v),
    ...dropSegments(where, v),
    [`DELETE FROM reports WHERE route IN (SELECT r.id FROM routes r WHERE ${where})`, v],
    [`DELETE FROM routes WHERE id IN (SELECT r.id FROM routes r WHERE ${where})`, v],
  ];
  const ranked = async (member) => JSON.stringify((await all('SELECT DISTINCT s.route FROM bests b JOIN segments s ON s.id = b.segment WHERE b.member = ?', member)).map((x) => x.route));
  const dropMember = async (m) => {
    const on = await ranked(m.id), [first, then] = await season.without(m.id);
    await batch([
      ...first,
      ...meets.drop('host = ?', m.id),
      ['DELETE FROM comers WHERE member = ?', m.id],
      ['DELETE FROM tickets WHERE member = ?', m.id],
      ...dropRoutes('r.member = ?', m.id),
      ...dropSegments('s.member = ?', m.id),
      ...['bests', 'efforts', 'reports', 'codes', 'tokens', 'asks', 'bans', 'notes'].map((x) => [`DELETE FROM ${x} WHERE member = ?`, m.id]),
      ['DELETE FROM reports WHERE route = ?', m.id],
      ...talks.drop(m.id),
      ...rides.drop(m.id),
      ...lives.drop(m.id),
      ['DELETE FROM members WHERE id = ?', m.id],
      [RIDERS, on],
      ...then,
      ...clans.settle(m.clan),
    ]);
  };
  // The best passages of a rider on these segments, worked out again: the ten best by
  // time, by watts and by W/kg are kept, and the first of each makes the rankings
  const rebuild = (member, keys) => {
    const at = JSON.stringify(keys), where = 'member = ? AND segment IN (SELECT value FROM json_each(?))';
    const n = (c, way) => `ROW_NUMBER() OVER (PARTITION BY segment ORDER BY ${c} IS NULL, ${c} ${way > 0 ? 'ASC' : 'DESC'}, created)`;
    const part = (kind, c, way) => `SELECT id, segment, member, created, '${kind}' AS kind, ${way > 0 ? '' : '-'}${c} AS v FROM efforts WHERE ${where} AND doubt IS NULL AND ${c} IS NOT NULL`;
    const ways = Object.entries(BY);
    return [
      [`DELETE FROM efforts WHERE ${where} AND id NOT IN (SELECT id FROM (SELECT id, ${ways.map(([, [c, way]], i) => `${n(c, way)} AS n${i}`).join(', ')} FROM efforts WHERE ${where}) WHERE ${ways.map((_, i) => `n${i} <= ${LIMITS.efforts / 4}`).join(' OR ')})`, member, at, member, at],
      [`DELETE FROM bests WHERE ${where}`, member, at],
      [`INSERT INTO bests (segment, kind, member, v, effort) SELECT segment, kind, member, v, id FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY segment, kind ORDER BY v, created) AS n FROM (${ways.map(([kind, [c, way]]) => part(kind, c, way)).join(' UNION ALL ')})) WHERE n = 1`, ...ways.flatMap(() => [member, at])],
    ];
  };
  const makeCode = async (kind, uses, long, clan = null) => {
    const code = newCode(), expires = now + long;
    await batch([['DELETE FROM codes WHERE expires < ?', now], ['INSERT INTO codes (hash, kind, member, uses, expires, clan) VALUES (?, ?, ?, ?, ?, ?)', await print(`code ${cleanCode(code)}`), kind, me.id, uses, expires, clan]]);
    return { code, uses, expires };
  };

  await gate.daily(dropMember, [...talks.old(), ...lives.old()]);
  // Something of somebody else is taken away: they are told why, and so is who reported it
  const told = async (what, name, target, member) => {
    const why = seen(url.searchParams.get('why'), 0, 300, 'Raison'), by = await all('SELECT DISTINCT member FROM reports WHERE route = ?', target);
    return [...(member === me.id ? [] : [gate.note(member, `${what} « ${name} » a été retiré ${why ? `: ${why}` : 'par la personne qui gère.'}`)]), ...by.filter((x) => x.member !== me.id).map((x) => gate.note(x.member, `Votre signalement de « ${name} » a été lu : retiré. Merci.`))];
  };

  switch (at) {
    case 'GET me':
      return { me, notes: await all('SELECT id, words, created FROM notes WHERE member = ? ORDER BY created LIMIT 20', me.id), clan: await clans.of(me.clan), ...(lead ? { asks: (await one('SELECT COUNT(*) AS n FROM asks WHERE clan = ?', me.clan)).n } : {}) };
    case 'PATCH me': {
      const name = body.name == null ? me.name : seen(body.name, 2, 24, 'Votre nom', true), shirt = body.shirt == null ? me.shirt : shirtOf(body.shirt);
      if (await one('SELECT id FROM members WHERE name = ? AND id <> ?', name, me.id)) no(409, 'Ce nom est déjà pris.');
      await run('UPDATE members SET name = ?, shirt = ? WHERE id = ?', name, shirt, me.id);
      return { me: { ...me, name, shirt } };
    }
    case 'DELETE me': {
      await dropMember(me);
      // the server is never left without anybody to manage it
      if (boss) await run("UPDATE members SET role = 'owner' WHERE id = (SELECT id FROM members ORDER BY created LIMIT 1) AND NOT EXISTS (SELECT 1 FROM members WHERE role = 'owner')");
      return null;
    }
    case 'POST leave': // this device only
      await run('DELETE FROM tokens WHERE hash = ?', mine);
      return null;
    case 'GET export':
      return {
        me,
        messages: await all('SELECT words, created FROM notes WHERE member = ?', me.id),
        routes: await all('SELECT id, name, kind, meta, points, created FROM routes WHERE member = ?', me.id),
        segments: await all('SELECT id, route, name, a, b, created FROM segments WHERE member = ?', me.id),
        efforts: await all('SELECT id, segment, ms, watts, wkg, day, doubt, trace, created FROM efforts WHERE member = ?', me.id),
        reports: await all('SELECT id, route, reason, created FROM reports WHERE member = ?', me.id),
        clan: await clans.of(me.clan),
        conversations: await talks.mine(),
        rides: await rides.mine(),
        live: await lives.mine(),
        asks: await all('SELECT clan, words, created FROM asks WHERE member = ?', me.id),
      };
    case 'POST link': // another computer of the same rider
      return makeCode('link', 1, 15 * 6e4);
    case 'POST invites':
      only(lead || (boss && !me.clan));
      return makeCode('invite', Math.round(number(body.uses ?? 1, 1, 20, 'Nombre de personnes')), 7 * DAY, me.clan);
    case 'DELETE invites': // all those that were not used yet
      only(lead || (boss && !me.clan));
      await run("DELETE FROM codes WHERE kind = 'invite' AND clan IS ?", me.clan);
      return null;
    case 'GET inbox': { // (who began to ride since the last time: beside the rest, an older application passes over it)
      const out = await talks.serve(at), from = Math.round(+url.searchParams.get('since')) || 0;
      return from ? { ...out, riding: (await lives.riding(from)).filter((l) => l.id !== me.id) } : out;
    }
    case 'GET members':
      if (!me.clan) return { members: [me] };
      return { members: await Promise.all([clans.members(me.clan), rides.counts(), lives.riding()]).then(([list, n, on]) => list.map((m) => ({ ...m, rides: n.get(m.id) || 0, live: on.filter((l) => l.id === m.id).map(({ route, since }) => ({ route, since }))[0] || null }))) };

    case 'GET routes': {
      // scope: group (my clan and me), all (for everybody), mine, or what I may see
      const p = url.searchParams, scope = p.get('scope'), q = text(p.get('q'), 0, 80, 'Recherche'), page = Math.max(0, Math.min(500, Math.round(+p.get('page')) || 0));
      const kind = p.get('kind') || 'route'; // (an older application asks for nothing: it only knows the routes)
      const such = kind === 'any' ? '' : kind === 'segment' ? " AND r.kind = 'segment'" : " AND r.kind = 'route'";
      const [where, v] = scope === 'mine' ? ['r.member = ?', [me.id]] : scope === 'group' ? ['(r.clan = ? OR r.member = ?)', eyes] : scope === 'all' ? ['r.clan IS NULL', []] : [SEE, eyes];
      const most = scope === 'all' ? LIMITS.page : 500;
      const list = await all(`SELECT r.id, r.member, r.name, r.kind, r.meta, r.downloads, r.created, r.clan, r.riders, r.last, m.name AS owner, m.shirt, (SELECT COUNT(*) FROM segments s WHERE s.route = r.id AND s.whole = 0) AS segments FROM routes r JOIN members m ON m.id = r.member WHERE ${where}${such}${q ? ' AND (instr(lower(r.name), lower(?)) OR instr(lower(m.name), lower(?)))' : ''} ORDER BY r.created DESC LIMIT ? OFFSET ?`, ...v, ...(q ? [q, q] : []), most + 1, page * most);
      // (the first ones of each segment of the clan, and me)
      const top = kind !== 'route' && list.some((r) => r.kind === 'segment') ? await all("SELECT * FROM (SELECT s.route, b.member, e.ms, e.day, m.name, m.shirt, ROW_NUMBER() OVER (PARTITION BY s.route ORDER BY b.v, e.created) AS place FROM routes r JOIN segments s ON s.route = r.id AND s.whole = 1 JOIN bests b ON b.segment = s.id AND b.kind = 'time' JOIN efforts e ON e.id = b.effort JOIN members m ON m.id = b.member WHERE r.kind = 'segment' AND (r.clan = ? OR r.member = ?) AND (m.clan = ? OR m.id = ?)) WHERE place <= 3 OR member = ? ORDER BY place", ...eyes, ...eyes, me.id) : [];
      return { routes: list.slice(0, most).map(({ meta, ...r }) => ({ ...JSON.parse(meta), ...r, ...(r.kind === 'segment' ? { top: top.filter((x) => x.route === r.id).map(({ route, ...x }) => x) } : {}) })), more: list.length > most };
    }
    case 'GET index': { // where the routes for everybody are, a little at a time: the application looks by itself, and says nothing of its own rides
      const list = await all("SELECT id, last, box FROM routes WHERE clan IS NULL AND kind = 'route' AND last > ? ORDER BY last LIMIT 1000", Math.max(0, +url.searchParams.get('since') || 0));
      return { routes: list.map((r) => [r.id, r.last, ...JSON.parse(r.box || '[]')]), more: list.length === 1000 };
    }
    case 'POST routes': {
      const kind = body.kind === 'segment' ? 'segment' : 'route', part = kind === 'segment', name = seen(body.name, 2, 80, part ? 'Nom du segment' : 'Nom du parcours');
      if (typeof body.points !== 'string' || body.points.length > LIMITS.routeText) no(413, 'Ce parcours est trop lourd.');
      const points = unpackPoints(body.points);
      if (!points || points.length < 2 || points.length > LIMITS.points || points.some((p) => Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180 || p[2] < -500 || p[2] > 9000)) no(400, 'Ce parcours est illisible.');
      const s = lineOf(points), length = s[s.length - 1];
      if (part ? length < 95 || length > 1e5 : length < 500 || length > 1.5e6) no(400, part ? 'Un segment partagé fait de 100 m à 100 km.' : 'Un parcours partagé fait de 500 m à 1 500 km.');
      if ((await one('SELECT COUNT(*) AS n FROM routes WHERE member = ? AND kind = ?', me.id, kind)).n >= LIMITS.routes) no(409, `Au plus ${LIMITS.routes} ${part ? 'segments' : 'parcours'} partagés par personne.`);
      if (part && body.to !== 'clan') no(400, 'Un segment se partage avec son clan.');
      const clan = clans.target(body.to), la = points.map((p) => p[0]), lo = points.map((p) => p[1]), low = (l) => l.reduce((a, x) => Math.min(a, x)), top = (l) => l.reduce((a, x) => Math.max(a, x));
      const key = random(8), whole = random(8), box = JSON.stringify([low(la), low(lo), top(la), top(lo)].map((x) => Math.round(x * 1e4) / 1e4));
      const card = { ...cardOf(body.card, length), maxEle: Math.round(points.reduce((a, p) => Math.max(a, p[2]), -500)) };
      if (part) { // the same road, in the same direction: one ranking for everybody is enough
        const at = JSON.parse(box), ends = [points[0], points[points.length - 1]], close = (a, b, most) => Math.abs(a[0] - b[0]) < most && Math.abs(a[1] - b[1]) < most * 1.4;
        for (const o of await all("SELECT r.id, r.name, r.box, r.points, m.name AS owner FROM routes r JOIN members m ON m.id = r.member WHERE r.clan = ? AND r.kind = 'segment' LIMIT 2000", clan)) {
          if (JSON.parse(o.box || '[]').some((x, i) => Math.abs(x - at[i]) > 3e-4)) continue;
          const p = unpackPoints(o.points);
          if (close(p[0], ends[0], 2e-4) && close(p[p.length - 1], ends[1], 2e-4) && Math.abs(lineOf(p).pop() - length) < 0.02 * length + 20) no(409, `Ce segment est déjà dans le clan : « ${o.name} », partagé par ${o.owner}.`);
        }
      }
      await gate.spend(`${me.id} routes`, part ? 120 : 60);
      await batch([
        ['INSERT INTO routes (id, member, name, meta, points, created, clan, box, last, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', key, me.id, name, JSON.stringify(card), body.points, now, clan, box, now, kind],
        ['INSERT INTO segments (id, route, member, name, a, b, up, whole, created) VALUES (?, ?, ?, ?, 0, ?, ?, 1, ?)', whole, key, me.id, part ? name : 'Parcours entier', length, points[points.length - 1][2] - points[0][2], now],
        ...(clan && clan !== '-' ? [tell(clan, kind, me.id, now, name, key)] : []),
      ]);
      return { id: key, whole };
    }
    case 'GET routes/:': {
      await routeOf(id);
      const r = (await one('SELECT r.id, r.member, r.name, r.kind, r.meta, r.points, r.created, r.clan, r.last, m.name AS owner, m.shirt FROM routes r JOIN members m ON m.id = r.member WHERE r.id = ?', id)) || no(404, 'Ce parcours n’est plus partagé.');
      const { meta, ...rest } = r;
      return { ...JSON.parse(meta), ...rest, held: r.clan === null ? await season.holders(id) : {}, segments: await all('SELECT id, member, name, a, b, up, whole FROM segments WHERE route = ? ORDER BY whole DESC, a', id) };
    }
    case 'GET routes/:/ghosts': { // the best time of my clan and mine, and of the twenty first ones, on each of its segments
      const r = await routeOf(id), cols = 'SELECT e.id, e.segment, e.member, e.ms, e.day, m.name, m.shirt FROM segments s';
      const near = await all(`${cols} JOIN members m ON m.clan = ? OR m.id = ? JOIN bests b ON b.segment = s.id AND b.kind = 'time' AND b.member = m.id JOIN efforts e ON e.id = b.effort WHERE s.route = ? ORDER BY e.ms LIMIT 1000`, ...eyes, id);
      const far = r.clan === null ? await all(`${cols} JOIN bests b ON b.segment = s.id AND b.kind = 'time' AND b.v <= COALESCE((SELECT x.v FROM bests x WHERE x.segment = s.id AND x.kind = 'time' ORDER BY x.v LIMIT 1 OFFSET 19), 1e18) JOIN efforts e ON e.id = b.effort JOIN members m ON m.id = b.member WHERE s.route = ? ORDER BY e.ms LIMIT 1000`, id) : [];
      const seen = new Set(near.map((e) => e.id));
      return { ghosts: [...near, ...far.filter((e) => !seen.has(e.id))].sort((a, b) => a.ms - b.ms) };
    }
    case 'PATCH routes/:': {
      const r = await routeOf(id);
      mineOnly(r, body.to == null && keeper(r));
      const name = body.name == null ? r.name : seen(body.name, 2, 80, 'Nom du parcours'), clan = body.to == null ? r.clan : clans.target(body.to);
      if (r.kind === 'segment' && clan === null) no(400, 'Un segment se partage avec son clan.');
      await run('UPDATE routes SET name = ?, clan = ?, last = ? WHERE id = ?', name, clan, now, id);
      if (r.kind === 'segment' && name !== r.name) await run('UPDATE segments SET name = ? WHERE route = ? AND whole = 1', name, id);
      if (clan !== r.clan) await batch([['DELETE FROM news WHERE clan = ? AND target = ?', r.clan || '-', id], ...(clan && clan !== '-' ? [tell(clan, r.kind, me.id, now, name, id)] : [])]);
      return { clan };
    }
    case 'DELETE routes/:': {
      const r = await routeOf(id);
      mineOnly(r, keeper(r));
      await batch([...(await told(r.kind === 'segment' ? 'Votre segment' : 'Votre parcours', r.name, id, r.member)), ...dropRoutes('r.id = ?', id), ['DELETE FROM news WHERE clan = ? AND target = ?', r.clan || '-', id]]);
      return null;
    }
    case 'POST routes/:/taken': // (counted when somebody else puts it in their library)
      await routeOf(id);
      await run('UPDATE routes SET downloads = downloads + 1 WHERE id = ? AND member <> ?', id, me.id);
      return null;
    case 'POST routes/:/report': {
      await routeOf(id);
      const reason = text(body.reason, 3, 300, 'Motif');
      await gate.spend(`${me.id} reports`, 20);
      if ((await one('SELECT COUNT(*) AS n FROM reports WHERE member = ?', me.id)).n >= 50) no(429, 'Trop de signalements en attente.');
      await run('INSERT INTO reports (id, route, member, reason, created) VALUES (?, ?, ?, ?, ?)', random(8), id, me.id, reason, now);
      return null;
    }
    case 'GET reports': // those of my clan; those of everybody for who manages the server
      only(boss || lead);
      return { reports: await all(`SELECT p.id, p.reason, p.created, p.route, p.kind, COALESCE(r.name, c.name, x.name) AS routeName, m.name AS by, r.member AS author FROM reports p JOIN members m ON m.id = p.member LEFT JOIN routes r ON p.kind = 'route' AND r.id = p.route LEFT JOIN clans c ON p.kind = 'clan' AND c.id = p.route LEFT JOIN members x ON p.kind = 'rider' AND x.id = p.route WHERE COALESCE(r.id, c.id, x.id) IS NOT NULL AND ${boss ? '(1 OR r.clan = ?)' : 'r.clan = ?'} ORDER BY p.created LIMIT 200`, me.clan) };
    case 'DELETE reports/:': {
      only(boss || lead);
      const p = await one(`SELECT member FROM reports WHERE id = ? AND ${boss ? '(1 OR ? IS NULL)' : "kind = 'route' AND route IN (SELECT id FROM routes WHERE clan = ?)"}`, id, me.clan);
      if (p) await batch([['DELETE FROM reports WHERE id = ?', id], ...(p.member === me.id ? [] : [gate.note(p.member, url.searchParams.get('done') ? 'Votre signalement a été lu, et une décision a été prise. Merci.' : 'Votre signalement a été lu. Rien n’a été retiré : cela respecte les règles.')])]);
      return null;
    }

    case 'POST routes/:/segments': {
      const where = await routeOf(id), r = await one('SELECT points FROM routes WHERE id = ?', id);
      if (where.kind === 'segment') no(400, 'Un segment ne se découpe pas.');
      if (where.clan === null) mineOnly(where, boss); // (on a route for everybody: its author only)
      const name = seen(body.name, 2, 80, 'Nom du segment'), points = unpackPoints(r.points), s = lineOf(points), length = s[s.length - 1];
      const a = number(body.a, 0, length, 'Début'), b = number(body.b, 0, length + 1, 'Fin');
      if (b - a < 100) no(400, 'Un segment fait au moins 100 m.');
      if ((await one('SELECT COUNT(*) AS n FROM segments WHERE route = ?', id)).n > LIMITS.segments) no(409, `Au plus ${LIMITS.segments} segments par parcours.`);
      if (await one('SELECT id FROM segments WHERE route = ? AND ABS(a - ?) < 20 AND ABS(b - ?) < 20', id, a, b)) no(409, 'Ce segment existe déjà.');
      const key = random(8);
      await batch([
        ['INSERT INTO segments (id, route, member, name, a, b, up, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', key, id, me.id, name, a, b, heightAt(points, s, b) - heightAt(points, s, a), now],
        ['UPDATE routes SET last = ? WHERE id = ?', now, id],
      ]);
      return { id: key };
    }
    case 'DELETE segments/:': {
      const s = (await one('SELECT s.member, s.whole, s.route FROM segments s WHERE s.id = ?', id)) || no(404, 'Ce segment n’existe plus.');
      const r = await routeOf(s.route);
      mineOnly(s, r.member === me.id || keeper(r));
      if (s.whole) no(400, 'Le classement du parcours entier part avec le parcours.');
      await batch([['DELETE FROM bests WHERE segment = ?', id], ['DELETE FROM efforts WHERE segment = ?', id], ['DELETE FROM segments WHERE id = ?', id], [RIDERS, JSON.stringify([s.route])]]);
      return null;
    }
    case 'GET segments/:/ranking': {
      const kind = url.searchParams.get('by') || 'time';
      if (!Object.hasOwn(BY, kind)) no(400, 'Classement inconnu.');
      const s = (await one('SELECT route FROM segments WHERE id = ?', id)) || no(404, 'Ce segment n’existe plus.'), r = await routeOf(s.route);
      const near = r.clan !== null || url.searchParams.get('who') === 'clan', cols = 'e.id, e.member, e.ms, e.watts, e.wkg, e.day, e.doubt, m.name, m.shirt';
      const rows = near
        ? await all(`SELECT ${cols} FROM members m JOIN bests b ON b.member = m.id AND b.segment = ? AND b.kind = ? JOIN efforts e ON e.id = b.effort WHERE m.clan = ? OR m.id = ? ORDER BY b.v, e.created`, id, kind, ...eyes)
        : await all(`SELECT ${cols}, c.tag FROM bests b JOIN efforts e ON e.id = b.effort JOIN members m ON m.id = b.member LEFT JOIN clans c ON c.id = m.clan AND (c.kind <> 'private' OR c.id = ?) WHERE b.segment = ? AND b.kind = ? ORDER BY b.v, e.created LIMIT ${LIMITS.ranking}`, me.clan, id, kind);
      // (further down than the last one shown: my own line, with my place)
      let mine = null;
      if (!near && rows.length === LIMITS.ranking && !rows.some((e) => e.member === me.id)) {
        mine = await one(`SELECT ${cols}, b.v FROM bests b JOIN efforts e ON e.id = b.effort JOIN members m ON m.id = b.member WHERE b.segment = ? AND b.kind = ? AND b.member = ?`, id, kind, me.id);
        if (mine) mine.place = (await one('SELECT COUNT(*) AS n FROM bests WHERE segment = ? AND kind = ? AND v < ?', id, kind, mine.v)).n + 1;
      }
      return {
        rows,
        me: mine,
        // (what is in doubt is only shown to its author and to who may put order)
        doubts: await all(`SELECT ${cols} FROM efforts e JOIN members m ON m.id = e.member WHERE e.segment = ? AND e.doubt IS NOT NULL AND (e.member = ? OR ?) ORDER BY e.ms LIMIT 50`, id, me.id, keeper(r) ? 1 : 0),
        mine: await all(`SELECT ${cols} FROM efforts e JOIN members m ON m.id = e.member WHERE e.segment = ? AND e.member = ? AND e.doubt IS NULL ORDER BY e.ms LIMIT 20`, id, me.id),
      };
    }
    case 'POST efforts': {
      const list = Array.isArray(body.efforts) && body.efforts.length && body.efforts.length <= 40 ? body.efforts : no(400, 'De 1 à 40 passages par envoi.');
      const puts = [], out = [], keys = JSON.stringify([...new Set(list.map((e) => String((e && e.segment) || '')))]);
      const segs = new Map((await all(`SELECT s.id, s.a, s.b, s.up, s.route, EXISTS (SELECT 1 FROM bests b WHERE b.segment = s.id AND b.kind = 'time' AND b.member = ?) AS had FROM segments s JOIN routes r ON r.id = s.route WHERE s.id IN (SELECT value FROM json_each(?)) AND ${SEE}`, me.id, keys, ...eyes)).map((s) => [s.id, s]));
      for (const e of list) {
        const key = String((e && e.segment) || ''), s = segs.get(key);
        if (!s) {
          out.push({ segment: key, gone: true });
          continue;
        }
        const length = s.b - s.a, sec = number(e.sec, 3, 2e5, 'Temps'), step = number(e.step, 1, 60, 'Tracé');
        const watts = e.watts == null ? null : number(e.watts, 0, 2500, 'Puissance'), wkg = e.wkg == null ? null : number(e.wkg, 0, 40, 'W/kg');
        const mark = /^[0-9a-f]{16,64}$/.test(e.mark) ? e.mark : no(400, 'Passage refusé.'), day = /^20\d\d-\d\d-\d\d$/.test(e.day) ? e.day : no(400, 'Date refusée.');
        checkTrace(e.trace, step, sec, length);
        const doubt = doubtOf({ sec, wkg, length, up: s.up });
        puts.push(['INSERT INTO efforts (id, segment, member, mark, ms, watts, wkg, day, doubt, trace, created, clan) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (segment, member, mark) DO UPDATE SET ms = excluded.ms, watts = excluded.watts, wkg = excluded.wkg, doubt = excluded.doubt, trace = excluded.trace', random(8), key, me.id, mark, Math.round(sec * 1000), watts, wkg, day, doubt, `${step} ${e.trace}`, now, me.clan]);
        out.push({ segment: key, doubt });
      }
      if (puts.length) puts.push(season.add([...segs.keys()]), ...rebuild(me.id, [...segs.keys()]));
      const fresh = [...new Set([...segs.values()].filter((s) => !s.had).map((s) => s.route))];
      if (fresh.length) puts.push([RIDERS, JSON.stringify(fresh)]);
      if (puts.length) await batch(puts);
      return { efforts: out };
    }
    case 'GET efforts/:': {
      const e = (await one('SELECT e.id, e.segment, e.member, e.ms, e.day, e.trace, e.doubt, m.name, m.shirt, s.route FROM efforts e JOIN members m ON m.id = e.member JOIN segments s ON s.id = e.segment WHERE e.id = ?', id)) || no(404, 'Ce passage n’est plus partagé.');
      const r = await routeOf(e.route);
      if (e.doubt && e.member !== me.id && !keeper(r)) no(404, 'Ce passage n’est plus partagé.');
      return e;
    }
    case 'DELETE efforts/:': {
      const e = (await one('SELECT e.member, e.segment, s.route FROM efforts e JOIN segments s ON s.id = e.segment WHERE e.id = ?', id)) || no(404, 'Ce passage n’est plus partagé.');
      mineOnly(e, keeper(await routeOf(e.route)));
      const [first, then] = await season.without(e.member, [e.segment]);
      await batch([...first, ['DELETE FROM efforts WHERE id = ?', id], ...then, ...rebuild(e.member, [e.segment]), [RIDERS, JSON.stringify([e.route])]]);
      return null;
    }
    case 'DELETE efforts': { // all of mine; ?of=all: those on the routes for everybody
      const on = await ranked(me.id), where = url.searchParams.get('of') === 'all' ? 'member = ? AND segment IN (SELECT s.id FROM segments s JOIN routes r ON r.id = s.route WHERE r.clan IS NULL)' : 'member = ?';
      const [first, then] = await season.without(me.id);
      await batch([...first, [`DELETE FROM bests WHERE ${where}`, me.id], [`DELETE FROM efforts WHERE ${where}`, me.id], ...then, [RIDERS, on]]);
      return null;
    }
  }
  for (const part of [() => clans.serve(at), () => meets.serve(at), () => talks.serve(at), () => rides.serve(at), () => lives.serve(at), () => season.serve(at, { me, url }), () => gate.serve(at, { dropMember, rebuild, ranked, RIDERS, clans, season, meets })]) {
    const done = await part();
    if (done !== undefined) return done;
  }
  return no(404, 'Adresse inconnue.');
}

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
