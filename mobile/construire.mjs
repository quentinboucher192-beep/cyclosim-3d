// The pages of the application for Android, in <out>: node construire.mjs <out> [version]
import { build } from 'esbuild';
import { brotliDecompressSync } from 'node:zlib';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = process.env.RACINE || join(here, '..'), out = process.argv[2];
const version = process.argv[3] || JSON.parse(readFileSync(join(root, 'package.json'))).version;
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'assets/signs'), { recursive: true });
const J = join(root, 'src/renderer/js'), shims = { electron: 'electron.js', fs: 'fs.js', 'fs/promises': 'fs.js', zlib: 'zlib.js', crypto: 'crypto.js', os: 'reste.js', util: 'reste.js', child_process: 'reste.js' };
// (the source of the computer stays as it is: `mobile` is beside it, wherever it is built from)
const node = {
  name: 'node on a phone',
  setup(b) {
    b.onResolve({ filter: /^(electron|fs|fs\/promises|zlib|crypto|os|util|child_process|path|buffer|fflate|@noble\/.*)$/ }, (a) => (a.pluginData ? null : shims[a.path] ? { path: join(here, 'noeud', shims[a.path]) } : b.resolve(a.path === 'path' ? 'path-browserify' : a.path === 'buffer' ? 'buffer/index.js' : a.path, { resolveDir: here, kind: a.kind, pluginData: 1 })));
    // (the squares of roads written by 1.110.0 cannot be read: others take their place)
    b.onLoad({ filter: /src\/main\/roadnet\.js$/ }, (a) => {
      const text = readFileSync(a.path, 'utf8');
      if (text.split('`v1_${').length !== 2) throw new Error('roadnet.js: v1_');
      return { contents: text.replace('`v1_${', '`t2_${'), loader: 'js', resolveDir: dirname(a.path) };
    });
    b.onResolve({ filter: /^\.\.\/\.\.\/src\// }, (a) => ({ path: join(root, a.path.slice(6)) }));
  },
};
await build({
  entryPoints: [join(here, 'page/hote.js')], bundle: true, format: 'iife', target: 'chrome100', outfile: join(out, 'hote.js'), minify: true, legalComments: 'none', logLevel: 'warning',
  define: { __VERSION__: JSON.stringify(version), __dirname: '"/app/src/main"', global: 'globalThis' }, inject: [join(here, 'noeud/globaux.js')], plugins: [node],
});

// The screens, without what draws the 3D
const NO3D = 'La 3D reste sur l’ordinateur : cette fonction n’est pas encore sur le téléphone.';
const swaps = JSON.parse(readFileSync(join(here, 'page/changes.json')));
const page = {
  name: 'the screens of a phone',
  setup(b) {
    b.onResolve({ filter: /^mobile:/ }, (a) => ({ path: join(here, 'page', a.path.slice(7)) }));
    b.onResolve({ filter: /\/(ride|replay|preview|watch|world3d|setup|ridecalendar)\.js$/ }, (a) => (a.pluginData ? null : null));
    b.onResolve({ filter: /^src:/ }, (a) => ({ path: join(J, a.path.slice(4)) }));
    b.onLoad({ filter: /src\/renderer\/js\/.*\.js$/ }, (a) => {
      const name = a.path.slice(a.path.indexOf('src/renderer/js/') + 16), list = swaps[name];
      if (!list) return null;
      let text = readFileSync(a.path, 'utf8');
      for (const [from, to] of list) {
        if (text.split(from).length !== 2) throw new Error(`${name}: « ${from.slice(0, 80)} » found ${text.split(from).length - 1} times`);
        text = text.replace(from, () => to);
      }
      return { contents: text, loader: 'js', resolveDir: dirname(a.path) };
    });
    b.onResolve({ filter: /\.(glb|ogg)$/ }, () => ({ path: 'none', namespace: 'none' }));
    b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export default null;' }));
  },
};
const made = await build({
  entryPoints: [join(J, 'app.js')], bundle: true, format: 'esm', target: 'chrome100', outfile: join(out, 'app.js'), minifyWhitespace: true, minifySyntax: true, legalComments: 'none', external: ['./functions.js'], define: { __NO3D__: JSON.stringify(NO3D) }, plugins: [page], logLevel: 'warning', metafile: true,
});
writeFileSync(join(out, '../meta.json'), JSON.stringify(made.metafile));
await build({ entryPoints: [join(J, 'route/loopwork.js')], bundle: true, format: 'iife', target: 'chrome100', outfile: join(out, 'loopwork.js'), minify: true, legalComments: 'none', logOverride: { 'ignored-bare-import': 'silent' }, plugins: [page], logLevel: 'warning' });
writeFileSync(join(out, 'functions.js'), 'export default {};');
await build({ entryPoints: [join(here, 'page/telephone.js')], bundle: true, format: 'iife', target: 'chrome100', outfile: join(out, 'telephone.js'), minify: true, plugins: [page], logLevel: 'warning' });
cpSync(join(root, 'src/renderer/styles.css'), join(out, 'styles.css'));
cpSync(join(here, 'page/telephone.css'), join(out, 'telephone.css'));
for (const f of ['icon.png', 'views', 'bikes']) cpSync(join(root, 'assets', f), join(out, 'assets', f), { recursive: true });
writeFileSync(join(out, 'assets/signs/signs.bin.br'), brotliDecompressSync(readFileSync(join(root, 'assets/signs/signs.bin.br')))); // (open: a phone does not know this packing, the .apk packs it)
const html = readFileSync(join(root, 'src/renderer/index.html'), 'utf8');
writeFileSync(join(out, 'index.html'), html
  .replace('width=device-width, initial-scale=1', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover')
  .replace('<link rel="stylesheet" href="styles.css" />', '<link rel="stylesheet" href="styles.css" />\n    <link rel="stylesheet" href="telephone.css" />')
  .replace('<script type="module" src="app.js"></script>', '<script src="telephone.js"></script>\n    <script src="hote.js"></script>\n    <script type="module" src="app.js"></script>'));
console.log('pages', out, version);
