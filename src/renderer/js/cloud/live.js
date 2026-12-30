// The connection to the room of a ride (serveur/src/room.js). When it is lost it is
// made again, for as long as the ride lasts; the ride itself never waits for it.
import { Peloton } from '../ride/peloton.js';
import * as group from './group.js';

const EVERY = 1000, NEAR = 450, WAITS = [1, 2, 4, 8, 15, 30]; // ms between two positions, the same with somebody around; s before each new try

export async function openLive(id) {
  const link = await group.where(), others = new Peloton(), on = new EventTarget(), here = () => performance.timeOrigin + performance.now();
  let ws = null, over = false, asked = 0, first = 0, tries = 0, last = null, sent = 0, wait = 0, watch = 0, heard = 0;
  const say = (type, detail) => on.dispatchEvent(new CustomEvent(type, { detail }));
  const live = { id, others, on, at: 0, laps: 1, route: null, connected: false, here, time: () => others.time(here()), put, close, say: speak, voice, onVoice: null };

  async function enter() {
    const t = await group.call('POST', `meets/${id}/enter`, {});
    Object.assign(live, { at: t.at, laps: t.laps, route: t.route });
    if (over) return;
    const u = new URL(link.url), mine = new window.WebSocket(`${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}/v1/meets/${id}/live?ticket=${t.ticket}`);
    ws = mine;
    mine.binaryType = 'arraybuffer';
    await new Promise((ok, no) => {
      const late = setTimeout(() => mine.close(), 12000);
      mine.onmessage = (e) => {
        if (typeof e.data !== 'string') {
          if (mine === ws && live.onVoice) live.onVoice(new Uint8Array(e.data));
          return;
        }
        let m = null;
        try {
          m = JSON.parse(e.data);
        } catch {
          return;
        }
        if (mine !== ws || !m) return;
        heard = performance.now();
        if (typeof m.c === 'number') others.sync(m.now, performance.now() - m.c, here());
        else others.take(m, here());
        if (m.who) {
          clearTimeout(late);
          tries = 0;
          live.connected = true;
          // (what time is it there? A few times now, then once in a while)
          first = 6;
          ask();
          if (last) mine.send(last);
          say('link', true);
          ok();
        }
        if (m.ears) say('ears', m.ears);
        if (m.in) say('in', m.in);
        if ('out' in m) say('out', m.out);
        say('news');
      };
      mine.onclose = (e) => {
        clearTimeout(late);
        const was = live.connected;
        if (mine === ws) ws = null;
        live.connected = false;
        no(new Error(e.reason || 'La sortie ensemble ne répond pas.'));
        if (over) return;
        // 4000: it is over; 4001: I came in from another computer; 4003: full
        if ([4000, 4001, 4003].includes(e.code)) return void ((over = true), clearInterval(watch), say('end', e.reason));
        if (was) say('link', false);
        if (live.kept) again();
      };
    });
  }
  function again() {
    clearTimeout(wait);
    if (over) return;
    wait = setTimeout(() => {
      const n = tries;
      enter().catch((e) => {
        // (cancelled, or the account is gone: there is nothing to come back to)
        if (/n’existe plus|n’est plus relié|suspendu/.test(e.message)) return void ((over = true), clearInterval(watch), say('end', e.message));
        if (tries === n && !ws) again();
      });
      tries++;
    }, WAITS[Math.min(tries, WAITS.length - 1)] * 1000);
  }
  // What time is it at the server? (peloton.js)
  function ask() {
    clearTimeout(asked);
    if (over || !ws || !live.connected || ws.readyState !== 1) return;
    ws.send(JSON.stringify({ c: Math.round(performance.now() * 10) / 10 }));
    asked = setTimeout(ask, first-- > 0 ? 350 : 10000);
  }
  // [metres, m/s, turns a minute, state]. more: from, sec, t: when I was there (clock of the
  // server), x: metres to the right of the middle of my lane. near: somebody is around
  function put(p, more = {}, now = false, near = false) {
    last = JSON.stringify({ p: [Math.round(p[0] * 100) / 100, Math.round(Math.min(45, Math.max(0, p[1])) * 100) / 100, Math.round(Math.min(250, Math.max(0, p[2] || 0))), p[3]], ...more });
    const t = performance.now();
    if (!now && t - sent < (near ? NEAR : EVERY)) return;
    sent = t;
    if (ws && live.connected && ws.readyState === 1) ws.send(last);
  }
  // something else than where I am, said once
  function speak(m) {
    if (ws && live.connected && ws.readyState === 1) ws.send(JSON.stringify(m));
  }
  // A packet of my voice: dropped rather than late (the positions pass first) -> did it leave?
  function voice(bytes) {
    if (!ws || !live.connected || ws.readyState !== 1 || ws.bufferedAmount > 6000) return false;
    ws.send(bytes);
    return true;
  }
  function close() {
    over = true;
    clearTimeout(wait);
    clearTimeout(asked);
    clearInterval(watch);
    if (ws) ws.close();
  }

  await enter();
  live.kept = true;
  // (a connection that died without a word: the others, or the clock, are always heard)
  watch = setInterval(() => {
    if (!ws || !live.connected) return;
    if (performance.now() - heard > 25000) ws.close();
    else if (performance.now() - heard > 8000) ask();
  }, 4000);
  return live;
}
