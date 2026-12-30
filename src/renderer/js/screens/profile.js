// "Profil" screen: rider data (weight, FTP, HR max…), weight history,
// training zones and avatar colours.
import { state, riderLook } from '../state.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum, dateFormat } from '../ui/format.js';
import { ZONES } from '../workout/workout.js';
import { LineChart, SERIES } from '../ui/statcharts.js';
import { loadRideMetas, inPeriod, recordsOf } from '../stats/records.js';
import { ftpFrom20min } from '../stats/power.js';
import { withSent } from '../workout/allrides.js';
import { RiderPreview } from '../world/preview.js';
import { mountGarage } from './garage.js';
import { mountBikes } from './mybikes.js';
import { mountClanShow } from './clanshow.js';
import { BIKES, paint, shedOf } from '../stats/parts.js';

export const SKIN_TONES = [
  ['#f3d0b5', 'Très clair'],
  ['#e0b18f', 'Clair'],
  ['#c68e63', 'Mat'],
  ['#9a6340', 'Foncé'],
  ['#6b4129', 'Très foncé'],
];

const HR_ZONES = [
  { name: 'Z1 Récupération', lo: 50, hi: 60 },
  { name: 'Z2 Endurance', lo: 60, hi: 70 },
  { name: 'Z3 Tempo', lo: 70, hi: 80 },
  { name: 'Z4 Seuil', lo: 80, hi: 90 },
  { name: 'Z5 Maximal', lo: 90, hi: 100 },
];

let chart = null;
let preview = null; // (kept from one visit to the next)
let visit = 0; // what is still awaited is for nobody when the screen changes

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dayLong = dateFormat({ day: 'numeric', month: 'long', year: 'numeric' }), dayShort = dateFormat({ day: 'numeric', month: 'short' });
const dateFr = (iso, long = false) => (long ? dayLong : dayShort)(iso + 'T12:00:00');

// Adds / replaces the weigh-in of `date` and keeps the profile weight equal
// to the most recent one.
export function logWeight(kg, date = today()) {
  const P = state.settings.profile;
  const log = (P.weightLog || []).filter((e) => e.date !== date);
  log.push({ date, kg: Math.round(kg * 10) / 10 });
  log.sort((a, b) => a.date.localeCompare(b.date));
  P.weightLog = log;
  P.weightKg = log[log.length - 1].kg;
}

export function dispose() {
  visit++;
  if (chart) chart.dispose();
  chart = null;
  if (preview) preview.detach();
}

// A ride or a replay starts: the graphics card is for it.
export function release() {
  const p = preview;
  preview = null;
  if (p) p.dispose();
}

export async function render(root) {
  dispose();
  const mine = visit;
  const S = state.settings;
  const P = S.profile;
  if (!P.weightLog || !P.weightLog.length) {
    logWeight(P.weightKg);
    await state.save();
  }
  let ftpEst = null, w20 = null;
  try {
    w20 = recordsOf(inPeriod(withSent(state.settings.ftpPlan, await loadRideMetas()), '90'))[1200]?.w || null;
    ftpEst = ftpFrom20min(w20);
  } catch {
    /* no rides yet */
  }
  if (mine !== visit) return;
  const log = P.weightLog;
  const first = log[0], last = log[log.length - 1];
  const delta = last.kg - first.kg;

  root.innerHTML = `
    <header class="page-head"><div><h1>Profil</h1><p class="muted">Votre poids et votre FTP servent au calcul des W/kg, de la vitesse en montée et des zones d’entraînement.</p></div></header>
    <div class="settings">
      <section class="card pad">
        <h3>${icon('user')} Cycliste</h3>
        <div class="form">
          <label>Nom<input class="input" data-p="name"></label>
          <label>Poids (kg)<input class="input" type="number" step="0.1" min="30" max="200" data-p="weightKg" id="pWeight"></label>
          <label>FTP (W)<input class="input" type="number" step="1" min="50" max="600" data-p="ftp"></label>
          <label>FC max (bpm)<input class="input" type="number" step="1" min="100" max="230" data-p="maxHr"></label>
          <label>Poids du vélo (kg)<input class="input" type="number" step="0.1" min="4" max="30" data-p="bikeKg"></label>
        </div>
        <div class="stat-tiles small-tiles">
          <div class="stat"><label>FTP</label><b id="dWkg">${fmtNum(P.ftp / P.weightKg, 2)}<small>W/kg</small></b></div>
          <div class="stat"><label>Poids total</label><b id="dTotal">${fmtNum(P.weightKg + P.bikeKg, 1)}<small>kg</small></b></div>
        </div>
        <div class="notice">${icon('target', 20)}<div class="grow">${ftpEst
          ? `FTP estimée d’après vos sorties : <b>${ftpEst} W</b> (95 % de votre meilleur 20 min des 90 derniers jours, ${w20} W).`
          : 'Votre FTP pourra être estimée après une sortie avec 20 minutes d’effort soutenu (onglet Statistiques).'}</div>
          ${ftpEst && ftpEst !== P.ftp ? `<button class="btn sm" id="applyFtp">Utiliser ${ftpEst} W</button>` : ''}</div>
      </section>

      <section class="card pad">
        <h3>${icon('scale')} Suivi du poids</h3>
        <div class="row gap wrap">
          <label class="inline-label">Date<input class="input" type="date" id="wDate" value="${today()}" max="${today()}"></label>
          <label class="inline-label">Poids (kg)<input class="input num" type="number" step="0.1" min="30" max="200" id="wKg" value="${P.weightKg}"></label>
          <button class="btn primary" id="wAdd" style="align-self:flex-end">${icon('plus')} Ajouter la pesée</button>
        </div>
        <p class="muted small">${log.length > 1
          ? `${delta === 0 ? 'Stable' : (delta > 0 ? '+' : '−') + fmtNum(Math.abs(delta), 1) + ' kg'} depuis le ${dateFr(first.date, true)} (${log.length} pesées).`
          : 'Ajoutez vos pesées pour suivre l’évolution de votre poids.'}</p>
        <div id="wChart"></div>
        <div class="list weight-list">${log.slice().reverse().slice(0, 6).map((e) => `
          <div class="list-row"><span>${dateFr(e.date, true)}</span><b>${fmtNum(e.kg, 1)} kg</b>
          ${log.length > 1 ? `<button class="icon-btn" data-del="${esc(e.date)}" title="Supprimer cette pesée">${icon('trash', 14)}</button>` : '<span></span>'}</div>`).join('')}</div>
      </section>

      <section class="card pad cw-box" id="clanShow"></section>

      <section class="card pad ga-box" id="garage"></section>

      <section class="card pad">
        <h3>${icon('bolt')} Zones de puissance <span class="muted small">(FTP ${P.ftp} W)</span></h3>
        <table class="zone-table"><tbody>${ZONES.map((z, i) => {
          const lo = i ? ZONES[i - 1].max : 0;
          const range = z.max === Infinity ? `> ${Math.round((lo / 100) * P.ftp)} W` : `${Math.round((lo / 100) * P.ftp)} – ${Math.round((z.max / 100) * P.ftp) - 1} W`;
          return `<tr><td><i class="swatch" style="background:${z.color}"></i>${esc(z.name)}</td><td class="num">${range}</td><td class="num muted">${z.max === Infinity ? `> ${lo} %` : `${lo} – ${z.max} %`}</td></tr>`;
        }).join('')}</tbody></table>
      </section>

      <section class="card pad">
        <h3>${icon('heart')} Zones cardiaques <span class="muted small">(FC max ${P.maxHr} bpm)</span></h3>
        <table class="zone-table"><tbody>${HR_ZONES.map((z) => `<tr><td>${esc(z.name)}</td><td class="num">${Math.round((z.lo / 100) * P.maxHr)} – ${Math.round((z.hi / 100) * P.maxHr)} bpm</td><td class="num muted">${z.lo} – ${z.hi} %</td></tr>`).join('')}</tbody></table>
      </section>

      <section class="card pad">
        <h3>${icon('bike')} Apparence en 3D</h3>
        <div class="mb-box" id="myBikes"></div>
        <div class="look-grid">
          <div class="form">
            <label>Couleur du maillot<input class="input color" type="color" data-p="jersey"></label>
            <label>Couleur du casque<input class="input color" type="color" data-p="helmet"></label>
            <label>Couleur du vélo<input class="input color" type="color" data-p="bike"></label>
            <div class="inline-label">Teint de peau
              <div class="skin-row" role="radiogroup" aria-label="Teint de peau">${SKIN_TONES.map(([c, n]) => `<button type="button" class="skin-swatch${P.skin === c ? ' on' : ''}" role="radio" aria-checked="${P.skin === c}" data-skin="${c}" title="${esc(n)}" aria-label="${esc(n)}" style="background:${c}"></button>`).join('')}</div>
            </div>
            <p class="muted small">La posture sur le vélo suit le réglage «&nbsp;Position sur le vélo&nbsp;» (Réglages › Simulation). En course, le cycliste passe en bas du cintre au-delà de 41 km/h et se met en danseuse dans les pentes raides.</p>
          </div>
          <div class="preview-box" id="riderPreview"><span class="preview-hint">Glisser pour tourner</span><span class="muted small">Aperçu 3D en préparation…</span></div>
        </div>
      </section>
    </div>`;
  void mountClanShow(root.querySelector('#clanShow'), () => mine === visit).catch((e) => console.warn('clan', e));
  loadRideMetas().then((l) => mine === visit && mountGarage(root.querySelector('#garage'), l)).catch((e) => console.warn('garage', e));

  root.querySelectorAll('[data-p]').forEach((inp) => {
    inp.value = String(inp.dataset.p === 'bike' ? riderLook().bike : P[inp.dataset.p]);
    inp.onchange = async () => {
      let v = inp.value;
      if (inp.type === 'number') {
        v = parseFloat(v);
        if (!Number.isFinite(v)) return (inp.value = P[inp.dataset.p]);
        v = Math.max(+inp.min, Math.min(+inp.max, v));
        inp.value = v;
      }
      if (inp.dataset.p === 'weightKg') logWeight(v);
      else if (inp.dataset.p === 'bike' && shedOf(state.settings).on !== BIKES[0].id) paint(state.settings, shedOf(state.settings).on, v);
      else P[inp.dataset.p] = v;
      await state.save();
      if (preview && ['jersey', 'helmet', 'bike'].includes(inp.dataset.p)) preview.setLook(riderLook());
      if (['weightKg', 'ftp', 'maxHr', 'bikeKg'].includes(inp.dataset.p)) render(root);
    };
  });
  root.querySelector('#wAdd').onclick = async () => {
    const kg = parseFloat(root.querySelector('#wKg').value);
    const date = root.querySelector('#wDate').value || today();
    if (!Number.isFinite(kg) || kg < 30 || kg > 200) return toast('Poids invalide (30 à 200 kg)', 'warn');
    if (date > today()) return toast('La date ne peut pas être dans le futur', 'warn');
    logWeight(kg, date);
    await state.save();
    toast(`Pesée enregistrée : ${fmtNum(kg, 1)} kg`, 'ok');
    render(root);
  };
  root.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    P.weightLog = P.weightLog.filter((e) => e.date !== b.dataset.del);
    P.weightKg = P.weightLog[P.weightLog.length - 1].kg;
    await state.save();
    render(root);
  }));
  const ab = root.querySelector('#applyFtp');
  if (ab) ab.onclick = async () => {
    P.ftp = ftpEst;
    await state.save();
    toast(`FTP mise à jour : ${ftpEst} W`, 'ok');
    render(root);
  };

  root.querySelectorAll('[data-skin]').forEach((b) => (b.onclick = async () => {
    P.skin = b.dataset.skin;
    await state.save();
    root.querySelectorAll('[data-skin]').forEach((x) => {
      x.classList.toggle('on', x === b);
      x.setAttribute('aria-checked', String(x === b));
    });
    if (preview) preview.setLook(riderLook());
  }));
  // live colour preview while the picker is open
  root.querySelectorAll('input[type=color][data-p]').forEach((inp) => (inp.oninput = () => {
    if (preview) preview.setLook({ ...riderLook(), [inp.dataset.p]: inp.value });
  }));
  // (each bike keeps its own paint)
  mountBikes(root.querySelector('#myBikes'), () => {
    root.querySelector('[data-p=bike]').value = riderLook().bike;
    if (preview) preview.setLook(riderLook());
  });
  const pv = root.querySelector('#riderPreview');
  preview = preview || new RiderPreview((e) => {
    console.warn('rider preview unavailable', e);
    release();
    document.getElementById('riderPreview').innerHTML = '<span class="muted small">Aperçu 3D indisponible sur cette machine</span>';
  });
  preview.attach(pv, riderLook(), pv.querySelector('.muted'));

  const t = (e) => +new Date(e.date + 'T12:00:00');
  chart = new LineChart(root.querySelector('#wChart'), {
    height: 200,
    zero: false,
    xTicks: log.map(t),
    xFmt: dayShort,
    tipTitle: dayLong,
    yFmt: (v) => fmtNum(v, Number.isInteger(v) ? 0 : 1),
    yUnit: 'kg',
  });
  chart.setData([{ name: 'Poids', color: SERIES[0], points: log.map((e) => [t(e), e.kg]) }]);
}
