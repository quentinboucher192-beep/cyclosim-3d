// What waits for me on the server of the clans: how many messages, news and requests.
// Asked for now and then while the application is open, and announced once.
import { app } from '../ctx.js';
import { api } from '../api.js';
import { state } from '../state.js';
import { dateFormat } from '../ui/format.js';
import { toast } from '../ui/dom.js';
import * as group from './group.js';

const NONE = { talks: 0, chat: 0, news: 0, asks: 0, notes: 0 };
let now = { ...NONE }, since = 0, timer = 0, every = 60, busy = null, open = null, started = false, said = [];
const subs = new Set();
export const waiting = () => now;
export const total = (v = now) => v.talks + v.chat + v.news + v.asks + v.notes;
export function onInbox(cb) {
  subs.add(cb);
  return () => subs.delete(cb);
}
// The conversation on the screen ('clan' or the key of a rider): never announced
export function reading(key) {
  open = key;
  if (key) for (const away of said.splice(0)) away(); // (what was announced is on the screen now)
}
export const tells = () => ({ on: true, ride: true, ...state.settings.cloudTell });

const riding = () => {
  const s = document.getElementById('shell');
  return !!s && s.style.display === 'none';
};
const clock = dateFormat({ weekday: 'long', hour: '2-digit', minute: '2-digit' });
// « 1766671200000 Tour du lac »: a ride, its time then its route
export const meetWords = (words) => {
  const m = /^(\d{10,15}) (.*)$/s.exec(words || '');
  return m ? { at: +m[1], name: m[2] } : { at: 0, name: words || '' };
};
export function newsText(x, what = x.what || x.kind) {
  const n = x.name || 'Quelqu’un';
  if (what === 'meet') {
    const { at, name } = meetWords(x.words);
    return `${n} propose de rouler ensemble : « ${name} »${at ? `, ${clock(new Date(at))}` : ''}.`;
  }
  return {
    in: `${n} rejoint le clan.`, out: `${n} quitte le clan.`, gone: `${n} ne fait plus partie du clan.`,
    chief: `${n} dirige maintenant le clan.`, deputy: `${n} aide maintenant à gérer le clan.`, member: `${n} n’aide plus à gérer le clan.`,
    route: `${n} partage le parcours « ${x.words} ».`, segment: `${n} partage le segment « ${x.words} ».`, say: `${n} annonce : ${x.words}`,
  }[what] || `${n} : ${x.words}`;
}
const short = (s, n = 140) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const lineOf = (x) => ({
  talk: () => [`Message de ${x.name}`, short(x.words), { page: 'messages', who: x.member }],
  chat: () => [`${x.name}, au clan`, short(x.words), { page: 'messages', who: 'clan' }],
  news: () => ['Mon clan', short(newsText(x)), { page: x.what === 'meet' ? 'meets' : 'clan' }],
  ask: () => ['Mon clan', `${x.name} demande à entrer.`, { page: 'clan' }],
  note: () => ['Clans', short(x.words), { page: 'clan' }],
})[x.kind]();

export async function show(to) {
  (await import('../screens/friends.js')).goTo(to);
  await app.navigate('friends');
}
function announce(list) {
  const t = tells(), ride = riding();
  const fresh = list.filter((x) => !(open && !ride && document.hasFocus() && ((x.kind === 'chat' && open === 'clan') || (x.kind === 'talk' && open === x.member))));
  if (!t.on || (ride && !t.ride) || !fresh.length) return;
  // (several of one kind: one line is enough)
  const few = fresh.length > 3 ? [[`${fresh.length} nouveautés`, 'Des messages et des nouvelles vous attendent dans « Clans ».', { page: fresh.some((x) => x.kind === 'talk' || x.kind === 'chat') ? 'messages' : 'clan' }]] : fresh.map(lineOf);
  for (const [title, text, to] of few) {
    const away = toast(`${title} : ${text}`, 'info', ride ? 9000 : 8000, ride ? null : { label: 'Voir', run: () => void show(to).catch((e) => toast(e.message, 'error')) });
    if (typeof away === 'function') said = [...said.slice(-9), away];
  }
  if (!document.hasFocus()) void api.app.tell({ title: few[0][0], text: few.length > 1 ? `${few[0][1]} (+ ${few.length - 1})` : few[0][1] }).catch(() => {});
}

// One question to the server. Whoever has no account, or no Internet, sees nothing of it.
export function look() {
  return (busy ||= ask().finally(() => {
    busy = null;
    if (started) next();
  }));
}
async function ask() {
  try {
    if (!(await group.where()).joined) return set({ ...NONE });
    const r = await group.call('GET', `inbox${since ? `?since=${since}` : ''}`), was = since;
    since = r.now;
    every = r.every || 60;
    set({ talks: r.talks, chat: r.chat, news: r.news, asks: r.asks, notes: r.notes });
    if (was && r.last && r.last.length) announce(r.last);
    // (somebody of my clan begins to ride and lets us watch)
    if (was && r.riding && r.riding.length && tells().on && !riding()) {
      const x = r.riding[0];
      toast(`${x.name} roule en ce moment : « ${x.route} ».`, 'info', 10000, { label: 'Regarder', run: () => app.openWatch(x.id) });
    }
  } catch (e) {
    // (removed from the server: nothing waits any more)
    if (!(await group.where(true).catch(() => ({}))).joined) set({ ...NONE });
    else console.warn('inbox', e.message);
  }
}
function set(v) {
  const same = Object.keys(NONE).every((k) => now[k] === v[k]);
  now = v;
  if (!same) for (const cb of subs) cb(now);
}
const next = () => {
  clearTimeout(timer);
  // (five times less often behind other windows)
  timer = setTimeout(() => void look(), every * 1000 * (document.hidden ? 5 : 1));
};
export function start(ms = 6000) {
  started = true;
  timer = setTimeout(() => void look(), ms);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - since > every * 1000) void look();
  });
}
