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

// A model asked for with import() is a file of its own beside the page, read when
// a 3D is opened and not at each start: import('….glb') -> trees.glb.js.
const models = new Set();
const apart = {
  name: 'models apart',
  setup(b) {
    b.onResolve({ filter: /\.glb$/ }, (a) => {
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
for (const f of models) await build({ entryPoints: [f], bundle: true, format: 'esm', target: 'chrome120', minify: true, loader: { '.glb': 'binary' }, outfile: join(out, basename(f) + '.js') });

writeNames(out);
cpSync(join(root, 'src/renderer/index.html'), join(out, 'index.html'));
for (const f of ['voice-tap.js', 'voice-talk.js']) cpSync(join(root, 'src/renderer', f), join(out, f));
cpSync(join(root, 'src/renderer/styles.css'), join(out, 'styles.css'));
cpSync(join(root, 'assets'), join(out, 'assets'), { recursive: true });
console.log('Renderer built ->', out);
