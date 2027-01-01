// Drives the page of the application through its debugging door, and looks at the screen of the phone.
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let list;
for (let i = 0; i < 20 && !list?.length; i++) list = await fetch('http://localhost:9333/json').then((r) => r.json()).catch(() => null) || (await wait(1500), null);
const ws = new WebSocket(list.find((x) => x.type === 'page').webSocketDebuggerUrl), had = new Map(), errs = [];
await new Promise((ok) => (ws.onopen = ok));
let n = 0;
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) had.get(m.id)?.(m.result);
  if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
};
const cdp = (method, params = {}) => new Promise((ok) => (had.set(++n, ok), ws.send(JSON.stringify({ id: n, method, params }))));
await cdp('Runtime.enable');
const js = async (code) => {
  const r = await cdp('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
// The window « … isn't responding » of the emulator's home screen is not ours: it is answered
const calm = () => { const x = String(execSync('adb shell "uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml"')).match(/resource-id="android:id\/aerr_wait"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); if (x) { console.log('fenêtre du simulateur fermée'); execSync(`adb shell input tap ${(+x[1] + +x[3]) >> 1} ${(+x[2] + +x[4]) >> 1}`); } };
const shot = (name) => execSync(`adb exec-out screencap -p > vues/${name}.png`), facts = [];
let bad = 0;
const TRACE = `<?xml version="1.0"?><gpx version="1.1" creator="t"><trk><name>Montée d’essai</name><trkseg>${Array.from({ length: 900 }, (_, i) => `<trkpt lat="${45.19 + i * 1e-4}" lon="${5.72 + Math.sin(i / 60) * 0.01}"><ele>${210 + i / 2}</ele></trkpt>`).join('')}</trkseg></trk></gpx>`;
const check = (what, ok, more = '') => (facts.push(`${ok ? 'bon ' : 'FAUX'} ${what} ${more}`), ok || bad++);
const until = async (code, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(300)) if (await js(`return !!(${code})`)) return true; return false; };
try {
  check('ouverte', await until(`document.querySelector('.tel-bar')`, 40000), await js('return navigator.userAgent'));
  await until(`document.querySelector('.modal-back')`, 8000); await wait(1500); shot('00-premiere-fois');
  await js(`document.querySelector('.modal-back .modal-x').click()`); await wait(9000); shot('01-accueil');
  await js(`await window.__telephone.import([{name:'montee.gpx', text:${JSON.stringify(TRACE)}}])`); await wait(1500);
  check('hauteur', true, await js('return innerWidth+"x"+innerHeight+" "+devicePixelRatio'));
  const tab = (id) => js(`document.querySelector('nav button[data-tab="${id}"]').click()`);
  await tab('routes'); await wait(3000); shot('02-parcours');
  await tab('gpxmap'); await wait(7000); shot('03-carte');
  check('tuiles IGN', (await js('return (await cyclo.tiles.cacheInfo()).files')) > 5, JSON.stringify(await js('return await cyclo.tiles.cacheInfo()')));
  await tab('meteo'); check('météo', await until(`document.querySelector('.wx-ring b')`, 30000)); await wait(3000); shot('04-meteo');
  await js(`document.querySelector('#main .wx-map')?.scrollIntoView({block:'center'})`); await wait(2500); shot('05-meteo-carte');
  check('routage IGN', (await js('return (await cyclo.roads.road([45.19,5.72],[45.2,5.75])).length')) > 5);
  check('altitudes', (await js('return (await cyclo.roads.altitudes([[45.19,5.72],[45.2,5.75]])).every(Number.isFinite)')));
  check('commune', (await js('return JSON.stringify(await cyclo.towns.at([[45.19,5.72]]))')).length > 4);
  check('feux', Array.isArray(await js('return await cyclo.signs([[45.18,5.70,45.21,5.76]])').catch((e) => String(e))));
  const file = await js(`const r=(await cyclo.routes.list())[0]; const d=await cyclo.routes.get(r.id); return d.points.length`);
  check('lecture d’un parcours', file > 100, file);
  await tab('plan'); await wait(2500); shot('06-plan');
  await js(`document.querySelector('.tel-bar [data-t="menu"]').click()`); await wait(900); shot('07-menu');
  calm(); await wait(500); execSync('adb shell input keyevent 4'); await wait(900);
  check('retour ferme le menu', !(await js(`return document.body.classList.contains('tel-menu')`)));
  const had0 = await js('return (await cyclo.routes.list()).length');
  await js(`window.__telephone.import([{name:'p.gpx', text:${JSON.stringify(TRACE.replace('Montée', 'Autre'))}}])`);
  await wait(3000);
  check('GPX importé', (await js('return (await cyclo.routes.list()).length')) === had0 + 1); shot('08-import');
  // the files, through the windows of the phone itself
  calm();
  const sh = (c) => { try { return execSync(`adb shell "${c}"`, { stdio: ['ignore', 'pipe', 'pipe'] }).toString(); } catch (e) { return String(e.stderr || e); } };
  const tapOn = async (re, ms = 15000) => {
    for (const t = Date.now(); Date.now() - t < ms; await wait(700)) {
      sh('uiautomator dump /sdcard/ui.xml'); const x = sh('cat /sdcard/ui.xml');
      for (const m of x.matchAll(/<node [^>]*>/g)) if (re.test(m[0])) {
        const [, a, b, c, d] = m[0].match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); sh(`input tap ${(+a + +c) >> 1} ${(+b + +d) >> 1}`); return true;
      }
    }
    return false;
  };
  const many = () => js('return (await cyclo.routes.list()).length');
  // the squares of roads can be read again (the loops), and a route leaves for the watch
  check('routes d’un carré relues', (await js(`const g = await cyclo.roads.squares('essai', ['d_4519_572']); return JSON.parse(await new Response(new Blob([g.squares[0]]).stream().pipeThrough(new DecompressionStream('gzip'))).text()).length`).catch((e) => String(e))) > 50);
  const top = () => (sh('dumpsys activity activities').match(/(?:topResumedActivity|ResumedActivity)[^\n]*/) || [''])[0];
  await js(`await cyclo.watch.keep('essai-montre.gpx', ${JSON.stringify(TRACE.replace('Montée', 'Montre'))})`); await wait(3000); shot('15-montre');
  const choice = top(); check('sans Garmin Connect : la liste des applications', /hooser|esolver/.test(choice), choice); execSync('adb shell input keyevent 4'); await wait(1500);
  const before = await many();
  await js(`Pont.demander('essai', 'partager', JSON.stringify({ fichier: '/cache/export/essai-montre.gpx', nom: 'essai-montre.gpx', type: 'application/gpx+xml', vers: 'app.cyclosim.telephone' }))`); await wait(4000);
  check('parcours donné droit à une application', (await many()) === before + 1, `${before} puis ${await many()}`);
  const kept = await many();
  await js(`window.__telephone.how = async () => 'save'; window.__fait = null; cyclo.backup.make().then((r) => (window.__fait = r || 'rien'), (e) => (window.__fait = 'faute ' + e.message));`);
  await wait(2500); shot('10-enregistrer');
  check('fenêtre « enregistrer »', await tapOn(/resource-id="android:id\/button1"/)); await until('window.__fait', 15000);
  const zip = sh('ls -l /sdcard/Download /sdcard/Documents'); check('sauvegarde écrite', /\.zip/.test(zip), JSON.stringify(await js('return window.__fait')) + ' ' + zip.replace(/\s+/g, ' '));
  await js(`for (const r of await cyclo.routes.list()) await cyclo.routes.remove(r.id)`); check('tout effacé', (await many()) === 0);
  await js(`document.querySelector('.tel-bar [data-t="menu"]').click()`); await wait(700);
  await js(`[...document.querySelectorAll('button')].find((b) => /Reprendre mes données/.test(b.textContent)).click()`); await wait(2500); shot('11-choisir');
  check('fenêtre « choisir »', await tapOn(/text="CycloSim 3D[^"]*\.zip"/)); const box = await until(`document.querySelector('#tlYes')`, 15000); await wait(500); shot('12-reprendre'); check('contenu lu', box);
  if (box) { await js(`document.querySelector('#tlYes').click()`); await wait(6000); }
  check('données reprises', (await many()) === kept, `${await many()} sur ${kept}`); shot('13-reprises');
  // a .gpx opened from another application, then a cold start
  writeFileSync('dehors.gpx', TRACE.replace('Montée', 'Dehors')); execSync('adb push dehors.gpx /sdcard/Download/dehors.gpx');
  sh('content call --uri content://media --method scan_file --arg /sdcard/Download/dehors.gpx');
  const id = (sh(`content query --uri content://media/external/file --projection _id:_display_name`).match(/_id=(\d+), _display_name=dehors\.gpx/) || [])[1];
  console.log(id, sh(`am start -W -a android.intent.action.VIEW -t application/gpx+xml -d content://media/external/file/${id} --grant-read-uri-permission -n app.cyclosim.telephone/.Ecran`)); await wait(6000); shot('14-depuis-une-autre-appli');
  check('GPX ouvert depuis une autre application', (await many()) === kept + 1, `${await many()}`);
  sh('input keyevent 3'); await wait(1500); sh('am start -W -n app.cyclosim.telephone/.Ecran'); await wait(1500); check('retour au premier plan', (await many()) >= kept);
  execSync('adb shell am force-stop app.cyclosim.telephone'); execSync('adb shell am start -W -n app.cyclosim.telephone/.Ecran'); await wait(8000); shot('09-rouverte');
} catch (e) { check('sans panne', false, e.stack); }
check('aucune erreur de page', !errs.length, errs.slice(0, 5).join(' | ').slice(0, 1500));
writeFileSync('vues/bilan.txt', facts.join('\n')); console.log(facts.join('\n'));
process.exit(bad ? 1 : 0);
