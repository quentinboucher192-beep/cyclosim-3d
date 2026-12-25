// Prepares the views from above that come with the app, so that the first start
// shows them without any download:
//   - the great classics: IGN aerial photos (Licence Ouverte Etalab) or
//     Sentinel-2 cloudless 2016 by EOX (CC BY 4.0);
//   - the demonstration routes, invented places: the shaded relief of the 3D
//     world itself, never the photo of somewhere else.
//
//   npx electron tools/make-views.mjs [id…]     (all of them without an id)
//
// Writes assets/views/<id>.webp and src/renderer/js/views/shipped.js. To run
// again when a classic is added, or when the frames of views/frame.js change.
import { app, BrowserWindow } from 'electron';
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'assets', 'views'), LIST = path.join(root, 'src/renderer/js/views/shipped.js');
const MAX_BYTES = (+process.env.MAX_KB || 70) * 1024;
// (the hundreds of climbs of « Cols »: at the size of a card on a fine screen)
const SMALL_BYTES = 34 * 1024, SMALL = [720, 660, 600];
// The best photo of each climb, chosen by eye: source, and zoom above the one
// of the app (more tiles for the same size: finer). The satellite is taken
// where aerial photos of two different days meet in the middle of the picture.
const CHOICE = { galibier: { source: 's2' }, peyresourde: { source: 's2' }, aubisque: { dz: 1 } };
const DEFAULT = { source: 'ign', dz: 0 };

const work = path.join(app.getPath('temp'), 'cyclosim-make-views');
app.setPath('userData', work); // (the tiles are kept there between two runs)
const tiles = createRequire(import.meta.url)('../src/main/tiles.js');

async function page() {
  const js = path.join(work, 'page.js'), html = path.join(work, 'page.html');
  fs.mkdirSync(work, { recursive: true });
  await build({
    entryPoints: [path.join(root, 'tools/make-views-page.js')],
    bundle: true,
    format: 'iife',
    target: 'chrome120',
    loader: { '.glb': 'empty' },
    outfile: js,
    logLevel: 'error',
  });
  fs.writeFileSync(html, '<!doctype html><meta charset="utf-8"><title>views</title><script src="page.js"></script>');
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  win.webContents.on('console-message', (e) => console.log('  page:', e.message));
  await win.loadFile(html);
  return (name, ...args) => win.webContents.executeJavaScript(`makeViews.${name}(${args.map((a) => JSON.stringify(a)).join(',')})`);
}

async function main() {
  const call = await page(), only = process.argv.slice(2).filter((a) => !a.startsWith('-') && !/\.mjs$/.test(a));
  let shipped = [];
  if (only.length && fs.existsSync(LIST)) shipped = (await import(`file://${LIST}?${Date.now()}`)).SHIPPED;
  fs.mkdirSync(OUT, { recursive: true });
  const all = await call('list'), done = [];
  for (const { id, kind, small } of all) {
    if (only.length && !only.includes(id)) {
      const had = shipped.find((s) => s.id === id);
      if (had) done.push(had);
      continue;
    }
    let r;
    if (kind === 'demo') r = await call('demo', id, MAX_BYTES);
    else {
      const want = { ...DEFAULT, ...CHOICE[id] };
      const shot = async (source, dz) => {
        const list = await call('tiles', id, source, dz), st = await tiles.download(`make-${id}`, list, () => {});
        if (st.failed) throw new Error(`${st.failed} tiles missing`);
        return call('photo', id, source, dz, (await tiles.read(list)).map((b) => Buffer.from(b).toString('base64')), small ? SMALL_BYTES : MAX_BYTES, small ? SMALL : null);
      };
      try {
        r = await shot(want.source, want.dz);
      } catch (e) { // (no aerial photo beyond the border: the satellite)
        console.log(`${id}: ${e.message}`);
        r = await shot('s2', 0).catch((x) => console.log(`${id}: no picture, ${x.message}`));
      }
      if (!r) continue;
    }
    const file = `${id}.webp`;
    fs.writeFileSync(path.join(OUT, file), Buffer.from(r.data, 'base64'));
    done.push({ id, file, ...r.info });
    console.log(`${id.padEnd(14)} ${r.info.src.padEnd(5)} ${r.info.w}x${r.info.h}  ${Math.round((r.data.length * 3) / 4 / 1024)} kB  quality ${r.quality}${r.grain ? `, grain smoothed (${r.grain})` : ''}`);
  }
  const num = (v) => +v.toFixed(9), line = (s) => `  ${JSON.stringify({ ...s, box: s.box.map(num), track: s.track.map(num) })},`;
  fs.writeFileSync(LIST, `// Pictures that come with the app, written by tools/make-views.mjs.
// box: what the picture shows, track: box of the route (world units, see
// frame.js), length: of the route (m). src: whose picture it is.
export const SHIPPED = [
${done.map(line).join('\n')}
];
`);
}

app.whenReady().then(main).then(() => app.exit(0), (e) => {
  console.error(e);
  app.exit(1);
});
