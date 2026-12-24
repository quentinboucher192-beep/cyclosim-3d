// The group of friends (serveur/): the only place that talks to its server. The
// key of this computer stays here, with the other secrets: the page never sees it.
const fs = require('fs');
const path = require('path');
const { app, net } = require('electron');
const store = require('./store');

const MOST = 12e6; // bytes of an answer
const link = () => store.getSecrets().cloud || null;
function keep(cloud) {
  const s = store.getSecrets();
  if (cloud) s.cloud = cloud;
  else delete s.cloud;
  store.setSecrets(s);
}
const state = () => {
  const c = link();
  return c ? { joined: true, url: c.url, me: c.me } : { joined: false };
};

// « https://address#CODE », alone or in the middle of a message. #lien-CODE: another
// computer of somebody who is in the group already.
function readInvitation(text) {
  const m = /(https?:\/\/[^\s#<>"]+)#(lien-)?([A-Za-z0-9-]{6,80})/.exec(String(text || ''));
  if (!m) throw new Error('Cette invitation est incomplète : collez toute la ligne reçue, de « https » jusqu’au code.');
  const u = new URL(m[1]), here = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  if (u.protocol !== 'https:' && !here) throw new Error('Cette adresse n’est pas protégée (https) : invitation refusée.');
  return { url: u.origin, code: m[3], again: !!m[2] };
}

async function ask(url, token, method, way, body) {
  let r;
  try {
    r = await net.fetch(url + way, {
      method,
      signal: AbortSignal.timeout(30000),
      redirect: 'error',
      credentials: 'omit',
      headers: { 'User-Agent': 'CycloSim3D/' + app.getVersion(), ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error('Le serveur des clans ne répond pas : vérifiez votre connexion. Tout le reste fonctionne sans lui.');
  }
  if (+(r.headers.get('content-length') || 0) > MOST) throw new Error('Réponse du serveur trop lourde.');
  const text = await r.text();
  let v = null;
  try {
    v = JSON.parse(text);
  } catch {
    /* not our server */
  }
  if (r.ok && v && typeof v === 'object') return v;
  const e = new Error(String((v && v.error) || (r.status === 429 ? 'Le serveur des clans a atteint sa limite du jour. Réessayez demain.' : `Le serveur des clans a répondu une erreur (${r.status}).`)).slice(0, 300));
  e.status = r.status;
  throw e;
}

async function join({ invitation, name, shirt }) {
  const { url, code, again } = readInvitation(invitation);
  if (link()) throw new Error('Cet ordinateur est déjà relié à un compte.');
  const r = await ask(url, null, 'POST', again ? '/v1/enter' : '/v1/join', again ? { code } : { code, name, shirt });
  if (!/^[0-9a-f]{64}$/.test(r.token || '') || !r.me) throw new Error('Cette adresse n’est pas celle d’un serveur CycloSim.');
  keep({ url, token: r.token, me: r.me });
  return state();
}

// null: the server does not know this computer any more (removed from the group)
async function call(method, way, body) {
  const c = link();
  if (!c) throw new Error('Cet ordinateur n’est relié à aucun compte.');
  if (!/^(GET|POST|PATCH|DELETE)$/.test(method) || !/^[a-z]+(\/[0-9a-f]+(\/[a-z]+)?)?(\?[A-Za-z0-9=&%_.~!*'()-]*)?$/.test(way)) throw new Error('Demande refusée.');
  try {
    const r = await ask(c.url, c.token, method, '/v1/' + way, body);
    if (way === 'me' && r.me) keep({ ...c, me: { ...c.me, ...r.me } });
    if (way === 'me' && method === 'DELETE') forget();
    return r;
  } catch (e) {
    if (e.status !== 401) throw e;
    forget();
    throw new Error('Cet ordinateur n’est plus relié à votre compte.');
  }
}

// The computer forgets the group (asked for, or because it was removed from it)
function forget() {
  keep(null);
  fs.rmSync(file(), { force: true });
  return state();
}
async function leave() {
  await call('POST', 'leave').catch(() => {}); // (without Internet: here at least)
  return forget();
}

// What was sent already, and the last list of routes: not in the settings
const file = () => path.join(store.root(), 'groupe.json');
function memo() {
  try {
    return JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {
    return {};
  }
}
function setMemo(v) {
  if (!link()) return;
  const tmp = file() + '.part';
  fs.writeFileSync(tmp, JSON.stringify(v || {}));
  fs.renameSync(tmp, file());
}

// (those of the clan, and the last ones looked at among those of everybody)
const sharedIds = () => {
  const m = memo();
  return new Set([...(m.list || []).map((r) => r.id), ...(m.seen || [])]);
};

module.exports = { sharedIds, state, join, call, leave, memo, setMemo, readInvitation };
