// « Écrans »: the ride on a television. What Windows shows first (a cable, « Diffuser »):
// the spectator screen over there, or the ride itself; then the devices of the home
// network. The names come from outside: they are written as text, never as a page.
// (src/main/ecran.js does the rest)
import { api } from '../api.js';
import { state } from '../state.js';
import { setLimit } from '../world/limit.js';
import { esc, modal, toast } from './dom.js';
import { icon } from './icons.js';
import { networkPart } from './screensnet.js';

const NONE = { displays: [], twin: false, show: null, game: null, web: { on: false, urls: [], pages: 0 }, devices: [] };
const WAYS = { show: 'Écran spectateur', game: 'Le jeu sur la télé' };
let now = NONE, lost = null; // (lost: { key, mode }, unplugged while it was used)
const heard = new Set();

// what was chosen: { screens: { [key]: { mode, auto, beside } }, last, view }
const kept = () => (state.settings.screens ||= { screens: {} });
const choiceOf = (key) => (kept().screens ||= {})[key] || {};
function keep(key, more) {
  kept().screens[key] = { ...choiceOf(key), ...more };
  void state.save();
}
// shown: somebody looks at the spectator screen
const shownOf = (s) => !!(s.show || s.web.on || s.devices.some((d) => d.on));
// (looked: the page is open, but nobody reads it: nothing is sent)
const looked = (s) => !!(s.show || s.web.pages || s.devices.some((d) => d.on));
export const screensNow = () => ({ shown: looked(now) });
export const wantsView = () => !!kept().view && now.web.pages > 0;
export const onScreens = (f) => (heard.add(f), () => heard.delete(f));
const set = (s) => {
  if (!s) return;
  const twins = s.twin && !now.twin;
  now = s;
  if (twins) twinNote();
  for (const f of heard) f(s);
};
const others = () => now.displays.filter((d) => !d.own);

// ------------------------------------------------------- one display ---
export async function useDisplay(d, mode) {
  lost = null;
  try {
    if (mode === 'game') {
      if (now.show === d.id) await api.ecran.hide();
      set(await api.ecran.game(d.id, { beside: !!choiceOf(d.key).beside }));
    } else {
      if (now.game) await api.ecran.home();
      set(await api.ecran.show(d.id));
    }
    keep(d.key, { mode });
  } catch (e) {
    toast(e.message, 'warn', 6000);
  }
}
async function leaveDisplay(d) {
  if (d.game) set(await api.ecran.home());
  if (d.show) set(await api.ecran.hide());
}
export const screensHome = async () => now.game && set(await api.ecran.home());

// ------------------------------------------------------------ notice ---
let note = null;
const noNote = () => {
  if (note) note.remove();
  note = null;
};
// actions: [{ label, run, main }]
function say(title, text, actions, ms = 20000) {
  noNote();
  const el = (note = document.createElement('div'));
  el.className = document.querySelector('#cTv') ? 'tv-note low' : 'tv-note'; // (in a ride: under the watts)
  el.setAttribute('role', 'status');
  el.innerHTML = `<span class="tv-ico">${icon('tv', 22)}</span><div><b></b><small></small></div><div class="tv-acts">${actions.map((a, i) => `<button class="btn sm${a.main ? ' primary' : ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}</div><button class="icon-btn" data-i="x" aria-label="Fermer">✕</button>`;
  el.querySelector('b').textContent = title;
  el.querySelector('small').textContent = text;
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    noNote();
    if (actions[b.dataset.i]) void actions[b.dataset.i].run();
  });
  document.body.append(el);
  let t = setTimeout(() => note === el && noNote(), ms);
  el.onmouseenter = () => clearTimeout(t);
  el.onmouseleave = () => (t = setTimeout(() => note === el && noNote(), 4000));
}
function found(d) {
  const c = choiceOf(d.key), here = () => now.displays.find((x) => x.id === d.id) || d;
  if (!c.seen) keep(d.key, { seen: true });
  const order = c.mode === 'game' ? ['game', 'show'] : ['show', 'game'];
  say(`Télé détectée : ${d.name}`, c.mode ? `La dernière fois : ${WAYS[c.mode].toLowerCase()}.` : 'La 3D peut rester sur le PC, ou passer sur la télé.', order.map((m, i) => ({ label: WAYS[m], main: !i, run: () => useDisplay(here(), m) })));
}
const twinNote = () => say('La télé montre la même image que le PC', 'Windows est en mode « Dupliquer ». Avec « Étendre », la télé peut avoir son propre écran.', [{ label: 'Comment faire ?', main: true, run: () => openScreens() }]);

api.ecran.onLimit(setLimit);
api.ecran.onChange(set);
api.ecran.onNews((e) => {
  if (e.what === 'in') {
    const d = now.displays.find((x) => x.id === e.id) || e, back = lost && lost.key === d.key && lost.mode;
    if (back) {
      toast(`${d.name} est de nouveau là.`, 'ok');
      void useDisplay(d, back);
    } else found(d);
  } else if (e.what === 'lost' && e.key !== undefined) {
    noNote();
    lost = { key: e.key, mode: e.mode };
    toast(e.mode === 'game' ? `${e.name} est débranchée : le jeu revient sur le PC, la sortie continue.` : `${e.name} est débranchée : la sortie continue.`, 'warn', 7000);
  } else if (e.what === 'out') noNote();
  else if (e.what === 'device') toast(e.text, e.type || 'info', 7000);
});

// at the opening of the application: a television that is there already is said once
export async function screensStart() {
  const s = await api.ecran.state();
  if (!s) return;
  set(s);
  const d = others().find((x) => !choiceOf(x.key).seen);
  if (d) setTimeout(() => others().some((x) => x.id === d.id) && found(d), 2500);
}
// before a ride: what is wanted at each ride
export async function screensRide() {
  const d = others().find((x) => choiceOf(x.key).auto && choiceOf(x.key).mode);
  if (d && !now.show && !now.game) await Promise.race([useDisplay(d, choiceOf(d.key).mode), new Promise((r) => setTimeout(r, 4000))]);
}

// ------------------------------------------------------------- panel ---
const size = (d) => `${d.width} × ${d.height}${d.hz ? ` · ${d.hz} images/s` : ''}`;
function card(d) {
  const c = choiceOf(d.key), on = d.show || d.game;
  return `<div class="tv-card${on ? ' on' : ''}" data-id="${esc(d.id)}">
    <div class="tv-head"><span class="dev-icon">${icon('tv', 24)}</span><div class="grow"><b class="tv-name">${esc(d.name)}</b><div class="muted small">${size(d)}</div></div>${on ? `<button class="btn" data-do="stop">${icon('x', 14)} Arrêter</button>` : ''}</div>
    <div class="tv-two">
      <button class="tv-way${d.show ? ' on' : ''}" data-do="show" aria-pressed="${!!d.show}"><b>Écran spectateur sur la télé</b><span>La 3D reste sur le PC. La télé montre la carte, vos watts, le cardio et le classement en grand.</span></button>
      <button class="tv-way${d.game ? ' on' : ''}" data-do="game" aria-pressed="${!!d.game}"><b>Le jeu sur la télé</b><span>La sortie passe en plein écran sur la télé, sans plus de calcul qu’en plein écran sur le PC.</span></button>
    </div>
    <div class="row gap wrap small"><label class="check"><input type="checkbox" data-c="auto"${c.auto ? ' checked' : ''}${c.mode ? '' : ' disabled'}> Faire pareil à chaque sortie</label><label class="check"><input type="checkbox" data-c="beside"${c.beside ? ' checked' : ''}> Avec le jeu sur la télé, écran spectateur sur le PC</label></div>
    ${d.hz && d.hz < 50 ? `<p class="notice warn small">Cette télé est réglée à ${d.hz} images par seconde : l’image sera moins fluide. Dans l’affichage de Windows, choisissez 60 Hz, au besoin en 1920 × 1080.</p>` : ''}
  </div>`;
}
const twins = () => `<div class="notice warn"><div><b>La télé montre la même image que le PC.</b><p class="small">Windows est en mode « Dupliquer » : le logiciel ne voit qu’un seul écran. Appuyez sur <b>Windows + P</b>, puis choisissez <b>Étendre</b>. La télé apparaît alors ici.</p><button class="btn sm" data-do="panel">Ouvrir l’affichage de Windows</button></div></div>`;
const empty = () => `<div class="tv-none">${icon('tv', 34)}<div><b>Aucune télé branchée</b><p class="muted small">Reliez-la au PC par un câble HDMI et choisissez la bonne entrée sur la télé : elle apparaît ici toute seule. Si elle montre la même image que le PC, appuyez sur <b>Windows + P</b>, puis <b>Étendre</b>.</p><button class="btn sm" data-do="panel">Ouvrir l’affichage de Windows</button></div></div>`;

export function openScreens() {
  noNote();
  let net = null;
  const m = modal({ title: 'Écrans', wide: true, onClose: () => (off(), net && net.close()), content: '<div class="tv-panel"><div id="tvHere"></div><div id="tvNet"></div></div>' });
  const box = m.body.querySelector('#tvHere');
  let drawn = '';
  const draw = () => {
    const l = others(), html = `<h3>Branchée au PC</h3>${l.map(card).join('')}${now.twin ? twins() : l.length ? '' : empty()}<p class="muted small">Sans câble : appuyez sur <b>Windows + K</b> pour relier une télé compatible. Elle apparaît ensuite ici comme un écran.</p>`;
    if (html !== drawn) box.innerHTML = drawn = html;
    if (net) net.draw(now);
  };
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-do]'), el = e.target.closest('[data-id]'), d = el && now.displays.find((x) => x.id === el.dataset.id);
    if (!b) return;
    if (b.dataset.do === 'panel') return void api.ecran.panel();
    if (!d) return;
    b.disabled = true;
    if (b.dataset.do === 'stop' || (d.show && b.dataset.do === 'show') || (d.game && b.dataset.do === 'game')) await leaveDisplay(d);
    else await useDisplay(d, b.dataset.do);
    drawn = '';
    draw();
  });
  box.addEventListener('change', (e) => {
    const el = e.target.closest('[data-id]'), d = el && now.displays.find((x) => x.id === el.dataset.id);
    if (d && e.target.dataset.c) keep(d.key, { [e.target.dataset.c]: e.target.checked });
    if (d && d.game && e.target.dataset.c === 'beside') void (e.target.checked ? api.ecran.show(now.displays.find((x) => x.own).id, { beside: true }) : api.ecran.hide()).then(set);
  });
  const off = onScreens(draw);
  net = networkPart(m.body.querySelector('#tvNet'), { kept, save: () => void state.save(), set });
  draw();
  void api.ecran.state().then(set);
}

// ------------------------------------------------ Appareils, the ride ---
const line = () => {
  const d = now.displays.find((x) => x.show || x.game), n = now.devices.filter((x) => x.on);
  if (d) return `${d.game ? 'Le jeu est' : 'Écran spectateur'} sur ${d.name}`;
  if (n.length) return `Écran spectateur sur ${n.map((x) => x.name).join(', ')}`;
  if (now.web.on) return 'Page ouverte sur le réseau de la maison';
  const l = others();
  return l.length ? `${l.map((x) => x.name).join(', ')} : ${l.length > 1 ? 'prêtes' : 'prête'}` : 'Votre sortie en direct sur une télé ou un autre écran de la maison.';
};
export function screensCard() {
  const el = document.createElement('div');
  el.className = 'card tv-line';
  el.innerHTML = `<span class="dev-icon">${icon('tv', 22)}</span><div class="grow"><div class="card-title">Écrans</div><div class="muted small" id="tvLine"></div></div><button class="btn primary" id="tvOpen">Choisir un écran</button>`;
  const draw = () => {
    if (!el.isConnected && el.dataset.in) return off();
    if (el.isConnected) el.dataset.in = 1;
    el.querySelector('#tvLine').textContent = line();
  };
  const off = onScreens(draw);
  el.querySelector('#tvOpen').onclick = openScreens;
  draw();
  return el;
}
// « affiche sur la télé », « arrête la télé » -> what is written of it
export function screensVoice(on) {
  if (!on) {
    if (!shownOf(now) && !now.game) return null;
    void api.ecran.stop().then(set);
    return 'Télé arrêtée';
  }
  const d = others()[0];
  if (d) void useDisplay(d, choiceOf(d.key).mode || 'show');
  else openScreens();
  return d ? `Sur la télé : ${WAYS[choiceOf(d.key).mode || 'show'].toLowerCase()}` : 'Aucune télé branchée : choisissez un écran';
}
export function screensButton(b) {
  const draw = () => {
    const on = shownOf(now) || !!now.game;
    b.classList.toggle('listening', on);
    b.title = on ? `Écrans : ${line()}` : 'Écrans : votre sortie sur la télé';
  };
  b.innerHTML = icon('tv', 20);
  b.onclick = () => (b.blur(), openScreens());
  draw();
  return onScreens(draw);
}
