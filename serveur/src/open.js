// The server open to everybody: free accounts (a small calculation asked from the
// computer, few accounts a day from one place), the code that gives an account back,
// and what its manager needs to keep order.
import { MOST } from './clans.js';
import { legal, VERSION } from './legal.js';
import { cleanCode, newCode, no, number, print, random, text } from './tools.js';

const DAY = 864e5, BITS = 19, WAIT = 10 * 6e4, PER_PLACE = 5, IDLE = 3 * 365 * DAY;

export function openOf({ one, all, run, batch, now, env, me = null, body = {}, url = null, id = null, boss = false }) {
  const today = new Date(now).toISOString().slice(0, 10);
  const setting = async (key) => ((await one('SELECT value FROM settings WHERE key = ?', key)) || {}).value;
  const settings = async () => Object.fromEntries((await all('SELECT key, value FROM settings')).map((x) => [x.key, x.value]));
  const put = (key, value) => ['INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, String(value)];
  const words = (s) => (s.contact ? legal({ who: s.who, contact: s.contact, most: MOST }) : null);
  // One more of these today, `most` at most
  const spend = async (what, most, message = 'C’est beaucoup pour aujourd’hui. Réessayez demain.') => (await run('INSERT INTO days (day, what, n) VALUES (?, ?, 1) ON CONFLICT (day, what) DO UPDATE SET n = n + 1 WHERE n < ?', today, what, most)) || no(429, message);
  const count = async (what) => ((await one('SELECT n FROM days WHERE day = ? AND what = ?', today, what)) || { n: 0 }).n;
  const note = (member, said) => ['INSERT INTO notes (id, member, words, created) SELECT ?, id, ?, ? FROM members WHERE id = ?', random(8), said.slice(0, 600), now, member];

  // ---- a free account
  const sign = async (s) => {
    let key = await setting('key');
    if (!key) {
      await run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT DO NOTHING', 'key', random(32));
      key = await setting('key');
    }
    return (await print(`${key} ${s}`)).slice(0, 32);
  };
  async function look() {
    const s = await settings(), out = { open: s.open === '1', legal: s.contact ? VERSION : null };
    if (!out.open) return out;
    const bits = BITS + ((await count('joins')) > 100 ? 2 : 0), head = `${now.toString(36)}.${random(8)}.${bits}`;
    return { ...out, task: { seed: `${head}.${await sign(head)}`, bits } };
  }
  // Nobody makes many accounts at once: each costs a second or two of calculation
  async function freeJoin(place) {
    const s = await settings();
    if (s.open !== '1') no(403, 'Ce serveur demande une invitation.');
    if (body.agreed !== VERSION) no(400, 'Lisez et acceptez d’abord les règles.');
    const m = /^([0-9a-z]{6,12})\.([0-9a-f]{16})\.(\d{2})\.([0-9a-f]{32})$/.exec(body.seed || ''), late = () => no(400, 'L’inscription a pris trop de temps. Recommencez.');
    if (!m || typeof body.nonce !== 'string' || !/^[0-9a-z]{1,16}$/.test(body.nonce) || m[4] !== (await sign(`${m[1]}.${m[2]}.${m[3]}`))) late();
    const age = now - parseInt(m[1], 36);
    if (!(age >= 0 && age < WAIT)) late();
    const h = await print(`${body.seed}:${body.nonce}`), bits = [...h.slice(0, 8)].map((x) => parseInt(x, 16).toString(2).padStart(4, '0')).join('');
    if (!bits.startsWith('0'.repeat(+m[3]))) late();
    return async () => { // (once the name is known to be free)
      if (!(await run('INSERT INTO tries (who, n, until) VALUES (?, 1, ?) ON CONFLICT DO NOTHING', `seed ${m[2]}`, now + WAIT))) late();
      await run('DELETE FROM tries WHERE until < ?', now);
      await spend(`from ${place}`, PER_PLACE, 'Trop de comptes créés aujourd’hui depuis cette connexion. Réessayez demain.');
      await spend('joins', +s.most || 300, 'Trop d’inscriptions aujourd’hui. Réessayez demain.');
    };
  }

  // ---- the code that gives the account back on another computer
  const rescue = async () => {
    const code = `${newCode()}-${newCode().slice(0, 9)}`;
    return { code, hash: await print(`rescue ${cleanCode(code)}`) };
  };
  const rescued = async (code) => (cleanCode(code).length === 20 ? one('SELECT id AS member FROM members WHERE rescue = ?', await print(`rescue ${cleanCode(code)}`)) : null);

  // Once a day for each rider: what is too old goes
  async function daily(dropMember) {
    if (me.seen && now - me.seen < DAY) return;
    await batch([['UPDATE members SET seen = ? WHERE id = ?', now, me.id], ['DELETE FROM days WHERE day < ?', today]]);
    const old = await one("SELECT id, clan FROM members WHERE seen < ? AND role <> 'owner' ORDER BY seen LIMIT 1", now - IDLE);
    if (old) await dropMember(old);
  }

  async function serve(at, { dropMember, rebuild, ranked, RIDERS, clans, season, meets }) {
    const only = () => boss || no(403, 'Réservé à la personne qui gère le serveur.');
    // (never oneself: the server would be left alone)
    const rider = async () => (only(), id !== me.id && (await one('SELECT id, name, clan, off FROM members WHERE id = ?', id))) || no(404, 'Ce compte n’existe plus.');
    const why = () => text(body.why, 3, 300, 'Raison');
    switch (at) {
      case 'POST rescue': {
        const r = await rescue();
        await run('UPDATE members SET rescue = ? WHERE id = ?', r.hash, me.id);
        return { code: r.code };
      }
      case 'GET legal': {
        const s = await settings();
        return { version: VERSION, parts: words(s) };
      }
      case 'DELETE notes':
        await run('DELETE FROM notes WHERE member = ?', me.id);
        return null;
      case 'POST riders/:/report':
      case 'POST clans/:/report': {
        const kind = at.includes('clans') ? 'clan' : 'rider', there = await one(kind === 'clan' ? 'SELECT id FROM clans WHERE id = ?' : 'SELECT id FROM members WHERE id = ?', id);
        if (!there || id === me.id) no(404, 'Il n’y a plus rien à signaler ici.');
        const reason = text(body.reason, 3, 300, 'Motif');
        await spend(`${me.id} reports`, 20);
        await run('INSERT INTO reports (id, route, member, reason, created, kind) VALUES (?, ?, ?, ?, ?, ?)', random(8), id, me.id, reason, now, kind);
        return null;
      }
      case 'GET admin': {
        only();
        const s = await settings(), n = async (t) => (await one(`SELECT COUNT(*) AS n FROM ${t}`)).n;
        return { open: s.open === '1', most: +s.most || 300, who: s.who || '', contact: s.contact || '', members: await n('members'), clans: await n('clans'), routes: await n('routes'), efforts: await n('efforts'), off: (await one('SELECT COUNT(*) AS n FROM members WHERE off IS NOT NULL')).n, today: await count('joins') };
      }
      case 'PATCH admin': {
        only();
        const s = await settings(), who = body.who == null ? s.who || '' : text(body.who, 0, 120, 'Nom affiché'), contact = body.contact == null ? s.contact || '' : text(body.contact, 0, 120, 'Adresse de contact');
        if (contact && !/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(contact)) no(400, 'L’adresse de contact n’est pas une adresse e-mail.');
        const open = body.open == null ? s.open === '1' : !!body.open;
        if (open && !contact) no(400, 'Il faut une adresse de contact pour ouvrir le serveur à tous.');
        await batch([put('who', who), put('contact', contact), put('open', open ? 1 : 0), put('most', Math.round(body.most == null ? +s.most || 300 : number(body.most, 1, 5000, 'Inscriptions par jour')))]);
        return null;
      }
      case 'GET riders': {
        only();
        const q = text(url.searchParams.get('q'), 0, 40, 'Recherche');
        return { riders: await all(`SELECT m.id, m.name, m.shirt, m.role, m.created, m.seen, m.off, c.name AS clan FROM members m LEFT JOIN clans c ON c.id = m.clan ${q ? 'WHERE instr(lower(m.name), lower(?))' : ''} ORDER BY m.off IS NULL, m.created DESC LIMIT 50`, ...(q ? [q] : [])) };
      }
      case 'PATCH riders/:': { // off: true (nothing of this rider is seen any more), or false
        const m = await rider();
        if (body.off) {
          const said = why(), on = await ranked(id), segs = (await all('SELECT DISTINCT segment FROM season WHERE member = ?', id)).map((x) => x.segment);
          await batch([
            // (kept out of the season, passages included: they do not count for the clan any more)
            ...meets.drop('host = ?', id),
            ['DELETE FROM season WHERE member = ?', id],
            ['UPDATE efforts SET clan = NULL WHERE member = ?', id],
            ...(segs.length ? [season.add(segs)] : []),
            ['UPDATE members SET off = ?, clan = NULL, rank = NULL, since = NULL WHERE id = ?', said, id],
            ["UPDATE routes SET clan = '-' WHERE member = ?", id],
            ...['bests', 'asks'].map((t) => [`DELETE FROM ${t} WHERE member = ?`, id]),
            [RIDERS, on],
            ...clans.settle(m.clan),
          ]);
        } else {
          const segs = (await all('SELECT DISTINCT segment FROM efforts WHERE member = ?', id)).map((x) => x.segment);
          await batch([['UPDATE members SET off = NULL WHERE id = ?', id], ...rebuild(id, segs), note(id, 'Votre compte n’est plus suspendu. Vos parcours sont gardés, visibles par vous seul : partagez-les de nouveau si vous voulez.')]);
          await run(RIDERS, await ranked(id));
        }
        return null;
      }
      case 'POST riders/:/neutral': {
        const m = await rider(), said = why(), name = `Cycliste ${random(3)}`;
        await batch([['UPDATE members SET name = ? WHERE id = ?', name, id], note(id, `Votre nom « ${m.name} » a été remplacé par « ${name} » : ${said} Vous pouvez en choisir un autre dans « Mon compte ».`)]);
        return { name };
      }
      case 'DELETE riders/:':
        await dropMember(await rider());
        return null;
      case 'POST clans/:/neutral': {
        only();
        const c = (await one('SELECT id, name FROM clans WHERE id = ?', id)) || no(404, 'Ce clan n’existe plus.'), said = why(), x = random(2).toUpperCase(), chief = await one("SELECT id FROM members WHERE clan = ? AND rank = 'chief'", id);
        await batch([['UPDATE clans SET name = ?, tag = ?, about = ? WHERE id = ?', `Clan ${x}`, `C${x}`, '', id], ...(chief ? [note(chief.id, `Le nom de votre clan « ${c.name} » a été remplacé : ${said} Vous pouvez en choisir un autre.`)] : [])]);
        return null;
      }
    }
    return undefined;
  }
  return { look, freeJoin, rescue, rescued, spend, note, daily, serve, settings, words };
}
