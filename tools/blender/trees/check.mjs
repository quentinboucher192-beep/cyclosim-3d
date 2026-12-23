// check.mjs: do the trees work in this copy of the app? Bundles trees3d.js with
// its .glb the way scripts/build-renderer.mjs does, opens it in a headless
// Chromium, and draws one tree of each kind as a detailed mesh, a light mesh and
// a picture (treepool.js), with and without shadow maps. Stops with an error
// (exit code 1) if a shader does not compile, a file is missing, or a plant does
// not show: run it before every delivery.
//   node tools/blender/trees/check.mjs [out.png]      APP=<folder>: another copy
// (needs what the tests of the app already use: esbuild and playwright)
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = process.env.APP || join(HERE, '..', '..', '..');
const missing = ['src/renderer/js/world/trees3d.js', 'src/renderer/js/world/treepool.js', 'src/renderer/js/world/fuse.js', 'src/renderer/js/world/weather.js', 'src/renderer/js/world/light.js', ...['trees.glb', 'cards_col.webp', 'cards_nrm.jpg', 'bark_col.jpg', 'bark_nrm.jpg', 'far_col.webp', 'far_nrm.jpg', 'far_sun.webp'].map((f) => 'assets/models/trees/' + f)].filter((f) => !existsSync(join(ROOT, f)));
if (missing.length) {
  console.error('trees: NOT GOOD, missing in ' + ROOT + ': ' + missing.join(', '));
  console.error('(treepool.js and fuse.js came with release 1.4.8: the trees need them)');
  process.exit(1);
}
const { chromium } = createRequire(import.meta.url)('playwright');
const page = `
import * as THREE from 'three';
import { preloadTrees, makeTreeSet, NearTrees } from ${JSON.stringify(join(ROOT, 'src/renderer/js/world/trees3d.js'))};
import { TreePool, packTrees, look } from ${JSON.stringify(join(ROOT, 'src/renderer/js/world/treepool.js'))};
import { LAYER_SHADE } from ${JSON.stringify(join(ROOT, 'src/renderer/js/world/fuse.js'))};
const bad = [];
window.__run = async () => {
  if (!(await preloadTrees())) return { bad: ['the assets do not load'] };
  const out = [];
  for (const shadows of [true, false]) {
    const r = new THREE.WebGLRenderer({ antialias: shadows, preserveDrawingBuffer: true });
    r.setSize(960, 640);
    r.shadowMap.enabled = shadows;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.debug.onShaderError = (gl, p, vs, fs) => bad.push([gl.getProgramInfoLog(p), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs)].join(' ').slice(0, 900));
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1.5, 0.25, 500);
    scene.background = new THREE.Color(0xff00ff);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x556644, 1));
    const sun = new THREE.DirectionalLight(0xffffff, 3);
    sun.position.set(-60, 80, 60);
    sun.castShadow = shadows;
    Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 260 });
    scene.add(sun);
    sun.shadow.camera.layers.enable(LAYER_SHADE);
    const set = makeTreeSet({ antialias: shadows }), at = (k) => (k - 2.5) * 15;
    const trees = packTrees(set.kinds.flatMap((_, k) => [at(k), 0, 0, 1, 1, look(k, 1, 1, 1)]), 0, 0, 100, shadows);
    const pool = new TreePool(set, { shadows });
    pool.addTile('t', trees);
    scene.add(pool.group);
    for (const [what, r0, r1] of [['detailed', 900, 999], ['light', 0.01, 999], ['picture', 0.01, 0.02]]) {
      const near = new NearTrees(set, { quality: 'high', shadows, r0, r1, rs: r1 > 1 ? 200 : 0.02, triangles: 1e6, screens: 1e6, least: 0 });
      near.addTile('t', trees);
      scene.add(near.group);
      set.kinds.forEach(({ name, height: h }, k) => {
        camera.position.set(at(k), h * 0.5, h * 1.5 + 2);
        camera.lookAt(at(k), h * 0.48, 0);
        near.time = 0;
        near.update(camera);
        pool.update(camera);
        if (shadows) pool.shade(0, 0, 0, 0, 40);
        r.render(scene, camera);
        const gl = r.getContext(), b = new Uint8Array(4 * 960 * 640);
        gl.readPixels(0, 0, 960, 640, gl.RGBA, gl.UNSIGNED_BYTE, b);
        let n = 0;
        for (let i = 0; i < b.length; i += 4) if (!(b[i] > 240 && b[i + 1] < 40 && b[i + 2] > 240)) n++;
        out.push({ shadows, what, kind: name, share: +(n / (960 * 640)).toFixed(3) });
      });
      scene.remove(near.group);
      near.dispose();
    }
    window.__pic = r.domElement.toDataURL('image/png');
    pool.dispose();
    set.dispose();
    r.dispose();
  }
  return { bad, out };
};
window.__ready = true;`;
const { outputFiles } = await build({ stdin: { contents: page, resolveDir: ROOT, loader: 'js' }, bundle: true, format: 'esm', target: 'chrome120', write: false, loader: { '.glb': 'binary' }, logLevel: 'error', nodePaths: [join(ROOT, 'node_modules')] });
const MIME = { '.webp': 'image/webp', '.jpg': 'image/jpeg' };
const srv = createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]), f = join(ROOT, u);
  if (u === '/') r.setHeader('content-type', 'text/html').end('<!doctype html><script type="module" src="/app.js"></script>');
  else if (u === '/app.js') r.setHeader('content-type', 'text/javascript').end(outputFiles[0].contents);
  else if (u.startsWith('/assets/') && !u.includes('..') && existsSync(f)) r.setHeader('content-type', MIME[extname(f)] || 'application/octet-stream').end(readFileSync(f));
  else r.writeHead(404).end();
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
let res = { bad: ['the page never answered'], out: [] };
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(600000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall/.test(m.text()))) && errors.push(m.text().slice(0, 600)));
  await p.goto(`http://127.0.0.1:${srv.address().port}/`);
  await p.waitForFunction(() => window.__ready);
  res = await p.evaluate(() => window.__run());
  if (process.argv[2]) writeFileSync(process.argv[2], Buffer.from((await p.evaluate(() => window.__pic)).split(',')[1], 'base64'));
} catch (e) {
  errors.push(e.message);
}
await browser.close();
srv.close();
// (a plant fills a good part of the picture: 4 % at the very least)
const empty = (res.out || []).filter((o) => o.share < 0.04);
for (const e of [...res.bad, ...errors]) console.error('trees: ' + e);
for (const e of empty) console.error('trees: nothing to see', JSON.stringify(e));
const ok = !res.bad.length && !errors.length && !empty.length && res.out.length === 36;
console.log(ok ? 'trees: all six plants are drawn, near and far, with and without shadows' : 'trees: NOT GOOD');
process.exit(ok ? 0 : 1);
