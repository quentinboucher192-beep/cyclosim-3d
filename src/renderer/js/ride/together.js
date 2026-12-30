// Riding with others, live, on the screen: the closest ones on the road, a name over
// each, everybody's place in a list, the start given to all at the same moment.
// (Where they are: peloton.js; the connection: cloud/live.js)
import { Pack } from '../sim/pack.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum, fmtTime } from '../ui/format.js';
import { animCadence } from '../world/world.js';
import { talkBar } from './talkbar.js';

const SIDES = [-1, 1, -1.9, -2.7, -3.5, -4.3], // (the riders of the computer: beside me)
  SHOWN = { low: 5, medium: 7, high: 9 }, RACE = { low: 3, medium: 4, high: 6 };
const ROWS = 9, WATTS = 180; // (only for the way they move: nobody's power is sent)
const place = (n) => (n === 1 ? '1er' : `${n}e`);
const gap = (m) => `${m > 0 ? '+' : '−'}${Math.abs(m) < 1000 ? `${Math.round(Math.abs(m))} m` : `${fmtNum(Math.abs(m) / 1000, 1)} km`}`;

// from: where I came in (m), when the others had left already
export function startTogether(root, live, { from = 0, name, shirt, quality }) {
  const P = live.others, hud = root.querySelector('.hud'), most = (live.virtual ? RACE : SHOWN)[quality] || 4;
  const slots = Array.from({ length: most }, () => ({ k: null, hold: 0 }));
  hud.insertAdjacentHTML('afterbegin', `<div class="rv-tags">${slots.map(() => '<div class="rv-tag" hidden><b></b></div>').join('')}</div>
    <div class="glass hud-rivals hud-pack"><div class="muted small">${icon('users', 14)} <span id="tgHead"></span></div><div id="tgRows"></div><div class="tg-draft" id="tgDraft" hidden></div></div>`);
  // the voices: only with real people
  const talk = live.voice ? talkBar(hud.querySelector('.hud-pack'), live) : null;
  const tags = [...hud.querySelectorAll('.rv-tag')], $ = (s) => hud.querySelector(s);
  const pack = new Pack();
  let draft = null, follows = 0, told = 0, aside = 0,  wind = 0, blown = '';
  let mine = { s: from, state: 0, sec: 0, from, name, shirt }, asked = 0, busy = false, drawn = '', off = false;
  const looks = (n) => slots.slice(0, n).map((q) => ({ jersey: (P.riders.get(q.k) || {}).shirt || '#9aa7c7' }));
  // the closest ones; who has a place on the road keeps it as long as possible
  const choose = () => {
    // (those behind me are seldom seen: the ones in front first)
    const far = (r) => (r.shown > mine.s - 4 ? Math.abs(r.shown - mine.s) : (mine.s - r.shown) * 2.5);
    const near = P.others.filter((r) => r.shown !== null).sort((a, b) => far(a) - far(b)).slice(0, most), want = new Set(near.map((r) => r.k));
    let changed = false;
    for (const q of slots) if (q.k !== null && !want.has(q.k)) q.k = null;
    for (const r of near) {
      if (slots.some((q) => q.k === r.k)) continue;
      const q = slots.find((x) => x.k === null);
      Object.assign(q, { k: r.k, hold: 2, side: null }); // (away for two pictures: it does not fly from one place to the other)
      changed = true;
    }
    return changed;
  };
  const onIn = (e) => toast(`${e.detail[1]} arrive.`, 'info', 3000);
  const onLink = (e) => toast(e.detail ? 'Les autres sont de nouveau là.' : 'Connexion perdue : vous continuez, les autres reviennent dès que possible.', e.detail ? 'ok' : 'warn', 6000);
  const onEnd = (e) => {
    off = true;
    toast(e.detail || 'La sortie ensemble est finie.', 'info', 8000);
  };
  live.on.addEventListener('in', onIn);
  live.on.addEventListener('link', onLink);
  const onAttack = (e) => toast(`${e.detail} attaque !`, 'warn', 3500);
  live.on.addEventListener('end', onEnd);
  live.on.addEventListener('attack', onAttack);
  // (another breakaway, once caught)
  $('#tgRows').addEventListener('click', (e) => e.target.closest('[data-again]') && live.again(mine.s));
  // (the list is written again all the time: at the press, not at the click)
  if (talk) $('#tgRows').addEventListener('pointerdown', (e) => e.target.closest('[data-hush]') && talk.hush(+e.target.closest('[data-hush]').dataset.hush));
  // the watts that are enough here, and those that would be needed alone
  const holds = (d) => (d.past ? 'Vous dépassez' : d.alone < 5 ? 'Ça descend : pas besoin de pédaler' : d.alone - d.need < 4 ? '' : `${d.need} W suffisent, ${d.alone} W sans abri`);
  choose();
  return {
    talk,
    // seconds before the start given to everybody; 0: it was given
    get left() {
      return Math.max(0, (live.at - live.time()) / 1000);
    },
    // my place among those who ride
    get place() {
      return P.order(mine).findIndex((r) => r.mine) + 1;
    },
    get many() {
      return P.others.length + 1;
    },
    // everybody, the first one first (for the spectator screen, ride/onair.js)
    get everybody() {
      return { rows: P.order(mine), from, chase: !!live.card };
    },
    get sec() {
      return mine.sec;
    },
    // how many riders are made with the landscape
    looks: () => {
      choose();
      return looks(Math.min(most, Math.max(1, P.others.length)));
    },
    // ten times a second, with or without the 3D: where I am at this very moment.
    // how: { w: my watts, phys, grade, altitude }, room: on each side of me (rightside.js)
    tell(s, speed, cadence, state, how, room) {
      if (mine.state !== 3) mine = { ...mine, s: s + from, state };
      const t = performance.now(), dt = told ? Math.min(0.5, (t - told) / 1000) : 0;
      told = t;
      P.step(live.here());
      // (real people only: nobody hides behind a rider of the computer)
      const real = !live.virtual && live.connected && !off;
      draft = real ? pack.step(dt, { k: P.me, s: mine.s, v: speed, riding: state === 1, ...how }, P.others, room) : null;
      if (!off) live.put([mine.s, state === 1 ? speed : 0, state === 1 ? cadence || 0 : 0, mine.state], { from, sec: mine.sec, ...(real ? { t: Math.round(live.time()), x: Math.round(pack.x * 100) / 100 } : {}) }, false, P.others.some((r) => r.shown !== null && r.state === 1 && Math.abs(r.shown - mine.s) < 80));
      // (one late message must not cost a record: a whole second behind somebody, then it counts)
      if (!draft || !draft.behind) follows = t;
      else if (t - follows < 1000) draft = null;
    },
    // who is in front of me and what it saves (sim/draft.js), or null
    get draft() {
      return draft;
    },
    // for each picture, after world.update()
    move(world, dt) {
      P.step(live.here());
      aside += (pack.x - aside) * (1 - Math.exp(-dt * 5));
      world.aside = live.virtual ? 0 : aside;
      const changed = choose(), n = Math.min(most, P.others.length);
      if (!world.ghosts && !n) return;
      // one more comes, or one takes the place of another: its colours, made a little at a time
      if (!busy && (changed || asked < n)) {
        busy = true;
        asked = Math.max(asked, n);
        world.setGhosts(looks(Math.max(asked, world.ghosts ? world.ghosts.list.length : 0))).catch((e) => console.warn('ghosts', e)).finally(() => {
          busy = false;
          if (world.ghosts) world.ghosts.opacity = 1;
        });
      }
      if (!world.ghosts) return;
      world.ghosts.move(slots.map((q, i) => {
        const r = P.riders.get(q.k), hidden = !r || q.hold-- > 0 || r.jumped || r.state === 3;
        const at = r ? r.shown - from : -1;
        const to = live.virtual ? SIDES[i] : r ? r.x || 0 : 0;
        q.side = !live.virtual || q.side == null || hidden ? to : q.side + Math.max(-dt * 1.6, Math.min(dt * 1.6, to - q.side));
        return { s: Math.max(0, at), side: q.side, speed: r && r.state === 1 ? r.v : 0, cadence: r && r.state === 1 && r.v > 0.5 ? animCadence(r.c || 0, WATTS) : 0, power: WATTS, heart: null, shown: hidden || at < 0 ? 0 : 1 };
      }), dt);
    },
    // after world.render()
    names(world) {
      const at = world && world.ghosts ? world.ghosts.places() : [];
      // (one behind the other: the name of who is farther goes above)
      const put = [], order = tags.map((_, i) => i).sort((a, b) => ((at[a] || {}).far ?? 1e9) - ((at[b] || {}).far ?? 1e9));
      order.forEach((i) => {
        const el = tags[i];
        const p = at[i], r = P.riders.get(slots[i].k), on = !!r && !!r.name && !!p && p.shown > 0.05 && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1;
        if (el.hidden === on) el.hidden = !on;
        if (r && el.firstChild.textContent !== r.name) {
          el.firstChild.textContent = r.name;
          el.style.setProperty('--k', r.shirt);
        }
        if (!on) return;
        if (talk) el.classList.toggle('says', talk.says(r.k));
        const x = p.x * hud.clientWidth, wide = 3.9 * r.name.length + 9;
        let y = p.y * hud.clientHeight;
        for (const q of put) if (Math.abs(q.x - x) < q.wide + wide && y > q.y - 25 && y < q.y + 25) y = q.y - 25;
        put.push({ x, y, wide });
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      });
    },
    // the list, ten times a second at most. saved: { save, watts } of the ride
    figures(saved = null) {
      const t = performance.now();
      if (!live.card && t - wind > 500) {
        wind = t;
        const d = draft, m = (v) => `${Math.max(1, Math.round(v))} m`;
        let html = '';
        if (d && d.behind && d.gap < 10 && saved && saved.save >= 0.01) html = `<b>Aspiration : −${Math.round(saved.save * 100)} %, ${Math.round(saved.watts)} W gagnés</b><small>${d.gap < 3.5 && d.save > 0.2 ? 'Dans la roue de' : 'Derrière'} ${esc(d.name)}, à ${m(d.gap)}</small><small>${holds(d)}</small>`;
        else if (d && d.behind) html = `<b class="off">${esc(d.name)} est à ${m(d.gap)}</b><small>Aspiration à moins de 10 m</small>`;
        else if (d && d.wheels) html = `<b class="off">Vous menez</b><small>${d.wheels > 1 ? `${d.wheels} personnes dans votre roue` : `${esc(d.wheel)} dans votre roue`}</small>`;
        if (html !== blown) $('#tgDraft').innerHTML = blown = html;
        if ($('#tgDraft').hidden === !!html) $('#tgDraft').hidden = !html;
      }
      if (live.card) {
        const html = live.card();
        if (html !== drawn) $('#tgRows').innerHTML = drawn = html;
        if ($('#tgHead').textContent !== live.title) $('#tgHead').textContent = live.title;
        return;
      }
      const all = P.order(mine), at = all.findIndex((r) => r.mine), first = Math.max(0, Math.min(at - (ROWS >> 1), all.length - ROWS));
      const html = all.slice(first, first + ROWS).map((r, i) => {
        const say = r.state === 3 ? (r.from > 0 ? 'à l’arrivée' : fmtTime(r.sec)) : r.mine ? (r.state === 2 ? 'en pause' : '') : r.quiet ? '…' : r.state === 0 ? 'au départ' : r.state === 2 ? 'en pause' : gap(r.s - mine.s);
        return `<div class="rv-row${r.mine ? ' me' : ''}${talk && talk.says(r.mine ? 'me' : r.k) ? ' says' : ''}"><small>${first + i + 1}</small><i style="background:${esc(r.shirt)}"></i><span>${esc(r.name)}</span>${talk && !r.mine ? talk.mark(r) : ''}<b class="${r.mine || r.state !== 1 ? '' : r.s > mine.s ? 'down' : 'up'}">${say}</b></div>`;
      }).join('');
      if (html !== drawn) $('#tgRows').innerHTML = drawn = html;
      const head = !live.connected ? 'Connexion perdue…' : all.length === 1 ? 'Personne d’autre pour l’instant' : live.virtual ? `Course · ${P.order(mine).findIndex((r) => r.mine) + 1}${at ? 'e' : 'er'} sur ${all.length}` : `${all.length} sur la route`;
      if ($('#tgHead').textContent !== head) $('#tgHead').textContent = head;
    },
    // I am at the end of the route
    arrived(total) {
      if (mine.state === 3) return '';
      mine = { ...mine, s: total + from, state: 3, sec: Math.max(1, Math.round((live.time() - live.at) / 100) / 10) };
      live.put([mine.s, 0, 0, 3], { from, sec: mine.sec }, true);
      const all = P.order(mine), n = all.findIndex((r) => r.mine) + 1;
      return live.card || from > 0 || all.length < 2 ? '' : `Vous arrivez ${place(n)} sur ${all.length}, ${fmtTime(mine.sec)} après le départ.`;
    },
    close() {
      if (talk) talk.close();
      live.on.removeEventListener('in', onIn);
      live.on.removeEventListener('link', onLink);
      live.on.removeEventListener('end', onEnd);
      live.on.removeEventListener('attack', onAttack);
      live.close();
    },
  };
}
