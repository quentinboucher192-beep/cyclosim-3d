// "Statistiques" screen: totals per period, volume per week / month and
// personal power records (best 5 s … 2 h) with the power curve.
import { state } from '../state.js';
import { esc, soon, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum, fmtDuration, dateFormat } from '../ui/format.js';
import { RECORD_DURATIONS, CURVE_DURATIONS, durLabel, durTick, ftpFrom20min } from '../stats/power.js';
import { loadEveryRide } from '../stats/everyride.js';
import { PERIODS, inPeriod, recordsOf, totals, buckets } from '../stats/records.js';
import { LineChart, ColumnChart, SERIES, legendHtml } from '../ui/statcharts.js';
import { openRideDetails } from './ridedetail.js';

let period = '90';
let metric = 'duration';
let charts = [];

const METRICS = [
  { id: 'duration', label: 'Temps', fmt: (v) => fmtDuration(v), axis: (v) => (v >= 3600 ? fmtNum(v / 3600, v % 3600 ? 1 : 0) + ' h' : Math.round(v / 60) + ' min') },
  { id: 'distance', label: 'Distance', fmt: (v) => fmtKm(v), axis: (v) => fmtNum(v / 1000) + ' km' },
  { id: 'ascent', label: 'Dénivelé', fmt: (v) => fmtNum(v) + ' m', axis: (v) => fmtNum(v) + ' m' },
  { id: 'tss', label: 'Charge (TSS)', fmt: (v) => fmtNum(v), axis: (v) => fmtNum(v) },
];

const shortDate = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
const monthShort = dateFormat({ month: 'short' }), monthYear = dateFormat({ month: 'short', year: '2-digit' }), monthLong = dateFormat({ month: 'long', year: 'numeric' });
const weekShort = dateFormat({ day: 'numeric', month: 'short' }), weekLong = dateFormat({ day: 'numeric', month: 'long' });

let visit = 0; // what is still awaited is for nobody when the screen changes
export function dispose() {
  visit++;
  clear();
}
function clear() {
  charts.forEach((c) => c.dispose());
  charts = [];
}

export async function render(root) {
  dispose();
  const mine = visit;
  const all = await soon(loadEveryRide, root, () => mine === visit, {
    page: `<header class="page-head"><div><h1>Statistiques</h1><p class="muted">Vos records de puissance et votre volume d’entraînement.</p></div></header><div class="spinner"></div><p class="muted center-text" id="upg"></p>`,
    say: (i, n) => `Calcul des statistiques des anciennes sorties… ${i} / ${n}`,
  });
  if (mine === visit) draw(root, all);
}

function draw(root, all) {
  clear();
  const S = state.settings;
  const list = inPeriod(all, period);
  const rec = recordsOf(list);
  const recAll = recordsOf(all);
  const t = totals(list);
  const pLabel = PERIODS.find((p) => p.id === period).label;
  const recent = recordsOf(inPeriod(all, '90'));
  const ftpEst = ftpFrom20min(recent[1200]?.w);

  root.innerHTML = `
    <header class="page-head">
      <div><h1>Statistiques</h1><p class="muted">Vos records de puissance et votre volume d’entraînement.</p></div>
      <div class="seg" id="period">${PERIODS.map((p) => `<button data-v="${p.id}" class="${p.id === period ? 'on' : ''}">${p.label}</button>`).join('')}</div>
    </header>
    ${all.length ? '' : '<div class="empty">Aucune sortie pour l’instant : vos statistiques apparaîtront après votre première sortie.</div>'}
    <div class="stat-tiles">
      <div class="stat"><label>Sorties</label><b>${t.rides}</b></div>
      <div class="stat"><label>Distance</label><b>${fmtNum(t.distance / 1000, t.distance < 100000 ? 1 : 0)}<small>km</small></b></div>
      <div class="stat"><label>Temps</label><b>${fmtDuration(t.duration)}</b></div>
      <div class="stat"><label>Dénivelé +</label><b>${fmtNum(t.ascent)}<small>m</small></b></div>
      <div class="stat"><label>Travail</label><b>${fmtNum(t.kj)}<small>kJ</small></b></div>
      <div class="stat"><label>Charge (TSS)</label><b>${fmtNum(t.tss)}</b></div>
    </div>

    <section class="card pad" style="margin-top:16px">
      <div class="row between wrap gap"><h3>${icon('bolt')} Meilleures puissances · ${esc(pLabel)}</h3>${period !== 'all' ? legendHtml([{ name: pLabel, color: SERIES[0] }, { name: 'Tous temps', color: SERIES[1] }]) : ''}</div>
      <div id="curve"></div>
      <table class="rec-table">
        <thead><tr><th>Durée</th><th class="num">Puissance</th><th class="num">W/kg</th><th>Date</th><th>Sortie</th>${period !== 'all' ? '<th class="num">Record tous temps</th>' : ''}</tr></thead>
        <tbody>${RECORD_DURATIONS.map((d) => {
          const r = rec[d], ra = recAll[d];
          const isAll = r && ra && r.id === ra.id && r.w === ra.w;
          return `<tr>
            <td><b>${durLabel(d)}</b></td>
            <td class="num">${r ? `<b>${r.w}</b> W${isAll && period !== 'all' ? ` <span class="badge" title="Record tous temps">${icon('trophy', 11)} record</span>` : ''}` : '<span class="muted">—</span>'}</td>
            <td class="num">${r && r.wkg ? fmtNum(r.wkg, 2) : '<span class="muted">—</span>'}</td>
            <td>${r ? shortDate(r.date) : ''}</td>
            <td>${r ? `<a href="#" data-ride="${esc(r.id)}">${esc(r.name)}</a>` : ''}</td>
            ${period !== 'all' ? `<td class="num">${ra ? `${ra.w} W <span class="muted small">${shortDate(ra.date)}</span>` : '<span class="muted">—</span>'}</td>` : ''}
          </tr>`;
        }).join('')}</tbody>
      </table>
      <p class="muted small">« — » : aucune sortie assez longue sur la période. Les W/kg utilisent votre poids au moment de chaque sortie.</p>
      <div class="notice" id="ftpBox">
        ${icon('target', 20)}
        <div class="grow">${ftpEst
          ? `<b>FTP estimée : ${ftpEst} W</b> (${fmtNum(ftpEst / S.profile.weightKg, 2)} W/kg) — 95 % de votre meilleur 20 min des 90 derniers jours (${recent[1200].w} W). FTP actuelle : ${S.profile.ftp} W.`
          : 'Roulez au moins 20 minutes avec un effort soutenu pour obtenir une estimation de votre FTP (95 % du meilleur 20 min).'}</div>
        ${ftpEst && ftpEst !== S.profile.ftp ? `<button class="btn sm" id="applyFtp">Utiliser ${ftpEst} W</button>` : ''}
      </div>
    </section>

    <section class="card pad" style="margin-top:16px">
      <div class="row between wrap gap"><h3>${icon('chart')} Volume par ${period === '365' || period === 'all' ? 'mois' : 'semaine'}</h3>
        <div class="seg" id="metric">${METRICS.map((m) => `<button data-v="${m.id}" class="${m.id === metric ? 'on' : ''}">${m.label}</button>`).join('')}</div></div>
      <div id="volume"></div>
    </section>`;

  root.querySelectorAll('#period button').forEach((b) => (b.onclick = () => { period = b.dataset.v; draw(root, all); }));
  root.querySelectorAll('#metric button').forEach((b) => (b.onclick = () => { metric = b.dataset.v; draw(root, all); }));
  root.querySelectorAll('a[data-ride]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); openRideDetails(a.dataset.ride); }));
  const ab = root.querySelector('#applyFtp');
  if (ab) ab.onclick = async () => {
    S.profile.ftp = ftpEst;
    await state.save();
    toast(`FTP mise à jour : ${ftpEst} W`, 'ok');
    draw(root, all);
  };

  // power curve
  const toPoints = (r) => CURVE_DURATIONS.filter((d) => r[d]).map((d) => [d, r[d].w, shortDate(r[d].date)]);
  const curve = new LineChart(root.querySelector('#curve'), {
    logX: true,
    height: 280,
    xTicks: [1, 5, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200, 18000],
    xFmt: durTick,
    tipTitle: durLabel,
    yFmt: (v) => fmtNum(v),
    yUnit: 'W',
    empty: 'Aucune sortie sur la période',
  });
  const series = [{ name: pLabel, color: SERIES[0], points: toPoints(rec) }];
  if (period !== 'all') series.push({ name: 'Tous temps', color: SERIES[1], points: toPoints(recAll) });
  curve.setData(series);
  charts.push(curve);

  // volume
  const M = METRICS.find((m) => m.id === metric);
  const bs = buckets(list, period, metric);
  const vol = new ColumnChart(root.querySelector('#volume'), { yFmt: M.axis, height: 220 });
  vol.setData(
    bs.map((b) => {
      const label = b.kind === 'month'
        ? (bs.length > 12 ? monthYear : monthShort)(b.start)
        : weekShort(b.start);
      const title = b.kind === 'month'
        ? monthLong(b.start)
        : `Semaine du ${weekLong(b.start)}`;
      return { label, value: b.value, tip: `<div class="tip-title">${esc(title)}</div><div class="tip-row"><b>${esc(M.fmt(b.value))}</b><span>${b.rides} sortie${b.rides > 1 ? 's' : ''}</span></div>` };
    })
  );
  charts.push(vol);
}
