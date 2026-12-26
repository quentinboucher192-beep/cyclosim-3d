// The choice of the hour and of the weather: before a ride, during it, in the preview,
// in the replay and in the settings.
import { icon } from './icons.js';
import { HOURS, SKIES, clock, dayName, isNight, skyName } from '../world/day.js';
import { PACES, choice, hourNow, wallClock } from '../ride/daylight.js';

const SKY_ICON = { clear: 'sun', few: 'cloudsun', grey: 'cloud', mist: 'mist', rain: 'rain', snow: 'snow' };
export const dayIcon = (c) => {
  const d = choice(c), hour = d.real ? hourNow() : d.hour;
  return isNight(hour) ? 'moon' : SKY_ICON[d.sky];
};
export const daySaid = (c) => {
  const d = choice(c);
  return d.real ? `Heure réelle (${clock(wallClock())}), ${skyName(d.sky, hourNow()).toLowerCase()}` : dayName(d);
};
// The next of the hours, for the key J
export const nextHour = (hour) => (HOURS.find((h) => h.hour > hour + 0.05) || HOURS[0]).hour;

// el: where it goes. onChange(choice). pace: with « the hour goes on ». Returns set(choice).
export function dayPicker(el, value, onChange, { pace = true, real = true } = {}) {
  let d = choice(value);
  el.classList.add('day-pick');
  el.innerHTML = `
    <div class="dp-hours">${HOURS.map((h) => `<button type="button" data-h="${h.hour}">${h.name}</button>`).join('')}${real ? '<button type="button" data-h="real" title="La même lumière que dehors, à l’heure de votre ordinateur">Heure réelle</button>' : ''}</div>
    <div class="dp-line"><input type="range" class="dp-range" min="0" max="23.95" step="0.05" aria-label="Heure"><b class="dp-clock"></b></div>
    <div class="dp-skies">${SKIES.map((s) => `<button type="button" data-k="${s.id}">${icon(SKY_ICON[s.id], 16)}<span>${s.name}</span></button>`).join('')}</div>
    ${pace ? `<select class="input dp-pace" aria-label="Le temps qui passe">${PACES.map(([v, name]) => `<option value="${v}">${name}</option>`).join('')}</select>` : ''}`;
  const $ = (q) => el.querySelector(q), range = $('.dp-range'), going = $('.dp-pace');
  const show = () => {
    const hour = d.real ? hourNow() : d.hour;
    range.value = String(hour);
    $('.dp-clock').textContent = clock(d.real ? wallClock() : hour);
    el.querySelectorAll('[data-h]').forEach((b) => b.classList.toggle('on', d.real ? b.dataset.h === 'real' : Math.abs(+b.dataset.h - d.hour) < 0.03));
    el.querySelectorAll('[data-k]').forEach((b) => {
      b.classList.toggle('on', b.dataset.k === d.sky);
      b.querySelector('span').textContent = skyName(b.dataset.k, hour);
    });
    if (going) going.value = String(d.pace);
  };
  const set = (more) => {
    d = choice({ ...d, ...more });
    show();
    onChange({ ...d });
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
      set({ sky: b.dataset.k });
    };
  });
  range.oninput = () => set({ real: false, hour: +range.value });
  range.onchange = () => range.blur();
  if (going)
    going.onchange = () => {
      set({ pace: +going.value });
      going.blur();
    };
  show();
  return (c) => {
    d = choice(c);
    show();
  };
}

// The same in a small panel over the 3D, opened by a button of its bar.
export function dayPanel(button, value, onChange, opts = {}) {
  const box = document.createElement('div');
  box.className = 'glass day-panel';
  box.hidden = true;
  box.innerHTML = '<div class="dp-head"><b>Heure et météo</b><button type="button" class="ctrl sm" title="Fermer">✕</button></div>';
  const body = document.createElement('div');
  box.append(body);
  if (opts.note) box.insertAdjacentHTML('beforeend', `<div class="muted small dp-note">${opts.note}</div>`);
  button.closest('.ride-screen, .replay-screen, body').append(box);
  const paint = (c) => {
    button.innerHTML = icon(dayIcon(c), 20);
    button.title = `Heure et météo : ${daySaid(c)}${opts.key ? ` (${opts.key})` : ''}`;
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
  return { paint, open, get shown() { return !box.hidden; } };
}
