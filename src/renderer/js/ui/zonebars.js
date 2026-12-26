// The time in each power zone: a strip with its percentages, or a table.
import { ZONES } from '../workout/workout.js';
import { sharesOf } from '../stats/zones.js';
import { fmtDuration } from './format.js';

const time = (s) => (s >= 60 ? fmtDuration(s) : `${s} s`);

export function zoneStrip(zones) {
  if (!zones || !zones.some(Boolean)) return '';
  const part = sharesOf(zones), title = zones.map((s, i) => (s ? `${ZONES[i].name} : ${part[i]} % (${time(s)})` : '')).filter(Boolean).join('\n');
  return `<span class="zs" title="${title}"><i>${part.map((p, i) => (p ? `<em style="flex:${p};background:${ZONES[i].color}"></em>` : '')).join('')}</i><span>${part.map((p, i) => (p ? `<u style="color:${ZONES[i].color}">Z${i + 1}\u00a0${p}\u00a0%</u>` : '')).filter(Boolean).join(' ')}</span></span>`;
}

export function zoneTable(zones, ftp) {
  if (!zones || !zones.some(Boolean)) return '';
  const part = sharesOf(zones), all = zones.reduce((a, b) => a + b, 0), w = (p) => Math.round((p * ftp) / 100);
  return `<div class="zt">${ZONES.map((z, i) => `<div><span>${z.name}</span><small class="muted">${i === ZONES.length - 1 ? `dès ${w(ZONES[i - 1].max)} W` : `${i ? w(ZONES[i - 1].max) : 0} à ${w(z.max)} W`}</small><i><em style="width:${((100 * zones[i]) / all).toFixed(1)}%;background:${z.color}"></em></i><b>${part[i]} %</b><small class="muted">${zones[i] ? time(zones[i]) : ''}</small></div>`).join('')}</div>`;
}
