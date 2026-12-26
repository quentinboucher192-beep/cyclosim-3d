// The computers counted, with their user's consent (src/main/installs.js): one line for
// each, written once a day at most. The place comes from the network, rounded; the
// Internet address is not kept. Only the person who manages the server reads the list.
import { no, print, text } from './tools.js';

const DAY = 864e5, KEPT = 395 * DAY, PER_PLACE = 20, PER_DAY = 3000, SHOWN = 5000;
const ID = /^[0-9a-f]{32}$/, VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const word = (v) => (typeof v === 'string' && v ? text(v.slice(0, 80), 0, 80, 'Lieu') : null);
const tenth = (v, most) => (v != null && v !== '' && Math.abs(+v) <= most ? Math.round(+v * 10) / 10 : null);

export function installsOf({ one, all, run, now, spend }) {
  const mark = (id) => (ID.test(id || '') ? print(`install ${id}`) : no(400, 'Numéro refusé.'));
  return {
    // place: what the network says of the connection. who: its print of the day
    async count(body, place, who) {
      if (body.agreed !== true) no(400, 'Il faut l’accord de la personne.');
      if (!VERSION.test(body.version || '')) no(400, 'Version refusée.');
      const id = await mark(body.id), had = await one('SELECT seen, version FROM installs WHERE id = ?', id);
      if (had && had.version === body.version && now - had.seen < DAY / 2) return null;
      const p = place || {}, lat = tenth(p.latitude, 90), lon = tenth(p.longitude, 180), at = lat == null || lon == null ? [null, null] : [lat, lon];
      const where = [/^[A-Z]{2}$/.test(p.country || '') ? p.country : null, word(p.region), word(p.city), ...at];
      if (had) await run('UPDATE installs SET version = ?, country = ?, region = ?, town = ?, lat = ?, lon = ?, seen = ? WHERE id = ?', body.version, ...where, now, id);
      else {
        await spend(`pc ${who}`, PER_PLACE);
        await spend('pcs', PER_DAY);
        await run('DELETE FROM installs WHERE seen < ?', now - KEPT);
        await run('INSERT INTO installs (id, version, country, region, town, lat, lon, created, seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', id, body.version, ...where, now, now);
      }
      return null;
    },
    async forget(id) {
      await run('DELETE FROM installs WHERE id = ?', await mark(id));
      return null;
    },
    async list() {
      return {
        total: (await one('SELECT COUNT(*) AS n FROM installs')).n,
        installs: await all('SELECT substr(id, 1, 6) AS id, version, country, region, town, lat, lon, created, seen FROM installs ORDER BY seen DESC LIMIT ?', SHOWN),
      };
    },
  };
}
