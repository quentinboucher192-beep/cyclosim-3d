// The permanent watch, light enough to stay on: freezes of the screens of the
// application (opening a big library, importing a GPX…), errors, and the long
// pictures that the browser reports with the script that ran. The times of
// every screen are in screens.js.
import { api } from '../api.js';
import { state } from '../state.js';
import { app } from '../ctx.js';
import { perf } from './perf.js';
import { clean, cut, secretWords } from './clean.js';
import { startScreens, longPicture, longTask } from './pagewatch.js';
import { stacks } from './stacks.js';

const FREEZE = 200; // ms

export const watching = () => !!api.perf && (!state.settings.perf || state.settings.perf.watch !== false);

// The last long pictures: { start, end, layout, scripts: [{ start, ms, who, where, layout }] }
export const longPictures = [];
// (every picture is a long one on a slow computer: the texts are only made for
// those that are looked at)
class LongPicture {
  constructor(e) {
    this.start = e.startTime;
    this.end = e.startTime + e.duration;
    this.blocked = e.blockingDuration ?? Math.max(0, e.duration - 50);
    this.layout = e.styleAndLayoutStart > 0 ? this.end - e.styleAndLayoutStart : 0;
    this.raw = e.scripts;
  }
  get scripts() {
    if (this.raw) {
      this.list = this.raw.map((s) => ({
        start: s.startTime,
        ms: s.duration,
        who: clean(s.invoker || s.invokerType),
        // (position in the file of this version: rebuild it to find the function)
        where: s.sourceURL ? `${file(s.sourceURL)}:${s.sourceCharPosition}${s.sourceFunctionName ? ' ' + s.sourceFunctionName : ''}` : '',
        layout: s.forcedStyleAndLayoutDuration || 0,
      }));
      this.raw = null;
    }
    return this.list;
  }
}
let freezes = [], errors = [];
let timer = 0, started = false;

const file = (url) => String(url || '').split(/[?#]/)[0].split(/[\\/]/).pop();

// (animation frames longer than 50 ms, with their scripts)
function onFrames(list) {
  for (const e of list.getEntries()) {
    const p = new LongPicture(e);
    longPictures.push(p);
    longPicture(p);
  }
  if (longPictures.length > 60) longPictures.splice(0, longPictures.length - 60);
}

function onTasks(list) {
  for (const e of list.getEntries()) longTask(e.startTime, e.duration);
  if (perf.on || !watching() || document.hidden) return; // (a ride has its own recorder)
  for (const e of list.getEntries()) {
    if (e.duration < FREEZE) continue;
    const f = { quand: new Date(performance.timeOrigin + e.startTime).toISOString(), ecran: perf.screenName, depuis_s: Math.round(Math.max(0, e.startTime - perf.screenAt) / 100) / 10, ms: Math.round(e.duration) };
    freezes.push(f);
    scriptsOf(f, e.startTime, e.startTime + e.duration, 6);
    // (the functions that were running: known a moment later)
    looking++;
    let known = false;
    const told = () => {
      if (!known) looking--;
      known = true;
      if (f.pile && f.pile.length > 3) f.pile.length = 3; // (a small file)
    };
    stacks.want(e.startTime, e.startTime + e.duration, f, told);
    setTimeout(told, 30000);
  }
}

// The scripts are reported after the picture that follows the freeze: later than
// that when the 3D is being opened. Until then the note waits.
let looking = 0;
function scriptsOf(f, start, end, tries) {
  looking++;
  setTimeout(() => {
    looking--;
    const s = longPictures.filter((l) => l.start < end && l.end > start).flatMap((l) => l.scripts).filter((x) => x.start < end && x.start + x.ms > start).sort((a, b) => b.ms - a.ms).slice(0, 2);
    if (s.length) f.scripts = s.map((x) => ({ ms: Math.round(x.ms), quoi: x.who, ou: x.where }));
    else if (tries > 1) scriptsOf(f, start, end, tries - 1);
    later();
  }, tries > 5 ? 400 : 2000);
}

// (a device can be forgotten before the report is made: its name goes now, the
// other names when the file is written)
const devices = () => secretWords({ names: [...Object.values((app.devices && app.devices.slots) || {}).map((s) => s.name), ...Object.values((state.settings && state.settings.devices) || {})] });

// An error, noted with its count when it comes back. source: page, 3d…
export function noteError(source, text, where = '') {
  if (!watching()) return;
  const words = devices(), texte = cut(clean(text, words), 500), ou = cut(clean(where, words), 900);
  if (!texte) return;
  const old = errors.find((e) => e.texte === texte && e.ou === ou);
  if (old) old.n++;
  else if (errors.length < 30) errors.push({ quand: new Date().toISOString(), source, ecran: perf.screenName, texte, ou, n: 1 });
  later();
}

function later() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = 0;
    if (looking) later();
    else flush();
  }, 5000);
}

export async function flush() {
  clearTimeout(timer);
  timer = 0;
  if (!freezes.length && !errors.length) return;
  const pack = { gels: freezes, erreurs: errors };
  freezes = [];
  errors = [];
  try {
    await api.perf.note(pack);
  } catch (e) {
    console.warn('perf', e);
  }
}

// Tells when the whole memory was cleaned up (the pause that can be felt): an
// old object that nobody holds disappears then, while the small clean-ups,
// several a second, only take young ones. An object is old when it went through
// a whole one, or two small ones. Returns what stops the watch.
export function watchMemory(done) {
  if (typeof FinalizationRegistry !== 'function') return () => {};
  let next = {}, small = 0, on = true;
  const letGo = () => {
    // (nobody holds it any more: its end will tell)
    next = {};
    gone.register(next, 'old');
  };
  const gone = new FinalizationRegistry((what) => {
    if (!on) return;
    if (what === 'old') {
      done(performance.now());
      letGo(); // (the one that was held went through it: old too)
      small = 3;
    } else if (small < 3) {
      if (++small === 3) letGo();
      else gone.register({}, 'small');
    }
  });
  gone.register(next, 'old');
  gone.register({}, 'small');
  return () => {
    on = false;
    next = null;
  };
}

const stack = (e) => (e && e.stack ? String(e.stack).split('\n').slice(0, 6).join(' | ') : '');

export function startWatch() {
  if (started || !api.perf) return;
  started = true;
  try {
    // (a new page: whatever the previous one was recording is over)
    const hello = api.perf.hello(Math.round(performance.now()));
    hello.catch(() => {});
    const types = PerformanceObserver.supportedEntryTypes || [];
    if (types.includes('long-animation-frame')) new PerformanceObserver(onFrames).observe({ type: 'long-animation-frame', buffered: true });
    if (types.includes('longtask')) new PerformanceObserver(onTasks).observe({ type: 'longtask', buffered: true });
    window.addEventListener('error', (e) => noteError('page', e.message, stack(e.error) || `${file(e.filename)}:${e.lineno}:${e.colno}`));
    window.addEventListener('unhandledrejection', (e) => noteError('page', (e.reason && e.reason.message) || e.reason, stack(e.reason)));
    startScreens(watching, hello);
  } catch (e) {
    console.warn('perf', e);
  }
}
