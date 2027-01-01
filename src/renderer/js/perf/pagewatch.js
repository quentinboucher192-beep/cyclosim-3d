// The side of the page of the watch of the screens: tells the recorder
// (screens.js) what happens, as it happens. Listeners and observers only: no
// loop, no timer of its own. An error in here never reaches the application.
import { api } from '../api.js';
import { calls } from './calls.js';
import { mend } from './days.js';
import { perf } from './perf.js';
import { ScreenWatch } from './screens.js';
import { stacks } from './stacks.js';

// The dialogs, by something that only they hold (their titles have names in
// them). The first that fits wins. A new one that is not here has its own line
// too, called « Autre fenêtre ».
const DIALOGS = [
  ['.vs', 'comparer'],
  ['.nw', 'nouveautes'], ['.fd', 'recherche'],
  ['.vo-list', 'voyage-choix'], ['.vo-in', 'voyage'],
  ['.pt-edit', 'portion-editeur'], ['#ptCut', 'portion-coupe'], ['.fo-name', 'dossier-nom'], ['.fo-tree', 'dossier-deplacer'],
  ['.sg-edit', 'segment-editeur'], ['.gr-share', 'groupe-partage'], ['.gr-does', 'groupe-parcours'], ['.cl-form', 'clan-editeur'], ['.cl-legal', 'clan-regles'], ['#mtRoute', 'ensemble-proposer'], ['#mjWith', 'ensemble-rejoindre'], ['.setup', 'sortie-reglages'], ['.editor', 'seance-editeur'], ['.custom-wk', 'seance-mesure'],
  ['.rd-head', 'parcours-detail'], ['#rdRide', 'sortie-detail'], ['#btList', 'appareils-choix'], ['.rtest', 'appareils-test'],
  ['.relief', 'relief'], ['.fix', 'sortie-correction'], ['.simp', 'strava-import'], ['.export-preview', 'video-export'], ['.story', 'story'],
];
const TAIL = 200; // ms without a movement: it is over
const raf = typeof window !== 'undefined' ? window.requestAnimationFrame : null;

let rec = null, wanted = () => false, failures = 0;
let all = null; // the elements of the page (kept: the browser then counts them only when they changed)
const now = () => performance.now();
const two = (n) => String(n).padStart(2, '0');
const today = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

function fail(e) {
  if (!failures++) console.warn('perf', e);
}
// Everything goes through here: errors stay here, and the time is counted.
const safe = (f) => (...a) => {
  if (failures > 20) return undefined;
  const t = now();
  try {
    return f(...a);
  } catch (e) {
    fail(e);
    return undefined;
  } finally {
    rec.paid(now() - t);
  }
};
const quiet = (p) => p.catch((e) => (fail(e), null));

// ------------------------------------------------------ names, neutral ---
// button#pfSave, #sgList button.btn.sm[data-edit]: what the code calls it,
// never its text nor a value.
const PLAIN = /^[a-z][a-z-]{0,23}\d{0,2}$/i;
export function controlName(el) {
  if (!el || !el.closest) return '';
  const own = (n) => {
    let s = n.tagName.toLowerCase();
    if (PLAIN.test(n.id)) return s + '#' + n.id;
    for (const c of [...n.classList].filter((x) => PLAIN.test(x)).slice(0, 2)) s += '.' + c;
    for (const a of n.getAttributeNames().filter((x) => x.startsWith('data-') && PLAIN.test(x)).slice(0, 2)) s += `[${a}]`;
    return s;
  };
  const c = el.closest('button,a,input,select,textarea,label,summary,canvas,[data-id]') || el, up = c.parentElement && c.parentElement.closest('[id]');
  return (up && PLAIN.test(up.id) && !PLAIN.test(c.id) ? `#${up.id} ` : '') + own(c);
}

// ------------------------------------------------- clicks and keys -----
const ALONE = /^(?:Shift|Control|Alt|AltGraph|Meta|CapsLock|NumLock|ScrollLock|Fn|Dead)$/; // (nothing is asked by these)
const names = []; // of the last ones: what was clicked may be gone when its time comes
function onInput(e) {
  if (!e.isTrusted || e.repeat || (e.type === 'keydown' && ALONE.test(e.key))) return;
  // (somebody is there: it is shown again, even if nobody told)
  if (rec.hidden) rec.visible(true);
  const name = rec.live ? controlName(e.target) : '';
  if (rec.live) {
    names.push({ at: e.timeStamp, name });
    if (names.length > 12) names.shift();
  }
  rec.poke(); // (before its answer: the functions that run are looked at)
  // (a button pressed with the keyboard also gives a click, without a count)
  if (e.type !== 'pointerdown') rec.touched(e.timeStamp, e.type === 'click' && !e.detail, name, e.type === 'keydown');
}

function onTimes(list) {
  const own = [];
  for (const e of list.getEntries()) {
    if (!e.interactionId) continue;
    const known = names.find((n) => Math.abs(n.at - e.startTime) < 1);
    own.push({ id: e.interactionId, start: e.startTime, ms: e.duration, wait: e.processingStart - e.startTime, work: e.processingEnd - e.processingStart, name: known ? known.name : controlName(e.target), key: /^key/.test(e.name) });
  }
  if (own.length) rec.answers(own);
}

// ------------------------------------------------------- scrolling -----
let moved = 0, looked = 0, last = 0, run = null;
function onMove(e) {
  if (e.type === 'pointermove' && !e.buttons) return;
  moved = now();
  if (moved - looked > 500) {
    looked = moved;
    rec.poke(2500); // (the functions that run are looked at)
  }
  if (run || !rec.smooth) return;
  run = { at: moved, ms: 0, images: 0, tard: 0, saccades: 0, perdu: 0, pire: 0, long: null };
  last = 0;
  raf.call(window, step);
}
const step = (t) => stepped(t);
const stepped = safe((t) => {
  const usual = 1000 / (rec.day.hz || 60);
  // (only the pictures of the movement, not the rest that follows)
  if (last && last - moved < 2 * usual) {
    const d = t - last;
    run.images++;
    run.ms += d;
    if (d > run.pire) {
      run.pire = d;
      run.long = [last, t];
    }
    if (d > 1.5 * usual) {
      run.tard++;
      run.perdu += d - usual;
      if (d > 25) run.saccades++;
    }
  }
  last = t;
  if (now() - moved < TAIL && rec.live) {
    raf.call(window, step);
    return;
  }
  const m = run;
  run = null;
  rec.scrolled(m, m.at);
});

// ------------------------------------- what is on the page: tabs, dialogs ---
let content = null;
function watchContent(id) {
  stopContent();
  const main = document.getElementById('main'), old = main && main.firstElementChild;
  if (!main || /^(?:sortie|replay|apercu|bilan)$/.test(id)) return;
  // (only until the first content is there; the screen that is still shown may
  // go on changing until then)
  content = new MutationObserver(safe(() => {
    const first = main.firstElementChild;
    if (!first || first === old || main.querySelector('.spinner')) return;
    stopContent();
    rec.seen(id);
  }));
  content.observe(main, { childList: true, subtree: true });
}
function stopContent() {
  if (content) content.disconnect();
  content = null;
}

function dialogName(node) {
  for (const [sel, id] of DIALOGS) if (node.querySelector(sel)) return id;
  // (a new one: the class of what it holds)
  const first = node.querySelector('.modal-body > [class]'), c = first ? first.classList[0] : '';
  return c && PLAIN.test(c) && !/^(?:row|input|muted|list|spinner|btn|notice)$/.test(c) ? `fenetre-${c}` : 'fenetre';
}

const isDialog = (n) => !!n.classList && n.classList.contains('modal-back');
const onBody = safe((list) => {
  for (const r of list) {
    for (const n of r.removedNodes) if (isDialog(n)) rec.closed(n);
    for (const n of r.addedNodes) if (isDialog(n) && n.isConnected) rec.dialog(dialogName(n), n);
  }
});

// The pictures that the page asks for during a second (a 3D view, an animation
// left running), and the animations of the styles.
function animations() {
  return new Promise((done) => {
    const own = window.requestAnimationFrame;
    let images = 0;
    const spy = (cb) => {
      images++;
      return own.call(window, cb);
    };
    window.requestAnimationFrame = spy;
    setTimeout(() => {
      if (window.requestAnimationFrame === spy) window.requestAnimationFrame = own;
      let css = 0;
      try {
        css = document.getAnimations().filter((a) => a.playState === 'running').length;
      } catch (e) {
        fail(e);
      }
      done({ images, css });
    }, 1000);
  });
}

// ------------------------------------------------------------- start ---
// on(): is the watch wanted; hello: the first answer of the main process
export function startScreens(on, hello) {
  wanted = on;
  rec = new ScreenWatch({
    on: () => failures <= 20 && wanted(),
    now,
    today,
    frames: (cb) => raf.call(window, () => raf.call(window, safe(cb))),
    after: (ms, cb) => setTimeout(safe(cb), ms),
    cancel: (id) => clearTimeout(id),
    quiet: (cb) => requestIdleCallback(safe(cb), { timeout: 8000 }),
    heap: () => (performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0),
    apart: () => perf.apart, // (the 3D kept for the next ride: not a leak)
    nodes: () => (all = all || document.getElementsByTagName('*')).length,
    look: () => quiet(api.perf.look()),
    tell: (id) => void quiet(api.perf.screen(id)),
    animations,
    write: (key, text, end) => quiet(api.perf.saveDay(key, text, end)),
    fail,
    poke: (ms) => stacks.poke(ms),
    rest: () => stacks.rest(),
    explain: (a, b, into, done) => stacks.want(a, b, into, safe(done)),
    price: () => {
      const p = stacks.paid;
      stacks.paid = { n: 0, ms: 0, pire: 0, vu_s: 0 };
      return p;
    },
  });
  stacks.tell = safe((r) => rec.ran(r));
  stacks.busy = () => rec.live && rec.openings.some((o) => !o.end);
  const nav = performance.getEntriesByType('navigation')[0], surveille = now();
  // what was asked before now, by the start of the application
  const premier = calls.early.some((c) => c[0] === 'routes:save');
  calls.done = safe((name, a, b) => rec.call(name, a, b));
  calls.idle = safe(() => rec.idle());
  for (const c of calls.early.splice(0)) calls.done(...c);

  perf.watch = {
    open: safe((id) => {
      const e = window.event, ticket = rec.open(id, e && e.isTrusted && /^(?:click|key)/.test(e.type) ? e.timeStamp : 0);
      if (rec.live) watchContent(id);
      return ticket;
    }),
    ready: safe((id, ticket) => {
      if (rec.ready(id, ticket)) stopContent();
    }),
    ride: safe((is) => rec.ride(is)),
  };
  const opts = { capture: true, passive: true };
  for (const k of ['pointerdown', 'click', 'keydown']) window.addEventListener(k, safe(onInput), opts);
  for (const k of ['scroll', 'wheel', 'pointermove']) window.addEventListener(k, safe(onMove), opts);
  new PerformanceObserver(safe(onTimes)).observe({ type: 'event', durationThreshold: 16, buffered: true });
  new MutationObserver(onBody).observe(document.body, { childList: true });
  window.addEventListener('webglcontextlost', safe(() => rec.stopped()), opts);
  const visible = safe((is) => rec.visible(is));
  document.addEventListener('visibilitychange', () => visible(!document.hidden));
  api.perf.onShown(visible);
  const end = safe(() => rec.close());
  window.addEventListener('pagehide', end);

  hello
    .then(async (h) => {
      const d = (h && h.depart) || {};
      rec.day.version = (h && h.version) || '';
      rec.day.hz = (h && h.hz) || 0;
      const [mark] = performance.getEntriesByName('code');
      rec.launching({ ...d, premier, page: performance.timeOrigin, code: nav ? nav.domContentLoadedEventStart : 0, pret_page: mark ? mark.startTime : 0, surveille });
      const old = await api.perf.day(`${rec.day.jour}_${rec.day.version}`);
      safe(() => rec.resume(old))();
    })
    .catch(fail);
}

// The long tasks and the long pictures, as watch.js gets them.
export const longTask = (start, ms) => void (rec && safe(() => rec.task(start, ms))());
export const longPicture = (p) => void (rec && safe(() => rec.picture(p))());

// The days kept, this one included (as it is now).
export async function screenDays() {
  if (rec) {
    await safe(() => {
      rec.flush();
      return rec.save();
    })();
  }
  return ((await quiet(api.perf.days())) || []).map(mend).filter(Boolean);
}

export async function clearScreens() {
  if (rec) safe(() => rec.clear())();
  await api.perf.clearDays();
}
