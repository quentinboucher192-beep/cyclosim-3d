// « Comparer » : this ride beside another one over the same road.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { rivalsOf, versus } from '../stats/versus.js';
import { esc, modal } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtDate, fmtKm, fmtNum, fmtTime } from '../ui/format.js';
import { LineChart, SERIES } from '../ui/statcharts.js';

const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' }), short = (d) => day(new Date(d)).replace(/^1 /, '1er ');
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtNum(Math.abs(v))}`;
const gap = (s) => (Math.abs(s) < 0.5 ? '0 s' : `${s > 0 ? '−' : '+'}${Math.abs(s) < 59.5 ? `${Math.round(Math.abs(s))} s` : fmtTime(Math.abs(s))}`);
const spent = (s) => (s < 59.5 ? `${Math.round(s)} s` : s < 3600 ? `${Math.floor(Math.round(s) / 60)} min${Math.round(s) % 60 ? ` ${Math.round(s) % 60} s` : ''}` : fmtTime(s));
const PLACE = { climb: 'dans la montée', descent: 'dans la descente', flat: 'sur le plat', up: 'dans le faux-plat', down: 'dans le faux-plat descendant', rolling: 'dans la partie vallonnée', none: 'sur cette portion' };

/** What the figures say, in one or two sentences */
export function saidOf(v, when) {
  const w = v.a.watts != null && v.b.watts != null ? Math.round(v.a.watts - v.b.watts) : null;
  if (Math.abs(v.won) < 3) return `Presque le même temps que le ${when}${w ? `, avec ${signed(w)} W` : ''}.`;
  const better = v.won > 0, same = v.parts.filter((p) => (p.won > 0) === better).sort((a, b) => Math.abs(b.won) - Math.abs(a.won))[0];
  const most = same && v.parts.length > 1 && Math.abs(same.won) > 0.3 * Math.abs(v.won) ? ` C’est surtout ${PLACE[same.kind] || 'sur la portion'} du km ${fmtNum(same.start / 1000, 1)} au km ${fmtNum(same.end / 1000, 1)} (${gap(same.won)}${same.a.watts != null && same.b.watts != null ? `, ${signed(Math.round(same.a.watts - same.b.watts))} W` : ''}).` : '';
  // (the same watts and another time: the weight, the bike or the position are not the same)
  const odd = w != null && Math.abs(w) < 3 && Math.abs(v.won) > 0.02 * v.b.sec ? ' Les watts sont les mêmes : la différence vient du poids, de la position ou du vent.' : '';
  return `${spent(Math.abs(v.won))} de ${better ? 'moins' : 'plus'} que le ${when}${w != null ? ` (${signed(w)} W en moyenne)` : ''}.${most}${odd}`;
}

export const canCompare = (metas, id) => rivalsOf(metas, metas.find((m) => m.id === id), 1).length > 0;

/** doc: the ride whose sheet is open; back(): opens this sheet again after a replay */
export function openVersus(doc, metas, { back = null, hide = null } = {}) {
  const list = rivalsOf(metas, metas.find((m) => m.id === doc.id));
  let chart = null, gone = false, turn = 0;
  const m = modal({ title: 'Comparer deux sorties', wide: true, onClose: () => {
    gone = true;
    if (chart) chart.dispose();
  } });
  const drop = () => {
    turn++;
    if (chart) chart.dispose();
    chart = null;
  };
  const choose = (note = '') => {
    drop();
    m.body.innerHTML = `<div class="vs">${note ? `<div class="notice warn">${esc(note)}</div>` : ''}<p class="muted">« ${esc(doc.name)} » du ${fmtDate(doc.createdAt)}, avec :</p>
      <div class="vs-list">${list.map((q) => `<button data-id="${esc(q.m.id)}"><span><b>${esc(q.m.name)}</b><small class="muted">${fmtDate(q.m.createdAt)} · ${fmtKm(q.m.distance)}</small></span>${q.same ? '<span class="badge dim">Même parcours</span>' : ''}<span class="vs-n"><b>${fmtTime(q.m.duration)}</b><small class="muted">${q.m.avgPower ? `${fmtNum(q.m.avgPower)} W` : 'sans watts'}</small></span></button>`).join('')}</div></div>`;
    m.body.querySelectorAll('[data-id]').forEach((b) => (b.onclick = () => show(b.dataset.id)));
  };
  async function show(id) {
    drop();
    const mine = turn;
    m.body.innerHTML = '<p class="muted center-text">Lecture de la sortie…</p>';
    const other = await api.rides.get(id).catch(() => null);
    if (gone || mine !== turn) return;
    const v = other && versus(doc, other);
    if (!v) return choose(other ? 'Ces deux sorties n’ont pas un kilomètre de route en commun, dans le même sens.' : 'Cette sortie n’a pas pu être lue.');
    const twin = short(other.createdAt) === short(doc.createdAt), name = (d) => (twin ? fmtDate(d) : short(d)), mineOn = name(doc.createdAt), when = name(other.createdAt), cell = (x, u = '') => (x == null ? '--' : `${fmtNum(x)}${u}`), kgs = [doc, other].map((d) => (d.profile || {}).weightKg || null), heavy = kgs[0] && kgs[1] && Math.abs(kgs[0] - kgs[1]) >= 0.5;
    const line = (label, a, b, diff) => `<tr><td>${label}</td><td><b>${a}</b></td><td>${b}</td><td>${diff}</td></tr>`, diffOf = (a, b, u) => (a == null || b == null ? '' : `${signed(Math.round(a - b))} ${u}`);
    const full = v.whole > 0.97 && v.pieces === 1;
    m.body.innerHTML = `<div class="vs"><div class="vs-say ${v.won > 3 ? 'up' : v.won < -3 ? 'down' : ''}"><b class="vs-big">${gap(v.won)}</b><p>${esc(saidOf(v, when))}</p></div>
      <p class="muted small">${full ? `Sur tout le parcours (${fmtKm(v.common, 1)}).` : `Sur les ${fmtKm(v.common, 1)} de route en commun${v.pieces > 1 ? `, en ${v.pieces} morceaux. Un détour ne compte pas` : ''}.`}${heavy ? ` Poids : ${fmtNum(kgs[0], 1)} kg, contre ${fmtNum(kgs[1], 1)} kg.` : ''}</p>
      <h3>${icon('trend')} Écart le long de la route</h3><p class="muted small">Au-dessus de zéro : la sortie du ${mineOn} est devant.</p><div id="vsGap"></div>
      <div class="vs-tab"><table class="rec-table"><thead><tr><th></th><th>${mineOn}</th><th>${when}</th><th>Écart</th></tr></thead><tbody>
      ${line('Temps', fmtTime(v.a.sec), fmtTime(v.b.sec), gap(v.won))}${line('Vitesse', `${fmtNum((v.common / v.a.sec) * 3.6, 1)} km/h`, `${fmtNum((v.common / v.b.sec) * 3.6, 1)} km/h`, '')}${v.a.watts == null && v.b.watts == null ? '' : line('Puissance', cell(v.a.watts, ' W'), cell(v.b.watts, ' W'), diffOf(v.a.watts, v.b.watts, 'W'))}${v.a.hr == null && v.b.hr == null ? '' : line('Cardio', cell(v.a.hr, ' bpm'), cell(v.b.hr, ' bpm'), diffOf(v.a.hr, v.b.hr, 'bpm'))}</tbody></table></div>
      ${v.parts.length > 1 ? `<h3>${icon('flag')} Portion par portion</h3><div class="vs-tab"><table class="rec-table"><thead><tr><th>Portion</th><th>Pente</th><th>${mineOn}</th><th>${when}</th><th>Watts</th><th>Écart</th></tr></thead><tbody>
      ${v.parts.map((p) => `<tr><td>${esc(p.name)}<small class="muted"> km ${fmtNum(p.start / 1000, 1)} à ${fmtNum(p.end / 1000, 1)}</small></td><td>${fmtNum(p.avg, 1).replace('-', '−')} %</td><td>${fmtTime(p.a.sec)}</td><td>${fmtTime(p.b.sec)}</td><td>${diffOf(p.a.watts, p.b.watts, 'W') || '--'}</td><td class="${p.won > 0.5 ? 'vs-up' : p.won < -0.5 ? 'vs-down' : ''}">${gap(p.won)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <div class="row gap wrap end"><button class="btn" id="vsBack">Autre sortie</button>${full && back ? `<button class="btn primary" id="vsSee">${icon('film')} Revoir les deux ensemble en 3D</button>` : ''}</div></div>`;
    const km = v.common / 1000, every = [0.5, 1, 2, 5, 10, 20, 50].find((s) => km / s <= 9) || 100, pick = Math.max(1, Math.round(v.pts.length / 400));
    chart = new LineChart(m.body.querySelector('#vsGap'), { height: 210, xTicks: Array.from({ length: Math.floor(km / every) + 1 }, (_, i) => i * every), xFmt: (x) => `${fmtNum(x, every < 1 ? 1 : 0)} km`, tipTitle: (x) => `km ${fmtNum(x, 1)}`, yFmt: (y) => `${y > 0 ? '+' : y < 0 ? '−' : ''}${fmtNum(Math.abs(y))}`, yUnit: 's' });
    chart.setData([{ name: 'd’avance', color: SERIES[0], points: v.pts.filter((_, i) => i % pick === 0 || i === v.pts.length - 1).map((p) => [p.d / 1000, Math.round(p.gap * 10) / 10]) }]);
    m.body.querySelector('#vsBack').onclick = () => choose();
    const see = m.body.querySelector('#vsSee');
    if (see) see.onclick = () => {
      const part = (k) => ({ id: 'versus', name: doc.routeName || doc.name, t0: v.start[k], sec: v.end[k] - v.start[k] });
      m.close();
      if (hide) hide();
      app.openReplay(doc.id, { passage: part('a'), others: [{ ...part('b'), ride: other.id }], back });
    };
  }
  choose();
  if (list.length === 1) void show(list[0].m.id);
}
