// The process of the film (started by film.js): one window over the page of the application, that
// never takes the keyboard. Nothing of the rider is read or written here.
const { app, BrowserWindow, ipcMain, Menu, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { read } = require('./film');

const SILENCE = 20000; // (ms) the application says a word every two seconds: it hangs, or is gone
const FADE = 350, RING = 1000; // (ms) the picture; then the music has died away
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) < 2);

function run(dir) {
  const die = () => app.exit(0);
  if (!process.send) return die(); // (not started by the application)
  // (whatever goes wrong here is not shown: the plain screen is underneath)
  process.on('uncaughtException', die);
  process.on('unhandledRejection', die);
  process.on('disconnect', die);
  let last = performance.now();
  setInterval(() => performance.now() - last > SILENCE && die(), 2000);

  fs.mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  for (const s of ['disable-background-networking', 'disable-component-update', 'disable-http-cache']) app.commandLine.appendSwitch(s); // (it has nothing to ask outside)
  // (its window is over another one of the same size: Chromium must not take it for a hidden one)
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

  let w = null, place = null, asked = false, leaving = false, loaded = null, drawn = () => {};
  const page = new Promise((r) => (loaded = r));
  const say = (m) => process.connected && process.send(m, () => {});

  // Exactly over the page, just above the window of the application and under what is over it.
  // (between two screens of different scales, a size is said again until it is right)
  let turn = 0;
  async function settle() {
    const mine = ++turn;
    if (!w || !place || leaving) return;
    if (!asked || !place.seen) return w.hide();
    for (let i = 0; i < 4 && mine === turn && !leaving; i++) {
      if (i && same(w.getBounds(), place.at)) break;
      w.setBounds(place.at);
      if (!w.isVisible()) w.showInactive();
      if (!i) above();
      await wait(40 + 60 * i);
    }
  }
  const above = () => {
    try {
      w.moveAbove(place.above);
    } catch {
      /* closed meanwhile */
    }
  };

  // As urgent as the page that makes the 3D (priority.js): it asks for very little
  const first = () => {
    for (const m of app.getAppMetrics()) try {
      if (os.getPriority(m.pid) !== os.constants.priority.PRIORITY_HIGH) os.setPriority(m.pid, os.constants.priority.PRIORITY_HIGH);
    } catch {
      /* not allowed here, or over */
    }
  };

  async function open(o) {
    first();
    setInterval(first, 2000); // (Chromium sets them itself at times)
    await page;
    if (leaving) return;
    const ready = new Promise((r) => (drawn = r));
    w.webContents.send('film:open', o);
    await Promise.race([ready, wait(400)]);
    asked = true;
    await settle();
    say({ up: 1 });
  }
  async function leave() {
    leaving = true;
    if (!w || !w.isVisible()) return die();
    w.setIgnoreMouseEvents(true); // (the ride is there already)
    w.webContents.send('film:leave');
    const t = performance.now();
    if (process.platform !== 'linux') for (let k = 0; k < 1; await wait(12)) {
      k = Math.min(1, (performance.now() - t) / FADE);
      w.setOpacity(1 - k);
    }
    w.hide();
    await wait(RING);
    die();
  }

  process.on('message', (m) => {
    last = performance.now();
    if (m.put) {
      place = m.put;
      if (w) w.webContents.setZoomFactor(place.zoom);
      void settle();
    } else if (m.open) void open(m.open);
    else if (m.leave) void leave();
    else if (w && m.back) w.webContents.send('film:back');
    else if (w && m.say) w.webContents.send('film:say', m.say);
  });

  ipcMain.handle('film:read', (_e, name) => read(name));
  ipcMain.on('film:ready', () => loaded());
  ipcMain.on('film:drawn', () => drawn());
  ipcMain.on('film:front', () => say({ front: 1 }));
  ipcMain.on('film:news', (_e, news) => say({ news }));

  app.on('window-all-closed', die);
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    session.fromPartition('film').setPermissionCheckHandler(() => true); // (the names of the loudspeakers)
    w = new BrowserWindow({
      ...(place ? place.at : { width: 1200, height: 700 }), show: false, frame: false, thickFrame: false, roundedCorners: false, resizable: false, movable: false, minimizable: false, fullscreenable: false, skipTaskbar: true,
      focusable: false, // (the keys stay with the application)
      // (Windows: not in the list of Alt + Tab, and Chromium does not count such a window as one that
      // hides those behind it: the page underneath goes on drawing, in full screen too)
      ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
      hasShadow: false, enableLargerThanScreen: true, backgroundColor: '#0a0f1f', title: 'CycloSim 3D · Film',
      webPreferences: { preload: path.join(__dirname, 'film-preload.js'), partition: 'film', contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, spellcheck: false, webgl: false },
    });
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.on('render-process-gone', die);
    await w.loadFile(path.join(__dirname, '../../dist/renderer/film.html'));
    if (place) w.webContents.setZoomFactor(place.zoom);
  });
}

module.exports = { run };
