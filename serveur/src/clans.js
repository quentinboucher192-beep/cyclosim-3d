// The clans: one at most for each rider. Three kinds: "public" (one enters at once),
// "ask" (seen by all, the chief accepts), "private" (seen by its members only, an
// invitation is needed). A chief, deputies who help, members.
import { chatOf, tell } from './talks.js';
import { cleanCode, no, noteTo, print, random, seen as shown, text } from './tools.js';

export const MOST = 100; // riders in a clan
const PAGE = 30, KINDS = ['public', 'ask', 'private'];
const SHAPES = 6, SIGNS = 20;

// The crest: numbers and two colours, drawn by the application
function lookOf(v) {
  const color = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : no(400, 'Couleur refusée.')), n = (x, most) => (Number.isInteger(x) && x >= 0 && x < most ? x : no(400, 'Blason refusé.'));
  if (!v || typeof v !== 'object') no(400, 'Blason refusé.');
  return JSON.stringify({ shape: n(v.shape, SHAPES), sign: n(v.sign, SIGNS), a: color(v.a), b: color(v.b) });
}
const tagOf = (v) => (/^[A-Z0-9]{2,5}$/.test(cleanCode(v)) ? cleanCode(v) : no(400, 'Sigle : de 2 à 5 lettres ou chiffres.'));
const kindOf = (v) => (KINDS.includes(v) ? v : no(400, 'Type de clan inconnu.'));
const plain = (c) => (c ? { ...c, look: JSON.parse(c.look) } : null);

export function clansOf({ spend, one, all, run, batch, now, me, body = {}, url = null, id = null }) {
  const COLS = 'id, name, tag, look, about, kind, size, created';
  const of = async (key) => (key ? plain(await one(`SELECT ${COLS} FROM clans WHERE id = ?`, key)) : null);
  const seen = async (key) => {
    const c = await of(key);
    return c && (c.kind !== 'private' || c.id === me.clan) ? c : no(404, 'Ce clan n’existe plus.');
  };
  const chief = () => (me.clan && me.rank === 'chief') || no(403, 'Réservé au chef du clan.');
  const lead = () => (me.clan && me.rank !== 'member') || no(403, 'Réservé au chef du clan et à ses adjoints.');
  const free = () => me.clan && no(409, 'Vous êtes déjà dans un clan : quittez-le d’abord.');
  const members = (key) => all("SELECT m.id, m.name, m.role, m.shirt, m.rank, m.since, (SELECT COUNT(*) FROM routes r WHERE r.member = m.id AND r.clan = m.clan) AS routes FROM members m WHERE m.clan = ? ORDER BY m.rank = 'chief' DESC, m.rank = 'deputy' DESC, m.name COLLATE NOCASE", key);

  // After somebody left: another chief when there is none (the oldest deputy, else the
  // oldest member), and nothing more of a clan where nobody is
  const settle = (clan) => (clan ? [
    ["UPDATE members SET rank = 'chief' WHERE id = (SELECT id FROM members WHERE clan = ? ORDER BY rank = 'deputy' DESC, since, id LIMIT 1) AND NOT EXISTS (SELECT 1 FROM members WHERE clan = ? AND rank = 'chief')", clan, clan],
    ['UPDATE clans SET size = (SELECT COUNT(*) FROM members WHERE clan = ?) WHERE id = ?', clan, clan],
    ['DELETE FROM clans WHERE id = ? AND size = 0', clan],
    ...['tickets', 'comers', 'meets'].map((t) => [`DELETE FROM ${t} WHERE ${t === 'meets' ? 'id' : 'meet'} IN (SELECT id FROM meets WHERE clan = ? AND NOT EXISTS (SELECT 1 FROM clans WHERE id = ?))`, clan, clan]),
    ['DELETE FROM messages WHERE room = ? AND NOT EXISTS (SELECT 1 FROM clans WHERE id = ?)', chatOf(clan), clan],
    ...['asks', 'bans', 'codes', 'season', 'news', 'shown'].map((t) => [`DELETE FROM ${t} WHERE clan = ? AND NOT EXISTS (SELECT 1 FROM clans WHERE id = ?)`, clan, clan]),
    // (the routes of a clan that is gone: seen by their author only)
    ["UPDATE routes SET clan = '-' WHERE clan = ? AND NOT EXISTS (SELECT 1 FROM clans WHERE id = ?)", clan, clan],
  ] : []);

  // In one go, so that two people at the same time never make a clan too large
  async function enter(clan, member) {
    if (!(await run("UPDATE members SET clan = ?, rank = 'member', since = ? WHERE id = ? AND clan IS NULL AND EXISTS (SELECT 1 FROM clans WHERE id = ?) AND (SELECT COUNT(*) FROM members WHERE clan = ?) < ?", clan, now, member, clan, clan, MOST))) {
      const m = await one('SELECT clan FROM members WHERE id = ?', member);
      if (m && m.clan) no(409, member === me.id ? 'Vous êtes déjà dans un clan : quittez-le d’abord.' : 'Cette personne a déjà un clan.');
      no(409, (await of(clan)) ? `Ce clan est complet (${MOST} personnes).` : 'Ce clan n’existe plus.');
    }
    await batch([['DELETE FROM asks WHERE member = ?', member], ['DELETE FROM bans WHERE clan = ? AND member = ?', clan, member], tell(clan, 'in', member, now), ...settle(clan)]);
  }
  async function exit(m, more = []) {
    await batch([['UPDATE members SET clan = NULL, rank = NULL, since = NULL WHERE id = ?', m.id], ['DELETE FROM shown WHERE member = ?', m.id], ...more, ...settle(m.clan)]);
  }
  const free2 = async (name, tag, not = '') => {
    if (await one('SELECT id FROM clans WHERE name = ? AND id <> ?', name, not)) no(409, 'Ce nom de clan est déjà pris.');
    if (await one('SELECT id FROM clans WHERE tag = ? AND id <> ?', tag, not)) no(409, 'Ce sigle est déjà pris.');
  };
  // Where a route goes: null for everybody, else a clan
  const target = (to) => (to === 'all' ? null : to === 'clan' || to == null ? me.clan || no(409, 'Rejoignez d’abord un clan, ou partagez avec tout le monde.') : to === 'me' ? '-' : no(400, 'Partage inconnu.'));

  async function serve(at) {
    switch (at) {
      case 'GET clans': {
        const q = text(url.searchParams.get('q'), 0, 40, 'Recherche'), page = Math.max(0, Math.min(500, Math.round(+url.searchParams.get('page')) || 0));
        const list = await all(`SELECT ${COLS} FROM clans WHERE kind <> 'private'${q ? ' AND (instr(lower(name), lower(?)) OR instr(lower(tag), lower(?)))' : ''} ORDER BY size DESC, created LIMIT ? OFFSET ?`, ...(q ? [q, q] : []), PAGE + 1, page * PAGE);
        const asked = new Set((await all('SELECT clan FROM asks WHERE member = ?', me.id)).map((x) => x.clan));
        return { clans: list.slice(0, PAGE).map((c) => ({ ...plain(c), asked: asked.has(c.id) })), more: list.length > PAGE, most: MOST };
      }
      case 'GET clans/:': {
        const c = await seen(id);
        return { clan: { ...c, asked: !!(await one('SELECT clan FROM asks WHERE clan = ? AND member = ?', id, me.id)) }, members: await members(id), most: MOST };
      }
      case 'POST clans': {
        free();
        const name = shown(body.name, 3, 30, 'Nom du clan', true), tag = tagOf(body.tag), look = lookOf(body.look), about = shown(body.about, 0, 300, 'Description'), kind = kindOf(body.kind), key = random(8);
        await free2(name, tag);
        await spend(`${me.id} clans`, 10);
        await batch([
          ['INSERT INTO clans (id, name, tag, look, about, kind, size, created) VALUES (?, ?, ?, ?, ?, ?, 1, ?)', key, name, tag, look, about, kind, now],
          ["UPDATE members SET clan = ?, rank = 'chief', since = ? WHERE id = ? AND clan IS NULL", key, now, me.id],
          ['DELETE FROM asks WHERE member = ?', me.id],
          ...settle(key),
        ]);
        return { clan: (await of(key)) || no(409, 'Vous êtes déjà dans un clan : quittez-le d’abord.') };
      }
      case 'PATCH clans/:': {
        if (id !== me.clan) no(403, 'Ce n’est pas votre clan.');
        chief();
        const c = await of(id), name = body.name == null ? c.name : shown(body.name, 3, 30, 'Nom du clan', true), tag = body.tag == null ? c.tag : tagOf(body.tag);
        await free2(name, tag, id);
        await run('UPDATE clans SET name = ?, tag = ?, look = ?, about = ?, kind = ? WHERE id = ?', name, tag, body.look == null ? JSON.stringify(c.look) : lookOf(body.look), body.about == null ? c.about : shown(body.about, 0, 300, 'Description'), body.kind == null ? c.kind : kindOf(body.kind), id);
        return { clan: await of(id) };
      }
      case 'DELETE clans/:': // the whole clan: its members stay on the server, without a clan
        if (id !== me.clan && me.role !== 'owner') no(403, 'Ce n’est pas votre clan.');
        if (id === me.clan) chief();
        await batch([['UPDATE members SET clan = NULL, rank = NULL, since = NULL WHERE clan = ?', id], ...settle(id)]);
        return null;
      case 'POST clans/:/join': {
        free();
        const c = await seen(id);
        if (c.kind === 'private' || (await one('SELECT clan FROM bans WHERE clan = ? AND member = ?', id, me.id))) no(403, 'Ce clan n’accepte votre entrée que sur invitation.');
        if (c.kind === 'public') {
          await enter(id, me.id);
          return { joined: true };
        }
        if ((await one('SELECT COUNT(*) AS n FROM asks WHERE member = ?', me.id)).n >= 5) no(409, 'Au plus 5 demandes en attente. Annulez-en une d’abord.');
        await run('INSERT INTO asks (clan, member, words, created) VALUES (?, ?, ?, ?) ON CONFLICT (clan, member) DO UPDATE SET words = excluded.words', id, me.id, shown(body.words, 0, 200, 'Message'), now);
        return { asked: true };
      }
      case 'DELETE clans/:/join':
        await run('DELETE FROM asks WHERE clan = ? AND member = ?', id, me.id);
        return null;
      case 'POST codes': { // an invitation received by somebody who has an account already
        free();
        const t = await one('SELECT n, until FROM tries WHERE who = ?', me.id);
        if (t && t.until > now && t.n >= 10) no(429, 'Trop d’essais. Réessayez dans une heure.');
        const hash = await print(`code ${cleanCode(body.code)}`), c = await one("SELECT clan FROM codes WHERE hash = ? AND kind = 'invite' AND clan IS NOT NULL AND uses > 0 AND expires > ?", hash, now);
        if (!c) {
          await run('INSERT INTO tries (who, n, until) VALUES (?, 1, ?) ON CONFLICT (who) DO UPDATE SET n = CASE WHEN until < ? THEN 1 ELSE n + 1 END, until = CASE WHEN until < ? THEN excluded.until ELSE until END', me.id, now + 36e5, now, now);
          no(403, 'Cette invitation n’est plus valable. Demandez-en une autre.');
        }
        await enter(c.clan, me.id);
        await run('UPDATE codes SET uses = uses - 1 WHERE hash = ? AND uses > 0', hash);
        return { clan: await of(c.clan) };
      }
      case 'GET asks':
        lead();
        return { asks: await all('SELECT a.member AS id, a.words, a.created, m.name, m.shirt FROM asks a JOIN members m ON m.id = a.member WHERE a.clan = ? ORDER BY a.created LIMIT 100', me.clan) };
      case 'POST asks/:':
        lead();
        if (!(await one('SELECT member FROM asks WHERE clan = ? AND member = ?', me.clan, id))) no(404, 'Cette demande a été annulée.');
        await enter(me.clan, id);
        await batch([noteTo(id, `Votre demande est acceptée : bienvenue dans « ${(await of(me.clan)).name} ».`, now)]);
        return null;
      case 'DELETE asks/:':
        lead();
        if (await run('DELETE FROM asks WHERE clan = ? AND member = ?', me.clan, id)) await batch([noteTo(id, `« ${(await of(me.clan)).name} » n’a pas accepté votre demande.`, now)]);
        return null;
      case 'POST quit': // my clan. With routes: true, my routes leave it with me
        if (!me.clan) no(409, 'Vous n’êtes dans aucun clan.');
        await exit(me, [...(body.routes ? [["UPDATE routes SET clan = '-' WHERE member = ? AND clan = ?", me.id, me.clan]] : []), tell(me.clan, 'out', me.id, now)]);
        return null;
      case 'PATCH members/:': {
        chief();
        const m = id !== me.id && (await one('SELECT id FROM members WHERE id = ? AND clan = ?', id, me.clan)), rank = ['chief', 'deputy', 'member'].includes(body.rank) ? body.rank : no(400, 'Rôle inconnu.');
        if (!m) no(404, 'Cette personne n’est pas dans votre clan.');
        await batch([...(rank === 'chief' ? [["UPDATE members SET rank = 'deputy' WHERE id = ?", me.id]] : []), ['UPDATE members SET rank = ? WHERE id = ? AND clan = ?', rank, id, me.clan], tell(me.clan, rank, id, now), ...settle(me.clan)]);
        return null;
      }
      case 'DELETE members/:': { // out of the clan; the account stays
        lead();
        const m = await one('SELECT id, rank, clan FROM members WHERE id = ? AND clan = ?', id, me.clan);
        if (!m || m.id === me.id) no(404, 'Cette personne n’est pas dans votre clan.');
        if (m.rank !== 'member' && me.rank !== 'chief') no(403, 'Seul le chef peut exclure un adjoint.');
        await exit(m, [['INSERT INTO bans (clan, member, created) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', me.clan, id, now], tell(me.clan, 'gone', id, now), noteTo(id, `Vous ne faites plus partie du clan « ${(await of(me.clan)).name} ».`, now)]);
        return null;
      }
    }
    return undefined;
  }
  return { of, members, settle, enter, target, serve };
}
