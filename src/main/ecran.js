// « Écrans »: the ride on a television or on another screen of the home. The conductor:
// what the ride says goes to the screens that Windows sees (ecran-windows.js), to the page
// given on the local network (ecran-server.js) and to the devices found there
// (ecran-find.js, ecran-devices.js). Nobody there commands anything, and nothing here
// makes the ride wait.
const electron = require('electron');
const os = require('os');
const { screens } = require('./ecran-windows');
const net = require('./ecran-net');

const EVERY = 240; // (ms) four times a second at most
const END = 60000; // (ms) what the ride was stays that long on the screens
let page = () => null, toPage = () => {}, wins = null;
let plan = null, live = null, end = null, at = 0, endTimer = null, telling = null;

const now = () => (end ? { plan, end } : { plan, live });
const status = () => ({ ...wins.list(), show: wins.show, game: wins.game, ...net.status() });
// (several changes at once: said once)
const tell = () => {
  telling ||= setTimeout(() => {
    telling = null;
    toPage('ecran:change', status());
  }, 40);
};
const news = (what, about) => {
  toPage('ecran:change', status()); // (first: what it is about is in there)
  toPage('ecran:news', { ...about, what });
};

function init({ window, send, keep }) {
  page = window;
  toPage = send;
  wins = screens({
    electron, page,
    changed(what, about) {
      if (what === 'limit') toPage('ecran:limit', about);
      else if (what === 'list' || what === 'gone') tell();
      else news(what, about);
    },
  });
  wins.start();
  net.init({ tell, news, now, keep });
  electron.ipcMain.on('ecran:ready', (e) => (wins.owns(e.sender) || net.owns(e.sender)) && e.sender.send('ecran:show', now()));
  electron.ipcMain.on('ecran:shut', (e) => wins.owns(e.sender) && (wins.close(), tell()));
  page().on('closed', stop);
  // (a size made for the television is remembered by the page: never kept for the next start)
  page().webContents.on('did-finish-load', () => !wins.game && page().webContents.getZoomFactor() !== 1 && page().webContents.setZoomFactor(1));
  // (the page starts again: its ride is over)
  page().webContents.on('render-process-gone', () => over());
}

const spread = (o) => {
  wins.say(o);
  net.say(o);
};
// The route of the ride (null: left before its end, the screens are given back)
function setPlan(p) {
  if (!p) return plan && !end ? over() : undefined;
  clearTimeout(endTimer);
  plan = p;
  live = end = null;
  spread(now());
}
function say(l) {
  const t = performance.now();
  if (!plan || end || t - at < EVERY - 15) return;
  at = t;
  live = l;
  spread({ live });
}
// The ride is over: what it was, then the screens are given back
function finish(summary) {
  if (!plan || end) return;
  end = summary || { s: (live || {}).s || 0, t: (live || {}).t || 0 };
  spread({ end });
  clearTimeout(endTimer);
  endTimer = setTimeout(over, process.env.CYCLOSIM_ECRAN_END ? +process.env.CYCLOSIM_ECRAN_END : END);
}
function over() {
  clearTimeout(endTimer);
  plan = live = end = null;
  if (!wins) return;
  wins.close();
  net.stopAll();
  tell();
}
function stop() {
  clearTimeout(endTimer);
  if (wins) wins.stop();
  net.stopAll();
}

// The spectator window goes after the ride
function modest() {
  try {
    const pid = wins.pid();
    if (pid) os.setPriority(pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    /* not allowed here */
  }
}
async function show(id, o) {
  await wins.open(id, o);
  modest();
  tell();
  return status();
}
async function game(id, { beside = false } = {}) {
  await wins.go(id);
  const own = wins.list().displays.find((d) => d.own);
  if (beside && wins.game && own && own.id !== wins.game) await wins.open(own.id, { beside: true });
  modest();
  tell();
  return status();
}
async function home() {
  if (wins.show && (wins.list().displays.find((d) => d.id === wins.show) || {}).own) wins.close();
  await wins.back();
  tell();
  return status();
}
// The only panel of Windows that is opened (« ms-settings:display » is in its documentation)
const panel = () => (process.platform === 'win32' ? electron.shell.openExternal('ms-settings:display') : null);

function register(handle, ipcMain) {
  handle('ecran:state', status);
  handle('ecran:show', (id, o) => show(String(id), { beside: !!(o || {}).beside }));
  handle('ecran:hide', () => (wins.close(), tell(), status()));
  handle('ecran:game', (id, o) => game(String(id), { beside: !!(o || {}).beside }));
  handle('ecran:home', home);
  handle('ecran:stop', async () => {
    wins.close();
    net.stopAll();
    return home();
  });
  handle('ecran:panel', panel);
  handle('ecran:look', (on) => net.look(!!on));
  handle('ecran:web', (on, fresh) => net.web(!!on, !!fresh));
  handle('ecran:cast', (id, on, way) => net.cast(String(id), !!on, way));
  ipcMain.on('ecran:plan', (_e, p) => setPlan(p));
  ipcMain.on('ecran:live', (_e, l) => say(l));
  ipcMain.on('ecran:end', (_e, s) => finish(s));
  ipcMain.on('ecran:view', (_e, b) => net.view(b));
}

module.exports = { init, register, stop };
