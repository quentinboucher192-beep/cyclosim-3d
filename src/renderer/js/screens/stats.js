// "Statistiques" screen: totals per period, volume per week / month and
// personal power records (best 5 s … 2 h) with the power curve.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, soon, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum, fmtDuration, dateFormat } from '../ui/format.js';
import { RECORD_DURATIONS, CURVE_DURATIONS, durLabel, durTick, ftpFrom20min } from '../stats/power.js';
import { loadEveryRide } from '../stats/everyride.js';
import { getRun } from '../stats/outside.js';
import { PERIODS, inPeriod, recordsOf, totals, buckets } from '../stats/records.js';
import { LineChart, ColumnChart, SERIES, legendHtml } from '../ui/statcharts.js';
import { RadarChart } from '../ui/radarchart.js';
import { modelOf, potential, toImprove, strongest, levelOf, LEVELS, howTo, spoken, fullEffort } from '../stats/potential.js';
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
let drawing = 0;
function clear() {
  drawing++;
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
  const drawn = drawing, S = state.settings;
  const list = inPeriod(all, period);
  const rec = recordsOf(list);
  const recAll = recordsOf(all);
  const t = totals(list);
  const pLabel = PERIODS.find((p) => p.id === period).label;
  const recent = recordsOf(inPeriod(all, '90'));
  const ftpEst = ftpFrom20min(recent[1200]?.w);

  // (the level of today: the efforts of the last twelve months and the profile, whatever the period shown)
  const model = modelOf(recordsOf(inPeriod(all, '365')), S.profile), power = potential(rec, model);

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

    ${profileHtml(power, model, S.profile, pLabel)}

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

  // power profile
  const radar = new RadarChart(root.querySelector('#radar'), { height: 420 });
  radar.setData(power.map((r) => ({
    label: durLabel(r.d),
    share: r.share,
    tip: `<div class="tip-title">${durLabel(r.d)}</div>
      <div class="tip-row"><span class="key" style="background:${SERIES[0]}"></span><b>${r.w == null ? '—' : r.w + ' W'}</b><span>${r.w == null ? 'aucune sortie assez longue' : 'réalisé · ' + shortDate(r.date)}</span></div>
      <div class="tip-row"><span class="key pp-could"></span><b>${r.could} W</b><span>possible en théorie</span></div>`,
  })));
  charts.push(radar);
  void readEfforts(root, power, drawn);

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

// « Votre profil de puissance »: what was done against what is possible, duration by duration
const LEVEL_TIPS = {
  best: 'Votre durée la plus proche de ce qui est possible',
  high: 'Au moins 95 % de ce qui est possible',
  some: 'Entre 88 et 95 % de ce qui est possible',
  low: 'Moins de 88 % de ce qui est possible, si vous l’avez déjà faite à fond',
  easy: 'Votre cœur est resté loin de son maximum : cet effort n’était sans doute pas à fond',
};
function badgeOf(r, best) {
  if (r.share == null) return '<span class="muted small">pas encore roulé</span>';
  const k = r === best ? 'best' : levelOf(r);
  return `<span class="badge ${LEVELS[k].cls}" title="${LEVEL_TIPS[k]}">${LEVELS[k].label}</span>`;
}

function adviceOf(rows) {
  if (!rows.some((r) => r.w != null)) return 'Aucune sortie avec des watts sur cette période : la colonne « Possible » vient de votre FTP et de votre poids.';
  const weak = toImprove(rows), again = weak.filter((r) => r.full === false), work = weak.filter((r) => r.full !== false), best = strongest(rows), out = [];
  out.push(`<b>Votre point fort : ${durLabel(best.d)}</b>, à ${Math.round(best.share * 100)} % de ce qui est possible.`);
  if (work.length) {
    out.push(`<b>Le plus à gagner : ${spoken(work)}.</b>`);
    for (const h of new Map(work.map((r) => [howTo(r.d).name, howTo(r.d)])).values()) out.push(`${h.name} : ${h.text}.`);
  }
  if (again.length) out.push(`<b>À refaire à fond : ${spoken(again)}.</b> Votre cœur est resté loin de son maximum, ce chiffre ne dit donc pas encore votre niveau.`);
  if (!weak.length) out.push('Chaque durée est au niveau des autres. Une FTP plus haute fera monter l’ensemble.');
  return out.join(' ');
}

function profileHtml(rows, model, P, pLabel) {
  const best = strongest(rows);
  return `<section class="card pad" id="powerProfile" style="margin-top:16px">
      <div class="row between wrap gap"><h3>${icon('target')} Votre profil de puissance · ${esc(pLabel)}</h3>
        <div class="chart-legend"><span><i class="key" style="background:${SERIES[0]}"></i>Réalisé</span><span><i class="key pp-could"></i>Possible en théorie (100 %)</span></div></div>
      <div class="pp-grid">
        <div id="radar"></div>
        <table class="rec-table">
          <thead><tr><th>Durée</th><th class="num">Réalisé</th><th class="num">Possible</th><th class="num">W/kg</th><th class="num">À gagner</th><th></th></tr></thead>
          <tbody>${rows.map((r) => `<tr><td><b>${durLabel(r.d)}</b></td>
            <td class="num">${r.w == null ? '<span class="muted">—</span>' : r.w + ' W'}</td>
            <td class="num"><b>${r.could}</b> W</td>
            <td class="num" title="W/kg possibles">${fmtNum(r.could / P.weightKg, 2)}</td>
            <td class="num">${r.more ? `+${r.more} W` : '<span class="muted">—</span>'}</td>
            <td data-level="${r.d}">${badgeOf(r, best)}</td></tr>`).join('')}</tbody>
        </table>
      </div>
      <div class="notice">${icon('bolt', 20)}<div class="grow" id="ppAdvice">${adviceOf(rows)}</div></div>
      <p class="muted small">C’est une estimation de ce que vous pouvez donner aujourd’hui, pas votre limite : elle montera avec vous. Elle est calculée avec votre FTP (${P.ftp} W), votre poids (${fmtNum(P.weightKg, 1)} kg) et vos efforts des 12 derniers mois${model.from ? `, surtout votre meilleur ${durLabel(model.from)}` : ''}. Sous 5 minutes, elle suppose un cycliste équilibré de votre poids : un grimpeur ou un rouleur peut rester en dessous. À partir de 2 minutes, votre fréquence cardiaque dit si l’effort était à fond ; plus court, rien ne permet de le savoir.</p>
    </section>`;
}

// The heart rate of the rides that hold these efforts, read once the screen is there
const full = new Map(); // `ride d maxHr` → fullEffort()
async function readEfforts(root, rows, mine) {
  const maxHr = state.settings.profile.maxHr, want = rows.filter((r) => r.share != null && r.share < 0.95 && r.d >= 120), key = (r) => `${r.id} ${r.d} ${r.w} ${maxHr}`;
  for (const id of new Set(want.filter((r) => !full.has(key(r))).map((r) => r.id))) {
    const doc = await (/^plan:/.test(id) ? getRun('out-' + id.slice(5)) : api.rides.get(id)).catch(() => null);
    if (mine !== drawing) return;
    for (const r of want) if (r.id === id) full.set(key(r), doc && doc.samples ? fullEffort(doc.samples, r.d, maxHr) : null);
  }
  if (!want.length || !root.querySelector('#ppAdvice')) return;
  for (const r of want) r.full = full.get(key(r));
  const best = strongest(rows);
  for (const r of want) root.querySelector(`[data-level="${r.d}"]`).innerHTML = badgeOf(r, best);
  root.querySelector('#ppAdvice').innerHTML = adviceOf(rows);
}
