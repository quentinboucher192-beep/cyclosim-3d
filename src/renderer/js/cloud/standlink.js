// The connection to the stand of one rider (serveur/src/stand.js), for the rider as for
// those who watch. Lost, it is made again until close(); nothing ever waits for it.
import * as group from './group.js';

const WAITS = [1, 2, 4, 8, 15, 30]; // s before each new try
const ENDS = [4000, 4001, 4003]; // it is over, I came in from elsewhere, full

// -> { on: 'news' (what came), 'link' (true or false), 'end' (why); card: what the server
//      said at the door; hello: its first message; connected, say(m), time() (ms, clock of the server), close() }
// patient: the first try may fail as well (a ride that has just begun, a slow line)
export async function openStand(id, patient = false) {
  const link = await group.where(), on = new EventTarget();
  let ws = null, over = false, tries = 0, wait = 0, watch = 0, heard = 0, asked = 0, off = 0, best = Infinity;
  const tell = (type, detail) => on.dispatchEvent(new CustomEvent(type, { detail }));
  const stand = { on, card: null, hello: null, connected: false, say, time: () => performance.now() + off, close };
  const end = (why) => {
    if (over) return;
    close();
    tell('end', why);
  };

  async function enter() {
    const t = await group.call('POST', `live/${id}/enter`, {});
    if (over) return;
    stand.card = t.points ? t : stand.card || t;
    const u = new URL(link.url), mine = new window.WebSocket(`${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}/v1/live/${id}/live?ticket=${t.ticket}`);
    ws = mine;
    await new Promise((ok, no) => {
      const late = setTimeout(() => mine.close(), 12000);
      mine.onmessage = (e) => {
        let m = null;
        try {
          m = JSON.parse(e.data);
        } catch {
          return;
        }
        if (mine !== ws || !m || typeof m !== 'object') return;
        heard = performance.now();
        if (typeof m.c === 'number') {
          // (the quickest answer tells the time best)
          const trip = heard - m.c;
          if (trip <= best + 5) [best, off] = [Math.min(best, trip), m.now + trip / 2 - heard];
          return;
        }
        if (m.you) {
          clearTimeout(late);
          tries = 0;
          stand.hello = m; // (nobody listens yet the first time)
          stand.connected = true;
          if (best === Infinity) off = m.now - heard;
          for (const d of [0, 400, 900]) setTimeout(clock, d);
          tell('link', true);
          ok();
        }
        tell('news', m);
      };
      mine.onclose = (e) => {
        clearTimeout(late);
        const was = stand.connected;
        if (mine === ws) ws = null;
        stand.connected = false;
        no(new Error(e.reason || `Le serveur des clans ne répond pas (${e.code}).`));
        if (over) return;
        if (ENDS.includes(e.code)) return end(e.reason);
        if (was) tell('link', false);
        if (stand.kept) again();
      };
    });
  }
  function again() {
    clearTimeout(wait);
    if (over) return;
    wait = setTimeout(() => {
      enter().catch((e) => {
        // (the ride is over, or it is not shown to me any more)
        if (/ne roule plus|n’est plus montrée|n’est relié|suspendu/.test(e.message)) return end(e.message);
        if (!ws) again();
      });
      tries++;
    }, WAITS[Math.min(tries, WAITS.length - 1)] * 1000);
  }
  function say(m) {
    if (!ws || !stand.connected || ws.readyState !== 1 || ws.bufferedAmount > 6000) return false;
    ws.send(JSON.stringify(m));
    return true;
  }
  function clock() {
    asked = performance.now();
    say({ c: Math.round(asked * 10) / 10 });
  }
  function close() {
    over = true;
    clearTimeout(wait);
    clearInterval(watch);
    stand.connected = false;
    if (ws) ws.close();
  }

  try {
    await enter();
  } catch (e) {
    if (!patient || over) throw e;
    again();
  }
  stand.kept = true;
  // (a connection that died without a word)
  watch = setInterval(() => {
    if (!ws || !stand.connected) return;
    const t = performance.now();
    if (t - heard > 40000) ws.close();
    else if (t - asked > 15000) clock();
  }, 5000);
  return stand;
}
