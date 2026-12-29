// Folders in the "Parcours" screen: breadcrumb, folder tiles, drag and drop
// (routes, folders, GPX files, whole directories), selection of several routes,
// "Déplacer vers…" and undo. What a tree allows is in route/folders.js and the
// dialogs in folderdialogs.js; routes.js only calls the functions exported here.
import * as group from '../cloud/group.js';
import { api } from '../api.js';
import { state } from '../state.js';
import { newId } from '../workout/workout.js';
import { FolderTree, TOP_NAME, folderOf, routesIn, contents, highest } from '../route/folders.js';
import { askName, askConfirm, pickFolder } from './folderdialogs.js';
import { MAX_FILES, hasFiles, readDrop, importOrder } from '../io/dropfiles.js';
import { esc, fr, toast } from '../ui/dom.js';
import { openMenu } from '../ui/menu.js';
import { icon } from '../ui/icons.js';
import { hideProfileHover } from '../ui/profilehover.js';
import { skyline } from '../ui/skyline.js';
import { AMONG, FOLDER, dress } from '../views/covers.js';

let tree = new FolderTree();
let readable = true; // false: the file of the folders could not be read just now
let at = null; // the open folder (null: the top)
let counts = contents(tree, []);
let scr = null; // the screen on show: what routes.js gives to mount(), and our elements
let listeners = null;
let picking = false, lastPick = null;
const picked = new Set(); // ids of the routes selected
let drag = null; // { ids } routes, { folder }, or { files: true }
let overEl = null;
let undo = null; // the last move or deletion
let byMouse = false; // what was used last: the mouse or the keyboard
let openedAt = -1e9; // when a folder was opened last (ms)

const say = (text, ...how) => toast(fr(text), ...how);
const many = (n, one, several = one + 's') => `${n} ${n > 1 ? several : one}`;
const quote = (id) => `« ${tree.label(id)} »`;
const sorry = (n, done) => say(`${n} parcours n’${n > 1 ? 'ont' : 'a'} pas pu être ${done}${n > 1 ? 's' : ''}.`, 'error', 6000);
const some = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }), whole = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const km = (m) => `${(m < 100000 ? some : whole).format(m / 1000)} km`;
const routeOf = (id) => scr.list.find((r) => r.id === id);
const searching = () => !!scr.view.q.trim() || scr.view.filter !== 'all';
const onScreen = () => !!scr && scr.bar.isConnected && scr.bar.offsetParent !== null;
// Draws everything again after something was written, unless another screen was
// opened in the meantime.
const redraw = () => {
  if (scr.bar.isConnected) scr.paint();
};

// ------------------------------------------------------- called by routes.js --

// The tree and the folder left open at the last visit.
export async function load() {
  try {
    tree = new FolderTree(await api.folders.get());
    readable = true;
  } catch (e) {
    readable = false; // what is in memory stays, and nothing is written over the file
    console.warn('folders not read', e);
  }
  const last = state.settings.library?.folder;
  at = tree.has(last) ? last : null;
}

// The folder new routes go to.
export const here = () => at;

export function goTop() {
  at = null;
  remember();
}

// Routes to show: those of the open folder, and everything below it as soon as
// something is searched or filtered.
export function scope(list) {
  if (!tree.has(at)) at = null;
  counts = contents(tree, list);
  return routesIn(tree, list, at, searching());
}

export function emptyHtml() {
  const box = (text, more = '') => `<div class="empty">${fr(text)}${more ? `<div class="row gap wrap center fo-hints">${more}</div>` : ''}</div>`;
  const c = counts.get(at);
  if (searching()) {
    const where = at === null ? '' : ` dans ${esc(quote(at))}${tree.children(at).length ? ' et ses sous-dossiers' : ''}`;
    return box(`Aucun parcours ne correspond à la recherche${where}.`, at === null ? '' : `<button class="btn sm" data-go="">${icon('search', 14)} Chercher dans tous les parcours</button>`);
  }
  if (at === null) {
    return scr.list.length
      ? '<p class="muted small fo-note">Tous vos parcours sont rangés dans les dossiers ci-dessus.</p>'
      : box('Aucun parcours. Importez un fichier GPX ou ajoutez les parcours de démonstration.');
  }
  if (tree.children(at).length) return `<p class="muted small fo-note">${c.total ? 'Les parcours de ce dossier sont dans ses sous-dossiers.' : 'Aucun parcours dans ce dossier.'}</p>`;
  return box(`<b>${esc(quote(at))} est vide.</b><br>Importez-y des GPX, ou rangez-y des parcours : faites glisser leur carte sur ce dossier, ou choisissez « Déplacer vers… » sur la carte.`,
    `<button class="btn sm primary" data-do="import">${icon('upload', 14)} Importer des GPX ici</button><button class="btn sm" data-go="${esc(tree.get(at).parent ?? '')}">Revenir à ${esc(quote(tree.get(at).parent))}</button>`);
}

/**
 * Puts the breadcrumb, the tiles and the selection bar in the screen that
 * routes.js has just written, and listens to it.
 * @param {Element} root
 * @param {{list:Array, view:{q:string, filter:string}, paint:Function, reload:Function,
 *   importFiles:(files:Array, folderOf:Function) => Promise<number>}} host
 */
export function mount(root, host) {
  if (listeners) listeners.abort();
  const mine = (listeners = new AbortController());
  picking = false;
  picked.clear();
  lastPick = drag = overEl = null;
  const div = (cls, role, label) => {
    const el = document.createElement('div');
    el.className = cls;
    if (role) el.setAttribute('role', role);
    if (label) el.setAttribute('aria-label', label);
    return el;
  };
  scr = { root, ...host, shown: [], bar: div('fo-bar'), pick: div('fo-pick', 'toolbar', 'Parcours sélectionnés'), tiles: div('fo-tiles', 'list', 'Dossiers'), cards: root.querySelector('#routeCards'), drop: root.querySelector('#drop') };
  root.querySelector('.toolbar').before(scr.bar);
  scr.cards.before(scr.pick, scr.tiles);
  root.querySelector('#count').setAttribute('aria-live', 'polite');

  // (another screen can take the place of this one without a word: the
  // listeners set outside of our own elements go away by themselves)
  const on = (t, ev, fn, capture = false) =>
    t.addEventListener(ev, (e) => (scr.bar.isConnected && listeners === mine ? fn(e) : mine.abort()), { capture, signal: mine.signal });

  // Double click on a folder, as in a file explorer: the second click is over
  // something that was not there at the first one, it is not for it.
  on(root, 'click', (e) => {
    if (e.detail < 2 || performance.now() - openedAt > 800) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);
  for (const box of [scr.bar, scr.pick, scr.tiles, scr.cards]) on(box, 'click', onClick);
  on(scr.cards, 'click', onCardClick, true);
  on(scr.tiles, 'keydown', onTileKey);
  on(scr.tiles, 'contextmenu', (e) => {
    const t = e.target.closest('.fo-tile');
    if (!t) return;
    e.preventDefault();
    folderMenu(t.querySelector('.fo-more'), t.dataset.folder, { x: e.clientX, y: e.clientY });
  });
  on(scr.cards, 'contextmenu', (e) => {
    const el = e.target.closest('.route-card');
    if (!el || picking) return;
    e.preventDefault();
    cardMenu(el, routeOf(el.dataset.id), { x: e.clientX, y: e.clientY });
  });
  on(document, 'keydown', onKey);
  on(document, 'mouseup', (e) => e.button === 3 && free() && goUp()); // (the "back" button of a mouse)
  on(document, 'keydown', () => {
    byMouse = false;
    root.querySelectorAll('.fo-quiet').forEach((el) => el.classList.remove('fo-quiet'));
  }, true);
  on(document, 'pointerdown', () => {
    byMouse = true;
  }, true);
  on(root, 'dragstart', onDragStart);
  on(root, 'dragenter', onDragOver); // (the first dragover comes a moment later)
  on(root, 'dragover', onDragOver);
  on(root, 'dragleave', (e) => {
    if (e.relatedTarget && root.contains(e.relatedTarget)) return;
    over(null);
    if (drag && drag.files) endDrag();
  });
  on(root, 'drop', onDrop);
  on(document, 'dragend', endDrag);
  // (a card drawn again during its own drag never says that the drag is over)
  on(document, 'mousemove', (e) => e.buttons || endDrag());
}

// Draws what goes around the cards; shown: the routes on the screen, in order.
export function paint(shown) {
  if (!scr.bar.isConnected) return; // another screen has been opened meanwhile
  scr.shown = shown;
  const n = shown.length, all = counts.get(at).total;
  const count = scr.root.querySelector('#count');
  count.textContent = searching() ? `${n} / ${all} parcours` : n === all ? `${all} parcours` : `${n} ici, ${all} en tout`;
  count.title = searching() || n === all ? '' : `${n} parcours à ce niveau, ${all} avec ceux des ${at === null ? 'dossiers' : 'sous-dossiers'}`;
  scr.root.querySelector('#q').placeholder = at === null ? 'Rechercher un parcours' : 'Rechercher dans ce dossier';
  paintBar();
  paintTiles();
  const name = esc(tree.label(at)), where = at === null ? 'ici' : `: ils iront dans <b title="${name}">« <i>${name}</i> »</b>`;
  write(scr.drop, `${icon('upload', 22)} <span>${fr(`Glissez-déposez des fichiers .gpx / .tcx ou un dossier entier ${where}`)}</span>`);
  paintPick();
  if (scr.sheet) scr.sheet();
}

// What the folders add to the card of a route. The card may have stayed from the
// drawing before: only what has changed since is written.
export function card(el, meta) {
  if (!el.draggable) {
    el.draggable = true;
    const move = document.createElement('button');
    move.className = 'icon-btn move';
    move.title = 'Déplacer vers…';
    move.setAttribute('aria-label', `Déplacer « ${meta.name} » vers un dossier`);
    move.innerHTML = icon('folderMove', 16);
    move.onclick = () => askMove([meta.id]);
    const next = el.querySelector('.card-actions .del');
    if (next) next.before(move);
    else el.querySelector('.card-actions').append(move);
  }
  const id = searching() ? folderOf(tree, meta) : undefined, title = id === undefined ? '' : `Ouvrir ${tree.pathText(id)}`;
  let path = el.querySelector('.fo-path');
  if (path && (path.title !== title || path.dataset.go !== (id ?? ''))) {
    path.remove();
    path = null;
  }
  if (title && !path) {
    const names = id === null ? [TOP_NAME] : tree.path(id).map((f) => f.name);
    path = document.createElement('button');
    path.className = 'fo-path';
    path.dataset.go = id ?? '';
    path.dataset.show = '1';
    path.title = title;
    path.innerHTML = icon(id === null ? 'map' : 'folder', 13) + names.map((n) => `<span>${esc(n)}</span>`).join('<i> › </i>');
    el.querySelector('.card-title').after(path);
  }
  let box = el.querySelector('.fo-check');
  if (!picking && !box) return;
  if (!picking) box.remove();
  else if (!box) {
    box = document.createElement('label');
    box.className = 'fo-check';
    box.innerHTML = `<input type="checkbox" aria-label="Sélectionner « ${esc(meta.name)} »">`;
    el.prepend(box);
  }
  const on = picking && picked.has(meta.id);
  if (picking) box.querySelector('input').checked = on;
  el.classList.toggle('picks', picking);
  el.classList.toggle('picked', on);
  // the whole card ticks the box: its buttons are out of the way
  for (const x of el.querySelectorAll('.card-actions, .rename, .fav-btn, .fo-path')) x.inert = picking;
}

// In the details of a route: the folder under its name, and "Déplacer vers…".
export function sheet(m, meta) {
  const h = m.el.querySelector('.modal-head h2'), box = document.createElement('div'), line = document.createElement('div');
  box.className = 'fo-head';
  line.className = 'muted small fo-sheet';
  h.before(box);
  box.append(h, line);
  const show = () => {
    if (!line.isConnected) return void (scr.sheet = null);
    const id = folderOf(tree, meta);
    line.innerHTML = `${icon(id === null ? 'map' : 'folder', 14)}<span>${esc(tree.pathText(id))}</span>`;
  };
  scr.sheet = show;
  show();
  const b = document.createElement('button');
  b.className = 'btn';
  b.id = 'rdMove';
  b.innerHTML = `${icon('folderMove')} Déplacer vers…`;
  b.onclick = () => askMove([meta.id]);
  m.body.querySelector('#rdReverse').before(b);
}

// ------------------------------------------------------------------- drawing --

// (a letter typed in the search changes nothing here most of the time)
function write(el, html) {
  if (el._html !== html) el.innerHTML = el._html = html;
}

function paintBar() {
  const all = [{ id: null, name: TOP_NAME }, ...tree.path(at)];
  // deep down: the top, "…" (a menu) and the last two
  const hidden = all.length > 4 && !scr.wide ? all.slice(1, -2) : [];
  const sep = `<span class="fo-sep" aria-hidden="true">${icon('chevron', 14)}</span>`;
  const crumb = (f) => {
    const name = `${f.id === null ? icon('map', 17) : ''}<span>${esc(f.name)}</span>`;
    const drop = `data-drop="${esc(f.id ?? '')}" title="${esc(f.name)}"`;
    return f.id === at
      ? `<span class="fo-crumb on" tabindex="-1" aria-current="page" ${drop}>${name}</span>`
      : `<button class="fo-crumb" data-go="${esc(f.id ?? '')}" ${drop}>${name}</button>`;
  };
  const parts = all.filter((f) => !hidden.includes(f)).map(crumb);
  if (hidden.length) parts.splice(1, 0, `<button class="fo-crumb fo-dots" data-do="path" data-spread title="${esc(hidden.map((f) => f.name).join(' › '))}" aria-label="Dossiers intermédiaires" aria-haspopup="menu">${icon('more', 16)}</button>`);
  const full = tree.addProblem(at);
  write(scr.bar, `
    <div class="fo-crumbs${scr.wide ? ' wide' : ''}" role="navigation" aria-label="Dossier ouvert">${parts.join(sep)}
      ${at === null ? '' : `<button class="icon-btn" data-menu="${esc(at)}" title="Renommer, déplacer ou supprimer ce dossier" aria-label="Actions du dossier ${esc(tree.label(at))}" aria-haspopup="menu">${icon('more', 18)}</button>`}</div>
    <div class="row gap">
      <button class="btn sm${picking ? ' on' : ''}" data-do="pick" aria-pressed="${picking}"${scr.list.length ? '' : ' disabled'}>${icon('select', 15)} Sélectionner</button>
      <button class="btn sm" data-do="new"${full ? ` disabled title="${esc(full)}"` : ''}>${icon('folderPlus', 15)} Nouveau dossier</button>
    </div>`);
}

function tileHtml(f, found, high) {
  const c = counts.get(f.id), subs = tree.children(f.id).length;
  const what = c.total ? `${c.total} parcours · ${km(c.distance)}` : subs ? many(subs, 'sous-dossier') : 'Vide';
  const more = `${f.name}\n${c.total} parcours${c.total > c.own ? `, dont ${c.total - c.own} dans les sous-dossiers` : ''}`;
  const name = esc(f.name).replace(/[_.]+(?=.)/g, '$&<wbr>'); // (a directory name can be a single long word)
  return `<div class="fo-tile" role="listitem" draggable="true" data-folder="${esc(f.id)}" data-drop="${esc(f.id)}">${skyline(high.map((m) => m.prof))}
    <button class="fo-open" data-go="${esc(f.id)}"${found ? ' data-show="1"' : ''} title="${esc(more)}">
      ${FOLDER}<span class="fo-txt"><b>${name}</b><small>${what}</small>${found && f.parent !== at ? `<small class="fo-in">dans ${esc(tree.pathText(f.parent))}</small>` : ''}</span></button>
    <button class="icon-btn fo-more" data-menu="${esc(f.id)}" title="Renommer, déplacer, supprimer" aria-label="Actions du dossier ${esc(f.name)}" aria-haspopup="menu">${icon('more', 18)}</button>
  </div>`;
}

function paintTiles() {
  const found = searching();
  // a search also finds the folders by their name; the other filters are about routes
  const list = !found ? tree.children(at) : scr.view.filter === 'all' ? tree.find(at, scr.view.q) : [];
  scr.tiles.hidden = !list.length;
  const high = highest(tree, scr.list, AMONG);
  write(scr.tiles, list.map((f) => tileHtml(f, found, high.get(f.id))).join(''));
  covers(high);
}

function covers(high) {
  for (const t of scr.tiles.children) dress(t.querySelector('.fo-cover'), t.dataset.folder, high.get(t.dataset.folder));
}

// The summary of a route has been completed: a whole library comes one after
// the other, the folders do not look at it again for each of them.
let dated = 0;
export function summaryDone() {
  dated ||= setTimeout(() => {
    dated = 0;
    if (scr.tiles.isConnected) covers(highest(tree, scr.list, AMONG));
  }, 500);
}

const tileOf = (id) => [...scr.tiles.children].find((t) => t.dataset.folder === id);

// A short light on the folder that has just received something.
function flash(id) {
  const t = id !== null && tileOf(id);
  if (!t) return;
  t.classList.add('got');
  setTimeout(() => t.classList.remove('got'), 900);
}

// What is drawn again loses the focus: it is given back, with a ring around it
// for the keyboard only (the browser also draws one after a drag of the mouse).
function giveFocus(el, scroll = false) {
  el.classList.toggle('fo-quiet', byMouse);
  el.focus({ preventScroll: !scroll });
}

// To a tile, or to the breadcrumb when it is not there.
function focusOn(id) {
  const t = id !== null && tileOf(id);
  giveFocus(t ? t.querySelector('.fo-open') : scr.bar.querySelector('[aria-current]'), !!t);
}

// ---------------------------------------------------------------- navigation --

function remember() {
  state.settings.library = { ...state.settings.library, folder: at };
  state.save().catch((e) => console.warn('open folder not kept', e));
}

// show: leaves the search and the filters, to see the folder itself
function open(id, show = false) {
  const from = at;
  at = tree.has(id) ? id : null;
  openedAt = performance.now();
  scr.wide = false;
  remember();
  if (show) clearSearch();
  else scr.paint();
  scr.root.scrollTop = 0;
  focusOn(from);
}

function clearSearch() {
  scr.view.q = scr.root.querySelector('#q').value = '';
  scr.root.querySelector('#filter [data-v="all"]').click(); // (draws everything again)
}

const DO = {
  new: () => newFolder(),
  pick: () => (picking ? endPicking() : startPicking()),
  import: () => scr.root.querySelector('#importGpx').click(),
  path: (b) => openMenu(b, tree.path(at).slice(0, -2).map((f) => ({ label: f.name, icon: 'folder', run: () => open(f.id) }))),
  all: () => pickAll(),
  move: () => askMove(pickedRoutes().map((r) => r.id)),
  fav: () => favPicked(),
  del: () => deletePicked(),
  relief: async () => (await import('./reliefmany.js')).openReliefMany(pickedRoutes().map((r) => r.id), { onDone: (ch) => ch && void reload() }),
  end: () => endPicking(),
};

function onClick(e) {
  const b = e.target.closest('[data-go], [data-menu], [data-do]');
  if (!b) return;
  if ('go' in b.dataset) open(b.dataset.go || null, 'show' in b.dataset);
  else if ('menu' in b.dataset) folderMenu(b, b.dataset.menu);
  else DO[b.dataset.do](b);
}

function onTileKey(e) {
  const t = e.target.closest('.fo-tile');
  if (!t || !e.target.classList.contains('fo-open')) return;
  if (e.key === 'F2') renameFolder(t.dataset.folder);
  else if (e.key === 'Delete') deleteFolder(t.dataset.folder);
  else return;
  e.preventDefault();
}

// Nothing in front of the library: the keys are for it.
const free = () => onScreen() && !document.querySelector('.modal-back, .menu');
const goUp = () => at !== null && open(tree.get(at).parent);

function onKey(e) {
  if (!free()) return;
  const t = e.target, ctrl = e.ctrlKey || e.metaKey;
  const typing = t.isContentEditable || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && t.type !== 'checkbox');
  if (typing) return;
  const up = (e.key === 'Backspace' && !ctrl && !e.altKey) || (e.altKey && (e.key === 'ArrowLeft' || (e.key === 'ArrowUp' && t.tagName !== 'SELECT')));
  if (up) {
    e.preventDefault();
    goUp();
  } else if (e.key === 'Escape' && picking) endPicking();
  else if (ctrl && !e.shiftKey && e.key.toLowerCase() === 'z' && undo) {
    e.preventDefault();
    undo.run();
  } else if (ctrl && e.key.toLowerCase() === 'a' && picking) {
    e.preventDefault();
    scr.shown.forEach((r) => picked.add(r.id));
    markPicked();
  }
}

function folderMenu(btn, id, pos) {
  openMenu(btn, [
    ...(id === at ? [] : [{ label: 'Ouvrir', icon: 'folder', run: () => open(id, searching()) }]),
    { label: 'Renommer', icon: 'edit', run: () => renameFolder(id) },
    { label: 'Déplacer vers…', icon: 'folderMove', run: () => askMoveFolder(id) },
    { label: 'Nouveau sous-dossier', icon: 'folderPlus', off: tree.addProblem(id), run: () => newFolder(id) },
    null,
    { label: 'Supprimer le dossier', icon: 'trash', danger: true, run: () => deleteFolder(id) },
  ], pos);
}

function cardMenu(el, meta, pos) {
  const press = (sel) => () => el.querySelector(sel).click();
  hideProfileHover();
  openMenu(el.querySelector('.move'), [
    { label: 'Rouler', icon: 'play', run: press('.ride') },
    { label: 'Détails', icon: 'info', run: press('.info') },
    { label: meta.fav ? 'Retirer des favoris' : 'Ajouter aux favoris', icon: 'star', run: press('.fav-btn') },
    null,
    { label: 'Déplacer vers…', icon: 'folderMove', run: press('.move') },
    ...(el.querySelector('.track') ? [{ label: 'Modifier le tracé', icon: 'route', run: press('.track') }] : []),
    { label: 'Renommer', icon: 'edit', run: press('.rename') },
    { label: 'Supprimer', icon: 'trash', danger: true, run: press('.del') },
  ], pos);
}

// ------------------------------------------------------------ what is written --

async function saveTree(next) {
  if (!readable) {
    say('Vos dossiers n’ont pas pu être lus sur le disque : rien n’a été modifié. Réessayez.', 'error', 7000);
    await load();
    redraw();
    return false;
  }
  const before = tree;
  tree = next; // at once: another change made while it is written starts from here
  try {
    await api.folders.set(next.data);
  } catch (e) {
    if (tree === next) tree = before;
    say('Dossiers non enregistrés : ' + (e.message || e), 'error', 7000);
    return false;
  }
  forgetUndo(); // it would bring back an older tree
  return true;
}

// Writes the folder of some routes (id -> folder), and nothing else of their
// summaries. Returns the ids of those that are now in place.
async function putRoutes(where) {
  // in the list on the screen first: what is drawn or asked meanwhile is right
  const put = (id, folder) => {
    const r = routeOf(id);
    if (r) r.folder = folder ?? undefined;
  };
  const done = [], ids = [...where.keys()].filter(routeOf); // (some may have been deleted since)
  const slow = setTimeout(() => say('Déplacement en cours…', 'info', 3000), 900);
  for (const id of ids) {
    const was = routeOf(id)?.folder, folder = where.get(id);
    put(id, folder);
    try {
      await api.routes.patchMeta(id, { folder: folder ?? null });
      done.push(id);
    } catch (e) {
      console.warn('route not moved', id, e);
      put(id, was);
    }
  }
  clearTimeout(slow);
  done.forEach((id) => put(id, where.get(id))); // (the library may have been read again half way)
  const n = ids.length - done.length;
  if (n) sorry(n, 'déplacé');
  return done;
}

const allPut = async (where) => (await putRoutes(where)).length === where.size;

function forgetUndo() {
  if (undo) undo.hide();
  undo = null;
}

// "Annuler" on the message, and Ctrl+Z as long as nothing else has changed.
// back(): puts everything back, false when it could not.
function offerUndo(text, back) {
  forgetUndo();
  const me = {
    run: async () => {
      if (undo !== me) return;
      undo = null;
      me.hide();
      const done = await back();
      if (onScreen()) scr.paint();
      if (done) say('Annulé : tout est revenu comme avant.', 'info', 3000);
    },
  };
  me.hide = say(text, 'ok', 9000, { label: 'Annuler', run: me.run });
  undo = me;
}

// ------------------------------------------------------------------- folders --

// Adds a folder without a question; returns its id, null when it was refused.
async function makeFolder(name, parent) {
  const id = newId('fd');
  if (!(await saveTree(tree.add({ id, name, parent })))) return null;
  redraw();
  return id;
}

async function newFolder(parent = at) {
  const name = await askName({ title: 'Nouveau dossier', where: parent === null ? '' : `dans ${tree.pathText(parent)}`, ok: 'Créer', problem: (n) => tree.nameProblem(n, parent) });
  const id = name && (await makeFolder(name, parent));
  if (!id) return;
  if (tileOf(id)) {
    focusOn(id);
    flash(id);
  } else say(`Dossier ${quote(id)} créé dans ${quote(parent)}`, 'ok');
}

async function renameFolder(id) {
  const f = tree.get(id);
  const name = await askName({ title: 'Renommer le dossier', value: f.name, ok: 'Renommer', problem: (n) => tree.nameProblem(n, f.parent, id) });
  if (!name || name === f.name || !(await saveTree(tree.rename(id, name)))) return;
  redraw();
  focusOn(id);
}

async function askMoveFolder(id) {
  const f = tree.get(id);
  const r = await pickFolder({
    title: `Déplacer le dossier « ${f.name} » vers…`,
    tree: () => tree,
    counts: () => counts,
    from: f.parent,
    problem: (to) => {
      const p = tree.moveProblem(id, to);
      return p && { text: p.text, hard: p.kind === 'self', info: p.kind === 'same' };
    },
    create: makeFolder,
  });
  if (r) await moveFolder(id, r.id);
}

async function moveFolder(id, to) {
  const why = tree.moveProblem(id, to), before = tree;
  if (why) return void say(why.text, 'warn', 6000);
  if (!(await saveTree(tree.move(id, to)))) return;
  redraw();
  flash(to);
  focusOn(id === at ? null : to);
  offerUndo(`Dossier ${quote(id)} déplacé dans ${quote(to)}`, () => saveTree(before));
}

async function deleteFolder(id) {
  const f = tree.get(id), up = f.parent, c = counts.get(id), subs = tree.children(id).length;
  const { renamed } = tree.remove(id);
  const inside = [c.own && `${c.own} parcours`, subs && many(subs, 'sous-dossier') + (c.total > c.own ? ` (${c.total - c.own} parcours)` : '')].filter(Boolean);
  const one = c.own + subs === 1;
  const yes = await askConfirm({
    title: `Supprimer le dossier « ${f.name} » ?`,
    lines: inside.length
      ? [
          `Il contient ${inside.join(' et ')} : ${one ? 'il remonte' : 'ils remontent'} dans ${quote(up)}. Aucun parcours n’est supprimé.`,
          ...renamed.map((r) => `« ${r.from} » existe déjà dans ${quote(up)} : ce sous-dossier s’appellera « ${r.to} ».`),
        ]
      : ['Il est vide. Aucun parcours n’est supprimé.'],
    ok: 'Supprimer le dossier',
    danger: true,
  });
  if (!yes) return;
  const own = scr.list.filter((r) => folderOf(tree, r) === id).map((r) => r.id);
  // the routes first: if this stops half way, the folder is still there
  if ((await putRoutes(new Map(own.map((r) => [r, up])))).length < own.length) return void redraw();
  const before = tree;
  if (!(await saveTree(tree.remove(id).tree))) return void redraw();
  if (at === id) {
    at = up;
    remember();
  }
  redraw();
  focusOn(null);
  const moved = own.length + subs;
  offerUndo(`Dossier « ${f.name} » supprimé${moved ? ` : son contenu est dans ${quote(up)}` : ''}`, async () => (await saveTree(before)) && allPut(new Map(own.map((r) => [r, id]))));
}

// -------------------------------------------------------------------- routes --

async function askMove(ids) {
  const routes = ids.map(routeOf).filter(Boolean);
  if (!routes.length) return;
  const from = new Set(routes.map((r) => folderOf(tree, r)));
  const one = routes.length === 1;
  const r = await pickFolder({
    title: one ? `Déplacer « ${routes[0].name} » vers…` : `Déplacer ${routes.length} parcours vers…`,
    tree: () => tree,
    counts: () => counts,
    from: from.size === 1 ? [...from][0] : at,
    problem: (to) => (from.size === 1 && from.has(to) ? { text: `${one ? 'Ce parcours est' : 'Ces parcours sont'} ici : choisissez un autre dossier.`, info: true } : null),
    create: makeFolder,
  });
  if (r) await moveRoutes(ids, r.id);
}

async function moveRoutes(ids, to) {
  const was = new Map();
  for (const id of ids) {
    const r = routeOf(id);
    if (r && folderOf(tree, r) !== to) was.set(id, folderOf(tree, r));
  }
  if (!was.size) return;
  const ends = picking && ids.every((x) => picked.has(x)), i = scr.shown.findIndex((r) => was.has(r.id));
  const done = await putRoutes(new Map([...was.keys()].map((id) => [id, to])));
  if (ends && done.length === was.size) stopPicking();
  redraw();
  flash(to);
  // the focus was on a card that is gone: it goes to the one that takes its place
  if (document.activeElement === document.body) {
    const left = scr.cards.querySelectorAll('.route-card .move');
    if (left.length && i >= 0) giveFocus(left[Math.min(i, left.length - 1)]);
    else focusOn(null);
  }
  if (!done.length) return;
  offerUndo(done.length === 1 ? `« ${routeOf(done[0]).name} » déplacé dans ${quote(to)}` : `${done.length} parcours déplacés dans ${quote(to)}`, () => allPut(new Map(done.map((id) => [id, was.get(id)]))));
}

// ----------------------------------------------------------------- selection --

const pickedRoutes = () => scr.list.filter((r) => picked.has(r.id));

function startPicking() {
  picking = true;
  lastPick = null;
  scr.pick.innerHTML = `
    <b class="fo-n" role="status"></b>
    <button class="btn sm ghost" data-do="all"></button>
    <span class="grow"></span>
    <button class="btn sm" data-do="move">${icon('folderMove', 15)} Déplacer</button>
    <button class="btn sm" data-do="fav">${icon('star', 15)} <span></span></button>
    <button class="btn sm" data-do="relief" title="Relief réel et photos aériennes, en un seul téléchargement">${icon('mountain', 15)} Relief réel</button>
    <button class="btn sm danger" data-do="del">${icon('trash', 15)} Supprimer</button>
    <button class="icon-btn" data-do="end" title="Quitter la sélection (Échap)" aria-label="Quitter la sélection">${icon('x', 16)}</button>`;
  scr.paint();
  const first = scr.cards.querySelector('.fo-check input');
  if (first) giveFocus(first);
}

function stopPicking() {
  picking = false;
  picked.clear();
}

function endPicking() {
  stopPicking();
  scr.paint();
  giveFocus(scr.bar.querySelector('[data-do="pick"]'));
}

function paintPick() {
  scr.pick.hidden = !picking;
  if (!picking) return;
  const list = pickedRoutes(), n = list.length;
  const away = list.filter((r) => !scr.shown.includes(r)).length;
  const $ = (s) => scr.pick.querySelector(s);
  $('.fo-n').innerHTML = n ? `${many(n, 'sélectionné')}${away ? ` <span class="muted small">dont ${away} hors de cette vue</span>` : ''}` : 'Cochez des parcours';
  const all = scr.shown.length > 0 && scr.shown.every((r) => picked.has(r.id));
  $('[data-do="all"]').textContent = all ? 'Tout désélectionner' : `Tout sélectionner (${scr.shown.length})`;
  $('[data-do="all"]').disabled = !scr.shown.length;
  $('[data-do="fav"] span').textContent = n && list.every((r) => r.fav) ? 'Retirer des favoris' : 'Ajouter aux favoris';
  for (const k of ['move', 'fav', 'del', 'relief']) $(`[data-do="${k}"]`).disabled = !n;
}

// the boxes and the bar follow, the cards are not drawn again
function markPicked() {
  for (const el of scr.cards.querySelectorAll('.route-card')) {
    const on = picked.has(el.dataset.id);
    el.classList.toggle('picked', on);
    el.querySelector('.fo-check input').checked = on;
  }
  paintPick();
}

function pickAll() {
  const all = scr.shown.every((r) => picked.has(r.id));
  for (const r of scr.shown) all ? picked.delete(r.id) : picked.add(r.id);
  markPicked();
}

// While selecting, a click anywhere on a card ticks it, Shift takes all the
// cards since the last one; Ctrl + click starts a selection.
function onCardClick(e) {
  const el = e.target.closest('.route-card');
  // (the second click of a double click would open the same dialog twice)
  if (el && !picking && e.detail > 1) return void e.stopPropagation();
  if (!el || (!picking && !e.ctrlKey && !e.metaKey)) return;
  const id = el.dataset.id, box = el.querySelector('.fo-check input');
  const want = e.target === box ? box.checked : !picked.has(id);
  if (e.target !== box) {
    e.preventDefault();
    e.stopPropagation();
  }
  if (!picking) startPicking();
  const ids = scr.shown.map((r) => r.id), a = ids.indexOf(lastPick), b = ids.indexOf(id);
  for (const x of e.shiftKey && a >= 0 ? ids.slice(Math.min(a, b), Math.max(a, b) + 1) : [id]) want ? picked.add(x) : picked.delete(x);
  lastPick = id;
  markPicked();
}

async function favPicked() {
  const list = pickedRoutes(), on = !list.every((r) => r.fav);
  let bad = 0;
  for (const r of list.filter((x) => !!x.fav !== on)) {
    try {
      await api.routes.patchMeta(r.id, { fav: on });
      r.fav = on;
    } catch (e) {
      console.warn('favourite not written', r.id, e);
      bad++;
    }
  }
  redraw();
  if (bad) sorry(bad, 'modifié');
  else say(on ? `${list.length} parcours dans vos favoris` : `${list.length} parcours retiré${list.length > 1 ? 's' : ''} des favoris`, 'ok');
}

async function deletePicked() {
  const list = pickedRoutes(), n = list.length, more = n - 6;
  const names = list.slice(0, more === 1 ? 7 : 6).map((r) => `« ${r.name} »`).join(', ');
  const yes = await askConfirm({
    title: n > 1 ? `Supprimer ${n} parcours ?` : 'Supprimer ce parcours ?',
    lines: [`${names}${more > 1 ? ` et ${more} autres` : ''}.`, 'Cette suppression est définitive. Vos sorties déjà faites dessus restent dans l’Historique.', ...(list.some((r) => group.sharedOf(r).length) ? ['Ceux que vous partagez disparaissent aussi pour les autres, avec leur classement.'] : [])],
    ok: n > 1 ? `Supprimer les ${n} parcours` : 'Supprimer',
    danger: true,
  });
  if (!yes) return;
  for (const r of list) await api.routes.remove(r.id);
  void group.unshare(list.flatMap(group.sharedOf));
  await reload();
  // (a file held by another program stays: the list, read again, knows)
  const left = onScreen() ? list.filter((r) => routeOf(r.id)).length : 0, gone = n - left;
  if (gone) say(`${gone} parcours supprimé${gone > 1 ? 's' : ''}`, 'ok');
  if (left) sorry(left, 'supprimé');
  if (onScreen()) focusOn(null);
}

// The list read again, at the same place on the screen.
async function reload() {
  if (!onScreen()) return; // (another screen was opened during an import)
  const y = scr.root.scrollTop;
  await scr.reload();
  scr.root.scrollTop = y;
}

// ------------------------------------------------------------- drag and drop --

function onDragStart(e) {
  const from = e.target.nodeType === 1 ? e.target : e.target.parentElement;
  const t = from.closest('.fo-tile'), c = !t && from.closest('.route-card');
  if (!t && !c) return;
  const ids = c && (picking && picked.has(c.dataset.id) ? [...picked] : [c.dataset.id]);
  hideProfileHover();
  // a small label below the mouse: the whole card would hide the folders, and
  // the name of the one it is over must be seen
  const label = document.createElement('div');
  label.className = 'fo-chip';
  label.innerHTML = `<b>${icon(t ? 'folder' : 'map', 16)}<span>${esc(t ? tree.label(t.dataset.folder) : ids.length > 1 ? `${ids.length} parcours` : routeOf(ids[0]).name)}</span></b>`;
  document.body.append(label);
  setTimeout(() => label.remove());
  e.dataTransfer.clearData(); // (a picture of the card would come as a file)
  e.dataTransfer.setData('application/x-cyclosim', 'move'); // not text: the search field would take it
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setDragImage(label, 0, 0);
  beginDrag(t ? { folder: t.dataset.folder } : { ids });
}

function beginDrag(what) {
  drag = what;
  // (a change of the page inside dragstart itself would cancel the drag)
  setTimeout(() => {
    if (drag !== what || !onScreen()) return;
    showShelf();
    markTargets();
    if (what.folder && tileOf(what.folder)) tileOf(what.folder).classList.add('dragged');
    if (what.ids) scr.cards.querySelectorAll('.route-card').forEach((el) => el.classList.toggle('dragged', what.ids.includes(el.dataset.id)));
  });
}

function endDrag() {
  if (!drag) return;
  drag = null;
  over(null);
  if (scr.shelf) scr.shelf.remove();
  scr.shelf = null;
  scr.root.querySelectorAll('.dragged, .can, .cant').forEach((el) => el.classList.remove('dragged', 'can', 'cant'));
  if (scr.wide) {
    scr.wide = false;
    paintBar();
  }
}

function markTargets() {
  for (const el of scr.root.querySelectorAll('[data-drop]')) {
    const yes = canDrop(el.dataset.drop || null);
    el.classList.toggle('can', yes);
    el.classList.toggle('cant', !yes);
  }
}

// (a name already taken or a tree too deep: the drop is allowed, to say why)
function canDrop(id) {
  if (drag.files) return true;
  if (drag.ids) return drag.ids.some((x) => routeOf(x) && folderOf(tree, routeOf(x)) !== id);
  const p = tree.moveProblem(drag.folder, id);
  return !p || p.kind === 'name' || p.kind === 'deep';
}

// Far down in the list, or while a search or a filter is on, the folders are
// out of sight: the same ones, in a panel at the top of the window.
function showShelf() {
  const top = scr.root.getBoundingClientRect().top;
  const seen = drag.files ? scr.drop : scr.tiles.hidden ? scr.bar : scr.tiles;
  const all = drag.files || tree.children(at).every((f) => tileOf(f.id));
  if (all && seen.getBoundingClientRect().bottom > top + 36) return;
  const ids = [...(drag.files ? [at] : [null, ...tree.path(at).map((f) => f.id)]), ...tree.children(at).map((f) => f.id)].filter(canDrop);
  if (!ids.length) return;
  const el = document.createElement('div');
  el.className = 'fo-shelf';
  const r = scr.cards.getBoundingClientRect();
  el.style.cssText = `left:${r.left}px;width:${r.width}px;top:${top + 10}px`;
  el.innerHTML = `<span class="muted small">${drag.files ? 'Importer dans' : 'Déplacer dans'}</span>${ids
    .map((id) => `<span class="fo-spot" data-drop="${esc(id ?? '')}" title="${esc(tree.pathText(id))}">${icon(id === null ? 'map' : 'folder', 16)}<span>${esc(tree.label(id))}</span></span>`)
    .join('')}`;
  scr.root.append(el);
  scr.shelf = el;
}

function over(el) {
  if (el === overEl) return;
  if (overEl) overEl.classList.remove('over');
  overEl = el;
  if (el) el.classList.add('over');
}

// Where a drop would go: { id, el }, null when it cannot be done there.
function spotOf(e) {
  const el = e.target.closest ? e.target.closest('[data-drop]') : null;
  if (drag && !drag.files) return el && canDrop(el.dataset.drop || null) ? { id: el.dataset.drop || null, el } : null;
  if (!hasFiles(e.dataTransfer)) return null;
  // files: on a folder, or anywhere else for the open one
  return el ? { id: el.dataset.drop || null, el } : { id: at, el: scr.drop };
}

function onDragOver(e) {
  if (!drag && hasFiles(e.dataTransfer)) beginDrag({ files: true });
  // "…" gives way to the whole path, to drop on any of its folders
  if (drag && !scr.wide && e.target.closest && e.target.closest('[data-spread]')) {
    scr.wide = true;
    paintBar();
    markTargets();
    return;
  }
  const spot = spotOf(e);
  over(spot && spot.el);
  if (!spot) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = drag && !drag.files ? 'move' : 'copy';
}

async function onDrop(e) {
  const spot = spotOf(e), what = drag;
  endDrag();
  if (!spot) return;
  e.preventDefault();
  if (what && what.folder) return void moveFolder(what.folder, spot.id);
  if (what && what.ids) return void moveRoutes(what.ids, spot.id);
  const slow = setTimeout(() => say('Recherche des fichiers GPX…', 'info', 5000), 700);
  const files = await readDrop(e.dataTransfer);
  clearTimeout(slow);
  if (!files.length) return void say('Aucun fichier .gpx ou .tcx dans ce que vous avez déposé.', 'warn');
  if (files.length >= MAX_FILES) say(`Seuls les ${MAX_FILES} premiers fichiers sont importés.`, 'warn', 8000);
  if (!(await scr.importFiles(importOrder(files), folderFor(spot.id)))) return;
  await reload();
  flash(spot.id);
}

// The folder of each file of an import: the one it is dropped on, then the
// directories it comes from, made when its first track is there.
function folderFor(base) {
  const stands = new Map();
  return async (f) => {
    if (!f.dirs || !f.dirs.length) return base;
    const r = tree.ensure(base, f.dirs, () => newId('fd'), stands);
    if (r.made && !(await saveTree(r.tree))) return base;
    return r.id;
  };
}
