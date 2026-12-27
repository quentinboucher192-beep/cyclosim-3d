// At the launch: the ride that was cut can be taken up again where it was.
import { app } from '../ctx.js';
import { esc, modal, toast } from './dom.js';
import { icon } from './icons.js';
import { fmtKm, fmtTime } from './format.js';
import { cutRide, keepRide, roadOf } from '../ride/journal.js';
import { openRideDetails } from '../screens/ridedetail.js';

const ago = (ms) => {
  const m = Math.round(ms / 60000);
  return m < 2 ? 'à l’instant' : m < 90 ? `il y a ${m} minutes` : m < 2880 ? `il y a ${Math.round(m / 60)} heures` : `il y a ${Math.round(m / 1440)} jours`;
};
let ride = null, busy = false;

function banner() {
  const el = document.getElementById('resumeBanner');
  if (!el) return;
  el.hidden = !ride;
  if (!ride) return void (el.textContent = '');
  el.innerHTML = `<b>Sortie à reprendre</b><span class="small">${esc(ride.head.route.name)}, ${fmtKm(ride.st.s, 1)}</span><button class="btn primary sm">${icon('play', 14)} Reprendre</button>`;
  el.querySelector('button').onclick = ask;
}

export async function offerResume() {
  ride = await cutRide();
  banner();
  if (ride) ask();
}
// (a new ride writes over the old one: it is saved before)
export async function keepCut() {
  if (!ride || busy) return;
  busy = true;
  try {
    const doc = await keepRide(ride);
    ride = null;
    toast(`La sortie interrompue (« ${doc.name} ») est enregistrée dans l’historique.`, 'ok', 8000);
  } catch (e) {
    console.warn('resume', e);
  }
  busy = false;
  banner();
}

function ask() {
  const r = ride, m = modal({
    title: 'Reprendre votre sortie ?',
    content: `<p>Votre sortie s’est arrêtée avant la fin, ${ago(Date.now() - r.at)}. Rien n’est perdu.</p>
      <div class="summary-grid"><div><label>Parcours</label><b class="sm">${esc(r.head.route.name)}</b></div><div><label>Arrêtée à</label><b>${fmtKm(r.st.s, 1)}</b></div><div><label>Temps</label><b>${fmtTime(r.st.elapsed)}</b></div></div>
      ${r.head.workout ? `<p class="muted small">La séance « ${esc(r.head.workout.name)} » reprend à la même étape.</p>` : ''}
      ${r.head.others ? '<p class="muted small">Les adversaires, eux, ne reviennent pas : la fin se roule sans eux.</p>' : ''}
      <p class="error" id="rsWhy" hidden></p>
      <div class="row end gap wrap" style="margin-top:16px"><button class="btn" id="rsKeep">${icon('check', 16)} La terminer ici</button><button class="btn primary" id="rsGo">${icon('play', 16)} Reprendre au même endroit</button></div>`,
  });
  const $ = (q) => m.body.querySelector(q), why = (t) => {
    $('#rsWhy').hidden = false;
    $('#rsWhy').textContent = t;
  };
  $('#rsGo').onclick = async () => {
    if (!app.devices.hasPowerSource) {
      m.close();
      app.navigate('devices');
      return void toast('Connectez votre home trainer, puis touchez « Reprendre » dans le menu de gauche.', 'warn', 9000);
    }
    if (busy) return;
    busy = true;
    try {
      const { routeDoc, route } = await roadOf(r);
      m.close();
      ride = null;
      banner();
      app.openRide({ routeDoc, route, pathOpts: r.head.pathOpts, workout: r.head.workout, erg: r.st.erg, resume: r });
    } catch (e) {
      why(e.message);
    }
    busy = false;
  };
  $('#rsKeep').onclick = async () => {
    if (busy) return;
    busy = true;
    try {
      const doc = await keepRide(r);
      ride = null;
      banner();
      m.close();
      openRideDetails(doc.id);
    } catch (e) {
      why(e.message);
    }
    busy = false;
  };
}
// Back from a ride whose loading was given up: it can still be taken up
export const lookAgain = async () => {
  ride = await cutRide();
  banner();
};
