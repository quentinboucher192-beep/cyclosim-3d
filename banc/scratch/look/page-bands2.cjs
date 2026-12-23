// An <img> drawn at another size, a band at a time: the same bytes as in one go? node page-bands2.cjs <project>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs');
const proj = process.argv[2];
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<!doctype html><body>'); return; } fs.readFile(proj + u, (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': u.endsWith('webp') ? 'image/webp' : 'image/jpeg' }); r.end(d); }); });
srv.listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage();
  await p.goto(`http://localhost:${srv.address().port}/`);
  for (const [f, of, w, h, q] of [['materials/road/grain.jpg', 1, 1024, 1024, 'high'], ['materials/road/ground.jpg', 3, 2048, 2048, 'high'], ['materials/road/ground.jpg', 3, 1024, 1024, 'high'], ['materials/leafy_grass_col.jpg', 1, 2048, 2048, 'low'], ['materials/ground/leafy_grass_c.jpg', 1, 512, 512, 'low'], ['materials/ground/leafy_grass_n.jpg', 1, 512, 512, 'low'], ['materials/ground/forest_leaves_04_c.jpg', 1, 256, 256, 'low']]) console.log(f, w, h, q, JSON.stringify(await p.evaluate(async ([f, of, w, h, q]) => {
    const load = async () => { const im = new Image(); im.src = '/assets/' + f + '?' + Math.random(); await new Promise((r) => (im.onload = r)); return im; };
    const im = await load(), im2 = await load(), rows = im.naturalHeight / of, W = im.naturalWidth, out = {};
    const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); if (q !== 'low') g.imageSmoothingQuality = q; return g; };
    const A = mk(), B = mk();
    for (let i = 0; i < of; i++) {
      let t = performance.now();
      A.drawImage(im, 0, i * rows, W, rows, 0, 0, w, h);
      const a = A.getImageData(0, 0, w, h).data, whole = performance.now() - t, steps = [];
      let diff = 0, most = 0;
      for (let top = 0; top < h; top += 128) {
        t = performance.now();
        const n = Math.min(128, h - top);
        B.save(); B.beginPath(); B.rect(0, top, w, n); B.clip();
        B.drawImage(im2, 0, i * rows, W, rows, 0, 0, w, h);
        B.restore();
        const d = B.getImageData(0, top, w, n).data;
        steps.push(performance.now() - t);
        for (let j = 0, o = top * w * 4; j < d.length; j++, o++) if (d[j] !== a[o]) { diff++; most = Math.max(most, Math.abs(d[j] - a[o])); }
        await new Promise((r) => setTimeout(r));
      }
      (out.parts ||= []).push([diff ? `${diff} differ by ${most}` : 'same', Math.round(whole) + ' ms', 'bands ' + steps.map((x) => x.toFixed(0)).join(' ')]);
    }
    const t = performance.now();
    await createImageBitmap(await (await fetch('/assets/' + f)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    out.bitmap = Math.round(performance.now() - t) + ' ms';
    return out;
  }, [f, of, w, h, q])));
  await b.close(); srv.close(); console.log('END');
});
