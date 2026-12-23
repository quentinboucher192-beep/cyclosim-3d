// Two dialogs of the list of portions: one portion (name, limits, banner), and
// the point where a portion is cut in two.
import { esc, modal } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum } from '../ui/format.js';
import { drawPortions, drawProfile, fitCanvas, gradeColor } from '../ui/charts.js';
import { attachProfileHover, hideProfileHover } from '../ui/profilehover.js';
import { closeupHtml, closeupProfile, distanceAt, drawHandle, overviewHtml, rangeEditor } from '../ui/rangeedit.js';
import { PORTION_MIN, PORTION_NAME_MAX, breakPoint, factsOf, followed, halfNames, proposedName, touches } from '../route/portions.js';
import { KIND_LABEL, catLabel } from '../route/sections.js';

export const switchHtml = (on, attrs = '', title = '') => `<button type="button" class="tgl" role="switch" aria-checked="${on}" ${attrs} title="${esc(title)}"><i></i></button>`;

// A dialog that gives the keyboard back to the button that opened it.
function dialog(opts) {
  const from = document.activeElement;
  return modal({
    ...opts,
    wide: true,
    onClose: () => {
      opts.onClose();
      if (from && from.isConnected) from.focus({ preventScroll: true });
    },
  });
}

const what = (f) => `${KIND_LABEL[f.kind]}${f.cat ? ` · ${catLabel(f.cat)}` : ''}`;
const slope = (f) => `<i class="swatch" style="background:${gradeColor(f.avg)}"></i>${fmtNum(f.avg, 1)} %`;

// Where a new portion is proposed: the longest stretch without any, or the
// middle of the road.
function freeStretch(list, length) {
  let best = [length * 0.45, length * 0.55], most = PORTION_MIN * 1.5, at = 0;
  for (const q of [...list, { start: length, end: length }]) {
    if (q.start - at > most) (most = q.start - at), (best = [at, q.start]);
    at = Math.max(at, q.end);
  }
  return best;
}

/**
 * @param {{ route, doc, list: object[], portion?: object,
 *   onSave: (v: { start, end, name, typed, banner, follow }) => void }} opts
 *   list: the portions of the route; portion: the one to change, or a new one
 */
export async function openPortionEditor({ route, doc, list, portion = null, onSave }) {
  const others = list.filter((q) => q !== portion);
  const glued = !!portion && touches(list, portion);
  let typed = !!portion && portion.typed, banner = portion ? portion.banner : true;
  const m = dialog({
    title: portion ? `Modifier la portion ${portion.i + 1}` : 'Ajouter une portion',
    onClose: () => range.destroy(),
    content: `
    <div class="setup sg-edit pt-edit">
      <div class="sg-edit-head">
        <label class="inline-label">Nom de la portion<input class="input" id="ptName" maxlength="${PORTION_NAME_MAX}"></label>
        <label class="pt-field"><span><b>Bannière au franchissement</b><small>Elle s’affiche en grand au milieu de l’écran quand vous y entrez.</small></span>${switchHtml(banner, 'id="ptBanner"')}</label>
      </div>
      <h4>${icon('map', 16)} Le parcours entier</h4>
      ${overviewHtml}
      <div class="muted small">Faites glisser la souris sur le profil, du début à la fin de la portion, ou réglez ses limites ci-dessous.</div>
      <h4>${icon('target', 16)} La portion</h4>
      ${closeupHtml}
      ${glued ? '<label class="check" style="margin-top:12px"><input type="checkbox" id="ptFollow" checked> Garder les portions voisines collées : elles s’allongent ou raccourcissent avec celle-ci</label>' : ''}
      <div class="row end gap pt-foot">
        <button class="btn ghost" id="ptCancel">Annuler</button>
        <button class="btn primary" id="ptSave">${icon('check', 16)} ${portion ? 'Enregistrer' : 'Ajouter la portion'}</button>
      </div>
    </div>`,
  });
  const $ = (s) => m.body.querySelector(s), nameEl = $('#ptName');
  const follow = () => glued && $('#ptFollow').checked;
  const range = rangeEditor(m.body, {
    min: PORTION_MIN,
    slides: true,
    facts: (start, end) => {
      const f = factsOf(route, start, end), box = (label, html) => `<span><label>${label}</label><b>${html}</b></span>`;
      if (f.avg == null) return box('Longueur', fmtKm(f.length, 2));
      return box('Type', what(f)) + box('Longueur', fmtKm(f.length, 2)) + box('D+ / D−', `${fmtNum(f.gain)} / ${fmtNum(f.loss)} m`)
        + box('Pente moyenne', slope(f)) + box('Pente max', `${fmtNum(f.max, 1)} %`) + box('Altitude', `${fmtNum(f.e0)} → ${fmtNum(f.e1)} m`);
    },
    // the list as it will be, under the profile of the whole road
    bands: () => {
      const { start, end } = range, now = { id: 'now', name: nameEl.value, start, end, kind: factsOf(route, start, end).kind };
      const rest = follow() ? others.map((q) => ({ ...q, ...followed(q, portion, now) })) : others;
      return { list: [...rest, now].sort((a, b) => a.start - b.start), on: 'now' };
    },
    snaps: () => others.flatMap((q) => [q.start, q.end]).concat(0, route.length),
    onChange: () => {
      if (typed) return;
      const same = portion && Math.abs(range.start - portion.start) < 1 && Math.abs(range.end - portion.end) < 1;
      nameEl.value = same ? portion.name : proposedName(route, doc, range.start, range.end, others);
    },
  });
  if (portion) nameEl.value = portion.name;
  nameEl.oninput = () => (typed = nameEl.value.trim() !== '');
  if (glued) $('#ptFollow').onchange = () => range.redraw();
  $('#ptBanner').onclick = (e) => {
    e.preventDefault();
    banner = !banner;
    $('#ptBanner').setAttribute('aria-checked', banner);
  };
  $('#ptCancel').onclick = () => m.close();
  const save = () => {
    const name = nameEl.value.trim() || proposedName(route, doc, range.start, range.end, others);
    const v = { start: range.start, end: range.end, name, typed, banner, follow: follow() };
    m.close();
    onSave(v);
  };
  $('#ptSave').onclick = save;
  nameEl.onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); // (else the key also presses the button that gets the keyboard back)
    save();
  };
  await new Promise((ok) => requestAnimationFrame(ok));
  range.load(route);
  range.set(...(portion ? [portion.start, portion.end] : freeStretch(list, route.length)));
  if (portion) nameEl.focus();
  else nameEl.select();
}

/**
 * @param {{ route, portion, onSave: (at: number, names: string[]) => void }} opts
 */
export async function openPortionSplit({ route, portion, onSave }) {
  const { start, end } = portion, names = halfNames(portion.name);
  let at = breakPoint(route, start, end);
  const half = (i) => `<div class="pt-half"><label class="inline-label">${i ? 'Seconde' : 'Première'} partie<input class="input" id="ptHalf${i}" maxlength="${PORTION_NAME_MAX}" value="${esc(names[i])}"></label><div class="muted small" id="ptFacts${i}"></div></div>`;
  const m = dialog({
    title: `Couper la portion ${portion.i + 1} en deux`,
    onClose: () => {
      window.removeEventListener('resize', redraw);
      hideProfileHover();
    },
    content: `
    <div class="setup sg-edit">
      <div class="muted small">Tirez le trait orange jusqu’à l’endroit de la coupure. L’application propose celui où la pente change le plus.</div>
      <canvas class="setup-prof pt-cut" id="ptCut"></canvas>
      <div class="sg-step pt-at"><label for="ptAt">Coupure</label><button class="btn sm" data-d="-100">− 100 m</button><button class="btn sm" data-d="-10">− 10 m</button>
        <input class="input num" id="ptAt" type="number" step="0.01" style="color-scheme:dark"> km
        <button class="btn sm" data-d="10">+ 10 m</button><button class="btn sm" data-d="100">+ 100 m</button></div>
      <div class="pt-halves">${half(0)}${half(1)}</div>
      <div class="row end gap pt-foot"><button class="btn ghost" id="ptCancel">Annuler</button><button class="btn primary" id="ptSave">${icon('cut', 16)} Couper en deux</button></div>
    </div>`,
  });
  const $ = (s) => m.body.querySelector(s), canvas = $('#ptCut');
  const prof = closeupProfile(route, start, end);
  function redraw() {
    if (!canvas.isConnected) return;
    const { w, h, dpr } = fitCanvas(canvas), ctx = canvas.getContext('2d'), foot = 16 * dpr, x = ((at - start) / (end - start)) * w;
    ctx.clearRect(0, 0, w, h);
    drawProfile(ctx, 0, 0, w, h - foot, prof, null, { labels: route.hasElevation, labelSize: 12 * dpr, background: '#0e1526', minRange: 20 });
    drawPortions(ctx, 0, h - foot, w, foot, [
      { start: 0, end: at - start, kind: factsOf(route, start, at).kind },
      { start: at - start, end: end - start, kind: factsOf(route, at, end).kind },
    ], end - start, { dpr, background: '#0b1020' });
    ctx.fillStyle = '#ff6a2b';
    ctx.fillRect(x - dpr, 0, 2 * dpr, h);
    drawHandle(ctx, x, h - foot, dpr);
  }
  const set = (d) => {
    at = Math.round(Math.max(start + PORTION_MIN, Math.min(end - PORTION_MIN, d)) / 10) * 10;
    at = Math.max(start + PORTION_MIN, Math.min(end - PORTION_MIN, at));
    $('#ptAt').value = (at / 1000).toFixed(2);
    [[start, at], [at, end]].forEach(([a, b], i) => {
      const f = factsOf(route, a, b);
      $('#ptFacts' + i).innerHTML = f.avg == null ? fmtKm(f.length, 2) : `${what(f)} · ${fmtKm(f.length, 2)} · ${slope(f)} · D+ ${fmtNum(f.gain)} / D− ${fmtNum(f.loss)} m`;
    });
    redraw();
  };
  let pulling = false;
  const pull = (e) => set(distanceAt(canvas, e, start, end));
  canvas.onpointerdown = (e) => {
    pulling = true;
    canvas.setPointerCapture(e.pointerId);
    hideProfileHover();
    pull(e);
  };
  canvas.onpointermove = (e) => {
    if (pulling) pull(e);
  };
  canvas.onpointerup = canvas.onpointercancel = () => {
    pulling = false;
  };
  attachProfileHover(canvas, () => (pulling ? null : { prof, offset: start }));
  canvas.style.cursor = 'ew-resize';
  $('#ptAt').onchange = (e) => {
    set(e.target.value === '' || !Number.isFinite(+e.target.value) ? at : +e.target.value * 1000);
  };
  m.body.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => set(at + +b.dataset.d)));
  window.addEventListener('resize', redraw);
  $('#ptCancel').onclick = () => m.close();
  $('#ptSave').onclick = () => {
    const given = [0, 1].map((i) => $('#ptHalf' + i).value.trim() || names[i]);
    m.close();
    onSave(at, given);
  };
  await new Promise((ok) => requestAnimationFrame(ok));
  set(at);
  $('#ptAt').focus();
}
