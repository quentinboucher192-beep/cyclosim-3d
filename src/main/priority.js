// While the 3D is on screen, the application goes before the other programs of
// the computer: its page (which prepares each picture) and this process (the
// trainer) first, then the process of the graphics card and the rest of it.
// Without this a computer that is busy elsewhere (updates, antivirus,
// browser…) only leaves them what remains. Everything is put back as it was at
// the end. (The process of the graphics card is not among the first: without a
// real card it draws by itself, on every core, and nothing else would run.)
const { app } = require('electron');
const os = require('os');

const { PRIORITY_HIGH, PRIORITY_ABOVE_NORMAL } = os.constants.priority;
const AGAIN = 5000; // (ms) Chromium sets the page's priority itself at times

let before = new Map(); // pid -> what it had
let wanted = new Map(); // pid -> what it gets
let timer = null;

function put(pid, p) {
  try {
    if (!before.has(pid)) before.set(pid, os.getPriority(pid));
    if (os.getPriority(pid) !== p) os.setPriority(pid, p);
  } catch {
    /* not allowed here, or this process is over */
  }
}
const apply = () => wanted.forEach((p, pid) => put(pid, p));

// (app.getAppMetrics is only read here, once: its figures count from the last
// reading, and they are those of the recorder, see perf.js)
function find(win) {
  wanted = new Map([[process.pid, PRIORITY_HIGH]]);
  for (const m of app.getAppMetrics()) if (m.type === 'GPU' || m.type === 'Utility') wanted.set(m.pid, PRIORITY_ABOVE_NORMAL); // (sound, network, disk)
  if (win && !win.isDestroyed()) wanted.set(win.webContents.getOSProcessId(), PRIORITY_HIGH);
}

function first(win) {
  if (timer) return true;
  find(win);
  apply();
  timer = setInterval(apply, AGAIN);
  return true;
}

function release() {
  if (!timer) return true;
  clearInterval(timer);
  timer = null;
  for (const [pid, p] of before) {
    try {
      os.setPriority(pid, p);
    } catch {
      /* over */
    }
  }
  before = new Map();
  wanted = new Map();
  return true;
}

// What the page has now (for the recorder): 'haute', 'normale'…
function level(win) {
  try {
    const p = os.getPriority(win.webContents.getOSProcessId());
    return p <= PRIORITY_HIGH ? 'haute' : p < 0 ? 'au-dessus' : p === 0 ? 'normale' : 'basse';
  } catch {
    return '';
  }
}

// (a new page starts from nothing; a new process for the graphics card gets it too)
function watch(win) {
  win.webContents.on('render-process-gone', release);
  win.webContents.on('did-start-navigation', (e, _url, inPlace, main) => {
    const here = e && e.isSameDocument !== undefined ? e.isSameDocument : inPlace, top = e && e.isMainFrame !== undefined ? e.isMainFrame : main;
    if (top && !here) release();
  });
  app.on('child-process-gone', (_e, d) => {
    if (d.type === 'GPU' && timer) setTimeout(() => timer && (find(win), apply()), 2000);
  });
}

module.exports = { first, release, level, watch };
