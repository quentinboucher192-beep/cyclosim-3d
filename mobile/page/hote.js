// The phone in the place of the main process: the same modules of src/main, on the shims of
// noeud/, answer the same calls; preload.js then gives the page its usual window.cyclo.
import { app, dialog, ipcMain, shell, tell } from 'electron';
import { native } from '../noeud/natif.js';
import path from 'path';
import fs from 'fs';
import store from '../../src/main/store.js';
import backup from '../../src/main/backup.js';
import strava from '../../src/main/strava.js';
import cloud from '../../src/main/cloud.js';
import tiles from '../../src/main/tiles.js';
import views from '../../src/main/views.js';
import photos from '../../src/main/photos.js';
import towns from '../../src/main/towns.js';
import townbook from '../../src/main/townbook.js';
import weather from '../../src/main/weather.js';
import places from '../../src/main/places.js';
import roads from '../../src/main/roads.js';
import signs from '../../src/main/signs.js';
import roadnet from '../../src/main/roadnet.js';
import { browserPerf } from '../../src/renderer/js/perf/fallback.js';

const handle = (ch, f) => ipcMain.handle(ch, (_e, ...a) => f(...a)), many = (names, mod, kind) => names.split(' ').forEach((k) => handle(`${kind}:${k}`, (...a) => mod[k](...a)));
const nothing = (v, ...names) => names.forEach((k) => handle(k, () => (typeof v === 'function' ? v() : v)));

// ---- files chosen by the rider, or given to them
const MIME = { gpx: 'application/gpx+xml', tcx: 'application/vnd.garmin.tcx+xml', fit: 'application/octet-stream', zip: 'application/zip', csv: 'text/csv', json: 'application/json', jpg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4', zwo: 'application/xml' };
const kindOf = (name) => MIME[(/\.(\w+)$/.exec(name) || [])[1]?.toLowerCase()] || 'application/octet-stream';
const choose = async (several) => (await native.demander('choisir', { plusieurs: !!several })) || [];
/** Leaves the application: « Enregistrer » (a place of the phone) or « Partager ». -> the name, or null */
async function give(file, name) {
  const how = await window.__telephone.how(name);
  if (!how) return null;
  if (how === 'share') return (await native.demander('partager', { fichier: file, nom: name, type: kindOf(name) })) ? name : null;
  return (await native.demander('enregistrer', { fichier: file, nom: name, type: kindOf(name) })) ? name : null;
}
const out = (name) => {
  fs.mkdirSync('/cache/export', { recursive: true });
  return path.join('/cache/export', String(name || 'fichier').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').slice(0, 120));
};
handle('files:open', async (o = {}) => {
  const good = (o.filters || []).flatMap((f) => f.extensions).map((x) => x.toLowerCase()), list = await choose(true), got = [];
  for (const f of list) {
    // (the phone cannot sort them by their ending: told here)
    if (good.length && !good.includes('*') && !good.includes((/\.(\w+)$/.exec(f.nom) || [])[1]?.toLowerCase())) throw new Error(`« ${f.nom} » n’est pas un fichier ${good.map((x) => `.${x}`).join(' ou ')}.`);
    const b = await fs.promises.readFile(f.fichier);
    got.push(o.binary ? { name: f.nom, bytes: new Uint8Array(b) } : { name: f.nom, text: b.toString('utf8') });
  }
  return got;
});
handle('files:save', async (o = {}, data) => {
  const file = out(o.defaultName);
  fs.writeFileSync(file, typeof data === 'string' ? data : new Uint8Array(data.buffer || data));
  return give(file, path.basename(file));
});
handle('watch:find', () => []);
handle('watch:put', () => { throw new Error('La montre se branche à un ordinateur.'); });
handle('watch:keep', async (name, text) => {
  const file = out(name);
  fs.writeFileSync(file, String(text));
  await native.demander('partager', { fichier: file, nom: path.basename(file), type: kindOf(file), vers: 'com.garmin.android.apps.connectmobile' });
  return { path: file, name: path.basename(file) };
});

// ---- the application
handle('app:info', () => ({ version: app.getVersion(), platform: 'android', dataDir: '', electron: '', softwareTrial: false, second: false, quiet: false, phone: true }));
nothing(null, 'app:tell', 'app:openDataDir', 'app:setSoftwareRendering', 'app:softwareAnswer', 'win:fullscreen', 'app:openSecond', 'app:forgetSecond', 'shell:reveal', 'power:keepAwake', 'power:first');
nothing(false, 'app:secondWants');
handle('app:restart', () => setTimeout(() => location.reload(), 300));
handle('shell:open', (u) => /^https:\/\//.test(String(u)) && shell.openExternal(String(u)));
handle('settings:get', () => {
  const s = store.getSettings();
  // (the first time: no film, no demo, nothing to announce)
  return Object.keys(s).length ? s : { firstRun: false, classicsAdded: 1, filmSeen: true, newsSeen: '999.0.0', perf: { watch: false }, updates: { auto: false } };
});
handle('settings:set', (s) => store.setSettings(s));
handle('folders:get', () => store.getFolders());
handle('folders:set', (t) => store.setFolders(t));
for (const kind of store.KINDS) {
  for (const k of ['list', 'get', 'save', 'saveMeta', 'patchMeta']) handle(`${kind}:${k}`, (...a) => store[k](kind, ...a));
  handle(`${kind}:remove`, (id) => {
    if (kind === 'routes' || kind === 'tracks') views.remove(id);
    if (kind === 'routes') places.drop(id);
    return store.remove(kind, id);
  });
}
handle('rides:saveFit', (id, b) => store.saveBinary('rides', id, 'fit', b));

many('along', weather, 'weather');
many('along at', towns, 'towns');
handle('towns:ride', (id, lines) => townbook.ride(String(id), lines));
many('all names', townbook, 'towns');
many('road loop altitudes find', roads, 'roads');
handle('roads:squares', (id, keys) => roadnet.squares(id, keys, (p) => tell('roads:progress', p)));
handle('roads:under', (id, line) => roadnet.under(id, line));
handle('roads:stopSquares', (id) => roadnet.stop(id));
many('within', signs, 'signs');
many('estimate read has cacheInfo clearCache inventory remove', tiles, 'tiles');
handle('tiles:download', (id, list) => tiles.download(String(id), list, (st) => tell('tiles:progress', st)));
handle('tiles:cancel', (id) => tiles.cancel(String(id)));
many('list read save', views, 'views');
many('list image drop move stop', places, 'places');
for (const k of ['find', 'download']) handle(`places:${k}`, (...a) => places[k](...a, (p) => tell('places:progress', p)));
many('save add read', photos, 'photos');
for (const k of ['story', 'view']) handle(`photos:${k}`, async (title, b) => {
  const file = photos[k](title, b);
  await give(file, path.basename(file));
  return file;
});
nothing(null, 'photos:open');
many('state look join call leave memo setMemo', cloud, 'cloud');
many('status setCredentials disconnect upload routes routeGpx activities outside activityStreams connect', strava, 'strava');

// ---- the backup: the way the data come from the computer
let looked = null;
const progress = (v) => tell('backup:progress', v);
handle('backup:conf', () => ({ ...backup.getConf(), auto: false }));
handle('backup:set', () => backup.getConf());
nothing(null, 'backup:folder', 'backup:weekly');
handle('backup:make', async () => {
  const file = out(backup.nameOf(new Date())), r = await backup.make(file, app.getVersion(), progress);
  return (await give(file, path.basename(file))) ? r : null;
});
const lookAt = async (file) => {
  const q = await backup.look(file);
  looked = q.file;
  return q;
};
handle('backup:choose', async () => {
  const [f] = await choose(false);
  return f ? lookAt(f.fichier) : null;
});
handle('backup:restore', (file, o) => {
  if (!looked || file !== looked) throw new Error('Choisissez d’abord une sauvegarde.');
  return backup.restore(file, o, progress);
});

// ---- what stays on the computer
nothing({ works: false, ready: false, bytes: 0 }, 'voice:status');
nothing(null, 'voice:download', 'voice:start', 'voice:stop', 'voice:windowsPage', 'journal:start', 'journal:again', 'journal:add', 'journal:end', 'journal:read', 'phone:stop', 'phone:share', 'ecran:state', 'ecran:look', 'ecran:hide', 'ecran:stop', 'film:read', 'loadFilm:open', 'video:choose', 'music:read', 'music:remove');
nothing(() => ({ tracks: [], errors: [] }), 'music:import');
nothing(() => ({ total: 0, programs: [] }), 'programs:list');
nothing(() => ({ ready: false, said: null }), 'installs:state', 'installs:say');
nothing(() => ({ supported: false, status: 'dev', current: app.getVersion(), version: null, notes: '', percent: 0, error: null, checkedAt: null }), 'update:state', 'update:check', 'update:download', 'update:install');

require('../../src/main/preload.js');
window.cyclo.perf = browserPerf();
window.cyclo.phone.backupOf = lookAt; // (a file opened from another application)
window.cyclo.phone.text = async (f) => (await fs.promises.readFile(f)).toString('utf8');
