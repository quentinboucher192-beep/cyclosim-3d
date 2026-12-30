// "Progression" screen: over every ride saved in the app, what improves and
// what declines: record powers of the last 6 weeks against the 6 before,
// the history of one duration with its trend, estimated FTP, training load.
import { state } from '../state.js';
import { esc, soon } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum, dateFormat } from '../ui/format.js';
import { durLabel } from '../stats/power.js';
import { loadEveryRide } from '../stats/everyride.js';
import { LineChart, SERIES, legendHtml } from '../ui/statcharts.js';
import { PROGRESS_PERIODS, WINDOW, dayIndex, dayDate, powerTrends, powerHistory, ftpHistory, loadSeries, formLabel, volumeTrend, change } from '../stats/progress.js';
import { openRideDetails } from './ridedetail.js';
import { openWhatIf } from './whatif.js';

let period = '180';
let dur = 1200;
let charts = [];

const TREND_INK = '#8f9bb8';
const DURS = [1, 5, 15, 30, 60, 300, 900, 1200, 3600];
const long = dateFormat({ weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }), short = dateFormat({ day: 'numeric', month: 'short' });
const month = dateFormat({ month: 'short' }), monthYear = dateFormat({ month: 'short', year: '2-digit' });
const dayLong = (d) => long(dayDate(d));
const dayShort = (d) => short(dayDate(d));

// Ticks on the first of each month (or each Monday over a short range).
function dateTicks(d0, d1) {
  const out = [];
  if (d1 - d0 < 70) {
    for (let d = d0; d <= d1; d++) if (dayDate(d).getDay() === 1) out.push(d);
    return out;
  }
  const step = d1 - d0 > 500 ? 3 : 1;
  for (let d = d0; d <= d1; d++) {
    const t = dayDate(d);
    if (t.getDate() === 1 && t.getMonth() % step === 0) out.push(d);
  }
  return out;
}
const monthFmt = (d0, d1) => (d) => (d1 - d0 < 70 ? dayShort(d) : (d1 - d0 > 300 ? monthYear : month)(dayDate(d)));

// The arrow, the word and the colour of a change: never the colour alone.
function verdict(c, unit = 'W', digits = 0) {
  if (c.dir == null) return '<span class="muted">—</span>';
  const sign = c.delta > 0 ? '+' : c.delta < 0 ? '−' : '±';
  const val = `${sign}${fmtNum(Math.abs(c.delta), digits)} ${unit} (${sign}${fmtNum(Math.abs(c.pct * 100), 1)} %)`;
  if (c.dir > 0) return `<span class="trend up">▲ ${val}<small>progression</small></span>`;
  if (c.dir < 0) return `<span class="trend down">▼ ${val}<small>régression</small></span>`;
  return `<span class="trend flat">= ${val}<small>stable</small></span>`;
}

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
    page: `<header class="page-head"><div><h1>Progression</h1><p class="muted">Ce qui progresse et ce qui régresse, sur toutes vos sorties.</p></div></header><div class="spinner"></div><p class="muted center-text" id="upg"></p>`,
    say: (i, n) => `Calcul des courbes de puissance des anciennes sorties… ${i} / ${n}`,
  });
  if (mine === visit) draw(root, all);
}

function draw(root, all) {
  clear();
  const today = dayIndex(new Date());
  const P = PROGRESS_PERIODS.find((p) => p.id === period);
  const first = all.length ? Math.min(...all.map((m) => dayIndex(m.createdAt))) : today;
  const from = P.days ? Math.max(first, today - P.days + 1) : first;

  const trends = powerTrends(all, today);
  const ups = trends.filter((t) => t.dir > 0), downs = trends.filter((t) => t.dir < 0);
  const load = loadSeries(all, today);
  const lastLoad = load[load.length - 1];
  const form = lastLoad ? formLabel(lastLoad.tsb) : null;
  const ftp = ftpHistory(all);
  const ftpNow = ftp.length && ftp[ftp.length - 1].day > today - WINDOW ? ftp[ftp.length - 1] : null;
  let ftpBefore = null;
  for (const f of ftp) if (f.day <= today - WINDOW) ftpBefore = f;
  const ftpC = change(ftpNow && ftpNow.ftp, ftpBefore && ftpBefore.ftp);
  const vol = volumeTrend(all, today);
  const wkg = state.settings.profile.weightKg;

  root.innerHTML = `
    <header class="page-head">
      <div><h1>Progression</h1><p class="muted">Ce qui progresse et ce qui régresse, sur toutes vos sorties (${all.length} enregistrée${all.length > 1 ? 's' : ''}).</p></div>
      <div class="seg" id="period">${PROGRESS_PERIODS.map((p) => `<button data-v="${p.id}" class="${p.id === period ? 'on' : ''}">${p.label}</button>`).join('')}</div>
      <button class="btn" id="whatIf">${icon('scale', 16)} Et si… ?</button>
    </header>
    ${all.length < 2 ? '<div class="empty">Il faut au moins deux sorties pour voir une tendance. Vos progrès apparaîtront ici au fil de vos sorties.</div>' : ''}
    <div class="stat-tiles">
      <div class="stat"><label>En progression</label><b>${ups.length}<small>durée${ups.length > 1 ? 's' : ''}</small></b><span class="trend up small">▲ ${ups.length ? ups.map((t) => durLabel(t.d)).slice(0, 4).join(', ') : 'aucune'}</span></div>
      <div class="stat"><label>En régression</label><b>${downs.length}<small>durée${downs.length > 1 ? 's' : ''}</small></b><span class="trend down small">▼ ${downs.length ? downs.map((t) => durLabel(t.d)).slice(0, 4).join(', ') : 'aucune'}</span></div>
      <div class="stat"><label>FTP estimée</label><b>${ftpNow ? ftpNow.ftp : '—'}<small>W</small></b>${verdict(ftpC)}</div>
      <div class="stat"><label>Volume / semaine</label><b>${vol.now != null ? fmtNum(vol.now, 1) : '—'}<small>h</small></b>${verdict(vol, 'h', 1)}</div>
      <div class="stat"><label>Forme (CTL)</label><b>${lastLoad ? fmtNum(lastLoad.ctl) : '—'}</b><span class="muted small">fatigue (ATL) ${lastLoad ? fmtNum(lastLoad.atl) : '—'}</span></div>
      <div class="stat"><label>Fraîcheur (TSB)</label><b>${lastLoad ? (lastLoad.tsb > 0 ? '+' : '') + fmtNum(lastLoad.tsb) : '—'}</b><span class="muted small">${form ? esc(form.text) : ''}</span></div>
    </div>

    <section class="card pad" style="margin-top:16px">
      <h3>${icon('trend')} Puissances : les 6 dernières semaines face aux 6 précédentes</h3>
      <table class="rec-table">
        <thead><tr><th>Durée</th><th class="num">6 dernières semaines</th><th class="num">6 semaines avant</th><th>Évolution</th><th class="num">W/kg</th><th>Sortie</th></tr></thead>
        <tbody>${trends.filter((t) => t.recent || t.previous).map((t) => `<tr>
          <td><b>${durLabel(t.d)}</b></td>
          <td class="num">${t.recent ? `<b>${t.recent.w}</b> W` : '<span class="muted">—</span>'}</td>
          <td class="num">${t.previous ? `${t.previous.w} W` : '<span class="muted">—</span>'}</td>
          <td>${verdict(t)}</td>
          <td class="num">${t.recent && t.recent.wkg ? fmtNum(t.recent.wkg, 2) + (t.wkg.dir != null ? ` <span class="muted small">(${t.wkg.delta >= 0 ? '+' : '−'}${fmtNum(Math.abs(t.wkg.delta), 2)})</span>` : '') : '<span class="muted">—</span>'}</td>
          <td>${t.recent ? `<a href="#" data-ride="${esc(t.recent.id)}">${esc(t.recent.name)}</a>` : ''}</td>
        </tr>`).join('')}</tbody>
      </table>
      <p class="muted small">Meilleure puissance tenue sur chaque durée, ${WINDOW} derniers jours contre les ${WINDOW} jours d’avant. « Stable » : moins de 1 % d’écart. « — » : pas de sortie assez longue sur l’une des deux périodes.</p>
    </section>

    <section class="card pad" style="margin-top:16px">
      <div class="row between wrap gap"><h3>${icon('bolt')} Évolution sur une durée</h3>
        <div class="seg" id="dur">${DURS.map((d) => `<button data-v="${d}" class="${d === dur ? 'on' : ''}">${durLabel(d)}</button>`).join('')}</div></div>
      <div class="row between wrap gap"><div id="slope"></div>${legendHtml([{ name: 'Meilleur de la sortie', color: SERIES[0] }, { name: `Meilleur sur ${WINDOW / 7} semaines`, color: SERIES[1] }, { name: 'Tendance', color: TREND_INK }])}</div>
      <div id="hist"></div>
    </section>

    <section class="card pad" style="margin-top:16px">
      <div class="row between wrap gap"><h3>${icon('target')} FTP estimée</h3><span class="muted small">95 % du meilleur 20 min des ${WINDOW} jours précédant chaque sortie</span></div>
      <div id="ftp"></div>
    </section>

    <section class="card pad" style="margin-top:16px">
      <div class="row between wrap gap"><h3>${icon('chart')} Charge d’entraînement</h3>${legendHtml([{ name: 'Forme (CTL, 42 j)', color: SERIES[0] }, { name: 'Fatigue (ATL, 7 j)', color: SERIES[1] }])}</div>
      <div id="load"></div>
      <p class="muted small">Forme : moyenne du TSS quotidien sur 42 jours ; fatigue : sur 7 jours. Quand la forme monte, l’entraînement paie ; une fraîcheur (forme − fatigue) très négative signale un besoin de récupération.</p>
    </section>`;
  root.querySelector('#whatIf').onclick = () => openWhatIf().catch((e) => console.warn(e));

  root.querySelectorAll('#period button').forEach((b) => (b.onclick = () => { period = b.dataset.v; draw(root, all); }));
  root.querySelectorAll('#dur button').forEach((b) => (b.onclick = () => { dur = +b.dataset.v; draw(root, all); }));
  root.querySelectorAll('a[data-ride]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); openRideDetails(a.dataset.ride); }));

  const xOpts = (d0, d1) => ({ xTicks: dateTicks(d0, d1), xFmt: monthFmt(d0, d1), tipTitle: dayLong, zero: false });

  // one duration over time
  const h = powerHistory(all, dur, from);
  const hc = new LineChart(root.querySelector('#hist'), { height: 260, yFmt: (v) => fmtNum(v), yUnit: 'W', empty: `Aucune sortie d’au moins ${durLabel(dur)} sur la période`, ...xOpts(from, today) });
  const hs = [
    { name: 'Meilleur de la sortie', color: SERIES[0], points: h.rides.map((r) => [r.day, r.w, (r.wkg ? fmtNum(r.wkg, 2) + ' W/kg · ' : '') + r.name]) },
    { name: `Meilleur sur ${WINDOW / 7} semaines`, color: SERIES[1], points: h.rolling.map((r) => [r.day, r.w]) },
  ];
  if (h.trend) hs.push({ name: 'Tendance', color: TREND_INK, dash: [6, 5], noDot: true, points: [[h.trend.x0, Math.round(h.trend.at(h.trend.x0))], [h.trend.x1, Math.round(h.trend.at(h.trend.x1))]] });
  hc.setData(hs);
  charts.push(hc);
  const sl = root.querySelector('#slope');
  if (h.trend) {
    const perMonth = h.trend.slope * 30;
    const base = h.trend.at(h.trend.x1) || 1;
    const c = change(base, base - perMonth);
    sl.innerHTML = `Tendance sur ${durLabel(dur)} : ${verdict(c)} <span class="muted small">par mois${wkg ? ` · soit ${perMonth >= 0 ? '+' : '−'}${fmtNum(Math.abs(perMonth / wkg), 2)} W/kg` : ''}</span>`;
  } else {
    sl.innerHTML = '<span class="muted small">Au moins trois sorties sont nécessaires pour calculer une tendance.</span>';
  }

  // estimated FTP
  const fp = ftp.filter((f) => f.day >= from);
  const fc = new LineChart(root.querySelector('#ftp'), { height: 220, yFmt: (v) => fmtNum(v), yUnit: 'W', empty: 'Roulez au moins 20 minutes pour estimer votre FTP', ...xOpts(from, today) });
  fc.setData([{ name: 'FTP estimée', color: SERIES[0], points: fp.map((f) => [f.day, f.ftp, f.wkg ? fmtNum(f.wkg, 2) + ' W/kg' : '']) }]);
  charts.push(fc);

  // training load (one point every day, without dots)
  const lp = load.filter((l) => l.day >= from);
  const lc = new LineChart(root.querySelector('#load'), { height: 220, yFmt: (v) => fmtNum(v), empty: 'Pas encore de charge d’entraînement', ...xOpts(from, today), zero: true });
  lc.setData([
    { name: 'Forme (CTL)', color: SERIES[0], points: lp.map((l) => [l.day, Math.round(l.ctl), `fraîcheur ${l.tsb > 0 ? '+' : ''}${Math.round(l.tsb)}${l.tss ? ` · TSS du jour ${Math.round(l.tss)}` : ''}`]) },
    { name: 'Fatigue (ATL)', color: SERIES[1], points: lp.map((l) => [l.day, Math.round(l.atl)]) },
  ]);
  charts.push(lc);
}

