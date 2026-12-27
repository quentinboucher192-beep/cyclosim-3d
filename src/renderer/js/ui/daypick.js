// The choice of the hour, of the weather and of the season: before a ride, during it, in the preview,
// in the replay and in the settings.
import { icon } from './icons.js';
import { HOURS, SKIES, clock, dayName, isNight, skyName } from '../world/day.js';
import { PACES, choice, hourNow, seasonThen, wallClock } from '../ride/daylight.js';
import { SEASONS } from '../world/seasons.js';
import { skyThere, sorry } from '../ride/outside.js';
import { api } from '../api.js';
import { toast } from './dom.js';

const SKY_ICON = { clear: 'sun', few: 'cloudsun', grey: 'cloud', mist: 'mist', rain: 'rain', snow: 'snow' };
export const dayIcon = (c) => {
  const d = choice(c), hour = d.real ? hourNow() : d.hour;
  return isNight(hour) ? 'moon' : SKY_ICON[d.sky];
};
const seasonSaid = (d) => (d.season === 'summer' ? '' : `, ${SEASONS.find((s) => s.id === seasonThen(d)).name.toLowerCase()}`);
export const daySaid = (c) => {
  const d = choice(c);
  return (d.live ? 'Comme dehors : ' : '') + (d.real ? `${d.live ? 'h' : 'H'}eure réelle (${clock(wallClock())}), ${skyName(d.sky, hourNow()).toLowerCase()}` : dayName(d)) + seasonSaid(d);
};
// The next of the hours, for the key J
export const nextHour = (hour) => (HOURS.find((h) => h.hour > hour + 0.05) || HOURS[0]).hour;

// el: where it goes. onChange(choice). pace: with « the hour goes on ». spot(): the place of the
// route, [lat, lon], for « Comme dehors » (not known: it is looked up when the ride begins).
// Returns set(choice).
export function dayPicker(el, value, onChange, { pace = true, real = true, spot = null } = {}) {
  let d = choice(value), asked = 0;
  el.classList.add('day-pick');
  el.innerHTML = `
    <div class="dp-hours">${HOURS.map((h) => `<button type="button" data-h="${h.hour}">${h.name}</button>`).join('')}${real ? '<button type="button" data-h="real" title="La même lumière que dehors, à l’heure de votre ordinateur">Heure réelle</button>' : ''}</div>
    <div class="dp-line"><input type="range" class="dp-range" min="0" max="23.95" step="0.05" aria-label="Heure"><b class="dp-clock"></b></div>
    <div class="dp-skies">${SKIES.map((s) => `<button type="button" data-k="${s.id}">${icon(SKY_ICON[s.id], 16)}<span>${s.name}</span></button>`).join('')}${real ? `<button type="button" data-live title="La vraie météo du lieu, maintenant ou à l’heure choisie : ciel, pluie, neige ou brume (Open-Meteo). Sans effet sur la vitesse ni la résistance">${icon('mountain', 16)}<span>Comme dehors</span></button>` : ''}</div>
    <div class="dp-hours" role="group" aria-label="Saison">${SEASONS.map((s) => `<button type="button" data-s="${s.id}">${s.name}</button>`).join('')}<button type="button" data-s="date" title="La saison du jour de la sortie, selon le lieu et l’altitude du parcours">Selon la date</button></div>
    ${pace ? `<select class="input dp-pace" aria-label="Le temps qui passe">${PACES.map(([v, name]) => `<option value="${v}">${name}</option>`).join('')}</select>` : ''}`;
  const $ = (q) => el.querySelector(q), range = $('.dp-range'), going = $('.dp-pace'), live = $('[data-live]');
  const show = () => {
    const hour = d.real ? hourNow() : d.hour;
    range.value = String(hour);
    $('.dp-clock').textContent = clock(d.real ? wallClock() : hour);
    el.querySelectorAll('[data-h]').forEach((b) => b.classList.toggle('on', d.real ? b.dataset.h === 'real' : Math.abs(+b.dataset.h - d.hour) < 0.03));
    el.querySelectorAll('[data-k]').forEach((b) => {
      b.classList.toggle('on', b.dataset.k === d.sky);
      b.querySelector('span').textContent = skyName(b.dataset.k, hour);
    });
    el.querySelectorAll('[data-s]').forEach((b) => b.classList.toggle('on', b.dataset.s === d.season));
    if (live) live.classList.toggle('on', d.live);
    if (going) going.value = String(d.pace);
  };
  const set = (more) => {
    d = choice({ ...d, ...more });
    asked++;
    show();
    onChange({ ...d });
    // (another hour: its own sky)
    if (d.live && !more.sky && ('hour' in more || 'real' in more)) void look(d);
  };
  // The sky of outside for this choice. No answer: nothing changes
  const look = async (c) => {
    if (!spot) return d.live ? null : set({ ...c, live: true });
    const mine = ++asked;
    if (live) live.style.opacity = '0.6';
    try {
      const sky = await skyThere(api.weather.along, spot(), c);
      if (mine === asked) set({ real: c.real, hour: c.hour, pace: c.pace, live: true, sky });
    } catch (e) {
      if (mine === asked) toast(sorry(e), 'warn', 6000);
    }
    if (live) live.style.opacity = '';
  };
  if (live)
    live.onclick = () => {
      live.blur();
      if (d.live) set({ live: false, sky: d.sky });
      else void look({ ...d, real: true, pace: going ? 1 : 0 }); // (now; or choose another hour then)
    };
  el.querySelectorAll('[data-h]').forEach((b) => {
    b.onclick = () => {
      b.blur();
      if (b.dataset.h === 'real') set({ real: true, pace: going ? 1 : 0 });
      else set({ real: false, hour: +b.dataset.h });
    };
  });
  el.querySelectorAll('[data-k]').forEach((b) => {
    b.onclick = () => {
      b.blur();
      set({ sky: b.dataset.k, live: false });
    };
  });
  el.querySelectorAll('[data-s]').forEach((b) => {
    b.onclick = () => {
      b.blur();
      set({ season: b.dataset.s });
    };
  });
  // (while it slides, the light only; then its sky)
  range.oninput = () => set({ real: false, hour: +range.value, ...(d.live ? { sky: d.sky } : {}) });
  range.onchange = () => {
    range.blur();
    if (d.live) void look(d);
  };
  if (going)
    going.onchange = () => {
      set({ pace: +going.value });
      going.blur();
    };
  show();
  const put = (c) => {
    d = choice(c);
    asked++;
    show();
  };
  put.look = () => (d.live ? look(d) : null);
  return put;
}

// The same in a small panel over the 3D, opened by a button of its bar.
export function dayPanel(button, value, onChange, opts = {}) {
  const box = document.createElement('div');
  box.className = 'glass day-panel';
  box.hidden = true;
  box.innerHTML = '<div class="dp-head"><b>Heure, météo et saison</b><button type="button" class="ctrl sm" title="Fermer">✕</button></div>';
  const body = document.createElement('div');
  box.append(body);
  if (opts.note) box.insertAdjacentHTML('beforeend', `<div class="muted small dp-note">${opts.note}</div>`);
  button.closest('.ride-screen, .replay-screen, body').append(box);
  const paint = (c) => {
    button.innerHTML = icon(dayIcon(c), 20);
    button.title = `Heure, météo et saison : ${daySaid(c)}${opts.key ? ` (${opts.key})` : ''}`;
  };
  let now = value();
  const set = dayPicker(body, now, (c) => {
    paint(c);
    onChange(c);
  }, opts);
  const open = (on) => {
    box.hidden = !on;
    button.classList.toggle('on', on);
    if (on) set((now = value()));
  };
  const outside = (e) => {
    if (!button.isConnected) return document.removeEventListener('pointerdown', outside, true);
    if (!box.hidden && !box.contains(e.target) && !button.contains(e.target)) open(false);
  };
  document.addEventListener('pointerdown', outside, true);
  box.querySelector('.dp-head button').onclick = () => open(false);
  button.onclick = () => {
    button.blur();
    open(box.hidden);
  };
  paint(now);
  // (another hour, by a key: its own sky)
  const again = () => {
    set(value());
    void set.look();
  };
  return { paint, open, again, get shown() { return !box.hidden; } };
}
