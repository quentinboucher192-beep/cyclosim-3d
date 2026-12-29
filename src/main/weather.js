// The forecast along a route: Open-Meteo.com (CC BY 4.0, free for uses that are not
// commercial, no key). Only places rounded to about a kilometre are sent.
const { app, net } = require('electron');

const URL_ = process.env.CYCLOSIM_METEO_URL || 'https://api.open-meteo.com/v1/forecast';
const WANT = { temp: 'temperature_2m', feels: 'apparent_temperature', prob: 'precipitation_probability', rain: 'precipitation', wind: 'wind_speed_10m', dir: 'wind_direction_10m', gust: 'wind_gusts_10m', cloud: 'cloud_cover', code: 'weather_code' };
// What one sees on the road, and the clouds: asked for too, and done without when refused
const MORE = { vis: 'visibility', dew: 'dew_point_2m', low: 'cloud_cover_low', mid: 'cloud_cover_mid', high: 'cloud_cover_high' }, ALL = { ...WANT, ...MORE };

// pts: [[lat, lon], ...] -> { hours: [s], points: [{ temp: [], ... }] }, in the same order
async function along(pts, want = ALL) {
  pts = (Array.isArray(pts) ? pts : []).slice(0, 30).map((p) => [Number(p[0]), Number(p[1])]);
  if (!pts.length || pts.some((p) => !(Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180))) throw new Error('Parcours sans position.');
  const at = (i) => pts.map((p) => p[i].toFixed(2)).join(',');
  const url = `${URL_}?latitude=${at(0)}&longitude=${at(1)}&hourly=${Object.values(want).join(',')}&forecast_days=16&timeformat=unixtime&timezone=GMT&wind_speed_unit=kmh`;
  let r;
  try {
    r = await net.fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'CycloSim3D/' + app.getVersion() } });
  } catch (e) {
    throw new Error(/abort|timeout/i.test(`${e.name} ${e.message}`) ? 'le service met trop de temps à répondre.' : 'pas de réponse du service. Vérifiez la connexion Internet.');
  }
  if (r.status === 429) {
    const why = await r.text().catch(() => '');
    throw new Error(`trop de demandes depuis votre connexion Internet. Réessayez ${/daily/i.test(why) ? 'demain' : /hourly/i.test(why) ? 'dans une heure' : 'dans une minute'}.`);
  }
  if (r.status === 400 && want !== WANT) return along(pts, WANT);
  if (!r.ok) throw new Error(`le service répond ${r.status}.`);
  const got = await r.json(), list = Array.isArray(got) ? got : [got];
  if (list.length !== pts.length || !list[0].hourly || !Array.isArray(list[0].hourly.time)) throw new Error('réponse incomplète du service.');
  const n = list[0].hourly.time.length, nums = (a) => Array.from({ length: n }, (_, i) => (a && Number.isFinite(a[i]) ? a[i] : null));
  return { hours: nums(list[0].hourly.time), points: list.map((q) => ({ ...Object.fromEntries(Object.entries(ALL).map(([k, name]) => [k, nums(q.hourly && q.hourly[name])])), ground: Number.isFinite(q.elevation) ? q.elevation : null })) };
}

module.exports = { along };
