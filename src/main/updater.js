// Automatic software updates (electron-updater).
//
// The feed is the project's GitHub Releases page, written into the installed
// app (resources/app-update.yml) by electron-builder from package.json
// "build.publish". CYCLOSIM_UPDATE_URL replaces it with a plain HTTP folder
// that holds latest.yml + the installer (self-hosting, tests).
//
// Policy: check 15 s after start-up and every 4 h; when "auto" is on, the new
// version is downloaded in the background and installed when the app closes
// (or right away with "Redémarrer et installer"). Nothing ever restarts the
// app on its own, so a ride is never interrupted.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const FIRST_CHECK_DELAY = 15 * 1000;
const CHECK_EVERY = 4 * 3600 * 1000;

let updater = null;
let send = () => {};
let autoEnabled = () => true;
let timers = [];

const state = {
  supported: false,
  status: 'idle', // idle | dev | unsupported | checking | none | available | downloading | ready | error
  current: app.getVersion(),
  version: null,
  notes: '',
  date: null,
  percent: 0,
  error: null,
  checkedAt: null,
  manual: false,
  feed: null,
};

const snapshot = () => ({ ...state });
function emit(patch) {
  Object.assign(state, patch);
  try {
    send(snapshot());
  } catch {
    /* window gone */
  }
}

function plainNotes(notes) {
  if (!notes) return '';
  const text = Array.isArray(notes) ? notes.map((n) => n.note || '').join('\n') : String(notes);
  return text
    .replace(/<\s*(br|\/p|\/li|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 1500);
}

function friendlyError(err) {
  const m = String((err && (err.message || err.code)) || err || '');
  if (/\b404\b|HttpError: 4\d\d|Cannot find latest|No published versions|Unable to find latest version|cannot find channel/i.test(m)) {
    return 'Aucune version publiée sur le serveur de mises à jour pour le moment.';
  }
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|ECONNRESET|ENETUNREACH|net::ERR|getaddrinfo|socket hang up/i.test(m)) {
    return 'Serveur de mises à jour injoignable. Vérifiez la connexion Internet.';
  }
  if (/sha512|checksum/i.test(m)) return 'Le fichier téléchargé est incomplet ; nouvel essai à la prochaine vérification.';
  if (/rate limit|\b403\b/i.test(m)) return 'Serveur de mises à jour momentanément saturé ; nouvel essai plus tard.';
  return 'La recherche de mise à jour a échoué.';
}

function create() {
  const url = process.env.CYCLOSIM_UPDATE_URL;
  if (url) {
    // Generic HTTP feed. NsisUpdater is used whatever the OS so the whole
    // check + download path can be exercised from a development machine.
    const { NsisUpdater } = require('electron-updater');
    const u = new NsisUpdater({ provider: 'generic', url });
    if (!app.isPackaged) {
      // unpackaged run: no resources/app-update.yml, give the updater one
      const cfg = path.join(app.getPath('userData'), 'dev-app-update.yml');
      fs.writeFileSync(cfg, `provider: generic\nurl: ${JSON.stringify(url)}\nupdaterCacheDirName: cyclosim-3d-updater\n`);
      u.forceDevUpdateConfig = true;
      u.updateConfigPath = cfg;
    }
    state.feed = url;
    return u;
  }
  if (!app.isPackaged) {
    state.status = 'dev';
    return null;
  }
  if (process.platform !== 'win32') {
    state.status = 'unsupported';
    return null;
  }
  state.feed = 'github';
  return require('electron-updater').autoUpdater;
}

function init(opts) {
  send = opts.send || send;
  autoEnabled = opts.autoEnabled || autoEnabled;
  try {
    updater = create();
  } catch (e) {
    console.warn('[update] unavailable', e);
    updater = null;
    state.status = 'unsupported';
  }
  if (!updater) return;
  state.supported = true;
  updater.logger = {
    info() {},
    debug() {},
    warn: (m) => console.warn('[update]', m),
    error: (m) => console.warn('[update]', m),
  };
  updater.autoDownload = false; // decided here, from the "auto" setting
  updater.autoInstallOnAppQuit = true;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  updater.disableWebInstaller = true;

  updater.on('checking-for-update', () => emit({ status: 'checking', error: null }));
  updater.on('update-available', (info) => {
    emit({ status: 'available', version: info.version, notes: plainNotes(info.releaseNotes), date: info.releaseDate || null, checkedAt: Date.now() });
    if (autoEnabled() || state.manual) download();
  });
  updater.on('update-not-available', () => emit({ status: 'none', version: null, checkedAt: Date.now() }));
  updater.on('download-progress', (p) => emit({ status: 'downloading', percent: Math.max(0, Math.min(100, Math.round(p.percent || 0))) }));
  updater.on('update-downloaded', (info) => emit({ status: 'ready', version: info.version, percent: 100, error: null }));
  updater.on('error', (err) => {
    if (state.status === 'ready') return; // a later failed check must not hide a ready update
    emit({ status: 'error', error: friendlyError(err), checkedAt: Date.now() });
  });

  timers.push(setTimeout(() => autoEnabled() && check(false), FIRST_CHECK_DELAY));
  timers.push(setInterval(() => autoEnabled() && check(false), CHECK_EVERY));
}

async function check(manual = true) {
  if (!updater) return snapshot();
  if (['checking', 'downloading', 'ready'].includes(state.status)) return snapshot();
  state.manual = !!manual;
  try {
    await updater.checkForUpdates();
  } catch (e) {
    if (state.status !== 'error') emit({ status: 'error', error: friendlyError(e), checkedAt: Date.now() });
  }
  return snapshot();
}

let downloading = null;
function download() {
  if (!updater || state.status === 'ready') return Promise.resolve(snapshot());
  if (!downloading) {
    emit({ status: 'downloading', percent: 0 });
    downloading = updater
      .downloadUpdate()
      .catch((e) => {
        if (state.status !== 'ready') emit({ status: 'error', error: friendlyError(e) });
      })
      .finally(() => (downloading = null));
  }
  return downloading.then(snapshot);
}

function install() {
  if (!updater || state.status !== 'ready') return false;
  // silent install of the downloaded version, then start the new one
  setImmediate(() => updater.quitAndInstall(true, true));
  return true;
}

function dispose() {
  for (const t of timers) clearTimeout(t);
  timers = [];
}

module.exports = { init, check, download, install, dispose, getState: snapshot };
