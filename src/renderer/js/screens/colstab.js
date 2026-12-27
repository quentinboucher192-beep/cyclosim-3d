// The tab « Cols » of Parcours: all the climbs of the application, whether they are
// in the library or not (one goes there when it is ridden or looked at), their
// filters, and the order: mean gradient, difficulty, distance…
import { CATS, catName, COLS, colOf, MASSIFS, nameOf } from '../route/cols.js';
import { palmares } from '../stats/palmares.js';
import { loadOutside } from '../stats/colrides.js';
import { app } from '../ctx.js';
import { loadRideMetas } from '../stats/records.js';
import { fold } from '../route/folders.js';
import { esc } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtNum, fmtTime } from '../ui/format.js';

const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
const MINE = '*'; // (the ones the rider made)
const START = { sort: 'grade', massif: '', cats: [], done: '', g0: '', g1: '', k0: '', k1: '' };
const view = { ...START };
const byName = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
export const COL_SORTS = [
  { id: 'grade', label: 'Pente moyenne (la plus forte)', fn: (a, b) => b.avg - a.avg },
  { id: 'gradeUp', label: 'Pente moyenne (la plus douce)', fn: (a, b) => a.avg - b.avg },
  { id: 'hard', label: 'Difficulté (du plus dur)', fn: (a, b) => a.rank - b.rank },
  { id: 'easy', label: 'Difficulté (du plus facile)', fn: (a, b) => b.rank - a.rank },
  { id: 'long', label: 'Distance (la plus longue)', fn: (a, b) => b.km - a.km },
  { id: 'short', label: 'Distance (la plus courte)', fn: (a, b) => a.km - b.km },
  { id: 'up', label: 'Dénivelé', fn: (a, b) => b.up - a.up },
  { id: 'top', label: 'Altitude du sommet', fn: (a, b) => b.top - a.top },
  { id: 'peak', label: 'Pente max', fn: (a, b) => b.peak - a.peak },
  { id: 'max', label: 'Kilomètre le plus raide', fn: (a, b) => b.max - a.max },
  { id: 'name', label: 'Nom (A → Z)', fn: (a, b) => byName.compare(a.name, b.name) },
];
const num = (v) => (String(v).trim() === '' || !Number.isFinite(+String(v).replace(',', '.')) ? null : +String(v).replace(',', '.'));

let climbed = new Map(); // id -> { first, sec, times } of the ones the rider went up
/** Which ones are climbed, from the rides; again(): called when old rides have been read since */
export async function readClimbed(again) {
  const put = async (metas) => {
    await loadOutside(metas);
    const was = climbed.size;
    climbed = new Map(palmares(metas).cols.filter((c) => c.first).map((c) => [c.id, c]));
    return was !== climbed.size;
  };
  loadRideMetas().then(put).then((more) => more && again()).catch((e) => console.warn('climbs', e));
}

const ghosts = new Map();
// The summary of a climb that is not in the library (made again when it changed)
function ghost(c) {
  if (!ghosts.has(c.id) || ghosts.get(c.id).of !== c) ghosts.set(c.id, { of: c, mine: !!c.mine, ...c.meta, id: `col:${c.id}`, name: nameOf(c), source: 'classic', classic: c.id, ghost: true, closed: false, hasElevation: true, _rides: [], _last: null });
  return ghosts.get(c.id);
}

/** The cards to show, in order. list: the library; q: what is searched */
export function colCards(list, q) {
  const own = new Map(list.filter((r) => r.classic).map((r) => [r.classic, r])), words = fold(q).split(/\s+/).filter(Boolean), [g0, g1, k0, k1] = [view.g0, view.g1, view.k0, view.k1].map(num);
  return COLS.filter((c) => {
    if (view.massif && (view.massif === MINE ? !c.mine : c.massif !== view.massif)) return false;
    if (view.cats.length && !view.cats.includes(c.cat)) return false;
    if (view.done && (view.done === 'yes') !== climbed.has(c.id)) return false;
    if ((g0 != null && c.avg < g0) || (g1 != null && c.avg > g1) || (k0 != null && c.km < k0) || (k1 != null && c.km > k1)) return false;
    const t = fold(`${nameOf(c)} ${c.massif}`);
    return words.every((w) => t.includes(w));
  }).sort((a, b) => (COL_SORTS.find((x) => x.id === view.sort) || COL_SORTS[0]).fn(a, b) || a.rank - b.rank).map((c) => own.get(c.id) || ghost(c));
}
export const allCards = (list) => {
  const own = new Set(list.map((r) => r.classic));
  return [...list, ...COLS.filter((c) => !own.has(c.id)).map(ghost)];
};

// Its steepest gradient: the one of the route in the library (its relief may have
// been downloaded), else the one of the climb
const peak = (meta, c) => meta.maxGrade ?? c.peak;

// What a card says more when it is a climb
export function colBadges(meta) {
  const c = colOf(meta.classic);
  return c ? `${c.mine ? '<span class="badge" title="Créé par vous sur la carte">À moi</span>' : ''}<span class="col-avg" title="Pente moyenne ${fmtNum(c.avg, 1)} % ; pente max ${fmtNum(peak(meta, c), 1)} % ; kilomètre le plus raide à ${fmtNum(c.max, 1)} %"><b>${fmtNum(c.avg, 1)} %</b> · max ${fmtNum(peak(meta, c), 1)} %</span><span class="badge cat c${c.cat}" title="${catName(c.cat)} : ${fmtNum(c.score)} points de difficulté">${c.cat === 'HC' ? 'HC' : `Cat. ${c.cat}`}</span>` : '<span class="badge classic">Col</span>';
}
export function colSub(meta) {
  const c = colOf(meta.classic), g = climbed.get(meta.classic);
  if (!c) return '';
  return `<span title="${fmtNum(c.score)} points : chaque kilomètre compte sa pente au carré">Difficulté : n° ${c.rank} sur ${COLS.length}</span> · ${g ? `<b class="col-ok">${icon('check', 12)} Gravi${g.sec ? ` en ${fmtTime(g.sec)}` : ''}${g.times > 1 ? `, ${g.times} fois` : ` le ${day(g.first)}`}</b>` : 'pas encore gravi'}`;
}

export const colBar = () => `<div class="col-bar" id="colBar">
  <label>Pente moyenne <input class="input" inputmode="decimal" data-n="g0" placeholder="de" aria-label="Pente moyenne, au moins"><input class="input" inputmode="decimal" data-n="g1" placeholder="à" aria-label="Pente moyenne, au plus"> %</label>
  <label>Distance <input class="input" inputmode="decimal" data-n="k0" placeholder="de" aria-label="Distance, au moins"><input class="input" inputmode="decimal" data-n="k1" placeholder="à" aria-label="Distance, au plus"> km</label>
  <div class="col-cats" title="Difficulté : pente et longueur ensemble">${CATS.map((c) => `<button class="badge cat c${c}" data-cat="${c}" title="${catName(c)}">${c === 'HC' ? 'HC' : `Cat. ${c}`}</button>`).join('')}</div>
  <select class="input" id="colMassif" aria-label="Massif"><option value="">Tous les massifs</option><option value="${MINE}">Mes cols</option>${MASSIFS.map((m) => `<option>${esc(m)}</option>`).join('')}</select>
  <select class="input" id="colDone" aria-label="Gravis ou non"><option value="">Gravis ou non</option><option value="yes">Déjà gravis</option><option value="no">À gravir</option></select>
  <button class="btn sm ghost" id="colAll">Tout afficher</button><button class="btn sm" id="colNew" title="Cliquez le pied et le sommet sur la carte">${icon('plus', 14)} Créer un col</button></div>`;

export function bindBar(root, paint) {
  const bar = root.querySelector('#colBar'), show = () => {
    bar.querySelectorAll('[data-n]').forEach((i) => i.value !== view[i.dataset.n] && (i.value = view[i.dataset.n]));
    bar.querySelectorAll('[data-cat]').forEach((b) => b.classList.toggle('on', view.cats.includes(b.dataset.cat)));
    bar.querySelector('#colMassif').value = view.massif;
    bar.querySelector('#colDone').value = view.done;
    bar.querySelector('#colAll').hidden = Object.keys(START).every((k) => k === 'sort' || String(view[k]) === String(START[k]));
  };
  const change = (k, v) => {
    view[k] = v;
    show();
    paint();
  };
  bar.querySelectorAll('[data-n]').forEach((i) => (i.oninput = () => change(i.dataset.n, i.value)));
  bar.querySelectorAll('[data-cat]').forEach((b) => (b.onclick = () => change('cats', view.cats.includes(b.dataset.cat) ? view.cats.filter((c) => c !== b.dataset.cat) : [...view.cats, b.dataset.cat])));
  bar.querySelector('#colMassif').onchange = (e) => change('massif', e.target.value);
  bar.querySelector('#colDone').onchange = (e) => change('done', e.target.value);
  bar.querySelector('#colNew').onclick = () => {
    app.segment = { col: true };
    app.navigate('gpxmap');
  };
  bar.querySelector('#colAll').onclick = () => {
    Object.assign(view, START, { sort: view.sort });
    show();
    paint();
  };
  show();
}
export const colSort = (id) => (id ? (view.sort = id) : view.sort);
export const colCount = (n) => `${n === COLS.length ? n : `${n} / ${COLS.length}`} montées · ${new Set(COLS.map((c) => c.name)).size} cols`;
