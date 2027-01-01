// CycloSim 3D — Electron main process.
const { app, BrowserWindow, ipcMain, dialog, shell, session, powerSaveBlocker, Menu, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const film = require('./film');
if (film.here) return require('./film-window').run(film.here); // (only the film of a loading: nothing below)
const second = require('./second');
second.settle(); // (first: it says where the data are)
const store = require('./store');
const backup = require('./backup');
const strava = require('./strava');
const cloud = require('./cloud');
const installs = require('./installs');
const updater = require('./updater');
const music = require('./music');
const tiles = require('./tiles');
const perf = require('./perf');
const views = require('./views');
const priority = require('./priority');
const stacks = require('./stacks');
const programs = require('./programs');
const photos = require('./photos');
const towns = require('./towns');
const weather = require('./weather');
const watch = require('./watch');
const places = require('./places');
const townbook = require('./townbook');
const voice = require('./voice');
const phone = require('./phone');
const ecran = require('./ecran');
const journal = require('./journal');
const roads = require('./roads');
const signs = require('./signs');
const roadnet = require('./roadnet');

// Web Bluetooth is enabled by default on Windows/macOS; Linux needs this flag.
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-experimental-web-platform-features');

// 3D: allow WebGL on graphics chips Chromium blocklists, and offer a software
// renderer (slower, but works without a usable GPU driver).
app.commandLine.appendSwitch('ignore-gpu-blocklist');
// (a graphics card that started again may be used again at once)
app.disableDomainBlockingFor3DAPIs();
// A computer with two graphics cards: the powerful one (Windows would often
// give the one of the processor, several times slower).
app.commandLine.appendSwitch('force_high_performance_gpu');
// The shaders, once compiled, are kept from one launch to the next, and while the
// application runs: 6 MB by default, less than one landscape takes. What did
// not fit was compiled again before every ride.
app.commandLine.appendSwitch('gpu-program-cache-size-kb', '65536');
app.commandLine.appendSwitch('gpu-disk-cache-size-kb', '131072');
// Those that are written several at once never reached the disk: Chromium only
// keeps what is finished under the eyes of the page that asked. With one cache
// for each context they are all kept (measured on Windows: found again at the
// next launch, 4.2 s of work in 0.2 s).
app.commandLine.appendSwitch('enable-features', 'ANGLEPerContextBlobCache');
// Ride music starts with the ride, not with a click on a media control.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
const first = app.requestSingleInstanceLock();
if (!first) app.quit();
let trial = false; // (drawing without the graphics card, see openSoftware)
if (first && openSoftware()) {
  // (Windows: the page is drawn with SwiftShader but its window stays white)
  app.commandLine.appendSwitch('use-angle', process.platform === 'win32' ? 'd3d11-warp' : 'swiftshader');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
}

let win = null;
let btCallback = null;
let keepAwakeId = null;

// Drawing without the graphics card is on trial until the rider has answered
// that they see the application: a window that stays white looks fine from here.
// No answer, or an application closed before it: the option is turned off.
function trialFile() {
  return path.join(store.root(), 'sans-carte-graphique.essai');
}
function openSoftware() {
  if (process.env.CYCLOSIM_SOFTWARE_GL === '1') return true;
  try {
    const g = store.getSettings()?.graphics;
    if (!g || !g.softwareGL) return false;
    if (g.softwareOk === process.versions.electron) return true;
    if (fs.existsSync(trialFile())) {
      refuseSoftware();
      return false;
    }
    fs.writeFileSync(trialFile(), '');
    return (trial = true);
  } catch (e) {
    console.warn('software rendering', e);
    return false;
  }
}
function refuseSoftware() {
  const s = store.getSettings() || {};
  // (the renderer tells the rider, see ui/software.js)
  s.graphics = { ...(s.graphics || {}), softwareGL: false, softwareRefused: new Date().toISOString() };
  store.setSettings(s);
  fs.rmSync(trialFile(), { force: true });
}
function leaveSoftware(why) {
  if (!trial) return;
  trial = false;
  console.warn('software rendering refused:', why);
  refuseSoftware();
  app.relaunch();
  app.exit(0);
}
app.on('child-process-gone', (_e, d) => {
  if (d.type === 'GPU' && d.reason !== 'clean-exit') leaveSoftware('GPU ' + d.reason);
});

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
    backgroundColor: '#0b1020',
    title: 'CycloSim 3D',
    icon: path.join(__dirname, '../../assets/icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false, // (its dictionary would be asked for on the network)
    },
  });
  Menu.setApplicationMenu(null);
  perf.watchWindow(win);
  priority.watch(win);
  const show = () => {
    if (!win || win.isDestroyed() || win.isVisible()) return;
    win.maximize();
    win.show();
  };
  win.once('ready-to-show', show);
  // whatever happens to the pictures: a window, never a hidden process
  setTimeout(show, 10000);
  const page = path.join(__dirname, '../../dist/renderer/index.html');
  win.loadFile(page);
  // (at once, with « Chargement… »: on a busy computer the page needs seconds, and
  // nothing on the screen looks like an application that does not start)
  setTimeout(show, 0);
  // The page stopped (out of memory…): it starts again by itself instead of an
  // empty window, and tells the rider (ui/software.js). Not twice in a minute.
  let goneAt = -1e9;
  win.webContents.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit' || !win || win.isDestroyed() || performance.now() - goneAt < 60000) return;
    goneAt = performance.now();
    if (keepAwakeId !== null) powerSaveBlocker.stop(keepAwakeId);
    keepAwakeId = null;
    setTimeout(() => win && !win.isDestroyed() && win.loadFile(page, { hash: 'relance' }), 300);
  });

  // Bluetooth device chooser: forward the discovered devices to our own UI.
  win.webContents.on('select-bluetooth-device', (event, deviceList, callback) => {
    event.preventDefault();
    btCallback = callback;
    win.webContents.send(
      'bt:devices',
      deviceList.map((d) => ({ id: d.deviceId, name: d.deviceName || '' }))
    );
  });

  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    } else if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
      win.webContents.toggleDevTools();
      e.preventDefault();
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!String(url || e.url).startsWith('file:')) e.preventDefault();
  });
  win.on('closed', () => (win = null));
  film.init({ window: win, send: toPage });
  ecran.init({ window: () => win, send: toPage, keep: { get: () => store.getSecrets().ecran || {}, set: (v) => store.setSecrets({ ...store.getSecrets(), ecran: v }) } });
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    if (!win.isVisible()) win.show();
    win.focus();
  }
});

app.whenReady().then(() => {
  if (!first) return;
  installs.start();
  // Accept "just works" BLE pairing prompts (Windows / Linux).
  try {
    session.defaultSession.setBluetoothPairingHandler((details, callback) => {
      callback({ confirmed: true });
    });
  } catch {
    /* not available on this platform */
  }
  session.defaultSession.setPermissionCheckHandler(() => true);
  stacks.allow(session.defaultSession);
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['ws://*/*', 'wss://*/*'] }, (d, go) => go({ cancel: !cloud.door(d.url) }));
  createWindow();
  store.warm(); // (the lists are read while the page gets ready)
  if (trial) setTimeout(() => leaveSoftware('no answer'), 60000); // (the page asks, and counts 25 s)
  // (the updates are the business of the first window)
  if (!second.here) updater.init({
    send: (st) => win && !win.isDestroyed() && win.webContents.send('update:status', st),
    autoEnabled: () => store.getSettings()?.updates?.auto !== false,
  });
});

app.on('window-all-closed', () => app.quit());

// ---------------------------------------------------------------- IPC ----
const handle = (ch, fn) =>
  ipcMain.handle(ch, async (_e, ...args) => {
    return await perf.timed(ch, fn, args);
  });

handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, dataDir: store.root(), electron: process.versions.electron, softwareTrial: trial, second: second.here, quiet: process.env.CYCLOSIM_QUIET === '1' }));
// (the page only shows it to whoever keeps the server; checked here too)
handle('app:openSecond', (line) => {
  const c = cloud.state();
  if (!c.joined || !c.me || c.me.role !== 'owner') throw new Error('Cette option est réservée à la personne qui tient le serveur.');
  if (line && !String(line).startsWith(`${c.url}#`)) throw new Error('Invitation inconnue.');
  second.open(line ? String(line).slice(0, 300) : '');
});
handle('app:secondWants', () => second.wants());
handle('app:forgetSecond', () => second.forget());
// A word from Windows when the application is behind another window (messages of the clan)
handle('app:tell', ({ title, text } = {}) => {
  if (!win || win.isFocused() || !Notification.isSupported()) return false;
  if (process.platform === 'win32') app.setAppUserModelId('app.cyclosim.desktop'); // (the name of its shortcut: without it Windows shows nothing)
  const n = new Notification({ title: String(title || '').slice(0, 80), body: String(text || '').slice(0, 240), silent: true });
  n.on('click', () => {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  n.show();
  return true;
});
handle('app:openDataDir', () => shell.openPath(store.root()));
handle('app:restart', async () => {
  try {
    win.webContents.session.flushStorageData();
  } catch {
    /* the window is gone */
  }
  await new Promise((r) => setTimeout(r, 400));
  app.relaunch();
  app.exit(0);
});
const tellBackup = (v) => toPage('backup:progress', v);
const ZIP = [{ name: 'Sauvegarde CycloSim 3D', extensions: ['zip'] }];
let lookedAt = null; // (only the file the rider has chosen is ever read)
handle('backup:conf', () => backup.getConf());
handle('backup:set', (q = {}) => backup.setConf({ auto: !!q.auto }));
handle('backup:folder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Dossier des sauvegardes', defaultPath: backup.getConf().dir || app.getPath('documents'), properties: ['openDirectory', 'createDirectory'] });
  return r.canceled || !r.filePaths[0] ? null : backup.setConf({ dir: r.filePaths[0], auto: true, last: 0 });
});
handle('backup:make', async () => {
  const r = await dialog.showSaveDialog(win, { title: 'Enregistrer la sauvegarde', defaultPath: path.join(backup.getConf().dir || app.getPath('documents'), backup.nameOf(new Date())), filters: ZIP });
  return r.canceled || !r.filePath ? null : backup.make(r.filePath, app.getVersion(), tellBackup);
});
handle('backup:choose', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choisir une sauvegarde', defaultPath: backup.getConf().dir || app.getPath('documents'), properties: ['openFile'], filters: ZIP });
  if (r.canceled || !r.filePaths[0]) return null;
  const q = await backup.look(r.filePaths[0]);
  lookedAt = q.file;
  return q;
});
handle('backup:restore', (file, opts) => {
  if (!lookedAt || file !== lookedAt) throw new Error('Choisissez d’abord une sauvegarde.');
  return backup.restore(file, opts, tellBackup);
});
handle('backup:weekly', () => backup.weekly(app.getVersion()));
handle('app:softwareRendering', (on) => {
  const s = store.getSettings() || {};
  s.graphics = { ...(s.graphics || {}), softwareGL: !!on };
  store.setSettings(s);
  fs.rmSync(trialFile(), { force: true });
  app.relaunch();
  app.exit(0);
});
handle('app:softwareAnswer', (seen) => {
  if (!seen) return leaveSoftware('no answer');
  trial = false;
  fs.rmSync(trialFile(), { force: true });
});
handle('win:fullscreen', () => {
  if (win) win.setFullScreen(!win.isFullScreen());
  return win ? win.isFullScreen() : false;
});
handle('shell:open', (url) => {
  if (/^https:\/\//.test(String(url))) shell.openExternal(String(url));
});
handle('shell:reveal', (p) => shell.showItemInFolder(String(p)));

handle('update:state', () => updater.getState());
handle('update:check', () => updater.check(true));
handle('update:download', () => updater.download());
handle('update:install', () => updater.install());

handle('music:import', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Ajouter des morceaux à la playlist',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Fichiers audio', extensions: music.EXT }],
  });
  if (r.canceled) return { tracks: [], errors: [] };
  return music.importFiles(r.filePaths);
});
handle('music:read', (file) => music.read(file));
handle('music:remove', (file) => music.remove(file));

handle('tiles:estimate', (list) => tiles.estimate(list));
handle('tiles:download', (jobId, list) =>
  tiles.download(String(jobId), list, (st) => win && !win.isDestroyed() && win.webContents.send('tiles:progress', st)),
);
handle('tiles:cancel', (jobId) => tiles.cancel(String(jobId)));
handle('tiles:read', (list) => tiles.read(list));
handle('tiles:has', (list) => tiles.has(list));
handle('tiles:cacheInfo', () => tiles.cacheInfo());
handle('tiles:clearCache', () => tiles.clearCache());
handle('tiles:inventory', () => tiles.inventory());
handle('tiles:remove', (what) => tiles.remove(what));

handle('programs:list', (quality, from, count) => programs.list(String(quality), from >>> 0, count >>> 0));

// The film of the loading screen
film.register(handle, ipcMain);

handle('photos:save', (title, list) => photos.save(title, list || []));
handle('photos:add', (dir, title, b) => photos.add(dir, title, b));
handle('photos:story', (title, b) => photos.story(title, b));
handle('photos:view', (title, b) => photos.view(title, b));
handle('photos:read', (dir) => photos.read(dir));
handle('photos:open', (dir) => photos.open(dir));
handle('places:list', (id) => places.list(id));
handle('places:image', (id, n) => places.image(id, n));
handle('places:find', (id, line, step) => places.find(id, line, step, (p) => toPage('places:progress', p)));
handle('places:download', (id, list) => places.download(id, list, (p) => toPage('places:progress', p)));
handle('places:drop', (id) => places.drop(id));
handle('places:move', (id, at) => places.move(id, at));
handle('places:stop', () => places.stop());
handle('weather:along', (pts) => weather.along(pts));
handle('towns:along', (pts) => towns.along(pts));
handle('towns:at', (pts) => towns.at(pts));
handle('towns:ride', (id, lines) => townbook.ride(String(id), lines));
handle('towns:all', () => townbook.all());
handle('watch:find', () => watch.find());
handle('watch:put', (root, name, bytes) => watch.put(String(root), name, bytes));
handle('watch:keep', (name, text) => { // (a route, in the downloads, never over another file)
  const base = path.basename(String(name)).replace(/\.gpx$/i, '').replace(/[^\w-]+/g, '-').slice(0, 60) || 'parcours', dir = app.getPath('downloads');
  if (String(text).length > 3e7) throw new Error('Trace trop longue.');
  for (let i = 1; i < 500; i++) {
    const file = `${base}${i > 1 ? `-${i}` : ''}.gpx`, to = path.join(dir, file);
    try {
      fs.writeFileSync(to, String(text), { flag: 'wx' });
      return { path: to, name: file };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
  throw new Error('Trop de fichiers de ce nom.');
});
handle('towns:names', () => townbook.names());
handle('roads:road', (a, b, ways) => roads.road(a, b, ways));
handle('roads:loop', (pts, quick) => roads.loop(pts, quick));
handle('roads:altitudes', (pts) => roads.altitudes(pts));
handle('signs:within', (boxes) => signs.within(boxes));
handle('roads:find', (text) => roads.find(text));
handle('roads:squares', (id, keys) => roadnet.squares(id, keys, (p) => toPage('roads:progress', p)));
handle('roads:under', (id, line) => roadnet.under(id, line));
handle('roads:stopSquares', (id) => roadnet.stop(id));
handle('voice:status', () => voice.status());
handle('voice:download', () => voice.download((p) => win && !win.isDestroyed() && win.webContents.send('voice:progress', p)));
handle('voice:start', (phrases, others) => voice.start(phrases, others, (m) => win && !win.isDestroyed() && win.webContents.send('voice:heard', m)));
handle('voice:stop', () => voice.stop());
handle('voice:windowsPage', (id) => voice.windowsPage(id));
ipcMain.on('voice:sound', (_e, b) => voice.sound(b));
const toPage = (channel, v) => win && !win.isDestroyed() && win.webContents.send(channel, v);
handle('phone:start', async (fresh) => {
  const { key, ...st } = await phone.start({ kept: store.getSecrets().phone, fresh: !!fresh, onAsk: (q) => toPage('phone:ask', q), onChange: (s) => toPage('phone:change', s) });
  if (key !== store.getSecrets().phone) store.setSecrets({ ...store.getSecrets(), phone: key });
  return st;
});
for (const k of ['start', 'again', 'add', 'end', 'read']) handle(`journal:${k}`, (x) => journal[k](x));
handle('phone:stop', () => phone.stop());
handle('phone:share', (file) => phone.share(file));
ecran.register(handle, ipcMain);
ipcMain.on('phone:say', (_e, ride) => phone.say(ride));
ipcMain.on('phone:answer', (_e, n, text) => phone.answer(n, text));

handle('views:list', () => views.list());
handle('views:read', (id) => views.read(id));
handle('views:save', (id, info, bytes) => views.save(id, info, bytes));

handle('settings:get', () => store.getSettings());
handle('settings:set', (s) => store.setSettings(s));
handle('folders:get', () => store.getFolders());
handle('folders:set', (tree) => store.setFolders(tree));

for (const kind of store.KINDS) {
  handle(kind + ':list', () => store.list(kind));
  handle(kind + ':get', (id) => store.get(kind, id));
  handle(kind + ':patchMeta', (id, patch) => store.patchMeta(kind, id, patch));
  handle(kind + ':save', (doc, meta) => store.save(kind, doc, meta));
  handle(kind + ':saveMeta', (meta) => store.saveMeta(kind, meta));
  handle(kind + ':remove', (id) => {
    if (kind === 'routes' || kind === 'tracks') views.remove(id);
    if (kind === 'routes') places.drop(id);
    return store.remove(kind, id);
  });
}
handle('rides:saveFit', (id, bytes) => store.saveBinary('rides', id, 'fit', bytes));

handle('files:open', async (opts = {}) => {
  const r = await dialog.showOpenDialog(win, {
    title: opts.title || 'Ouvrir',
    properties: ['openFile', 'multiSelections'],
    filters: opts.filters || [{ name: 'Tous les fichiers', extensions: ['*'] }],
  });
  if (r.canceled) return [];
  return r.filePaths.map((p) => {
    const st = fs.statSync(p);
    if (st.size > 60 * 1024 * 1024) throw new Error('Fichier trop volumineux : ' + path.basename(p));
    return opts.binary ? { name: path.basename(p), bytes: new Uint8Array(fs.readFileSync(p)) } : { name: path.basename(p), text: fs.readFileSync(p, 'utf8') };
  });
});

handle('files:save', async (opts = {}, data) => {
  const r = await dialog.showSaveDialog(win, {
    title: opts.title || 'Enregistrer',
    defaultPath: path.join(app.getPath(opts.folder || 'documents'), opts.defaultName || 'fichier'),
    filters: opts.filters || [],
  });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, typeof data === 'string' ? data : Buffer.from(data));
  return r.filePath;
});

// Streaming video writer (the MP4 muxer may seek back to patch headers).
const videoFiles = new Map();
let nextVideoId = 1;
handle('video:choose', async (defaultName) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Exporter la vidéo',
    defaultPath: path.join(app.getPath('videos'), defaultName || 'sortie.mp4'),
    filters: [{ name: 'Vidéo MP4', extensions: ['mp4'] }],
  });
  return r.canceled ? null : r.filePath;
});
// Before a film: what is left of the memory, and of the disk it goes to (MB).
handle('video:room', async (filePath) => {
  const d = await fs.promises.statfs(path.dirname(String(filePath))).catch(() => null);
  return { memory: Math.round(require('os').freemem() / 1048576), disk: d ? Math.round((d.bavail * d.bsize) / 1048576) : null };
});
// (under another name until it is whole: given up, or cut by a failure, it
// leaves nothing behind, and a film that had the same name is still there)
handle('video:open', (filePath) => {
  const part = `${filePath}.part`;
  const fd = fs.openSync(part, 'w');
  const id = nextVideoId++;
  videoFiles.set(id, { fd, path: String(filePath), part });
  return id;
});
app.on('will-quit', () => {
  voice.stop();
  phone.stop();
  ecran.stop();
  for (const f of videoFiles.values()) {
    try {
      fs.closeSync(f.fd);
      fs.unlinkSync(f.part);
    } catch {
      /* ignore */
    }
  }
});
handle('video:write', (id, position, bytes) => {
  const f = videoFiles.get(id);
  if (!f) throw new Error('Fichier vidéo fermé');
  const buf = Buffer.from(bytes);
  fs.writeSync(f.fd, buf, 0, buf.length, position);
  return true;
});
handle('video:close', (id, abort) => {
  const f = videoFiles.get(id);
  if (!f) return null;
  fs.closeSync(f.fd);
  videoFiles.delete(id);
  if (abort) {
    try {
      fs.unlinkSync(f.part);
    } catch {
      /* ignore */
    }
    return null;
  }
  const { dir, name, ext } = path.parse(f.path);
  for (let i = 1; i < 50; i++) {
    // (the one that is there may be open in a player: « nom (2).mp4 » then)
    const to = i === 1 ? f.path : path.join(dir, `${name} (${i})${ext}`);
    if (i > 1 && fs.existsSync(to)) continue;
    try {
      fs.renameSync(f.part, to);
      return to;
    } catch {
      /* the next name */
    }
  }
  return f.part;
});

perf.register(handle, () => win);

handle('power:keepAwake', (on) => {
  if (on && keepAwakeId === null) keepAwakeId = powerSaveBlocker.start('prevent-display-sleep');
  if (!on && keepAwakeId !== null) {
    powerSaveBlocker.stop(keepAwakeId);
    keepAwakeId = null;
  }
  return true;
});

// The 3D is on screen (or being prepared): before the other programs.
handle('power:first', (on) => (on ? priority.first(win) : priority.release()));

ipcMain.on('bt:select', (_e, id) => {
  if (btCallback) {
    const cb = btCallback;
    btCallback = null;
    cb(String(id || ''));
  }
});

// the count of the installations (installs.js)
handle('installs:state', () => installs.state());
handle('installs:say', (yes) => installs.say(yes === true));
// the group of friends (cloud.js)
handle('cloud:state', () => cloud.state());
handle('cloud:look', (text) => cloud.look(String(text || '')));
handle('cloud:join', (o) => cloud.join(o || {}));
handle('cloud:call', (method, way, body) => cloud.call(String(method), String(way), body));
handle('cloud:leave', () => cloud.leave());
handle('cloud:memo', () => cloud.memo());
handle('cloud:setMemo', (v) => cloud.setMemo(v));

handle('strava:status', () => strava.status());
handle('strava:setCredentials', (c) => strava.setCredentials(c));
handle('strava:connect', () => strava.connect(win));
handle('strava:disconnect', () => strava.disconnect());
handle('strava:upload', (p) => strava.upload(p));
handle('strava:routes', () => strava.routes());
handle('strava:routeGpx', (id) => strava.routeGpx(id));
handle('strava:activities', (o) => strava.activities(o || {}));
handle('strava:outside', () => strava.outside());
handle('strava:activityStreams', (id) => strava.activityStreams(id));
