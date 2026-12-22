// Bundle the renderer (ES modules + three.js + mp4-muxer) into dist/renderer.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  legalComments: 'none',
  loader: { '.glb': 'binary' }, // (the models: file:// pages cannot fetch)
  logLevel: 'info',
});

cpSync(join(root, 'src/renderer/index.html'), join(out, 'index.html'));
cpSync(join(root, 'src/renderer/styles.css'), join(out, 'styles.css'));
cpSync(join(root, 'assets'), join(out, 'assets'), { recursive: true });
console.log('Renderer built ->', out);
