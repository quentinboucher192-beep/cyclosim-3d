// Every screen of the application, all the time it is open. For each one: its
// openings and what they were spent on, the answers to clicks and keys, the
// long pictures, the scrolling, the calls to the main process, the memory and
// the processor. It adds up (days.js): never what was done, nor on what.
//
// Nothing runs by itself here: the page tells what happens (pagewatch.js), and
// one timer looks at the memory once a minute at most. The rides and the
// replays have their own recorder, much finer: nothing is noted meanwhile.
import { put, tenth } from './dist.js';
import { newDay, newScreen, joinDays, mend, more, parts, tally, trim, hardest } from './days.js';
import { calls, waits } from './calls.js';

export const SLOW_CLICK = 200; // ms
export const BLOCK = 100; // a freeze is kept with its functions from here on (ms)
const LOOK = 4000; // the functions are looked at that long after the last gesture (ms, see stacks.js)
const NAMED_CLICK = 100; // the control is noted from here on
const LATE = 10e3; // the browser reports a picture once it is on the screen: a busy machine takes its time
const REST = 10e3, MINUTE = 60e3;
const SAVE = 40e3; // (a crash loses less than a minute)
const ASLEEP = 2 * MINUTE; // nothing here is blocked for that long: the computer slept

// ------------------------------------------- what the time was spent on ---
// Noted as they come: the calls { name, start, end }, the tasks of 50 ms and
// more { start, end } and the long pictures { start, end, layout, scripts }.
const isTask = (r) => !r.name && !r.scripts;
// app.js:10250 draw (BUTTON#q.onclick): the function, and what called it
const script = (x) => (x.where ? `${x.where} (${x.who})` : x.who);
const common = (a, b, from, to) => Math.max(0, Math.min(b, to) - Math.max(a, from));

// The time that these stretches cover between two moments.
function covered(list, from, to) {
  let sum = 0, done = from;
  for (const x of list.slice().sort((a, b) => a.start - b.start)) {
    const ms = common(x.start, x.end, done, to);
    sum += ms;
    if (ms) done = x.end;
  }
  return sum;
}

// How long an answer was awaited. A page that is busy takes it late: when it
// comes at the end of a long task, it may have been there since its start.
// tasks: the last one first.
const lastFirst = (records) => records.filter(isTask).sort((a, b) => b.start - a.start);
function awaited(c, tasks) {
  let end = c.end;
  for (const t of tasks) if (t.start < end && t.end > end - 5) end = Math.max(c.start, t.start);
  return end - c.start;
}

// The part of a task that the browser explains: a script it names, or the
// layout and the drawing of the picture (up to the end of the task).
function explained(t, pictures) {
  let scripts = 0, paint = 0, after = 0;
  for (const p of pictures) {
    const layout = p.end - p.layout;
    paint += common(layout, p.end, t.start, t.end);
    if (p.layout && layout >= t.start - 1 && p.end < t.end) after += t.end - Math.max(t.start, p.end);
    for (const x of p.scripts) scripts += common(x.start, x.start + x.ms, t.start, t.end);
  }
  return { after, rest: t.end - t.start - scripts - paint - after };
}
// It does not name what follows the answer of the main process: that call does.
const sequel = (t, asked) => {
  const c = asked.filter((x) => x.end > t.start - 2 && x.end < t.end).sort((x, y) => y.end - x.end)[0];
  return c ? 'après ' + c.name : 'autre';
};

export function spent(records, from, to) {
  const asked = records.filter((r) => r.name), pictures = records.filter((r) => r.scripts), tasks = lastFirst(records), busy = [], work = {};
  for (const c of asked) tally(work, c.name, awaited(c, tasks));
  let calcul = 0, dessin = 0;
  for (const p of pictures) {
    dessin += common(p.end - p.layout, p.end, from, to);
    busy.push({ start: p.end - p.layout, end: p.end });
    for (const x of p.scripts) {
      const end = x.start + x.ms, ms = common(x.start, end, from, to), forced = Math.min(ms, x.layout || 0);
      if (!ms) continue;
      // (a script that asks for a size makes the browser lay the page out)
      calcul += ms - forced;
      dessin += forced;
      busy.push({ start: x.start, end });
      tally(work, script(x), ms);
    }
  }
  for (const r of tasks) {
    const t = { start: Math.max(from, r.start), end: Math.min(to, r.end) };
    if (t.end <= t.start) continue;
    busy.push(t);
    const { after, rest } = explained(t, pictures);
    dessin += after;
    if (rest > 0) calcul += rest;
    if (rest > 5) tally(work, sequel(r, asked), rest);
  }
  // the time when at least one answer was awaited, and nothing else was done
  return { appels: covered([...asked, ...busy], from, to) - covered(busy, from, to), calcul, dessin, work };
}

export class ScreenWatch {
  // env: what it needs from the page. on(): is the watch wanted; now(); today();
  // frames(cb): two pictures later; after(ms, cb) and cancel(id); quiet(cb);
  // heap(): MB; nodes(): elements of the page; look() and tell(screen): the main
  // process; animations(): those that run during a second; write(key, text,
  // last); fail(e). None of its promises fails. poke(ms): the functions that run
  // are looked at for that long (stacks.js); explain(start, end, into, done):
  // which ones ran between two moments; rest(): not looked at any more; price():
  // what all this has cost since the last time.
  constructor(env) {
    this.env = env;
    this.day = newDay(env.today());
    this.known = false; // what was already written today has been read
    this.dirty = false;
    this.tab = 'demarrage';
    this.dialogs = []; // { id, key }: above the tab, the last one is in front
    this.changes = [{ id: 'demarrage', at: -Infinity }]; // what was in front, from when
    this.tickets = 0; // one for each tab asked for
    this.met = new Set(); // the screens opened since the start
    this.openings = []; // being opened, or waiting for their last long pictures
    this.recent = []; // the last calls, tasks and long pictures
    this.tasks = []; // to be explained, once the long pictures are known
    this.heard = []; // the calls, until the long tasks around them are known
    this.groups = new Map(); // clicks and keys whose times are still coming
    this.menu = []; // the clicks that opened a screen
    this.input = null; // the last click or key: { at, began, clics }
    this.asked = 0; // when something was last asked for…
    this.spent = 0; // …and the last time that opened something
    this.used = 0; // the last time that something was touched
    this.looked = 0; // the last time that the processor was looked at
    this.visit = null; // the tab shown: { id, low (memory), from }
    this.past = [null, null]; // the two visits before it
    this.launch = null; // the start of the application, until the first screen
    this.riding = this.hidden = false;
    this.lost = false; // the 3D of the ride, by the graphics card
    this.since = 0; // what began before is not counted
    this.saving = this.beating = this.closing = this.explaining = 0;
    this.gesture = null; // the last click or key: { at, name, key }
    this.moved = -Infinity; // the last time that something was scrolled
    this.blocks = []; // the last freezes: { start, end, b }
    this.alarm = -Infinity; // the last time that one of them made us look at the functions
  }

  poke(ms = LOOK) {
    if (this.live && this.env.poke) this.env.poke(ms);
  }

  get live() {
    return !this.riding && !this.hidden && this.env.on();
  }

  // Is it for this watch? In a ride, only what came before it: the browser
  // tells of the long tasks of its preparation once it has begun.
  counts(start) {
    return this.env.on() && !this.hidden && (this.riding ? start < this.since : start >= this.since);
  }

  screen(id) {
    return this.day.ecrans[id] || (this.day.ecrans[id] = newScreen());
  }

  // What was in front at a moment…
  whose(t) {
    let i = this.changes.length - 1;
    while (i > 0 && this.changes[i].at > t) i--;
    return this.changes[i].id;
  }

  // …and for most of a stretch of time: a click on the menu closes a screen and
  // begins the next one, all at once.
  mostly(from, to) {
    let id = '', best = -1;
    this.changes.forEach((c, i) => {
      const ms = common(i ? c.at : -Infinity, i + 1 < this.changes.length ? this.changes[i + 1].at : Infinity, from, to);
      if (ms > best) [id, best] = [c.id, ms];
    });
    return id;
  }

  front(now) {
    const id = this.dialogs.length ? this.dialogs[this.dialogs.length - 1].id : this.tab;
    if (this.changes[this.changes.length - 1].id === id) return;
    this.changes.push({ id, at: now });
    if (this.changes.length > 40) this.changes.shift();
    if (this.live) this.env.tell(id);
  }

  // ----------------------------------------------------------- openings ---
  // A screen is asked for. from: the time of the click, if this is its doing.
  // What it returns is for ready(): two renders can be on their way.
  open(id, from = 0) {
    const now = this.env.now(), ticket = ++this.tickets;
    if (this.riding) this.ride(false); // (nobody told that it was over)
    this.poke();
    this.leave(now);
    for (const o of this.openings.slice()) if (!o.end && !o.dialog) this.drop(o, now);
    // (a ride is prepared after its click: files to write first)
    const at = from > 0 && from <= now ? from : id === 'sortie' || id === 'replay' || id === 'apercu' ? this.cause(now) : now;
    const old = this.tab, input = this.input && this.input.at === at ? this.input : null;
    if (at < now) {
      this.spent = at;
      // the click on the menu is part of the opening, not of the clicks
      this.menu.push(at);
      if (this.menu.length > 8) this.menu.shift();
      if (input && input.clics) input.clics.n--;
      this.input = null;
    }
    this.tab = id;
    this.front(now);
    // (the 3D was lost with its graphics card and is being built again: it is
    // not the end of the ride, or not one that can be timed)
    if (!this.live || (id === 'bilan' && this.lost)) return ticket;
    // The click waited for its turn, then closed the screen that was there:
    // this one only begins now, the time before is told of the other.
    const held = from > 0 && input && old !== 'demarrage';
    const o = this.begin(id, at, held ? now : at);
    o.ticket = ticket;
    if (held) {
      o.wait = input.began - at;
      o.close = now - input.began;
      more(this.screen(old).quitter, now - at);
    }
    return ticket;
  }

  // The click that asked for what appears now, if nothing came of it yet.
  cause(now) {
    if (this.asked <= this.spent || now - this.asked > REST) return now;
    return (this.spent = this.asked);
  }

  // at: the click; from: its own start.
  begin(id, at, from, dialog = false) {
    const o = {
      id, at, from, dialog, wait: 0, close: 0, seen: 0, end: 0, gone: false, waits: false,
      start: !dialog && this.tickets === 1, // (of the application itself)
      first: !this.met.has(id),
      records: this.recent.filter((r) => (r.name ? r.start >= from - 1 : r.end > from)), // (what there was since the click, before this was known)
    };
    this.met.add(id);
    this.openings.push(o);
    return o;
  }

  set(o) {
    return this.screen(o.id).ouvertures[o.first ? 'premieres' : 'suivantes'];
  }

  // Forgotten. left: when, for one that was left before its end.
  drop(o, left = 0) {
    o.gone = true;
    this.openings = this.openings.filter((x) => x !== o);
    if (!left || !this.live || o.id === 'bilan') return; // (a ride that is not kept has no summary)
    more(this.screen(o.id).ouvertures.abandons, left - o.from);
    if (o.seen > 0) put(this.set(o).vu, o.seen - o.from);
    this.touch();
  }

  // Its content is on the page.
  seen(id) {
    const o = this.openings.find((x) => x.id === id && !x.end && !x.dialog);
    if (!o || o.seen) return;
    o.seen = -1;
    this.env.frames(() => {
      if (o.seen < 0) o.seen = this.env.now();
    });
  }

  // Everything is there: its render() is over.
  ready(id, ticket = 0) {
    const o = this.openings.find((x) => x.id === id && !x.end && !x.dialog && (!ticket || x.ticket === ticket));
    if (o) this.env.frames(() => this.finish(o));
    return !!o;
  }

  finish(o, at = this.env.now()) {
    if (o.end || o.gone) return;
    o.end = at;
    if (!(o.seen > 0) || o.seen > at) o.seen = at;
    this.env.after(LATE, () => this.count(o));
    if (!o.dialog && !this.riding) this.arrive(o.id);
  }

  count(o) {
    if (o.gone || o.counted) return;
    o.counted = true;
    this.openings = this.openings.filter((x) => x !== o);
    const ms = o.end - o.from, s = this.screen(o.id).ouvertures, set = this.set(o), { work, ...on } = spent(o.records, o.from, o.end);
    if (ms > 5 * ASLEEP) return;
    put(set.fin, ms);
    put(set.vu, o.seen - o.from);
    const all = Math.max(1, ms, on.appels + on.calcul + on.dessin);
    Object.assign(set, parts(set, { appels: on.appels / all, calcul: on.calcul / all, dessin: on.dessin / all }));
    s.attente = tenth(s.attente + o.wait);
    s.fermeture = tenth(s.fermeture + o.close);
    for (const [k, t] of Object.entries(work)) {
      const w = s.travail[k] || (s.travail[k] = [0, 0, 0]);
      w[0] += t[0];
      w[1] = tenth(w[1] + t[1]);
      w[2] = Math.max(w[2], t[2]);
    }
    if (!s.pire || ms > s.pire.ms) {
      const r = Math.round;
      s.pire = { ms: r(ms), vu: r(o.seen - o.from), premiere: o.first, attente: r(o.wait), fermeture: r(o.close), appels: r(on.appels), calcul: r(on.calcul), dessin: r(on.dessin), travail: Object.entries(work).sort((x, y) => y[1][1] - x[1][1]).slice(0, 5).map(([k, t]) => [k, t[0], r(t[1])]) };
      o.worst = s.pire;
    }
    this.opened(o, ms, s);
    if (o.start && this.launch) this.launched(o);
    this.touch();
  }

  // The functions of an opening, all of it (the loading of a 3D has its own
  // recorder, see session.js).
  opened(o, ms, s) {
    if (!this.env.explain || ms < BLOCK || /^(?:sortie|replay|apercu)$/.test(o.id)) return;
    this.env.explain(o.from, o.end, {}, (f) => {
      if (!f.pile || f.sans_releve > ms / 2) return;
      s.releves++;
      for (const [chain, t] of f.pile) tally(s.piles, chain, t);
      if (o.worst && s.pire === o.worst) Object.assign(o.worst, f);
      this.touch();
    });
  }

  // What ran during a recording of the looks (stacks.js), screen by screen.
  ran(r) {
    if (!this.env.on()) return;
    const cut = this.riding || this.hidden, from = cut ? r.from : Math.max(r.from, this.since), to = cut ? Math.min(r.to, this.since) : r.to;
    if (to - from < 1) return;
    this.changes.forEach((c, i) => {
      const a = Math.max(from, i ? c.at : -Infinity), b = Math.min(to, i + 1 < this.changes.length ? this.changes[i + 1].at : Infinity);
      if (b > a) r.add(a, b, this.screen(c.id).fonctions);
    });
    this.touch();
  }

  // ------------------------------------------------------------ freezes ---
  // What was being done at that moment.
  doing(start, end) {
    const o = this.openings.find((x) => start < (x.end || Infinity) && end > x.from), g = this.gesture;
    if (o || this.mostly(start, end) === 'demarrage') return { pendant: 'ouverture' };
    if (g && g.at < end && g.at > start - 3000) {
      const after = start - g.at;
      return { pendant: g.key ? 'touche' : 'clic', ...(g.name ? { commande: g.name } : {}), ...(after > 100 ? { apres_ms: Math.round(after) } : {}) };
    }
    if (this.moved > start - 500 && this.moved < end + 500) return { pendant: 'défilement' };
    return { pendant: 'sans geste' };
  }

  // The page was held up between these two moments: kept with its functions.
  block(start, end, what = this.doing(start, end)) {
    const id = this.mostly(start, end), s = this.screen(id);
    const b = { quand: new Date((performance.timeOrigin || 0) + start).toISOString(), ms: Math.round(end - start), ...what };
    this.blocks.push({ start, end, b });
    if (this.blocks.length > 40) this.blocks.shift();
    s.blocages = hardest([...s.blocages, b]);
    if (this.env.explain && s.blocages.includes(b)) this.env.explain(start, end, b, () => this.touch());
    // (without a gesture nobody was looking: the next ones, which often follow,
    // will be explained; not all the time, for something that comes back)
    const now = this.env.now();
    if (b.pendant !== 'sans geste' || now - this.alarm > 30e3) {
      this.alarm = now;
      this.poke();
    }
    this.touch();
    return b;
  }

  // The freezes that were kept between two moments, the longest first.
  frozen(start, end) {
    return this.blocks.filter((x) => x.start < end && x.end > start).sort((x, y) => y.b.ms - x.b.ms);
  }

  // ------------------------------------------------------------ dialogs ---
  dialog(name, key) {
    // (at the end of a ride the 3D still runs behind: its summary is what this
    // end waited for, not the dialog that the history opens)
    const now = this.env.now(), at = this.cause(now), over = this.tab === 'bilan', id = over ? 'bilan' : name;
    this.dialogs.push({ id, key });
    this.front(now);
    if (!this.live) return;
    this.poke();
    const o = over ? this.openings.find((x) => x.id === id && !x.end) : this.begin(id, at, at, true);
    if (!o) return;
    o.key = key;
    this.env.frames(() => this.settle(o));
  }

  // Some dialogs fill themselves once they are shown: they are ready when
  // nothing that was asked since is awaited any more.
  settle(o) {
    if (o.end || o.gone) return;
    const now = this.env.now();
    if (!o.seen) o.seen = now;
    if (!calls.since(o.from)) return this.finish(o);
    o.waits = true;
    // (something else is awaited for long: this one was there from the start)
    this.env.after(REST, () => o.waits && this.finish(o, o.seen));
  }

  // An answer came.
  idle() {
    for (const o of this.openings) {
      if (!o.waits || calls.since(o.from)) continue;
      o.waits = false;
      this.env.frames(() => this.settle(o));
    }
  }

  closed(key) {
    this.dialogs = this.dialogs.filter((d) => d.key !== key);
    this.front(this.env.now());
    const o = this.openings.find((x) => x.key === key && !x.end);
    if (o && o.seen > 0) this.finish(o, o.seen);
    else if (o) this.drop(o);
  }

  // ------------------------------------------------------------ calls ---
  call(name, a, b) {
    if (!this.counts(a) || b - a > 5 * ASLEEP) return;
    const c = { name, start: a, end: b, id: this.whose(a) };
    if (waits(name)) {
      tally(this.screen(c.id).appels, name, b - a);
      // (choosing a file is not work: what comes after it starts here)
      if (/^(?:files|video|music):/.test(name)) this.asked = b;
    } else {
      this.heard.push(c);
      this.note(c);
      this.later();
    }
    this.touch();
  }

  // ------------------------------------------ long tasks, long pictures ---
  task(start, ms) {
    const t = { start, end: start + ms };
    if (!this.mine(t)) return;
    this.tasks.push(t);
    this.later();
    if (ms >= BLOCK) this.block(t.start, t.end);
  }

  later() {
    if (!this.explaining) this.explaining = this.env.after(LATE, () => this.explain());
  }

  explain() {
    this.env.cancel(this.explaining);
    this.explaining = 0;
    const pictures = this.recent.filter((r) => r.scripts), asked = this.recent.filter((r) => r.name);
    for (const t of this.tasks.splice(0)) {
      const { rest } = explained(t, pictures);
      if (rest > 5) tally(this.screen(this.mostly(t.start, t.end)).images.fonctions, sequel(t, asked), rest);
    }
    const tasks = lastFirst(this.recent);
    for (const c of this.heard.splice(0)) tally(this.screen(c.id).appels, c.name, awaited(c, tasks));
  }

  picture(p) {
    if (!this.mine(p)) return;
    const s = this.screen(this.mostly(p.start, p.end)).images;
    s.n++;
    s.bloque = tenth(s.bloque + p.blocked);
    s.pire = Math.max(s.pire, tenth(p.end - p.start));
    for (const x of p.scripts) tally(s.fonctions, script(x), x.ms);
    if (p.layout > 5) tally(s.fonctions, 'mise en page et dessin', p.layout);
    this.touch();
  }

  // Noted for the openings. Does it also count for a screen? (What began in a
  // ride and ends after it is its closing, and the start of the next screen.)
  mine(r) {
    if (r.end - r.start > ASLEEP) return false;
    const its = this.counts(r.start);
    if (its || (this.live && r.end > this.since)) this.note(r);
    return its;
  }

  note(r) {
    const old = this.env.now() - 2 * LATE;
    this.recent.push(r);
    while (this.recent.length > 1 && (this.recent.length > 2000 || this.recent[0].end < old)) this.recent.shift();
    // (an answer that comes once a screen is open was not awaited by it)
    for (const o of this.openings) {
      const its = r.name ? !o.end && r.start >= o.from - 1 : r.end > o.from && !(o.end && r.start >= o.end);
      if (its && o.records.length < 4000) o.records.push(r);
    }
  }

  // -------------------------------------------------- clicks and keys ---
  // At once: only counted, on the screen where it was done, and once for each
  // gesture. again: the click that a key has made, a moment later.
  touched(at, again = false, name = '', key = false) {
    const now = this.env.now(), last = this.input;
    if (!again) this.gesture = { at, name, key };
    this.asked = at;
    this.used = now;
    if (again) this.input = { at, began: now, clics: last && at - last.at < 2000 ? last.clics : null };
    if (again || (last && last.at === at)) return; // (a label also clicks on its box)
    const clics = this.live ? this.screen(this.whose(now)).clics : null;
    this.input = { at, began: now, clics };
    if (!clics) return;
    clics.n++;
    this.touch();
  }

  // Then the time it took, given by the browser when it is 16 ms or more:
  // [{ id, start, ms, wait, work, name }], several for the same click.
  answers(list) {
    if (!this.live) return;
    for (const e of list) {
      if (e.start < this.since || e.ms > ASLEEP) continue;
      let g = this.groups.get(e.id);
      if (!g) this.groups.set(e.id, (g = { ms: -1, menu: false, first: e.start }));
      g.first = Math.min(g.first, e.start);
      if (this.menu.some((t) => Math.abs(t - e.start) < 1)) g.menu = true;
      if (e.ms > g.ms) Object.assign(g, e);
    }
    if (this.groups.size && !this.closing) this.closing = this.env.after(LATE, () => this.answered());
  }

  answered() {
    this.closing = 0;
    for (const g of this.groups.values()) {
      if (g.menu) continue;
      const s = this.screen(this.whose(g.first)).clics;
      put(s.d, g.ms);
      if (g.ms > SLOW_CLICK) {
        s.lents++;
        this.late(g);
      }
      if (g.ms < NAMED_CLICK) continue;
      const name = g.name || 'autre', old = s.commandes[name], t = tally(s.commandes, name, g.ms);
      // (of the slowest one: waiting for its turn, computing, drawing)
      if (!old || t[2] === tenth(g.ms)) t.splice(3, 3, Math.round(g.wait), Math.round(g.work), Math.round(Math.max(0, g.ms - g.wait - g.work)));
    }
    this.groups.clear();
    this.touch();
  }

  // An answer that was slow: the freeze that made most of it, or its whole time.
  late(g) {
    const what = { pendant: g.key ? 'touche' : 'clic', ...(g.name ? { commande: g.name } : {}) }, end = g.first + g.ms, [x] = this.frozen(g.first, end);
    if (x && x.b.pendant === 'ouverture') return; // (it is told with the screen that it opened)
    const b = x && x.b.ms >= g.ms / 2 ? Object.assign(x.b, what) : this.block(g.first, end, what);
    b.reponse_ms = Math.round(g.ms);
  }

  // ---------------------------------------------------------- scrolling ---
  // Can the smoothness be looked at? (not while a screen is still empty)
  get smooth() {
    return this.live && !this.openings.some((o) => !o.end && !(o.seen > 0));
  }

  // One movement: { ms, images, tard, saccades, perdu, pire }
  scrolled(m, at) {
    this.used = this.moved = this.env.now();
    if (!this.live || !m.images || at < this.since || m.pire > ASLEEP) return;
    const s = this.screen(this.whose(at)).defile;
    s.fois++;
    for (const k of ['ms', 'images', 'tard', 'saccades', 'perdu']) s[k] = tenth(s[k] + m[k]);
    s.pire = Math.max(s.pire, tenth(m.pire));
    if (m.pire >= BLOCK && m.long) {
      const [x] = this.frozen(...m.long);
      if (!x) this.block(...m.long, { pendant: 'défilement' });
      else if (x.b.pendant === 'sans geste') x.b.pendant = 'défilement';
    }
    this.touch();
  }

  // ----------------------------------------------- memory, processor ---
  arrive(id) {
    const v = (this.visit = { id, low: Infinity, from: this.env.now(), apart: this.apart() });
    // (counting the elements of a big page takes a few ms: not while it opens)
    this.env.quiet(() => this.live && this.visit === v && this.look(0));
    this.beat(REST);
  }

  apart = () => !!(this.env.apart && this.env.apart());

  look(moment) {
    this.measure(moment).catch((e) => this.env.fail(e));
  }

  leave(now) {
    const v = this.visit;
    this.visit = null;
    this.env.cancel(this.beating);
    if (!v || !this.live) return;
    const heap = this.env.heap();
    v.low = Math.min(v.low, heap);
    this.shown(v, now);
    this.line(v.id, 2, heap, this.env.nodes());
    // What the screen before this one left behind it: the memory here, against
    // the memory before it was opened. (One visit says nothing, the garbage is
    // collected when the browser wants: the average of many does. Nor does it when
    // the 3D of a ride is kept in one of the two.)
    const [a, b] = this.past;
    if (v.apart !== this.apart()) v.apart = NaN;
    if (a && b && v.low > 0 && a.apart === v.apart) {
      const g = this.screen(b.id).memoire.garde, kept = v.low - a.low;
      g[0]++;
      g[1] = tenth(g[1] + kept);
      g[2] = tenth(g[2] + kept * kept);
    }
    this.past = [b, v];
    this.touch();
  }

  // (it is told every ten minutes at least: more is a sleep of the computer)
  shown(v, now) {
    const ms = Math.min(now - v.from, 11 * MINUTE), s = Math.round(ms / 1000);
    v.from = now - (ms - s * 1000);
    this.screen(v.id).affiche_s += s;
    this.day.ouvert_s += s;
  }

  beat(ms) {
    this.env.cancel(this.beating);
    this.beating = this.env.after(ms, () => {
      if (!this.live || !this.visit) return;
      this.look(1);
      // (nobody there: less often)
      this.beat(this.env.now() - this.used > 10 * MINUTE ? 10 * MINUTE : MINUTE);
    });
  }

  // moment: 0 just opened, 1 shown for a while
  async measure(moment) {
    const v = this.visit, now = this.env.now(), heap = this.env.heap(), nodes = this.env.nodes();
    // (nothing touched since the last look, nothing being opened)
    const calm = moment === 1 && this.used < this.looked && !this.openings.length;
    this.looked = now;
    v.low = Math.min(v.low, heap);
    const m = this.screen(v.id).memoire;
    if (heap > 0) put(m.tas, heap);
    m.elements = [m.elements[0] + 1, m.elements[1] + nodes, Math.max(m.elements[2], nodes)];
    this.shown(v, now);
    this.touch();
    const [r, run] = await Promise.all([this.env.look(), moment ? this.env.animations() : null]);
    if (r && r.hz) this.day.hz = r.hz;
    if (r) for (const [id, o] of Object.entries(r.appels || {})) this.held(id, o);
    if (this.visit !== v || !this.live) return;
    const pc = (k) => (r && moment ? Math.round(r.proc[k].cpu * r.coeurs) : -1), mo = (k) => (r ? r.proc[k].mo : -1);
    if (r) put(m.page, r.proc.page.mo);
    if (calm && r) {
      const q = m.repos;
      q.n++;
      for (const k of ['page', 'graphique', 'principal']) q[k] += pc(k);
      q.images += run.images;
      q.css += run.css;
    }
    this.line(v.id, moment, heap, nodes, [mo('page'), mo('graphique'), mo('principal'), pc('page'), pc('graphique'), pc('principal'), run ? run.images : -1, r && moment ? r.charge : -1]);
  }

  // The time that the calls of a screen held the main process.
  held(id, channels) {
    const s = this.screen(id).principal;
    for (const [k, t] of Object.entries(channels)) {
      const o = s[k] || (s[k] = [0, 0, 0]);
      o[0] += t[0];
      o[1] = tenth(o[1] + t[1]);
      o[2] = Math.max(o[2], tenth(t[2]));
      // (until their answer was ready, and the longest: the disk, the queue)
      if (t.length > 4) {
        o[3] = tenth((o[3] || 0) + t[3]);
        o[4] = Math.max(o[4] || 0, tenth(t[4]));
      }
    }
  }

  line(id, moment, heap, nodes, after = []) {
    const d = new Date();
    this.day.memoire.push([d.getHours() * 60 + d.getMinutes(), id, moment, Math.round(heap), nodes, ...after]);
  }

  // --------------------------------------------- start of the application ---
  // l: { cree, pret, fenetre, page, code, surveille }: the moments, in ms
  launching(l) {
    this.launch = l;
  }

  launched(o) {
    const l = this.launch;
    this.launch = null;
    if (!l.cree || l.premier) return; // (the page was only reloaded; the first start of all writes the routes)
    const end = l.page + o.end, cut = l.pret_page > 0 && l.code >= l.pret_page, steps = { programme: l.pret - l.cree, fenetre: l.page - l.pret, ...(cut ? { lecture: l.pret_page, execution: l.code - l.pret_page } : { code: l.code }), reglages: l.surveille - l.code, ecran: o.end - l.surveille };
    if (!(end > l.cree) || end - l.cree > 5 * ASLEEP) return; // (the clock was set meanwhile)
    const d = this.day.demarrage;
    put(d.d, end - l.cree);
    for (const k of Object.keys(steps)) {
      steps[k] = Math.max(0, Math.round(steps[k]));
      d.etapes[k] = (d.etapes[k] || 0) + steps[k];
    }
    if (!d.pire || end - l.cree > d.pire.ms) d.pire = { ms: Math.round(end - l.cree), etapes: steps };
  }

  // ------------------------------------------- rides, hidden window ---
  ride(on) {
    if (on === this.riding) return;
    const now = this.env.now();
    this.riding = on;
    this.since = now;
    if (on) {
      this.lost = false;
      this.env.cancel(this.beating);
      this.visit = null;
      this.past = [null, null];
      // (the 3D is there again: the ride was not over)
      if (this.tab === 'bilan') {
        for (const o of this.openings.slice()) if (o.id === 'bilan' && !o.end) this.drop(o);
        this.tab = 'sortie';
        this.front(now);
      }
      for (const o of this.openings) if (!o.end && !o.dialog) this.finish(o, now); // (its first picture)
    }
    this.env.tell(on ? '' : this.whose(now));
    // (saving it, then its summary: neither the ride nor its preparation)
    if (!on && this.tab === 'sortie') this.open('bilan');
  }

  // The graphics card stopped the 3D of a ride.
  stopped() {
    this.lost = this.riding;
  }

  visible(on) {
    if (on === !this.hidden) return;
    const now = this.env.now();
    if (!on) {
      if (this.env.rest) this.env.rest();
      this.leave(now);
      for (const o of this.openings.slice()) if (!o.end) this.drop(o); // (nothing is painted: no time to give)
      this.save();
    }
    this.hidden = !on;
    if (this.riding) return;
    this.since = now;
    if (on && this.live && this.tab !== 'demarrage') this.arrive(this.tab);
  }

  // ------------------------------------------------------------- keeping ---
  // (the time this very code takes)
  paid(ms) {
    const t = this.day.outil;
    t.n++;
    t.ms = Math.round((t.ms + ms) * 1000) / 1000;
    if (ms > t.pire) t.pire = tenth(ms);
  }

  // The same for the looks at the functions: { n, ms, pire, vu_s } since the last time.
  looked_at(p) {
    const t = this.day.outil;
    t.regards += p.n;
    t.regards_ms = tenth(t.regards_ms + p.ms);
    t.regards_pire = Math.max(t.regards_pire, tenth(p.pire));
    t.vu_s = tenth(t.vu_s + p.vu_s);
  }

  // What was already written today by this version, if anything.
  resume(text) {
    if (this.known) return;
    try {
      const old = text ? mend(JSON.parse(text)) : null;
      if (old) this.day = joinDays(old, this.day);
    } finally {
      this.known = true;
    }
  }

  touch() {
    this.dirty = true;
    if (!this.saving) this.saving = this.env.after(SAVE, () => this.env.quiet(() => this.save()));
  }

  save(last = false) {
    this.env.cancel(this.saving);
    this.saving = 0;
    if (!this.dirty || !this.known) return Promise.resolve(false);
    this.dirty = false;
    if (this.env.price) this.looked_at(this.env.price());
    const day = trim(this.day), today = this.env.today(), text = JSON.stringify(day);
    day.outil.octets += text.length;
    if (today !== day.jour) {
      this.day = newDay(today, day.version);
      this.day.hz = day.hz;
      this.input = null;
    }
    return this.env.write(`${day.jour}_${day.version}`, text, last);
  }

  // What is over but still waits for the reports of the browser: counted now.
  flush() {
    for (const o of this.openings.slice()) if (o.end) this.count(o);
    if (this.explaining) this.explain();
  }

  // The window closes.
  close() {
    this.leave(this.env.now());
    this.flush();
    if (this.groups.size) this.answered();
    this.save(true);
  }

  clear() {
    const { version, hz } = this.day;
    // (what still waits to be counted was done before)
    for (const o of this.openings.slice()) if (o.end) this.drop(o);
    this.tasks = [];
    this.heard = [];
    this.blocks = [];
    this.groups.clear();
    if (this.visit) this.visit.from = this.env.now();
    this.day = newDay(this.env.today(), version);
    this.day.hz = hz;
    this.dirty = false;
    this.input = null;
    this.past = [null, null];
  }
}
