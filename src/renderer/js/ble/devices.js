// Device manager: home trainer (FTMS / Tacx FE-C / Wahoo / power-only), power meter,
// heart-rate strap, cadence sensor, plus a built-in simulator.
import {
  UUID, ALL_SERVICES, FTMS_OP, FTMS_RESULT, parseIndoorBikeData, parseFtmsFeatures, ftmsSimCommand, ftmsTargetPowerCommand,
  parseCyclingPower, parseCsc, CrankCadence, WheelSpeed, parseHeartRate, parseFecMessage,
  fecTrackResistance, fecTargetPower, fecWindResistance, fecUserConfig, fecRequestPage,
  wahooUnlock, wahooTargetPower, wahooSimulation, wahooGrade, wahooNoWind, parseWahooAnswer,
} from './protocols.js';

export const ROLES = {
  trainer: { label: 'Home trainer', icon: '🚲' },
  power: { label: 'Capteur de puissance', icon: '⚡' },
  hr: { label: 'Cardio (ceinture ou montre)', icon: '❤' },
  cadence: { label: 'Capteur de cadence', icon: '⟳' },
};

const FILTERS = {
  trainer: [
    { services: [UUID.FTMS] },
    { services: [UUID.FEC] },
    { namePrefix: 'Tacx' },
    { namePrefix: 'KICKR' },
    { namePrefix: 'Wahoo' },
    { services: [UUID.CPS] },
  ],
  power: [{ services: [UUID.CPS] }],
  hr: [{ services: [UUID.HRS] }],
  cadence: [{ services: [UUID.CSC] }, { services: [UUID.CPS] }],
};

const STALE_MS = 3000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');

class WriteQueue {
  constructor() {
    this.p = Promise.resolve();
  }
  push(fn) {
    const run = this.p.then(fn, fn);
    this.p = run.catch(() => {});
    return run;
  }
}

function withTimeout(promise, ms, what) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => (t = setTimeout(() => rej(new Error(what + ' : pas de réponse du home trainer')), ms)))]).finally(() => clearTimeout(t));
}

// A stuck Bluetooth write must not block every later command.
async function writeChar(ch, bytes) {
  let p;
  if (ch.properties.write && ch.writeValueWithResponse) p = ch.writeValueWithResponse(bytes);
  else if (ch.writeValueWithoutResponse && ch.properties.writeWithoutResponse) p = ch.writeValueWithoutResponse(bytes);
  else p = ch.writeValue(bytes);
  return withTimeout(p, 4000, 'Écriture Bluetooth');
}

// What the app knows about the resistance control of the connected trainer.
//   state: pending   – connected, nothing confirmed yet
//          ok        – the trainer confirmed the last command
//          noack     – commands are written but the trainer never confirms them
//          refused   – the trainer refuses control (another app holds it)
//          unsupported – the trainer does not do gradient simulation
//          error     – Bluetooth writes fail
export const CONTROL_TEXT = {
  pending: 'en attente de confirmation',
  ok: 'pilotée',
  noack: 'commandes envoyées, sans confirmation du home trainer',
  refused: 'refusée : une autre application contrôle le home trainer',
  unsupported: 'non prise en charge par ce home trainer',
  error: 'erreur de communication Bluetooth',
  none: 'non pilotable',
};

class TrainerControl {
  constructor(type, mgr) {
    this.type = type;
    this.mgr = mgr;
    this.state = 'pending';
    this.message = '';
    this.granted = type !== 'ftms';
    this.busy = false;
    this.ergGap = 400; // ms between two target powers
    this.refresh = 5000; // ms before the same order is given again
    this.features = null;
    this.stats = { sent: 0, ok: 0, refused: 0, noAck: 0, failed: 0 };
    this.sentGrade = null;
    this.confirmedGrade = null;
    this.confirmedPower = null;
    this.confirmedAt = 0;
    this.lastCode = null;
  }

  info() {
    return {
      type: this.type,
      state: this.state,
      text: CONTROL_TEXT[this.state],
      message: this.message,
      granted: this.granted,
      stats: { ...this.stats },
      sentGrade: this.sentGrade,
      confirmedGrade: this.confirmedGrade,
      confirmedPower: this.confirmedPower,
      confirmedAgo: this.confirmedAt ? (performance.now() - this.confirmedAt) / 1000 : null,
      features: this.features,
    };
  }

  setState(state, message = '') {
    if (state === this.state && message === this.message) return;
    const before = this.state;
    this.state = state;
    this.message = message;
    if (state !== before) this.mgr._log(`Résistance : ${CONTROL_TEXT[state]}${message ? ' – ' + message : ''}`);
    this.mgr._emit('control', this.info());
  }
}

export class DeviceManager extends EventTarget {
  constructor() {
    super();
    this.slots = {};
    for (const r of Object.keys(ROLES)) this.slots[r] = { status: 'disconnected', name: '', kind: '' };
    this.values = {
      trainer: { power: null, cadence: null, hr: null, speed: null, t: 0 },
      power: { power: null, cadence: null, t: 0 },
      hr: { hr: null, t: 0 },
      cadence: { cadence: null, t: 0 },
    };
    this.mode = 'sim'; // 'sim' (gradient) | 'erg' (target power)
    this.sim = { grade: 0, crr: 0.004, cw: 0.51 };
    this.targetPower = 0;
    this.riderKg = 75;
    this.bikeKg = 8.5;
    this._lastSent = { grade: null, power: null, t: 0, mode: null };
    this.simulator = null;
    this.log = [];
    this._controlTimer = setInterval(() => this._controlTick(), 250);
  }

  get available() {
    return !!(navigator.bluetooth && navigator.bluetooth.requestDevice);
  }

  _emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  _log(msg) {
    const line = new Date().toLocaleTimeString() + ' ' + msg;
    this.log.push(line);
    if (this.log.length > 200) this.log.shift();
    console.log('[BLE]', msg);
    this._emit('log', line);
  }

  _setStatus(role, patch) {
    Object.assign(this.slots[role], patch);
    this._emit('status', { role, ...this.slots[role] });
  }

  // ------------------------------------------------------------ values ---
  _fresh(v) {
    return v.t && performance.now() - v.t < STALE_MS;
  }

  getPower() {
    if (this.simulator) return this.simulator.power;
    const p = this.values.power;
    if (this.slots.power.status === 'connected' && this._fresh(p) && p.power != null) return p.power;
    const t = this.values.trainer;
    if (this._fresh(t) && t.power != null) return Math.max(0, t.power);
    return 0;
  }

  getCadence() {
    if (this.simulator) return this.simulator.cadence;
    for (const r of ['cadence', 'power', 'trainer']) {
      const v = this.values[r];
      if (this.slots[r].status === 'connected' && this._fresh(v) && v.cadence != null) return v.cadence;
    }
    return null;
  }

  getHr() {
    if (this.simulator && this.slots.hr.status !== 'connected') return this.simulator.hr;
    for (const r of ['hr', 'trainer']) {
      const v = this.values[r];
      if (this._fresh(v) && v.hr) return v.hr;
    }
    return null;
  }

  get hasPowerSource() {
    return !!this.simulator || this.slots.trainer.status === 'connected' || this.slots.power.status === 'connected';
  }

  get canControl() {
    return !!this.simulator || !!(this.slots.trainer.control && this.slots.trainer.status === 'connected');
  }

  // Resistance control as shown to the rider (Appareils, ride HUD, analysis file).
  controlInfo() {
    if (this.simulator) return { type: 'sim', state: 'ok', text: 'simulateur', message: '', stats: null, sentGrade: this.sim.grade, confirmedGrade: this.sim.grade };
    const slot = this.slots.trainer;
    if (slot.status !== 'connected') {
      const hint = this.slots.power.status === 'connected' && this.slots.power.controllable
        ? 'Votre home trainer est connecté comme « Capteur de puissance » : connectez-le plutôt dans « Home trainer » pour que la résistance suive les pentes.'
        : 'Aucun home trainer connecté : la résistance ne suit pas les pentes.';
      return { type: null, state: 'none', text: CONTROL_TEXT.none, message: hint, stats: null };
    }
    if (!slot.control)
      return {
        type: slot.kind,
        state: 'none',
        text: CONTROL_TEXT.none,
        message: 'Ce home trainer n’accepte aucune des commandes connues en Bluetooth (FTMS, FE-C de Tacx, commandes de Wahoo) : seule la puissance est lue. Mettez à jour son micrologiciel avec l’application du fabricant, puis reconnectez-le.',
        stats: null,
      };
    return slot.control.info();
  }

  // --------------------------------------------------------- simulator ---
  useSimulator(on) {
    if (on && !this.simulator) {
      this.simulator = new SimulatedTrainer(this);
      this._setStatus('trainer', { status: 'connected', name: 'Simulateur (sans home trainer)', kind: 'sim', control: null });
    } else if (!on && this.simulator) {
      this.simulator.stop();
      this.simulator = null;
      this._setStatus('trainer', { status: 'disconnected', name: '', kind: '' });
    }
  }

  // ------------------------------------------------------- connection ---
  async connect(role, { acceptAll = false } = {}) {
    if (!this.available) throw new Error('Bluetooth indisponible sur cet ordinateur (vérifiez que le Bluetooth est activé).');
    if (role === 'trainer' && this.simulator) this.useSimulator(false);
    const opts = acceptAll ? { acceptAllDevices: true, optionalServices: ALL_SERVICES } : { filters: FILTERS[role], optionalServices: ALL_SERVICES };
    const device = await navigator.bluetooth.requestDevice(opts);
    await this.disconnect(role);
    const slot = this.slots[role];
    slot.device = device;
    slot.manual = false;
    this._setStatus(role, { status: 'connecting', name: device.name || 'Appareil' });
    device.addEventListener('gattserverdisconnected', () => this._onDisconnected(role, device));
    try {
      await this._setup(role, device);
    } catch (e) {
      this._log('Échec de connexion : ' + e.message);
      slot.manual = true;
      try { device.gatt.disconnect(); } catch { /* ignore */ }
      this._setStatus(role, { status: 'disconnected', name: '', kind: '' });
      throw e;
    }
    return device.name;
  }

  async disconnect(role) {
    const slot = this.slots[role];
    if (role === 'trainer' && this.simulator) this.useSimulator(false);
    if (slot.device) {
      slot.manual = true;
      try { slot.device.gatt.disconnect(); } catch { /* ignore */ }
    }
    slot.device = null;
    slot.control = null;
    this._setStatus(role, { status: 'disconnected', name: '', kind: '' });
  }

  async _onDisconnected(role, device) {
    const slot = this.slots[role];
    if (slot.device !== device || slot.manual) return;
    this._log(`${device.name} déconnecté, tentative de reconnexion…`);
    this._setStatus(role, { status: 'reconnecting' });
    for (let i = 0; i < 12 && slot.device === device && !slot.manual; i++) {
      await sleep(1500 + i * 500);
      try {
        await this._setup(role, device);
        this._log(`${device.name} reconnecté`);
        return;
      } catch (e) {
        this._log('Reconnexion échouée : ' + e.message);
      }
    }
    if (slot.device === device) this._setStatus(role, { status: 'disconnected', name: '', kind: '' });
  }

  async _setup(role, device) {
    const server = await device.gatt.connect();
    const v = this.values[role];
    const slot = this.slots[role];
    const has = async (uuid) => {
      try { return await server.getPrimaryService(uuid); } catch { return null; }
    };

    if (role === 'trainer') {
      let svc;
      if ((svc = await has(UUID.FTMS))) {
        slot.control = await this._setupFtms(svc, v);
        if (!slot.control && (svc = await has(UUID.CPS))) slot.control = await this._setupWahoo(svc);
        this._setStatus(role, { status: 'connected', kind: 'ftms', name: device.name, control: slot.control });
      } else if ((svc = await has(UUID.FEC))) {
        slot.control = await this._setupFec(svc, v);
        this._setStatus(role, { status: 'connected', kind: 'fec', name: device.name, control: slot.control });
      } else if ((svc = await has(UUID.CPS))) {
        await this._setupCps(svc, v);
        slot.control = await this._setupWahoo(svc);
        this._setStatus(role, { status: 'connected', kind: slot.control ? 'wahoo' : 'cps', name: device.name, control: slot.control });
        if (!slot.control) this._log('Ce home trainer ne propose ni FTMS, ni FE-C, ni les commandes de Wahoo : puissance lue, résistance non pilotée.');
      } else throw new Error('Aucun service home trainer compatible (FTMS / FE-C / puissance).');
      this._lastSent = { grade: null, power: null, t: 0, mode: null };
    } else if (role === 'power') {
      const svc = await has(UUID.CPS);
      if (!svc) throw new Error('Pas de service de puissance sur cet appareil.');
      await this._setupCps(svc, v);
      const controllable = !!((await has(UUID.FTMS)) || (await has(UUID.FEC)) || (await svc.getCharacteristic(UUID.WAHOO_CONTROL).catch(() => null)));
      this._setStatus(role, { status: 'connected', kind: 'cps', name: device.name, controllable });
      if (controllable) this._log(`${device.name} est un home trainer pilotable connecté comme capteur de puissance : la résistance ne sera pas pilotée. Connectez-le dans « Home trainer ».`);
    } else if (role === 'hr') {
      const svc = await has(UUID.HRS);
      if (!svc) throw new Error('Pas de service cardio sur cet appareil.');
      const ch = await svc.getCharacteristic(UUID.HR_MEASUREMENT);
      ch.addEventListener('characteristicvaluechanged', (e) => {
        v.hr = parseHeartRate(e.target.value).hr;
        v.t = performance.now();
        this._emit('data', { role });
      });
      await ch.startNotifications();
      this._setStatus(role, { status: 'connected', kind: 'hrm', name: device.name });
    } else if (role === 'cadence') {
      let svc = await has(UUID.CSC);
      if (svc) {
        const ch = await svc.getCharacteristic(UUID.CSC_MEASUREMENT);
        const cc = new CrankCadence();
        ch.addEventListener('characteristicvaluechanged', (e) => {
          const r = parseCsc(e.target.value);
          if (r.crankRevs != null) {
            v.cadence = cc.update(r.crankRevs, r.crankTime);
            v.t = performance.now();
            this._emit('data', { role });
          }
        });
        await ch.startNotifications();
      } else if ((svc = await has(UUID.CPS))) {
        await this._setupCps(svc, v, true);
      } else throw new Error('Pas de service de cadence sur cet appareil.');
      this._setStatus(role, { status: 'connected', kind: 'csc', name: device.name });
    }
  }

  async _setupCps(svc, v, cadenceOnly = false) {
    const ch = await svc.getCharacteristic(UUID.CPS_MEASUREMENT);
    const cc = new CrankCadence(), wheel = new WheelSpeed();
    ch.addEventListener('characteristicvaluechanged', (e) => {
      const r = parseCyclingPower(e.target.value);
      if (!cadenceOnly) v.power = r.power;
      if (r.wheelRevs != null && 'speed' in v) v.speed = wheel.update(r.wheelRevs, r.wheelTime); // (a home trainer)
      if (r.crankRevs != null) v.cadence = cc.update(r.crankRevs, r.crankTime);
      v.t = performance.now();
      this._emit('data', {});
    });
    await ch.startNotifications();
  }

  async _setupFtms(svc, v) {
    const data = await svc.getCharacteristic(UUID.FTMS_INDOOR_BIKE_DATA);
    data.addEventListener('characteristicvaluechanged', (e) => {
      const r = parseIndoorBikeData(e.target.value);
      if (r.power != null) v.power = r.power;
      if (r.cadence != null) v.cadence = r.cadence;
      if (r.speed != null) v.speed = r.speed;
      if (r.hr) v.hr = r.hr;
      v.t = performance.now();
      this._emit('data', {});
    });
    await data.startNotifications();

    const ctl = new TrainerControl('ftms', this);
    try {
      const fc = await svc.getCharacteristic(UUID.FTMS_FEATURE);
      ctl.features = parseFtmsFeatures(await fc.readValue());
      this._log(`FTMS : simulation de pente ${ctl.features.sim ? 'oui' : 'NON'}, ERG ${ctl.features.power ? 'oui' : 'NON'}`);
    } catch {
      /* feature characteristic is mandatory but some trainers hide it */
    }
    let cp = null;
    try { cp = await svc.getCharacteristic(UUID.FTMS_CONTROL_POINT); } catch { /* read-only trainer */ }
    if (!cp) {
      this._log('FTMS sans point de contrôle : résistance non pilotable.');
      return null;
    }

    // Control point procedure: write, then wait for the indication (0x80, op, result)
    // before the next command; trainers reject overlapping procedures.
    let waiting = null;
    cp.addEventListener('characteristicvaluechanged', (e) => {
      const dv = e.target.value;
      if (dv.byteLength < 3 || dv.getUint8(0) !== FTMS_OP.RESPONSE) return;
      const op = dv.getUint8(1), res = dv.getUint8(2);
      if (waiting && waiting.op === op) {
        const w = waiting;
        waiting = null;
        clearTimeout(w.timer);
        w.resolve(res);
      }
    });
    let indications = true;
    try {
      await cp.startNotifications();
    } catch (e) {
      indications = false;
      this._log('FTMS : confirmations indisponibles (' + e.message + ')');
    }
    const q = new WriteQueue();
    const exec = (bytes) =>
      q.push(async () => {
        const op = bytes[0];
        const answer = indications
          ? new Promise((resolve) => (waiting = { op, resolve, timer: setTimeout(() => { if (waiting && waiting.op === op) waiting = null; resolve('timeout'); }, 2500) }))
          : Promise.resolve('timeout');
        try {
          await writeChar(cp, bytes);
        } catch (e) {
          if (waiting && waiting.op === op) {
            clearTimeout(waiting.timer);
            waiting = null;
          }
          return { code: 'error', error: e };
        }
        return { code: await answer };
      });

    let lastRequest = 0;
    const requestControl = async () => {
      lastRequest = performance.now();
      const r = await exec(new Uint8Array([FTMS_OP.REQUEST_CONTROL]));
      if (r.code === 1 || r.code === 'timeout') {
        // timeout: no indication, the trainer may still have granted control
        ctl.granted = true;
        if (r.code === 1) this._log('FTMS : contrôle accordé');
        await exec(new Uint8Array([FTMS_OP.START]));
      } else {
        ctl.granted = false;
        if (r.code === 5) ctl.setState('refused', 'Fermez les autres applications reliées au home trainer (MyWhoosh, Zwift, Rouvy, l’application Wahoo / Tacx / Elite / Zwift Companion sur le téléphone…), puis reconnectez-le.');
        else if (r.code === 'error') ctl.setState('error', r.error.message);
        else ctl.setState('refused', `Demande de contrôle ${FTMS_RESULT[r.code] || 'refusée (code ' + r.code + ')'}.`);
      }
      return ctl.granted;
    };

    const handle = (r, what, value) => {
      ctl.stats.sent++;
      ctl.lastCode = r.code;
      if (r.code === 1) {
        ctl.stats.ok++;
        if (what === 'sim') ctl.confirmedGrade = value;
        else ctl.confirmedPower = value;
        ctl.confirmedAt = performance.now();
        ctl.setState('ok');
      } else if (r.code === 5) {
        ctl.stats.refused++;
        ctl.granted = false; // lost control (trainer restarted, other app…): ask again
        ctl.setState('refused', 'Le home trainer refuse les commandes : une autre application le contrôle peut-être (MyWhoosh, Zwift, application du fabricant…).');
      } else if (r.code === 2) {
        ctl.stats.refused++;
        ctl.setState('unsupported', what === 'sim' ? 'Ce home trainer n’accepte pas la simulation de pente en FTMS.' : 'Ce home trainer n’accepte pas le mode ERG en FTMS.');
      } else if (r.code === 'timeout') {
        ctl.stats.noAck++;
        if (!ctl.stats.ok) ctl.setState('noack', 'Le home trainer ne confirme pas les commandes : la résistance n’est peut-être pas appliquée.');
      } else if (r.code === 'error') {
        ctl.stats.failed++;
        ctl.setState('error', r.error.message);
      } else {
        ctl.stats.refused++;
        ctl.setState('error', `Commande ${FTMS_RESULT[r.code] || 'refusée (code ' + r.code + ')'}.`);
      }
    };

    const run = async (what, value, bytes) => {
      ctl.busy = true;
      try {
        if (!ctl.granted) {
          if (performance.now() - lastRequest < 5000) return;
          if (!(await requestControl())) return;
        }
        if (what === 'sim') ctl.sentGrade = value;
        handle(await exec(bytes), what, value);
      } finally {
        ctl.busy = false;
      }
    };
    ctl.setSim = (p) => run('sim', p.grade, ftmsSimCommand(p));
    ctl.setPower = (w) => run('erg', w, ftmsTargetPowerCommand(w));
    await requestControl();
    if (ctl.features && !ctl.features.sim) ctl.setState('unsupported', 'Le home trainer indique ne pas gérer la simulation de pente (FTMS).');
    this._log('Home trainer FTMS prêt (simulation de pente + ERG).');
    return ctl;
  }

  async _setupFec(svc, v) {
    const chars = await svc.getCharacteristics();
    const rx = chars.find((c) => c.uuid === UUID.FEC_NOTIFY) || chars.find((c) => c.properties.notify);
    const tx = chars.find((c) => c.uuid === UUID.FEC_WRITE) || chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
    if (!rx || !tx) throw new Error('Service FE-C incomplet');
    const ctl = new TrainerControl('fec', this);
    let askedAt = 0;
    rx.addEventListener('characteristicvaluechanged', (e) => {
      const r = parseFecMessage(e.target.value);
      if (!r) return;
      if (r.power != null) v.power = r.power;
      if (r.cadence != null) v.cadence = r.cadence;
      if (r.speed != null) v.speed = r.speed;
      if (r.hr) v.hr = r.hr;
      // the trainer echoes the gradient / target it really holds (answer to page 70)
      if (r.grade != null || r.targetPower != null) {
        if (r.grade != null) ctl.confirmedGrade = r.grade;
        if (r.targetPower != null) ctl.confirmedPower = r.targetPower;
        ctl.confirmedAt = performance.now();
        ctl.stats.ok++;
        ctl.setState('ok');
      }
      v.t = performance.now();
      this._emit('data', {});
    });
    await rx.startNotifications();
    const q = new WriteQueue();
    const send = (bytes) => q.push(() => writeChar(tx, bytes));
    await send(fecUserConfig(this.riderKg, this.bikeKg)).catch(() => {});
    await send(fecWindResistance()).catch(() => {});
    const run = async (page, bytes, what, value) => {
      ctl.busy = true;
      try {
        if (what === 'sim') ctl.sentGrade = value;
        await send(bytes);
        ctl.stats.sent++;
        // ask for the echo now and then; no echo after a while = not confirmed
        const now = performance.now();
        if (now - askedAt > 4000) {
          askedAt = now;
          await send(fecRequestPage(page)).catch(() => {});
        }
        if (ctl.state !== 'ok' && ctl.stats.sent >= 4 && !ctl.stats.ok) ctl.setState('noack', 'Le home trainer ne renvoie pas la pente reçue : la résistance n’est peut-être pas appliquée.');
        if (ctl.state === 'ok' && ctl.confirmedAt && now - ctl.confirmedAt > 20000) ctl.setState('noack', 'Plus de confirmation du home trainer depuis 20 s.');
      } catch (e) {
        ctl.stats.failed++;
        ctl.setState('error', e.message);
      } finally {
        ctl.busy = false;
      }
    };
    ctl.setSim = (p) => run(0x33, fecTrackResistance(p.grade, p.crr), 'sim', p.grade);
    ctl.setPower = (w) => run(0x31, fecTargetPower(w), 'erg', w);
    this._log('Home trainer FE-C (Tacx) prêt (simulation de pente + ERG).');
    return ctl;
  }

  // Wahoo's own commands, for its trainers made before FTMS (KICKR SNAP, first
  // KICKR): one characteristic inside the Cycling Power service. Each command
  // waits for the answer to the one before, and is tried again when the trainer
  // was still busy.
  async _setupWahoo(svc) {
    let cp;
    try { cp = await svc.getCharacteristic(UUID.WAHOO_CONTROL); } catch { return null; }
    const ctl = new TrainerControl('wahoo', this);
    ctl.ergGap = 1000;

    let waiting = null;
    cp.addEventListener('characteristicvaluechanged', (e) => {
      const r = parseWahooAnswer(e.target.value);
      if (r && waiting && waiting.op === r.op) waiting.got({ code: r.done ? 1 : 'refused', answer: hex(new Uint8Array(e.target.value.buffer, e.target.value.byteOffset, e.target.value.byteLength)) });
    });
    let answers = true;
    try {
      await cp.startNotifications();
    } catch (e) {
      answers = false;
      this._log('Wahoo : confirmations indisponibles (' + e.message + ')');
    }

    // The first exchange of each kind and those that go wrong are written in the
    // Bluetooth log: they tell a trainer that behaves differently.
    const shown = new Set();
    let lines = 0;
    const note = (bytes, r) => {
      if (r.code === 1 ? shown.has(bytes[0]) : lines > 30) return;
      if (r.code === 1) shown.add(bytes[0]);
      lines++;
      this._log(`Wahoo : ${hex(bytes)} → ${r.answer || (r.code === 'timeout' ? 'sans réponse' : r.error.message)}`);
    };

    const q = new WriteQueue();
    const exec = (bytes) =>
      q.push(async () => {
        let got;
        const answer = new Promise((resolve) => (got = resolve));
        waiting = { op: bytes[0], got };
        for (let k = 1; ; k++) {
          try {
            await writeChar(cp, bytes);
            break;
          } catch (error) {
            if (k < 3) {
              await sleep(200 * k);
              continue;
            }
            waiting = null;
            const r = { code: 'error', error };
            note(bytes, r);
            return r;
          }
        }
        // (some of them never answer: no use waiting long after a few silences)
        const patience = !answers || (!ctl.stats.ok && ctl.stats.noAck > 3) ? 150 : 1200;
        const timer = setTimeout(() => got({ code: 'timeout' }), patience);
        const r = await answer;
        clearTimeout(timer);
        waiting = null;
        note(bytes, r);
        return r;
      });

    let silent = 0, refused = 0;
    const handle = (r, what, value) => {
      ctl.stats.sent++;
      ctl.lastCode = r.code;
      // The trainer keeps the last order, and takes a while to digest the same one
      // again: repeated now and then only, or soon when it did not get through.
      ctl.refresh = r.code === 1 || r.code === 'timeout' ? 30000 : 2000;
      if (r.code === 1) {
        silent = refused = 0;
        ctl.stats.ok++;
        if (what === 'sim') ctl.confirmedGrade = value;
        else ctl.confirmedPower = value;
        ctl.confirmedAt = performance.now();
        ctl.setState('ok');
      } else if (r.code === 'timeout') {
        ctl.stats.noAck++;
        if (++silent >= 3) ctl.setState('noack', 'Le home trainer reçoit les commandes mais n’envoie pas de confirmation, ce qui arrive sur certains modèles. Pour vérifier qu’il freine bien, lancez « Tester la résistance » dans « Appareils ».');
      } else if (r.code === 'error') {
        ctl.stats.failed++;
        ctl.setState('error', r.error.message);
      } else {
        ctl.stats.refused++;
        if (++refused >= 3) ctl.setState('refused', 'Fermez les autres applications reliées au home trainer (MyWhoosh, Zwift, Rouvy, l’application Wahoo du téléphone…), puis déconnectez-le et reconnectez-le ici.');
      }
    };

    // What the trainer knows of the rider. It forgets it after a target power, and
    // then refuses the slopes until it is told again.
    let open = false, told = '', tyres = 0;
    const unlock = async () => {
      open = true;
      return (await exec(wahooUnlock())).code === 1;
    };
    const run = async (what, value, job) => {
      ctl.busy = true;
      try {
        if (!open) await unlock();
        const r = await job();
        if (r.code === 'refused') { // from the beginning, next time
          open = false;
          told = '';
        }
        handle(r, what, value);
      } finally {
        ctl.busy = false;
      }
    };
    ctl.setSim = (p) =>
      run('sim', p.grade, async () => {
        const kg = this.riderKg + this.bikeKg, key = `${kg} ${p.cw}`;
        if (told !== key) {
          let r = await exec(wahooSimulation({ kg, tyres, cw: p.cw }));
          if (r.code === 'refused' && !tyres) { // (perhaps it does not want tyres that weigh nothing)
            r = await exec(wahooSimulation({ kg, tyres: 4, cw: p.cw }));
            if (r.code === 1) tyres = 4;
          }
          if (r.code === 'error') return r;
          told = key;
        }
        ctl.sentGrade = p.grade;
        return exec(wahooGrade(p.grade, tyres ? 0 : p.crr));
      });
    ctl.setPower = (w) =>
      run('erg', w, () => {
        told = '';
        return exec(wahooTargetPower(w));
      });

    if (await unlock()) this._log('Wahoo : contrôle accordé');
    await sleep(700);
    await exec(wahooNoWind());
    this._log('Home trainer Wahoo prêt (simulation de pente + ERG).');
    return ctl;
  }

  // ------------------------------------------------------------ control ---
  setRider(riderKg, bikeKg) {
    this.riderKg = riderKg;
    this.bikeKg = bikeKg;
  }

  setMode(mode) {
    if (mode !== this.mode) {
      this.mode = mode;
      this._lastSent.t = 0;
    }
  }

  setSimulation(p) {
    Object.assign(this.sim, p);
  }

  setTargetPower(w) {
    this.targetPower = Math.max(0, Math.round(w));
  }

  _controlTick() {
    const ctl = this.slots.trainer.status === 'connected' ? this.slots.trainer.control : null;
    if (this.simulator) this.simulator.control(this.mode, this.targetPower);
    if (!ctl || ctl.busy) return; // one command at a time; the latest values go next
    const now = performance.now();
    const ls = this._lastSent;
    const since = now - ls.t;
    try {
      if (this.mode === 'erg') {
        if (ls.mode !== 'erg' || ls.power !== this.targetPower ? since > ctl.ergGap : since > ctl.refresh) {
          ls.t = now;
          ls.mode = 'erg';
          ls.power = this.targetPower;
          ctl.setPower(this.targetPower).catch((e) => this._log('ERG : ' + e.message));
        }
      } else {
        const g = Math.round(this.sim.grade * 10) / 10;
        const changed = ls.mode !== 'sim' || ls.grade === null || Math.abs(g - ls.grade) >= 0.1;
        if ((changed && since > 900) || since > ctl.refresh) {
          ls.t = now;
          ls.mode = 'sim';
          ls.grade = g;
          ctl.setSim({ grade: g, crr: this.sim.crr, cw: this.sim.cw }).catch((e) => this._log('Pente : ' + e.message));
        }
      }
    } catch (e) {
      this._log(e.message);
    }
  }
}

// Virtual trainer for trying the app without hardware: power is set with the
// keyboard (↑/↓) or follows the ERG target.
class SimulatedTrainer {
  constructor(mgr) {
    this.mgr = mgr;
    this.manualPower = 180;
    this.power = 0;
    this.cadence = 0;
    this.hr = 70;
    this.mode = 'sim';
    this.target = 0;
    this.timer = setInterval(() => this.tick(), 250);
  }
  control(mode, target) {
    this.mode = mode;
    this.target = target;
  }
  adjust(delta) {
    this.manualPower = Math.max(0, Math.min(1500, this.manualPower + delta));
  }
  tick() {
    const goal = this.mode === 'erg' ? this.target : this.manualPower;
    const noise = goal > 0 ? (Math.random() - 0.5) * goal * 0.04 : 0;
    this.power = Math.max(0, Math.round(this.power + (goal - this.power) * 0.5 + noise));
    this.cadence = this.power > 5 ? Math.round(86 + Math.sin(performance.now() / 4000) * 4 + (Math.random() - 0.5) * 2) : 0;
    const hrGoal = 62 + this.power * 0.42;
    this.hr += (hrGoal - this.hr) * 0.012;
    this.mgr._emit('data', {});
  }
  stop() {
    clearInterval(this.timer);
  }
}
