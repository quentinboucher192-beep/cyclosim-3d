// Clan against clan, one season a month. On each segment of the routes for everybody,
// a clan is represented by the best passage of its riders this month: 5 points for
// the first clan, 3 for the second, 2 for the third, 1 for the others, as soon as two
// clans rode there. A passage counts for the clan its rider was in when it was sent.
const POINTS = 'CASE r WHEN 1 THEN 5 WHEN 2 THEN 3 WHEN 3 THEN 2 ELSE 1 END', GRACE = 2; // days: a ride of the 31st may be sent on the 2nd

export const monthOf = (t) => new Date(t).toISOString().slice(0, 7);
const before = (month) => monthOf(Date.parse(`${month}-01T00:00:00Z`) - 864e5);

export function seasonOf({ one, all, run, batch, now }) {
  const month = monthOf(now), last = before(month), late = new Date(now).getUTCDate() <= GRACE;
  const open = JSON.stringify(late ? [month, last] : [month]), today = new Date(now + 864e5).toISOString().slice(0, 10); // (it is tomorrow already somewhere)
  // The best passages of these segments that are not there yet; a better one takes the place
  const add = (segments, clan = null) => [
    `INSERT INTO season (month, segment, clan, member, ms, created) SELECT substr(day, 1, 7), segment, clan, member, MIN(ms), created FROM efforts WHERE segment IN (SELECT value FROM json_each(?)) AND clan ${clan ? '= ?' : 'IS NOT NULL'} AND doubt IS NULL AND substr(day, 1, 7) IN (SELECT value FROM json_each(?)) AND day <= ? GROUP BY substr(day, 1, 7), segment, clan ON CONFLICT (month, segment, clan) DO UPDATE SET member = excluded.member, ms = excluded.ms, created = excluded.created WHERE excluded.ms < season.ms`,
    JSON.stringify(segments), ...(clan ? [clan] : []), open, today,
  ];
  // What this rider brought is taken back: the next one of the clan takes the place
  // -> [what to do before the passages go, what to do after]
  async function without(member, segments = null) {
    const list = segments || (await all('SELECT DISTINCT segment FROM season WHERE member = ?', member)).map((x) => x.segment);
    return [[['DELETE FROM season WHERE member = ? AND segment IN (SELECT value FROM json_each(?))', member, JSON.stringify(list)]], list.length ? [add(list)] : []];
  }

  const count = (m) => batch([
    ['DELETE FROM standings WHERE month = ?', m],
    [`INSERT INTO standings (month, clan, name, tag, look, points, held, riders, place) SELECT ?, t.clan, c.name, c.tag, c.look, t.points, t.held, t.riders, RANK() OVER (ORDER BY t.points DESC, t.held DESC, t.riders) FROM (SELECT clan, SUM(${POINTS}) AS points, SUM(r = 1) AS held, COUNT(DISTINCT member) AS riders FROM (SELECT x.clan, x.member, RANK() OVER (PARTITION BY x.segment ORDER BY x.ms) AS r, COUNT(*) OVER (PARTITION BY x.segment) AS n FROM season x JOIN segments s ON s.id = x.segment JOIN routes o ON o.id = s.route AND o.clan IS NULL JOIN clans k ON k.id = x.clan AND k.kind <> 'private' WHERE x.month = ?) WHERE n > 1 GROUP BY clan) t JOIN clans c ON c.id = t.clan`, m, m],
  ]);
  // Counted again when somebody looks, every few minutes at most (less often when there is much to read)
  async function fresh() {
    const key = 'season', was = await one('SELECT value FROM settings WHERE key = ?', key), [m, at, wait] = was ? was.value.split(' ') : ['', 0, 0];
    if (m === month && now - at < +wait) return +at;
    const n = (await one('SELECT COUNT(*) AS n FROM season WHERE month = ?', month)).n, value = `${month} ${now} ${n > 3000 ? 36e5 : 3 * 6e4}`;
    // (one request only does it)
    const mine = was ? await run('UPDATE settings SET value = ? WHERE key = ? AND value = ?', value, key, was.value) : await run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT DO NOTHING', key, value);
    if (!mine) return +at || now;
    if (m !== month) for (const x of await all('SELECT DISTINCT month FROM season WHERE month < ? ORDER BY month', month)) await count(x.month);
    else if (late) await count(last);
    await count(month);
    if (!late) await run('DELETE FROM season WHERE month < ?', month);
    return now;
  }
  async function serve(at, { me, url }) {
    if (at !== 'GET season') return undefined;
    const when = await fresh(), asked = url.searchParams.get('month'), m = /^20\d\d-\d\d$/.test(asked || '') ? asked : month;
    const plain = (r) => ({ ...r, look: JSON.parse(r.look) }), COLS = 'clan AS id, name, tag, look, points, held, riders, place';
    const rows = (await all(`SELECT ${COLS} FROM standings WHERE month = ? ORDER BY place, name LIMIT 100`, m)).map(plain), mine = me.clan && (await one(`SELECT ${COLS} FROM standings WHERE month = ? AND clan = ?`, m, me.clan));
    return {
      month: m, now: month, counted: when, rows, mine: mine ? plain(mine) : null,
      months: (await all('SELECT DISTINCT month FROM standings ORDER BY month DESC LIMIT 24')).map((x) => x.month),
      segments: me.clan && m === month ? await all('SELECT x.segment, s.name, o.id AS route, o.name AS routeName, x.ms, (SELECT COUNT(*) FROM season y JOIN clans k ON k.id = y.clan AND k.kind <> \'private\' WHERE y.month = x.month AND y.segment = x.segment AND y.ms < x.ms) + 1 AS place, (SELECT COUNT(*) FROM season y JOIN clans k ON k.id = y.clan AND k.kind <> \'private\' WHERE y.month = x.month AND y.segment = x.segment) AS clans, m.name AS rider FROM season x JOIN segments s ON s.id = x.segment JOIN routes o ON o.id = s.route AND o.clan IS NULL JOIN members m ON m.id = x.member WHERE x.month = ? AND x.clan = ? ORDER BY clans > 1 DESC, place, x.created DESC LIMIT 60', month, me.clan) : [],
    };
  }
  // Who holds each segment of a route now
  const holders = async (route) => {
    const out = {};
    for (const r of await all("SELECT x.segment, x.ms, k.name, k.tag, k.look FROM segments s JOIN season x ON x.segment = s.id AND x.month = ? JOIN clans k ON k.id = x.clan AND k.kind <> 'private' WHERE s.route = ? ORDER BY x.ms", month, route)) out[r.segment] ||= { name: r.name, tag: r.tag, look: JSON.parse(r.look), ms: r.ms };
    return out;
  };
  return { add, without, serve, holders, fresh };
}
