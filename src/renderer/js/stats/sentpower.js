// The watts of the rides that only « Mon plan » has (Strava with a power meter, files of a
// watch): their best powers are kept with them, so that they make records as those of the
// History do. Watts that were not measured never come here.
import { api } from '../api.js';
import { state } from '../state.js';
import { weightAt } from '../io/stravaimport.js';
import { powerCurve } from './power.js';
import { getRun } from './outside.js';
import { zonesOf } from './zones.js';

/** One value a second: up to 10 s without a point are filled, a longer stop is left out (as io/stravaimport.js) */
export function everySecond(time, watts) {
  const out = [], w = (i) => Math.max(0, +watts[i] || 0);
  let last = -1;
  for (let i = 0; i < time.length; i++) {
    const gap = last < 0 ? 1 : time[i] - time[last];
    if (!(gap > 0)) continue;
    if (gap <= 10) for (let k = 1; k < gap; k++) out.push(Math.round(w(last) + ((w(i) - w(last)) * k) / gap));
    out.push(Math.round(w(i)));
    last = i;
  }
  return out;
}

/** What a ride keeps of its watts { max, kj, curve, kg }, or null without any. date: of the ride */
export function bestsOf(time, watts, date) {
  if (!time || !watts || time.length < 30 || !watts.some((v) => v > 0)) return null;
  const all = everySecond(time, watts);
  return { max: all.reduce((a, b) => Math.max(a, b), 0), kj: Math.round(all.reduce((a, b) => a + b, 0) / 1000), curve: powerCurve(all).curve, kg: weightAt(state.settings.profile, date) || null };
}

/** The same for a file, with its mean and its zones: what a ride of Strava has already */
export function powerOfFile(time, watts, date, ftp) {
  const best = bestsOf(time, watts, date);
  if (!best || !(ftp > 0)) return null;
  const all = everySecond(time, watts);
  return { w: Math.round(all.reduce((a, b) => a + b, 0) / all.length), ftp, zones: zonesOf({ power: all, t: all.map((_, i) => i) }, ftp), ...best };
}

const asked = new Set(); // (not twice while the application is open)

/** Rides sent before their best powers were kept: read again from what is on this computer, else from Strava.
 *  -> the number of rides completed */
export async function completeSent({ stop = () => false } = {}) {
  const sent = () => ((state.settings.ftpPlan || {}).sent || []), here = new Map((await api.outside.list().catch(() => [])).map((m) => [m.id, m]));
  let done = 0, strava = null, rate = null;
  for (const id of sent().filter((x) => !x.ride && !(x.power && x.power.curve) && !asked.has(x.id) && (x.power || here.has(`out-${x.id}`))).map((x) => x.id)) {
    if (stop()) break;
    const x = sent().find((q) => q.id === id), date = x && (x.at || `${x.date}T12:00:00`), run = here.get(`out-${id}`);
    if (!x) continue;
    let best = null, S = null;
    if (run && !run.est) {
      S = await getRun(run.id).then((d) => d && d.samples).catch(() => null);
      if (S && S.power) best = bestsOf(S.t, S.power, date);
    }
    if (!best && x.power && /^s\d+$/.test(id)) {
      if (!strava) strava = await api.strava.status().catch(() => ({}));
      if (!strava.connected || (rate && (rate.left15 < 8 || (rate.leftDay != null && rate.leftDay < 40)))) continue;
      try {
        const r = await api.strava.activityStreams(id.slice(1));
        rate = r.rate || rate;
        best = bestsOf(r.streams.time, r.streams.watts, date);
      } catch (e) {
        console.warn('watts of a ride of the plan', e);
        if (/429|limite/i.test(e.message)) break;
        continue; // (without a network: asked for again later)
      }
    }
    asked.add(id);
    // (the plan may have been changed while this was read)
    const now = sent().find((q) => q.id === id);
    if (!best || !now) continue;
    now.power = now.power ? { ...now.power, ...best } : S ? powerOfFile(S.t, S.power, date, state.settings.profile.ftp) : null;
    if (now.power) done++;
    else delete now.power;
  }
  if (done) await state.save();
  return done;
}
