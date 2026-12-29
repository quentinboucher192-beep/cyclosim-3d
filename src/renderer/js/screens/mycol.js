// The rider's own climbs, made on « Carte GPX »: kept with the settings, shown in
// « Cols » among the climbs of the application, and changed from there or from the map.
import * as group from '../cloud/group.js';
import { api } from '../api.js';
import { state } from '../state.js';
import { newId } from '../workout/workout.js';
import { miniProfile, Route, routeMeta } from '../route/route.js';
import { catName, catOf, colOf, nameOf, setMine } from '../route/cols.js';
import { climbEntry, climbFacts } from '../route/mycols.js';
import { lookBack } from '../stats/colrides.js';
import { confirmDialog, esc, modal, toast } from '../ui/dom.js';
import { fmtKm, fmtNum } from '../ui/format.js';

const list = () => state.settings.myCols || [];
async function put(mine) {
  state.settings.myCols = mine;
  setMine(mine);
  await state.save();
}
// its route in the library, when it is there
const inLibrary = async (id) => (await api.routes.list()).find((r) => r.classic === id);

// « Nom » and « depuis »: -> { name, from } or null
function ask({ title, name = '', from = '', facts = '', later = null }) {
  return new Promise((resolve) => {
    const m = modal({
      title, onClose: (v) => resolve(v || null),
      content: `${facts}<label class="mc-line">Nom du col<input class="input" id="mcName" maxlength="70" value="${esc(name)}" placeholder="Col de…"></label>
        <label class="mc-line">Depuis<input class="input" id="mcFrom" maxlength="50" value="${esc(from)}" placeholder="la ville ou le village du pied"></label>
        <div class="row end gap" style="margin-top:16px"><button class="btn ghost" id="mcNo">Annuler</button><button class="btn primary" id="mcYes">Enregistrer</button></div>`,
    });
    const $ = (s) => m.body.querySelector(s), n = $('#mcName'), f = $('#mcFrom'), look = () => void ($('#mcYes').disabled = !n.value.trim());
    const go = () => {
      if (n.value.trim()) m.close({ name: n.value.trim(), from: f.value.trim().replace(/^depuis\s+/i, '') });
    };
    n.focus();
    n.select();
    look();
    n.oninput = look;
    n.onkeydown = f.onkeydown = (e) => {
      if (e.key === 'Enter') go();
    };
    $('#mcYes').onclick = go;
    $('#mcNo').onclick = () => m.close(null);
    // (the names of the communes arrive after the window: never over what is being typed)
    if (later) later.then((got) => {
      if (!m.body.isConnected || !got) return;
      if (got.from && !f.value) f.value = got.from;
      if (got.name && !n.value) {
        n.value = got.name;
        if (document.activeElement === n) n.select();
        look();
      }
    }).catch(() => {});
  });
}

/** points: from the foot to the top; old: the climb that is changed. -> its id, or null */
export async function keepCol(points, old = null) {
  const route = new Route({ points }), f = climbFacts(route), cat = catOf(f.score);
  let name = old, later = null;
  if (!old) {
    const ends = [points[0], points[points.length - 1]].map((p) => [p[0], p[1]]);
    later = api.towns.at(ends).then(([a, b]) => ({ from: a ? a[0] : '', name: b ? `Montée de ${b[0]}`.replace(/ de (?=[AEIOUYÉÈÊÎÔ])/, ' d’').replace(/ de Les /, ' des ').replace(/ de Le /, ' du ') : '' }));
    name = await ask({
      title: 'Votre col', later,
      facts: `<div class="stats-row mc-facts"><span class="badge cat c${cat}">${catName(cat)}</span><span>${fmtKm(route.length, 1)}</span><span>${fmtNum(route.stats.ascent)} m D+</span><span>${fmtNum(f.avg, 1)} % de moyenne</span><span>max ${fmtNum(route.stats.maxGrade, 1)} %</span><span>${fmtNum(f.score)} points</span></div>`,
    });
    if (!name) return null;
  }
  const raw = old && list().find((c) => c.id === old.id), id = old ? old.id : newId('mc');
  const entry = climbEntry({ id, name: old ? raw.name : name.name, from: old ? raw.from : name.from, route, points });
  await put(old ? list().map((c) => (c.id === id ? entry : c)) : [...list(), entry]);
  // (in the library it is a route like the others: its line follows)
  const had = old && (await inLibrary(id));
  if (had) {
    const pts = colOf(id).points(), r = new Route({ id: had.id, name: had.name, points: pts }), keep = { createdAt: had.createdAt, source: 'classic', classic: id, ...(had.folder ? { folder: had.folder } : {}), ...(had.fav ? { fav: true } : {}) };
    await api.routes.remove(had.id);
    await api.routes.save({ id: had.id, name: had.name, createdAt: had.createdAt, source: 'classic', classic: id, points: pts }, { ...routeMeta(r), prof: miniProfile(r), ...keep });
  }
  // the rides already made, while the climb is on the screen
  lookBack(id).then((n) => n && toast(`« ${entry.name} » : déjà gravi dans ${n > 1 ? `${n} sorties` : 'une sortie'}.`, 'ok', 9000)).catch((e) => console.warn('climbs', e));
  return id;
}

/** -> true when its name changed */
export async function renameCol(id) {
  const c = list().find((x) => x.id === id), got = c && (await ask({ title: 'Renommer le col', name: c.name, from: c.from }));
  if (!got || (got.name === c.name && got.from === c.from)) return false;
  await put(list().map((x) => (x.id === id ? { ...x, ...got } : x)));
  const had = await inLibrary(id);
  if (had) {
    const doc = await api.routes.get(had.id), name = nameOf(colOf(id));
    await api.routes.save({ ...doc, name }, { ...had, name });
  }
  return true;
}

export async function deleteCol(id) {
  const c = colOf(id);
  if (!c || !(await confirmDialog(`Supprimer votre col « ${nameOf(c)} » ? Vos sorties déjà faites dessus restent dans l’Historique.`, { ok: 'Supprimer', danger: true }))) return false;
  const had = await inLibrary(id);
  if (had) await api.routes.remove(had.id);
  if (had) void group.unshare(group.sharedOf(had));
  await put(list().filter((x) => x.id !== id));
  return true;
}
