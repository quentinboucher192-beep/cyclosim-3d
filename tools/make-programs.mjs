// Prepares the list of the programs the 3D asks the graphics card for, so that a
// new version has them written behind its first screen, before a ride needs them
// (see src/renderer/js/world/programs.js).
//
//   npx electron tools/make-programs.mjs [low] [medium] [high]     (all three without a name)
//
// Writes assets/programs/<quality>.br. To run again before each release: the list
// is only used by the version it was made for. Without a graphics card (or in a
// container) add --software.
import { app, BrowserWindow, ipcMain } from 'electron';
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(root, 'assets', 'programs');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
// Real places first (a town with a torrent, a bare pass), then the invented ones:
// their haze is another one, so are their programs.
const PLACES = [{ classic: 'alpe', km: 1.5 }, { classic: 'galibier', km: 16 }, { demo: 0 }, { demo: 2 }];

const work = path.join(app.getPath('temp'), 'cyclosim-make-programs');
app.setPath('userData', work); // (the tiles are kept there between two runs)
if (process.argv.includes('--software')) {
  app.commandLine.appendSwitch('use-angle', 'swiftshader');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
}
const tiles = createRequire(import.meta.url)('../src/main/tiles.js');

async function page() {
  const js = path.join(work, 'page.js'), html = path.join(work, 'page.html');
  fs.mkdirSync(work, { recursive: true });
  await build({ entryPoints: [path.join(root, 'tools/make-programs-page.js')], bundle: true, format: 'iife', target: 'chrome120', outfile: js, loader: { '.glb': 'binary' }, external: ['./functions.js'], logLevel: 'error' });
  fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><base href="${pathToFileURL(root)}/"><title>programs</title><body><script src="${pathToFileURL(js)}"></script>`);
  const answer = (name, f) => ipcMain.handle(name, (_e, ...a) => f(...a));
  answer('tiles:download', (id, list) => tiles.download(String(id), list, () => {}));
  answer('tiles:read', (list) => tiles.read(list));
  answer('tiles:has', (list) => tiles.has(list));
  const win = new BrowserWindow({ show: false, webPreferences: { preload: path.join(root, 'src/main/preload.js'), backgroundThrottling: false } });
  win.webContents.on('console-message', (e) => e.level === 'error' && console.log('  page:', e.message));
  await win.loadFile(html);
  return (quality, place) => win.webContents.executeJavaScript(`makePrograms.programs(${JSON.stringify(quality)}, ${JSON.stringify(place)})`);
}

async function main() {
  const call = await page(), only = process.argv.slice(2).filter((a) => /^(low|medium|high)$/.test(a)), c = zlib.constants;
  fs.mkdirSync(OUT, { recursive: true });
  for (const quality of only.length ? only : ['low', 'medium', 'high']) {
    const all = new Map();
    for (const place of PLACES) {
      const n = all.size, list = await call(quality, place);
      for (const p of list) all.set(JSON.stringify(p), p);
      console.log(`${quality.padEnd(7)} ${JSON.stringify(place).padEnd(30)} ${list.length} programs, ${all.size - n} new`);
    }
    const text = Buffer.from(JSON.stringify({ version, programs: [...all.values()] }));
    const small = zlib.brotliCompressSync(text, { params: { [c.BROTLI_PARAM_LGWIN]: 24, [c.BROTLI_PARAM_SIZE_HINT]: text.length } });
    fs.writeFileSync(path.join(OUT, `${quality}.br`), small);
    console.log(`${quality.padEnd(7)} ${all.size} programs, ${(small.length / 1024).toFixed(0)} kB`);
  }
}

app.whenReady().then(main).then(() => app.exit(0), (e) => {
  console.error(e);
  app.exit(1);
});
