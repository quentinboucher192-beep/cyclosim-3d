// The year of the rider, in pages that follow one another (a click, the arrows or the
// time that passes), and one upright picture to share.
import { api } from '../api.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtNum } from '../ui/format.js';
import { durLabel } from '../stats/power.js';
import { drawYear } from '../ui/yearart.js';
import { openPhone } from '../ui/phonebox.js';

const day = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' });
export const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const WEEK = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const EVEREST = 8849, EIFFEL = 330, CROISSANT = 230; // (m, m, kcal)
const many = (n, one, more = one + 's') => `${fmtNum(n)} ${n > 1 ? more : one}`;
const hours = (s) => (s >= 5400 ? `${fmtNum(s / 3600, s < 36000 ? 1 : 0)} heures` : `${fmtNum(s / 60)} minutes`);

// The pages: [colours, small line, number, unit, sentence, more]
export function pagesOf(y) {
  const out = [], add = (hue, small, n, unit, text, more = '', digits = 0) => out.push({ hue, small, n, unit, digits, text, more }), km = y.distance / 1000;
  add(18, `Votre année ${y.year}`, y.rides, y.rides > 1 ? 'sorties' : 'sortie', `sur ${many(y.days, 'jour')} de vélo. On regarde ?`);
  add(200, 'La route', km, 'km', km >= 930 ? `Paris–Nice, environ 930 km par la route, ${fmtNum(km / 930, 1)} fois.` : `Déjà ${fmtNum((km / 930) * 100)} % de la route de Paris à Nice.`, bars(y), km < 100 ? 1 : 0);
  if (y.ascent >= 100) add(265, 'Vers le haut', y.ascent, 'm', y.ascent >= EVEREST ? `${fmtNum(y.ascent / EVEREST, 1)} fois l’Everest depuis le niveau de la mer.` : `${fmtNum(y.ascent / EIFFEL, y.ascent < 3300 ? 1 : 0)} fois la tour Eiffel, et ${fmtNum((y.ascent / EVEREST) * 100)} % de l’Everest.`);
  add(150, 'Sur la selle', y.duration / 3600, 'h', `Votre jour préféré : le ${WEEK[y.weekday]}.${y.weeks > 1 ? ` Votre plus longue série : ${y.weeks} semaines de suite.` : ''}`, '', y.duration < 36000 ? 1 : 0);
  add(330, 'La plus longue', y.long.distance / 1000, 'km', `${y.long.name || y.long.routeName}, le ${day(new Date(y.long.createdAt))}, en ${hours(y.long.duration)}.`, '', 1);
  const p = y.power.find((q) => q.d === 300) || y.power[0];
  if (p) add(5, 'La puissance', p.w, 'W', `Votre meilleure puissance sur ${durLabel(p.d)}${p.wkg ? `, soit ${fmtNum(p.wkg, 2)} W/kg` : ''}.`, `<div class="ys-pow">${y.power.map((q) => `<div><small>${durLabel(q.d)}</small><b>${fmtNum(q.w)} W</b>${q.was ? `<span>${q.w >= q.was ? '+' : '−'}${fmtNum(Math.abs(q.w - q.was))} W</span>` : ''}</div>`).join('')}</div>`);
  if (y.kj >= 100) add(38, 'Le moteur', y.kj, 'kJ', `À peu près autant de kilocalories dépensées : ${fmtNum(Math.max(1, y.kj / CROISSANT))} croissants, bien mérités.`);
  if (y.cols.length) add(110, 'Les grands cols', y.cols.length, y.cols.length > 1 ? 'cols gravis' : 'col gravi', `${y.cols.join(', ')}.`);
  if (y.trophies) add(48, 'Le palmarès', y.trophies, y.trophies > 1 ? 'trophées' : 'trophée', `Et vous voilà au niveau ${y.level.n} : ${y.level.rank}.`);
  return out;
}
const bars = (y) => {
  const top = Math.max(...y.months);
  return `<div class="ys-bars" role="img" aria-label="Kilomètres par mois, le plus fort en ${MONTHS[y.month]}">${y.months.map((v, i) => `<div class="${i === y.month ? 'top' : ''}">${i === y.month ? `<span>${fmtNum(v)} km</span>` : ''}<i style="height:${((v / top) * 100).toFixed(1)}%"></i><small>${MONTHS[i][0].toUpperCase()}</small></div>`).join('')}</div>`;
};

export function openYear(y, { name = '', onClose = null } = {}) {
  const pages = pagesOf(y), LAST = pages.length, box = document.createElement('div'), still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let at = -1, timer = 0, raf = 0, shut = false, sending = false;
  box.className = 'ys';
  box.tabIndex = -1;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', `Votre année ${y.year}`);
  box.innerHTML = `<div class="ys-dots">${[...pages, 0].map(() => '<span><i></i></span>').join('')}</div><button class="icon-btn ys-x" aria-label="Fermer">${icon('x', 22)}</button><div class="ys-page" aria-live="polite"></div>
    <div class="ys-nav"><button class="btn ghost" id="ysPrev">${icon('prev', 16)} Avant</button><button class="btn ghost" id="ysHold"></button><button class="btn" id="ysNext">Suite ${icon('next', 16)}</button></div>`;
  document.body.append(box);
  const $ = (q) => box.querySelector(q), page = $('.ys-page');
  let play = !still;
  const hold = () => ($('#ysHold').innerHTML = play ? `${icon('pause', 16)} Pause` : `${icon('play', 16)} Lecture`);
  const plan = () => {
    clearTimeout(timer);
    box.classList.toggle('run', play);
    if (play && at < LAST) timer = setTimeout(() => go(at + 1), 7000);
  };
  const close = () => {
    if (shut) return;
    shut = true;
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', key, true);
    box.remove();
    if (onClose) onClose();
  };
  const count = (el, n, digits) => {
    const t0 = performance.now();
    const step = (t) => {
      const k = still ? 1 : Math.min(1, Math.max(0, (t - t0) / 1400));
      el.textContent = fmtNum(n * (1 - (1 - k) ** 4), digits);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    step(t0);
    raf = requestAnimationFrame(step);
  };
  function go(n) {
    if (n < 0 || n > LAST || shut) return;
    at = n;
    cancelAnimationFrame(raf);
    box.querySelectorAll('.ys-dots span').forEach((s, i) => (s.className = i < n ? 'done' : i === n ? 'now' : ''));
    $('#ysPrev').disabled = n === 0;
    $('#ysNext').hidden = $('#ysHold').hidden = n === LAST;
    if (n === LAST) finish();
    else {
      const p = pages[n];
      box.style.setProperty('--h', p.hue);
      page.innerHTML = `<div class="ys-in"><p class="ys-small">${esc(p.small)}</p><p class="ys-big"><b></b> <span>${esc(p.unit)}</span></p><p class="ys-text">${esc(p.text)}</p>${p.more}</div>`;
      count(page.querySelector('.ys-big b'), p.n, p.digits);
    }
    plan();
  }
  function finish() {
    box.style.setProperty('--h', 18);
    page.innerHTML = `<div class="ys-in ys-end"><canvas width="1080" height="1920" aria-label="Image de votre année ${y.year}"></canvas><div><p class="ys-small">C’était votre année</p><p class="ys-title">${y.year}</p><p class="ys-text">Une image à garder, ou à partager en story.</p>
      <div class="ys-acts"><button class="btn primary" id="ysSave">${icon('download', 16)} Enregistrer l’image</button><button class="btn" id="ysPhone">${icon('phone', 16)} La prendre sur mon téléphone</button><button class="btn ghost" id="ysAgain">${icon('repeat', 16)} Revoir</button></div></div></div>`;
    const cv = page.querySelector('canvas');
    drawYear(cv.getContext('2d'), y, name);
    let file = null;
    const save = async () => {
      if (!file) file = await api.photos.story(`Mon année ${y.year}`, new Uint8Array(await (await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.94))).arrayBuffer()));
      return file;
    };
    const press = (id, then) => ($(id).onclick = async () => {
      if (sending) return;
      sending = true;
      try {
        then(await save());
      } catch (e) {
        toast(e.message, 'error', 8000);
      }
      sending = false;
    });
    press('#ysSave', (f) => toast('Image enregistrée dans votre dossier Images ✓', 'ok', 8000, { label: 'Ouvrir le dossier', run: () => api.shell.reveal(f) }));
    press('#ysPhone', (f) => openPhone(f));
    $('#ysAgain').onclick = () => go(0);
  }
  function key(e) {
    if (document.querySelector('.modal-back')) return; // (the code for the phone is over the year)
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') go(at + 1);
    else if (e.key === 'ArrowLeft') go(at - 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  window.addEventListener('keydown', key, true);
  $('.ys-x').onclick = close;
  $('#ysPrev').onclick = () => go(at - 1);
  $('#ysNext').onclick = () => go(at + 1);
  $('#ysHold').onclick = () => {
    play = !play;
    hold();
    plan();
  };
  hold();
  go(0);
  box.focus();
  return { close };
}
