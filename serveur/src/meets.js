// Riding together, live: a route, a time, and who comes. The positions themselves
// go through a room (room.js) and are never written down.
import { tell } from './talks.js';
import { no, number, print, random, Refusal } from './tools.js';

const HOUR = 36e5, EARLY = HOUR / 2, LATE = 8 * HOUR, FAR = 30 * 24 * HOUR;
const SEE = '(t.clan IS NULL OR t.clan = ? OR t.host = ?)';
const over = (now) => now - LATE;

export function meetsOf({ one, all, run, batch, now, me, body, id, spend }) {
  const mine = me && [me.clan || '?', me.id];
  const meet = async () => (await one(`SELECT t.* FROM meets t JOIN routes r ON r.id = t.route WHERE t.id = ? AND t.at > ? AND ${SEE}`, id, over(now), ...mine)) || no(404, 'Cette sortie n’existe plus.');
  const drop = (where, ...v) => ['tickets', 'comers', 'meets'].map((t) => [`DELETE FROM ${t} WHERE ${t === 'meets' ? 'id' : 'meet'} IN (SELECT id FROM meets WHERE ${where})`, ...v]);
  async function serve(at) {
    switch (at) {
      case 'GET meets': {
        const list = await all(`SELECT t.id, t.route, t.host, t.clan IS NOT NULL AS inside, t.laps, t.at, r.name, r.meta, h.name AS hostName, h.shirt AS hostShirt, (SELECT COUNT(*) FROM comers c WHERE c.meet = t.id) AS coming, EXISTS (SELECT 1 FROM comers c WHERE c.meet = t.id AND c.member = ?) AS mine FROM meets t JOIN routes r ON r.id = t.route JOIN members h ON h.id = t.host WHERE t.at > ? AND ${SEE} ORDER BY t.at LIMIT 100`, me.id, over(now), ...mine);
        const names = await all('SELECT c.meet, m.name, m.shirt FROM comers c JOIN members m ON m.id = c.member WHERE c.meet IN (SELECT value FROM json_each(?)) LIMIT 1000', JSON.stringify(list.map((x) => x.id)));
        return { now, meets: list.map(({ meta, ...t }) => ({ ...JSON.parse(meta), ...t, who: names.filter((n) => n.meet === t.id).slice(0, 12).map(({ name, shirt }) => ({ name, shirt })) })) };
      }
      case 'POST meets': {
        const r = (await one("SELECT id, clan, name FROM routes WHERE id = ? AND kind = 'route' AND (clan IS NULL OR clan = ? OR member = ?)", String(body.route || ''), ...mine)) || no(404, 'Ce parcours n’est plus partagé.');
        const laps = number(body.laps, 1, 50, 'Tours'), when = number(body.at, 0, 1e14, 'Départ');
        if (when < now - 6e4 || when > now + FAR) no(400, 'Le départ doit être dans les 30 jours.');
        const clan = body.to === 'all' ? null : me.clan || no(403, 'Vous n’avez pas de clan.');
        // (everybody who is invited must be able to open the route)
        if (r.clan !== null && r.clan !== clan) no(400, clan ? 'Partagez d’abord ce parcours avec votre clan.' : 'Partagez d’abord ce parcours avec tout le monde.');
        if ((await one('SELECT COUNT(*) AS n FROM meets WHERE host = ? AND at > ?', me.id, now)).n >= 5) no(400, 'Vous avez déjà 5 sorties prévues.');
        await spend(`${me.id} meets`, 15);
        const key = random(8);
        await batch([
          ...drop('at < ?', over(now)),
          ['INSERT INTO meets (id, route, host, clan, laps, at, created) VALUES (?, ?, ?, ?, ?, ?, ?)', key, r.id, me.id, clan, Math.round(laps), Math.round(when), now],
          ['INSERT INTO comers (meet, member) VALUES (?, ?)', key, me.id],
          ...(clan ? [tell(clan, 'meet', me.id, now, `${Math.round(when)} ${r.name}`, key)] : []), // (its time, then its route)
        ]);
        return { id: key };
      }
      case 'DELETE meets/:': {
        const t = await meet();
        if (t.host !== me.id && me.role !== 'owner' && !(t.clan && t.clan === me.clan && me.rank !== 'member')) no(403, 'Seule la personne qui organise peut annuler.');
        return await batch([...drop('id = ?', id), ['DELETE FROM news WHERE clan = ? AND target = ?', t.clan, id]]), null;
      }
      case 'POST meets/:/come':
        return await run('INSERT INTO comers (meet, member) VALUES (?, ?) ON CONFLICT DO NOTHING', (await meet()).id, me.id), null;
      case 'DELETE meets/:/come':
        return await run('DELETE FROM comers WHERE meet = ? AND member = ?', id, me.id), null;
      // The key of the room, for one connection within a minute
      case 'POST meets/:/enter': {
        const t = await meet();
        if (t.at - now > EARLY) no(400, 'On peut entrer une demi-heure avant le départ.');
        await spend(`${me.id} rooms`, 300);
        const ticket = random(24);
        await batch([
          ['DELETE FROM tickets WHERE created < ?', now - 6e4],
          ['INSERT INTO comers (meet, member) VALUES (?, ?) ON CONFLICT DO NOTHING', t.id, me.id],
          ['INSERT INTO tickets (id, meet, member, created) VALUES (?, ?, ?, ?)', await print(`ticket ${ticket}`), t.id, me.id, now],
        ]);
        return { ticket, at: t.at, now, route: t.route, laps: t.laps };
      }
      default:
        return undefined;
    }
  }
  return { serve, drop };
}

// At the door of a room, without the key of the account: a page cannot send it.
// -> { room, who } or a refusal
export async function admit(request, env, now = Date.now()) {
  const u = new URL(request.url), m = /^\/v1\/meets\/([0-9a-f]{16})\/live$/.exec(u.pathname), t = u.searchParams.get('ticket') || '';
  const refused = (status, message) => new Refusal(status, message);
  if (!m || !/^[0-9a-f]{48}$/.test(t)) throw refused(404, 'Adresse inconnue.');
  const key = await print(`ticket ${t}`), first = (sql, ...v) => env.DB.prepare(sql).bind(...v).first();
  const x = await first('SELECT w.id, w.name, w.shirt, w.off, k.tag, k.kind, t.at FROM tickets q JOIN meets t ON t.id = q.meet JOIN members w ON w.id = q.member LEFT JOIN clans k ON k.id = w.clan WHERE q.id = ? AND q.meet = ? AND q.created > ?', key, m[1], now - 6e4);
  // (it serves once)
  if (!x || x.off || !(await env.DB.prepare('DELETE FROM tickets WHERE id = ?').bind(key).run()).meta.changes) throw refused(403, 'Cette entrée ne sert plus.');
  return { room: m[1], who: { member: x.id, name: x.name, shirt: x.shirt, tag: x.kind === 'private' ? null : x.tag, until: x.at + LATE + HOUR } };
}
