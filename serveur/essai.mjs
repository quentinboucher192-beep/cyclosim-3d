// The whole server, tried: node serveur/essai.mjs [address of a server already running, OWNER_CODE = ESSAIESSAIES]
import { createRequire } from 'node:module';
import { packInts, unpackInts, packPoints, unpackPoints } from '../src/renderer/js/cloud/pack.js';
const { start } = createRequire(import.meta.url)('./node.js');

let faults = 0, checks = 0;
const keys = new Set(), everyone = () => [...keys];
const ok = (name, cond, more = '') => {
  checks++;
  if (!cond) {
    faults++;
    console.log('FAUTE', name, more);
  }
};
const OWNER = 'ESSAIESSAIES', given = process.argv[2], server = given ? null : await start(0, ':memory:', OWNER);
const base = given || `http://127.0.0.1:${server.address().port}`;
const call = async (method, path, body, token) => {
  const r = await fetch(`${base}/v1/${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const t = await r.text();
  let j = null;
  try {
    j = JSON.parse(t);
  } catch {
    ok(`réponse JSON ${path}`, false, t.slice(0, 100));
  }
  if (j && j.token) keys.add(j.token);
  return { status: r.status, ...j };
};
const is = (name, r, status, test = () => true) => {
  ok(name, r.status === status && test(r), `${r.status} ${JSON.stringify(r).slice(0, 200)}`);
  return r;
};

// ---- the short text of numbers
for (let k = 0; k < 300; k++) {
  const l = Array.from({ length: k % 40 }, () => Math.round((Math.random() - 0.5) * 10 ** (1 + (k % 9))));
  ok('nombres', JSON.stringify(unpackInts(packInts(l))) === JSON.stringify(l), l);
}
ok('texte abîmé', unpackInts('é') === null && unpackInts('~~~') === null && unpackPoints('?? ??') === null);

// ---- accounts
is('sans compte', await call('GET', 'routes'), 401);
is('mauvaise clé', await call('GET', 'routes', undefined, 'a'.repeat(64)), 401);
is('mauvais code', await call('POST', 'join', { code: 'AAAABBBBCCCC', name: 'Zoé' }), 403);
is('illisible', await call('POST', 'join', '{'), 400);
is('nom court', await call('POST', 'join', { code: OWNER, name: ' a ' }), 400);
const boss = is('premier compte', await call('POST', 'join', { code: 'essai-essai-es', name: 'Chef', shirt: '#ff0000' }), 200, (r) => r.me.role === 'owner');
is('code du début, une fois', await call('POST', 'join', { code: OWNER, name: 'Autre' }), 403);
const look = { shape: 1, sign: 2, a: '#ff0000', b: '#101820' };
const one = is('premier clan', await call('POST', 'clans', { name: 'Les Grimpeurs', tag: 'grim', look, about: 'Ça monte.', kind: 'private' }, boss.token), 200, (r) => r.clan.tag === 'GRIM' && r.clan.size === 1 && r.clan.look.sign === 2).clan;
const inv = is('invitation', await call('POST', 'invites', { uses: 2 }, boss.token), 200, (r) => /^[A-Z2-9]{4}(-[A-Z2-9]{4}){2}$/.test(r.code));
const a = is('ami', await call('POST', 'join', { code: inv.code.toLowerCase(), name: 'Zoé  <b>' }), 200, (r) => r.me.role === 'member' && r.me.name === 'Zoé <b>');
is('nom pris', await call('POST', 'join', { code: inv.code, name: 'chef' }), 409);
const b = is('ami 2', await call('POST', 'join', { code: inv.code, name: 'Max' }), 200);
is('invitation usée', await call('POST', 'join', { code: inv.code, name: 'Trop' }), 403);
is('inviter sans droit', await call('POST', 'invites', {}, a.token), 403);
const link = is('autre ordinateur', await call('POST', 'link', {}, a.token), 200);
is('code d’ordinateur ≠ invitation', await call('POST', 'join', { code: link.code, name: 'Voleur' }), 403);
const a2 = is('relié', await call('POST', 'enter', { code: link.code }), 200, (r) => r.me.id === a.me.id && r.token !== a.token);
is('une seule fois', await call('POST', 'enter', { code: link.code }), 403);

// ---- the computers counted
{
  const id = 'ab'.repeat(16), id2 = 'cd'.repeat(16), pc = (more) => call('POST', 'installs', { id, version: '1.81.0', agreed: true, ...more });
  const place = (v) => server && (server.place = v);
  place({ country: 'FR', region: 'Isère', city: 'Grenoble', latitude: '45.18756', longitude: '5.73578' });
  is('sans accord', await pc({ agreed: undefined }), 400);
  is('accord écrit', await pc({ agreed: 'oui' }), 400);
  is('numéro refusé', await pc({ id: 'x' }), 400);
  is('version refusée', await pc({ version: '<b>' }), 400);
  is('compté', await pc(), 200);
  is('deux fois', await pc(), 200);
  is('liste : sans compte', await call('GET', 'installs'), 401);
  is('liste : pas pour tous', await call('GET', 'installs', undefined, a.token), 403);
  const mine = (r, n) => r.installs.filter((x) => x.version === n);
  is('liste', await call('GET', 'installs', undefined, boss.token), 200, (r) => {
    const l = mine(r, '1.81.0'), x = l[0];
    return l.length === 1 && x.id.length === 6 && !JSON.stringify(r).includes(id) && !/127\.0|"ip/i.test(JSON.stringify(r)) && (!server || (r.total === 1 && x.town === 'Grenoble' && x.lat === 45.2 && x.lon === 5.7 && x.country === 'FR'));
  });
  place({ country: 'T1', region: 7, city: 'x'.repeat(300), latitude: 'zz', longitude: 400 });
  is('mise à jour', await pc({ version: '1.82.0' }), 200);
  is('un seul', await call('GET', 'installs', undefined, boss.token), 200, (r) => !mine(r, '1.81.0').length && mine(r, '1.82.0').length === 1 && (!server || (mine(r, '1.82.0')[0].lat === null && mine(r, '1.82.0')[0].region === null && mine(r, '1.82.0')[0].country === null && mine(r, '1.82.0')[0].town.length === 80)));
  place(null);
  is('sans lieu', await pc({ id: id2, version: '1.82.0' }), 200);
  is('refus : effacé', await call('DELETE', `installs/${id}`), 200);
  is('refus : pas l’autre', await call('GET', 'installs', undefined, boss.token), 200, (r) => mine(r, '1.82.0').length === 1);
  is('encore', await call('DELETE', `installs/${id}`), 200);
  is('effacer : numéro refusé', await call('DELETE', 'installs/xyz'), 400);
  is('effacer l’autre', await call('DELETE', `installs/${id2}`), 200);
  let n = 0;
  for (let i = 0; i < 24; i++) n += (await pc({ id: i.toString(16).padStart(32, '0'), version: '1.83.0' })).status === 200 ? 1 : 0;
  ok('pas trop d’une même connexion', n === 18, n);
  for (let i = 0; i < 24; i++) await call('DELETE', `installs/${i.toString(16).padStart(32, '0')}`);
}
is('quitter cet appareil', await call('POST', 'leave', {}, a2.token), 200);
is('appareil parti', await call('GET', 'me', undefined, a2.token), 401);
is('l’autre reste', await call('GET', 'me', undefined, a.token), 200);
is('nouveau nom', await call('PATCH', 'me', { name: 'Zoé' }, a.token), 200, (r) => r.me.name === 'Zoé');
is('membres', await call('GET', 'members', undefined, b.token), 200, (r) => r.members.length === 3 && !JSON.stringify(r).includes('hash'));

// ---- routes
const points = Array.from({ length: 1000 }, (_, i) => [45 + i * 0.0001, 6 + Math.sin(i / 50) * 0.002, 500 + i * 0.7]);
const card = { ascent: 700, closed: false, prof: { e: [1, 2], g: [0, 1] }, trk: '_p~iF~ps|U_ulL' };
ok('points', unpackPoints(packPoints(points)).every((p, i) => Math.abs(p[0] - points[i][0]) < 1e-6 && Math.abs(p[2] - points[i][2]) < 0.06));
const sent = is('partager', await call('POST', 'routes', { name: 'Col d’essai', points: packPoints(points), card }, a.token), 200);
is('points faux', await call('POST', 'routes', { name: 'xx', points: 'abc', card }, a.token), 400);
is('trop court', await call('POST', 'routes', { name: 'xx', points: packPoints(points.slice(0, 3)), card }, a.token), 400);
is('résumé faux', await call('POST', 'routes', { name: 'xx', points: packPoints(points), card: { ascent: 'x' } }, a.token), 400);
is('trop lourd', await call('POST', 'routes', { name: 'xx', points: 'a'.repeat(1e6), card }, a.token), 413);
is('liste', await call('GET', 'routes', undefined, b.token), 200, (r) => r.routes.length === 1 && r.routes[0].owner === 'Zoé' && r.routes[0].prof.e.length === 2 && !('points' in r.routes[0]) && r.routes[0].riders === 0);
const got = is('ouvrir', await call('GET', `routes/${sent.id}`, undefined, b.token), 200, (r) => unpackPoints(r.points).length === 1000 && r.segments.length === 1 && r.segments[0].whole === 1);
is('pris', await call('POST', `routes/${sent.id}/taken`, {}, b.token), 200);
is('compté', await call('GET', 'routes', undefined, b.token), 200, (r) => r.routes[0].downloads === 1);
is('renommer celui d’un autre', await call('PATCH', `routes/${sent.id}`, { name: 'Volé' }, b.token), 403);
is('supprimer celui d’un autre', await call('DELETE', `routes/${sent.id}`, undefined, b.token), 403);
is('renommer', await call('PATCH', `routes/${sent.id}`, { name: 'Col' }, a.token), 200);
const seg = is('segment', await call('POST', `routes/${sent.id}/segments`, { name: 'Le mur', a: 1000, b: 3000 }, b.token), 200);
is('deux fois', await call('POST', `routes/${sent.id}/segments`, { name: 'Le mur 2', a: 1005, b: 3005 }, a.token), 409);
is('dehors', await call('POST', `routes/${sent.id}/segments`, { name: 'Loin', a: 1000, b: 99999 }, a.token), 400);
const other = is('segment 2', await call('POST', `routes/${sent.id}/segments`, { name: 'Le plat', a: 4000, b: 5000 }, a.token), 200);
is('segment d’un autre', await call('DELETE', `segments/${other.id}`, undefined, b.token), 403);
is('le sien', await call('DELETE', `segments/${other.id}`, undefined, a.token), 200);
is('parcours entier', await call('DELETE', `segments/${sent.whole}`, undefined, a.token), 400);

// ---- rankings
const whole = got.segments[0], L = whole.b;
const effort = (segment, length, sec, more = {}) => ({ segment, sec, step: 5, day: '2026-12-24', mark: Math.random().toString(16).slice(2).padEnd(16, '0').slice(0, 16), trace: packInts(Array.from({ length: Math.floor(sec / 5) + 1 }, (_, i) => Math.min(Math.round(length), Math.round((length * i * 5) / sec)))), ...more });
const send = (token, ...efforts) => call('POST', 'efforts', { efforts }, token);
is('passage', await send(a.token, effort(whole.id, L, 3600, { watts: 220, wkg: 3.5 })), 200, (r) => r.efforts[0].doubt === null);
is('passage 2', await send(b.token, effort(whole.id, L, 3300, { watts: 260, wkg: 3.4 }), effort(seg.id, 2000, 500)), 200, (r) => r.efforts.every((e) => e.doubt === null));
is('ordre temps', await call('GET', `segments/${whole.id}/ranking?by=time`, undefined, a.token), 200, (r) => r.rows.map((x) => x.name).join() === 'Max,Zoé');
is('ordre W/kg', await call('GET', `segments/${whole.id}/ranking?by=wkg`, undefined, a.token), 200, (r) => r.rows.map((x) => x.name).join() === 'Zoé,Max');
is('sans puissance', await call('GET', `segments/${seg.id}/ranking?by=watts`, undefined, a.token), 200, (r) => r.rows.length === 0);
is('mieux', await send(a.token, effort(whole.id, L, 3000, { watts: 300, wkg: 4.5 })), 200);
is('un par personne', await call('GET', `segments/${whole.id}/ranking`, undefined, a.token), 200, (r) => r.rows.length === 2 && r.rows[0].name === 'Zoé' && r.rows[0].ms === 3e6 && r.mine.length === 2);
is('hors normes', await send(b.token, effort(whole.id, L, 1500, { watts: 700, wkg: 11 })), 200, (r) => r.efforts[0].doubt === 'puissance hors normes');
is('impossible', await send(b.token, effort(whole.id, L, 2000, { watts: 100, wkg: 1.5 })), 200, (r) => r.efforts[0].doubt === 'temps impossible avec cette puissance');
is('monte trop vite', await send(b.token, effort(whole.id, L, 700)), 200, (r) => r.efforts[0].doubt === 'montée trop rapide');
is('doutes cachés', await call('GET', `segments/${whole.id}/ranking`, undefined, a.token), 200, (r) => r.rows.length === 2 && r.doubts.length === 0);
const d = is('doutes au gérant', await call('GET', `segments/${whole.id}/ranking`, undefined, boss.token), 200, (r) => r.doubts.length === 3);
is('doute illisible', await call('GET', `efforts/${d.doubts[0].id}`, undefined, a.token), 404);
is('tracé trop court', await send(b.token, { ...effort(whole.id, L, 3000), trace: packInts([0, 5, 10]) }), 400);
is('tracé d’une autre longueur', await send(b.token, effort(whole.id, 2000, 3000)), 400);
is('en arrière', await send(b.token, { ...effort(whole.id, L, 20), trace: packInts([0, 100, 50, 70, L]) }), 400);
is('segment disparu', await send(b.token, effort('nope', 100, 100)), 200, (r) => r.efforts[0].gone);
for (const bad of [{ sec: NaN }, { sec: '30' }, { watts: -1 }, { mark: "x' OR 1" }, { day: 'hier' }, { step: 0 }, { wkg: 99 }]) is(`refus ${Object.keys(bad)}`, await send(b.token, { ...effort(whole.id, L, 3000), ...bad }), 400);
const e1 = effort(seg.id, 2000, 520);
await send(a.token, e1);
await send(a.token, e1);
is('même passage, une fois', await call('GET', `segments/${seg.id}/ranking`, undefined, a.token), 200, (r) => r.mine.length === 1);
const rk = await call('GET', `segments/${whole.id}/ranking`, undefined, b.token);
is('fantôme', await call('GET', `efforts/${rk.rows[0].id}`, undefined, b.token), 200, (r) => { const [step, t] = r.trace.split(' '); return +step === 5 && unpackInts(t).at(-1) > L - 40; });
is('fantômes du parcours', await call('GET', `routes/${sent.id}/ghosts`, undefined, b.token), 200, (r) => { const w = r.ghosts.filter((g) => g.segment === whole.id); return w.length === 2 && w.find((g) => g.name === 'Zoé').ms === 3e6 && w.find((g) => g.name === 'Max').ms === 33e5 && !r.ghosts.some((g) => g.id === d.doubts[0].id); });
is('fantômes sans compte', await call('GET', `routes/${sent.id}/ghosts`), 401);
is('altitude la plus haute', await call('GET', 'routes', undefined, b.token), 200, (r) => r.routes[0].maxEle === 1199 && r.routes[0].riders === 2 && r.routes[0].last > 0);
is('retirer celui d’un autre', await call('DELETE', `efforts/${rk.rows[0].id}`, undefined, b.token), 403);
for (let i = 0; i < 3; i++) await send(b.token, ...Array.from({ length: 20 }, (_, k) => effort(seg.id, 2000, 600 + k * 5 + i, { watts: 200 + k, wkg: 3 + k / 100 })));
is('les meilleurs restent', await call('GET', 'export', undefined, b.token), 200, (r) => { const n = r.efforts.filter((e) => e.segment === seg.id); return n.length <= 40 && Math.min(...n.map((e) => e.ms)) === 500000; });

// ---- reports, removal
is('signaler', await call('POST', `routes/${sent.id}/report`, { reason: 'Adresse visible' }, b.token), 200);
is('signalements cachés', await call('GET', 'reports', undefined, b.token), 403);
is('signalements', await call('GET', 'reports', undefined, boss.token), 200, (r) => r.reports.length === 1 && r.reports[0].by === 'Max');
is('export', await call('GET', 'export', undefined, a.token), 200, (r) => r.routes.length === 1 && r.efforts.length >= 2);
is('exclure sans droit', await call('DELETE', `members/${a.me.id}`, undefined, b.token), 403);
is('supprimer son compte', await call('DELETE', 'me', undefined, a.token), 200);
is('plus rien', await call('GET', 'me', undefined, a.token), 401);
is('ses parcours aussi', await call('GET', 'routes', undefined, b.token), 200, (r) => r.routes.length === 0);
is('signalement aussi', await call('GET', 'reports', undefined, boss.token), 200, (r) => r.reports.length === 0);
is('le reste de Max sur ses parcours aussi', await call('GET', 'export', undefined, b.token), 200, (r) => r.efforts.length === 0 && r.segments.length === 0);
is('le gérant part', await call('DELETE', 'me', undefined, boss.token), 200);
is('Max devient gérant', await call('GET', 'me', undefined, b.token), 200, (r) => r.me.role === 'owner');
is('pas de second début', await call('POST', 'join', { code: OWNER, name: 'Pirate' }), 403);
is('inconnu', await call('GET', 'nimporte', undefined, b.token), 404);
is('inconnu 2', await call('PUT', 'me', undefined, b.token), 404);

// ---- clans
const ONE = 'Un seul clan', people = {};
const inviter = await call('POST', 'invites', { uses: 20 }, b.token);
for (const n of ['Ana', 'Bob', 'Cid', 'Dan', 'Eve', 'Fay']) people[n] = await call('POST', 'join', { code: inviter.code, name: n });
const { Ana, Bob, Cid, Dan, Eve, Fay } = people;
is('entrée avec l’invitation', await call('GET', 'me', undefined, Ana.token), 200, (r) => r.clan.id === one.id && r.clan.size === 7 && r.me.rank === 'member' && !('asks' in r));
for (const p of [Ana, Bob, Cid, Dan, Eve]) is('partir', await call('POST', 'quit', {}, p.token), 200);
is('sans clan', await call('GET', 'me', undefined, Ana.token), 200, (r) => r.clan === null && r.me.rank === null);
is('partir deux fois', await call('POST', 'quit', {}, Ana.token), 409);
const wolf = { name: 'Les Loups', tag: 'LOUP', look, about: '', kind: 'ask' };
for (const bad of [{ name: 'ab' }, { tag: 'A' }, { tag: 'TROPLONG' }, { kind: 'secret' }, { look: null }, { look: { ...look, sign: 99 } }, { look: { ...look, a: 'red' } }, { name: 'les grimpeurs' }, { tag: 'Grim' }]) is(`clan refusé ${JSON.stringify(bad)}`, await call('POST', 'clans', { ...wolf, ...bad }, Ana.token), bad.name === 'les grimpeurs' || bad.tag === 'Grim' ? 409 : 400);
const two = is('deuxième clan', await call('POST', 'clans', wolf, Ana.token), 200).clan, open = is('clan ouvert', await call('POST', 'clans', { ...wolf, name: 'Ouvert 100%', tag: 'OUV', kind: 'public' }, Eve.token), 200).clan;
is(ONE, await call('POST', 'clans', { ...wolf, name: 'Encore', tag: 'ENC' }, Ana.token), 409);
is(ONE, await call('POST', `clans/${open.id}/join`, {}, Ana.token), 409);
is('liste sans les privés', await call('GET', 'clans', undefined, Bob.token), 200, (r) => r.clans.length === 2 && !JSON.stringify(r).includes('Grimpeurs'));
is('chercher', await call('GET', 'clans?q=loup', undefined, Bob.token), 200, (r) => r.clans.length === 1 && r.clans[0].id === two.id);
is('chercher %', await call('GET', 'clans?q=100%25', undefined, Bob.token), 200, (r) => r.clans.length === 1 && r.clans[0].id === open.id);
is('clan privé invisible', await call('GET', `clans/${one.id}`, undefined, Bob.token), 404);
is('clan privé fermé', await call('POST', `clans/${one.id}/join`, {}, Bob.token), 404);
is('fiche', await call('GET', `clans/${two.id}`, undefined, Bob.token), 200, (r) => r.members.length === 1 && r.members[0].rank === 'chief' && !r.clan.asked);
is('demander', await call('POST', `clans/${two.id}/join`, { words: 'Salut !' }, Bob.token), 200, (r) => r.asked && !r.joined);
is('demande vue', await call('GET', 'clans', undefined, Bob.token), 200, (r) => r.clans.find((c) => c.id === two.id).asked);
is('demander aussi', await call('POST', `clans/${two.id}/join`, {}, Cid.token), 200);
is('demander et renoncer', await call('POST', `clans/${two.id}/join`, {}, Dan.token), 200);
is('renoncer', await call('DELETE', `clans/${two.id}/join`, undefined, Dan.token), 200);
is('demandes au chef', await call('GET', 'asks', undefined, Ana.token), 200, (r) => r.asks.length === 2 && r.asks[0].words === 'Salut !');
is('compte des demandes', await call('GET', 'me', undefined, Ana.token), 200, (r) => r.asks === 2);
is('demandes d’un autre clan', await call('GET', 'asks', undefined, Eve.token), 200, (r) => r.asks.length === 0);
is('accepter pour un autre clan', await call('POST', `asks/${Bob.me.id}`, {}, Eve.token), 404);
is('accepter', await call('POST', `asks/${Bob.me.id}`, {}, Ana.token), 200);
is('Cid va ailleurs', await call('POST', `clans/${open.id}/join`, {}, Cid.token), 200, (r) => r.joined);
is('demande tombée', await call('POST', `asks/${Cid.me.id}`, {}, Ana.token), 404);
is('membre sans droit : demandes', await call('GET', 'asks', undefined, Bob.token), 403);
is('membre sans droit : inviter', await call('POST', 'invites', {}, Bob.token), 403);
is('membre sans droit : clan', await call('PATCH', `clans/${two.id}`, { about: 'x' }, Bob.token), 403);
is('membre sans droit : rôle', await call('PATCH', `members/${Ana.me.id}`, { rank: 'member' }, Bob.token), 403);
is('membre sans droit : dissoudre', await call('DELETE', `clans/${two.id}`, undefined, Bob.token), 403);
is('chef d’un autre clan', await call('PATCH', `clans/${two.id}`, { about: 'x' }, Eve.token), 403);
is('exclure d’un autre clan', await call('DELETE', `members/${Bob.me.id}`, undefined, Eve.token), 404);
is('adjoint', await call('PATCH', `members/${Bob.me.id}`, { rank: 'deputy' }, Ana.token), 200);
const inv2 = is('l’adjoint invite', await call('POST', 'invites', { uses: 2 }, Bob.token), 200);
is('l’adjoint ne change pas le clan', await call('PATCH', `clans/${two.id}`, { about: 'x' }, Bob.token), 403);
is('invitation avec un compte', await call('POST', 'codes', { code: inv2.code }, Dan.token), 200, (r) => r.clan.id === two.id);
is('l’adjoint n’exclut pas le chef', await call('DELETE', `members/${Ana.me.id}`, undefined, Bob.token), 403);
is('l’adjoint exclut', await call('DELETE', `members/${Dan.me.id}`, undefined, Bob.token), 200);
is('exclu : pas de nouvelle demande', await call('POST', `clans/${two.id}/join`, {}, Dan.token), 403);
is('exclu, puis invité', await call('POST', 'codes', { code: inv2.code }, Dan.token), 200);
is('changer le clan', await call('PATCH', `clans/${two.id}`, { kind: 'public', name: 'La Meute', about: 'Aouh' }, Ana.token), 200, (r) => r.clan.name === 'La Meute' && r.clan.tag === 'LOUP' && r.clan.size === 3);
for (let i = 0; i < 10; i++) await call('POST', 'codes', { code: `AAAABBBBEE${10 + i}` }, Fay.token);
is('déjà dans un clan', await call('POST', 'codes', { code: 'AAAABBBBEEEE' }, Fay.token), 409);
await call('POST', 'quit', {}, Fay.token);
for (let i = 0; i < 10; i++) is('code inventé', await call('POST', 'codes', { code: `AAAABBBBEE${10 + i}` }, Fay.token), 403);
is('codes inventés : arrêt', await call('POST', 'codes', { code: inv2.code }, Fay.token), 429);

// what each one sees: Ana, Bob, Dan in one clan; Eve, Cid in another; Fay in none
const put = async (who, to, name) => is(`partage ${name}`, await call('POST', 'routes', { name, points: packPoints(points), card, to }, who.token), 200);
const forClan = await put(Ana, 'clan', 'Secret du clan'), forAll = await put(Ana, 'all', 'Pour tous'), alone = await put(Ana, 'me', 'Pour moi');
is('sans clan : pas de partage au clan', await call('POST', 'routes', { name: 'xx', points: packPoints(points), card, to: 'clan' }, Fay.token), 409);
is('partage inconnu', await call('POST', 'routes', { name: 'xx', points: packPoints(points), card, to: 'eux' }, Ana.token), 400);
const names = async (who, q) => (await call('GET', `routes${q}`, undefined, who.token)).routes.map((r) => r.name).sort().join();
ok('Bob voit', (await names(Bob, '')) === 'Pour tous,Secret du clan');
ok('Eve voit', (await names(Eve, '')) === 'Pour tous');
ok('Fay voit', (await names(Fay, '')) === 'Pour tous');
ok('Ana voit', (await names(Ana, '')) === 'Pour moi,Pour tous,Secret du clan' && (await names(Ana, '?scope=mine')) === 'Pour moi,Pour tous,Secret du clan');
ok('clan', (await names(Bob, '?scope=group')) === 'Secret du clan' && (await names(Bob, '?scope=all')) === 'Pour tous');
ok('chercher un parcours', (await names(Bob, '?q=secret')) === 'Secret du clan' && (await names(Eve, '?q=secret')) === '' && (await names(Bob, '?scope=all&q=Ana')) === 'Pour tous');
is('index', await call('GET', 'index?since=0', undefined, Bob.token), 200, (r) => r.routes.length === 1 && r.routes[0][0] === forAll.id && r.routes[0][2] === 45 && r.routes[0].length === 6);
is('index à jour', await call('GET', `index?since=${Date.now() + 1000}`, undefined, Bob.token), 200, (r) => r.routes.length === 0);
for (const [m, w, bd] of [['GET', `routes/${forClan.id}`], ['GET', `routes/${forClan.id}/ghosts`], ['POST', `routes/${forClan.id}/report`, { reason: 'xxxx' }], ['POST', `routes/${forClan.id}/taken`, {}], ['POST', `routes/${forClan.id}/segments`, { name: 'xx', a: 0, b: 500 }], ['PATCH', `routes/${forClan.id}`, { name: 'xx' }], ['DELETE', `routes/${forClan.id}`], ['GET', `segments/${forClan.whole}/ranking`], ['DELETE', `segments/${forClan.whole}`]]) is(`autre clan : ${m} ${w.replace(/[0-9a-f]{16}/, '…')}`, await call(m, w, bd, Eve.token), 404);
is('pour moi seul', await call('GET', `routes/${alone.id}`, undefined, Bob.token), 404);
is('autre clan : passage', await send(Eve.token, effort(forClan.whole, L, 3000)), 200, (r) => r.efforts[0].gone);
is('segment sur un parcours pour tous', await call('POST', `routes/${forAll.id}/segments`, { name: 'Graffiti', a: 0, b: 500 }, Eve.token), 403);
is('segment du clan', await call('POST', `routes/${forClan.id}/segments`, { name: 'Le mur', a: 1000, b: 3000 }, Bob.token), 200);
for (const [who, sec] of [[Ana, 3000], [Bob, 3100], [Dan, 3200], [Eve, 2900], [Cid, 3300], [Fay, 3150]]) await send(who.token, effort(forAll.whole, L, sec, { watts: 200, wkg: 3.5 }), effort(forClan.whole, L, sec));
const table = async (who, seg, q = '') => (await call('GET', `segments/${seg}/ranking?by=time${q}`, undefined, who.token)).rows.map((x) => x.name).join();
ok('classement de tous', (await table(Bob, forAll.whole)) === 'Eve,Ana,Bob,Fay,Dan,Cid');
ok('classement du clan', (await table(Bob, forAll.whole, '&who=clan')) === 'Ana,Bob,Dan' && (await table(Cid, forAll.whole, '&who=clan')) === 'Eve,Cid' && (await table(Fay, forAll.whole, '&who=clan')) === 'Fay');
ok('classement d’un parcours du clan', (await table(Dan, forClan.whole)) === 'Ana,Bob,Dan');
is('sigles', await call('GET', `segments/${forAll.whole}/ranking`, undefined, Fay.token), 200, (r) => r.rows[0].tag === 'OUV' && r.rows[1].tag === 'LOUP' && r.rows[3].tag === null);
is('classés', await call('GET', 'routes', undefined, Bob.token), 200, (r) => r.routes.find((x) => x.id === forAll.id).riders === 6 && r.routes.find((x) => x.id === forClan.id).riders === 3);
is('fantômes', await call('GET', `routes/${forAll.id}/ghosts`, undefined, Cid.token), 200, (r) => r.ghosts.length === 6 && new Set(r.ghosts.map((g) => g.id)).size === 6);
const eve = (await call('GET', `segments/${forAll.whole}/ranking`, undefined, Eve.token)).rows[0];
is('ses temps pour tous, retirés', await call('DELETE', 'efforts?of=all', undefined, Fay.token), 200);
ok('Fay n’y est plus', !(await table(Bob, forAll.whole)).includes('Fay'));
await send(Fay.token, effort(forAll.whole, L, 3150, { watts: 200, wkg: 3.5 }));
is('chef d’ailleurs : retirer un temps', await call('DELETE', `efforts/${eve.id}`, undefined, Ana.token), 403);
is('retirer le sien', await call('DELETE', `efforts/${eve.id}`, undefined, Eve.token), 200);
ok('classement refait', (await table(Bob, forAll.whole)) === 'Ana,Bob,Fay,Dan,Cid');
is('classés refaits', await call('GET', 'routes?scope=all', undefined, Bob.token), 200, (r) => r.routes[0].riders === 5);
is('rendre public ou non', await call('PATCH', `routes/${forAll.id}`, { to: 'clan' }, Bob.token), 403);
is('ne plus partager à tous', await call('PATCH', `routes/${forAll.id}`, { to: 'clan' }, Ana.token), 200);
is('caché aux autres', await call('GET', `routes/${forAll.id}`, undefined, Eve.token), 404);
is('de nouveau pour tous', await call('PATCH', `routes/${forAll.id}`, { to: 'all' }, Ana.token), 200);
is('signaler au clan', await call('POST', `routes/${forClan.id}/report`, { reason: 'Adresse visible' }, Dan.token), 200);
is('signalement au clan', await call('GET', 'reports', undefined, Bob.token), 200, (r) => r.reports.length === 1);
is('signalement ailleurs', await call('GET', 'reports', undefined, Eve.token), 200, (r) => r.reports.length === 0);
is('le serveur le voit', await call('GET', 'reports', undefined, b.token), 200, (r) => r.reports.length === 1);
is('et l’ouvre', await call('GET', `routes/${forClan.id}`, undefined, b.token), 200);
is('classer sans suite ailleurs', await call('DELETE', `reports/${(await call('GET', 'reports', undefined, b.token)).reports[0].id}`, undefined, Eve.token), 200);
is('rien changé', await call('GET', 'reports', undefined, b.token), 200, (r) => r.reports.length === 1);

// leaving: the records stay, and count again on coming back
is('Dan part', await call('POST', 'quit', {}, Dan.token), 200);
ok('hors du classement du clan', (await table(Bob, forClan.whole)) === 'Ana,Bob');
is('Dan ne voit plus', await call('GET', `routes/${forClan.id}`, undefined, Dan.token), 404);
is('Dan revient', await call('POST', `clans/${two.id}/join`, {}, Dan.token), 200);
ok('ses records aussi', (await table(Bob, forClan.whole)) === 'Ana,Bob,Dan');
is('le chef part avec ses parcours', await call('POST', 'quit', { routes: true }, Ana.token), 200);
is('l’adjoint devient chef', await call('GET', `clans/${two.id}`, undefined, Fay.token), 200, (r) => r.clan.size === 2 && r.members[0].name === 'Bob' && r.members[0].rank === 'chief' && r.members[1].name === 'Dan');
ok('parcours partis', (await names(Bob, '')) === 'Pour tous' && (await names(Ana, '')) === 'Pour moi,Pour tous,Secret du clan');
is('passer la main', await call('PATCH', `members/${Dan.me.id}`, { rank: 'chief' }, Bob.token), 200);
is('un seul chef', await call('GET', 'members', undefined, Bob.token), 200, (r) => r.members.map((m) => `${m.name} ${m.rank}`).join() === 'Dan chief,Bob deputy');
is('dissoudre', await call('DELETE', `clans/${two.id}`, undefined, Dan.token), 200);
is('plus de clan', await call('GET', `clans/${two.id}`, undefined, Bob.token), 404);
is('Bob sans clan', await call('GET', 'me', undefined, Bob.token), 200, (r) => r.clan === null);
is('nom de nouveau libre', await call('POST', 'clans', { ...wolf, name: 'La Meute' }, Bob.token), 200);
is('dernier parti', await call('POST', 'quit', {}, Bob.token), 200);
is('clan vide effacé', await call('GET', 'clans', undefined, Bob.token), 200, (r) => r.clans.length === 1);
is('compte du chef effacé', await call('DELETE', 'me', undefined, Eve.token), 200);
is('Cid devient chef', await call('GET', 'me', undefined, Cid.token), 200, (r) => r.me.rank === 'chief' && r.clan.size === 1);
is('export', await call('GET', 'export', undefined, Cid.token), 200, (r) => r.clan.id === open.id && r.efforts.length === 1);

// ---- open to everybody
const front = async () => (await fetch(`${base}/`)).text(), { createHash } = await import('node:crypto');
let chiefOf = null;
for (const x of everyone()) if (!chiefOf && (await call('GET', 'admin', undefined, x)).status === 200) chiefOf = x;
ok('gérant trouvé', !!chiefOf);
const solve = ({ seed, bits }) => {
  for (let n = 0; ; n++) {
    const h = createHash('sha256').update(`${seed}:${n.toString(36)}`).digest();
    if (h.readUInt32BE(0) >>> (32 - bits) === 0) return n.toString(36);
  }
};
is('fermé au début', await call('GET', 'open'), 200, (r) => !r.open && r.legal === null && r.parts === null && !r.task);
ok('page sans texte', (await front()).includes('"name"'));
is('ouvrir sans contact', await call('PATCH', 'admin', { open: true }, chiefOf), 400);
is('contact faux', await call('PATCH', 'admin', { contact: 'moi' }, chiefOf), 400);
is('régler', await call('PATCH', 'admin', { who: 'Essai <i>', contact: 'contact@exemple.fr' }, chiefOf), 200);
is('textes, pas encore ouvert', await call('GET', 'open'), 200, (r) => !r.open && r.parts.length === 3 && !r.task);
is('inscription refusée', await call('POST', 'join', { name: 'Libre', agreed: '2026-12-26' }), 403);
is('ouvrir', await call('PATCH', 'admin', { open: true }, chiefOf), 200);
ok('page des règles', (await front()).includes('Essai &lt;i&gt;'));
const free = async (name, more = {}) => {
  const o = await call('GET', 'open');
  return call('POST', 'join', { name, agreed: o.legal, seed: o.task.seed, nonce: solve(o.task), rescue: true, ...more });
};
is('sans accepter', await free('Libre', { agreed: null }), 400);
is('sans calcul', await free('Libre', { nonce: 'a' }), 400);
is('graine inventée', await free('Libre', { seed: 'abcdefgh.0123456789abcdef.00.0123456789abcdef0123456789abcdef' }), 400);
is('nom réservé', await free('Admin Bob'), 400);
is('nom grossier', await free('gros connard'), 400);
is('lien dans le nom', await free('www.pub.fr'), 400);
const task = (await call('GET', 'open')), nonce = solve(task.task), once = { agreed: task.legal, seed: task.task.seed, nonce, rescue: true };
const L1 = is('compte libre', await call('POST', 'join', { ...once, name: 'Libre' }), 200, (r) => /^([A-Z2-9]{4}-){4}[A-Z2-9]{4}$/.test(r.rescue) && r.me.role === 'member');
is('même calcul deux fois', await call('POST', 'join', { ...once, name: 'Encore' }), 400);
is('un autre ordinateur avec le code de secours', await call('POST', 'enter', { code: L1.rescue.toLowerCase() }), 200, (r) => r.me.id === L1.me.id);
const again = is('nouveau code de secours', await call('POST', 'rescue', {}, L1.token), 200);
is('l’ancien ne sert plus', await call('POST', 'enter', { code: L1.rescue }), 403);
is('le nouveau sert', await call('POST', 'enter', { code: again.code }), 200);
is('me', await call('GET', 'me', undefined, L1.token), 200, (r) => r.me.saved === 1 && r.notes.length === 0);
const L2 = is('compte libre 2', await free('Autre libre'), 200);
is('nom de clan réservé', await call('POST', 'clans', { name: 'CycloSim officiel', tag: 'CYC', look, about: '', kind: 'public' }, L2.token), 400);
const cl = is('clan libre', await call('POST', 'clans', { name: 'Clan libre', tag: 'LIBR', look, about: 'ok', kind: 'public' }, L2.token), 200).clan;
is('signaler un clan', await call('POST', `clans/${cl.id}/report`, { reason: 'Nom douteux' }, L1.token), 200);
is('signaler une personne', await call('POST', `riders/${L2.me.id}/report`, { reason: 'Nom douteux' }, L1.token), 200);
const rep = is('signalements', await call('GET', 'reports', undefined, chiefOf), 200, (r) => r.reports.some((x) => x.kind === 'clan' && x.routeName === 'Clan libre') && r.reports.some((x) => x.kind === 'rider' && x.routeName === 'Autre libre')).reports;
is('le chef d’un clan ne voit pas ceux-là', await call('GET', 'reports', undefined, L2.token), 200, (r) => r.reports.length === 0);
is('garder', await call('DELETE', `reports/${rep.find((x) => x.kind === 'clan' && x.routeName === 'Clan libre').id}`, undefined, chiefOf), 200);
is('la personne le sait', await call('GET', 'me', undefined, L1.token), 200, (r) => /Rien n’a été retiré/.test(r.notes[0].words));
is('lu', await call('DELETE', 'notes', undefined, L1.token), 200);
is('plus rien', await call('GET', 'me', undefined, L1.token), 200, (r) => r.notes.length === 0);
for (const [m, w, x] of [['GET', 'admin'], ['PATCH', 'admin', { open: false }], ['GET', 'riders'], ['PATCH', `riders/${L1.me.id}`, { off: true, why: 'non mais' }], ['DELETE', `riders/${L1.me.id}`], ['POST', `riders/${L1.me.id}/neutral`, { why: 'abc' }], ['POST', `clans/${cl.id}/neutral`, { why: 'abc' }], ['DELETE', `clans/${cl.id}`]]) is(`réservé ${m} ${w}`, await call(m, w, x, L1.token), 403);
is('nom remplacé', await call('POST', `riders/${L2.me.id}/neutral`, { why: 'nom trompeur.' }, chiefOf), 200, (r) => /^Cycliste [0-9a-f]{6}$/.test(r.name));
is('clan renommé', await call('POST', `clans/${cl.id}/neutral`, { why: 'nom trompeur.' }, chiefOf), 200);
is('messages', await call('GET', 'me', undefined, L2.token), 200, (r) => r.notes.length === 2 && /^Clan /.test(r.clan.name));
// (a route with a record, then the account is suspended and given back)
const line = Array.from({ length: 200 }, (_, i) => [46 + i * 1e-4, 6, 300]), R2 = is('parcours libre', await call('POST', 'routes', { name: 'Plat libre', points: packPoints(line), card: { ascent: 0, closed: false, prof: null, trk: null }, to: 'all' }, L2.token), 200);
const long = (await call('GET', `routes/${R2.id}`, undefined, L2.token)).segments[0].b, tr = packInts(Array.from({ length: 41 }, (_, i) => Math.round((long * i) / 40)));
is('record libre', await call('POST', 'efforts', { efforts: [{ segment: R2.whole, mark: 'aaaaaaaaaaaaaaaa', sec: 200, day: '2026-12-20', step: 5, trace: tr }] }, L2.token), 200, (r) => !r.efforts[0].error);
const rows = async () => (await call('GET', `segments/${R2.whole}/ranking`, undefined, L1.token));
is('au classement', await rows(), 200, (r) => r.rows.length === 1);
is('suspendre sans raison', await call('PATCH', `riders/${L2.me.id}`, { off: true }, chiefOf), 400);
is('suspendre', await call('PATCH', `riders/${L2.me.id}`, { off: true, why: 'essai' }, chiefOf), 200);
is('suspendu', await call('GET', 'routes', undefined, L2.token), 403, (r) => /suspendu : essai/.test(r.error));
is('il voit pourquoi', await call('GET', 'me', undefined, L2.token), 200, (r) => r.me.off === 'essai' && r.clan === null);
is('ses données restent à lui', await call('GET', 'export', undefined, L2.token), 200, (r) => r.efforts.length === 1);
is('parcours caché', await rows(), 404);
is('rendre', await call('PATCH', `riders/${L2.me.id}`, { off: false }, chiefOf), 200);
is('partagé de nouveau', await call('PATCH', `routes/${R2.id}`, { to: 'all' }, L2.token), 200);
is('record retrouvé', await rows(), 200, (r) => r.rows.length === 1);
is('retirer son parcours', await call('DELETE', `routes/${R2.id}?why=${encodeURIComponent('passe chez quelqu’un')}`, undefined, chiefOf), 200);
is('raison dite', await call('GET', 'me', undefined, L2.token), 200, (r) => r.notes.some((n) => /Plat libre.*passe chez quelqu’un/.test(n.words)));
is('chercher', await call('GET', 'riders?q=libre', undefined, chiefOf), 200, (r) => r.riders.length === 1 && r.riders[0].id === L1.me.id);
is('soi-même : non', await call('DELETE', `riders/${(await call('GET', 'me', undefined, chiefOf)).me.id}`, undefined, chiefOf), 404);
is('supprimer un compte', await call('DELETE', `riders/${L2.me.id}`, undefined, chiefOf), 200);
is('parti', await call('GET', 'me', undefined, L2.token), 401);
for (let i = 0; i < 3; i++) is(`encore un ${i}`, await free(`Nombre ${i}`), 200);
is('trop de comptes d’un même endroit', await free('Nombre 9'), 429);
is('compter', await call('GET', 'admin', undefined, chiefOf), 200, (r) => r.open && r.today === 5 && r.contact === 'contact@exemple.fr');
is('refermer', await call('PATCH', 'admin', { open: false }, chiefOf), 200);
is('refermé', await free('Tard', { seed: 'x', nonce: 'x' }).catch(() => ({ status: 403 })), 403);

// ---- the season of the clans
{
  const month = new Date().toISOString().slice(0, 7), day = `${month}-01`, S = [];
  const boss2 = chiefOf, inv2 = async () => { // (three more accounts, by invitation: from the chief's clan, then out of it)
    const me = (await call('GET', 'me', undefined, boss2)).me;
    if (me.clan) await call('POST', 'quit', {}, boss2);
    return (await call('POST', 'invites', { uses: 4 }, boss2)).code;
  };
  const code = await inv2();
  for (const [i, kind] of ['public', 'ask', 'private'].entries()) {
    const u = await call('POST', 'join', { code, name: `Saison ${i}` });
    u.clan = is(`clan de saison ${i}`, await call('POST', 'clans', { name: `Saison ${i} clan`, tag: `SA${i}`, look, about: '', kind }, u.token), 200).clan;
    S.push(u);
  }
  const R = await call('POST', 'routes', { name: 'Route de saison', points: packPoints(Array.from({ length: 200 }, (_, i) => [45 + i * 1e-4, 5, 300])), card: { ascent: 0, closed: false, prof: null, trk: null }, to: 'all' }, S[0].token), long = (await call('GET', `routes/${R.id}`, undefined, S[0].token)).segments[0].b;
  let n = 0;
  const go = async (u, sec, d = day) => {
    const r = await call('POST', 'efforts', { efforts: [{ segment: R.whole, mark: `${(++n).toString(16).padStart(16, 'c')}`, sec, day: d, step: 5, trace: packInts(Array.from({ length: sec / 5 + 1 }, (_, i) => Math.round((long * i * 5) / sec))) }] }, u.token);
    ok('envoi de saison', r.status === 200 && r.efforts[0].doubt === null, JSON.stringify(r));
  };
  const held = async () => (await call('GET', `routes/${R.id}`, undefined, S[0].token)).held[R.whole];
  await go(S[0], 200);
  ok('tenu', (await held()).tag === 'SA0');
  await go(S[1], 180);
  await go(S[2], 150); // (a private clan: out of the ranking)
  await go(S[1], 100, '2025-01-05'); // (another month)
  ok('pris par un autre clan', (await held()).tag === 'SA1' && (await held()).ms === 180000);
  const s = is('saison', await call('GET', 'season', undefined, S[0].token), 200, (r) => r.month === month && r.rows.length === 2 && r.rows[0].tag === 'SA1' && r.rows[0].points === 5 && r.rows[0].held === 1 && r.rows[1].points === 3 && r.mine.place === 2 && r.segments.length === 1 && r.segments[0].place === 2 && r.segments[0].clans === 2);
  is('clan privé hors classement', await call('GET', 'season', undefined, S[2].token), 200, (r) => r.mine === null && r.rows.length === 2);
  is('mois passé', await call('GET', 'season?month=2020-01', undefined, S[0].token), 200, (r) => r.rows.length === 0 && r.month === '2020-01');
  await go(S[0], 170);
  ok('repris', (await held()).tag === 'SA0');
  const best = (await call('GET', 'export', undefined, S[0].token)).efforts.find((e) => e.ms === 170000);
  is('temps retiré', await call('DELETE', `efforts/${best.id}`, undefined, S[0].token), 200);
  ok('le précédent revient', (await held()).tag === 'SA1');
  is('tout retirer', await call('DELETE', 'efforts', undefined, S[1].token), 200);
  ok('au clan qui reste', (await held()).tag === 'SA0' && (await held()).ms === 200000);
  is('suspendu de la saison', await call('PATCH', `riders/${S[0].me.id}`, { off: true, why: 'essai' }, boss2), 200);
  for (const u of S.slice(1)) is('compte de saison effacé', await call('DELETE', 'me', undefined, u.token), 200);
  ok('saison lue', s.status === 200);
}

// ---- riding together
{
  const boss2 = chiefOf, code = (await call('POST', 'clans', { name: 'Clan des sorties', tag: 'SORT', look, about: '', kind: 'private' }, boss2), (await call('POST', 'invites', { uses: 3 }, boss2)).code);
  const A = await call('POST', 'join', { code, name: 'Sortie A' }), B = await call('POST', 'join', { code, name: 'Sortie B' }), C = await call('POST', 'join', { code, name: 'Sortie C' });
  await call('POST', 'quit', {}, C.token);
  const pts = packPoints(Array.from({ length: 50 }, (_, i) => [46 + i * 1e-3, 5, 300])), card = { ascent: 0, closed: false, prof: null, trk: null };
  const R = await call('POST', 'routes', { name: 'Route du clan', points: pts, card, to: 'clan' }, A.token), now = Date.now();
  is('sortie pour tous sur un parcours du clan', await call('POST', 'meets', { route: R.id, laps: 1, at: now + 6e4, to: 'all' }, A.token), 400);
  is('sortie dans le passé', await call('POST', 'meets', { route: R.id, laps: 1, at: now - 36e5, to: 'clan' }, A.token), 400);
  is('sortie sans clan', await call('POST', 'meets', { route: R.id, laps: 1, at: now, to: 'clan' }, C.token), 404);
  const M = is('sortie', await call('POST', 'meets', { route: R.id, laps: 2, at: now + 6e4, to: 'clan' }, A.token), 200), F = is('sortie de demain', await call('POST', 'meets', { route: R.id, laps: 1, at: now + 864e5, to: 'clan' }, A.token), 200);
  is('vue du clan', await call('GET', 'meets', undefined, B.token), 200, (r) => r.meets.length === 2 && r.meets[0].id === M.id && r.meets[0].laps === 2 && r.meets[0].coming === 1 && !r.meets[0].mine && r.meets[0].name === 'Route du clan' && r.meets[0].distance > 5000 && r.meets[0].who[0].name === 'Sortie A');
  is('pas vue des autres', await call('GET', 'meets', undefined, C.token), 200, (r) => r.meets.length === 0);
  is('je viens', await call('POST', `meets/${M.id}/come`, {}, B.token), 200);
  is('je viens, compté', await call('GET', 'meets', undefined, B.token), 200, (r) => r.meets[0].coming === 2 && r.meets[0].mine === 1);
  is('je ne viens plus', await call('DELETE', `meets/${M.id}/come`, undefined, B.token), 200);
  is('trop tôt', await call('POST', `meets/${F.id}/enter`, {}, B.token), 400);
  is('entrer sans y être invité', await call('POST', `meets/${M.id}/enter`, {}, C.token), 404);
  is('annuler celle d’un autre', await call('DELETE', `meets/${F.id}`, undefined, B.token), 403);
  const door = base.replace(/^http/, 'ws'), wait = (f, ms = 3000) => new Promise((done) => { const end = Date.now() + ms, look = () => { const v = f(); v || Date.now() > end ? done(v) : setTimeout(look, 15); }; look(); });
  const go = async (u, ticket) => {
    ticket ||= (await call('POST', `meets/${M.id}/enter`, {}, u.token)).ticket;
    const s = { got: [], closed: 0, ticket, ws: new WebSocket(`${door}/v1/meets/${M.id}/live?ticket=${ticket}`) };
    s.ws.onmessage = (e) => s.got.push(JSON.parse(e.data));
    s.ws.onclose = (e) => (s.closed = e.code);
    s.ws.onerror = () => (s.closed ||= 1);
    s.put = (p, more) => s.ws.send(JSON.stringify({ p, ...more }));
    await wait(() => s.got.length || s.closed);
    return s;
  };
  const a = await go(A), b = await go(B);
  ok('entrée', a.got[0].you === 0 && a.got[0].who.length === 1 && b.got[0].you === 1 && b.got[0].who.length === 2 && b.got[0].who[0][1] === 'Sortie A' && b.got[0].who[0][3] === null, JSON.stringify(b.got[0]));
  ok('l’autre est annoncé', await wait(() => a.got.some((m) => m.in && m.in[0] === 1 && m.in[1] === 'Sortie B')));
  ok('un billet ne sert qu’une fois', (await go(B, b.ticket)).closed > 0);
  a.put([120.5, 8.2, 88, 1]);
  ok('la place arrive', await wait(() => b.got.some((m) => m.all && m.now && !m.who && m.all.some((x) => x[0] === 0 && x[1] === 120.5 && x[2] === 8.2 && x[3] === 88 && x[4] === 1 && Math.abs(x[5] - m.now) < 50))), JSON.stringify(b.got));
  b.ws.send(JSON.stringify({ c: 12345 }));
  ok('l’heure', await wait(() => b.got.find((m) => m.c === 12345 && Math.abs(m.now - Date.now()) < 2000)));
  await new Promise((r) => setTimeout(r, 350));
  b.put([9000, 0, 0, 3], { sec: 754.2 });
  ok('l’arrivée passe tout de suite', await wait(() => a.got.some((m) => m.all && m.all.some((x) => x[0] === 1 && x[4] === 3 && x[7] === 754.2)), 600));
  const again = await go(B);
  ok('la même personne : l’ancienne connexion s’en va, sa place reste', again.got[0].you === 1 && (await wait(() => b.closed)) === 4001 && !a.got.some((m) => 'out' in m));
  again.ws.send('n’importe quoi');
  ok('message illisible : dehors', (await wait(() => again.closed)) === 4002);
  ok('le départ est annoncé', await wait(() => a.got.some((m) => m.out === 1)));
  a.put([1, 500, 0, 1]);
  ok('vitesse impossible : dehors', (await wait(() => a.closed)) === 4002);
  is('annuler', await call('DELETE', `meets/${M.id}`, undefined, A.token), 200);
  is('parcours retiré', await call('DELETE', `routes/${R.id}`, undefined, A.token), 200);
  is('plus de sortie', await call('GET', 'meets', undefined, A.token), 200, (r) => r.meets.length === 0);
  for (const u of [A, B, C]) is('compte des sorties effacé', await call('DELETE', 'me', undefined, u.token), 200);
}

// ---- watching a member of the clan who rides
{
  const code = (await call('POST', 'invites', { uses: 4 }, chiefOf)).code;
  const [A, B, C, D] = [await call('POST', 'join', { code, name: 'Direct A' }), await call('POST', 'join', { code, name: 'Direct B' }), await call('POST', 'join', { code, name: 'Direct C' }), await call('POST', 'join', { code, name: 'Direct D' })];
  for (const u of [A, B, C, D]) if ((await call('GET', 'me', undefined, u.token)).me.clan) await call('POST', 'quit', {}, u.token);
  const pts = packPoints(Array.from({ length: 50 }, (_, i) => [46 + i * 1e-3, 5, 300])), ride = { name: 'Boucle du soir', points: pts, look: { jersey: '#123456', bike: 'aero', 'mal formé': 1, long: 'x'.repeat(80), list: [1] } };
  is('en direct sans clan', await call('POST', 'live', ride, A.token), 409);
  const { clan: K } = await call('POST', 'clans', { name: 'Les Regardés', tag: 'REG', look, about: '', kind: 'public' }, A.token);
  is('B entre', await call('POST', `clans/${K.id}/join`, {}, B.token), 200);
  is('D entre', await call('POST', `clans/${K.id}/join`, {}, D.token), 200);
  is('parcours illisible', await call('POST', 'live', { ...ride, points: 'x' }, A.token), 400);
  is('personne ne roule', await call('GET', 'members', undefined, B.token), 200, (r) => r.members.length === 3 && r.members.every((m) => m.live === null));
  is('regarder qui ne roule pas', await call('POST', `live/${A.me.id}/enter`, {}, B.token), 404);
  const before = (await call('GET', 'inbox', undefined, B.token)).now;
  await new Promise((r) => setTimeout(r, 5));
  is('A roule en direct', await call('POST', 'live', ride, A.token), 200, (r) => r.id === A.me.id);
  is('vu dans les membres', await call('GET', 'members', undefined, B.token), 200, (r) => r.members.filter((m) => m.live).length === 1 && r.members.find((m) => m.id === A.me.id).live.route === 'Boucle du soir');
  is('annoncé', await call('GET', `inbox?since=${before}`, undefined, B.token), 200, (r) => r.riding.length === 1 && r.riding[0].name === 'Direct A' && !(r.last || []).some((x) => x.kind === 'riding'));
  is('pas annoncé à soi', await call('GET', `inbox?since=${before}`, undefined, A.token), 200, (r) => r.riding.length === 0);
  is('annoncé une fois', await call('GET', `inbox?since=${Date.now()}`, undefined, B.token), 200, (r) => r.riding.length === 0);
  is('regarder sans être du clan', await call('POST', `live/${A.me.id}/enter`, {}, C.token), 404);
  is('dire pour un autre qu’il roule', await call('POST', `live/${A.me.id}/still`, {}, B.token), 403);
  is('toujours là', await call('POST', `live/${A.me.id}/still`, {}, A.token), 200, (r) => r.on);
  is('pas là', await call('POST', `live/${B.me.id}/still`, {}, B.token), 200, (r) => !r.on);
  const door = base.replace(/^http/, 'ws'), wait = (f, ms = 3000) => new Promise((done) => { const end = Date.now() + ms, look = () => { const v = f(); v || Date.now() > end ? done(v) : setTimeout(look, 15); }; look(); });
  const go = async (u, ticket, who = A.me.id) => {
    const t = ticket ? { ticket } : await call('POST', `live/${A.me.id}/enter`, {}, u.token), s = { got: [], closed: 0, t, ws: new WebSocket(`${door}/v1/live/${who}/live?ticket=${t.ticket}`) };
    s.ws.onmessage = (e) => s.got.push(JSON.parse(e.data));
    s.ws.onclose = (e) => (s.closed = e.code);
    s.ws.onerror = () => (s.closed ||= 1);
    s.say = (m) => s.ws.send(JSON.stringify(m));
    await wait(() => s.got.length || s.closed);
    return s;
  };
  const early = await go(B);
  ok('avant la personne qui roule', early.got[0].you === 1 && early.got[0].on === 0 && early.got[0].at === null, JSON.stringify(early.got));
  ok('ce que reçoit qui regarde', early.t.points === pts && early.t.route === 'Boucle du soir' && early.t.name === 'Direct A' && early.t.look.jersey === '#123456' && early.t.look.bike === 'aero' && Object.keys(early.t.look).length === 2, JSON.stringify(early.t.look));
  const a = await go(A);
  ok('celui qui roule ne reçoit pas son parcours', !('points' in a.t));
  ok('il arrive', await wait(() => early.got.some((m) => m.on === 1)));
  ok('il sait qui regarde', await wait(() => a.got.some((m) => m.eyes && m.eyes.length === 1 && m.eyes[0][0] === 'Direct B')));
  ok('un billet ne sert qu’une fois', (await go(B, early.t.ticket)).closed > 0);
  a.say({ p: [1200.5, 9.1, 88, 1, 245, null], m: 1300, sec: 300 });
  ok('la place arrive', await wait(() => early.got.some((m) => m.at && m.now && m.at[0] === 1200.5 && m.at[4] === 245 && m.at[5] === null && m.at[6] === 1300 && m.at[8] === 0)), JSON.stringify(early.got.at(-1)));
  const d = await go(D);
  ok('qui arrive après sait où il en est', d.got[0].on === 1 && d.got[0].at[0] === 1200.5);
  ok('deux personnes regardent', await wait(() => a.got.some((m) => m.eyes && m.eyes.length === 2) && early.got.some((m) => m.eyes && m.eyes.length === 2)));
  d.say({ e: 3 });
  ok('l’emoji arrive à qui roule et aux autres', (await wait(() => a.got.some((m) => m.e && m.e[0] === 'Direct D' && m.e[2] === 3) && early.got.some((m) => m.e))) && !d.got.some((m) => m.e));
  for (let i = 0; i < 20; i++) d.say({ e: 1 });
  await new Promise((r) => setTimeout(r, 400));
  const many = a.got.filter((m) => m.e && m.e[2] === 1).length;
  ok('pas de déluge d’emojis', many >= 3 && many <= 6 && !d.closed, `${many}`);
  d.say({ c: 77 });
  ok('l’heure', await wait(() => d.got.find((m) => m.c === 77 && Math.abs(m.now - Date.now()) < 2000)));
  d.say({ p: [1, 1, 1, 1, 1, null], m: 1, sec: 1 });
  ok('qui regarde ne dit pas où est l’autre', (await wait(() => d.closed)) === 4002 && early.got.filter((m) => m.at).length === 1);
  ok('il s’en va', await wait(() => a.got.at(-1).eyes && a.got.at(-1).eyes.length === 1));
  const a2 = await go(A);
  ok('retour de qui roule', (await wait(() => a.closed)) === 4001 && !early.got.slice(1).some((m) => m.on === 0));
  a2.say({ p: [2000, 9, 88, 1, null, 140], m: 2100, sec: 400, h: 2 });
  ok('il continue', await wait(() => early.got.some((m) => m.at && m.at[0] === 2000 && m.at[4] === null && m.at[5] === 140 && m.at[8] === 2)));
  is('B est bloqué', await call('POST', `blocks/${B.me.id}`, {}, A.token), 200);
  is('bloqué : ne voit plus', await call('GET', 'members', undefined, B.token), 200, (r) => r.members.every((m) => !m.live));
  is('bloqué : n’entre plus', await call('POST', `live/${A.me.id}/enter`, {}, B.token), 404);
  is('débloqué', await call('DELETE', `blocks/${B.me.id}`, undefined, A.token), 200);
  a2.say({ bye: 1 });
  ok('la fin est dite', await wait(() => early.got.some((m) => m.end)));
  is('fini', await call('DELETE', 'live', undefined, A.token), 200);
  a2.ws.close();
  ok('il est parti', await wait(() => early.got.some((m) => m.on === 0)));
  is('plus personne ne roule', await call('GET', 'members', undefined, B.token), 200, (r) => r.members.every((m) => m.live === null));
  is('le parcours est effacé', await call('GET', 'export', undefined, A.token), 200, (r) => r.live === null);
  await call('POST', 'live', ride, B.token);
  is('gardé pour soi', await call('GET', 'export', undefined, B.token), 200, (r) => r.live.points === pts);
  is('B quitte le clan', await call('POST', 'quit', {}, B.token), 200);
  is('et n’y est plus vu', await call('POST', `live/${B.me.id}/enter`, {}, A.token), 404);
  for (const u of [A, B, C, D]) is('compte des directs effacé', await call('DELETE', 'me', undefined, u.token), 200);
}

// ---- messages and news of a clan
{
  const code = (await call('POST', 'invites', { uses: 5 }, chiefOf)).code;
  const A = await call('POST', 'join', { code, name: 'Parole A' }), B = await call('POST', 'join', { code, name: 'Parole B' }), C = await call('POST', 'join', { code, name: 'Parole C' }), D = await call('POST', 'join', { code, name: 'Parole D' });
  const pause = () => new Promise((r) => setTimeout(r, 5)), box = (u, since = 0) => call('GET', `inbox${since ? `?since=${since}` : ''}`, undefined, u.token);
  for (const u of [A, B, C, D]) if ((await call('GET', 'me', undefined, u.token)).me.clan) await call('POST', 'quit', {}, u.token);
  const K = await call('POST', 'clans', { name: 'Les Bavards', tag: 'BLA', look, about: '', kind: 'ask' }, A.token);
  is('rien au début', await box(A), 200, (r) => r.talks + r.chat + r.news + r.asks + r.notes === 0 && r.every === 60);
  await call('POST', `clans/${K.clan.id}/join`, { words: 'Coucou' }, B.token);
  is('demande comptée', await box(A, 1), 200, (r) => r.asks === 1 && r.last.length === 1 && r.last[0].kind === 'ask' && r.last[0].name === 'Parole B');
  is('écrire sans clan commun', await call('POST', `talks/${B.me.id}`, { words: 'Salut' }, A.token), 403);
  is('discussion sans clan', await call('GET', 'chat', undefined, B.token), 409);
  await call('POST', `asks/${B.me.id}`, {}, A.token);
  is('accepté : prévenu', await box(B, 1), 200, (r) => r.notes === 1 && /acceptée/.test(r.last.find((x) => x.kind === 'note').words) && r.news === 0);
  is('arrivée comptée pour les autres', await box(A, 1), 200, (r) => r.news === 1 && r.asks === 0 && r.last.some((x) => x.kind === 'news' && x.what === 'in' && x.name === 'Parole B'));
  await call('POST', `clans/${K.clan.id}/join`, { words: '' }, C.token);
  await call('DELETE', `asks/${C.me.id}`, undefined, A.token);
  is('refusé : prévenu', await box(C), 200, (r) => r.notes === 1);
  // private
  const m1 = is('message privé', await call('POST', `talks/${B.me.id}`, { words: '  On roule   demain ? ' }, A.token), 200, (r) => r.words === 'On roule demain ?');
  await pause();
  is('compté', await box(B, 1), 200, (r) => r.talks === 1 && r.last.some((x) => x.kind === 'talk' && x.words === 'On roule demain ?' && x.name === 'Parole A' && x.member === A.me.id));
  is('déjà annoncé', await box(B, m1.created), 200, (r) => r.talks === 1 && !r.last.some((x) => x.kind === 'talk'));
  is('pas pour moi', await box(A), 200, (r) => r.talks === 0);
  is('liste', await call('GET', 'talks', undefined, B.token), 200, (r) => r.talks.length === 1 && r.talks[0].n === 1 && r.talks[0].id === A.me.id && !r.talks[0].mine && r.talks[0].tag === 'BLA' && !('room' in r.talks[0]));
  is('lire', await call('GET', `talks/${A.me.id}`, undefined, B.token), 200, (r) => r.messages.length === 1 && r.why === null && r.who.name === 'Parole A');
  is('lu', await box(B), 200, (r) => r.talks === 0);
  is('réponse', await call('POST', `talks/${A.me.id}`, { words: 'Oui, 9 h !' }, B.token), 200);
  is('seulement le nouveau', await call('GET', `talks/${B.me.id}?after=${m1.created}`, undefined, A.token), 200, (r) => r.messages.length === 1 && r.messages[0].words === 'Oui, 9 h !');
  is('vide', await call('POST', `talks/${B.me.id}`, { words: ' ' }, A.token), 400);
  is('trop long', await call('POST', `talks/${B.me.id}`, { words: 'a'.repeat(1001) }, A.token), 400);
  is('lien', await call('POST', `talks/${B.me.id}`, { words: 'va sur https://x.example' }, A.token), 400);
  is('à soi-même', await call('POST', `talks/${A.me.id}`, { words: 'moi' }, A.token), 404);
  is('un tiers ne lit rien', await call('GET', `talks/${A.me.id}`, undefined, C.token), 200, (r) => r.messages.length === 0 && !!r.why);
  is('un tiers n’efface pas', await call('DELETE', `words/${m1.id}`, undefined, C.token), 404);
  is('l’autre n’efface pas', await call('DELETE', `words/${m1.id}`, undefined, B.token), 403);
  is('un tiers ne signale pas', await call('POST', `words/${m1.id}/report`, { reason: 'insulte' }, C.token), 404);
  is('signaler', await call('POST', `words/${m1.id}/report`, { reason: 'insulte' }, B.token), 200);
  is('la personne qui gère lit ce message seul', await call('GET', 'reports', undefined, chiefOf), 200, (r) => r.reports.some((x) => x.kind === 'rider' && x.route === A.me.id && /On roule demain/.test(x.reason) && !/9 h/.test(x.reason)));
  is('effacer le sien', await call('DELETE', `words/${m1.id}`, undefined, A.token), 200);
  // from outside the clan
  is('ouvrir sa boîte', await call('PATCH', 'mail', { pm: 'all' }, A.token), 200);
  for (let i = 0; i < 3; i++) is('écrire de dehors', await call('POST', `talks/${A.me.id}`, { words: `Bonjour ${i}` }, D.token), 200);
  is('pas plus de trois sans réponse', await call('POST', `talks/${A.me.id}`, { words: 'Encore' }, D.token), 403);
  is('répondre à quelqu’un de fermé', await call('POST', `talks/${D.me.id}`, { words: 'Oui ?' }, A.token), 200);
  is('la suite passe', await call('POST', `talks/${A.me.id}`, { words: 'Merci' }, D.token), 200);
  is('boîte fermée', await call('PATCH', 'mail', { pm: 'none' }, B.token), 200);
  is('choix inconnu', await call('PATCH', 'mail', { pm: 'x' }, B.token), 400);
  // blocks
  is('bloquer', await call('POST', `blocks/${D.me.id}`, {}, A.token), 200);
  is('bloqué : ne peut plus écrire', await call('POST', `talks/${A.me.id}`, { words: 'Hé' }, D.token), 403, (r) => !/bloqu/.test(r.error));
  is('bloqués', await call('GET', 'blocks', undefined, A.token), 200, (r) => r.blocks.length === 1);
  is('débloquer', await call('DELETE', `blocks/${D.me.id}`, undefined, A.token), 200);
  is('écrit de nouveau', await call('POST', `talks/${A.me.id}`, { words: 'Hé' }, D.token), 200);
  // the clan
  const c1 = is('message au clan', await call('POST', 'chat', { words: 'Bonjour le clan' }, B.token), 200);
  is('compté pour les autres', await box(A, 1), 200, (r) => r.chat === 1 && r.last.some((x) => x.kind === 'chat' && x.words === 'Bonjour le clan'));
  is('pas pour l’auteur', await box(B), 200, (r) => r.chat === 0);
  is('lu par le chef', await call('GET', 'chat', undefined, A.token), 200, (r) => r.messages.length === 1 && r.messages[0].name === 'Parole B');
  is('plus compté', await box(A), 200, (r) => r.chat === 0);
  is('dehors : non', await call('GET', 'chat', undefined, D.token), 409);
  is('dehors : pas d’effacement', await call('DELETE', `words/${c1.id}`, undefined, D.token), 404);
  await pause();
  const inv = (await call('POST', 'invites', { uses: 1 }, A.token)).code;
  is('arrivée par invitation', await call('POST', 'codes', { code: inv }, C.token), 200);
  is('rien d’avant son arrivée', await call('GET', 'chat', undefined, C.token), 200, (r) => r.messages.length === 0);
  await call('POST', `blocks/${B.me.id}`, {}, C.token);
  await call('POST', 'chat', { words: 'Deuxième' }, B.token);
  is('bloqué : caché dans le clan', await call('GET', 'chat', undefined, C.token), 200, (r) => r.messages.length === 0);
  is('bloqué : pas compté', await box(C), 200, (r) => r.chat === 0);
  is('le chef modère', await call('DELETE', `words/${c1.id}`, undefined, A.token), 200);
  is('un membre non', await call('DELETE', `words/${(await call('GET', 'chat', undefined, A.token)).messages[0].id}`, undefined, C.token), 403);
  // the news
  is('annonce : réservée', await call('POST', 'news', { words: 'Sortie dimanche' }, B.token), 403);
  is('annonce', await call('POST', 'news', { words: 'Sortie dimanche' }, A.token), 200);
  is('annonce annoncée', await box(B, 1), 200, (r) => r.last.some((x) => x.kind === 'news' && x.what === 'say' && x.words === 'Sortie dimanche'));
  const pts = packPoints(Array.from({ length: 60 }, (_, i) => [45 + i * 0.0005, 6, 300 + i])), R = await call('POST', 'routes', { name: 'Route bavarde', to: 'clan', points: pts, card: { ascent: 59, closed: false, prof: null, trk: null } }, A.token);
  const M = await call('POST', 'meets', { route: R.id, laps: 1, at: Date.now() + 36e5, to: 'clan' }, A.token);
  await call('PATCH', `members/${B.me.id}`, { rank: 'deputy' }, A.token);
  const N = is('nouvelles', await call('GET', 'news', undefined, B.token), 200, (r) => ['deputy', 'meet', 'route', 'say', 'in'].every((k) => r.news.some((x) => x.kind === k)) && r.news.find((x) => x.kind === 'route').target === R.id && / Route bavarde$/.test(r.news.find((x) => x.kind === 'meet').words) && r.news.filter((x) => x.member === A.me.id).every((x) => x.fresh));
  is('nouvelles lues', await box(B), 200, (r) => r.news === 0);
  is('plus de sortie, plus de nouvelle', await call('DELETE', `meets/${M.id}`, undefined, A.token), 200);
  is('route retirée', await call('DELETE', `routes/${R.id}`, undefined, A.token), 200);
  is('nouvelles suivies', await call('GET', 'news', undefined, B.token), 200, (r) => !r.news.some((x) => x.kind === 'route' || x.kind === 'meet'));
  is('retirer une annonce', await call('DELETE', `news/${N.news.find((x) => x.kind === 'say').id}`, undefined, C.token), 403);
  is('exclure', await call('DELETE', `members/${C.me.id}`, undefined, A.token), 200);
  is('exclu : prévenu', await call('GET', 'me', undefined, C.token), 200, (r) => r.notes.some((x) => /plus partie/.test(x.words)));
  is('exclu : plus rien à lire', await call('GET', 'news', undefined, C.token), 409);
  // erased for me, then for both
  is('effacer une conversation', await call('DELETE', `talks/${B.me.id}`, undefined, A.token), 200);
  is('partie de ma liste', await call('GET', 'talks', undefined, A.token), 200, (r) => !r.talks.some((x) => x.id === B.me.id));
  is('encore chez l’autre', await call('GET', `talks/${A.me.id}`, undefined, B.token), 200, (r) => r.messages.length === 1);
  is('mes données', await call('GET', 'export', undefined, D.token), 200, (r) => r.conversations.written.length === 5 && r.conversations.received.length === 1 && r.conversations.received[0].from === 'Parole A');
  is('compte parti', await call('DELETE', 'me', undefined, A.token), 200);
  is('sa conversation aussi', await call('GET', 'talks', undefined, D.token), 200, (r) => r.talks.length === 0);
  is('le clan continue', await box(B), 200);
  for (const u of [B, C, D]) is('compte des messages effacé', await call('DELETE', 'me', undefined, u.token), 200);
}

// ---- the rides that a clan may see
{
  const code = (await call('POST', 'invites', { uses: 4 }, chiefOf)).code, U = [];
  for (const n of ['A', 'B', 'C']) U.push(await call('POST', 'join', { code, name: `Sorties ${n}` }));
  const [A, B, C] = U, mark = (i) => i.toString(16).padStart(20, '0'), ride = (i, stats, day = '2026-12-20') => ({ mark: mark(i), day, stats });
  for (const u of U) if ((await call('GET', 'me', undefined, u.token)).me.clan) await call('POST', 'quit', {}, u.token);
  is('sans clan : refusé', await call('POST', 'rides', { rides: [ride(1, { km: 10 })] }, A.token), 409);
  const K = await call('POST', 'clans', { name: 'Clan des sorties vues', tag: 'VUES', look: { shape: 0, sign: 0, a: '#112233', b: '#445566' }, about: '', kind: 'public' }, A.token);
  await call('POST', `clans/${K.clan.id}/join`, {}, B.token);
  is('envoyées', await call('POST', 'rides', { rides: [ride(1, { km: 42.123, sec: 5400, watts: 210, zones: [1, 2, 3], name: 'Tour du lac', weight: 62 }), ride(2, { km: 20 }, '2026-12-22')] }, A.token), 200, (r) => r.kept === 2);
  const seenBy = (u, who) => call('GET', `rides/${who.me.id}`, undefined, u.token);
  is('vues par le clan', await seenBy(B, A), 200, (r) => r.rides.length === 2 && r.rides[0].day === '2026-12-22' && r.rides[1].km === 42.12 && r.rides[1].name === 'Tour du lac' && !('weight' in r.rides[1]) && !('mark' in r.rides[1]) && !('hr' in r.rides[1]));
  is('pas hors du clan', await seenBy(C, A), 404);
  is('compte dans la liste', await call('GET', 'members', undefined, B.token), 200, (r) => r.members.find((m) => m.id === A.me.id).rides === 2 && r.members.find((m) => m.id === B.me.id).rides === 0);
  is('rien de tel dans la fiche publique du clan', await call('GET', `clans/${K.clan.id}`, undefined, C.token), 200, (r) => r.members.every((m) => !('rides' in m)));
  await call('POST', 'rides', { rides: [ride(1, { km: 42 })] }, A.token);
  is('chiffre décoché : effacé', await seenBy(B, A), 200, (r) => r.rides.length === 2 && !('watts' in r.rides[1]) && !('name' in r.rides[1]));
  await call('POST', 'rides', { rides: [], gone: [mark(2)] }, A.token);
  is('sortie supprimée', await seenBy(B, A), 200, (r) => r.rides.length === 1);
  await call('POST', 'rides', { rides: [], gone: [mark(1)] }, B.token);
  is('jamais celles d’une autre personne', await seenBy(B, A), 200, (r) => r.rides.length === 1);
  is('valeur impossible', await call('POST', 'rides', { rides: [ride(3, { watts: 9e9 })] }, A.token), 400);
  is('trop d’un coup', await call('POST', 'rides', { rides: Array.from({ length: 41 }, (_, i) => ride(i, { km: 1 })) }, A.token), 400);
  await call('POST', 'rides', { rides: [ride(4, { km: 5, name: 'voir www.exemple.com' }, '2026-12-23')] }, A.token);
  is('nom refusé : la sortie sans nom', await seenBy(B, A), 200, (r) => r.rides[0].km === 5 && !('name' in r.rides[0]));
  for (let k = 0; k < 8; k++) await call('POST', 'rides', { rides: Array.from({ length: 40 }, (_, i) => ride(100 + k * 40 + i, { km: 1 }, '2026-11-01')) }, A.token);
  is('300 au plus, les dernières', await call('POST', 'rides', { rides: [] }, A.token), 200, (r) => r.kept === 300);
  is('par pages', await seenBy(B, A), 200, (r) => r.more && r.rides.length === 30 && r.rides[0].day === '2026-12-23');
  is('mes données', await call('GET', 'export', undefined, A.token), 200, (r) => r.rides.length === 300);
  await call('POST', 'rides', { rides: [ride(1, { km: 9 })] }, B.token);
  is('exclure', await call('DELETE', `members/${B.me.id}`, undefined, A.token), 200);
  is('parti : rien ne reste', await call('GET', 'export', undefined, B.token), 200, (r) => r.rides.length === 0);
  is('tout retirer', await call('DELETE', 'rides', undefined, A.token), 200);
  is('plus rien', await seenBy(A, A), 200, (r) => r.rides.length === 0);
  await call('POST', 'rides', { rides: [ride(1, { km: 9 })] }, A.token);
  await call('DELETE', `clans/${K.clan.id}`, undefined, A.token);
  is('clan dissous : rien ne reste', await call('GET', 'export', undefined, A.token), 200, (r) => r.rides.length === 0);
  for (const u of U) is('compte des sorties montrées effacé', await call('DELETE', 'me', undefined, u.token), 200);
}

// ---- speaking during a ride together
{
  const code = (await call('POST', 'clans', { name: 'Clan des voix', tag: 'VOIX', look, about: '', kind: 'private' }, (await call('POST', 'quit', {}, chiefOf), chiefOf)), (await call('POST', 'invites', { uses: 10 }, chiefOf)).code), U = [];
  for (let i = 0; i < 8; i++) U.push(await call('POST', 'join', { code, name: `Voix ${i}` }));
  const R = await call('POST', 'routes', { name: 'Route des voix', points: packPoints(Array.from({ length: 50 }, (_, i) => [46 + i * 1e-3, 5, 300])), card: { ascent: 0, closed: false, prof: null, trk: null }, to: 'clan' }, U[0].token);
  const M = await call('POST', 'meets', { route: R.id, laps: 1, at: Date.now(), to: 'clan' }, U[0].token), pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const go = async (u, hear) => {
    const { ticket } = await call('POST', `meets/${M.id}/enter`, {}, u.token), s = { got: [], heard: [], closed: 0, ws: new WebSocket(`${base.replace(/^http/, 'ws')}/v1/meets/${M.id}/live?ticket=${ticket}`) };
    s.ws.binaryType = 'arraybuffer';
    s.ws.onmessage = (e) => (typeof e.data === 'string' ? s.got.push(JSON.parse(e.data)) : s.heard.push(new Uint8Array(e.data)));
    s.ws.onclose = (e) => (s.closed = e.code);
    for (let i = 0; i < 200 && !s.got.length; i++) await pause(15);
    s.k = s.got[0].you;
    if (hear !== undefined) s.ws.send(JSON.stringify({ hear }));
    return s;
  };
  const a = await go(U[0], 1), b = await go(U[1], 1), old = await go(U[2]), deaf = await go(U[3], 0);
  await pause(150);
  a.ws.send(new Uint8Array([0, 0, 9, 11, 12, 13]));
  await pause(200);
  ok('la voix arrive', b.heard.length === 1 && [...b.heard[0]].join() === `${a.k},0,0,9,11,12,13`, JSON.stringify(b.heard));
  ok('ni à soi, ni à qui ne l’a pas demandée', !a.heard.length && !old.heard.length && !deaf.heard.length);
  ok('on sait qui écoute', a.got.some((m) => m.ears && m.ears.join() === `${a.k},${b.k}`) && !old.got.some((m) => m.ears), JSON.stringify(a.got.filter((m) => m.ears)));
  for (let i = 0; i < 80; i++) a.ws.send(new Uint8Array([0, 1, i, 5]));
  await pause(300);
  ok('pas plus que ce qu’une voix demande', b.heard.length > 15 && b.heard.length < 40, b.heard.length);
  b.ws.send(JSON.stringify({ hear: 0 }));
  await pause(1300);
  const n = b.heard.length;
  a.ws.send(new Uint8Array([0, 2, 0, 5]));
  await pause(200);
  ok('le vocal coupé : plus rien', b.heard.length === n);
  b.ws.send(JSON.stringify({ hear: 1 }));
  const more = [];
  for (let i = 4; i < 8; i++) more.push(await go(U[i], 1));
  await pause(800);
  b.heard.length = 0;
  for (const s of [a, old, deaf, ...more]) s.ws.send(new Uint8Array([0, 0, 1, 7]));
  await pause(250);
  ok('six personnes à la fois au plus', new Set(b.heard.map((x) => x[0])).size === 6, b.heard.length);
  a.ws.send(new Uint8Array(900));
  await pause(600);
  ok('paquet trop gros : dehors', a.closed === 4002 && !b.closed, a.closed);
  for (const s of [b, old, deaf, ...more]) s.ws.close();
  for (const u of U) is('compte des voix effacé', await call('DELETE', 'me', undefined, u.token), 200);
}

// ---- segments shared with a clan
{
  const code = (await call('POST', 'invites', { uses: 5 }, chiefOf)).code, U = [];
  for (const n of ['A', 'B', 'C', 'D']) {
    const u = await call('POST', 'join', { code, name: `Portion ${n}`, shirt: '#22c55e' });
    if ((await call('GET', 'me', undefined, u.token)).me.clan) await call('POST', 'quit', {}, u.token);
    U.push(u);
  }
  const [A, B, C, D] = U, K = await call('POST', 'clans', { name: 'Les Portions', tag: 'POR', look, about: '', kind: 'public' }, A.token), N = await call('POST', 'clans', { name: 'Les Voisins', tag: 'VOI', look, about: '', kind: 'public' }, D.token);
  for (const u of [B, C]) is('entre', await call('POST', `clans/${K.clan.id}/join`, { words: '' }, u.token), 200);
  const pts = (n, la = 45, up = 1) => Array.from({ length: n }, (_, i) => [la + i * 1e-4, 6, 300 + i * up]), card0 = { ascent: 59, closed: false, prof: null, trk: null };
  const seg = (u, name, list, more = {}) => call('POST', 'routes', { kind: 'segment', name, to: 'clan', points: packPoints(list), card: card0, ...more }, u.token);
  const S = is('partager un segment', await seg(A, 'Le Mur', pts(60)), 200), R = is('et un parcours', await call('POST', 'routes', { name: 'Le Tour', to: 'clan', points: packPoints(pts(80, 46)), card: card0 }, A.token), 200);
  is('une ancienne application ne voit que les parcours', await call('GET', 'routes?scope=group', undefined, B.token), 200, (r) => r.routes.length === 1 && r.routes[0].id === R.id);
  is('les segments seuls', await call('GET', 'routes?scope=group&kind=segment', undefined, B.token), 200, (r) => r.routes.length === 1 && r.routes[0].id === S.id && r.routes[0].owner === 'Portion A' && r.routes[0].shirt === '#22c55e' && r.routes[0].top.length === 0);
  is('les deux', await call('GET', 'routes?scope=group&kind=any', undefined, B.token), 200, (r) => r.routes.length === 2 && r.routes.every((x) => (x.kind === 'segment') === (x.id === S.id)));
  is('annoncé au clan', await call('GET', 'inbox?since=1', undefined, B.token), 200, (r) => r.last.some((x) => x.kind === 'news' && x.what === 'segment' && x.words === 'Le Mur'));
  const d = is('ouvrir un segment', await call('GET', `routes/${S.id}`, undefined, B.token), 200, (r) => r.kind === 'segment' && r.segments.length === 1 && r.segments[0].whole === 1 && r.segments[0].name === 'Le Mur'), q = d.segments[0];
  is('pas à tout le monde', await seg(A, 'Autre mur', pts(60, 47), { to: 'all' }), 400);
  is('ni pour soi seul', await seg(A, 'Autre mur', pts(60, 47), { to: 'me' }), 400);
  is('trop court', await seg(A, 'Rien', pts(6, 47)), 400);
  is('100 m suffisent', await seg(A, 'Le Petit', pts(11, 47)), 200);
  is('déjà dans le clan', await seg(B, 'Mon mur', pts(60).map(([a, b, c]) => [a + 5e-5, b, c])), 409, (r) => /Le Mur/.test(r.error || r.message || JSON.stringify(r)) && /Portion A/.test(JSON.stringify(r)));
  is('l’autre sens est un autre segment', await seg(B, 'La Descente', pts(60).reverse()), 200);
  is('dans un autre clan aussi', await seg(D, 'Le Mur', pts(60)), 200);
  is('un autre clan ne le voit pas', await call('GET', `routes/${S.id}`, undefined, D.token), 404);
  is('ni dans sa liste', await call('GET', 'routes?scope=group&kind=any', undefined, D.token), 200, (r) => r.routes.length === 1 && r.routes[0].member === D.me.id);
  is('ni pour tout le monde', await call('GET', 'routes?scope=all&kind=any', undefined, D.token), 200, (r) => !r.routes.some((x) => x.kind === 'segment'));
  // times
  const len = q.b - q.a;
  for (const [u, sec] of [[A, 200], [B, 180], [C, 190]]) is('un temps', await send(u.token, effort(q.id, len, sec)), 200, (r) => r.efforts.length === 1 && !r.efforts[0].doubt && !r.efforts[0].gone);
  is('les premiers sur la carte', await call('GET', 'routes?scope=group&kind=segment', undefined, A.token), 200, (r) => {
    const t = r.routes.find((x) => x.id === S.id);
    return t.riders === 3 && t.top.map((x) => x.name).join() === 'Portion B,Portion C,Portion A' && t.top.map((x) => x.place).join() === '1,2,3' && t.top[0].ms === 180000;
  });
  is('classement', await call('GET', `segments/${q.id}/ranking?by=time&who=clan`, undefined, C.token), 200, (r) => r.rows.length === 3 && r.rows[0].member === B.me.id);
  is('un autre clan n’y envoie rien', await send(D.token, effort(q.id, len, 150)), 200, (r) => !!r.efforts[0].gone);
  // changes
  is('pas découpé', await call('POST', `routes/${S.id}/segments`, { name: 'Moitié', a: 0, b: 300 }, A.token), 400);
  is('pas pour rouler ensemble', await call('POST', 'meets', { route: S.id, at: Date.now() + 36e5, words: '' }, A.token), 404);
  is('pas ouvert à tous après coup', await call('PATCH', `routes/${S.id}`, { to: 'all' }, A.token), 400);
  is('renommé par un simple membre', await call('PATCH', `routes/${S.id}`, { name: 'Le Mien' }, B.token), 403);
  is('renommer', await call('PATCH', `routes/${S.id}`, { name: 'Le Grand Mur' }, A.token), 200);
  is('partout', await call('GET', `routes/${S.id}`, undefined, B.token), 200, (r) => r.name === 'Le Grand Mur' && r.segments[0].name === 'Le Grand Mur');
  // the end of it
  const own = (await call('GET', 'routes?scope=group&kind=segment', undefined, B.token)).routes.find((x) => x.member === B.me.id);
  is('retiré par un autre membre', await call('DELETE', `routes/${own.id}`, undefined, C.token), 403);
  is('retiré par qui dirige le clan', await call('DELETE', `routes/${own.id}`, undefined, A.token), 200);
  is('l’auteur le sait', await call('GET', 'me', undefined, B.token), 200, (r) => r.notes.some((n) => /Votre segment/.test(n.words) && /La Descente/.test(n.words)));
  is('retiré par son auteur', await call('DELETE', `routes/${S.id}`, undefined, A.token), 200);
  is('une deuxième fois : déjà fait', await call('DELETE', `routes/${S.id}`, undefined, A.token), 404);
  is('le parcours reste', await call('GET', 'routes?scope=group&kind=any', undefined, C.token), 200, (r) => r.routes.some((x) => x.id === R.id) && !r.routes.some((x) => x.id === S.id));
  is('plus annoncé', await call('GET', 'inbox?since=1', undefined, C.token), 200, (r) => !r.last.some((x) => x.what === 'segment' && x.words === 'Le Mur'));
  is('le même peut revenir', await seg(C, 'Le Retour', pts(60)), 200);
  for (const u of U) is('compte effacé', await call('DELETE', 'me', undefined, u.token), 200);
}

// ---- guessing a code
let last = null;
for (let i = 0; i < 14; i++) last = await call('POST', 'join', { code: `AAAABBBBCC${10 + i}`, name: 'Devin' });
is('trop d’essais', last, 429);

console.log(`${checks} vérifications, ${faults} faute(s)`);
if (server) server.close();
process.exit(faults ? 1 : 0);
