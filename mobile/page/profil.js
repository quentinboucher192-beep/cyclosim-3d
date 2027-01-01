// The profile of a route: slide the finger on it, the gradient and the altitude are written above.
import { fillProfile, fitCanvas, gradeColor } from 'src:ui/charts.js';
import { fmtNum } from 'src:ui/format.js';
export function hoverProfile(canvas, route) {
  const N = 300, e = [], g = [];
  for (let i = 0; i < N; i++) {
    const d = (route.length * i) / (N - 1);
    e.push(route.elevationAt(d));
    g.push(route.meanGrade(Math.max(0, d - 60), Math.min(route.length, d + 60)));
  }
  const lo = Math.min(...e), hi = Math.max(...e);
  const words = document.createElement('div');
  words.className = 'mt-say';
  canvas.before(words);
  const draw = (at) => {
    const { w, h, dpr } = fitCanvas(canvas), x = canvas.getContext('2d'), X = (i) => (i / (N - 1)) * w, Y = (i) => 6 * dpr + (1 - (e[i] - lo + 4) / Math.max(24, hi - lo + 8)) * (h - 6 * dpr);
    x.clearRect(0, 0, w, h);
    fillProfile(x, 0, N - 1, X, Y, (i) => g[i], h);
    if (at == null) return void (words.innerHTML = `<span>Altitude ${fmtNum(lo)} à ${fmtNum(hi)} m</span><span>glissez le doigt sur le profil</span>`);
    x.fillStyle = '#fff';
    x.fillRect(X(at) - dpr, 0, 2 * dpr, h);
    words.innerHTML = `<b style="color:${gradeColor(g[at])}">${fmtNum(g[at], 1)} %</b><span>km ${fmtNum((route.length * at) / (N - 1) / 1000, 1)}</span><span>${fmtNum(e[at])} m</span>`;
  };
  const move = (q) => {
    const r = canvas.getBoundingClientRect();
    draw(Math.max(0, Math.min(N - 1, Math.round(((q.clientX - r.left) / r.width) * (N - 1)))));
  };
  canvas.onpointerdown = canvas.onpointermove = move;
  canvas.onpointercancel = () => draw(null);
  requestAnimationFrame(() => draw(null));
}
