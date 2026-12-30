// The film of a loading in a process of its own. The page that builds the 3D and the process of
// the graphics card (one for all the windows of an application) are busy then: whatever they show
// stands still. Another start of this same program (--film=<folder>) has its own of each:
// it lays a window without a frame exactly over the page (film-window.js) and shows the film, its
// music and the loading card. It is told what to show through a pipe, and ends with it: closed
// or crashed, the application never leaves it behind. When it cannot start, the page shows the
// film itself, as before (ui/filmbeside.js).
const { app, screen } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const WORD = '--film=', word = process.argv.find((a) => a.startsWith(WORD));
const LATE = 15000; // (ms) not there by then: the plain screen stays, this time
const IDLE = 180000; // (ms) started ahead, and no ride: its memory is given back
const BEAT = 2000;
// (the tests of the page look at the film in the page, unless they ask for this one)
const off = process.env.CYCLOSIM_QUIET === '1' && process.env.CYCLOSIM_FILM !== '1';

let win = null, send = () => {};
let now = null; // { p, up, aside, answer }: the process that runs
let faults = 0, idle = null;
const all = new Set(); // (those that are ending too)

// Whole: the page lays it end to end (ui/reel.js)
const read = (name) => {
  if (!/^[a-z]+\.mp4$/.test(name)) throw new Error('film inconnu');
  return fs.promises.readFile(path.join(__dirname, '../../dist/renderer/assets/film', name));
};
const tell = (m, f = now) => f && f.p.connected && f.p.send(m, () => {}); // (over meanwhile: « exit » says it)
const alive = () => win && !win.isDestroyed();

function start() {
  if (now || off || faults > 1 || !alive()) return now;
  const port = +app.commandLine.getSwitchValue('remote-debugging-port'); // (under test: it is looked at the same way)
  const args = [...(app.isPackaged ? [] : [app.getAppPath()]), ...(process.argv.includes('--no-sandbox') ? ['--no-sandbox'] : []), ...(port ? [`--remote-debugging-port=${port + 1000}`] : []), WORD + path.join(app.getPath('userData'), 'film')];
  const f = { p: null, up: false, aside: false, answer: null };
  try {
    f.p = spawn(process.execPath, args, { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  } catch (e) {
    // (refused by Windows or by an antivirus)
    console.warn('film', e.message);
    faults++;
    return null;
  }
  now = f;
  all.add(f.p);
  const beat = setInterval(() => (now === f && f.up ? put() : tell({ beat: 1 }, f)), BEAT);
  const over = () => {
    if (!all.delete(f.p)) return;
    clearInterval(beat);
    if (now !== f) return; // (asked to)
    now = null;
    faults++;
    if (f.answer) f.answer('no');
    else if (f.up) send('loadFilm:news', { what: 'gone' });
  };
  f.p.on('error', (e) => (console.warn('film', e.message), over()));
  f.p.on('exit', over);
  f.p.on('message', (m) => now === f && heard(f, m));
  put();
  return f;
}

function heard(f, m) {
  if (m.up) {
    f.up = true;
    faults = 0;
    if (f.answer) f.answer('up');
  } else if (m.front) {
    if (alive() && !win.isFocused()) win.focus();
  } else if (m.news) send('loadFilm:news', m.news);
}

// Where the page is, in the units of the screen; seen: the window is not put away
const put = () => alive() && tell({ put: { at: win.getContentBounds(), zoom: win.webContents.getZoomFactor(), above: win.getMediaSourceId(), seen: win.isVisible() && !win.isMinimized() && !(now && now.aside) } });

// The window of the page may come to the front after it said so (each process speaks to the
// screen for itself): said again a little later, and at each beat
let later = [];
const moved = () => {
  if (!now) return;
  later.forEach(clearTimeout);
  put();
  later = [120, 500].map((ms) => setTimeout(put, ms));
};

/** The ride is being chosen: it is started, so that the film is there at once */
function ahead() {
  if (!start() || now.up || now.answer) return;
  clearTimeout(idle);
  idle = setTimeout(drop, IDLE);
}

/** o: what the loading screen shows. « up »: it is on the screen; « no »: it cannot be; « late » */
function open(o) {
  clearTimeout(idle);
  if (now && (now.up || now.answer)) drop(); // (another loading, that was not closed)
  const f = start();
  if (!f) return 'no';
  put();
  tell({ open: o });
  return new Promise((r) => {
    const late = setTimeout(() => f.answer && (f.answer('late'), now === f && drop()), LATE);
    f.answer = (how) => {
      clearTimeout(late);
      f.answer = null;
      r(how);
    };
  });
}

/** The 3D is there: it fades over it, and ends */
function close() {
  const f = now;
  if (!f) return;
  if (!f.up) return drop();
  now = null;
  tell({ leave: 1 }, f);
  setTimeout(() => f.p.kill(), 5000).unref(); // (already over, usually)
}

// At once
function drop() {
  const f = now;
  clearTimeout(idle);
  now = null;
  if (!f) return;
  if (f.answer) f.answer('late');
  f.p.kill();
}

function init(o) {
  win = o.window;
  send = o.send;
  if (off) return;
  for (const e of ['move', 'resize', 'minimize', 'restore', 'show', 'hide', 'focus', 'enter-full-screen', 'leave-full-screen', 'maximize', 'unmaximize']) win.on(e, moved);
  screen.on('display-metrics-changed', moved);
  win.on('closed', end);
  win.webContents.on('render-process-gone', drop);
  win.webContents.on('did-start-navigation', (e) => e.isMainFrame && !e.isSameDocument && drop());
  // (the page answers the key when it has the time: the film says so now)
  win.webContents.on('before-input-event', (_e, k) => k.type === 'keyDown' && k.key === 'Escape' && now && now.up && !now.aside && tell({ back: 1 }));
}
function end() {
  drop();
  for (const p of all) p.kill();
}
app.on('quit', end);

function register(handle, ipcMain) {
  handle('film:read', read);
  handle('loadFilm:open', open);
  ipcMain.on('loadFilm:ahead', ahead);
  ipcMain.on('loadFilm:close', close);
  ipcMain.on('loadFilm:say', (_e, what) => now && now.up && tell({ say: what }));
  // (a question to the rider, on the page: it is let through)
  ipcMain.on('loadFilm:aside', (_e, yes) => {
    if (!now || now.aside === !!yes) return;
    now.aside = !!yes;
    moved();
  });
}

module.exports = { here: word ? word.slice(WORD.length) : '', read, init, register };
