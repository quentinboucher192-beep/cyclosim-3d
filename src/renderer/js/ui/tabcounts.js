// « (3) » beside a tab of the menu: something new is there, or waits to be done. Each
// tab counts in its own way against what was there when it was last opened.
import { api } from '../api.js';
import { RECORD_DURATIONS } from '../stats/power.js';
import { state } from '../state.js';
import { loadEveryRide } from '../stats/everyride.js';
import { recordsOf } from '../stats/records.js';
import { palmares, rewards } from '../stats/palmares.js';
import { isOff } from '../stats/segmentlib.js';
import { planToday } from '../stats/home.js';
import { award, garageOf, shedOf, wonText } from '../stats/parts.js';
import { onInbox, total, waiting } from '../cloud/inbox.js';
import { onUpdate } from './updates.js';
import { toast } from './dom.js';

const best = (s) => Math.min(...(s.efforts || []).filter((e) => !isOff(s, e)).map((e) => e.sec).filter((x) => x > 0));
// has(x): what there is now, small enough for the settings; more(now, seen): how much of it is new
const above = (now, seen) => Math.max(0, now - seen);
const WAYS = {
  history: { has: (x) => x.metas.length, more: above, say: 'sorties ajoutées' },
  stats: { has: (x) => Object.fromEntries(Object.entries(recordsOf(x.metas)).filter(([d, r]) => r && RECORD_DURATIONS.includes(+d)).map(([d, r]) => [d, Math.round(r.w)])), more: (now, seen) => Object.keys(now).filter((d) => seen[d] && now[d] > seen[d]).length, say: 'records de puissance battus' },
  palmares: { has: (x) => palmares(x.metas, garageOf(state.settings)).trophies.reduce((n, t) => n + t.got.length, 0), more: above, say: 'trophées gagnés' },
  segments: { has: (x) => Object.fromEntries(x.segments.map((s) => [s.id, Math.round(best(s))]).filter(([, v]) => v > 0)), more: (now, seen) => Object.keys(now).filter((k) => seen[k] && now[k] < seen[k]).length, say: 'segments améliorés' },
  mymap: { has: (x) => x.towns, more: above, say: 'nouvelles communes traversées' },
  profile: { has: () => garageOf(state.settings).parts + shedOf(state.settings).won.length, more: above, say: 'nouveautés dans « Mes vélos »' },
};
const counts = {};
let known = null, last = 0, busy = null, here = null;

const put = (tab, n, say) => {
  counts[tab] = n;
  const b = document.querySelector(`nav button[data-tab="${tab}"] .nav-n`);
  if (!b) return;
  b.hidden = !n;
  b.textContent = n ? `(${n > 99 ? '99+' : n})` : '';
  b.title = n ? `${n} ${say}` : '';
};
const clans = () => put('friends', total(), 'nouveautés : messages, clan, demandes');

// Everything, from what is saved on this computer
export function recount() {
  return (busy ||= work().finally(() => (busy = null)));
}
async function work() {
  last = Date.now();
  const [metas, segments, towns] = await Promise.all([loadEveryRide(), api.segments.list(), api.towns.names().then((v) => Object.keys(v || {}).length, () => 0)]), S = state.settings, seen = (S.tabSeen ||= {});
  const x = { metas, segments, towns };
  known = {};
  // (a rare bike may be deserved without a ride just done: rides of a backup, rides of before the garage)
  const won = award(S, rewards(metas));
  for (const k of won) toast(wonText(k), 'ok', 14000);
  let write = won.length > 0;
  for (const [tab, w] of Object.entries(WAYS)) {
    known[tab] = w.has(x);
    // (the first time, and on the page that is open: nothing is new)
    if (seen[tab] === undefined || tab === here) write = mark(tab) || write;
    put(tab, w.more(known[tab], seen[tab]), w.say);
  }
  const plan = planToday(S, metas.filter((m) => !m.sent), new Date());
  put('plan', plan && plan.today ? 1 : 0, 'séance à faire');
  if (write) await state.save();
}
function mark(tab) {
  const seen = (state.settings.tabSeen ||= {}), now = known[tab];
  if (JSON.stringify(seen[tab]) === JSON.stringify(now)) return false;
  seen[tab] = now;
  return true;
}
// A tab is opened: what it had to show is seen
export function opened(tab) {
  here = tab;
  if (known && WAYS[tab]) {
    if (mark(tab)) void state.save();
    put(tab, 0, '');
  }
  if (known && (tab === 'history' || tab === 'plan' || Date.now() - last > 60000)) setTimeout(() => void recount().catch((e) => console.warn('counts', e)), 700);
}
export function start() {
  onInbox(clans);
  if (total(waiting())) clans();
  onUpdate((s) => put('settings', s && s.status === 'ready' ? 1 : 0, 'mise à jour prête'));
  setTimeout(() => void recount().catch((e) => console.warn('counts', e)), 5000);
}
export const countOf = (tab) => counts[tab] || 0;
