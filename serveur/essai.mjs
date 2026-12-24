// The whole server, tried: node serveur/essai.mjs [address of a server already running, OWNER_CODE = ESSAIESSAIES]
import { createRequire } from 'node:module';
import { packInts, unpackInts, packPoints, unpackPoints } from '../src/renderer/js/cloud/pack.js';
const { start } = createRequire(import.meta.url)('./node.js');

let faults = 0, checks = 0;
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
is('segment d’un autre', await call('DELETE', `segments/${seg.id}`, undefined, a.token), 403);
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
// ---- guessing a code
let last = null;
for (let i = 0; i < 14; i++) last = await call('POST', 'join', { code: `AAAABBBBCC${10 + i}`, name: 'Devin' });
is('trop d’essais', last, 429);

console.log(`${checks} vérifications, ${faults} faute(s)`);
if (server) server.close();
process.exit(faults ? 1 : 0);
