// The rides that a member lets their clan see: the day, and only the figures they
// ticked. A ride belongs to one clan: it goes away when its author leaves it.
import { no, number, seen } from './tools.js';

export const MOST_SHOWN = 300; // rides kept for one person
const PAGE = 30;
// key: [least, most, what it is called when it is refused]
const FIGURES = {
  km: [0, 3000, 'Distance'], sec: [0, 1e6, 'Durée'], up: [0, 60000, 'Dénivelé'], kmh: [0, 120, 'Vitesse'], watts: [0, 2000, 'Puissance'], np: [0, 2000, 'Puissance normalisée'],
  wkg: [0, 30, 'W/kg'], max: [0, 4000, 'Puissance maximale'], kj: [0, 60000, 'Énergie'], hr: [20, 260, 'Fréquence cardiaque'], prs: [0, 1000, 'Records'],
};
const round = (v) => Math.round(v * 100) / 100;

// Only what is known here is kept; a figure that is missing was not ticked
function statsOf(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) no(400, 'Sortie illisible.');
  const out = {};
  for (const [k, [lo, hi, what]] of Object.entries(FIGURES)) if (v[k] != null) out[k] = round(number(v[k], lo, hi, what));
  if (v.zones != null) {
    if (!Array.isArray(v.zones) || v.zones.length > 8) no(400, 'Zones refusées.');
    out.zones = v.zones.map((z) => Math.round(number(z, 0, 1e6, 'Zones')));
  }
  if (v.name != null) {
    try {
      out.name = seen(v.name, 1, 80, 'Nom du parcours');
    } catch {
      /* (a name that cannot be shown: the ride goes without it) */
    }
  }
  return JSON.stringify(out);
}

export function ridesOf({ one, all, batch, run, spend, now, me, body = {}, url = null, id = null }) {
  const drop = (member) => [['DELETE FROM shown WHERE member = ?', member]];
  const counts = async () => new Map((await all('SELECT s.member, COUNT(*) AS n FROM shown s JOIN members m ON m.id = s.member AND m.clan = s.clan WHERE s.clan = ? GROUP BY s.member', me.clan)).map((x) => [x.member, x.n]));

  async function serve(at) {
    switch (at) {
      case 'POST rides': { // { rides: [{ mark, day, stats }], gone: [marks] }
        if (!me.clan) no(409, 'Rejoignez d’abord un clan.');
        const list = Array.isArray(body.rides) ? body.rides : [], gone = Array.isArray(body.gone) ? body.gone : [];
        if (list.length > 40 || gone.length > 400) no(400, 'Trop de sorties en un envoi.');
        const mark = (v) => (typeof v === 'string' && /^[0-9a-f]{16,64}$/.test(v) ? v : no(400, 'Sortie refusée.'));
        const puts = list.map((r) => {
          if (!r || !/^20\d\d-\d\d-\d\d$/.test(r.day)) no(400, 'Date refusée.');
          return ['INSERT INTO shown (member, mark, clan, day, stats, created) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (member, mark) DO UPDATE SET clan = excluded.clan, day = excluded.day, stats = excluded.stats', me.id, mark(r.mark), me.clan, r.day, statsOf(r.stats), now];
        });
        await spend(`${me.id} rides`, 300);
        await batch([
          ['DELETE FROM shown WHERE member = ? AND (clan <> ? OR mark IN (SELECT value FROM json_each(?)))', me.id, me.clan, JSON.stringify(gone.map(mark))],
          ...puts,
          ['DELETE FROM shown WHERE member = ? AND mark NOT IN (SELECT mark FROM shown WHERE member = ? ORDER BY day DESC, created DESC LIMIT ?)', me.id, me.id, MOST_SHOWN],
        ]);
        return { kept: (await one('SELECT COUNT(*) AS n FROM shown WHERE member = ?', me.id)).n };
      }
      case 'DELETE rides': // all of mine
        await run('DELETE FROM shown WHERE member = ?', me.id);
        return null;
      case 'GET rides/:': { // those of a member of my clan (or mine), as they are shown
        const page = Math.max(0, Math.min(20, Math.round(+url.searchParams.get('page')) || 0));
        const who = me.clan && (await one('SELECT id, name, shirt FROM members WHERE id = ? AND clan = ?', id, me.clan));
        if (!who) no(404, 'Cette personne n’est pas dans votre clan.');
        const list = await all('SELECT day, stats FROM shown WHERE member = ? AND clan = ? ORDER BY day DESC, created DESC LIMIT ? OFFSET ?', id, me.clan, PAGE + 1, page * PAGE);
        return { who, rides: list.slice(0, PAGE).map((r) => ({ day: r.day, ...JSON.parse(r.stats) })), more: list.length > PAGE };
      }
    }
    return undefined;
  }
  return { serve, drop, counts, mine: () => all('SELECT day, stats, created FROM shown WHERE member = ?', me.id) };
}
