// "Appareils" screen: Bluetooth pairing of the trainer and sensors.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { ROLES } from '../ble/devices.js';
import { esc, toast, modal } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum } from '../ui/format.js';
import { voiceCard } from './voicecard.js';
import { screensCard } from '../ui/screens.js';
import { resistanceGauge, paintResistance } from '../ui/resistance.js';

const KIND_LABEL = { ftms: 'FTMS (pente + ERG)', fec: 'Tacx FE-C (pente + ERG)', wahoo: 'Wahoo (pente + ERG)', cps: 'Puissance seule', csc: 'Cadence', hrm: 'Cardio', sim: 'Simulateur' };
const STATUS_LABEL = { connected: 'Connecté', connecting: 'Connexion…', reconnecting: 'Reconnexion…', disconnected: 'Non connecté' };

// Our own device chooser (Electron forwards the scan results to the UI).
function openPicker(role, rememberName, onAcceptAll) {
  let chosen = false;
  const m = modal({
    title: `Choisir : ${ROLES[role].label}`,
    content: `<p class="muted">Recherche en cours… ${role === 'hr' ? 'Mettez la ceinture, ou lancez la diffusion de la fréquence cardiaque sur la montre.' : 'Pédalez quelques secondes pour réveiller le home trainer / capteur.'}</p>
      <div class="list" id="btList"><div class="spinner"></div></div>
      <div class="row between" style="margin-top:12px"><a href="#" id="all" class="small">Afficher tous les appareils Bluetooth</a><button class="btn ghost" id="cancel">Annuler</button></div>`,
    onClose: () => {
      if (!chosen) api.bt.select('');
      off();
    },
  });
  const listEl = m.body.querySelector('#btList');
  const off = api.bt.onDevices((list) => {
    const auto = rememberName && list.find((d) => d.name === rememberName);
    if (auto && !chosen) {
      chosen = true;
      api.bt.select(auto.id);
      m.close();
      return;
    }
    const named = list.filter((d) => d.name);
    listEl.innerHTML = named.length
      ? named.map((d) => `<div class="list-row"><div><b>${esc(d.name)}</b><div class="muted small">${esc(d.id)}</div></div><button class="btn primary sm" data-id="${esc(d.id)}">Connecter</button></div>`).join('')
      : '<div class="spinner"></div>';
    listEl.querySelectorAll('button[data-id]').forEach((b) => {
      b.onclick = () => {
        chosen = true;
        api.bt.select(b.dataset.id);
        m.close();
      };
    });
  });
  m.body.querySelector('#cancel').onclick = () => m.close();
  m.body.querySelector('#all').onclick = (e) => {
    e.preventDefault();
    m.close();
    setTimeout(onAcceptAll, 100);
  };
  return { close: () => { chosen = true; m.close(); } };
}

export async function connectRole(role, { acceptAll = false, auto = false } = {}) {
  const d = app.devices;
  if (!d.available) {
    toast('Bluetooth indisponible : activez le Bluetooth de l’ordinateur (Windows 10/11 requis).', 'error', 7000);
    return;
  }
  const remember = auto ? state.settings.devices[role] : '';
  let picker = null;
  if (api.isElectron) picker = openPicker(role, remember, () => connectRole(role, { acceptAll: true }));
  try {
    const name = await d.connect(role, { acceptAll });
    state.settings.devices[role] = name || '';
    state.save();
    toast(`${ROLES[role].label} connecté : ${name}`, 'ok');
  } catch (e) {
    if (e && e.name !== 'NotFoundError' && e.name !== 'AbortError') toast(e.message || String(e), 'error', 7000);
  } finally {
    picker && picker.close();
  }
}

const CTL_CLASS = { ok: 'ok', pending: 'warn', noack: 'warn', refused: 'bad', unsupported: 'bad', error: 'bad', none: 'bad' };

function controlBox(ci) {
  const st = ci.stats;
  const g = ci.confirmedGrade != null ? ` · dernière pente confirmée ${fmtNum(ci.confirmedGrade, 1)} %` : '';
  const counts = st ? `<span class="muted">Commandes : ${st.sent} envoyées, ${st.ok} confirmées${st.refused ? `, ${st.refused} refusées` : ''}${st.noAck ? `, ${st.noAck} sans réponse` : ''}${st.failed ? `, ${st.failed} en échec` : ''}</span>` : '';
  return `<div class="ctl-box ${CTL_CLASS[ci.state] || 'warn'}"><b>Résistance : ${esc(ci.text)}${ci.state === 'ok' ? ' ✓' : ''}${g}</b>${ci.message ? `<span class="muted">${esc(ci.message)}</span>` : ''}${counts}</div>`;
}

// Resistance test: flat, then 8 %, then flat again. The rider pedals in the same
// gear and should feel (and see in the watts) the climb.
const TEST_STEPS = [
  { grade: 0, sec: 6, label: 'Plat 0 %' },
  { grade: 8, sec: 12, label: 'Montée 8 %' },
  { grade: 0, sec: 6, label: 'Plat 0 %' },
];
function resistanceTest(d) {
  let step = -1, left = 0, timer = null, stopped = false;
  const acc = TEST_STEPS.map(() => ({ p: 0, n: 0, conf: null }));
  const m = modal({
    title: 'Tester la résistance du home trainer',
    content: `<p>Pédalez tranquillement (80–90 rpm) <b>sans changer de vitesse</b>. Le logiciel envoie un plat, puis une montée à 8 %, puis à nouveau un plat : la résistance doit nettement augmenter pendant la montée.</p>
      <div class="rtest-steps" id="rtSteps">${TEST_STEPS.map((s) => `<span>${s.label} · ${s.sec} s</span>`).join('')}</div>
      <div class="rtest"><div><label>Puissance</label><b id="rtP">--</b> W</div><div><label>Cadence</label><b id="rtC">--</b> rpm</div><div><label>Pente envoyée</label><b id="rtG">--</b> %</div><div><label>Pente confirmée</label><b id="rtK">--</b></div></div>
      <div id="rtRes" class="rtest-res">${resistanceGauge()}</div>
      <div id="rtMsg" class="muted small">Démarrage…</div>
      <div class="row end gap" style="margin-top:14px"><button class="btn primary" id="rtClose">Arrêter</button></div>`,
    onClose: () => finish(true),
  });
  const $ = (q) => m.body.querySelector(q);
  $('#rtClose').onclick = () => m.close();
  d.setMode('sim');
  const next = () => {
    step++;
    if (step >= TEST_STEPS.length) return finish(false);
    left = TEST_STEPS[step].sec;
    d.setSimulation({ grade: TEST_STEPS[step].grade });
    m.body.querySelectorAll('#rtSteps span').forEach((el, i) => (el.className = i < step ? 'done' : i === step ? 'on' : ''));
  };
  const tick = () => {
    const ci = d.controlInfo();
    const p = d.getPower(), c = d.getCadence();
    $('#rtP').textContent = fmtNum(p);
    $('#rtC').textContent = c == null ? '--' : fmtNum(c);
    $('#rtG').textContent = fmtNum(d.sim.grade, 1);
    paintResistance($('#rtRes'), d.sim.grade, { name: d.slots.trainer.name, kg: state.settings.profile.weightKg + state.settings.profile.bikeKg, crr: d.sim.crr });
    $('#rtK').textContent = ci.confirmedGrade != null ? fmtNum(ci.confirmedGrade, 1) + ' %' : '--';
    $('#rtK').parentElement.title = 'Résistance : ' + ci.text;
    const a = acc[step];
    // skip the first 3 s of each step (the trainer and the legs adapt)
    if (left <= TEST_STEPS[step].sec - 3 && p > 0) { a.p += p; a.n++; }
    if (ci.confirmedGrade != null && Math.abs(ci.confirmedGrade - TEST_STEPS[step].grade) < 0.05) a.conf = true;
    $('#rtMsg').textContent = `${TEST_STEPS[step].label} : encore ${Math.ceil(left)} s · résistance ${ci.text}`;
    left -= 0.5;
    if (left <= 0) next();
  };
  function finish(aborted) {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    d.setSimulation({ grade: 0 });
    if (aborted) return;
    const avg = acc.map((a) => (a.n ? Math.round(a.p / a.n) : null));
    const ci = d.controlInfo();
    const flat = avg[0] && avg[2] ? (avg[0] + avg[2]) / 2 : avg[0] || avg[2];
    const ratio = flat && avg[1] ? avg[1] / flat : null;
    let verdict;
    if (ratio >= 1.3) verdict = `<b>La résistance suit bien la pente</b> : ${avg[1]} W en montée contre ${Math.round(flat)} W sur le plat, sans changer de vitesse.`;
    else if (!acc[1].conf && ci.state !== 'ok') verdict = `<b>Le home trainer n’a pas confirmé la pente de 8 %</b> (résistance ${esc(ci.text)}). ${esc(ci.message || '')}`;
    else if (ratio == null) verdict = 'Pas assez de watts mesurés pour conclure : refaites le test en pédalant pendant toute la durée.';
    else verdict = `<b>Le home trainer a confirmé la pente, mais vos watts n’ont presque pas augmenté</b> (${avg[1]} W contre ${Math.round(flat)} W). Si vous n’avez pas senti la montée : vérifiez « Difficulté des montées » dans Réglages, et le réglage de difficulté ou de « simulation » dans l’application du fabricant du home trainer. Certains modèles limitent la résistance à basse vitesse : essayez un plus grand braquet.`;
    m.body.innerHTML = `<p>${verdict}</p>
      <div class="rtest"><div><label>Plat</label><b>${avg[0] ?? '--'}</b> W</div><div><label>Montée 8 %</label><b>${avg[1] ?? '--'}</b> W</div><div><label>Plat</label><b>${avg[2] ?? '--'}</b> W</div><div><label>Confirmations</label><b>${ci.stats ? ci.stats.ok : '--'}</b></div></div>
      <div class="row end gap" style="margin-top:14px"><button class="btn primary" id="rtOk">Fermer</button></div>`;
    m.body.querySelector('#rtOk').onclick = () => m.close();
  }
  next();
  timer = setInterval(tick, 500);
}

let timer = null, voice = null;
export function dispose() {
  clearInterval(timer);
  if (voice) voice.dispose();
  voice = null;
}

export async function render(root) {
  const d = app.devices;
  if (voice) voice.dispose();
  voice = voiceCard();
  const draw = () => {
    root.innerHTML = `
      <header class="page-head">
        <div><h1>Appareils</h1><p class="muted">Home trainer connecté en Bluetooth (Wahoo, Tacx, Elite, Saris, JetBlack, Van Rysel, Zwift Hub…), capteurs de puissance, cadence et cardio.</p></div>
      </header>
      ${d.available ? '' : `<div class="notice warn">${icon('bt')} Bluetooth non disponible. Vérifiez que le Bluetooth de l’ordinateur est activé. Vous pouvez tout de même essayer l’application avec le simulateur.</div>`}
      <div class="device-grid">
        ${Object.entries(ROLES)
          .map(([role, r]) => {
            const s = d.slots[role];
            const remembered = state.settings.devices[role];
            return `<div class="card device ${s.status}" data-role="${role}">
              <div class="device-head"><span class="dev-icon">${role === 'hr' ? icon('heart', 22) : role === 'trainer' ? icon('bike', 22) : role === 'power' ? icon('bolt', 22) : icon('repeat', 22)}</span>
                <div class="grow"><div class="card-title">${r.label}</div><div class="muted small"><span class="dot"></span> ${STATUS_LABEL[s.status]}${s.kind ? ' · ' + KIND_LABEL[s.kind] : ''}</div></div></div>
              <div class="device-name">${esc(s.name || (remembered ? 'Dernier : ' + remembered : '—'))}</div>
${role === 'hr' && s.status !== 'connected' ? `<div class="muted small">Montre Garmin : activez «&nbsp;Diffuser la fréquence cardiaque&nbsp;» sur la montre, ou lancez l’activité « Course virtuelle ». Elle se connecte en plus du home trainer.</div>` : ''}
              <div class="device-values" id="v-${role}"></div>
              ${role === 'trainer' || (role === 'power' && s.controllable) ? `<div id="ctl-${role}"></div>` : ''}
              <div class="row gap wrap">
                ${s.status === 'connected' || s.status === 'reconnecting'
                  ? `<button class="btn" data-act="disconnect">Déconnecter</button>`
                  : `<button class="btn primary" data-act="connect">${icon('bt', 16)} Connecter</button>${remembered ? `<button class="btn" data-act="auto">Reconnecter ${esc(remembered)}</button>` : ''}`}
                ${role === 'trainer' && !d.simulator && s.status === 'connected' && s.control ? `<button class="btn" data-act="test">${icon('mountain', 16)} Tester la résistance</button>` : ''}
                ${role === 'trainer' && !d.simulator ? `<button class="btn ghost" data-act="sim">Utiliser le simulateur</button>` : ''}
              </div>
            </div>`;
          })
          .join('')}
      </div>
      <details class="log"><summary>Journal Bluetooth</summary><pre id="btlog">${esc(d.log.join('\n'))}</pre></details>
      <div class="notice">${icon('bolt')} <div><b>Simulateur :</b> sans home trainer, réglez la puissance au clavier pendant la sortie (↑ / ↓ : ±10 W, Maj+↑/↓ : ±50 W). En mode ERG, il suit automatiquement les watts de la séance.</div></div>`;
    // (kept as it is when a device changes: a test may be going on)
    if (voice) root.querySelector('.device-grid').after(voice.el);
    root.querySelector('.device-grid').after(screensCard());
    root.querySelectorAll('.device').forEach((card) => {
      const role = card.dataset.role;
      card.querySelectorAll('[data-act]').forEach((b) => {
        b.onclick = async () => {
          const a = b.dataset.act;
          if (a === 'connect') await connectRole(role);
          else if (a === 'auto') await connectRole(role, { auto: true });
          else if (a === 'disconnect') await d.disconnect(role);
          else if (a === 'sim') d.useSimulator(true);
          else if (a === 'test') return resistanceTest(d);
          draw();
        };
      });
    });
    values();
  };
  const values = () => {
    const set = (role, txt) => {
      const el = root.querySelector('#v-' + role);
      if (el) el.innerHTML = txt;
    };
    const t = d.values.trainer;
    if (d.simulator) set('trainer', `<b>${d.simulator.power} W</b> · ${d.simulator.cadence} rpm`);
    else if (d.slots.trainer.status === 'connected') set('trainer', `<b>${fmtNum(t.power)} W</b> · ${fmtNum(t.cadence)} rpm${t.speed != null ? ' · ' + fmtNum(t.speed, 1) + ' km/h' : ''}`);
    if (d.slots.power.status === 'connected') set('power', `<b>${fmtNum(d.values.power.power)} W</b> · ${fmtNum(d.values.power.cadence)} rpm`);
    if (d.slots.hr.status === 'connected') set('hr', `<b>${fmtNum(d.values.hr.hr)} bpm</b>`);
    if (d.slots.cadence.status === 'connected') set('cadence', `<b>${fmtNum(d.values.cadence.cadence)} rpm</b>`);
    const ctlEl = root.querySelector('#ctl-trainer');
    if (ctlEl) ctlEl.innerHTML = d.simulator || d.slots.trainer.status !== 'connected' ? '' : controlBox(d.controlInfo());
    const pw = root.querySelector('#ctl-power');
    if (pw) pw.innerHTML = `<div class="ctl-box warn"><b>Home trainer connecté comme capteur de puissance</b><span class="muted">La résistance ne suivra pas les pentes. Déconnectez-le ici et connectez-le dans « Home trainer ».</span></div>`;
    const log = root.querySelector('#btlog');
    if (log) log.textContent = d.log.join('\n');
  };
  draw();
  const onStatus = () => draw();
  d.addEventListener('status', onStatus);
  clearInterval(timer);
  timer = setInterval(() => {
    if (!root.isConnected) {
      clearInterval(timer);
      d.removeEventListener('status', onStatus);
      return;
    }
    values();
  }, 500);
}
