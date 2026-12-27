// « Téléphone »: the QR code that turns a phone of the same network into a dashboard
// and a remote, and to which the stories are given (src/main/phone.js does the rest).
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, modal, toast } from './dom.js';
import { icon } from './icons.js';
import { qrSvg } from './qr.js';

let on = false, now = { on: false, phones: 0, urls: [] };
const heard = new Set();
api.phone.onChange((st) => {
  now = st;
  for (const f of heard) f(st);
});
export const phoneOn = () => on;

export async function phoneStart(fresh = false) {
  now = await api.phone.start(fresh);
  on = true;
  if (!(state.settings.phone || {}).on) {
    state.settings.phone = { on: true };
    void state.save();
  }
  return now;
}
async function phoneStop() {
  on = false;
  await api.phone.stop();
  state.settings.phone = { on: false };
  void state.save();
}
// (once it was opened, it is there again at each launch)
export const phoneAgain = () => (state.settings.phone || {}).on && phoneStart().catch((e) => console.warn('phone', e.message));

// file: a story to give to the phone
export async function openPhone(file = null) {
  try {
    if (file) await api.phone.share(file);
    await phoneStart();
  } catch (e) {
    return void toast(e.message, 'error', 8000);
  }
  let at = 0, linked = now.phones > 0;
  const m = modal({ title: file ? 'Prendre la story sur le téléphone' : 'Votre téléphone comme compteur et télécommande', wide: true, onClose: () => heard.delete(change), content: '<div class="phone-box"></div>' });
  const box = m.body.querySelector('.phone-box');
  const draw = () => {
    const u = now.urls[at] || now.urls[0];
    box.innerHTML = !u ? `<p class="notice warn">Ce PC n’est relié à aucun réseau : connectez-le au même Wi-Fi que le téléphone, puis rouvrez cette fenêtre.</p>` : `
      <div class="phone-code">${qrSvg(u.url)}</div>
      <div class="phone-say">
        <ol><li>Le téléphone est sur <b>le même Wi-Fi</b> que ce PC.</li><li>Ouvrez son appareil photo et visez ce code.</li><li>Touchez le lien qui s’affiche.</li></ol>
        <p class="${now.phones ? 'ok' : 'muted'}">${now.phones ? `${icon('check', 16)} ${now.phones > 1 ? `${now.phones} téléphones reliés` : 'Téléphone relié'}` : 'En attente du téléphone…'}</p>
        ${now.urls.length > 1 ? `<label class="muted small">Rien ne se passe ? Essayez une autre connexion du PC<select class="input" id="phWay">${now.urls.map((x, i) => `<option value="${i}"${x === u ? ' selected' : ''}>${esc(x.name)} · ${esc(new URL(x.url).hostname)}</option>`).join('')}</select></label>` : ''}
        <p class="muted small">Si Windows ou l’antivirus demande une autorisation, acceptez pour les <b>réseaux privés</b>. Tout reste entre ce PC et le téléphone : rien ne passe par Internet.</p>
        <div class="row gap wrap"><button class="btn sm ghost" id="phNew">${icon('repeat', 14)} Changer de code</button><button class="btn sm ghost" id="phOff">${icon('x', 14)} Ne plus utiliser</button></div>
      </div>`;
    const $ = (s) => box.querySelector(s);
    if ($('#phWay')) $('#phWay').onchange = (e) => {
      at = +e.target.value;
      draw();
    };
    if ($('#phNew')) $('#phNew').onclick = async () => {
      await phoneStart(true);
      draw();
      toast('Nouveau code : l’ancien ne marche plus.', 'ok');
    };
    if ($('#phOff')) $('#phOff').onclick = async () => {
      await phoneStop();
      m.close();
      toast('Le téléphone est déconnecté.', 'info');
    };
  };
  const change = (st) => {
    if (st.phones && !linked) toast('Téléphone relié ✓', 'ok');
    linked = st.phones > 0;
    draw();
  };
  heard.add(change);
  draw();
}

// A ride: what the phone shows, and what it asks. tell() -> what is said, act(id) -> what was done
export function phoneRide({ tell, act }) {
  const timer = setInterval(() => on && now.phones && api.phone.say(tell()), 500);
  const off = api.phone.onAsk(({ n, id }) => api.phone.answer(n, act(id) || ''));
  return {
    destroy() {
      clearInterval(timer);
      off();
      api.phone.say(null);
    },
  };
}
