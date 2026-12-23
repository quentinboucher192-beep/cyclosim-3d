// express171.cjs <project> <tag>: films of the same moment. LOOKS=express,quick SPEED=1 RES=720 FROM=5:00 TO=5:04
const { _electron } = require('playwright'); const fs = require('fs');
const SP = '/tmp/claude-0/s/259764356174/scratchpad', OUT = SP + '/shots', tag = process.argv[3], HOME = SP + '/ehome-express-' + tag;
const E = process.env, LOOKS = (E.LOOKS || 'express').split(','), SPEED = E.SPEED || '1', RES = E.RES || '720', FROM = E.FROM || '5:00', TO = E.TO || '5:04';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(0) + ' s';
fs.rmSync(HOME, { recursive: true, force: true }); fs.mkdirSync(OUT + '/films', { recursive: true });
(async () => {
  const app = await _electron.launch({ executablePath: SP + '/snap/cyclosim-142/node_modules/electron/dist/electron', args: ['--no-sandbox', process.argv[2]], env: { ...process.env, HOME, XDG_CONFIG_HOME: HOME + '/.config' } });
  const page = await app.firstWindow(); let bad = 0; page.setDefaultTimeout(400000);
  page.on('console', (m) => { if (m.type() === 'error' || /^(film|encoder|perte)/.test(m.text())) { if (m.type() === 'error') bad++; console.log('page:', m.text().slice(0, 300)); } });
  page.on('pageerror', (e) => { bad++; console.log('pageerror:', e.message, (e.stack || '').slice(0, 500)); });
  try {
    await page.waitForSelector('.route-card');
    await page.evaluate(async (want) => {
      const s = await window.cyclo.settings.get(); s.graphics = { ...(s.graphics || {}), quality: 'low' }; await window.cyclo.settings.set(s);
      const list = await window.cyclo.routes.list(), r = list.find((x) => x.name.includes(want)), route = await window.cyclo.routes.get(r.id), n = 600, k = ['t', 'dist', 'pos', 'speed', 'power', 'cad', 'hr', 'grade', 'alt', 'lat', 'lon', 'target'], S = {};
      for (const q of k) S[q] = [];
      for (let i = 0; i <= n; i++) for (const [q, v] of Object.entries({ t: i, dist: i * 9, pos: i * 9, speed: 9, power: Math.round(230 + 40 * Math.sin(i / 11)), cad: 88, hr: 150, grade: 0, alt: 40, lat: 45, lon: 5, target: null })) S[q].push(v);
      const now = '2026-12-20T09:00:00.000Z', doc = { id: 'r-essai', name: route.name, createdAt: now, startedAt: now, routeId: r.id, routeName: route.name, route: { name: route.name, points: route.points }, pathOpts: { start: 0, end: undefined, mode: 'full', laps: 1 }, profile: { weightKg: 62, bikeKg: 7.1, ftp: 271 }, workout: null, samples: S, summary: { distance: n * 9, duration: n, avgPower: 230, np: 235, maxPower: 270, ascent: 20 }, sim: { difficulty: 50 }, devices: {}, events: [] };
      await window.cyclo.rides.save(doc, { v: 3, id: doc.id, name: doc.name, createdAt: now, routeId: r.id, routeName: route.name, duration: n, distance: n * 9, avgPower: 230, maxPower: 270, np: 235, tss: 10, kj: 138, ascent: 20, avgHr: 150, weightKg: 62, ftp: 271, curve: {}, prs: null, workout: null, strava: null, review: null, box: null });
    }, E.ROUTE || 'Plaine');
    await page.reload(); await page.waitForSelector('.route-card'); await sleep(500);
    await page.click('nav button[data-tab=history]'); await page.waitForSelector('.ride-row [data-act=replay]'); await sleep(300);
    const world = () => page.waitForFunction(() => window.__cycloWorld && window.__cycloWorld.loaded && !document.querySelector('.load-screen'));
    await page.click('.ride-row [data-act=replay]'); await world(); console.log('replay', at());
    const set = (o) => page.evaluate((o) => { for (const [s, v] of o) { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); } return [document.querySelector('#vQual').value, document.querySelector('#vInfo').textContent]; }, o);
    console.log('sortie entière ×1', await set([['#vRes', RES], ['#vFps', '30'], ['#vSpeed', '1']]));
    await page.click('#vCut [data-v]:last-child').catch(() => {}); console.log('portion', await set([['#vOut', '10:00'], ['#vIn', '0:00'], ['#vOut', '0:20'], ['#vSpeed', '1']]));
    for (const look of LOOKS) {
      const f = `${OUT}/films/x-${tag}-${look}.mp4`;
      await app.evaluate(({ dialog }, out) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: out }); }, f);
      console.log(look, await set([['#vOut', '10:00'], ['#vIn', FROM], ['#vOut', TO], ['#vSpeed', SPEED], ['#vQual', look]]));
      const t = Date.now(); await page.click('#vExport');
      await page.waitForFunction(() => /Image \d/.test((document.querySelector('#eTxt') || {}).textContent)); const t1 = Date.now();
      console.log(' préparé en', ((t1 - t) / 1000).toFixed(1), JSON.stringify(await page.evaluate(() => { const f = window.__film, p = f.pipe; return { game: f.game, ahead: f.ahead, draws: f.draws, each: f.each, scale: p.scale, samples: p.scene.samples, size: [p.scene.width, p.scene.height], q: document.querySelector('#eQual').textContent }; })));
      await page.screenshot({ path: `${OUT}/x-${tag}-${look}-dialogue.png` });
      if (E.MODE) { await page.waitForFunction(() => { const m = /Image (\d+)/.exec(document.querySelector('#eTxt').textContent); return m && +m[1] > 25; }); if (E.MODE === 'loss') { await page.evaluate(() => window.__film.world.renderer.getContext().getExtension('WEBGL_lose_context').loseContext()); console.log(' carte perdue', at()); } else { await page.click('#eCancel'); console.log(' annulé', at()); await page.waitForFunction(() => !document.querySelector('#eTxt')); await world(); console.log(' de retour', at(), await page.evaluate(() => [...document.querySelectorAll('.toast')].map((e) => e.textContent).join('|'))); continue; } }
      await page.waitForSelector('.modal #ok, .toast.error'); const n = await page.evaluate(() => JSON.stringify([...document.querySelectorAll('.toast,.modal p')].map((e) => e.textContent)));
      console.log(' film en', ((Date.now() - t1) / 1000).toFixed(1), n.slice(0, 400), at());
      await page.click('.modal #ok').catch(() => {}); await world(); await sleep(800);
    }
  } catch (e) { bad++; console.log('ARRET', e.message.slice(0, 500)); await page.screenshot({ path: `${OUT}/x-${tag}-arret.png` }).catch(() => {}); }
  console.log('FIN erreurs', bad, at()); await app.close().catch(() => {});
})();
