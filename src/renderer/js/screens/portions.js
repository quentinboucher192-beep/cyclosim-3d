// "Portions du parcours", in the details sheet of a route: its profile with the
// portions drawn on it, and one list to rename, move, cut, merge, delete and add
// them, with the choice of the banner shown when they are ridden.
import { api } from '../api.js';
import { confirmDialog, esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum } from '../ui/format.js';
import { drawPortions, drawProfile, fitCanvas, gradeColor, portionRows } from '../ui/charts.js';
import { attachProfileHover, hideProfileHover } from '../ui/profilehover.js';
import { RidePath } from '../route/ridepath.js';
import { addPortion, backToAuto, editPortion, mergePortions, portionsOf, removePortions, setBanner, splitPortion, withBetween } from '../route/portions.js';
import { catLabel } from '../route/sections.js';
import { openPortionEditor, openPortionSplit, switchHtml } from './portionedit.js';

// One write after the other. The route is read again each time: what was written
// since the sheet was opened (a new name, a folder, the relief) is kept.
let queue = Promise.resolve();
function store(id, value) {
  const job = queue.then(async () => {
    const [doc, metas] = [await api.routes.get(id), await api.routes.list()];
    const meta = metas.find((m) => m.id === id);
    if (!doc || !meta) throw new Error('Parcours introuvable');
    if (value) doc.portions = value;
    else delete doc.portions;
    await api.routes.save(doc, meta);
  });
  queue = job.catch(() => {});
  return job;
}

let dropUndo = null; // only the last change can be undone
let mounted = null; // the list on the screen: { id, show }

const km = (m) => fmtNum(m / 1000, m < 9995 ? 2 : 1);
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

/**
 * @param {HTMLElement} box
 * @param {{ route, doc, id: string, onSegment: (q) => void, onLoop: (q) => void }} opts
 *   doc: the document of the sheet, kept in step with what is saved
 * @returns {{ prof, canvas, hover: (e) => void, destroy: () => void }} (the profile: the large view follows it)
 */
export function mountPortions(box, { route, doc, id, onSegment, onLoop }) {
  const prof = new RidePath(route, {}).profile(900);
  let state = portionsOf(route, doc);
  let on = null, over = null; // id of the selected portion, of the one under the mouse
  const ticked = new Set();
  box.classList.add('pt');
  box.innerHTML = `
    <div class="pt-head"><h4>${icon('flag', 16)} Portions du parcours <span class="pt-n"></span></h4><span class="pt-state"></span></div>
    <div class="pt-stage"><canvas class="rd-prof"></canvas></div>
    <div class="pt-bar"></div>
    <div class="pt-list"></div>`;
  const $ = (s) => box.querySelector(s);
  const canvas = $('.rd-prof');
  const byId = (pid) => state.list.find((q) => q.id === pid);

  // ---- the profile ----
  const FOOT = 21; // px of one row of the ribbon
  const foot = () => (state.list.length ? portionRows(state.list).count * FOOT : 0);
  function draw() {
    if (!canvas.isConnected) return;
    canvas.style.height = `${160 + foot()}px`;
    const { w, h, dpr } = fitCanvas(canvas), f = foot() * dpr, ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    drawProfile(ctx, 0, 0, w, h - f, prof, null, { labels: route.hasElevation, labelSize: 12 * dpr, background: '#0e1526', sections: state.list });
    // the selected portion stands out, the rest steps back
    const q = byId(on), X = (d) => (d / prof.length) * w;
    if (q) {
      ctx.fillStyle = 'rgba(11,16,32,0.62)';
      ctx.fillRect(0, 0, X(q.start), h - f);
      ctx.fillRect(X(q.end), 0, w - X(q.end), h - f);
      ctx.strokeStyle = '#ff6a2b';
      ctx.lineWidth = 2 * dpr;
      ctx.strokeRect(X(q.start), dpr, Math.max(2, X(q.end) - X(q.start)), h - f - 2 * dpr);
    }
    const p = byId(over);
    if (p && p !== q) {
      ctx.fillStyle = 'rgba(255,255,255,0.13)';
      ctx.fillRect(X(p.start), 0, X(p.end) - X(p.start), h - f);
    }
    if (f) drawPortions(ctx, 0, h - f, w, f, state.list, prof.length, { dpr, background: '#0b1020', numbers: true, on: q ? on : null, over });
  }
  // the portion under the mouse: its own row in the ribbon, else the last one
  // that begins before that point
  const under = (e) => {
    const r = canvas.getBoundingClientRect(), d = ((e.clientX - r.left) / r.width) * prof.length;
    const y = e.clientY - r.top - (r.height - foot()), { row } = portionRows(state.list);
    const here = state.list.filter((q, i) => d >= q.start && d < q.end && (y < 0 || row[i] === Math.floor(y / FOOT)));
    return here.length ? here[here.length - 1].id : null;
  };
  const hover = (pid) => {
    if (pid === over) return;
    over = pid;
    box.querySelectorAll('tr[data-id]').forEach((tr) => tr.classList.toggle('over', tr.dataset.id === over));
    draw();
  };
  const readOut = attachProfileHover(canvas, () => ({ prof, sections: state.list }));
  canvas.addEventListener('mousemove', (e) => {
    const pid = under(e);
    canvas.style.cursor = pid ? 'pointer' : 'crosshair';
    hover(pid);
  });
  canvas.addEventListener('mouseleave', () => hover(null));
  canvas.onclick = (e) => select(under(e), true);

  // ---- the list ----
  function select(pid, scroll = false) {
    on = pid === on ? null : pid;
    render();
    const tr = on && box.querySelector(`tr[data-id="${CSS.escape(on)}"]`);
    if (tr && scroll) tr.scrollIntoView({ block: 'center' });
  }

  const slope = (q) => (q.avg == null ? '<td class="num">–</td><td class="num">–</td>' : `<td class="num"><i class="swatch" style="background:${gradeColor(q.avg)}"></i>${fmtNum(q.avg, 1)} %</td><td class="num">${fmtNum(q.max, 1)} %</td>`);
  const act = (a, pic, label, extra = '') => `<button type="button" class="btn sm" data-act="${a}"${extra}>${icon(pic, 13)} ${label}</button>`;
  const small = (a, pic, label, extra = '') => `<button type="button" class="icon-btn" data-act="${a}"${extra} title="${label}" aria-label="${label}">${icon(pic, 16)}</button>`;
  function rowHtml(q, climb) {
    const open = q.id === on, last = q.i === state.list.length - 1;
    // (the climbs are numbered apart for the tests that ride one of them)
    const seg = climb == null ? '' : ` data-seg-climb="${climb}"`, loop = climb == null ? '' : ` data-ride-climb="${climb}"`;
    return `<tr data-id="${esc(q.id)}" class="${open ? 'on' : ''}">
      <td class="pt-tick"><input type="checkbox" data-tick ${ticked.has(q.id) ? 'checked' : ''} aria-label="Cocher la portion ${q.i + 1}"></td>
      <td class="pt-no"><button type="button" class="sec-k k-${q.kind}" data-act="select" aria-expanded="${open}">${q.i + 1}</button></td>
      <td class="pt-name"><div><b title="${esc(q.name)}">${esc(q.name)}</b>${q.cat ? `<span class="badge">${catLabel(q.cat)}</span>` : ''}</div></td>
      <td class="num">${fmtNum(q.start / 1000, 2)}</td><td class="num">${km(q.length)} km</td>
      <td class="num">${q.gain == null ? '–' : `${fmtNum(q.gain)} / ${fmtNum(q.loss)} m`}</td>${slope(q)}
      <td class="pt-ban">${switchHtml(q.banner, 'data-act="banner"', q.banner ? 'Bannière affichée au franchissement' : 'Pas de bannière')}</td>
      <td class="pt-acts">${small('edit', 'edit', 'Modifier')}${small('segment', 'flag', 'Créer un segment', open ? '' : seg)}${small('loop', 'repeat', 'Rouler en boucle', open ? '' : loop)}${small('remove', 'trash', 'Supprimer')}</td></tr>
      ${open ? `<tr class="pt-more" data-id="${esc(q.id)}"><td></td><td></td><td colspan="8"><div class="row gap wrap">
        ${act('edit', 'edit', 'Modifier')}${act('split', 'cut', 'Couper en deux', q.length < 200 ? ' disabled' : '')}${act('merge', 'merge', 'Fusionner avec la suivante', last ? ' disabled' : '')}
        ${act('segment', 'flag', 'Créer un segment', seg)}${act('loop', 'repeat', 'Rouler en boucle', loop)}${act('remove', 'trash', 'Supprimer')}</div></td></tr>` : ''}`;
  }

  // Where the keyboard is, to put it back once the list is drawn again: on the
  // same button, else (a portion is gone) on the one of the row that took its place.
  const rows = () => [...box.querySelectorAll('tbody tr:not(.pt-more)')];
  function focused() {
    const f = document.activeElement, tr = f && f.closest('tr[data-id]');
    if (!f || f === canvas || !box.contains(f)) return () => null;
    const own = f.dataset.act ? `[data-act="${f.dataset.act}"]` : f.matches('[data-tick]') ? '[data-tick]' : '[data-tick-all]';
    const row = tr ? `tr[data-id="${CSS.escape(tr.dataset.id)}"]${tr.matches('.pt-more') ? '.pt-more' : ''} ` : '';
    const at = tr ? rows().findIndex((r) => r.dataset.id === tr.dataset.id) : 0;
    return () => {
      const near = rows()[Math.min(at, state.list.length - 1)];
      return box.querySelector(`${row}${own}`) || (near && (near.querySelector(own) || near.querySelector('.sec-k'))) || box.querySelector('[data-act="add"]');
    };
  }

  function render() {
    const { mine, list } = state, n = list.length, keep = focused();
    for (const pid of ticked) if (!byId(pid)) ticked.delete(pid);
    if (!byId(on)) on = null;
    if (!byId(over)) over = null;
    const all = n && list.every((q) => q.banner), some = list.some((q) => q.banner), k = ticked.size;
    $('.pt-n').textContent = n || '';
    $('.pt-state').innerHTML = mine
      ? `<span class="badge">Votre découpage</span><button type="button" class="lnk" data-act="auto">${icon('undo', 13)} Revenir au découpage automatique</button>`
      : `<span class="badge dim">Découpage automatique</span>`;
    $('.pt-bar').innerHTML = !n ? '' : k
      ? `<b>${plural(k, 'portion cochée', 'portions cochées')}</b>${act('removeTicked', 'trash', 'Supprimer')}${k > 1 ? act('mergeTicked', 'merge', 'Fusionner') : ''}
         ${act('bannerOn', 'check', 'Avec bannière')}${act('bannerOff', 'x', 'Sans bannière')}<button type="button" class="lnk" data-act="untick">Décocher</button>`
      : `${act('add', 'plus', 'Ajouter une portion')}<button type="button" class="lnk" data-act="removeAll">${icon('trash', 13)} Tout supprimer</button>
         <label class="pt-all" title="Affiche en grand le nom, la pente et la longueur quand vous franchissez le début d’une portion">Bannière pour toutes les portions ${switchHtml(all ? true : some ? 'mixed' : false, 'data-act="bannerAll"')}</label>`;
    let climbs = 0;
    $('.pt-list').innerHTML = n
      ? `<table class="rec-table sec-table pt-table"><thead><tr><th class="pt-tick"><input type="checkbox" data-tick-all ${k && k === n ? 'checked' : ''} aria-label="Tout cocher"></th><th></th><th>Portion</th>
          <th class="num">Départ (km)</th><th class="num">Longueur</th><th class="num">D+ / D−</th><th class="num">Pente moy.</th><th class="num">Pente max</th><th class="pt-ban">Bannière</th><th></th></tr></thead>
          <tbody>${list.map((q) => rowHtml(q, q.kind === 'climb' ? climbs++ : null)).join('')}</tbody></table>
         <p class="muted small">Pendant la sortie, un bandeau discret indique la portion en cours et la distance jusqu’à la suivante. Avec la bannière, elle est annoncée en grand au milieu de l’écran quand vous en franchissez le début.${!mine && !(doc.places && doc.places.list) && doc.source !== 'classic' ? ' Les noms des lieux (villages, cols) arrivent avec le relief réel, en France.' : ''}</p>`
      : `<div class="pt-empty">${icon('flag', 26)}<div><b>${mine ? 'Aucune portion' : 'Pas de découpage pour ce parcours'}</b>
          <p class="muted small">${mine ? 'Rien n’est annoncé pendant la sortie sur ce parcours. Marquez vos propres portions, ou revenez au découpage automatique.' : 'Sans altitude, les montées ne peuvent pas être trouvées. Téléchargez le relief réel, ou marquez vos portions à la main.'}</p></div>${act('add', 'plus', 'Ajouter une portion')}</div>`;
    const box3 = $('[data-tick-all]');
    if (box3) box3.indeterminate = k > 0 && k < n;
    const again = keep();
    if (again) again.focus({ preventScroll: true });
    draw();
  }

  // ---- changes: at once, with a way back ----
  function show(value) {
    if (value) doc.portions = value;
    else delete doc.portions;
    state = portionsOf(route, doc);
    if (box.isConnected) render();
  }
  function change(value, message) {
    const before = doc.portions, first = !state.mine && value.mine;
    show(value);
    store(id, value).catch((e) => toast('Les portions n’ont pas pu être enregistrées : ' + (e.message || e), 'error', 8000));
    if (dropUndo) dropUndo();
    dropUndo = null;
    undo = () => {
      undo = null;
      if (dropUndo) dropUndo();
      show(before);
      // (the sheet may have been closed and opened again since)
      if (mounted && mounted.id === id && mounted.show !== show) mounted.show(before);
      store(id, before).catch((e) => toast('Le retour en arrière n’a pas pu être enregistré : ' + (e.message || e), 'error', 8000));
    };
    if (message) dropUndo = toast(first ? `${message}. Le découpage est maintenant le vôtre : il ne change plus tout seul.` : message, 'ok', 9000, { label: 'Annuler', run: undo });
  }
  // Ctrl+Z, for those who do not go to the button: the last change, as long as
  // this list is the one on top (in a field, the key belongs to the text)
  let undo = null;
  const onKey = (e) => {
    if (!/^z$/i.test(e.key) || !(e.ctrlKey || e.metaKey) || e.shiftKey || !undo) return;
    if (e.target.matches('input:not([type=checkbox]), textarea') || ![...document.querySelectorAll('.modal-back')].pop()?.contains(box)) return;
    e.preventDefault();
    undo();
    toast('Dernier changement annulé', 'info', 2500);
  };

  const actions = {
    select: (q) => select(q.id),
    edit: (q) => openPortionEditor({ route, doc, list: state.list, portion: q, onSave: (v) => change(editPortion(route, doc, q.id, v), 'Portion modifiée') }),
    split: (q) => openPortionSplit({ route, portion: q, onSave: (at, names) => change(splitPortion(route, doc, q.id, at, names), 'Portion coupée en deux') }),
    merge: (q) => {
      const next = state.list[q.i + 1];
      if (next) change(mergePortions(route, doc, [q.id, next.id]), `Portions ${q.i + 1} et ${q.i + 2} fusionnées`);
    },
    segment: (q) => onSegment(q),
    loop: (q) => onLoop(q),
    remove: (q) => change(removePortions(route, doc, [q.id]), `« ${q.name} » supprimée`),
    banner: (q) => change(setBanner(route, doc, [q.id], !q.banner)),
    add: () => openPortionEditor({ route, doc, list: state.list, onSave: (v) => {
      const known = new Set(state.list.map((q) => q.id));
      change(addPortion(route, doc, v), 'Portion ajoutée');
      on = null;
      select(state.list.find((q) => !known.has(q.id)).id, true);
    } }),
    removeAll: () => change(removePortions(route, doc, state.list.map((q) => q.id)), 'Toutes les portions sont supprimées'),
    removeTicked: () => change(removePortions(route, doc, [...ticked]), plural(ticked.size, 'portion supprimée', 'portions supprimées')),
    mergeTicked: () => {
      const all = withBetween(state.list, ticked); // (those in between go with them)
      change(mergePortions(route, doc, [...ticked]), all.length === 2 ? `Portions ${all[0].i + 1} et ${all[1].i + 1} fusionnées` : `Portions ${all[0].i + 1} à ${all[all.length - 1].i + 1} fusionnées en une seule`);
    },
    bannerOn: () => change(setBanner(route, doc, [...ticked], true), `Bannière activée pour ${plural(ticked.size, 'portion', 'portions')}`),
    bannerOff: () => change(setBanner(route, doc, [...ticked], false), `Bannière coupée pour ${plural(ticked.size, 'portion', 'portions')}`),
    bannerAll: () => {
      const to = !state.list.every((q) => q.banner);
      change(setBanner(route, doc, null, to), to ? 'Bannière activée pour toutes les portions' : 'Bannière coupée pour toutes les portions');
    },
    untick: () => {
      ticked.clear();
      render();
    },
    auto: async () => {
      const from = document.activeElement;
      const sure = await confirmDialog('Revenir au découpage automatique ? Vos portions sont remplacées par celles que calcule l’application.', { ok: 'Revenir au découpage automatique' });
      if (from && from.isConnected) from.focus({ preventScroll: true });
      if (sure) change(backToAuto(route, doc), 'Découpage automatique rétabli');
    },
  };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'), tr = e.target.closest('tr[data-id]');
    if (b) {
      if (!b.disabled) actions[b.dataset.act](tr && byId(tr.dataset.id));
    } else if (tr && !tr.classList.contains('pt-more') && !e.target.closest('input, .pt-tick')) select(tr.dataset.id);
  });
  box.addEventListener('change', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (e.target.matches('[data-tick]')) ticked[e.target.checked ? 'add' : 'delete'](tr.dataset.id);
    else if (e.target.matches('[data-tick-all]')) state.list.forEach((q) => ticked[e.target.checked ? 'add' : 'delete'](q.id));
    else return;
    render();
  });
  box.addEventListener('mouseover', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (e.target !== canvas) hover(tr ? tr.dataset.id : null);
  });
  $('.pt-list').addEventListener('mouseleave', () => hover(null));

  const onResize = () => draw();
  window.addEventListener('resize', onResize);
  document.addEventListener('keydown', onKey);
  render();
  mounted = { id, show };
  return {
    prof, canvas, hover: readOut,
    destroy() {
      if (mounted && mounted.show === show) mounted = null;
      window.removeEventListener('resize', onResize);
      document.removeEventListener('keydown', onKey);
      hideProfileHover();
    },
  };
}
