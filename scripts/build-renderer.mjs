// Bundle the renderer (ES modules + three.js + mp4-muxer) into dist/renderer.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeNames } from './function-names.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist', 'renderer');
const watch = process.argv.includes('--dev');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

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
  loader: { '.glb': 'binary' }, // (the models: file:// pages cannot fetch)
  logLevel: 'info',
});

writeNames(out);
cpSync(join(root, 'src/renderer/index.html'), join(out, 'index.html'));
cpSync(join(root, 'src/renderer/styles.css'), join(out, 'styles.css'));
cpSync(join(root, 'assets'), join(out, 'assets'), { recursive: true });
console.log('Renderer built ->', out);
