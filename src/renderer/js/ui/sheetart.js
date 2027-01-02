// The sheet of a ride on one upright picture, black on white to be read in the sun.
import { fmtNum } from './format.js';
import { feelOf } from '../stats/pacing.js';

const FONT = '"Segoe UI", Inter, sans-serif', W = 1080, H = 1920, S = 56;
export function drawSheet(c, p, { hour, lasts }) {
  c.fillStyle = '#fff';
  c.fillRect(0, 0, W, H);
  const text = (t, x, y, px, { w = 700, col = '#10172a', align = 'left', wide = W - 2 * S } = {}) => {
    c.textAlign = align;
    c.fillStyle = col;
    c.font = `${w} ${px}px ${FONT}`;
    let s = String(t);
    // (a long name is cut, the figures are never made smaller)
    while (c.measureText(s).width > wide && s.length > 3) s = `${s.replace(/…$/, '').slice(0, -1)}…`;
    c.fillText(s, x, y);
  };
  c.fillStyle = '#10172a';
  c.fillRect(0, 0, W, 300);
  text(p.name, S, 92, 50, { w: 800, col: '#fff' });
  text(`${p.day} · ${p.windText}`, S, 142, 30, { col: '#c4cde0', w: 600 });
  [['Départ', hour(p.startSec)], ['Arrivée', hour(p.sheet.end).replace(' (lendemain)', '')], ['Distance', `${fmtNum(p.length / 1000)} km`], ['Moyenne', `${fmtNum(p.pace.avg)} W`]].forEach(([a, b], i) => {
    const x = S + i * 246;
    text(a, x, 206, 26, { col: '#93a0c0', w: 600, wide: 230 });
    text(b, x, 262, 50, { col: i === 1 ? '#ff8a55' : '#fff', w: 800, wide: 236 });
  });
  const rows = p.sheet.rows, h = Math.min(74, (H - 300 - 60 - 190) / (rows.length + 1)), px = Math.min(36, h * 0.52);
  let y = 300 + 52;
  [['KM', S + 90, 'right'], ['HEURE', S + 120, 'left'], ['WATTS', W - S - 120, 'right'], ['EFFORT', W - S, 'right']].forEach(([t, x, align]) => text(t, x, y, 22, { col: '#66718c', align }));
  y += 14;
  rows.forEach((r) => {
    c.fillStyle = r.kind === 'climb' ? '#ffe9df' : r.kind === 'stop' ? '#dff3ff' : '#fff';
    c.fillRect(S - 20, y, W - 2 * S + 40, h);
    c.fillStyle = '#d5dbe8';
    c.fillRect(S - 20, y + h - 1.5, W - 2 * S + 40, 1.5);
    const b = y + h * 0.5 + px * 0.36;
    text(fmtNum(r.s / 1000), S + 90, b, px, { w: 800, align: 'right' });
    text(hour(r.at).slice(0, 5), S + 120, b, px);
    const what = r.kind === 'stop' ? `${r.name} · ${r.min} min` : r.kind === 'climb' ? `${r.name} · ${lasts(r.sec)}` : '';
    if (what) text(what, S + 262, b, px * 0.86, { w: r.kind === 'stop' ? 800 : 700, wide: 440 });
    if (r.w) {
      text(fmtNum(r.w), W - S - 120, b, px, { w: 800, align: 'right' });
      text(`${feelOf(r.w / p.ftp)}/10`, W - S, b, px, { align: 'right' });
    }
    y += h;
  });
  const f = p.food;
  text(f.per ? `Manger ${f.per} g de glucides par heure (${fmtNum(f.carbs)} g en tout)` : 'De l’eau suffit', S, H - 124, 34, { w: 800 });
  text(`Boire toutes les 15 min (${fmtNum(f.water, 1)} l en tout)${p.sun ? ` · nuit à ${hour(p.sun.down)}` : ''}`, S, H - 76, 32);
  text('Estimation CycloSim 3D', S, H - 32, 22, { w: 600, col: '#66718c' });
}
