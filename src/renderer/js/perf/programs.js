// The other programs that kept the processor busy during a ride, in words.
import { fmtNum } from '../ui/format.js';

const NAMES = {
  msmpeng: 'antivirus de Windows', mpdefendercoreservice: 'antivirus de Windows', nissrv: 'antivirus de Windows',
  tiworker: 'mises à jour de Windows', trustedinstaller: 'mises à jour de Windows', mousocoreworker: 'mises à jour de Windows', usoclient: 'mises à jour de Windows',
  searchindexer: 'recherche de Windows', searchprotocolhost: 'recherche de Windows', searchfilterhost: 'recherche de Windows', searchhost: 'recherche de Windows',
  svchost: 'services de Windows', system: 'Windows', registry: 'Windows', 'memory compression': 'Windows (mémoire pleine)', dwm: 'affichage de Windows', explorer: 'Explorateur de fichiers', audiodg: 'son de Windows',
  wmiprvse: 'mesures de Windows', compattelrunner: 'statistiques de Windows', taskmgr: 'Gestionnaire des tâches', widgets: 'widgets de Windows',
  chrome: 'Google Chrome', msedge: 'Microsoft Edge', msedgewebview2: 'fenêtres Web (WebView2)', firefox: 'Firefox', opera: 'Opera', brave: 'Brave',
  onedrive: 'OneDrive', dropbox: 'Dropbox', googledrivefs: 'Google Drive', teams: 'Microsoft Teams', 'ms-teams': 'Microsoft Teams', discord: 'Discord', spotify: 'Spotify', steam: 'Steam', steamwebhelper: 'Steam', obs64: 'OBS Studio', claude: 'Claude',
};
const nameOf = (nom) => NAMES[nom.toLowerCase()] || nom;

// [{ nom, part, mo, vrais }]: the programs known under one name together
export function together(list) {
  const by = new Map();
  for (const p of list || []) {
    const nom = nameOf(p.nom), s = by.get(nom) || { nom, part: 0, mo: 0, vrais: [] };
    s.part += p.part;
    s.mo += p.mo || 0;
    s.vrais.push(p.nom);
    by.set(nom, s);
  }
  return [...by.values()].sort((a, b) => b.part - a.part || b.mo - a.mo);
}

// "Processeur occupé à 88 %, dont 60 % par d’autres programmes : …" ('' when
// the computer was left in peace)
export function busyText(o) {
  if (!o || !(o.autres >= 25)) return '';
  const top = together(o.gourmands).filter((p) => p.part >= 2).slice(0, 5);
  return `Processeur occupé à ${o.processeur} %, dont ${o.autres} % par d’autres programmes${top.length ? ` : ${top.map((p) => `${p.nom} ${fmtNum(p.part, 0)} %`).join(', ')}` : ''}`;
}
