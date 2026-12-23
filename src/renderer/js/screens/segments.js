// "Segments" screen: the portions of road the rider defined on their GPX, and
// their best passages over all the rides: raw W/kg, average speed, average
// power.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { esc, toast, confirmDialog, promptDialog } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum, fmtTime, fmtKg, dateFormat } from '../ui/format.js';
import { drawProfile, fitCanvas, gradeColor } from '../ui/charts.js';
import { attachProfileHover, miniToProfile } from '../ui/profilehover.js';
import { loadRideMetas } from '../stats/records.js';
import { RANKS, rankEfforts } from '../stats/segments.js';
import { listSegments, renameSegment, removeSegment, refreshRelief, updateEfforts, withRides } from '../stats/segmentlib.js';
import { openSegmentEditor } from './segmentedit.js';
import { openSetup } from './setup.js';
import { openRideDetails } from './ridedetail.js';
import { MOST } from '../stats/compare.js';
import { againHtml, CardCurves, passageOf } from './segmentcurves.js';

const TOP = 5; // passages shown before "all of them"
let rank = 'wkg';
const opened = new Set();
const ticked = new Map(); // id of a segment -> its passages to compare (idOf)
const idOf = (e) => e.ride + '|' + e.t0;
let turn = 0; // the scan of the rides stops when the screen changes
let onResize = null;
let curves = null; // of the passages shown in the cards

const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
const dash = '<span class="muted">—</span>';
const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;

export function dispose() {
  turn++;
  if (onResize) window.removeEventListener('resize', onResize);
  onResize = null;
  if (curves) curves.dispose();
  curves = null;
}

export async function render(root) {
  dispose();
  const me = turn;
  const live = () => me === turn;
  root.innerHTML = `
    <header class="page-head">
      <div><h1>Segments</h1><p class="muted">Vos portions de route, choisies sur vos GPX, et vos meilleurs passages, toutes sorties confondues.</p></div>
      <div class="actions"><button class="btn primary" id="sgNew">${icon('plus')} Nouveau segment</button></div>
    </header>
    <div class="toolbar" id="sgBar" hidden>
      <span class="muted">Classer par</span>
      <div class="seg" id="sgRank">${RANKS.map((r) => `<button data-v="${r.id}" class="${r.id === rank ? 'on' : ''}">${r.label}</button>`).join('')}</div>
      <span class="muted small" id="sgState" role="status"></span>
    </div>
    <div class="sg-list" id="sgList"><div class="spinner"></div></div>
    <p class="muted small" id="sgNote" hidden>W/kg bruts : la puissance moyenne réelle du passage divisée par votre poids ce jour-là, sans puissance normalisée. La vitesse est celle du segment entier. Un passage compte s’il va du début à la fin, dans le sens du parcours, les pauses étant exclues.</p>`;
  const box = root.querySelector('#sgList'), stateEl = root.querySelector('#sgState');
  const say = (t) => live() && (stateEl.textContent = t);

  let segs = [], routes = [], rides = new Map();
  // a passage again in 3D, or its film: the way back is here, where it was. (A
  // ride may have been corrected there, the relief of a route downloaded.)
  const lines = (curves = new CardCurves(() => segs, (s, e, film) => app.openReplay(e.ride, { passage: passageOf(s, e), film, back })));
  const back = async () => {
    const [all, metas] = await Promise.all([api.routes.list(), loadRideMetas()]);
    if (!live()) return;
    routes = all;
    rides = new Map(metas.map((m) => [m.id, m]));
    follow();
  };
  // The passages ticked in a card, ridden together. The slowest is the one that is
  // followed: the others are in front of the camera, not behind it.
  const compare = (s, list, film) => {
    const [main, ...others] = list.slice().sort((a, b) => b.sec - a.sec);
    app.openReplay(main.ride, { passage: passageOf(s, main), others: others.map((e) => ({ ...passageOf(s, e), ride: e.ride })), film, back });
  };
  const ticks = (card, s, list) => {
    const bar = card.querySelector('.sg-cmp'), boxes = [...card.querySelectorAll('.sg-tick input')];
    if (!bar) return void ticked.delete(s.id);
    // (some may have gone since: a ride deleted or corrected)
    const ids = new Set(list.map(idOf)), on = new Set([...(ticked.get(s.id) || [])].filter((id) => ids.has(id)));
    ticked.set(s.id, on);
    const show = () => {
      for (const b of boxes) b.checked = on.has(b.value);
      bar.hidden = !on.size;
      bar.innerHTML = `<b>${plural(on.size, 'passage coché', 'passages cochés')}</b>${on.size > 1
        ? `<button class="btn primary sm" data-go="see">${icon('play', 13)} Comparer en 3D</button><button class="btn sm" data-go="film">${icon('film', 13)} Comparer en MP4</button>`
        : '<span class="muted small">Cochez-en un autre pour les comparer.</span>'}<button class="btn ghost sm" data-go="none">Tout décocher</button>`;
      bar.querySelectorAll('button').forEach((b) => (b.onclick = () => {
        if (b.dataset.go !== 'none') return compare(s, list.filter((e) => on.has(idOf(e))), b.dataset.go === 'film');
        on.clear();
        show();
      }));
    };
    card.querySelectorAll('.sg-tick').forEach((td) => (td.onclick = (e) => {
      const box = td.querySelector('input');
      e.stopPropagation(); // (the line does not open)
      if (!box) return;
      if (e.target !== box) box.checked = !box.checked;
      if (box.checked && on.size >= MOST) {
        box.checked = false;
        return toast(`${MOST} passages au maximum : décochez-en un pour choisir celui-ci.`, 'info');
      }
      if (box.checked) on.add(box.value);
      else on.delete(box.value);
      show();
    }));
    show();
  };
  const reload = (meta) => {
    // a segment was created or its limits were changed
    const i = segs.findIndex((s) => s.id === meta.id);
    if (i >= 0) segs[i] = meta;
    else segs.unshift(meta);
    paint();
    const card = box.querySelector(`[data-id="${meta.id}"]`);
    if (card) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    scan();
  };

  root.querySelector('#sgNew').onclick = () => openSegmentEditor({ onSaved: reload });

  const paint = () => {
    if (!live()) return;
    root.querySelector('#sgBar').hidden = !segs.length;
    root.querySelector('#sgNote').hidden = !segs.length;
    if (!segs.length) {
      box.innerHTML = `<div class="empty">Aucun segment pour l’instant.<br>Choisissez un de vos GPX, marquez le début et la fin d’une montée ou d’une portion de route : vos meilleurs passages s’afficheront ici, même ceux de vos sorties déjà faites.
        <div style="margin-top:14px"><button class="btn primary" id="sgFirst">${icon('plus')} Créer mon premier segment</button></div></div>`;
      box.querySelector('#sgFirst').onclick = () => openSegmentEditor({ onSaved: reload });
      return;
    }
    box.innerHTML = segs.map((s) => cardHtml(s, rides, routes)).join('');
    segs.forEach((s) => wire(box.querySelector(`[data-id="${s.id}"]`), s));
    requestAnimationFrame(drawAll);
  };
  // one card again, without touching the others; its map and its profile, that
  // do not change with the passages, stay as they are drawn
  const repaint = (s) => {
    const old = box.querySelector(`[data-id="${s.id}"]`);
    if (!old) return paint();
    const tmp = document.createElement('div');
    tmp.innerHTML = cardHtml(s, rides, routes);
    const card = tmp.firstElementChild, same = old._prof === s.prof;
    if (same) for (const c of ['.sg-map', '.sg-prof']) card.querySelector(c).replaceWith(old.querySelector(c));
    old.replaceWith(card);
    wire(card, s, same);
    if (!same) requestAnimationFrame(drawAll);
  };
  // (all the sizes, then all the drawings: a layout for all the cards instead of
  // two for each)
  const drawAll = () => {
    const todo = [...box.querySelectorAll('.sg-card')].flatMap((c) => c._draw());
    todo.forEach((t) => (t.size = measure(t.canvas)));
    todo.forEach((t) => t.draw());
  };

  const wire = (card, s, drawn = false) => {
    const prof = miniToProfile(s.prof, s.length);
    card._prof = s.prof;
    card._draw = () => drawCard(card, s, prof);
    if (!drawn) attachProfileHover(card.querySelector('.sg-prof'), () => ({ prof, offset: s.start }));
    const on = (sel, fn) => {
      const el = card.querySelector(sel);
      if (el) el.onclick = fn;
    };
    on('.ride', () => openSetup(s.routeId, { start: s.start, end: s.end, mode: 'once' }));
    on('.limits', () => openSegmentEditor({ old: s, onSaved: reload }));
    on('.rename', async () => {
      const name = ((await promptDialog('Nom du segment', s.name)) || '').trim();
      if (!name || name === s.name) return;
      await renameSegment(s, name);
      repaint(s);
    });
    on('.del', async () => {
      if (!(await confirmDialog(`Supprimer le segment « ${s.name} » ? Vos sorties ne changent pas.`, { ok: 'Supprimer', danger: true }))) return;
      await removeSegment(s.id);
      segs = segs.filter((x) => x !== s);
      opened.delete(s.id);
      lines.forget(s.id);
      paint();
      toast('Segment supprimé', 'ok');
    });
    on('.more', () => {
      if (opened.has(s.id)) opened.delete(s.id);
      else opened.add(s.id);
      repaint(s);
    });
    card.querySelectorAll('[data-ride]').forEach((a) => (a.onclick = (e) => {
      e.preventDefault();
      const t0 = +a.dataset.t0, sec = +a.dataset.sec;
      openRideDetails(a.dataset.ride, null, { portion: { t0, sec, name: s.name, watts: Math.round(+a.dataset.w) } });
    }));
    const list = rankEfforts(withRides(s, rides), rank);
    on('.film', () => app.openReplay(list[0].ride, { passage: passageOf(s, list[0]), film: true, back }));
    lines.attach(card, s, list, rank);
    ticks(card, s, list);
  };

  root.querySelectorAll('#sgRank button').forEach((b) => (b.onclick = () => {
    rank = b.dataset.v;
    root.querySelectorAll('#sgRank button').forEach((x) => x.classList.toggle('on', x === b));
    segs.forEach(repaint);
  }));
  onResize = drawAll;
  window.addEventListener('resize', onResize);

  // the rides that were not read yet, one after the other
  let running = false, again = false;
  const scan = async () => {
    if (running) return void (again = true);
    running = true;
    do {
      again = false;
      const changed = await updateEfforts(segs, [...rides.values()], (i, n) => say(`Recherche de vos passages… sortie ${i} / ${n}`), () => !live());
      if (!live()) return;
      for (const s of segs) if (changed.has(s)) repaint(s);
    } while (again);
    running = false;
    say(plural(segs.length, 'segment') + ' · ' + plural(rides.size, 'sortie analysée', 'sorties analysées'));
  };

  // (rides of an older version are read again once: the segments are shown meanwhile)
  let early = false;
  const all = loadRideMetas((i, n) => {
    if (!early && segs.length) paint();
    early = segs.length > 0;
    say(`Lecture des anciennes sorties… ${i} / ${n}`);
  });
  [segs, routes] = await Promise.all([listSegments(), api.routes.list()]);
  const metas = await all;
  if (!live()) return;
  rides = new Map(metas.map((m) => [m.id, m]));
  paint();
  // (asked for from the sheet of a ride: the card of a segment, or a new one)
  const { id, routeId } = app.segment || {}, asked = id && box.querySelector(`[data-id="${id}"]`);
  app.segment = null;
  if (asked) asked.scrollIntoView();
  if (routeId !== undefined) openSegmentEditor({ routeId, onSaved: reload });
  // The page is there: what is new since the last visit comes in its place.
  if (segs.length) follow();
  async function follow() {
    try {
      const moved = await refreshRelief(segs, routes);
      if (!live()) return;
      moved.forEach(repaint);
      await scan();
    } catch (e) {
      console.warn('passages of the segments', e);
    }
  }
}

// ------------------------------------------------------------------- card --

function cardHtml(s, rides, routes) {
  const list = rankEfforts(withRides(s, rides), rank);
  const best = (k) => rankEfforts(list, k).find((e) => e[k] != null);
  const kg = best('wkg'), v = best('kmh'), w = best('w');
  const has = routes.some((r) => r.id === s.routeId);
  const all = opened.has(s.id);
  const shown = all ? list : list.slice(0, TOP);
  const outs = new Set(list.map((e) => e.ride)).size;
  const th = (k, t, tip = '') => `<th class="num${rank === k ? ' on' : ''}"${tip ? ` title="${tip}"` : ''}>${t}</th>`;
  const some = list.length > 1, mean = '<span class="sg-long"> moy.</span>'; // (two passages can be compared)
  return `
    <section class="card sg-card" data-id="${esc(s.id)}">
      <div class="sg-head">
        <canvas class="sg-map"></canvas>
        <div class="sg-id">
          <h3 title="${esc(s.name)}">${esc(s.name)}</h3>
          <div class="muted small sg-from">${icon('map', 13)} ${esc(s.routeName)} · km ${fmtNum(s.start / 1000, 1)} à ${fmtNum(s.end / 1000, 1)}</div>
          <div class="stats-row"><span>${fmtKm(s.length, s.length < 10000 ? 2 : 1)}</span><span>${icon('mountain', 14)} ${fmtNum(s.gain)} m D+</span>
            <span><i class="swatch" style="background:${gradeColor(s.avg)}"></i>${fmtNum(s.avg, 1)} % en moyenne</span><span>max ${fmtNum(s.max, 1)} %</span></div>
        </div>
        <canvas class="sg-prof"></canvas>
      </div>
      ${list.length ? `
      <div class="sg-best">
        <div><label>Meilleurs W/kg</label><b>${kg ? fmtNum(kg.wkg, 2) : '—'}<small>W/kg</small></b><span>${kg ? `${fmtNum(kg.w)} W à ${fmtKg(kg.kg)} · ${day(kg.date)}` : 'Poids inconnu'}</span></div>
        <div><label>Meilleure vitesse moyenne</label><b>${fmtNum(v.kmh, 1)}<small>km/h</small></b><span>${fmtTime(v.sec)} · ${day(v.date)}</span></div>
        <div><label>Meilleure puissance moyenne</label><b>${fmtNum(w.w)}<small>W</small></b><span>${w.wkg ? fmtNum(w.wkg, 2) + ' W/kg · ' : ''}${day(w.date)}</span></div>
      </div>
      <div class="sg-curves"></div>
      <table class="rec-table sg-table">
        <thead><tr>${some ? '<th class="sg-tick" title="Cochez plusieurs passages pour les comparer en 3D"></th>' : ''}<th>#</th>${th('wkg', 'W/kg', 'Puissance moyenne réelle ÷ votre poids ce jour-là')}${th('kmh', 'Vitesse' + mean, 'Vitesse moyenne du passage')}${th('w', 'Puissance' + mean, 'Puissance moyenne du passage')}<th class="num">Temps</th><th class="num">FC moy.</th><th>Date</th><th>Sortie</th><th></th></tr></thead>
        <tbody>${shown.map((e, i) => `<tr data-k="${i}">${some ? `<td class="sg-tick"><input type="checkbox" value="${esc(idOf(e))}" title="Comparer ce passage avec d’autres" aria-label="Comparer le passage du ${day(e.date)}, ${fmtTime(e.sec)}"></td>` : ''}
          <td>${i === 0 ? `<span class="badge" title="Votre meilleur passage">${icon('trophy', 12)}</span>` : i + 1}</td>
          <td class="num${rank === 'wkg' ? ' on' : ''}">${e.wkg ? fmtNum(e.wkg, 2) : dash}</td>
          <td class="num${rank === 'kmh' ? ' on' : ''}">${fmtNum(e.kmh, 1)} km/h</td>
          <td class="num${rank === 'w' ? ' on' : ''}">${fmtNum(e.w)} W</td>
          <td class="num">${fmtTime(e.sec)}</td>
          <td class="num">${e.hr ? `${e.hr} bpm` : dash}</td>
          <td>${day(e.date)}</td>
          <td><a href="#" data-ride="${esc(e.ride)}" data-t0="${e.t0}" data-sec="${e.sec}" data-w="${e.w}" title="Voir ce passage dans la sortie">${esc(e.name)}</a></td>
          <td>${againHtml(false)}<button class="icon-btn crv-chev" aria-expanded="false" title="Voir les courbes de ce passage">${icon('chevron', 15)}</button></td>
        </tr>`).join('')}</tbody>
      </table>${some ? '<div class="sg-cmp" hidden></div>' : ''}` : `<p class="muted sg-none">Aucun passage complet dans vos sorties pour l’instant. Roulez ce segment du début à la fin et il apparaîtra ici.</p>`}
      <div class="sg-foot">
        <button class="btn primary sm ride"${has ? '' : ' disabled title="Le GPX de ce segment n’est plus dans vos parcours"'}>${icon('play', 13)} Rouler ce segment</button>
        ${list.length ? `<button class="btn sm film" title="Faire une vidéo MP4 de votre meilleur passage (${fmtTime(list[0].sec)}, ${day(list[0].date)}). Pour un autre passage : le même bouton, au bout de sa ligne.">${icon('film', 13)} Exporter le record en MP4</button>` : ''}
        ${list.length > TOP ? `<button class="btn sm more">${all ? 'Réduire' : `Voir les ${list.length} passages`}</button>` : ''}
        <span class="muted small grow">${list.length ? `${plural(list.length, 'passage')} dans ${plural(outs, 'sortie')} · ${some ? 'cochez-en plusieurs pour les comparer' : 'refaites ce segment pour comparer deux passages'}` : ''}</span>
        <button class="icon-btn limits" title="${has ? 'Changer le début et la fin' : 'Le GPX de ce segment n’est plus dans vos parcours'}"${has ? '' : ' disabled'}>${icon('target', 16)}</button>
        <button class="icon-btn rename" title="Renommer">${icon('edit', 16)}</button>
        <button class="icon-btn del" title="Supprimer">${icon('trash', 16)}</button>
      </div>
    </section>`;
}

const measure = (canvas) => [canvas.clientWidth, canvas.clientHeight];

// The two drawings of a card, to do once their sizes are known.
function drawCard(card, s, prof) {
  const drawing = (sel, paint) => {
    const canvas = card.querySelector(sel);
    return {
      canvas,
      draw() {
        const { w, h, dpr } = fitCanvas(canvas, this.size);
        paint(canvas.getContext('2d'), w, h, dpr);
      },
    };
  };
  return [
    drawing('.sg-prof', (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      drawProfile(ctx, 0, 0, w, h, prof, null, { labels: true, labelSize: Math.round(h / 7), background: '#0e1526', minRange: 30 });
    }),
    drawing('.sg-map', (ctx, w, h, dpr) => {
      ctx.fillStyle = '#0e1526';
      ctx.fillRect(0, 0, w, h);
      drawPath(ctx, w, h, s.path || [], dpr);
    }),
  ];
}

// The line of the segment, north up: start in green, finish in orange.
export function drawPath(ctx, w, h, path, dpr = 1) {
  if (path.length < 2) return;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of path) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const pad = 12 * dpr;
  const k = Math.min((w - 2 * pad) / Math.max(1, x1 - x0), (h - 2 * pad) / Math.max(1, y1 - y0));
  const X = (x) => w / 2 + (x - (x0 + x1) / 2) * k, Y = (y) => h / 2 - (y - (y0 + y1) / 2) * k;
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.lineWidth = 2.5 * dpr;
  ctx.strokeStyle = '#e8ecf5';
  ctx.beginPath();
  path.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
  ctx.stroke();
  const dot = ([x, y], color) => {
    ctx.beginPath();
    ctx.arc(X(x), Y(y), 4 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = '#0e1526';
    ctx.stroke();
  };
  dot(path[path.length - 1], '#ff6a2b');
  dot(path[0], '#22c55e');
}
