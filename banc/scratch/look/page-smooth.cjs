// A picture drawn smaller or larger: an <img> and a decoded one, the same bytes? node page-smooth.cjs <project>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs');
const proj = process.argv[2];
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<!doctype html><body>'); return; } fs.readFile(proj + u, (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': u.endsWith('webp') ? 'image/webp' : 'image/jpeg' }); r.end(d); }); });
srv.listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage();
  await p.goto(`http://localhost:${srv.address().port}/`);
  for (const [f, of, w, h, q] of [['materials/road/grain.jpg', 1, 1024, 1024, 'high'], ['materials/road/ground.jpg', 3, 1024, 1024, 'high'], ['materials/road/ground.jpg', 3, 2048, 2048, 'high'], ['materials/road/wear.jpg', 3, 1024, 2048, 'high'], ['materials/leafy_grass_col.jpg', 1, 2048, 2048, 'low'], ['materials/leafy_grass_col.jpg', 1, 512, 512, 'low']]) console.log(f, w, h, q, JSON.stringify(await p.evaluate(async ([f, of, w, h, q]) => {
    const src = '/assets/' + f, im = new Image(); im.src = src; await im.decode();
    const blob = await (await fetch(src)).blob(), o = { imageOrientation: 'from-image', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }, bm = await createImageBitmap(blob, o), W = im.naturalWidth, H = im.naturalHeight / of, out = {};
    const get = (x, sy, sw, sh) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); if (q !== 'low') g.imageSmoothingQuality = q; g.drawImage(x, 0, sy, sw, sh, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
    const cmp = (a, b) => { let n = 0, m = 0, s = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d) { n++; m = Math.max(m, d); s += d; } } return n ? `${(100 * n / a.length).toFixed(1)} % differ, by ${m} at most, ${(s / a.length).toFixed(2)} mean` : 'same'; };
    const a = get(im, 0, W, H);
    out.again = cmp(a, get(im, 0, W, H));
    out.bitmap = cmp(a, get(bm, 0, W, H));
    for (const k of ['low', 'medium', 'high', 'pixelated']) { const t = performance.now(), s = await createImageBitmap(blob, 0, 0, W, H, { ...o, resizeWidth: w, resizeHeight: h, resizeQuality: k }); out['resized ' + k] = cmp(a, get(s, 0, w, h)) + ' ' + Math.round(performance.now() - t) + ' ms'; }
    const half = await createImageBitmap(bm, 0, 0, W, H, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' }); out.half = cmp(a, get(half, 0, w, h));
    return out;
  }, [f, of, w, h, q])));
  await b.close(); srv.close(); console.log('END');
});
