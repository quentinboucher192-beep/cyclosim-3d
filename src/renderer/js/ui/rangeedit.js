// A stretch of a route chosen on its profile: the whole road, a close-up with
// two edges to drag, distances to 10 m, live figures. Shared by the editor of
// the segments and by the one of the portions.
import { drawMinimap, drawPortions, drawProfile, fitCanvas, portionRows } from './charts.js';
import { attachProfileHover, hideProfileHover } from './profilehover.js';
import { RidePath } from '../route/ridepath.js';

export const overviewHtml = `<div class="sg-edit-top">
        <canvas class="setup-prof" id="sgProf"></canvas>
        <canvas class="setup-map" id="sgMap"></canvas>
      </div>`;
export const closeupHtml = `<canvas class="setup-prof sg-zoom" id="sgZoom"></canvas>
      <div class="muted small">Tirez les deux bords orange pour ajuster.</div>
      <div class="sg-limits">
        ${['Début', 'Fin'].map((t, i) => `<div class="sg-step"><label for="sg${i}">${t}</label>
          <button class="btn sm" data-e="${i}" data-d="-100">− 100 m</button><button class="btn sm" data-e="${i}" data-d="-10">− 10 m</button>
          <input class="input num" id="sg${i}" type="number" step="0.01" min="0" style="color-scheme:dark"> km
          <button class="btn sm" data-e="${i}" data-d="10">+ 10 m</button><button class="btn sm" data-e="${i}" data-d="100">+ 100 m</button></div>`).join('')}
      </div>
      <div class="sg-facts" id="sgFacts"></div>`;

// One edge as a handle to pull, on a canvas of height h.
export function drawHandle(ctx, x, h, dpr) {
  ctx.fillStyle = '#ff6a2b';
  ctx.beginPath();
  ctx.roundRect(x - 5 * dpr, h / 2 - 17 * dpr, 10 * dpr, 34 * dpr, 4 * dpr);
  ctx.fill();
  ctx.fillStyle = '#ffffffcc';
  for (const o of [-1.5, 1.5]) ctx.fillRect(x + o * dpr - 0.5 * dpr, h / 2 - 7 * dpr, dpr, 14 * dpr);
}

// Profile of a part of a route at full resolution (the whole one has few points).
export function closeupProfile(route, from, to) {
  const n = 600, s = [], e = [], g = [], len = to - from;
  for (let i = 0; i < n; i++) {
    const d = from + (len * i) / (n - 1);
    s.push(d - from);
    e.push(route.elevationAt(d));
    g.push(route.meanGrade(Math.max(0, d - len / n / 2), Math.min(route.length, d + len / n / 2)));
  }
  return { s, e, g, length: len, off: from };
}

// Distance under the pointer, on a canvas that shows `from` to `to`.
export const distanceAt = (canvas, ev, from, to) => {
  const r = canvas.getBoundingClientRect();
  return from + Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * (to - from);
};

/**
 * @param {HTMLElement} box  holds overviewHtml and closeupHtml
 * @param {{ min: number, facts: (start, end) => string, onChange: () => void,
 *   bands?: () => { list: object[], on: string }, snaps?: () => number[],
 *   slides?: boolean }} opts
 *   facts: html of the figures; bands: portions drawn under the whole road and
 *   the one being changed; snaps: distances that attract an edge being dragged;
 *   slides: a limit typed beyond the other one takes the whole stretch there
 */
export function rangeEditor(box, { min, facts, onChange, bands = null, snaps = null, slides = false }) {
  const $ = (s) => box.querySelector(s);
  const full = $('#sgProf'), zoom = $('#sgZoom'), map = $('#sgMap');
  let route = null, prof = null, start = 0, end = 0;

  // the part of the road shown around the stretch, fixed while it is dragged
  let win = [0, 1];
  const frame = () => {
    const room = Math.max(150, (end - start) * 0.15);
    win = [Math.max(0, start - room), Math.min(route.length, end + room)];
  };
  let fineKey = '', fineP = null;
  const fine = () => {
    const key = win.join();
    if (key !== fineKey) (fineKey = key), (fineP = closeupProfile(route, win[0], win[1]));
    return fineP;
  };

  function redraw() {
    if (!route || !full.isConnected) return;
    let { w, h, dpr } = fitCanvas(full);
    let ctx = full.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const { list = [], on = null } = (bands && bands()) || {}, foot = list.length ? portionRows(list).count * 12 * dpr : 0;
    drawProfile(ctx, 0, 0, w, h - foot, prof, null, { selection: [start, end], labels: route.hasElevation, labelSize: 12 * dpr, background: '#0e1526' });
    if (foot) drawPortions(ctx, 0, h - foot, w, foot, list, prof.length, { dpr, background: '#0b1020', on });
    ({ w, h, dpr } = fitCanvas(zoom));
    ctx = zoom.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const p = fine();
    drawProfile(ctx, 0, 0, w, h, p, null, { from: win[0] - p.off, to: win[1] - p.off, selection: [start - p.off, end - p.off], labels: route.hasElevation, labelSize: 12 * dpr, background: '#0e1526', minRange: 20 });
    for (const d of [start, end]) drawHandle(ctx, ((d - win[0]) / (win[1] - win[0])) * w, h, dpr);
    ({ w, h } = fitCanvas(map));
    ctx = map.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    drawMinimap(ctx, 0, 0, w, h, route, start, { range: [start, end], background: '#0e1526' });
  }

  const update = () => {
    $('#sg0').value = (start / 1000).toFixed(2);
    $('#sg1').value = (end / 1000).toFixed(2);
    $('#sgFacts').innerHTML = facts(start, end);
    onChange();
    redraw();
  };
  // edge: 0 = the beginning, 1 = the end; the other one never moves
  const setEdge = (edge, d, keep = false) => {
    if (!route) return; // still loading
    if (edge === 0) start = Math.max(0, Math.min(d, end - min));
    else end = Math.min(route.length, Math.max(d, start + min));
    if (!keep) frame();
    update();
  };
  const set = (a, b, keep = false) => {
    if (!route) return;
    a = Math.max(0, Math.min(a, route.length - min));
    start = a;
    end = Math.min(route.length, Math.max(b, a + min));
    if (!keep) frame();
    update();
  };

  // choice on the whole route: from the first point to the point dragged to
  let from = null;
  full.onpointerdown = (e) => {
    if (!route) return;
    from = distanceAt(full, e, 0, route.length);
    full.setPointerCapture(e.pointerId);
  };
  full.onpointermove = (e) => {
    if (from == null) return;
    const d = distanceAt(full, e, 0, route.length);
    if (Math.abs(d - from) < Math.max(min, route.length * 0.004)) return;
    set(Math.min(from, d), Math.max(from, d));
  };
  full.onpointerup = full.onpointercancel = () => {
    from = null;
  };
  attachProfileHover(full, () => (from == null && prof ? { prof, sections: bands ? bands().list : null } : null));
  // the two edges, on the close-up
  let edge = null;
  const pull = (e) => {
    let d = distanceAt(zoom, e, win[0], win[1]);
    const px = (win[1] - win[0]) / Math.max(1, zoom.clientWidth);
    const near = ((snaps && snaps()) || []).filter((q) => Math.abs(q - d) < 6 * px).sort((a, b) => Math.abs(a - d) - Math.abs(b - d))[0];
    if (near != null) d = near;
    setEdge(edge, d, true);
  };
  zoom.onpointerdown = (e) => {
    if (!route) return;
    const d = distanceAt(zoom, e, win[0], win[1]);
    edge = Math.abs(d - start) <= Math.abs(d - end) ? 0 : 1;
    zoom.setPointerCapture(e.pointerId);
    hideProfileHover();
    pull(e);
  };
  zoom.onpointermove = (e) => {
    if (edge != null) pull(e);
  };
  zoom.onpointerup = zoom.onpointercancel = () => {
    if (edge == null) return;
    edge = null;
    frame();
    update();
  };
  attachProfileHover(zoom, () => (edge != null || !route ? null : { prof: fine(), offset: fine().off }));
  zoom.style.cursor = 'ew-resize';

  for (const i of [0, 1]) {
    $('#sg' + i).onchange = (e) => {
      const d = +e.target.value * 1000, long = end - start;
      if (e.target.value === '' || !Number.isFinite(d)) update(); // nothing usable: back to the present limit
      else if (slides && (i ? d < start + min : d > end - min)) set(i ? d - long : d, i ? d : d + long);
      else setEdge(i, d);
    };
  }
  box.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => setEdge(+b.dataset.e, (b.dataset.e === '0' ? start : end) + +b.dataset.d)));
  window.addEventListener('resize', redraw);

  return {
    load(r) {
      route = r;
      fineKey = '';
      prof = new RidePath(route, {}).profile(700);
    },
    set,
    setEdge,
    redraw,
    get start() {
      return start;
    },
    get end() {
      return end;
    },
    destroy() {
      window.removeEventListener('resize', redraw);
      hideProfileHover();
    },
  };
}
