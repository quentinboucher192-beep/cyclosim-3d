// The result of the last test of the plan sets the FTP by itself, once: whatever
// the rider changes by hand afterwards is left alone.
import { api } from '../api.js';
import { state } from '../state.js';
import { toast } from '../ui/dom.js';
import { ftpFrom20min } from '../stats/power.js';
import { planOf, doneOf } from './ftpplan.js';

export async function applyTest() {
  const plan = state.settings.ftpPlan, profile = state.settings.profile;
  if (!plan || !plan.event) return;
  const done = doneOf(plan, await api.rides.list(), profile.ftp);
  const ride = planOf(plan).tests.map((s) => done[s.id] && done[s.id].ride).filter((r) => r && !r.sim && r.curve && r.curve[1200]).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
  if (!ride || plan.applied === ride.id) return;
  plan.applied = ride.id;
  const old = profile.ftp, ftp = ftpFrom20min(ride.curve[1200]);
  // (far from the present one: a test given up, or a power meter that is wrong)
  if (ftp < 0.9 * old || ftp > 1.25 * old) toast(`Le test donne une FTP de ${ftp} W, très loin de vos ${old} W : rien n’est changé. Vous pouvez l’accepter dans « Mon plan ».`, 'warn', 15000);
  else if (ftp !== old) {
    profile.ftp = ftp;
    toast(`Test réussi : FTP ${old} → ${ftp} W (${ftp > old ? '+' : '−'}${Math.abs(ftp - old)} W). Toutes les séances du home trainer sont réglées dessus.`, 'ok', 15000);
  }
  await state.save();
}
