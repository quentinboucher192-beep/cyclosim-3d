// app196.cjs <abs> <suffix> : the GPX map with real IGN data (through curl)
const { _electron } = require('playwright'); const fs = require('fs'), http = require('http'), { execFile } = require('child_process'); const SP = '/tmp/claude-0/s/259764356174/scratchpad', [, , P, X] = process.argv, HOME = SP + '/ehome-p196-' + X, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, asked = {}; const ok = (c, t) => { if (!c) bad++; console.log(c ? '  ok ' : '  FAUTE', t); };
(async () => { const srv = http.createServer((q, r) => { const b = []; q.on('data', (c) => b.push(c)); q.on('end', () => { const k = q.url.split('?')[0].split('/').pop(); asked[k] = (asked[k] || 0) + 1; const a = ['-s', '--max-time', '20', 'https://data.geopf.fr' + q.url]; if (q.method === 'POST') a.push('-X', 'POST', '-H', 'Content-Type: application/json', '--data-binary', '@-'); const c = execFile('curl', a, { encoding: 'buffer', maxBuffer: 5e7 }, (e, o) => { r.statusCode = e ? 502 : 200; r.end(o); }); if (q.method === 'POST') c.stdin.end(Buffer.concat(b)); else c.stdin.end(); }); }).listen(0); await sleep(100); const U = `http://127.0.0.1:${srv.address().port}`;
  const wm = (l, f) => `${U}/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${l}&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/${f}`;
  const app = await _electron.launch({ executablePath: SP + '/snap/cyclosim-142/node_modules/electron/dist/electron', args: ['--no-sandbox', P], env: { ...process.env, HOME, XDG_CONFIG_HOME: HOME + '/.config', CYCLOSIM_GEO_URL: U, CYCLOSIM_PLAN_URL: wm('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'png'), CYCLOSIM_IGN_URL: wm('ORTHOIMAGERY.ORTHOPHOTOS', 'jpeg') } });
  const page = await app.firstWindow(); page.setDefaultTimeout(15000); let n = 0;
  page.on('console', (m) => { if (m.type() === 'error') { n++; console.log('console.error', m.text().slice(0, 300)); } }); page.on('pageerror', (e) => { n++; console.log('pageerror', e.message, (e.stack || '').slice(0, 400)); });
  const shot = (k) => page.screenshot({ path: `${SP}/shots/p196-${k}.png` });
  const calm = async () => { await sleep(300); await page.waitForFunction(() => !/Calcul du tracé/.test(document.querySelector('.gm-edit')?.textContent || ''), null, { timeout: 30000 }); };
  const facts = () => page.innerText('#gmFacts').then((t) => t.replace(/\n+/g, ' | '));
  try {
    await page.waitForSelector('.route-card'); await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, HOME + '/out.gpx');
    // a segment on the Alpe
    await page.evaluate(async () => { const r = (await window.cyclo.routes.list()).find((q) => /Alpe/.test(q.name)), d = await window.cyclo.routes.get(r.id), p = d.points.slice(Math.floor(d.points.length * .3), Math.floor(d.points.length * .6)); await window.cyclo.segments.save({ id: 'sg-t', name: 'Virages du milieu', createdAt: new Date().toISOString(), points: p }, { id: 'sg-t', name: 'Virages du milieu', createdAt: new Date().toISOString(), routeId: r.id, routeName: r.name, start: r.distance * .3, end: r.distance * .6, length: r.distance * .3, avg: 8.1, max: 11, gain: 330, loss: 0, prof: { e: [1, 2], g: [8, 8] }, path: [[0, 0], [10, 10]], box: [0, 0, 1, 1], efforts: [], seen: {} }); });
    await page.click('nav button[data-tab=gpxmap]'); await page.waitForSelector('.gm-item'); await sleep(3500); await shot('tout'); const total = await page.locator('.gm-item').count(); console.log('éléments', total, await page.$$eval('.gm-chip', (c) => c.map((x) => x.textContent)));
    // filters
    await page.click('.gm-chip[data-k=classic]'); const less = await page.locator('.gm-item').count(); ok(less < total && less >= 1, `filtre classiques : ${less}`); await page.click('.gm-chip[data-k=classic]');
    await page.fill('#gmFind', 'alpe'); ok((await page.locator('.gm-item').count()) === 1, 'recherche'); await page.fill('#gmFind', '');
    await page.selectOption('#gmLen', 'd'); console.log('> 100 km', await page.locator('.gm-item').count()); await page.selectOption('#gmLen', '');
    await page.click('#gmNone'); ok((await page.locator('.gm-item.off').count()) === total, 'tout masqué'); await page.click('#gmAll'); ok((await page.locator('.gm-item.off').count()) === 0, 'tout affiché');
    // a route: gradients at the mouse
    await page.locator('.gm-item', { hasText: 'Alpe' }).first().locator('.gm-name').click(); await page.waitForSelector('#gmFoot:not([hidden])'); await sleep(3000); console.log(await facts());
    const b = await page.locator('#gmProf').boundingBox(); await page.mouse.move(b.x + b.width * .45, b.y + 60); await sleep(150); const f1 = await facts(); console.log(f1); ok(/%/.test(f1) && /Virages du milieu/.test(f1) && /reste/.test(f1), 'pente en direct et segment'); await shot('alpe');
    await page.locator('.gm-item', { hasText: 'Virages' }).locator('.gm-name').click(); await sleep(2500); await page.mouse.move(b.x + b.width * .5, b.y + 60); await sleep(150); const f2 = await facts(); console.log(f2); ok(/%/.test(f2) && /reste/.test(f2), 'pente en direct dans le segment'); await page.click('.gm-base button[data-b=photo]'); await sleep(3500); await page.mouse.move(b.x + b.width * .5, b.y + 60); await sleep(200); await shot('segment'); await page.click('.gm-base button[data-b=plan]'); await page.click('#gtNone');
    // a town, then a drawing by the roads
    await page.fill('#gmFind', 'Annecy'); await page.waitForSelector('#gmPlaces button'); await page.click('#gmPlaces button'); await sleep(2500); await page.click('#gtNew'); const m = await page.locator('#gmMap').boundingBox(), at = (x, y) => [m.x + m.width * x, m.y + m.height * y];
    for (const q of [[.45, .55], [.6, .45], [.72, .6]]) { await page.mouse.click(...at(...q)); await calm(); } const d1 = await facts(); console.log(d1, asked); ok(/km/.test(d1) && asked.itineraire >= 2, 'tracé par les routes');
    const info = () => page.evaluate(() => { const T = document.querySelector('.gm-edit'); return T ? T.innerText.replace(/\n+/g, ' | ') : null; }); console.log(await info()); await sleep(1500); await shot('dessin');
    await page.mouse.click(...at(.45, .8)); await calm(); const d2 = await facts(); ok(d2 !== d1, 'prolongé'); await page.click('#geUndo'); await calm(); ok((await facts()) === d1, 'annulé'); await page.click('#geLoop'); await calm(); const d3 = await facts(); console.log('boucle', d3); ok(d3 !== d1, 'boucle'); await page.click('#geRev'); await calm(); ok((await facts()).split('|')[0] === d3.split('|')[0], 'inversé : même longueur');
    // other tab and back: still there
    await page.click('nav button[data-tab=routes]'); await page.waitForSelector('.route-card'); await page.click('nav button[data-tab=gpxmap]'); await page.waitForSelector('.gm-edit'); ok((await facts()).split('|')[0] === d3.split('|')[0], 'le brouillon reste');
    await page.click('#geSave'); await page.fill('.modal input', 'Boucle d’essai'); await page.keyboard.press('Enter'); await page.waitForSelector('.gm-item.on'); await sleep(1500); ok(/Boucle d’essai/.test(await page.innerText('.gm-item.on')), 'enregistré et montré'); await shot('fini');
    const pts = await page.evaluate(async () => { const r = (await window.cyclo.routes.list()).find((q) => /Boucle d/.test(q.name)); return { r, p: (await window.cyclo.routes.get(r.id)).points }; }); console.log('points', pts.p.length, 'sans altitude', pts.p.filter((p) => p[2] == null).length, 'D+', pts.r.ascent, 'boucle', pts.r.closed); ok(pts.p.every((p) => p[2] > 300 && p[2] < 1500), 'altitudes réelles');
    // change it: drag a point
    await page.click('#gtOut'); await sleep(500); ok(fs.existsSync(HOME + '/out.gpx') && /<trkpt/.test(fs.readFileSync(HOME + '/out.gpx', 'utf8')), 'export GPX');
    await page.click('#gtEdit'); await calm(); const e1 = await facts(); const pos = await page.evaluate(() => null); await page.mouse.move(b.x + b.width * .5, b.y + 60); await sleep(100); await page.mouse.move(...at(.5, .5)); 
    // find the track under the mouse: scan
    let hit = null; for (let y = .15; y < .95 && !hit; y += .02) { await page.mouse.move(...at(.5, y)); await sleep(20); if (await page.isVisible('#gmTip')) hit = at(.5, y); } ok(!!hit, 'trace sous la souris'); if (hit) { await page.mouse.down(); await page.mouse.move(hit[0] + 40, hit[1] + 50, { steps: 6 }); await shot('tire'); await page.mouse.up(); await calm(); const e2 = await facts(); console.log(e1, '→', e2); ok(e1 !== e2, 'point tiré'); }
    await page.click('#geQuit'); await page.click('.modal .danger, .modal button.primary'); await sleep(300); ok(await page.isVisible('#gtNew'), 'abandonné');
    await page.click('#gtRide'); await page.waitForSelector('.setup-prof'); ok(true, 'réglages de la sortie'); await page.keyboard.press('Escape'); await sleep(400); if (await page.isVisible('.modal-x')) await page.click('.modal-x'); await page.mouse.move(b.x + 100, b.y + 60);
    await page.click('#gtLook'); await page.waitForFunction(() => window.__cycloWorld, null, { timeout: 60000 }); await sleep(1500); console.log('aperçu ouvert');
    // outside France
    await page.evaluate(() => 0); console.log(asked);
  } catch (e) { bad++; console.log('ARRET', e.message.slice(0, 600)); await shot('stop').catch(() => {}); }
  console.log('FIN fautes', bad, 'erreurs', n); await app.close().catch(() => {}); process.exit();
})();
