// The devices of the home network that show the ride: looked for while the panel is open
// (ecran-find.js), the page they read (ecran-server.js), and those that were asked to show
// it (ecran-devices.js). A device that is slow, refuses or disappears only concerns itself.
const { finder } = require('./ecran-find');
const { server } = require('./ecran-server');
const { photographer } = require('./ecran-photo');
const { play } = require('./ecran-devices');

const AGAIN = [2000, 6000, 15000]; // (ms) a device that disappears is called again, three times
const found = new Map(); // id -> device
const used = new Map(); // id -> { state: 'opening' | 'on' | 'back', text, player, tries, way, at }
let tell = () => {}, news = () => {}, keep = { get: () => ({}), set() {} };
let site = null, camera = null, search = null, looking = false, web = false, watch = null, ways = null;

function init(o) {
  ({ tell, news, keep } = o);
  site = server({ now: o.now, changed: tell });
  camera = photographer({ now: o.now, done: (b) => site.photo(b) });
  const t = process.env.CYCLOSIM_ECRAN_TEST ? JSON.parse(process.env.CYCLOSIM_ECRAN_TEST) : {}; // (made-up devices, on this computer)
  ways = t.ways || null;
  search = finder({ ...t, found(d) {
    const was = found.get(d.id);
    if (!was && found.size >= 40) return;
    found.set(d.id, d);
    if (!was || was.name !== d.name || was.kind !== d.kind) tell();
  } });
}
const status = () => ({
  web: { on: web, urls: web ? site.urls(ways) : [], pages: site ? site.pages() : 0 },
  searching: looking,
  devices: [...found.values()].map((d) => {
    const u = used.get(d.id);
    return { id: d.id, name: d.name, kind: d.kind, model: d.model || '', maker: d.maker || '', on: !!u, state: u ? u.state : '', text: u ? u.text : '', way: u ? u.way : '' };
  }),
});
function look(on) {
  looking = on;
  if (on) {
    // (those that have gone since last time do not stay in the list)
    for (const id of found.keys()) if (!used.has(id)) found.delete(id);
    search.start();
  } else search.stop();
  tell();
}
const open = async (fresh = false) => {
  const mem = keep.get(), code = await site.start({ kept: mem.code, fresh });
  if (code !== mem.code) keep.set({ ...mem, code });
};
const rest = () => {
  if (!web && !used.size) site.stop();
  const kinds = [...used.keys()].map((id) => found.get(id).kind + used.get(id).way);
  camera.live(kinds.some((k) => k === 'castlive') ? 1000 : 0);
  if (!kinds.some((k) => /^(cast|dlna)/.test(k))) camera.stop();
  if (!used.size) {
    clearInterval(watch);
    watch = null;
  }
};
async function webPage(on, fresh) {
  web = on;
  if (on) await open(fresh);
  else rest();
  tell();
}

async function begin(d, u) {
  await open();
  if (used.get(d.id) !== u) return;
  const player = await play[d.kind](d, {
    from: (local) => site.from(local), way: u.way, turn: camera.turn,
    said: (text) => (u.text = text, tell()),
    over: (text) => used.get(d.id) === u && lost(d, u, text),
    keep: { get: () => (keep.get().keys || {})[d.id], set: (k) => keep.set({ ...keep.get(), keys: { ...(keep.get().keys || {}), [d.id]: k } }) },
  });
  if (used.get(d.id) !== u) return void player.stop();
  Object.assign(u, { player, state: 'on', text: '', tries: 0, at: Date.now() });
}
// text: why, when there is no use in calling it again
function lost(d, u, text) {
  u.player = null;
  if (text || u.tries >= AGAIN.length) {
    used.delete(d.id);
    rest();
    news('device', { text: text || `${d.name} ne répond plus : diffusion arrêtée. La sortie continue.`, type: 'warn' });
    return;
  }
  Object.assign(u, { state: 'back', text: 'Ne répond plus, nouvel essai…' });
  u.timer = setTimeout(() => begin(d, u).then(() => {
    news('device', { text: `${d.name} est de nouveau là.`, type: 'ok' });
  }, () => used.get(d.id) === u && lost(d, u, '')), AGAIN[u.tries++]);
  tell();
}
// (a television that shows the page: it is there as long as it reads it)
function browsers() {
  for (const [id, u] of used) {
    const d = found.get(id);
    if (u.state !== 'on' || !u.player.browser) continue;
    if (site.reads(d.host)) u.at = Date.now();
    else if (Date.now() - u.at > 25000) {
      void u.player.stop().catch(() => {});
      lost(d, u, `${d.name} ne lit pas la page : diffusion arrêtée. Vous pouvez y ouvrir l’adresse vous-même.`);
    }
  }
}
async function cast(id, on, way = '') {
  const d = found.get(id), was = used.get(id);
  if (was) {
    used.delete(id);
    clearTimeout(was.timer);
    if (was.player) await was.player.stop().catch(() => {});
  }
  if (!on || !d || !play[d.kind]) {
    rest();
    tell();
    return;
  }
  const u = { state: 'opening', text: 'Liaison…', player: null, tries: 0, way: way === 'live' ? 'live' : '' };
  used.set(id, u);
  tell();
  try {
    // (before: the first picture is what the device waits for)
    camera.live([...used.values()].some((k) => k.way === 'live') ? 1000 : 0);
    await begin(d, u);
    watch ||= setInterval(browsers, 5000);
  } catch (e) {
    if (used.get(id) === u) used.delete(id);
    rest();
    throw /^E[A-Z]+/.test(e.code || '') || /^(slow|address|refused)$/.test(e.message) ? new Error('Cet appareil ne répond pas.') : e;
  } finally {
    tell();
  }
}
function stopAll() {
  web = false;
  for (const [id, u] of [...used]) {
    used.delete(id);
    clearTimeout(u.timer);
    if (u.player) void u.player.stop().catch(() => {});
  }
  // (time for the last words to leave)
  setTimeout(() => !web && !used.size && site && rest(), 400);
}

module.exports = { init, status, look, web: webPage, cast, stopAll, say: (o) => site.say(o), view: (b) => site.on && site.view(Buffer.from(b)), owns: (wc) => !!camera && camera.owns(wc), camera: () => camera && camera.cost };
