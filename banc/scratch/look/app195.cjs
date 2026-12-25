// app195.cjs <abs> <suffix> <carte|roule>
const { _electron } = require('playwright'); const fs = require('fs'), http = require('http'); const SP = '/tmp/claude-0/s/259764356174/scratchpad', [, , P, X, what] = process.argv, HOME = SP + '/ehome-p195-' + X, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log(c ? '  ok ' : '  FAUTE', t); };
(async () => { const srv = http.createServer((q, r) => fs.createReadStream(SP + '/voice/modeles/vosk-model-small-fr-0.22.zip').pipe(r)).listen(0); await sleep(100);
  if (what === 'roule') { fs.mkdirSync(HOME + '/.config/CycloSim 3D/voix', { recursive: true }); fs.symlinkSync(SP + '/voice/vosk/vosk-model-small-fr-0.22', HOME + '/.config/CycloSim 3D/voix/modele'); fs.mkdirSync(HOME + '/.config/CycloSim 3D/data', { recursive: true }); fs.writeFileSync(HOME + '/.config/CycloSim 3D/data/settings.json', JSON.stringify({ voice: { on: true } })); }
  const app = await _electron.launch({ executablePath: SP + '/snap/cyclosim-142/node_modules/electron/dist/electron', args: ['--no-sandbox', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${SP}/voice/mic-${what === 'roule' ? 'ride' : 'test'}.wav`, P], env: { ...process.env, HOME, XDG_CONFIG_HOME: HOME + '/.config', CYCLOSIM_VOICE_LIB: SP + '/voice/lib/vosk', LD_LIBRARY_PATH: SP + '/voice/lib/vosk', CYCLOSIM_VOICE_URL: `http://127.0.0.1:${srv.address().port}/m.zip` } });
  const page = await app.firstWindow(); page.setDefaultTimeout(20000); let n = 0;
  page.on('console', (m) => { if (m.type() === 'error') { n++; console.log('console.error', m.text().slice(0, 300)); } }); page.on('pageerror', (e) => { n++; console.log('pageerror', e.message, (e.stack || '').slice(0, 300)); });
  const shot = (k) => page.screenshot({ path: `${SP}/shots/p195-${k}.png` });
  try {
    await page.waitForSelector('.route-card'); await page.click('nav button[data-tab=devices]');
    if (what === 'carte') {
      await page.waitForSelector('.voice-card #vcGet'); console.log((await page.innerText('#vcGet')).trim());
      await page.click('#vcFind'); await sleep(800); console.log(await page.innerText('#vcFound')); console.log(await page.$$eval('#vcMic option,#vcOut option', (o) => o.map((x) => x.textContent)));
      await page.click('#vcBeep'); await page.click('#vcGet'); await page.waitForSelector('#vcTest', { timeout: 40000 }); ok(await page.isChecked('#vcOn'), 'activé après le téléchargement'); ok(fs.existsSync(HOME + '/.config/CycloSim 3D/voix/modele/graph/Gr.fst'), 'modèle rangé');
      await page.click('#vcTest'); await page.waitForFunction(() => document.querySelectorAll('#vcLog li').length >= 2, null, { timeout: 45000 }); const log = await page.$$eval('#vcLog li', (l) => l.map((x) => x.textContent)); console.log(log); ok(/Pause/.test(log.join()) && /Drone/.test(log.join()) && log.length === 2, 'pause et drone, rien d’autre'); await page.$eval('.voice-card', (e) => e.scrollIntoView({ block: 'center' })); await shot('carte');
      const mics = await page.$$eval('#vcMic option', (o) => o.map((x) => x.value).filter(Boolean)); if (mics.length) { await page.selectOption('#vcMic', mics[mics.length - 1]); await page.waitForFunction(() => /À vous|Compris/.test(document.querySelector('#vcHeard')?.textContent || ''), null, { timeout: 20000 }); ok(true, 'autre micro pendant le test'); }
      await page.click('.voice-card details summary'); await shot('liste'); await page.click('#vcTest'); ok(await page.isHidden('#vcBox'), 'test arrêté');
      await page.click('#vcTest'); await sleep(300); await page.click('nav button[data-tab=routes]'); await sleep(1500); ok(!(await page.evaluate(() => window.cyclo.voice.status())).listening, 'plus d’écoute après avoir quitté l’écran');
    } else {
      await page.click('button[data-act=sim]'); await page.click('nav button[data-tab=routes]'); const c = page.locator('.route-card', { hasText: /Alpe/ }).first(); await c.locator('button', { hasText: /Rouler/ }).first().click(); await page.waitForSelector('#go'); await page.click('#go');
      await page.evaluate(() => { window.said = []; const t = setInterval(() => { const e = document.querySelector('#voiceSaid'); if (e && e.classList.contains('show')) { const s = e.innerText.trim(); if (window.said.at(-1) !== s) window.said.push(s); } }, 100); });
      await page.waitForFunction(() => window.__cycloWorld && window.__cycloWorld.loaded && !document.querySelector('.load-screen'), null, { timeout: 100000 }); ok(await page.isVisible('#cVoice.listening'), 'bouton du micro à l’écoute');
      const t0 = Date.now(); while (Date.now() - t0 < 90000) { const s = await page.evaluate(() => window.said); if (new Set(s).size >= 7) break; if (s.length && !global.pic) { global.pic = 1; await shot('roule'); } await sleep(400); }
      const s = await page.evaluate(() => window.said); console.log(s); for (const r of [/Drone/, /Ressenti|Intensité/, /Volume/, /Pause/, /repart/, /Musique suivante/]) ok(s.some((x) => r.test(x)), String(r)); ok((await page.$eval('#cCam', (e) => e.value)) === 'drone', 'caméra du bandeau');
      await page.click('#cVoice'); await sleep(800); ok(!(await page.evaluate(() => window.cyclo.voice.status())).listening, 'coupé par le bouton'); await shot('roule2');
    }
  } catch (e) { bad++; console.log('ARRET', e.message.slice(0, 500)); await shot('stop').catch(() => {}); }
  console.log('FIN fautes', bad, 'erreurs', n); await app.close().catch(() => {}); process.exit();
})();
