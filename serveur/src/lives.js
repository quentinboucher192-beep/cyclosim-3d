// Watching a member of the clan who is riding (js/cloud/onstage.js, js/screens/watch.js).
// Only who asked for it can be watched, by their clan alone. The road they ride on is
// kept while the ride lasts, then erased; where they are on it goes through a room
// (stand.js) and is never written down.
import { unpackPoints } from '../../src/renderer/js/cloud/pack.js';
import { no, print, random, Refusal, seen } from './tools.js';

const HOUR = 36e5, FRESH = 5 * 6e4, LONGEST = 16 * HOUR; // (they say that they are still there every two minutes)
const POINTS = 20000, TEXT = 6e5;

// What the rider looks like: colours and a bike of the garage, short words only
function lookOf(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return '{}';
  const list = Object.entries(v).filter(([k, x]) => /^[A-Za-z]{1,16}$/.test(k) && (typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x)) || (typeof x === 'string' && /^[\w#.-]{0,32}$/.test(x)))).slice(0, 24);
  return JSON.stringify(Object.fromEntries(list));
}

export function livesOf({ one, all, run, batch, spend, now, me, body = {}, id }) {
  // (who blocked somebody is not watched by them, and does not see them either)
  const NOT_CUT = 'NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.member = l.member AND b.other = ?) OR (b.member = ? AND b.other = l.member))';
  const ON = `FROM lives l JOIN members m ON m.id = l.member AND m.clan = l.clan WHERE l.clan = ? AND l.seen > ? AND ${NOT_CUT}`;
  const drop = (member) => [['DELETE FROM lives WHERE member = ?', member]];
  const old = () => [['DELETE FROM lives WHERE seen < ?', now - HOUR]];
  const riding = async (since = 0) => (me.clan ? all(`SELECT l.member AS id, m.name, l.name AS route, l.since ${ON} AND l.since > ? ORDER BY l.since DESC LIMIT 60`, me.clan, now - FRESH, me.id, me.id, since) : []);

  async function serve(at) {
    switch (at) {
      case 'POST live': { // I ride, and my clan may watch
        if (!me.clan) no(409, 'Rejoignez d’abord un clan.');
        if (typeof body.points !== 'string' || body.points.length > TEXT) no(413, 'Ce parcours est trop lourd.');
        const p = unpackPoints(body.points);
        if (!p || p.length < 2 || p.length > POINTS || p.some((x) => Math.abs(x[0]) > 90 || Math.abs(x[1]) > 180 || x[2] < -500 || x[2] > 9000)) no(400, 'Ce parcours est illisible.');
        let name = 'Parcours';
        try {
          name = seen(body.name, 2, 80, 'Nom du parcours');
        } catch {
          /* (a name that cannot be shown: the ride goes without it) */
        }
        await spend(`${me.id} live`, 60);
        await batch([
          ...old(),
          ['INSERT INTO lives (member, clan, name, points, look, since, seen) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (member) DO UPDATE SET clan = excluded.clan, name = excluded.name, points = excluded.points, look = excluded.look, since = excluded.since, seen = excluded.seen', me.id, me.clan, name, body.points, lookOf(body.look), now, now],
        ]);
        return { id: me.id };
      }
      case 'POST live/:/still':
        if (id !== me.id) no(403, 'Ce n’est pas à vous.');
        return { on: !!(await run('UPDATE lives SET seen = ? WHERE member = ? AND clan = ?', now, me.id, me.clan || '?')) };
      case 'DELETE live':
        await run('DELETE FROM lives WHERE member = ?', me.id);
        return null;
      // The key of the stand, for one connection within a minute: the one of the rider, or
      // the one of a member of their clan
      case 'POST live/:/enter': {
        const mine = id === me.id;
        const l = mine ? await one('SELECT l.member FROM lives l WHERE l.member = ? AND l.clan = ?', id, me.clan || '?') : await one(`SELECT l.member, l.name AS route, l.points, l.look, l.since, m.name, m.shirt ${ON} AND l.member = ?`, me.clan || '?', now - FRESH, me.id, me.id, id);
        if (!l) no(404, mine ? 'Votre sortie n’est plus montrée.' : 'Cette personne ne roule plus en direct.');
        await spend(`${me.id} stands`, 300);
        const ticket = random(24);
        await batch([
          ['DELETE FROM tickets WHERE created < ?', now - 6e4],
          ['INSERT INTO tickets (id, meet, member, created) VALUES (?, ?, ?, ?)', await print(`ticket ${ticket}`), `live ${id}`, me.id, now],
          ...(mine ? [['UPDATE lives SET seen = ? WHERE member = ?', now, id]] : []),
        ]);
        return { ticket, now, ...(mine ? {} : { ...l, look: JSON.parse(l.look) }) };
      }
      default:
        return undefined;
    }
  }
  return { serve, drop, old, riding, mine: () => one('SELECT name, points, look, since FROM lives WHERE member = ?', me.id) };
}

// At the door of a stand -> { room, who }, a refusal, or null: this is not the address of one
export async function watchDoor(request, env, now = Date.now()) {
  const u = new URL(request.url), m = /^\/v1\/live\/([0-9a-f]{16})\/live$/.exec(u.pathname), t = u.searchParams.get('ticket') || '';
  if (!m) return null;
  if (!/^[0-9a-f]{48}$/.test(t)) throw new Refusal(404, 'Adresse inconnue.');
  const key = await print(`ticket ${t}`);
  const x = await env.DB.prepare('SELECT w.id, w.name, w.shirt, w.off FROM tickets q JOIN members w ON w.id = q.member JOIN lives l ON l.member = ? AND l.clan = w.clan WHERE q.id = ? AND q.meet = ? AND q.created > ?').bind(m[1], key, `live ${m[1]}`, now - 6e4).first();
  // (it serves once)
  if (!x || x.off || !(await env.DB.prepare('DELETE FROM tickets WHERE id = ?').bind(key).run()).meta.changes) throw new Refusal(403, 'Cette entrée ne sert plus.');
  return { room: `live-${m[1]}`, who: { stand: x.id === m[1] ? 'rider' : 'eye', member: x.id, name: x.name, shirt: x.shirt, until: now + LONGEST } };
}
