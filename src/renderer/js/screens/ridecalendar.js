// The calendar of the year at the top of the history, and the diary of a ride.
import { api } from '../api.js';
import { rideMeta } from '../ride/session.js';
import { MEASURES, yearDays, yearsIn } from '../stats/yeardays.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtDuration, fmtNum } from '../ui/format.js';

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'], long = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' });
const told = { time: (v) => fmtDuration(Math.round(v) * 60), km: (v) => `${fmtNum(v)} km`, up: (v) => `${fmtNum(v)} m`, load: (v) => `${fmtNum(v)} TSS` };
export const FEELS = ['Très facile', 'Facile', 'Normal', 'Dur', 'Épuisant'];
let what = 'time', year = 0;

/** onDay(key or null): the day that was chosen, or none */
export function rideCalendar(el, list, day, onDay) {
  const now = new Date(), years = yearsIn(list, now), at = (k) => long(new Date(k + 'T12:00:00'));
  if (!years.includes(year)) year = years[0];
  const draw = () => {
    const Y = yearDays(list, year, what, now), say = told[what], top = Math.max(1, ...Y.months.map((m) => m.total));
    el.innerHTML = `<div class="row between wrap gap"><div class="hc-sum"><b>${say(Y.total)}</b><span class="muted small">${Y.n} sortie${Y.n > 1 ? 's' : ''} · ${Y.active} jour${Y.active > 1 ? 's' : ''} sur le vélo · ${Y.weeks} semaine${Y.weeks > 1 ? 's' : ''} d’affilée au mieux${Y.best ? ` · plus grosse journée : ${say(Y.best.v)}` : ''}</span></div>
      <div class="row gap wrap"><div class="seg" id="hcWhat">${Object.entries(MEASURES).map(([k, [n]]) => `<button data-v="${k}" class="${k === what ? 'on' : ''}">${n}</button>`).join('')}</div>${years.length > 1 ? `<select class="input" id="hcYear" aria-label="Année">${years.map((y) => `<option${y === year ? ' selected' : ''}>${y}</option>`).join('')}</select>` : `<span class="badge dim">${year}</span>`}</div></div>
      <div class="hc-grid" style="--n:${Y.cols}">${Y.months.map((m) => `<span class="hc-month" style="grid-column:${m.col + 2}">${MONTHS[m.m]}</span>`).join('')}${['lun.', 'mer.', 'ven.'].map((d, i) => `<span class="hc-dow" style="grid-row:${2 + 2 * i}">${d}</span>`).join('')}
      ${Y.days.map((d) => `<${d.ids.length ? `button data-day="${d.key}"` : 'i'} class="hc-day l${d.level}${d.next ? ' next' : ''}${d.key === day ? ' on' : ''}" style="grid-area:${d.row + 2}/${d.col + 2}" title="${esc(at(d.key))}${d.ids.length ? ` : ${say(d.v)}` : ''}"></${d.ids.length ? 'button' : 'i'}>`).join('')}</div>
      <div class="hc-months">${Y.months.map((m) => `<div title="${m.n} sortie${m.n > 1 ? 's' : ''}"><i><em style="height:${m.total ? Math.max(4, (m.total / top) * 100).toFixed(0) : 0}%"></em></i><b>${m.total ? say(m.total) : '—'}</b><small class="muted">${MONTHS[m.m]}</small></div>`).join('')}</div>`;
    el.querySelectorAll('#hcWhat button').forEach((b) => (b.onclick = () => ((what = b.dataset.v), draw())));
    if (el.querySelector('#hcYear')) el.querySelector('#hcYear').onchange = (e) => ((year = +e.target.value), draw());
    el.querySelectorAll('[data-day]').forEach((b) => (b.onclick = () => {
      day = day === b.dataset.day ? null : b.dataset.day;
      el.querySelectorAll('.hc-day.on').forEach((x) => x.classList.remove('on'));
      if (day) b.classList.add('on');
      onDay(day);
    }));
  };
  draw();
}
export const dayText = (k) => long(new Date(k + 'T12:00:00'));

export const noteBadge = (n) => (n ? `<div class="hc-note">${n.feel ? `<span class="badge dim">${FEELS[n.feel - 1]}</span>` : ''}${n.text ? `<span class="muted small">${esc(n.text.length > 160 ? `${n.text.slice(0, 159)}…` : n.text)}</span>` : ''}</div>` : '');

// The diary, in the sheet of a ride: how it felt, a few words. Kept as it is typed.
export function diary(el, doc) {
  const n = () => doc.note || {};
  el.innerHTML = `<h3>${icon('edit')} Carnet</h3><div class="row wrap gap center"><span class="muted small">Comment c’était ?</span><div class="seg" id="dyFeel">${FEELS.map((f, i) => `<button data-f="${i + 1}" class="${n().feel === i + 1 ? 'on' : ''}">${f}</button>`).join('')}</div></div>
    <textarea class="input" id="dyText" maxlength="1500" rows="2" placeholder="Jambes, météo, ce que vous avez mangé, avec qui…">${esc(n().text || '')}</textarea>`;
  let timer = 0;
  const save = async () => {
    clearTimeout(timer);
    timer = 0;
    try {
      await api.rides.save(doc, rideMeta(doc));
    } catch (e) {
      toast('La note n’a pas pu être enregistrée : ' + esc(e.message || e), 'error', 8000);
    }
  };
  const put = (q, wait) => {
    const next = { ...n(), ...q };
    doc.note = next.feel || next.text ? next : null;
    clearTimeout(timer);
    timer = setTimeout(save, wait);
  };
  el.querySelectorAll('#dyFeel button').forEach((b) => (b.onclick = () => {
    const f = +b.dataset.f;
    put({ feel: n().feel === f ? 0 : f }, 0);
    el.querySelectorAll('#dyFeel button').forEach((x) => x.classList.toggle('on', +x.dataset.f === n().feel));
  }));
  el.querySelector('#dyText').oninput = (e) => put({ text: e.target.value.trim() }, 900);
  return { flush: () => (timer ? save() : Promise.resolve()) };
}
