// The download of the missing views, in the library: announced once with its
// weight, then its progress. A route added later gets its view at once when the
// rider said yes, and the weight is said again.
import { acceptViews, laterViews, stopViews, retryViews, onAutoDownload, onViews, viewStatus } from './manager.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum } from '../ui/format.js';

const mo = (bytes) => fmtNum(Math.max(0.1, bytes / 1048576), bytes < 10485760 ? 1 : 0);
export const viewWeight = (bytes) => `${mo(bytes)} Mo`;
const views = (n) => (n > 1 ? `Vues satellite de ${n} parcours` : 'Vue satellite d’un parcours');

let bar = null, link = null; // elements of the library on the screen
let last = null; // { n, got } of the downloads under way, said at the end

function paint() {
  if (!bar || !bar.isConnected) return;
  const s = viewStatus(), kind = s.batch ? 'work' : s.offline ? 'offline' : s.ask && s.n ? 'ask' : '';
  const line = (title, more, buttons) => `<div class="vb-ic">${icon('satellite', 22)}</div><div class="grow"><b class="vb-t">${title}</b> <span class="vb-m muted">${more}</span></div>${buttons}`;
  let html = '';
  if (kind === 'work') {
    const b = s.batch;
    last = { n: b.done, got: b.got };
    html = line(b.n > 1 ? `Vues satellite : ${Math.min(b.n, b.done + 1)} sur ${b.n}` : `Vue satellite${b.name ? ` de « ${esc(b.name)} »` : ''}`, `${viewWeight(b.got)} sur environ ${viewWeight(Math.max(b.bytes, b.got))}, une seule fois`, '<button class="btn sm ghost" data-v="stop">Arrêter</button>');
  } else if (kind === 'offline') {
    html = line('Vues satellite en attente', 'Le serveur d’images ne répond pas : elles viendront avec la connexion Internet.', '<button class="btn sm" data-v="retry">Réessayer</button>');
  } else if (kind === 'ask') {
    html = line(`${views(s.n)} : environ ${viewWeight(s.bytes)}, une seule fois`, `Vos routes vues du ciel, sur chaque carte. ${s.n > 1 ? 'Les' : 'Vos'} prochains imports auront la leur aussitôt.`, `<button class="btn sm ghost" data-v="later">Plus tard</button><button class="btn sm primary" data-v="yes">${icon('download', 14)} Télécharger</button>`);
  } else if (last) {
    if (last.n > 1 && last.got) toast(`${last.n} vues satellite prêtes (${viewWeight(last.got)} téléchargés)`, 'ok');
    last = null;
  }
  // (only what has changed: the buttons keep the focus, the bar its movement)
  if (kind !== bar.dataset.kind) {
    bar.dataset.kind = kind;
    bar.hidden = !kind;
    bar.innerHTML = html + (kind === 'work' ? '<div class="progress"><div class="bar"></div></div>' : '');
  } else if (html) {
    const box = document.createElement('div');
    box.innerHTML = html;
    for (const c of ['.vb-t', '.vb-m']) if (bar.querySelector(c).innerHTML !== box.querySelector(c).innerHTML) bar.querySelector(c).innerHTML = box.querySelector(c).innerHTML;
  }
  if (kind === 'work') bar.querySelector('.bar').style.width = `${(100 * Math.min(1, Math.max(s.batch.got / Math.max(1, s.batch.bytes), s.batch.done / s.batch.n))).toFixed(1)}%`;
  if (link) {
    link.hidden = kind !== '' || !s.n;
    link.innerHTML = `${icon('satellite')} ${s.n > 1 ? `Télécharger les ${s.n} vues satellite` : 'Télécharger la vue satellite'} (${viewWeight(s.bytes)})`;
  }
}
onViews(paint);

// before: the element above which the banner goes; foot: the row of buttons at
// the bottom of the library
export function viewsBanner(before, foot) {
  bar = document.createElement('div');
  bar.className = 'views-bar';
  bar.hidden = true;
  before.before(bar);
  link = document.createElement('button');
  link.className = 'btn ghost';
  link.id = 'getViews';
  link.hidden = true;
  link.onclick = () => void acceptViews();
  foot.append(link);
  bar.onclick = (e) => {
    // (second half of a double click: « Arrêter » has just taken the place of
    // « Télécharger » under the mouse)
    if (e.detail > 1) return;
    const v = e.target.closest('[data-v]')?.dataset.v;
    if (v === 'yes') acceptViews();
    if (v === 'later') laterViews();
    if (v === 'stop') {
      last = null;
      stopViews();
    }
    if (v === 'retry') retryViews();
  };
  paint();
}

// Elsewhere than in the library, or when many folders push the banner out of
// sight, a few words say what is being downloaded.
onAutoDownload((n, bytes) => {
  if (bar && bar.isConnected && bar.nextElementSibling.getBoundingClientRect().top < innerHeight - 80) return;
  toast(`${views(n)} : environ ${viewWeight(bytes)}, une seule fois`, 'info', 6000);
});
