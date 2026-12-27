// Speaking during a ride together, on the screen: my microphone (closed at the start of
// each ride), the voices of the others, who speaks. (The sound itself: cloud/talk.js)
import { state } from '../state.js';
import { toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { api } from '../api.js';
import { MusicRest, TalkMic, TalkVoices, canTalk, talkSettings } from '../cloud/talk.js';

export function talkBar(box, live) {
  if (!canTalk()) return null;
  const P = live.others, hushed = new Set(), on = live.on;
  box.querySelector('#tgRows').insertAdjacentHTML('beforebegin', `<div class="tk-bar"><button class="ctrl sm tk-mic" id="tkMic"></button><button class="ctrl sm" id="tkHear"></button><button class="ctrl sm" id="tkSet" title="Réglages du vocal" aria-label="Réglages du vocal">${icon('gear', 14)}</button></div>
    <div class="tk-set" id="tkBox" hidden>
      <label>Volume des voix<input type="range" min="0" max="100" step="5" id="tkVol"></label>
      <label class="check"><input type="radio" name="tkWay" value="auto"> Dès que je parle</label>
      <label class="check"><input type="radio" name="tkWay" value="hold"> Tant que je tiens la touche V</label>
      <p class="muted small">Un casque est conseillé : sans lui, votre micro peut reprendre le son des haut-parleurs. La musique se tait quand quelqu’un parle. Rien n’est enregistré.</p>
      <button class="btn sm" id="tkOff">Fermer mon micro</button>
    </div>`);
  const $ = (s) => box.querySelector(s);
  let S = talkSettings(), mic = null, opening = false, held = false, key = '', saying = false, ears = null, over = false, drawn = '';
  const nameOf = (k) => (P.riders.get(k) || {}).name;
  const rest = new MusicRest(), voices = new TalkVoices({ volume: S.volume, rest, off: (k) => hushed.has(nameOf(k)) });
  const save = (patch) => {
    S = { ...S, ...patch };
    state.settings.talk = S;
    void state.save();
  };
  const listen = () => {
    live.onVoice = S.hear ? (b) => voices.take(b) : null;
    live.say({ hear: S.hear ? 1 : 0 });
  };
  const paint = () => {
    if (over) return;
    const way = S.way === 'hold', b = $('#tkMic');
    const html = `${icon('mic', 14)} ${opening ? 'Ouverture…' : !mic ? (way ? 'Tenir pour parler' : 'Parler') : saying ? 'On vous entend' : way ? 'Tenir pour parler' : 'Micro ouvert'}`;
    if (html !== drawn) b.innerHTML = drawn = html;
    b.classList.toggle('open', !!mic);
    b.classList.toggle('saying', saying);
    b.title = way ? 'Maintenez ce bouton ou la touche V pendant que vous parlez.' : mic ? 'Votre micro est ouvert : votre voix part quand vous parlez. Cliquez, ou touche V, pour le fermer.' : 'Votre micro est fermé. Cliquez, ou touche V, pour parler aux autres.';
    $('#tkHear').innerHTML = icon(S.hear ? 'volume' : 'mute', 14);
    $('#tkHear').title = S.hear ? 'Vous entendez les autres. Cliquez pour couper le vocal.' : 'Vocal coupé : vous n’entendez personne. Cliquez pour le remettre.';
    $('#tkHear').classList.toggle('off', !S.hear);
    $('#tkHear').setAttribute('aria-label', S.hear ? 'Couper le vocal' : 'Remettre le vocal');
    $('#tkOff').hidden = !mic;
  };
  const shut = () => {
    const m = mic;
    mic = null;
    saying = false;
    if (m) m.close();
    paint();
  };
  async function openIt() {
    if (mic || opening || over) return;
    opening = true;
    paint();
    const m = (mic = new TalkMic((p) => {
      // (my music is silent too while I speak, unless I turned the voices off)
      if (live.voice(p) && p.length > 3 && S.hear) rest.speaks('me', 60);
    }));
    m.held = held;
    m.addEventListener('saying', ({ detail }) => mic === m && ((saying = detail), paint()));
    m.addEventListener('stopped', ({ detail }) => {
      if (mic !== m) return;
      shut();
      toast(`Votre micro s’est fermé. ${detail}`, 'warn', 7000);
    });
    try {
      await m.open({ way: S.way });
    } catch (e) {
      if (mic === m) mic = null;
      if (!over) toast(`On ne peut pas vous entendre. ${e.message}`, 'warn', 9000, /Confidentialité/.test(e.message) ? { label: 'Ouvrir ce réglage', run: () => api.voice.windowsPage('micro') } : null);
    }
    opening = false;
    if (over) m.close();
    paint();
    if (mic && !over && ears && !ears.some((k) => k !== P.me)) toast('Votre micro est ouvert, mais personne n’écoute le vocal pour l’instant.', 'info', 5000);
  }
  const hold = (v, at) => {
    if (S.way !== 'hold' || held === v) return;
    held = v;
    if (mic) mic.hold(v, at);
    else if (v) void openIt();
  };
  const press = () => (mic && !opening ? shut() : void openIt());

  $('#tkMic').onclick = (e) => {
    e.currentTarget.blur();
    if (S.way !== 'hold') press();
  };
  $('#tkMic').onpointerdown = (e) => hold(true, e.timeStamp);
  $('#tkHear').onclick = (e) => {
    e.currentTarget.blur();
    save({ hear: !S.hear });
    if (!S.hear) {
      shut(); // (the whole of the voices: neither heard nor speaking)
      voices.reset();
    }
    listen();
    paint();
  };
  $('#tkSet').onclick = (e) => {
    e.currentTarget.blur();
    $('#tkBox').hidden = !$('#tkBox').hidden;
  };
  $('#tkOff').onclick = shut;
  $('#tkVol').value = S.volume;
  $('#tkVol').oninput = (e) => voices.setVolume(+e.target.value);
  $('#tkVol').onchange = (e) => {
    save({ volume: +e.target.value });
    e.target.blur();
  };
  for (const r of box.querySelectorAll('[name=tkWay]')) {
    r.checked = r.value === S.way;
    r.onchange = () => {
      hold(false);
      save({ way: r.value });
      shut();
      r.blur();
    };
  }
  const isV = (e) => (e.key === 'v' || e.key === 'V') && !e.ctrlKey && !e.altKey && !e.metaKey;
  const onDown = (e) => {
    if (!isV(e) || e.repeat || document.querySelector('.modal-back') || (e.target.tagName === 'INPUT' && !/radio|range|checkbox/.test(e.target.type)) || e.target.tagName === 'SELECT') return;
    key = e.code;
    if (S.way === 'hold') hold(true, e.timeStamp);
    else press();
  };
  // (the key itself, whatever is held with it by then)
  const onUp = (e) => (e.type !== 'keyup' || e.code === key || /^v$/i.test(e.key)) && hold(false, e.timeStamp);
  window.addEventListener('keydown', onDown);
  for (const t of ['keyup', 'pointerup', 'pointercancel', 'blur']) window.addEventListener(t, onUp);
  const onLink = (e) => {
    voices.reset();
    if (e.detail) listen();
  };
  const onOut = (e) => voices.drop(e.detail);
  const onEars = (e) => (ears = e.detail);
  const onEnd = () => close();
  on.addEventListener('link', onLink);
  on.addEventListener('ears', onEars);
  on.addEventListener('out', onOut);
  on.addEventListener('end', onEnd);

  function close() {
    if (over) return;
    shut();
    over = true;
    live.onVoice = null;
    voices.close();
    window.removeEventListener('keydown', onDown);
    for (const t of ['keyup', 'pointerup', 'pointercancel', 'blur']) window.removeEventListener(t, onUp);
    on.removeEventListener('link', onLink);
    on.removeEventListener('ears', onEars);
    on.removeEventListener('out', onOut);
    on.removeEventListener('end', onEnd);
    for (const b of box.querySelectorAll('.tk-bar button')) b.disabled = true;
  }
  listen();
  paint();
  return {
    voices,
    get open() {
      return !!mic && !opening;
    },
    says: (k) => (k === 'me' ? saying : voices.says(k)),
    // the small button at the name of somebody
    mark(r) {
      const off = hushed.has(r.name), deaf = ears && !ears.includes(r.k);
      return `${deaf && !r.away ? `<em class="tk-deaf" title="N’écoute pas le vocal">${icon('mute', 12)}</em>` : ''}<button class="tk-hush${off ? ' off' : ''}" data-hush="${+r.k}" title="${off ? 'Entendre de nouveau' : 'Ne plus entendre'} cette personne" aria-label="${off ? 'Entendre de nouveau' : 'Ne plus entendre'} cette personne">${icon(off ? 'mute' : 'volume', 13)}</button>`;
    },
    hush(k) {
      const name = nameOf(k);
      if (!name) return;
      if (hushed.has(name)) hushed.delete(name);
      else hushed.add(name);
      voices.mute(k, hushed.has(name));
    },
    // said to the software: -> what is written of it
    mic(yes) {
      if (over || yes === !!mic) return null;
      if (yes) {
        if (S.way === 'hold') return null;
        void openIt();
        return 'Micro ouvert';
      }
      shut();
      return 'Micro fermé';
    },
    close,
  };
}
