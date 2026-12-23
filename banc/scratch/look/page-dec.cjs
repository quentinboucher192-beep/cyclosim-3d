// Is a photograph decoded beside the page the same, to the byte? node page-dec.cjs <project>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const proj = process.argv[2];
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<!doctype html><body>'); return; } fs.readFile(proj + u, (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': u.endsWith('webp') ? 'image/webp' : 'image/jpeg' }); r.end(d); }); });
srv.listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage();
  await p.goto(`http://localhost:${srv.address().port}/`);
  const list = ['materials/ground/forrest_ground_01_c.jpg', 'materials/ground/aerial_rocks_02_n.jpg', 'materials/leafy_grass_col.jpg', 'materials/asphalt_02_col.jpg', 'materials/road/ground.jpg', 'materials/road/wear.jpg', 'materials/road/grain.jpg', 'materials/rooms/rooms.webp', 'models/trees/cards_col.webp', 'models/trees/far_col.webp', 'models/trees/far_nrm.jpg', 'models/trees/bark_col.jpg'];
  for (const f of list) console.log(f, JSON.stringify(await p.evaluate(async (f) => {
    const src = '/assets/' + f, im = new Image(); im.src = src; await im.decode();
    const get = (x, w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); const t = performance.now(); g.drawImage(x, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data; return [d, performance.now() - t]; };
    const W = im.naturalWidth, H = im.naturalHeight, out = { size: [W, H] };
    let t = performance.now(); const bm = await createImageBitmap(await (await fetch(src)).blob(), { imageOrientation: 'from-image', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); out.decode = Math.round(performance.now() - t);
    const cmp = (a, b) => { let n = 0, m = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { n++; m = Math.max(m, Math.abs(a[i] - b[i])); } return n ? `${n} differ, by ${m}` : 'same'; };
    for (const [n, w, h] of [['full', W, H], ['1024', 1024, 1024], ['512', 512, 512]]) { const a = get(im, w, h), c = get(bm, w, h); out[n] = cmp(a[0], c[0]) + ` (${a[1].toFixed(0)} / ${c[1].toFixed(0)} ms)`; }
    // sent to the card
    const gl = document.createElement('canvas').getContext('webgl2'), tex = (x, flip) => { const T = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, T); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); const t = performance.now(); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, H); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, x); const ms = performance.now() - t; const F = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, F); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T, 0); const d = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, d); gl.deleteTexture(T); return [d, ms]; };
    const fl = await createImageBitmap(await (await fetch(src)).blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const a = tex(im, true), c = tex(fl, false); out.card = cmp(a[0], c[0]) + ` (${a[1].toFixed(0)} / ${c[1].toFixed(0)} ms)`;
    return out;
  }, f)));
  await b.close(); srv.close(); console.log('END');
});
