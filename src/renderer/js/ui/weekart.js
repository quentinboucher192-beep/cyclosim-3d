// The week on one upright picture (1080 × 1920), to share. No heart rate, no weight.
import { fmtNum, fmtTime } from './format.js';

const FONT = '"Segoe UI", Inter, sans-serif', D = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
export function drawWeek(c, w, { title, name }) {
  const W = 1080, H = 1920, S = 90, g = c.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#0e7490');
  g.addColorStop(0.5, '#1e2a5e');
  g.addColorStop(1, '#0a1026');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  const text = (t, x, y, px, bold = 800, col = '#fff', align = 'left', wide = W - 2 * S) => {
    c.textAlign = align;
    c.fillStyle = col;
    do c.font = `${bold} ${px}px ${FONT}`;
    while (c.measureText(t).width > wide && (px -= 2) > 20);
    c.fillText(t, x, y);
  };
  text(name ? `La semaine de ${name}`.replace(/de (?=[aeiouyàâéèêëîïôöùûüh])/i, 'd’') : 'Ma semaine à vélo', S, 290, 46, 600, 'rgba(255,255,255,.88)');
  text(title, S, 370, 60);
  text(`${fmtNum(w.distance / 1000)} km`, S - 4, 590, 170);
  const top = Math.max(...w.days.map((d) => d.duration), 1), base = 1120, step = (W - 2 * S) / 7;
  w.days.forEach((d, i) => {
    const h = d.duration ? Math.max(16, (d.duration / top) * 340) : 8, x = S + step * i + 14;
    c.fillStyle = d.duration ? '#ff7a3d' : 'rgba(255,255,255,.16)';
    c.beginPath();
    c.roundRect(x, base - h, step - 28, h, Math.min(14, h / 2));
    c.fill();
    if (d.duration) text(d.duration < 3570 ? `${Math.round(d.duration / 60)} min` : fmtTime(Math.round(d.duration / 60) * 60).replace(/:00$/, '').replace(':', ' h '), x + step / 2 - 14, base - h - 18, 26, 700, '#fff', 'center', step);
    text(D[i], x + step / 2 - 14, base + 48, 32, 700, 'rgba(255,255,255,.7)', 'center');
  });
  const p = w.power.find((q) => q.d === 300) || w.power[0];
  [['Dénivelé', `${fmtNum(w.ascent)} m`], ['Sur la selle', `${fmtNum(w.duration / 3600, 1)} h`], ['Sorties', fmtNum(w.rides)], p ? [`Meilleures ${p.d < 60 ? `${p.d} s` : `${p.d / 60} min`}`, `${fmtNum(p.w)} W`] : ['Énergie', `${fmtNum(w.kj)} kJ`]].forEach(([a, b], i) => {
    const x = S + (i % 2) * 470, y = 1320 + Math.floor(i / 2) * 180;
    text(a, x, y, 32, 600, 'rgba(255,255,255,.72)', 'left', 430);
    text(b, x, y + 80, 78, 800, '#fff', 'left', 430);
  });
  if (w.records) text(`${fmtNum(w.records)} record${w.records > 1 ? 's' : ''} battu${w.records > 1 ? 's' : ''}`, S, 1770, 40, 700, '#ffb38f', 'left', 520);
  text('CycloSim 3D', W - S, 1770, 34, 700, 'rgba(255,255,255,.7)', 'right', 300);
}
