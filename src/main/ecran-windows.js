// The screens that Windows sees (a television plugged in with HDMI, a second monitor, a
// screen joined with « Diffuser »): who they are, the spectator window on one of them, or
// the ride itself moved there. Never changes how Windows arranges them.
const path = require('path');

const SETTLE = 1200; // (ms) a screen that is plugged in speaks several times
const ACROSS = 1440; // px of the page on a television: the figures are read from the bike
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b, by = 3) => ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) < by);

// How many outputs Windows feeds: more than the screens it shows us, some of them are twins
// (« Dupliquer »). GetDisplayConfigBufferSizes, QDC_ONLY_ACTIVE_PATHS.
let ask;
function outputs() {
  if (process.platform !== 'win32') return 0;
  try {
    if (!ask) {
      const koffi = require('koffi');
      ask = koffi.load('user32.dll').func('long __stdcall GetDisplayConfigBufferSizes(uint32_t flags, _Out_ uint32_t *paths, _Out_ uint32_t *modes)');
    }
    const paths = [0], modes = [0];
    return ask(2, paths, modes) === 0 ? paths[0] : 0;
  } catch (e) {
    console.warn('screens', e.message);
    return 0;
  }
}

const clean = (s) => String(s || '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
const dots = (d) => [Math.round(d.size.width * d.scaleFactor), Math.round(d.size.height * d.scaleFactor)];
// The screen of the computer: the one of a laptop, otherwise the main one
const ownOf = (all, main) => all.find((d) => d.internal) || all.find((d) => d.id === main.id) || all[0];

/** electron: { screen, BrowserWindow }; page(): the window of the application;
 *  changed(what, about): 'list', 'in', 'out', 'limit', 'ready' */
function screens({ electron, page, changed, count = outputs, pause = SETTLE }) {
  const { screen, BrowserWindow } = electron;
  let show = null; // { win, id, key }: the spectator window
  let game = null; // { id, key, was }: the ride is on a television
  let known = new Map(), timer = null, moving = Promise.resolve();

  const all = () => screen.getAllDisplays();
  const byId = (id) => all().find((d) => String(d.id) === String(id)) || null;
  const own = () => ownOf(all(), screen.getPrimaryDisplay());
  const about = (d, i) => {
    const [width, height] = dots(d), name = clean(d.label);
    // (key: the same screen another day; its number changes with the socket)
    return { id: String(d.id), key: name || `n${d.id}`, name: name || `Écran ${i + 1}`, width, height, scale: Math.round(d.scaleFactor * 100), hz: Math.round(d.displayFrequency || 0) };
  };
  function list() {
    const l = all(), mine = own(), n = count();
    return {
      displays: l.map((d, i) => ({ ...about(d, i), own: d.id === mine.id, show: !!show && show.id === String(d.id), game: !!game && game.id === String(d.id) })),
      twin: n > l.length,
    };
  }

  // Between two screens of different scales Windows sizes a window with the scale of the
  // one it leaves: it is said again until it is right.
  async function put(w, b) {
    for (let i = 0; i < 4 && !w.isDestroyed(); i++) {
      if (i && same(w.getBounds(), b, i > 1 ? 3 : 1)) return true;
      w.setBounds(b);
      await wait(40 + 60 * i);
    }
    return !w.isDestroyed() && same(w.getBounds(), b);
  }

  // ---------------------------------------------- the spectator window ---
  async function open(id, { beside = false } = {}) {
    const d = byId(id);
    if (!d) throw new Error('Cet écran n’est plus là.');
    if (show && show.id === String(id)) return;
    close();
    const b = beside ? d.workArea : d.bounds;
    const w = new BrowserWindow({
      ...b, show: false, frame: false, thickFrame: false, resizable: false, movable: false, minimizable: false, fullscreenable: false, skipTaskbar: true,
      focusable: false, // (the keys stay with the ride)
      hasShadow: false, enableLargerThanScreen: true, autoHideMenuBar: true, backgroundColor: '#0a0e1a', title: 'CycloSim 3D · Écran spectateur',
      webPreferences: { preload: path.join(__dirname, 'ecran-preload.js'), partition: 'ecran', contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, spellcheck: false, webgl: false },
    });
    show = { win: w, id: String(id), key: about(d, 0).key, beside };
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.on('render-process-gone', () => show && show.win === w && (close(), changed('gone')));
    w.on('closed', () => {
      if (!show || show.win !== w) return;
      show = null;
      changed('list');
    });
    // (over the bar of Windows, that a second screen may have too)
    if (!beside) w.setAlwaysOnTop(true, 'screen-saver');
    await w.loadFile(path.join(__dirname, 'ecran-page.html'));
    if (w.isDestroyed()) return;
    w.showInactive();
    await put(w, b);
  }
  function close() {
    const s = show;
    show = null;
    if (s && !s.win.isDestroyed()) s.win.destroy();
  }

  // ------------------------------------------------ the ride over there ---
  const left = (w, event, ms) => new Promise((r) => {
    const t = setTimeout(r, ms);
    w.once(event, () => (clearTimeout(t), r()));
  });
  // The 3D is never drawn at more points than on the screen of the computer
  const limit = () => {
    const [w, h] = dots(own());
    changed('limit', game ? w * h : 0);
  };
  const zoom = (w, d) => w.webContents.setZoomFactor(game && d ? Math.max(0.5, Math.min(4, d.bounds.width / ACROSS)) : 1);
  const inTurn = (f) => (moving = moving.then(f, f));
  const go = (id) => inTurn(async () => {
    const w = page(), d = byId(id);
    if (!d) throw new Error('Cet écran n’est plus là.');
    if (!w || (game && game.id === String(id))) return;
    if (!game) game = { was: { full: w.isFullScreen(), max: w.isMaximized(), bounds: w.getNormalBounds() } };
    Object.assign(game, { id: String(id), key: about(d, 0).key });
    limit();
    if (show && show.id === String(id)) close();
    if (w.isMinimized()) w.restore();
    if (w.isFullScreen()) {
      const p = left(w, 'leave-full-screen', 900);
      w.setFullScreen(false);
      await p;
    }
    if (w.isMaximized()) w.unmaximize();
    w.setMinimumSize(320, 240); // (a television at 300 % is small, counted in the units of Windows)
    // full screen is on the screen where the window is: first there, then full
    const a = d.workArea, b = { x: a.x + Math.round(a.width * 0.1), y: a.y + Math.round(a.height * 0.1), width: Math.round(a.width * 0.8), height: Math.round(a.height * 0.8) };
    await put(w, b);
    if (w.isDestroyed()) return;
    zoom(w, d);
    const p = left(w, 'enter-full-screen', 900);
    w.setFullScreen(true);
    await p;
    await wait(120);
    if (w.isDestroyed() || !game || !byId(id)) return;
    if (!same(w.getBounds(), d.bounds)) await put(w, d.bounds);
    w.show();
    w.focus();
  });
  const back = () => inTurn(async () => {
    const w = page(), g = game;
    if (!g) return;
    game = null;
    if (!w || w.isDestroyed()) return;
    if (w.isFullScreen()) {
      const p = left(w, 'leave-full-screen', 900);
      w.setFullScreen(false);
      await p;
    }
    if (w.isDestroyed()) return;
    zoom(w, null);
    // where it was, if there is still a screen there
    const m = own().workArea, was = g.was.bounds, inside = all().some((d) => was.x + was.width / 2 >= d.bounds.x && was.x + was.width / 2 < d.bounds.x + d.bounds.width && was.y + 20 >= d.bounds.y && was.y + 20 < d.bounds.y + d.bounds.height);
    await put(w, inside ? was : { x: m.x + 20, y: m.y + 20, width: Math.min(was.width, m.width - 40), height: Math.min(was.height, m.height - 40) });
    if (w.isDestroyed()) return;
    w.setMinimumSize(1100, 680);
    if (g.was.max) w.maximize();
    if (g.was.full) w.setFullScreen(true);
    w.focus();
    limit();
  });

  // ------------------------------------------ plugged in, unplugged… ---
  function look() {
    timer = null;
    const l = all(), now = new Map(l.map((d, i) => [String(d.id), about(d, i)])), mine = String(own().id);
    const came = [...now.values()].filter((d) => !known.has(d.id) && d.id !== mine), gone = [...known.values()].filter((d) => !now.has(d.id));
    known = now;
    if (show) {
      const d = byId(show.id);
      if (d) void put(show.win, show.beside ? d.workArea : d.bounds); // (its size has changed)
    }
    if (game && byId(game.id)) {
      const w = page(), d = byId(game.id);
      if (w && !w.isDestroyed()) {
        zoom(w, d);
        limit();
      }
    }
    changed('list');
    for (const d of gone) changed('out', d);
    for (const d of came) changed('in', d);
  }
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(look, pause);
  };
  // (at once: a window that shows nothing to anybody does not stay)
  const removed = (_e, d) => {
    const id = String(d.id), { name, key } = known.get(id) || about(d, 0);
    if (show && show.id === id) {
      close();
      changed('lost', { id, name, key, mode: 'show' });
    }
    if (game && game.id === id) {
      changed('lost', { id, name, key, mode: 'game' });
      void back();
    }
    soon();
  };
  function start() {
    known = new Map(all().map((d, i) => [String(d.id), about(d, i)]));
    screen.on('display-added', soon);
    screen.on('display-removed', removed);
    screen.on('display-metrics-changed', soon);
    // (« Dupliquer » changes nothing for the page: only Windows says it)
    const w = page();
    if (process.platform === 'win32' && w) w.hookWindowMessage(0x007e, soon); // WM_DISPLAYCHANGE
  }
  function stop() {
    clearTimeout(timer);
    screen.removeListener('display-added', soon);
    screen.removeListener('display-removed', removed);
    screen.removeListener('display-metrics-changed', soon);
    close();
  }
  return { start, stop, list, open, close, go, back, say: (o) => show && !show.win.isDestroyed() && show.win.webContents.send('ecran:show', o), owns: (wc) => !!show && !show.win.isDestroyed() && show.win.webContents === wc, get show() { return show && show.id; }, get game() { return game && game.id; }, pid: () => (show && !show.win.isDestroyed() ? show.win.webContents.getOSProcessId() : 0) };
}

module.exports = { screens, clean, ownOf, dots, outputs };
