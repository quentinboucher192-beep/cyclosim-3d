// The year on one upright picture (1080 × 1920), to share. No heart rate, no weight.
import { fmtNum } from './format.js';

const FONT = '"Segoe UI", Inter, sans-serif', M = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
export function drawYear(c, y, name) {
  const W = 1080, H = 1920, S = 90, g = c.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#ff7a3d');
  g.addColorStop(0.42, '#7a2348');
  g.addColorStop(1, '#0a1026');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  // a range of mountains made of the twelve months
  const top = Math.max(...y.months, 1);
  [[0.55, 0.1], [0.8, 0.13], [1, 0.2]].forEach(([k, a], n) => {
    c.fillStyle = `rgba(255,255,255,${a})`;
    c.beginPath();
    c.moveTo(0, 1120);
    y.months.forEach((v, i) => {
      const x = ((i + 0.5) * W) / 12 + (n - 1) * 26, h = 40 + (v / top) * 330 * k;
      c.lineTo(x - 45, 1120 - h * 0.35);
      c.lineTo(x, 1120 - h);
      c.lineTo(x + 45, 1120 - h * 0.45);
    });
    c.lineTo(W, 1120);
    c.fill();
  });
  const text = (t, x, yy, px, w = 800, col = '#fff', align = 'left', wide = W - 2 * S) => {
    c.textAlign = align;
    c.fillStyle = col;
    do c.font = `${w} ${px}px ${FONT}`;
    while (c.measureText(t).width > wide && (px -= 2) > 20);
    c.fillText(t, x, yy);
  };
  text(name ? `L’année de ${name}`.replace(/de (?=[aeiouyàâéèêëîïôöùûüh])/i, 'd’') : 'Mon année à vélo', S, 300, 46, 600, 'rgba(255,255,255,.88)');
  text(String(y.year), S - 8, 500, 220);
  text(`${fmtNum(y.distance / 1000)} km`, S, 690, 120);
  M.forEach((m, i) => text(m, ((i + 0.5) * W) / 12, 1166, 26, 700, 'rgba(255,255,255,.7)', 'center'));
  const p = y.power.find((q) => q.d === 300) || y.power[0];
  const cells = [['Dénivelé', `${fmtNum(y.ascent)} m`], ['Sur la selle', `${fmtNum(y.duration / 3600, y.duration < 36000 ? 1 : 0)} h`], ['Sorties', fmtNum(y.rides)], ['La plus longue', `${fmtNum(y.long.distance / 1000)} km`], p ? [`Meilleures ${p.d < 60 ? `${p.d} s` : `${p.d / 60} min`}`, `${fmtNum(p.w)} W`] : ['Énergie', `${fmtNum(y.kj)} kJ`], ['Niveau', fmtNum(y.level.n)]];
  cells.forEach(([a, b], i) => {
    const x = S + (i % 2) * 470, yy = 1290 + Math.floor(i / 2) * 160;
    text(a, x, yy, 32, 600, 'rgba(255,255,255,.72)', 'left', 430);
    text(b, x, yy + 76, 74, 800, '#fff', 'left', 430);
  });
  text(y.level.rank, S, 1770, 40, 700, '#ffb38f');
  text('CycloSim 3D', W - S, 1770, 34, 700, 'rgba(255,255,255,.7)', 'right', 300);
}
