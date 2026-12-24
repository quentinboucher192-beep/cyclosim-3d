// The room of a ride: who is there, and where each of them is, once a second. It keeps
// nothing: all it knows hangs on the connections (data), so it may be put to sleep
// between two messages. The same code runs at Cloudflare (index.js) and on Node (node.js).
//   all: the connections, each { data, send(text), close(code, why) }
//   from a rider: { p: [metres, m/s, turns a minute, state], from, sec } or { c: clock }
//   to a rider: { you, now, who, all }, { in }, { out }, { now, all }, { c, now }
export const MOST_IN = 50;
const BEAT = 900, FAST = 300; // ms between two lists; between two positions of one rider
export const STATES = 4; // 0 at the start, 1 rides, 2 on pause, 3 arrived

const say = (x, m) => {
  try {
    x.send(typeof m === 'string' ? m : JSON.stringify(m));
  } catch {
    /* gone: its end is announced on its own */
  }
};
const card = ({ k, name, shirt, tag }) => [k, name, shirt, tag];
const place = ({ k, p, at, from, sec }) => [k, ...p, at, from, sec];
const inside = (all) => all.filter((x) => x.data && !x.data.gone);
const isNum = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;

export function enter(all, x, who, now) {
  const others = inside(all).filter((o) => o !== x);
  const old = others.find((o) => o.data.member === who.member), rest = others.filter((o) => o !== old);
  if (rest.length >= MOST_IN) return x.close(4003, 'Cette sortie est complète.');
  const taken = new Set(rest.map((o) => o.data.k));
  let k = old ? old.data.k : 0;
  while (taken.has(k)) k++;
  // (the same person again: a connection that was lost, or another computer)
  x.data = { k, ...who, p: old ? old.data.p : [0, 0, 0, 0], at: now, from: old ? old.data.from : 0, sec: old ? old.data.sec : 0, last: 0 };
  if (old) {
    old.data = { ...old.data, gone: true };
    old.close(4001, 'Vous êtes entré ailleurs.');
  }
  say(x, { you: k, now, who: [...rest, x].map((o) => card(o.data)), all: rest.map((o) => place(o.data)) });
  const news = JSON.stringify({ in: card(x.data) });
  for (const o of rest) say(o, news);
}

// memory: { beat }, lost without harm
export function hear(all, x, text, now, memory) {
  const d = x.data;
  if (!d || d.gone) return;
  if (now > d.until) return x.close(4000, 'Cette sortie est finie.');
  if (typeof text !== 'string' || text.length > 200) return x.close(4002, 'Message refusé.');
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return x.close(4002, 'Message refusé.');
  }
  if (m && isNum(m.c, 0, 1e15)) return say(x, { c: m.c, now });
  const p = m && m.p;
  if (!Array.isArray(p) || p.length !== 4 || !isNum(p[0], 0, 5e6) || !isNum(p[1], 0, 45) || !isNum(p[2], 0, 250) || !(Number.isInteger(p[3]) && isNum(p[3], 0, STATES - 1))) return x.close(4002, 'Message refusé.');
  if (now - d.last < FAST && p[3] === d.p[3]) return;
  x.data = { ...d, p, at: now, last: now, from: isNum(m.from, 0, 5e6) ? m.from : 0, sec: p[3] === 3 && isNum(m.sec, 1, 1e6) ? m.sec : 0 };
  if (now - (memory.beat || 0) < BEAT && p[3] === d.p[3]) return;
  memory.beat = now;
  const list = inside(all), news = JSON.stringify({ now, all: list.map((o) => place(o.data)) });
  for (const o of list) say(o, news);
}

export function gone(all, x) {
  const d = x.data;
  if (!d || d.gone) return;
  x.data = { ...d, gone: true };
  for (const o of inside(all)) if (o !== x) say(o, { out: d.k });
}
