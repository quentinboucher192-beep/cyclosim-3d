// Hover read-out on a workout chart (cards, editor, "séance sur mesure"):
// a vertical cursor and a tooltip with the target power at that moment.
import { workoutStats, stepWatts, zoneOf, BLOCK_TYPES } from '../workout/workout.js';
import { fmtTime } from './format.js';
import { esc } from './dom.js';

let tip = null;
let line = null;

function ensure() {
  if (tip && document.body.contains(tip)) return;
  tip = document.createElement('div');
  tip.className = 'wk-tip';
  line = document.createElement('div');
  line.className = 'wk-line';
  document.body.append(line, tip);
}

export function hideWorkoutHover() {
  if (tip) tip.style.display = 'none';
  if (line) line.style.display = 'none';
}

const pctTxt = (w, ftp) => `${Math.round((w / Math.max(1, ftp)) * 100)} % FTP`;
const wkgTxt = (w, kg) => (kg > 0 ? `${(w / kg).toFixed(1).replace('.', ',')} W/kg` : '');

/**
 * @param {HTMLCanvasElement} canvas
 * @param {() => ({workout:object, ftp:number, weight?:number} | null)} get
 */
export function attachWorkoutHover(canvas, get) {
  let cache = null;
  const stats = () => {
    const d = get();
    if (!d || !d.workout) return null;
    const key = JSON.stringify(d.workout.segments) + '|' + d.ftp;
    if (!cache || cache.key !== key) cache = { key, ...workoutStats(d.workout, d.ftp) };
    return { d, steps: cache.steps, total: cache.total };
  };
  const move = (e) => {
    const s = stats();
    if (!s || !s.total) return hideWorkoutHover();
    const { d, steps, total } = s;
    const r = canvas.getBoundingClientRect();
    const fx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const t = fx * total;
    const st = steps.find((x) => t >= x.start && t < x.start + x.duration) || steps[steps.length - 1];
    if (!st) return hideWorkoutHover();
    ensure();
    const name = st.label || BLOCK_TYPES[st.kind] || '';
    const range = `${fmtTime(st.start)} → ${fmtTime(st.start + st.duration)} (${fmtTime(st.duration)})`;
    let body;
    if (st.from == null) {
      body = `<div class="wk-w">Libre</div><div class="muted">pas de consigne : roulez à la sensation (pas d’ERG)</div>`;
    } else {
      const w = stepWatts(st, (t - st.start) / st.duration, d.ftp);
      const z = zoneOf((w / Math.max(1, d.ftp)) * 100);
      const a = stepWatts(st, 0, d.ftp), b = stepWatts(st, 1, d.ftp);
      const ramp = Math.round(a) !== Math.round(b) ? `<div class="muted">rampe de ${Math.round(a)} à ${Math.round(b)} W</div>` : '';
      body = `<div class="wk-w">${Math.round(w)} W <span>${pctTxt(w, d.ftp)}${d.weight ? ' · ' + wkgTxt(w, d.weight) : ''}</span></div>
        <div class="wk-z"><i style="background:${z.color}"></i>${z.name}</div>${ramp}`;
    }
    tip.innerHTML = `<div class="wk-n">${esc(name)}</div>${body}<div class="muted">${range}</div>`;
    tip.style.display = 'block';
    line.style.display = 'block';
    const x = r.left + fx * r.width;
    line.style.left = Math.round(x) + 'px';
    line.style.top = Math.round(r.top) + 'px';
    line.style.height = Math.round(r.height) + 'px';
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let tx = x + 14;
    if (tx + tw > window.innerWidth - 8) tx = x - 14 - tw;
    let ty = e.clientY - th - 12;
    if (ty < 8) ty = e.clientY + 16;
    tip.style.left = Math.round(Math.max(8, tx)) + 'px';
    tip.style.top = Math.round(ty) + 'px';
  };
  canvas.addEventListener('mousemove', move);
  canvas.addEventListener('mouseleave', hideWorkoutHover);
  canvas.style.cursor = 'crosshair';
}

window.addEventListener('scroll', hideWorkoutHover, true);
window.addEventListener('blur', hideWorkoutHover);
