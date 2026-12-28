// The stand beside the road of one rider: they say where they are, those who watch see it
// and send emojis. As in room.js nothing is kept: all it knows hangs on the connections.
//   from the rider: { p: [metres on the road shown, m/s, turns a minute, state, watts or null,
//     beats or null], m: metres ridden, sec, h: 1 the place stays private + 2 on the way back }, { bye: 1 }
//   from who watches: { e: number of an emoji }; from both: { c: clock }
//   to the rider: { eyes }, { e: [name, shirt, emoji] }, { c, now }
//   to who watches: { you, now, on, eyes, at }, { on }, { eyes }, { now, at }, { e }, { end }, { c, now }
export const MOST_EYES = 30, EMOJIS = 12;
const FAST = 300, BURST = 5, REFILL = 700; // ms between two places; emojis at once; ms for one more

const say = (x, m) => {
  try {
    x.send(typeof m === 'string' ? m : JSON.stringify(m));
  } catch {
    /* gone: its end is announced on its own */
  }
};
const inside = (all) => all.filter((x) => x.data && !x.data.gone);
const isNum = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
const maybe = (v, lo, hi) => v === null || isNum(v, lo, hi);
const riderOf = (list) => list.find((x) => x.data.stand === 'rider');
const eyesOf = (list) => list.filter((x) => x.data.stand === 'eye').map((x) => [x.data.name, x.data.shirt]);
function count(list) {
  const news = JSON.stringify({ eyes: eyesOf(list) });
  for (const o of list) say(o, news);
}

export function enter(all, x, who, now) {
  const others = inside(all).filter((o) => o !== x), old = others.find((o) => o.data.member === who.member), rest = others.filter((o) => o !== old);
  if (who.stand === 'eye' && eyesOf(rest).length >= MOST_EYES) return x.close(4003, 'Il y a déjà trop de monde au bord de la route.');
  // (the rider again, after a lost connection: the last place is still true)
  x.data = { ...who, at: who.stand === 'rider' && old ? old.data.at : null, last: 0, left: BURST, fed: now };
  if (old) {
    old.data = { ...old.data, gone: true };
    old.close(4001, 'Vous êtes entré ailleurs.');
  }
  const list = [...rest, x], rider = riderOf(list);
  say(x, who.stand === 'eye' ? { you: 1, now, on: rider ? 1 : 0, at: rider ? rider.data.at : null } : { you: 1, now });
  if (who.stand === 'rider') for (const o of rest) say(o, { on: 1 });
  count(list);
}

export function hear(all, x, text, now) {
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
  const list = inside(all);
  if (d.stand === 'eye') {
    if (!m || !(Number.isInteger(m.e) && isNum(m.e, 0, EMOJIS - 1))) return x.close(4002, 'Message refusé.');
    const left = Math.min(BURST, d.left + (now - d.fed) / REFILL);
    if (left < 1) return; // (too many: this one is lost, nobody is put out)
    x.data = { ...d, left: left - 1, fed: now };
    const news = JSON.stringify({ e: [d.name, d.shirt, m.e] });
    for (const o of list) if (o.data.member !== d.member) say(o, news);
    return;
  }
  if (m && m.bye) {
    for (const o of list) if (o.data.stand === 'eye') say(o, { end: 1 });
    return;
  }
  const p = m && m.p;
  if (!Array.isArray(p) || p.length !== 6 || !isNum(p[0], 0, 5e6) || !isNum(p[1], 0, 45) || !isNum(p[2], 0, 250) || ![0, 1, 2, 3].includes(p[3]) || !maybe(p[4], 0, 3000) || !maybe(p[5], 20, 260) || !isNum(m.m, 0, 5e6) || !isNum(m.sec, 0, 1e6) || ![undefined, 0, 1, 2, 3].includes(m.h)) return x.close(4002, 'Message refusé.');
  if (now - d.last < FAST && d.at && p[3] === d.at[3]) return;
  const at = [...p, Math.round(m.m), Math.round(m.sec), m.h || 0, now];
  x.data = { ...d, at, last: now };
  const news = JSON.stringify({ now, at });
  for (const o of list) if (o.data.stand === 'eye') say(o, news);
}

export function gone(all, x) {
  const d = x.data;
  if (!d || d.gone) return;
  x.data = { ...d, gone: true };
  const list = inside(all).filter((o) => o !== x);
  if (d.stand === 'rider') for (const o of list) say(o, { on: 0 });
  else count(list);
}
