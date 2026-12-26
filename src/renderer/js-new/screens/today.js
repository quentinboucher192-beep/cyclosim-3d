// « Que faire aujourd'hui ? », above the routes, and its box with the ideas.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fitCanvas, drawWorkout } from '../ui/charts.js';
import { fmtKm, fmtNum } from '../ui/format.js';
import { CDA_PRESETS } from '../ride/session.js';
import { loadRideMetas } from '../stats/records.js';
import { ideas, TIMES } from '../stats/today.js';

const ICON = { plan: 'target', out: 'bike', work: 'bolt', route: 'map', race: 'medal', chase: 'trend', rest: 'heart', tour: 'trophy' };
const hm = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`);

export const todayBand = () => `<div class="td-band" id="tdBand">${icon('clock', 22)}<div><b>Que faire aujourd’hui ?</b><span>Dites le temps que vous avez, le reste est prêt.</span></div><div class="seg" role="group" aria-label="Temps disponible">${TIMES.map((t) => `<button type="button" data-min="${t}">${hm(t)}</button>`).join('')}</div></div>`;
export const wireBand = (root) => root.querySelectorAll('#tdBand [data-min]').forEach((b) => (b.onclick = () => openToday(+b.dataset.min).catch((e) => toast(e.message, 'error', 8000))));

export async function openToday(minutes = 60) {
  const [metas, routes] = await Promise.all([loadRideMetas(), api.routes.list()]), S = state.settings, P = S.profile;
  const bike = { riderKg: P.weightKg, bikeKg: P.bikeKg, cda: (CDA_PRESETS[S.sim.position] || CDA_PRESETS.hoods).cda, crr: S.sim.crr };
  let turn = 0;
  const m = modal({ title: 'Que faire aujourd’hui ?', wide: true, content: '<div class="td"></div>' }), box = m.body.querySelector('.td');
  const draw = () => {
    const q = ideas({ minutes, metas, routes, S, bike, turn });
    box.innerHTML = `<div class="row between wrap gap center"><div class="td-legs ${q.legs.form}"><i></i>${esc(q.plan && q.plan.done ? 'La séance de votre plan est déjà faite aujourd’hui, bravo.' : q.legs.why)}</div>
      <div class="seg">${TIMES.map((t) => `<button type="button" data-min="${t}" class="${t === minutes ? 'on' : ''}" aria-pressed="${t === minutes}">${hm(t)}</button>`).join('')}</div></div>
      <div class="td-list">${q.list.map((x, i) => `<div class="td-one${i ? '' : ' first'}"><div class="td-i">${icon(ICON[x.kind], 24)}</div><div class="td-t"><b>${esc(x.title)}</b><span>${esc(x.why)}</span>
        <small>${[x.minutes ? `${x.workout ? '' : 'environ '}${hm(x.minutes)}` : '', x.tss ? `charge ${fmtNum(x.tss)}` : '', x.meta ? `${fmtKm(x.meta.distance)} · ${fmtNum(x.meta.ascent)} m de dénivelé` : ''].filter(Boolean).join(' · ')}</small></div>
        ${x.workout ? `<canvas data-w="${i}"></canvas>` : ''}${x.workout || x.routeId || x.extra ? `<button class="btn${i ? '' : ' primary'}" data-go="${i}">${icon('play', 14)} ${x.workout ? 'Choisir la route' : 'Y aller'}</button>` : ''}</div>`).join('')}</div>
      <div class="row between wrap gap center"><small class="muted">Durées estimées pour vos ${fmtNum(P.weightKg, 1)} kg et votre FTP de ${fmtNum(P.ftp)} W.</small><button class="btn" id="tdMore">${icon('shuffle', 16)} D’autres idées</button></div>`;
    box.querySelectorAll('canvas').forEach((c) => {
      const { w, h } = fitCanvas(c);
      drawWorkout(c.getContext('2d'), 0, 0, w, h, q.list[+c.dataset.w].workout, P.ftp, null, { background: '#0e1526' });
    });
    box.querySelectorAll('[data-min]').forEach((b) => (b.onclick = () => ((minutes = +b.dataset.min), draw())));
    box.querySelector('#tdMore').onclick = () => (turn++, draw());
    box.querySelectorAll('[data-go]').forEach((b) => (b.onclick = async () => {
      const x = q.list[+b.dataset.go];
      m.close();
      if (x.extra && x.extra.tour) return void (await import('./tour.js')).openTour(document.querySelector('#tourBand') && document.querySelector('#tourBand').parentElement);
      if (x.workout) return void (await import('./workouts.js')).chooseRouteThenRide(x.workout);
      void (await import('./setup.js')).openSetup(x.routeId, x.extra || {});
    }));
  };
  draw();
}
