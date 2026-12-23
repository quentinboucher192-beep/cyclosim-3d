// What the rider sees while a ride or a replay is being prepared: its name, what
// is going on, and a bar that only moves forward, over a slow film of landscapes
// of the application. (All that moves is drawn by the compositor: it goes on
// even while the page is busy.)
import { esc } from './dom.js';
import { batteryLine } from './battery.js';

const VIEWS = 8, SHOWN = 5; // (assets/cine; not all of them each time: they weigh in the memory of the card)
let turn = Math.floor(Math.random() * VIEWS); // (another beginning each time)

function film(el) {
  const box = document.createElement('div');
  box.className = 'load-film';
  for (let i = 0; i < SHOWN; i++) {
    const im = new Image();
    im.alt = '';
    im.decoding = 'async';
    im.className = `m${(turn + i) % 4}`;
    im.style.animationDelay = `${i * 7 - 1.4}s`; // (the first one is there at once: see styles.css)
    im.onerror = () => {
      im.remove();
      if (!box.children.length) el.classList.remove('cine');
    };
    im.src = `assets/cine/${((turn + i) % VIEWS) + 1}.webp`;
    box.appendChild(im);
  }
  turn = (turn + SHOWN) % VIEWS;
  el.classList.add('cine');
  el.prepend(box);
}

export function loadingScreen(host, title, onCancel) {
  const el = document.createElement('div');
  el.className = 'load-screen';
  el.innerHTML = `<div class="load-card">
    <div class="load-title">${esc(title)}</div>
    <div class="load-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Préparation"><i></i><s></s></div>
    <div class="load-line"><span class="load-what">Préparation…</span><b class="load-pct">0 %</b></div>
    <button class="btn ghost sm load-back">Annuler</button>
    <p class="load-note" hidden></p>
  </div>`;
  film(el);
  host.appendChild(el);
  const $ = (s) => el.querySelector(s), offBattery = batteryLine($('.load-note'));
  const bar = $('.load-bar'), fill = $('.load-bar i'), what = $('.load-what'), pct = $('.load-pct');
  let best = 0, stopped = false;
  const cancel = () => {
    if (stopped) return;
    stopped = true;
    what.textContent = 'Retour…';
    $('.load-back').disabled = true;
    onCancel && onCancel();
  };
  const onKey = (e) => {
    if (e.key !== 'Escape' || document.querySelector('.modal-back')) return;
    e.stopPropagation();
    cancel();
  };
  window.addEventListener('keydown', onKey, true);
  $('.load-back').onclick = cancel;
  return {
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
    // A part of the bar: k from 0 to 1 there goes from a to b here.
    part(a, b) {
      return (k, text) => this.show(a + (b - a) * k, text);
    },
    // Until what was shown is on the screen (before a long piece of work).
    painted() {
      return new Promise((res) => {
        const t = setTimeout(res, 120);
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            clearTimeout(t);
            res();
          })
        );
      });
    },
    close() {
      offBattery();
      window.removeEventListener('keydown', onKey, true);
      el.classList.add('gone');
      setTimeout(() => el.remove(), 400);
    },
  };
}
