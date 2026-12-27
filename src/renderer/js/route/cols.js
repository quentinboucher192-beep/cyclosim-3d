// The climbs of the application (tab « Cols » of Parcours): real roads of France.
//
// Difficulty: every kilometre counts its gradient squared (km × %²), so that a long
// climb and a steep one can be compared: 10 km at 8 % are worth 640 points, 20 km at
// 5 % are worth 500. It is our own scale, not the one of any race.
import { CLASSICS } from './classics.js';
import { DATA } from './colsdata.js';

const LIMITS = [['HC', 780], ['1', 450], ['2', 250], ['3', 120], ['4', 0]];
export const CATS = LIMITS.map(([c]) => c);
export const catName = (c) => (c === 'HC' ? 'Hors catégorie' : c === '1' ? '1re catégorie' : `${c}e catégorie`);
export const catOf = (score) => LIMITS.find(([, n]) => score >= n)[0];

const A = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_', AT = new Map([...A].map((c, i) => [c, i]));
// Positions as text: [lat, lon, altitude], each as its change from the one before
export function encode(pts) {
  const last = [0, 0, 0];
  let out = '';
  for (const p of pts) {
    [p[0] * 1e6, p[1] * 1e6, p[2] * 10].map(Math.round).forEach((v, k) => {
      const dv = v - last[k];
      let n = dv < 0 ? -dv * 2 - 1 : dv * 2;
      last[k] = v;
      do {
        const c = n % 32;
        n = Math.floor(n / 32);
        out += A[c + (n ? 32 : 0)];
      } while (n);
    });
  }
  return out;
}
function decode(d) {
  const out = [], p = [0, 0, 0];
  for (let i = 0, k = 0; i < d.length; ) {
    let n = 0, f = 1, c;
    do {
      c = AT.get(d[i++]);
      n += (c % 32) * f;
      f *= 32;
    } while (c >= 32);
    p[k] += n % 2 ? -(n + 1) / 2 : n / 2;
    if (++k === 3) {
      out.push([p[0] / 1e6, p[1] / 1e6, p[2] / 10]);
      k = 0;
    }
  }
  return out;
}

const OLD = new Map(CLASSICS.map((c) => [c.id, c]));
export const COLS = DATA.map(({ d, ...c }) => ({ ...c, from: `depuis ${c.from}`, cat: catOf(c.score), first: OLD.has(c.id), points: () => (d ? decode(d) : OLD.get(c.id).points()) }));
export const MASSIFS = [...new Set(COLS.map((c) => c.massif))].sort((a, b) => a.localeCompare(b, 'fr'));
const BY = new Map();
const rank = () => {
  [...COLS].sort((a, b) => b.score - a.score).forEach((c, i) => (c.rank = i + 1));
  BY.clear();
  COLS.forEach((c) => BY.set(c.id, c));
};
rank();
export const colOf = (id) => BY.get(id) || null;
export const nameOf = (c) => (c.from ? `${c.name} (${c.from})` : c.name);

/** The climbs the rider made on the map (state.settings.myCols), among the others */
export function setMine(list) {
  for (let i = COLS.length; i--; ) if (COLS[i].mine) COLS.splice(i, 1);
  for (const { d, ...c } of list || []) COLS.push({ ...c, mine: true, from: c.from ? `depuis ${c.from}` : '', cat: catOf(c.score), first: false, points: () => decode(d) });
  rank();
}
