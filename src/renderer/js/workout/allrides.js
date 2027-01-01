// One list of rides for « Mon plan » and « Historique »: what one has, the other
// shows too, and the same ride counts once. Pure.
import { dayKey } from './ftpplan.js';

const near = (a, b, part) => Math.abs(a - b) <= part * Math.max(a, b);
// x: a ride sent to the plan; r: the summary of a ride of the History
function same(x, r) {
  if (x.ride === r.id) return true;
  const strava = /^rs\d+$/.test(r.id) ? r.id.slice(2) : r.strava && r.strava.activityId;
  if (strava && x.id === `s${strava}`) return true;
  if (/^f\d+$/.test(x.id) && Math.abs(+x.id.slice(1) - Date.parse(r.createdAt) / 1000) < 180) return true;
  // (typed in, or from another device: the same day, the same length and the same time)
  return x.date === dayKey(new Date(r.createdAt)) && x.km > 0 && near(x.km * 1000, r.distance, 0.03) && near(x.min * 60, r.duration, 0.05);
}

/** Ties what was sent to its ride of the History. -> true when something changed */
export function linkSent(plan, rides) {
  const sent = (plan && plan.sent) || [], have = new Set(rides.map((r) => r.id)), used = new Set(sent.map((x) => x.ride).filter((id) => have.has(id)));
  let changed = false;
  for (const x of sent) {
    if (x.ride && have.has(x.ride)) continue;
    const r = rides.find((q) => !used.has(q.id) && same(x, q));
    if (!r) continue;
    x.ride = r.id;
    used.add(r.id);
    changed = true;
  }
  return changed;
}

/** The rides of the History that the plan was not given, as if they had been, from a day on */
export function fromHistory(plan, rides, done, from) {
  const used = new Set([...(plan.sent || []).map((x) => x.ride), ...Object.values(done).map((d) => d.ride && d.ride.id)]);
  return rides.filter((r) => !used.has(r.id) && r.duration >= 60 && dayKey(new Date(r.createdAt)) >= from).map((r) => ({
    id: `h${r.id}`, ride: r.id, own: true, bonus: true, for: '', name: r.name, date: dayKey(new Date(r.createdAt)), min: r.duration / 60, km: Math.round(r.distance / 100) / 10, up: Math.round(r.ascent || 0) || null, hr: r.avgHr || null, load: Math.round(r.tss || 0),
  }));
}

/** Those among them that can hold a record of power, beside the summaries of the History */
export const withSent = (plan, rides) => [...rides, ...fromPlan(plan, rides).filter((r) => r.curve[1])];

/** The rides that only the plan has, as summaries for the History */
export function fromPlan(plan, rides) {
  const have = new Set(rides.map((r) => r.id));
  return ((plan && plan.sent) || []).filter((x) => x.date && x.min && !(x.ride && have.has(x.ride))).map((x) => ({
    id: `plan:${x.id}`, sent: x, name: x.name || 'Sortie ajoutée au plan', createdAt: x.at ? x.at : /^f\d+$/.test(x.id) ? new Date(+x.id.slice(1) * 1000).toISOString() : new Date(`${x.date}T12:00:00`).toISOString(), distance: (x.km || 0) * 1000, duration: x.min * 60, ascent: x.up || 0, avgHr: x.hr || null, avgPower: x.power ? x.power.w : 0, tss: x.load || 0,
    ...(x.power && x.power.curve ? { curve: x.power.curve, maxPower: x.power.max, kj: x.power.kj, weightKg: x.power.kg } : { curve: {} }),
    strava: /^s\d+$/.test(x.id) ? { url: `https://www.strava.com/activities/${x.id.slice(1)}`, imported: true } : null,
  }));
}
