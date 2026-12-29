// Strava integration: OAuth2 (in an app window), activity upload, routes import.
// The user creates their own (free) API application on strava.com/settings/api,
// with "Authorization Callback Domain" = localhost.
const fs = require('fs');
const path = require('path');
const { BrowserWindow, session } = require('electron');
const store = require('./store');
const photos = require('./photos');

const AUTH_URL = 'https://www.strava.com/oauth/authorize';
const TOKEN_URL = 'https://www.strava.com/oauth/token';
// CYCLOSIM_STRAVA_API: test server only (automated tests).
const API = process.env.CYCLOSIM_STRAVA_API || 'https://www.strava.com/api/v3';
const REDIRECT = 'http://localhost/cyclosim-callback';

function creds() {
  const s = store.getSecrets();
  return { clientId: s.stravaClientId || '', clientSecret: s.stravaClientSecret || '', tokens: s.stravaTokens || null };
}

function status() {
  const c = creds();
  return {
    configured: !!(c.clientId && c.clientSecret),
    clientId: c.clientId,
    connected: !!(c.tokens && c.tokens.refresh_token),
    athlete: c.tokens ? c.tokens.athlete || null : null,
    scope: c.tokens ? c.tokens.scope || '' : '',
  };
}

function setCredentials({ clientId, clientSecret }) {
  const s = store.getSecrets();
  s.stravaClientId = String(clientId || '').trim();
  if (clientSecret) s.stravaClientSecret = String(clientSecret).trim();
  store.setSecrets(s);
  return status();
}

function saveTokens(tokens) {
  const s = store.getSecrets();
  s.stravaTokens = tokens;
  store.setSecrets(s);
}

function disconnect() {
  const s = store.getSecrets();
  const tok = s.stravaTokens;
  delete s.stravaTokens;
  fs.rm(LIST(), { force: true }, () => {});
  store.setSecrets(s);
  if (tok && tok.access_token) {
    fetch('https://www.strava.com/oauth/deauthorize', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tok.access_token },
    }).catch(() => {});
  }
  return status();
}

async function tokenRequest(params) {
  const r = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Strava : ' + (j.message || r.status) + (j.errors ? ' ' + JSON.stringify(j.errors) : ''));
  return j;
}

function connect(parent) {
  const { clientId, clientSecret } = creds();
  if (!clientId || !clientSecret) return Promise.reject(new Error('Renseignez d’abord le Client ID et le Client Secret Strava.'));
  const url =
    AUTH_URL +
    '?client_id=' + encodeURIComponent(clientId) +
    '&response_type=code&approval_prompt=auto' +
    '&redirect_uri=' + encodeURIComponent(REDIRECT) +
    '&scope=' + encodeURIComponent('read,read_all,activity:read_all,activity:write');

  return new Promise((resolve, reject) => {
    let done = false;
    const ses = session.fromPartition('persist:strava-auth');
    const w = new BrowserWindow({
      parent,
      modal: true,
      width: 620,
      height: 820,
      title: 'Connexion à Strava',
      autoHideMenuBar: true,
      webPreferences: { session: ses, sandbox: true, contextIsolation: true },
    });

    const finish = async (u) => {
      if (done) return;
      done = true;
      const q = new URL(u).searchParams;
      setImmediate(() => !w.isDestroyed() && w.close());
      if (q.get('error')) return reject(new Error('Autorisation refusée sur Strava (' + q.get('error') + ')'));
      const code = q.get('code');
      if (!code) return reject(new Error('Aucun code d’autorisation reçu.'));
      try {
        const tok = await tokenRequest({ client_id: clientId, client_secret: clientSecret, code, grant_type: 'authorization_code' });
        tok.scope = q.get('scope') || '';
        if (tok.athlete) tok.athlete = { id: tok.athlete.id, firstname: tok.athlete.firstname, lastname: tok.athlete.lastname, profile: tok.athlete.profile_medium || tok.athlete.profile };
        saveTokens(tok);
        resolve(status());
      } catch (e) {
        reject(e);
      }
    };

    const filter = { urls: ['http://localhost/*'] };
    ses.webRequest.onBeforeRequest(filter, (details, cb) => {
      if (details.url.startsWith(REDIRECT)) {
        finish(details.url);
        cb({ cancel: true });
      } else cb({});
    });
    const nav = (e, maybeUrl) => {
      const u = typeof maybeUrl === 'string' ? maybeUrl : e && e.url;
      if (u && u.startsWith(REDIRECT)) {
        e.preventDefault();
        finish(u);
      }
    };
    w.webContents.on('will-redirect', nav);
    w.webContents.on('will-navigate', nav);
    w.on('closed', () => {
      if (!done) {
        done = true;
        reject(new Error('Fenêtre de connexion fermée.'));
      }
    });
    w.loadURL(url);
  });
}

async function accessToken() {
  const c = creds();
  if (!c.tokens || !c.tokens.refresh_token) throw new Error('Compte Strava non connecté.');
  const now = Math.floor(Date.now() / 1000);
  if (c.tokens.expires_at && c.tokens.expires_at - 120 > now) return c.tokens.access_token;
  const t = await tokenRequest({
    client_id: c.clientId,
    client_secret: c.clientSecret,
    grant_type: 'refresh_token',
    refresh_token: c.tokens.refresh_token,
  });
  const merged = { ...c.tokens, access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at };
  saveTokens(merged);
  return merged.access_token;
}

async function api(pathname, opts = {}) {
  const token = await accessToken();
  const r = await fetch(API + pathname, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } });
  if (!r.ok) {
    if (r.status === 429) throw new Error('Limite de requêtes Strava atteinte (100 lectures par quart d’heure, 1 000 par jour). Réessayez dans 15 minutes : ce qui est déjà importé est conservé.');
    const txt = await r.text().catch(() => '');
    let msg = txt;
    try {
      const j = JSON.parse(txt);
      msg = j.message + (j.errors ? ' ' + JSON.stringify(j.errors) : '');
    } catch {
      /* keep text */
    }
    throw new Error('Strava ' + r.status + ' : ' + msg);
  }
  return r;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The pictures of the ride. Strava only opens this door to the applications it has
// accepted for it: the answer to the upload then holds ready-made addresses, one for
// each picture it takes (« photo_metadata »). Without them: 0, and the rider drops
// the pictures on the page of the activity.
// -> { photos: how many went, photoWhy: 'closed' (no address given), or what failed }
async function sendPhotos(slots, dir) {
  const open = (Array.isArray(slots) ? slots : []).filter((s) => s && s.method === 'PUT' && (/^https:\/\//.test(s.uri) || process.env.CYCLOSIM_STRAVA_API) && /^image\/jpe?g$/.test((s.header || {})['Content-Type'] || ''));
  const all = dir ? photos.read(dir) : [], n = Math.min(open.length, all.length);
  if (!all.length) return { photos: 0 };
  if (!open.length) return { photos: 0, photoWhy: Array.isArray(slots) && slots.length ? 'forme inconnue' : 'closed' };
  let sent = 0, why = '';
  for (let i = 0; i < n; i++) {
    try {
      // (spread over the ride; no key of Strava's goes to these addresses)
      const r = await fetch(open[i].uri, { method: 'PUT', headers: open[i].header, body: all[Math.floor(((i + 0.5) * all.length) / n)] });
      if (r.ok) sent++;
      else why = `refus ${r.status}`;
    } catch (e) {
      why = String((e.cause && e.cause.code) || e.message).slice(0, 80); // (the next one)
    }
  }
  return why ? { photos: sent, photoWhy: why } : { photos: sent };
}

async function upload({ fit, name, description, externalId, photos: dir }) {
  const fd = new FormData();
  fd.append('file', new Blob([Buffer.from(fit)], { type: 'application/octet-stream' }), (externalId || 'sortie') + '.fit');
  fd.append('data_type', 'fit');
  fd.append('name', name || 'Sortie CycloSim 3D');
  fd.append('description', description || '');
  fd.append('trainer', '1');
  if (externalId) fd.append('external_id', externalId);
  const r = await api('/uploads', { method: 'POST', body: fd });
  let up = await r.json(), slots = up.photo_metadata;
  for (let i = 0; i < 40 && !up.activity_id && !up.error; i++) {
    await sleep(2000);
    up = await (await api('/uploads/' + (up.id_str || up.id))).json();
    // (any of its answers may hold the addresses, the first one too)
    if (up.photo_metadata && up.photo_metadata.length) slots = up.photo_metadata;
  }
  if (up.error) {
    const dup = /duplicate of .*?(\d+)/i.exec(up.error);
    if (dup) return { activityId: dup[1], url: 'https://www.strava.com/activities/' + dup[1], duplicate: true };
    throw new Error('Strava : ' + up.error);
  }
  if (!up.activity_id) throw new Error('Strava traite encore le fichier. Vérifiez votre compte dans quelques minutes.');
  // Best effort: mark it as a virtual ride on a home trainer.
  try {
    await api('/activities/' + up.activity_id, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sport_type: 'VirtualRide', trainer: true }),
    });
  } catch {
    /* not critical */
  }
  return { activityId: String(up.activity_id), url: 'https://www.strava.com/activities/' + up.activity_id, ...(await sendPhotos(slots, dir)) };
}

async function routes() {
  const st = status();
  if (!st.athlete) throw new Error('Compte Strava non connecté.');
  const out = [];
  for (let page = 1; page <= 5; page++) {
    const r = await api('/athletes/' + st.athlete.id + '/routes?per_page=100&page=' + page);
    const arr = await r.json();
    for (const x of arr) {
      out.push({
        id: x.id_str || String(x.id),
        name: x.name,
        distance: x.distance,
        elevationGain: x.elevation_gain,
        type: x.type,
        private: x.private,
      });
    }
    if (arr.length < 100) break;
  }
  return out;
}

async function routeGpx(id) {
  if (!/^\d+$/.test(String(id))) throw new Error('Identifiant d’itinéraire invalide');
  const r = await api('/routes/' + id + '/export_gpx');
  return await r.text();
}

// ---- Activities (import of rides recorded with a power meter) ----
const CYCLING = new Set(['Ride', 'VirtualRide', 'GravelRide', 'MountainBikeRide', 'Velomobile', 'Handcycle']);

function readRate(r) {
  const lim = (r.headers.get('x-readratelimit-limit') || r.headers.get('x-ratelimit-limit') || '').split(',').map(Number);
  const use = (r.headers.get('x-readratelimit-usage') || r.headers.get('x-ratelimit-usage') || '').split(',').map(Number);
  if (!(lim[0] > 0) || !(use[0] >= 0)) return null;
  return { left15: Math.max(0, lim[0] - use[0]), leftDay: lim[1] > 0 ? Math.max(0, lim[1] - (use[1] || 0)) : null };
}

function canReadActivities() {
  const sc = status().scope || '';
  return /activity:read/.test(sc);
}

// One page of the athlete's activities, cycling only. `powerMeter` tells
// whether the watts come from a real power meter (Strava: device_watts).
async function activities({ page = 1, perPage = 50 } = {}) {
  if (!status().connected) throw new Error('Compte Strava non connecté.');
  if (!canReadActivities()) return { needScope: true, items: [], more: false };
  page = Math.max(1, page | 0);
  perPage = Math.max(1, Math.min(100, perPage | 0));
  const r = await api('/athlete/activities?per_page=' + perPage + '&page=' + page);
  const arr = await r.json();
  const items = [];
  for (const a of Array.isArray(arr) ? arr : []) {
    const sport = a.sport_type || a.type;
    if (!CYCLING.has(sport)) continue;
    items.push({
      id: a.id_str || String(a.id),
      name: a.name || 'Sortie Strava',
      sportType: sport,
      start: a.start_date,
      startLocal: a.start_date_local,
      distance: a.distance || 0,
      movingTime: a.moving_time || 0,
      elapsedTime: a.elapsed_time || 0,
      elevation: a.total_elevation_gain || 0,
      avgWatts: a.average_watts || null,
      weightedWatts: a.weighted_average_watts || null,
      maxWatts: a.max_watts || null,
      powerMeter: a.device_watts === true,
      hasWatts: !!a.average_watts,
      trainer: !!a.trainer,
      gps: !!((a.start_latlng && a.start_latlng.length === 2) || (a.map && a.map.summary_polyline)),
      hasHr: !!a.has_heartrate,
      kj: a.kilojoules || null,
    });
  }
  return { items, more: Array.isArray(arr) && arr.length === perPage, rate: readRate(r) };
}

// Every ride made outside, with its rough line (Strava gives it with the list):
// which ones went over a segment is known without asking for each of them. The
// list is kept in a file and only what is new is asked for; a long one comes in
// several times, Strava counts the questions.
const LIST = () => path.join(store.root(), 'strava-outside.json');
const LATE = 7 * 86400; // s: a ride may be sent some days after it was made
let listing = null;
const outside = () => (listing ||= readOutside().finally(() => (listing = null)));
async function readOutside() {
  const st = status();
  if (!st.connected) return null;
  if (!canReadActivities()) return { needScope: true, items: [] };
  const who = String((st.athlete && st.athlete.id) || '');
  let L = null, rate = null, full = false;
  try {
    L = JSON.parse(await fs.promises.readFile(LIST(), 'utf8'));
  } catch {
    /* the first time */
  }
  if (!L || L.v !== 1 || L.who !== who) L = { v: 1, who, from: null, upTo: null, whole: false, items: [] };
  const by = new Map(L.items.map((x) => [x.id, x]));
  const ask = async (q) => {
    const r = await api('/athlete/activities?per_page=200' + q), arr = await r.json(), all = Array.isArray(arr) ? arr : [];
    rate = readRate(r) || rate;
    full = !!rate && (rate.left15 < 12 || (rate.leftDay != null && rate.leftDay < 60));
    for (const a of all) {
      const sport = a.sport_type || a.type, line = a.map && a.map.summary_polyline, id = a.id_str || String(a.id);
      if (!CYCLING.has(sport) || sport === 'VirtualRide' || a.trainer || !line) continue;
      by.set(id, { id, name: a.name || 'Sortie Strava', start: a.start_date, distance: a.distance || 0, movingTime: a.moving_time || 0, elevation: a.total_elevation_gain || 0, powerMeter: a.device_watts === true, sportType: sport, line });
    }
    return all.map((a) => Date.parse(a.start_date) / 1000).filter(Number.isFinite);
  };
  try {
    if (L.upTo) {
      let top = L.upTo, done = false;
      for (let page = 1; page <= 20 && !done && !full; page++) {
        const t = await ask('&after=' + (L.upTo - LATE) + '&page=' + page);
        top = Math.max(top, ...t);
        done = t.length < 200;
      }
      if (done) L.upTo = top;
    }
    for (let k = 0; k < 20 && !L.whole && !full; k++) {
      const t = await ask(L.from ? '&before=' + L.from : '');
      if (!L.upTo && t.length) L.upTo = Math.max(...t);
      const from = Math.min(L.from || Infinity, ...t);
      if (t.length < 200 || from === L.from) L.whole = true;
      if (t.length) L.from = from;
    }
  } catch (e) {
    if (!by.size) throw e; // (what is known already does meanwhile)
    full = true;
  } finally {
    L.items = [...by.values()].sort((a, b) => (a.start < b.start ? 1 : -1));
    await fs.promises.writeFile(LIST() + '.tmp', JSON.stringify(L)).then(() => fs.promises.rename(LIST() + '.tmp', LIST())).catch((e) => console.warn('strava list not kept', e.message));
  }
  return { items: L.items, whole: L.whole, rate };
}

const STREAM_KEYS = ['time', 'distance', 'latlng', 'altitude', 'velocity_smooth', 'heartrate', 'cadence', 'watts', 'grade_smooth', 'moving'];
async function activityStreams(id) {
  if (!/^\d+$/.test(String(id))) throw new Error('Identifiant d’activité invalide');
  const r = await api('/activities/' + id + '/streams?keys=' + STREAM_KEYS.join(',') + '&key_by_type=true');
  const j = await r.json();
  const out = {};
  // key_by_type=true gives an object; older answers are an array of {type, data}
  if (Array.isArray(j)) for (const x of j) out[x.type] = x.data;
  else for (const k of Object.keys(j || {})) if (j[k] && Array.isArray(j[k].data)) out[k] = j[k].data;
  return { streams: out, rate: readRate(r) };
}

module.exports = { status, setCredentials, connect, disconnect, upload, routes, routeGpx, activities, outside, activityStreams };
