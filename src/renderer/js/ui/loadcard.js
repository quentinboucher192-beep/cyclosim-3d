// The card of a loading: the name of the ride, what is going on, and a bar that only moves
// forward. (Its shine is drawn by the compositor: it moves even while the page is busy.)
import { esc } from './dom.js';
import { batteryLine } from './battery.js';

export function loadCard(el, title, onCancel) {
  el.innerHTML = `<div class="load-card">
    <div class="load-title">${esc(title)}</div>
    <div class="load-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Préparation"><i></i><s></s></div>
    <div class="load-line"><span class="load-what">Préparation…</span><b class="load-pct">0 %</b></div>
    <button class="btn ghost sm load-back">Annuler</button>
    <p class="load-note" hidden></p>
  </div>`;
  const $ = (s) => el.querySelector(s), offBattery = batteryLine($('.load-note'));
  const bar = $('.load-bar'), fill = $('.load-bar i'), what = $('.load-what'), pct = $('.load-pct');
  let best = 0, stopped = false;
  const card = {
    get stopped() {
      return stopped;
    },
    // k: 0 to 1
    show(k, text) {
      if (stopped) return;
      best = Math.max(best, Math.min(1, k || 0));
      fill.style.transform = `scaleX(${best.toFixed(4)})`;
      const n = Math.round(best * 100);
      pct.textContent = n + ' %';
      bar.setAttribute('aria-valuenow', n);
      if (text) what.textContent = text;
    },
    // Given up: it is said at once, the page follows when it can. (true: the first time)
    back() {
      if (stopped) return;
      stopped = true;
      what.textContent = 'Retour…';
      $('.load-back').disabled = true;
      if (onCancel) onCancel();
    },
    now: () => ({ k: best, text: what.textContent }),
    off: offBattery,
  };
  $('.load-back').onclick = card.back;
  return card;
}
