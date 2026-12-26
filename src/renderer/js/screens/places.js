// « Photos des lieux », in the sheet of a route: looked for, weighed, downloaded, shown.
import { api } from '../api.js';
import { confirmDialog, esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum } from '../ui/format.js';
import { townLine } from '../ride/townhud.js';

const mb = (b) => `${fmtNum(b / 1e6, 1)} Mo`, plural = (n) => `${n} photo${n > 1 ? 's' : ''}`;

export function placesBox(el, id, route) {
  let gone = false, urls = [], off = () => {};
  const free = () => (urls.forEach((u) => URL.revokeObjectURL(u)), (urls = []));
  const head = (more = '') => `<h4>${icon('camera', 16)} Photos des lieux ${more}</h4>`;
  const run = async (say, work) => {
    el.innerHTML = `${head()}<div class="row gap center"><div class="progress grow"><div class="bar"></div></div><span class="small muted">${say}…</span><button class="btn sm">Arrêter</button></div>`;
    off = api.places.onProgress((p) => el.querySelector('.bar') && (el.querySelector('.bar').style.width = `${Math.round(p.part * 100)}%`));
    el.querySelector('button').onclick = () => api.places.stop();
    try {
      return await work();
    } catch (e) {
      if (!gone && !/Arrêté/.test(e.message)) toast(e.message, 'warn', 9000);
      return null;
    } finally {
      off();
    }
  };
  const draw = async () => {
    const list = await api.places.list(id).catch(() => []);
    if (gone) return;
    free();
    if (!list.length) {
      el.innerHTML = `${head()}<div class="row wrap gap center"><p class="muted small grow pl-say">De vraies photos des endroits traversés, qui s’affichent quand vous y passez. Elles viennent de Wikimedia Commons, avec leur auteur : la recherche lui envoie des points de ce parcours, rien d’autre.</p><button class="btn">${icon('search', 14)} Chercher des photos</button></div>`;
      el.querySelector('button').onclick = look;
      return;
    }
    el.innerHTML = `${head(`<span class="muted small">${plural(list.length)} · ${mb(list.reduce((a, q) => a + q.bytes, 0))}</span>`)}<div class="pl-strip">${list.map((q, i) => `<figure><div class="pl-pic" data-i="${i}" title="Voir la page de cette photo"></div><figcaption><b title="${esc(q.text || q.title)}">${esc(q.title)}</b><small>km ${fmtKm(q.d, 1).replace(/\s*km/, '')} · ${esc(q.by)} · ${esc(q.licence)}</small></figcaption></figure>`).join('')}</div><div class="row gap"><button class="btn sm" data-new>${icon('repeat', 13)} Chercher à nouveau</button><button class="btn sm ghost" data-off>${icon('trash', 13)} Retirer ces photos</button></div>`;
    el.querySelector('[data-new]').onclick = look;
    el.querySelector('[data-off]').onclick = async () => {
      if (await confirmDialog('Retirer les photos de ce parcours ? Vous pourrez les télécharger à nouveau.', { ok: 'Retirer' })) await api.places.drop(id), draw();
    };
    for (const box of el.querySelectorAll('.pl-pic')) {
      const b = await api.places.image(id, +box.dataset.i).catch(() => null);
      if (gone) return;
      if (!b) continue;
      const img = new Image();
      urls.push((img.src = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }))));
      img.alt = '';
      box.appendChild(img);
      box.onclick = () => /^https:\/\/commons\.wikimedia\.org\//.test(list[+box.dataset.i].page) && void api.shell.open(list[+box.dataset.i].page);
    }
  };
  const look = async () => {
    const line = townLine(route), step = route.length / (line.length - 1), r = await run('Recherche', () => api.places.find(id, line, step));
    if (gone) return;
    if (!r) return draw();
    if (!r.list.length) return toast('Aucune photo libre trouvée le long de ce parcours.', 'info', 7000), draw();
    el.innerHTML = `${head()}<div class="row wrap gap center"><p class="grow pl-say"><b>${plural(r.list.length)} trouvée${r.list.length > 1 ? 's' : ''}</b>, environ ${mb(r.bytes)} à télécharger une seule fois : ${r.list.slice(0, 4).map((q) => esc(q.title)).join(', ')}${r.list.length > 4 ? '…' : '.'}</p><button class="btn ghost" data-no>Plus tard</button><button class="btn primary" data-yes>${icon('download', 14)} Télécharger</button></div>`;
    el.querySelector('[data-no]').onclick = draw;
    el.querySelector('[data-yes]').onclick = async () => {
      const got = await run('Téléchargement', () => api.places.download(id, r.list));
      if (gone) return;
      if (got) toast(`${plural(got.length)} prête${got.length > 1 ? 's' : ''} : elles s’afficheront en roulant.`, 'ok', 7000);
      draw();
    };
  };
  void draw();
  return { destroy: () => ((gone = true), off(), free()) };
}
