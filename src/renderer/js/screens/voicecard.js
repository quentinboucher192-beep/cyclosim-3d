// « Son et commandes vocales » of the Appareils screen: microphone, output of the
// sound, download of the French voice model, and a test that shows what is understood.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum } from '../ui/format.js';
import { getMusic } from '../audio/player.js';
import { COMMANDS } from '../voice/commands.js';
import { Ear, openMic, soundDevices } from '../voice/ear.js';
import { openPhone } from '../ui/phonebox.js';
import { MusicRest, TalkMic, TalkVoices, canTalk, talkSettings } from '../cloud/talk.js';
import { readVoice } from '../cloud/talkpack.js';
import { Speaker, coachMute, coachSettings, frenchVoices, voiceName } from '../voice/coach.js';

const words = (c) => c.show || c.say, say = (c) => `« Cyclo, ${words(c)[0]} »`;

export function voiceCard() {
  const el = document.createElement('section'), S = state.settings;
  el.className = 'card voice-card';
  const V = () => (S.voice = S.voice || {});
  let st = null, dev = { mics: [], outs: [] }, ear = null, trial = null, part = null, named = false, voices = null;
  const $ = (s) => el.querySelector(s);
  const save = (patch) => {
    S.voice = { ...V(), ...patch };
    void state.save();
  };
  const C = coachSettings, coachSave = (patch) => {
    S.coach = { ...C(), ...patch };
    void state.save();
  };
  let speaker = null;
  frenchVoices().then((list) => {
    voices = list;
    if (!ear && el.isConnected) draw();
  });
  const options = (list, id, usual) => {
    const gone = id && !list.some((d) => d.id === id);
    return `<option value="">${usual}</option>${list.map((d) => `<option value="${esc(d.id)}"${d.id === id ? ' selected' : ''}>${d.bluetooth ? 'Bluetooth · ' : ''}${esc(d.label.replace(/ \(Bluetooth\)$/i, ''))}</option>`).join('')}${gone ? '<option value="" selected disabled>Appareil choisi : absent pour le moment</option>' : ''}`;
  };
  const draw = () => {
    const v = V(), bt = [...dev.mics, ...dev.outs].filter((d) => d.bluetooth).length;
    el.innerHTML = `
      <div class="device-head"><span class="dev-icon">${icon('mic', 22)}</span><div class="grow"><div class="card-title">Son et commandes vocales</div>
        <div class="muted small">Dites « Cyclo », puis votre commande : ${COMMANDS.filter((c) => ['pause', 'next', 'harder', 'cam:auto'].includes(c.id)).map((c) => c.say[0]).join(', ')}… Votre voix est analysée sur ce PC, rien n’est envoyé ni enregistré.</div></div></div>
      <div class="voice-set">
        <label>Micro<select class="input" id="vcMic">${options(dev.mics, v.mic, 'Micro par défaut de Windows')}</select></label>
        <label>Sortie du son<select class="input" id="vcOut">${options(dev.outs, v.out, 'Sortie par défaut de Windows')}</select></label>
      </div>
      <div class="row gap wrap">
        <button class="btn" id="vcFind">${icon('search', 16)} Détecter les appareils</button>
        <button class="btn" id="vcBeep">${icon('volume', 16)} Écouter un son</button>
        <button class="btn ghost" id="vcPair">${icon('bt', 16)} Associer un casque Bluetooth</button>
      </div>
      <p class="muted small" id="vcFound">${named ? `${dev.mics.length} micro${dev.mics.length > 1 ? 's' : ''} et ${dev.outs.length} sortie${dev.outs.length > 1 ? 's' : ''} trouvés, ${bt ? `dont ${bt}` : 'aucun'} en Bluetooth.` : ''}${dev.mics.some((d) => d.bluetooth && d.id === v.mic) ? ' Avec le micro d’un casque Bluetooth, Windows baisse la qualité de la musique dans ce casque : gardez plutôt le micro du PC s’il vous entend bien.' : ''}</p>
      <div class="voice-ear">${!st ? '' : !st.works ? '<p class="muted">Les commandes vocales ne sont pas disponibles sur cet ordinateur.</p>' : !st.ready ? `
        <button class="btn primary" id="vcGet"${part !== null ? ' disabled' : ''}>${icon('download', 16)} ${part === null ? `Télécharger la reconnaissance vocale (${fmtNum(st.bytes / 1048576)} Mo, une seule fois)` : `Téléchargement : ${Math.round(part * 100)} %`}</button>` : `
        <label class="check"><input type="checkbox" id="vcOn"${v.on ? ' checked' : ''}> Écouter mes commandes pendant les sorties</label>
        <button class="btn ${ear ? '' : 'primary'}" id="vcTest">${icon('mic', 16)} ${ear ? 'Arrêter le test' : 'Tester : est-ce qu’il me comprend ?'}</button>
        <div class="voice-test" id="vcBox"${ear ? '' : ' hidden'}><div class="voice-level"><i id="vcLevel"></i></div><div class="voice-heard" id="vcHeard">Préparation…</div><ul class="voice-log" id="vcLog"></ul></div>`}
      </div>
      <div class="coach-set">
        <b>${icon('talk', 16)} Coach vocal</b> <span class="muted small">Il annonce les blocs de la séance, les montées, vos segments et vos records, la course… La musique baisse pendant qu’il parle.</span>
        ${voices && !voices.length ? '<p class="muted small">Aucune voix française sur ce PC. Ajoutez-en une dans Windows (Heure et langue › Voix), puis revenez ici.</p><button class="btn" id="ccWin">Ouvrir ce réglage de Windows</button>' : `
        <div class="row gap wrap center">
          <label class="check"><input type="checkbox" id="ccOn"${C().on ? ' checked' : ''}> L’écouter pendant les sorties</label>
          <select class="input" id="ccTalk"><option value="more">Complet</option><option value="less"${C().talk === 'less' ? ' selected' : ''}>L’essentiel</option></select>
          <select class="input" id="ccVoice">${(voices || []).map((x) => `<option value="${esc(x.name)}"${x.name === C().voice ? ' selected' : ''}>${esc(voiceName(x))}</option>`).join('')}</select>
          <button class="btn" id="ccTry">${icon('play', 14)} Écouter un exemple</button>
        </div>`}
      </div>
      ${canTalk() ? `<div class="coach-set" id="tkCard"><b>${icon('users', 16)} Vocal à plusieurs</b> <span class="muted small">Dans une sortie ensemble, ouvrez votre micro et parlez aux autres. Il est toujours fermé au départ. Un casque est conseillé. Rien n’est enregistré.</span>
        <div class="tk-try"><button class="btn" id="tkTry">${icon('mic', 16)} Essayer mon micro</button><div class="voice-level" id="tkMeter" hidden><i></i></div><span class="muted small" id="tkSaid" role="status">Parlez quatre secondes, puis écoutez-vous comme les autres vous entendront.</span></div></div>` : ''}
      <div class="coach-set row between wrap gap center"><div><b>${icon('phone', 16)} Téléphone</b> <span class="muted small">Vos watts, la séance et une télécommande sur le téléphone, par le Wi-Fi de la maison. Aucune application à installer.</span></div><button class="btn" id="ccPhone">Afficher le code</button></div>
      <details><summary>Tout ce que vous pouvez dire</summary><div class="voice-all">${['Sortie', 'Musique', 'Sons du décor', 'Vocal à plusieurs', 'Caméra'].map((g) => `<div><b>${g}</b>${COMMANDS.filter((c) => c.group === g).map((c) => `<span>${esc(say(c))}<small>${esc(words(c).slice(1).join(' · '))}</small></span>`).join('')}</div>`).join('')}</div></details>`;
    $('#ccPhone').onclick = () => openPhone();
    if ($('#ccWin')) $('#ccWin').onclick = () => api.voice.windowsPage('voix');
    if ($('#ccOn')) {
      $('#ccOn').onchange = (e) => coachSave({ on: e.target.checked });
      $('#ccTalk').onchange = (e) => coachSave({ talk: e.target.value });
      $('#ccVoice').onchange = (e) => coachSave({ voice: e.target.value });
      $('#ccTry').onclick = () => {
        if (speaker) speaker.close();
        speaker = new Speaker(C(), coachMute);
        speaker.say({ text: 'Dans dix secondes : 5 minutes à 280 watts. Allez !' });
      };
    }
    if ($('#tkTry')) $('#tkTry').onclick = () => void tryMic();
    $('#vcMic').onchange = (e) => {
      save({ mic: e.target.value });
      const again = !!ear;
      stop();
      draw();
      if (again) void test();
    };
    $('#vcOut').onchange = (e) => {
      save({ out: e.target.value });
      getMusic().setOutput(e.target.value).catch(() => toast('Cette sortie ne répond pas.', 'warn'));
    };
    $('#vcFind').onclick = () => find(true);
    $('#vcBeep').onclick = () => beep().catch((e) => toast(e.message, 'error'));
    $('#vcPair').onclick = () => {
      toast('Associez le casque dans la fenêtre de Windows, puis revenez ici : il apparaît tout seul.', 'info', 9000);
      api.voice.windowsPage('bluetooth');
    };
    if ($('#vcGet')) $('#vcGet').onclick = get;
    if ($('#vcOn')) $('#vcOn').onchange = (e) => save({ on: e.target.checked });
    if ($('#vcTest')) $('#vcTest').onclick = () => {
      if (ear) {
        stop();
        draw();
      } else void test();
    };
  };
  // My voice as the others will have it: coded, decoded, then played to me alone
  async function tryMic() {
    if (trial) return;
    const got = [], mic = new TalkMic((p) => got.push(p)), voices = new TalkVoices({ volume: talkSettings().volume, rest: new MusicRest() });
    const say = (t) => $('#tkSaid') && ($('#tkSaid').textContent = t), rest = (ms) => new Promise((r) => setTimeout(r, ms));
    trial = { close: () => (mic.close(), voices.close()) };
    const show = (v) => {
      if ($('#tkTry')) $('#tkTry').disabled = v;
      if ($('#tkMeter')) $('#tkMeter').hidden = !v;
    };
    show(true);
    mic.addEventListener('level', ({ detail }) => $('#tkMeter') && ($('#tkMeter i').style.width = `${Math.min(100, Math.round(Math.sqrt(detail) * 130))}%`));
    try {
      say('Un instant…');
      await mic.open({ meter: true });
      say('Parlez maintenant…');
      await rest(4000);
      mic.close();
      show(false);
      const words = got.map((b) => readVoice(new Uint8Array([0, ...b]))).filter((p) => !p.end);
      if (!words.length) say('Rien n’a été entendu. Choisissez un autre micro ci-dessus, ou parlez plus près.');
      else {
        say('Voici ce que les autres entendront.');
        for (let i = 0; i < words.length && !voices.over; i++) {
          voices.hear(0, words[i]);
          if (i > 3) await rest(58);
        }
        await rest(700);
        say('C’est tout bon si vous vous êtes bien entendu. Sinon, rapprochez le micro.');
      }
    } catch (e) {
      say('Le micro ne s’ouvre pas.');
      toast(e.message, 'warn', 9000, /Confidentialité/.test(e.message) ? { label: 'Ouvrir ce réglage', run: () => api.voice.windowsPage('micro') } : null);
    }
    trial.close();
    trial = null;
    show(false);
  }
  async function find(ask) {
    try {
      // (the names are only given to who may listen)
      if (ask) (await openMic(V().mic)).getTracks().forEach((t) => t.stop());
      dev = await soundDevices();
      named = ask || dev.mics.some((d) => !/^Micro \d+$/.test(d.label));
    } catch (e) {
      toast(e.message, 'warn', 9000, /Confidentialité/.test(e.message) ? { label: 'Ouvrir ce réglage', run: () => api.voice.windowsPage('micro') } : null);
      dev = await soundDevices().catch(() => dev);
    }
    if (!ear && !trial) draw();
  }
  async function beep() {
    const c = new AudioContext();
    if (V().out && c.setSinkId) await c.setSinkId(V().out);
    const g = c.createGain();
    g.gain.value = 0;
    g.connect(c.destination);
    [523, 659, 784].forEach((f, i) => {
      const o = c.createOscillator(), t = c.currentTime + 0.05 + i * 0.22;
      o.frequency.value = f;
      o.connect(g);
      g.gain.setTargetAtTime(0.25, t, 0.01);
      g.gain.setTargetAtTime(0, t + 0.14, 0.03);
      o.start(t);
      o.stop(t + 0.22);
    });
    setTimeout(() => c.close(), 1500);
  }
  async function get() {
    part = 0;
    draw();
    const off = api.voice.onProgress((p) => {
      part = p;
      const b = $('#vcGet');
      if (b) b.innerHTML = `${icon('download', 16)} Téléchargement : ${Math.round(p * 100)} %`;
    });
    try {
      st = await api.voice.download();
      save({ on: true });
      toast('Reconnaissance vocale prête : faites le test.', 'ok', 6000);
    } catch (e) {
      toast(e.message, 'error', 8000);
    }
    off();
    part = null;
    draw();
  }
  async function test() {
    const e = (ear = new Ear());
    draw();
    e.addEventListener('level', ({ detail }) => $('#vcLevel') && ($('#vcLevel').style.width = `${Math.min(100, Math.round(Math.sqrt(detail) * 110))}%`));
    e.addEventListener('heard', ({ detail: { text, command } }) => {
      if (!$('#vcHeard')) return;
      $('#vcHeard').innerHTML = command ? `<b class="ok">✓ Compris : ${esc(command.label)}</b>` : `Entendu${text ? ` : « ${esc(text)} »` : ''}, mais ce n’est pas une commande. Commencez par « Cyclo ».`;
      if (!command) return;
      const li = document.createElement('li');
      li.textContent = `${new Date().toLocaleTimeString('fr-FR')} · ${command.group} · ${command.label}`;
      $('#vcLog').prepend(li);
      while ($('#vcLog').children.length > 6) $('#vcLog').lastChild.remove();
    });
    e.addEventListener('stopped', ({ detail }) => {
      if (ear === e) ear = null;
      draw();
      toast(detail, 'warn', 7000);
    });
    try {
      await e.open();
      if (ear !== e) return;
      $('#vcHeard').innerHTML = 'À vous : dites « <b>Cyclo, pause</b> » ou « <b>Cyclo, vue drone</b> ».';
      if (!named) dev = await soundDevices();
    } catch (x) {
      if (ear !== e) return;
      ear = null;
      draw();
      toast(x.message, 'warn', 9000);
    }
  }
  function stop() {
    const e = ear;
    ear = null;
    if (e) e.close();
  }
  const changed = () => void find(false);
  navigator.mediaDevices.addEventListener('devicechange', changed);
  draw();
  void find(false);
  api.voice.status().then((s) => {
    st = s;
    if (!ear) draw();
  }).catch(() => {});
  return {
    el,
    dispose() {
      navigator.mediaDevices.removeEventListener('devicechange', changed);
      if (speaker) speaker.close();
      if (trial) trial.close();
      stop();
    },
  };
}
