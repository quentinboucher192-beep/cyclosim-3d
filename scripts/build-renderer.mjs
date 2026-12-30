// Bundle the renderer (ES modules + three.js + mp4-muxer) into dist/renderer.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeNames } from './function-names.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist', 'renderer');
const watch = process.argv.includes('--dev');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// A model or a recording asked for with import() is a file of its own beside the page,
// read when a 3D is opened and not at each start: import('….glb') -> trees.glb.js.
const models = new Set();
const apart = {
  name: 'models apart',
  setup(b) {
    b.onResolve({ filter: /\.(glb|ogg)$/ }, (a) => {
      if (a.kind !== 'dynamic-import') return null;
      models.add(join(a.resolveDir, a.path));
      return { path: './' + basename(a.path) + '.js', external: true };
    });
  },
};

await build({
  entryPoints: [join(root, 'src/renderer/js/app.js')],
  bundle: true,
  format: 'esm',
  target: 'chrome120',
  outfile: join(out, 'app.js'),
  // (the names stay readable: the stacks of the slow pictures show them)
  minifyWhitespace: !watch,
  minifySyntax: !watch,
  sourcemap: watch ? 'both' : 'external',
  external: ['./functions.js'],
  legalComments: 'none',
  // (only a label, nothing is fetched: without it the browser does not say which
  // function was slow, as it never names the scripts of a file:// page)
  footer: { js: '//# sourceURL=http://cyclosim/app.js' },
  banner: { js: "performance.mark('code');" }, // (read and prepared: what follows is the start itself)
  loader: { '.glb': 'binary' }, // (the models: file:// pages cannot fetch)
  plugins: [apart],
  logLevel: 'info',
});
// (a module of which nothing is used is left out, whatever it does when it is read; and
// there is nobody to talk to there: no api.js)
const onlyUsed = {
  name: 'only what is used',
  setup(b) {
    b.onResolve({ filter: /^\.\.?\/.*\.js$/ }, async (a) => {
      if (a.pluginData) return null;
      if (a.path.endsWith('/api.js')) return { path: 'api', namespace: 'none' };
      const r = await b.resolve(a.path, { importer: a.importer, resolveDir: a.resolveDir, kind: a.kind, pluginData: 1 });
      return a.kind === 'import-statement' ? { ...r, sideEffects: false } : r;
    });
    b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export const api = {};' }));
  },
};
// What works beside the page while a route opens (world/beside.js): only what it uses of
// the modules of the page.
await build({
  entryPoints: [join(root, 'src/renderer/js/world/besidework.js')],
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  outfile: join(out, 'beside.js'),
  minifyWhitespace: !watch,
  minifySyntax: !watch,
  legalComments: 'none',
  loader: { '.glb': 'binary' },
  logOverride: { 'ignored-bare-import': 'silent' },
  plugins: [onlyUsed, apart],
  logLevel: 'info',
});
// The page of the film of a loading, in a process of its own (src/main/film.js)
await build({
  entryPoints: [join(root, 'src/renderer/js/filmpage.js')],
  bundle: true,
  format: 'esm',
  target: 'chrome120',
  outfile: join(out, 'filmpage.js'),
  minifyWhitespace: !watch,
  minifySyntax: !watch,
  legalComments: 'none',
  loader: { '.glb': 'binary' },
  plugins: [apart],
  logLevel: 'info',
});
// What looks for the loops of « Générer une boucle » (route/loops.js), on a thread too
await build({
  entryPoints: [join(root, 'src/renderer/js/route/loopwork.js')],
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  outfile: join(out, 'loopwork.js'),
  minifyWhitespace: !watch,
  minifySyntax: !watch,
  legalComments: 'none',
  plugins: [onlyUsed],
  logLevel: 'info',
});
for (const f of models) await build({ entryPoints: [f], bundle: true, format: 'esm', target: 'chrome120', minify: true, loader: { '.glb': 'binary', '.ogg': 'binary' }, outfile: join(out, basename(f) + '.js') });

writeNames(out);
for (const f of ['index.html', 'film.html']) cpSync(join(root, 'src/renderer', f), join(out, f));
for (const f of ['voice-tap.js', 'voice-talk.js', 'place-sound.js']) cpSync(join(root, 'src/renderer', f), join(out, f));
cpSync(join(root, 'src/renderer/styles.css'), join(out, 'styles.css'));
cpSync(join(root, 'assets'), join(out, 'assets'), { recursive: true });
console.log('Renderer built ->', out);
