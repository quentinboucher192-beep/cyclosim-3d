// The permanent watch, light enough to stay on: freezes of the screens of the
// application (opening a big library, importing a GPX…), errors, and the long
// pictures that the browser reports with the script that ran.
import { api } from '../api.js';
import { state } from '../state.js';
import { perf } from './perf.js';
import { clean } from './clean.js';

const FREEZE = 200; // ms

export const watching = () => !!api.perf && (!state.settings.perf || state.settings.perf.watch !== false);

// The last long pictures: { start, end, layout, scripts: [{ start, ms, who, where, layout }] }
export const longPictures = [];
let freezes = [], errors = [];
let timer = 0, started = false;

const file = (url) => String(url || '').split(/[?#]/)[0].split(/[\\/]/).pop();

// (animation frames longer than 50 ms, with their scripts)
function onFrames(list) {
  for (const e of list.getEntries()) {
    const end = e.startTime + e.duration;
    longPictures.push({
      start: e.startTime,
      end,
      layout: e.styleAndLayoutStart > 0 ? end - e.styleAndLayoutStart : 0,
      scripts: e.scripts.map((s) => ({
        start: s.startTime,
        ms: s.duration,
        who: clean(s.invoker || s.invokerType),
        // (position in the file of this version: rebuild it to find the function)
        where: s.sourceURL ? `${file(s.sourceURL)}:${s.sourceCharPosition}${s.sourceFunctionName ? ' ' + s.sourceFunctionName : ''}` : '',
        layout: s.forcedStyleAndLayoutDuration || 0,
      })),
    });
  }
  if (longPictures.length > 60) longPictures.splice(0, longPictures.length - 60);
}

function onTasks(list) {
  if (perf.on || !watching() || document.hidden) return; // (a ride has its own recorder)
  for (const e of list.getEntries()) {
    if (e.duration < FREEZE) continue;
    const f = { quand: new Date(performance.timeOrigin + e.startTime).toISOString(), ecran: perf.screenName, depuis_s: Math.round(Math.max(0, e.startTime - perf.screenAt) / 100) / 10, ms: Math.round(e.duration) };
    freezes.push(f);
    // the scripts are reported a moment later
    setTimeout(() => {
      const end = e.startTime + e.duration;
      const s = longPictures.filter((l) => l.start < end && l.end > e.startTime).flatMap((l) => l.scripts).filter((x) => x.start < end && x.start + x.ms > e.startTime).sort((a, b) => b.ms - a.ms).slice(0, 2);
      if (s.length) f.scripts = s.map((x) => ({ ms: Math.round(x.ms), quoi: x.who, ou: x.where }));
      later();
    }, 400);
  }
}

// An error, noted with its count when it comes back. source: page, 3d…
export function noteError(source, text, where = '') {
  if (!watching()) return;
  const texte = clean(text).slice(0, 400), ou = clean(where).slice(0, 600);
  if (!texte) return;
  const old = errors.find((e) => e.texte === texte && e.ou === ou);
  if (old) old.n++;
  else if (errors.length < 30) errors.push({ quand: new Date().toISOString(), source, ecran: perf.screenName, texte, ou, n: 1 });
  later();
}

function later() {
  if (timer) return;
  timer = setTimeout(flush, 5000);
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

const stack = (e) => (e && e.stack ? String(e.stack).split('\n').slice(0, 6).join(' | ') : '');

export function startWatch() {
  if (started || !api.perf) return;
  started = true;
  try {
    // (a new page: whatever the previous one was recording is over)
    api.perf.hello(Math.round(performance.now())).catch(() => {});
    const types = PerformanceObserver.supportedEntryTypes || [];
    if (types.includes('long-animation-frame')) new PerformanceObserver(onFrames).observe({ type: 'long-animation-frame', buffered: true });
    if (types.includes('longtask')) new PerformanceObserver(onTasks).observe({ type: 'longtask', buffered: true });
    window.addEventListener('error', (e) => noteError('page', e.message, stack(e.error) || `${file(e.filename)}:${e.lineno}:${e.colno}`));
    window.addEventListener('unhandledrejection', (e) => noteError('page', (e.reason && e.reason.message) || e.reason, stack(e.reason)));
  } catch (e) {
    console.warn('perf', e);
  }
}
