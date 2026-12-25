// Messages: between two riders, and in a clan; and the news of a clan (who came, who
// left, a route shared, a ride planned, what the chief has to say). One small request
// (inbox) says how much is waiting, so that the application may ask it often.
import { no, random, seen as shown, text } from './tools.js';

const DAY = 864e5, PAGE = 50, CAP = 100, WORDS = 1000;
export const KEEP = { talk: 365 * DAY, chat: 90 * DAY, news: 30 * DAY };
const FIRST = 3; // messages to somebody of another clan, before an answer
const EVERY = 60; // seconds between two requests of an application (settings: every)

const clanRoom = (clan) => `c${clan}`;
const roomOf = (a, b) => `p${[a, b].sort().join('')}`;
// Something happened in a clan. target: the route or the ride it is about
export const tell = (clan, kind, member, now, words = '', target = null) => ['INSERT INTO news (id, clan, kind, member, words, target, created) VALUES (?, ?, ?, ?, ?, ?, ?)', random(8), clan, kind, member, words, target, now];

export function talksOf({ one, all, run, batch, now, me = null, body = {}, url = null, id = null, spend }) {
  const lead = () => !!me.clan && me.rank !== 'member';
  const inClan = () => me.clan || no(409, 'Vous n’avez pas de clan.');
  // Nothing written before one came is counted, nor shown
  const since = (at = 0) => Math.max(at || 0, me.since || 0);
  const param = (key) => Math.max(0, +url.searchParams.get(key) || 0);
  const NOT_BLOCKED = 'NOT EXISTS (SELECT 1 FROM blocks b WHERE b.member = ? AND b.other = x.member)';

  // The person at the other end, whom I may write to or not (why)
  async function person(key) {
    const w = key !== me.id && (await one('SELECT m.id, m.name, m.shirt, m.clan, m.pm, m.off, k.tag, k.kind FROM members m LEFT JOIN clans k ON k.id = m.clan WHERE m.id = ?', key));
    if (!w) no(404, 'Ce compte n’existe plus.');
    const room = roomOf(me.id, w.id), cut = await all('SELECT member FROM blocks WHERE (member = ? AND other = ?) OR (member = ? AND other = ?)', me.id, w.id, w.id, me.id);
    const mine = cut.some((b) => b.member === me.id), near = !!w.clan && w.clan === me.clan;
    let why = null;
    if (mine) why = 'Vous avez bloqué cette personne.';
    else if (w.off || cut.length) why = 'Cette personne ne reçoit pas vos messages.';
    else if (!near || w.pm === 'none') {
      // (who wrote to me may always be answered)
      if (!(await one('SELECT id FROM messages WHERE room = ? AND member = ? LIMIT 1', room, w.id))) {
        if (w.pm !== 'all') why = w.pm === 'none' ? 'Cette personne ne veut pas recevoir de messages.' : 'Cette personne ne reçoit de messages que de son clan.';
        else if ((await one('SELECT COUNT(*) AS n FROM messages WHERE room = ?', room)).n >= FIRST) why = 'Attendez sa réponse avant d’écrire de nouveau.';
      }
    }
    return { room, why, near, who: { id: w.id, name: w.name, shirt: w.shirt, tag: w.kind === 'private' && !near ? null : w.tag || null, blocked: mine } };
  }
  // The last ones of a room, or those before / after a time; the oldest first
  async function read(room, from) {
    const before = param('before'), after = param('after');
    const list = await all(`SELECT x.id, x.member, x.words, x.created, m.name, m.shirt, m.rank FROM messages x JOIN members m ON m.id = x.member WHERE x.room = ? AND x.created > ? ${before ? 'AND x.created < ?' : ''} AND m.off IS NULL AND ${NOT_BLOCKED} ORDER BY x.created DESC, x.id LIMIT ?`, room, Math.max(from, after), ...(before ? [before] : []), me.id, PAGE + 1);
    return { list: list.slice(0, PAGE).reverse(), more: list.length > PAGE };
  }
  const say = () => shown(body.words, 1, WORDS, 'Message');
  const heard = (col) => run(`UPDATE members SET ${col} = ? WHERE id = ?`, now, me.id);

  async function serve(at) {
    switch (at) {
      // What waits for me. ?since=: what came after that, to be announced
      case 'GET inbox': {
        const c = me.clan || '?', from = param('since');
        const n = async (sql, ...v) => (await one(sql, ...v)).n || 0;
        const [talks, chat, news, asks, notes, every] = await Promise.all([
          n('SELECT SUM(n) AS n FROM talks WHERE member = ?', me.id),
          me.clan ? n(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM messages x WHERE x.room = ? AND x.created > ? AND x.member <> ? AND ${NOT_BLOCKED} LIMIT ${CAP})`, clanRoom(c), since(me.heard), me.id, me.id) : 0,
          me.clan ? n(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM news WHERE clan = ? AND created > ? AND member <> ? LIMIT ${CAP})`, c, since(me.told), me.id) : 0,
          lead() ? n('SELECT COUNT(*) AS n FROM asks WHERE clan = ?', c) : 0,
          n('SELECT COUNT(*) AS n FROM notes WHERE member = ?', me.id),
          one("SELECT value FROM settings WHERE key = 'every'"),
        ]);
        const out = { now, every: Math.max(20, Math.min(3600, +(every || {}).value || EVERY)), talks, chat, news, asks, notes };
        if (!from) return out;
        const last = [];
        if (talks) last.push(...(await all('SELECT x.id, x.member, x.words, x.created, m.name FROM talks t JOIN messages x ON x.room = t.room AND x.created > ? AND x.member <> t.member JOIN members m ON m.id = x.member WHERE t.member = ? AND t.n > 0 ORDER BY x.created DESC LIMIT 5', from, me.id)).map((x) => ({ ...x, kind: 'talk' })));
        if (chat) last.push(...(await all(`SELECT x.id, x.member, x.words, x.created, m.name FROM messages x JOIN members m ON m.id = x.member WHERE x.room = ? AND x.created > ? AND x.member <> ? AND ${NOT_BLOCKED} ORDER BY x.created DESC LIMIT 5`, clanRoom(c), Math.max(from, since(me.heard)), me.id, me.id)).map((x) => ({ ...x, kind: 'chat' })));
        if (news) last.push(...(await newsOf(Math.max(from, since(me.told)), 5)).filter((x) => x.member !== me.id).map((x) => ({ ...x, kind: 'news', what: x.kind })));
        if (asks) last.push(...(await all('SELECT a.member AS id, a.member, a.words, a.created, m.name FROM asks a JOIN members m ON m.id = a.member WHERE a.clan = ? AND a.created > ? LIMIT 5', c, from)).map((x) => ({ ...x, kind: 'ask' })));
        if (notes) last.push(...(await all('SELECT id, words, created FROM notes WHERE member = ? AND created > ? LIMIT 5', me.id, from)).map((x) => ({ ...x, kind: 'note' })));
        return { ...out, last: last.sort((a, b) => a.created - b.created) };
      }

      // ---- between two riders
      case 'GET talks': {
        const list = await all('SELECT t.room, t.last, t.n, m.id, m.name, m.shirt, m.clan, k.tag, k.kind, x.words, x.member AS by FROM talks t JOIN members m ON m.id = t.other LEFT JOIN clans k ON k.id = m.clan LEFT JOIN messages x ON x.id = (SELECT y.id FROM messages y WHERE y.room = t.room AND y.created > t.since ORDER BY y.created DESC LIMIT 1) WHERE t.member = ? AND t.last > t.since ORDER BY t.last DESC LIMIT 200', me.id);
        const cut = new Set((await all('SELECT other FROM blocks WHERE member = ?', me.id)).map((b) => b.other));
        return { talks: list.map(({ clan, kind, tag, by, room, ...t }) => ({ ...t, words: t.words || '', tag: kind === 'private' && clan !== me.clan ? null : tag, mine: by === me.id, blocked: cut.has(t.id) })), pm: me.pm, clan: me.clan ? await one(`SELECT x.words, x.created AS last, m.name FROM messages x JOIN members m ON m.id = x.member WHERE x.room = ? AND x.created > ? AND ${NOT_BLOCKED} ORDER BY x.created DESC LIMIT 1`, clanRoom(me.clan), since(), me.id) : null };
      }
      case 'GET talks/:': {
        const { room, who, why } = await person(id), t = await one('SELECT n, since FROM talks WHERE member = ? AND room = ?', me.id, room), from = t ? t.since : 0;
        const before = param('before'), after = param('after');
        const list = await all(`SELECT id, member, words, created FROM messages WHERE room = ? AND created > ? ${before ? 'AND created < ?' : ''} ORDER BY created DESC, id LIMIT ?`, room, Math.max(from, after), ...(before ? [before] : []), PAGE + 1);
        if (t && t.n && !before) await run('UPDATE talks SET n = 0 WHERE member = ? AND room = ?', me.id, room);
        return { who, why, now, messages: list.slice(0, PAGE).reverse(), more: list.length > PAGE };
      }
      case 'POST talks/:': {
        const { room, who, why } = await person(id), words = say();
        if (why) no(403, why);
        await spend(`${me.id} says`, 500);
        const key = random(8);
        await batch([
          ['DELETE FROM messages WHERE room = ? AND created < ?', room, now - KEEP.talk],
          ['INSERT INTO messages (id, room, member, words, created) VALUES (?, ?, ?, ?, ?)', key, room, me.id, words, now],
          ['INSERT INTO talks (member, room, other, last) VALUES (?, ?, ?, ?) ON CONFLICT (member, room) DO UPDATE SET last = excluded.last, n = 0', me.id, room, who.id, now],
          ['INSERT INTO talks (member, room, other, last, n) VALUES (?, ?, ?, ?, 1) ON CONFLICT (member, room) DO UPDATE SET last = excluded.last, n = n + 1', who.id, room, me.id, now],
        ]);
        return { id: key, member: me.id, words, created: now };
      }
      case 'DELETE talks/:': { // for me only; nothing is kept once both have erased it
        const room = roomOf(me.id, id);
        await batch([
          ['UPDATE talks SET since = ?, n = 0 WHERE member = ? AND room = ?', now, me.id, room],
          ['DELETE FROM messages WHERE room = ? AND created <= (SELECT MIN(since) FROM talks WHERE room = ? AND member IN (?, ?))', room, room, me.id, id],
        ]);
        return null;
      }

      // ---- in my clan
      case 'GET chat': {
        const { list, more } = await read(clanRoom(inClan()), since());
        if (!param('before') && list.some((x) => x.created > (me.heard || 0) && x.member !== me.id)) await heard('heard');
        return { now, messages: list, more };
      }
      case 'POST chat': {
        const room = clanRoom(inClan()), words = say(), key = random(8);
        await spend(`${me.id} says`, 500);
        await batch([
          ['DELETE FROM messages WHERE room = ? AND created < ?', room, now - KEEP.chat],
          ['INSERT INTO messages (id, room, member, words, created) VALUES (?, ?, ?, ?, ?)', key, room, me.id, words, now],
        ]);
        return { id: key, member: me.id, name: me.name, shirt: me.shirt, rank: me.rank, words, created: now };
      }
      case 'GET news': {
        const list = await newsOf(since(), 60), from = since(me.told);
        inClan();
        if (list.some((x) => x.created > from && x.member !== me.id)) await heard('told');
        return { news: list.map((x) => ({ ...x, fresh: x.created > from && x.member !== me.id })) };
      }
      case 'POST news': { // what the chief or a deputy has to say to everybody
        inClan();
        if (!lead()) no(403, 'Réservé au chef du clan et à ses adjoints.');
        const words = shown(body.words, 3, 400, 'Annonce');
        await spend(`${me.id} news`, 10);
        await batch([['DELETE FROM news WHERE clan = ? AND created < ?', me.clan, now - KEEP.news], tell(me.clan, 'say', me.id, now, words)]);
        return null;
      }
      case 'DELETE news/:': {
        const x = await one('SELECT member FROM news WHERE id = ? AND clan = ?', id, me.clan || '?');
        if (x && x.member !== me.id && !lead()) no(403, 'Réservé au chef du clan et à ses adjoints.');
        if (x) await run('DELETE FROM news WHERE id = ?', id);
        return null;
      }

      // ---- order
      case 'DELETE words/:': { // mine, or any of my clan for who leads it
        const x = await mayRead();
        if (x.member !== me.id && !(lead() && x.room === clanRoom(me.clan))) no(403, 'Ce n’est pas à vous.');
        await run('DELETE FROM messages WHERE id = ?', id);
        return null;
      }
      case 'POST words/:/report': {
        const x = await mayRead(), reason = text(body.reason, 3, 300, 'Motif');
        if (x.member === me.id) no(404, 'Il n’y a plus rien à signaler ici.');
        await spend(`${me.id} reports`, 20);
        // (the manager reads this message, and nothing else of the conversation)
        await run('INSERT INTO reports (id, route, member, reason, created, kind) VALUES (?, ?, ?, ?, ?, ?)', random(8), x.member, me.id, `${reason} Message signalé : « ${x.words} »`, now, 'rider');
        return null;
      }
      case 'GET blocks':
        return { blocks: await all('SELECT m.id, m.name, m.shirt FROM blocks b JOIN members m ON m.id = b.other WHERE b.member = ? ORDER BY b.created DESC LIMIT 200', me.id) };
      case 'POST blocks/:': {
        const { who, room } = await person(id);
        await batch([['INSERT INTO blocks (member, other, created) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', me.id, who.id, now], ['UPDATE talks SET n = 0 WHERE member = ? AND room = ?', me.id, room]]);
        return null;
      }
      case 'DELETE blocks/:':
        await run('DELETE FROM blocks WHERE member = ? AND other = ?', me.id, id);
        return null;
      case 'PATCH mail': // who may write to me: all, clan, none
        await run('UPDATE members SET pm = ? WHERE id = ?', ['all', 'clan', 'none'].includes(body.pm) ? body.pm : no(400, 'Choix inconnu.'), me.id);
        return null;
    }
    return undefined;
  }
  const newsOf = (from, most) => all('SELECT x.id, x.kind, x.member, x.words, x.target, x.created, m.name, m.shirt FROM news x JOIN members m ON m.id = x.member WHERE x.clan = ? AND x.created > ? AND m.off IS NULL ORDER BY x.created DESC LIMIT ?', me.clan || '?', from, most);
  async function mayRead() {
    const x = await one('SELECT id, room, member, words FROM messages WHERE id = ?', id);
    return x && ((me.clan && x.room === clanRoom(me.clan)) || (x.room[0] === 'p' && x.room.slice(1).match(/.{16}/g).includes(me.id))) ? x : no(404, 'Ce message n’existe plus.');
  }

  // Everything of a rider who leaves the server, and what one takes away
  const drop = (m) => [
    ['DELETE FROM messages WHERE member = ? OR room IN (SELECT room FROM talks WHERE member = ?)', m, m],
    ['DELETE FROM talks WHERE (member, room) IN (SELECT other, room FROM talks WHERE member = ?)', m],
    ['DELETE FROM talks WHERE member = ?', m],
    ['DELETE FROM blocks WHERE member = ? OR other = ?', m, m],
    ['DELETE FROM news WHERE member = ?', m],
  ];
  const mine = async () => ({
    written: await all('SELECT room, words, created FROM messages WHERE member = ? ORDER BY created', me.id),
    received: await all('SELECT x.words, x.created, m.name AS "from" FROM talks t JOIN messages x ON x.room = t.room AND x.member <> t.member AND x.created > t.since JOIN members m ON m.id = x.member WHERE t.member = ? ORDER BY x.created', me.id),
    blocked: (await all('SELECT m.name FROM blocks b JOIN members m ON m.id = b.other WHERE b.member = ?', me.id)).map((x) => x.name),
    messagesFrom: me.pm,
  });
  // Once a day for each rider: what is too old, in the conversations of this rider
  const old = () => [
    ['DELETE FROM messages WHERE created < ? AND room IN (SELECT room FROM talks WHERE member = ?)', now - KEEP.talk, me.id],
    ...(me.clan ? [['DELETE FROM messages WHERE room = ? AND created < ?', clanRoom(me.clan), now - KEEP.chat], ['DELETE FROM news WHERE clan = ? AND created < ?', me.clan, now - KEEP.news]] : []),
  ];
  return { serve, drop, mine, old };
}
export const chatOf = clanRoom;
