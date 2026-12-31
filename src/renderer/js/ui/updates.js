// Software update status, shared by the sidebar banner and the Settings screen.
import { api } from '../api.js';
import { esc, toast } from './dom.js';
import { icon } from './icons.js';
import { worldsGone } from '../world/world.js';

let st = null;
const subs = new Set();
let toldReady = null;

export const updateState = () => st;

export function onUpdate(cb) {
  subs.add(cb);
  if (st) cb(st);
  return () => subs.delete(cb);
}

function set(s) {
  if (!s) return;
  st = s;
  renderBanner();
  if (s.status === 'ready' && toldReady !== s.version) {
    toldReady = s.version;
    toast(`Mise à jour ${s.version} téléchargée : elle s’installera à la fermeture du logiciel (ou tout de suite depuis la barre latérale).`, 'ok', 8000);
  }
  for (const cb of subs) cb(s);
}

export async function initUpdates() {
  if (!api.updates) return;
  api.updates.onStatus(set);
  try {
    set(await api.updates.state());
  } catch {
    /* updater unavailable */
  }
}

export async function checkForUpdates() {
  const s = await api.updates.check();
  set(s);
  return s;
}

export async function downloadUpdate() {
  set(await api.updates.download());
}

export async function installUpdate() {
  await worldsGone(); // (the 3D kept for the next ride)
  const ok = await api.updates.install();
  if (!ok) toast('Aucune mise à jour prête à installer.', 'warn');
  return ok;
}

export function statusText(s = st) {
  if (!s) return '';
  switch (s.status) {
    case 'dev':
      return 'Les mises à jour automatiques fonctionnent dans la version installée du logiciel.';
    case 'unsupported':
      return 'Les mises à jour automatiques ne sont pas disponibles sur ce système.';
    case 'checking':
      return 'Recherche d’une nouvelle version…';
    case 'none':
      return 'Vous avez la dernière version.';
    case 'available':
      return `La version ${s.version} est disponible.`;
    case 'downloading':
      return `Téléchargement de la version ${s.version || ''}… ${s.percent || 0} %`;
    case 'ready':
      return `La version ${s.version} est prête. Elle sera installée à la prochaine fermeture du logiciel.`;
    case 'error':
      return s.error || 'La recherche de mise à jour a échoué.';
    default:
      return 'Pas encore vérifié depuis le démarrage.';
  }
}

function renderBanner() {
  const el = document.getElementById('updateBanner');
  if (!el) return;
  const s = st;
  if (!s || !s.supported || !['available', 'downloading', 'ready'].includes(s.status)) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  el.hidden = false;
  if (s.status === 'ready') {
    el.innerHTML = `<div class="ub-title">${icon('download', 15)} Version ${esc(s.version)} prête</div>
      <button class="btn small primary" id="ubInstall">Redémarrer et installer</button>`;
    el.querySelector('#ubInstall').onclick = () => installUpdate();
  } else if (s.status === 'downloading') {
    el.innerHTML = `<div class="ub-title">${icon('download', 15)} Mise à jour ${esc(s.version || '')}</div>
      <div class="ub-bar" role="progressbar" aria-valuenow="${s.percent || 0}" aria-valuemin="0" aria-valuemax="100"><i style="width:${s.percent || 0}%"></i></div>
      <div class="ub-sub">Téléchargement… ${s.percent || 0} %</div>`;
  } else {
    el.innerHTML = `<div class="ub-title">${icon('download', 15)} Version ${esc(s.version)} disponible</div>
      <button class="btn small" id="ubDl">Télécharger</button>`;
    el.querySelector('#ubDl').onclick = () => downloadUpdate();
  }
}
