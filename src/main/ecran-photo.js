// The spectator screen as a picture, for the devices that only show pictures: the same page,
// in a window nobody sees, that is given the figures only when a picture is wanted.
const { BrowserWindow } = require('electron');
const os = require('os');
const path = require('path');

const SIZE = [1280, 720], QUALITY = 82;

/** now(): what the page shows; done(jpeg) */
function photographer({ now, done }) {
  let w = null, open = null, timer = null, each = 0, n = 0, last = null;
  const cost = { n: 0, ms: 0, octets: 0 };
  function start() {
    w = new BrowserWindow({
      width: SIZE[0], height: SIZE[1], show: false, frame: false, skipTaskbar: true, focusable: false, backgroundColor: '#0a0e1a',
      webPreferences: { offscreen: true, preload: path.join(__dirname, 'ecran-preload.js'), additionalArguments: ['--ecran-photo'], partition: 'ecran', contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, spellcheck: false, webgl: false },
    });
    w.webContents.setFrameRate(2);
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.on('paint', (_e, _r, image) => (last = image));
    open = w.loadFile(path.join(__dirname, 'ecran-page.html')).then(() => {
      try {
        os.setPriority(w.webContents.getOSProcessId(), os.constants.priority.PRIORITY_BELOW_NORMAL);
      } catch {
        /* not allowed here */
      }
    });
  }
  // One picture of this very moment -> its number
  async function take() {
    if (!w || w.isDestroyed()) start();
    await open;
    if (!w || w.isDestroyed()) return n;
    last = null;
    w.webContents.send('ecran:show', now());
    w.webContents.invalidate();
    for (let i = 0; i < 40 && !last; i++) await new Promise((r) => setTimeout(r, 50));
    // (what was painted while the figures were on their way: the next one is whole)
    if (last) await new Promise((r) => setTimeout(r, 120));
    if (!last || !w) return n;
    const t = performance.now(), b = last.toJPEG(QUALITY);
    cost.n++;
    cost.ms += performance.now() - t;
    cost.octets += b.length;
    done(b);
    return ++n;
  }
  let busy = null;
  const turn = () => (busy ||= take().catch(() => n).finally(() => (busy = null)));
  return {
    turn,
    // ms: a picture each time; 0: only when asked
    live(ms) {
      if (ms === each) return;
      each = ms;
      clearInterval(timer);
      if (ms) timer = setInterval(turn, ms);
    },
    stop() {
      clearInterval(timer);
      each = 0;
      if (w && !w.isDestroyed()) w.destroy();
      w = open = last = null;
    },
    owns: (wc) => !!w && !w.isDestroyed() && w.webContents === wc,
    cost,
  };
}

module.exports = { photographer };
