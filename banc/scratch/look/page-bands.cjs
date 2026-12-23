// Are the pictures read a band at a time the same, to the byte? node page-bands.cjs <project>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs');
const proj = process.argv[2];
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<!doctype html><body>'); return; } fs.readFile(proj + u, (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': u.endsWith('webp') ? 'image/webp' : 'image/jpeg' }); r.end(d); }); });
srv.listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage();
  await p.goto(`http://localhost:${srv.address().port}/`);
  const list = [['materials/leafy_grass_col.jpg', 1], ['materials/forest_leaves_02_col.jpg', 1], ['materials/farm_soil_col.jpg', 1], ['materials/mossy_rock_col.jpg', 1], ['materials/road/grain.jpg', 1], ['materials/road/ground.jpg', 3], ['materials/road/wear.jpg', 3]];
  for (const [f, of] of list) for (const [w, h] of [[1024, 1024], [2048, 2048], [1024, 2048]]) console.log(f, w, h, JSON.stringify(await p.evaluate(async ([f, of, w, h]) => {
    const bm = await createImageBitmap(await (await fetch('/assets/' + f)).blob(), { imageOrientation: 'from-image', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), rows = bm.height / of, out = { size: [bm.width, bm.height] };
    const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); if (of > 1 || f.includes('/road/')) g.imageSmoothingQuality = 'high'; return g; };
    const A = mk(), B = mk();
    for (let i = 0; i < of; i++) {
      let t = performance.now();
      A.drawImage(bm, 0, i * rows, bm.width, rows, 0, 0, w, h);
      const a = A.getImageData(0, 0, w, h).data;
      const whole = performance.now() - t;
      let diff = 0, most = 0, longest = 0;
      for (let top = 0; top < h; top += 128) {
        t = performance.now();
        const n = Math.min(128, h - top);
        B.save(); B.beginPath(); B.rect(0, top, w, n); B.clip();
        B.drawImage(bm, 0, i * rows, bm.width, rows, 0, 0, w, h);
        B.restore();
        const d = B.getImageData(0, top, w, n).data;
        longest = Math.max(longest, performance.now() - t);
        for (let j = 0, o = top * w * 4; j < d.length; j++, o++) if (d[j] !== a[o]) { diff++; most = Math.max(most, Math.abs(d[j] - a[o])); }
      }
      (out.parts ||= []).push([diff ? `${diff} differ by ${most}` : 'same', Math.round(whole) + ' ms', 'bands ' + longest.toFixed(1) + ' ms']);
    }
    return out;
  }, [f, of, w, h])));
  await b.close(); srv.close(); console.log('END');
});
