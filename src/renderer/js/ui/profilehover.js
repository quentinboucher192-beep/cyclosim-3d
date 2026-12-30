// Hover read-out on an elevation profile (route sheet, ride setup, ride
// screen, replay): a vertical cursor and a tooltip with the distance, the
// altitude, the gradient at that point and the average gradient ahead.
import { gradeColor } from './charts.js';
import { esc } from './dom.js';

let tip = null;
let line = null;
let said = '', shape = '', tw = 0, th = 0; // what the tip says, without its figures, and its size then

function ensure() {
  if (tip && document.body.contains(tip)) return;
  tip = document.createElement('div');
  tip.className = 'wk-tip pf-tip';
  line = document.createElement('div');
  line.className = 'wk-line';
  document.body.append(line, tip);
  said = shape = '';
}

export function hideProfileHover() {
  if (tip) tip.style.display = 'none';
  if (line) line.style.display = 'none';
}

const num = (v, d = 1) => v.toFixed(d).replace('.', ',').replace('-', '−');

// value of a profile array at distance s (linear interpolation)
function at(prof, arr, s) {
  const S = prof.s, n = S.length;
  if (s <= S[0]) return arr[0];
  if (s >= S[n - 1]) return arr[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (S[m] <= s) lo = m;
    else hi = m;
  }
  const t = (s - S[lo]) / Math.max(1e-9, S[hi] - S[lo]);
  return arr[lo] + (arr[hi] - arr[lo]) * t;
}

// (r: where the canvas is, read before anything is written. The size of the tip
// is asked for when it says something of another shape only: each time, the page
// has to lay itself out at once, in the middle of a picture)
function place(r, e, html) {
  ensure();
  if (html !== said) tip.innerHTML = said = html;
  tip.style.display = 'block';
  line.style.display = 'block';
  const now = html.replace(/<[^>]*>|\d/g, (c) => (c[0] === '<' ? '' : '0'));
  if (now !== shape) {
    shape = now;
    tw = tip.offsetWidth;
    th = tip.offsetHeight;
  }
  const x = e.clientX;
  line.style.left = Math.round(x) + 'px';
  line.style.top = Math.round(r.top) + 'px';
  line.style.height = Math.round(r.height) + 'px';
  let tx = x + 14;
  if (tx + tw > window.innerWidth - 8) tx = x - 14 - tw;
  let ty = e.clientY - th - 12;
  if (ty < 8) ty = e.clientY + 16;
  tip.style.left = Math.round(Math.max(8, tx)) + 'px';
  tip.style.top = Math.round(ty) + 'px';
}

// the same tooltip, with any content (replay timeline)
export function showHoverTip(canvas, e, html) {
  place(canvas.getBoundingClientRect(), e, html);
}

export const gradeTxt = (g) => `<b style="color:${gradeColor(g)}">${num(g)} %</b>`;

// profile object from a library card's mini profile ({ e, g } at regular steps)
export function miniToProfile(mini, length) {
  const n = mini.e.length;
  const s = mini.e.map((_, i) => (length * i) / Math.max(1, n - 1));
  return { s, e: mini.e, g: mini.g, length };
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {() => ({prof:object, offset?:number, from?:number, to?:number, sections?:Array,
 *   x0?:number, x1?:number} | null)} get  x0 / x1: the drawn part of the canvas (0..1)
 */
export function attachProfileHover(canvas, get) {
  const move = (e) => {
    const d = get();
    if (!d || !d.prof || !d.prof.s || d.prof.s.length < 2) return hideProfileHover();
    const { prof } = d;
    const r = canvas.getBoundingClientRect();
    const x0 = d.x0 ?? 0, x1 = d.x1 ?? 1;
    const fx = ((e.clientX - r.left) / r.width - x0) / (x1 - x0);
    if (fx < 0 || fx > 1) return hideProfileHover();
    const from = d.from ?? 0, to = d.to ?? prof.length;
    const s = from + fx * (to - from);
    const ele = at(prof, prof.e, s);
    const g = at(prof, prof.g, s);
    // average gradient on the next 500 m and 1 km
    const ahead = (len) => {
      const s1 = Math.min(prof.length, s + len);
      return s1 - s > len * 0.5 ? ((at(prof, prof.e, s1) - ele) / (s1 - s)) * 100 : null;
    };
    const a5 = ahead(500), a10 = ahead(1000);
    const off = d.offset || 0;
    const sec = d.sections && d.sections.findLast((q) => s >= q.start && s < q.end);
    place(r, e, `<div class="wk-n">km ${num((s + off) / 1000, 2)}${sec ? ` · ${esc(sec.name || '')}` : ''}</div>
      <div class="wk-w"><i class="pf-dot" style="background:${gradeColor(g)}"></i>${num(g)} %<span>${Math.round(ele)} m</span></div>
      ${a5 != null ? `<div class="muted">500 m suivants : <b style="color:${gradeColor(a5)}">${num(a5)} %</b>${a10 != null ? ` · 1 km : <b style="color:${gradeColor(a10)}">${num(a10)} %</b>` : ''}</div>` : ''}`);
  };
  canvas.addEventListener('mousemove', move);
  canvas.addEventListener('mouseleave', hideProfileHover);
  if (!canvas.style.cursor) canvas.style.cursor = 'crosshair';
  return move;
}

window.addEventListener('scroll', hideProfileHover, true);
window.addEventListener('blur', hideProfileHover);
