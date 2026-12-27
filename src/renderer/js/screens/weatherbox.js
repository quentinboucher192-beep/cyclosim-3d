// The weather of a ride on its route, in the windows of the plan: a mark, the hours of the
// day to choose the departure, the wind drawn along the road and what it costs.
import { api } from '../api.js';
import { state } from '../state.js';
import { Route } from '../route/route.js';
import { CDA_PRESETS } from '../ride/session.js';
import { Sky, effortFor, WIND_NAMES, SKY_NAMES, clothes, comesFrom, departures, level, markName, placesOf, rideIn, skyKind, stretches } from '../stats/wind.js';
import { piecesOf } from '../stats/pacing.js';
import { SlippyMap, world } from '../gpxmap/slippy.js';
import { esc } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fitCanvas } from '../ui/charts.js';
import { fmtDuration, fmtNum } from '../ui/format.js';
import { hideProfileHover, showHoverTip } from '../ui/profilehover.js';

const FACE = '#ff6b5e', BACK = '#34d399', SIDE = '#fbbf24', RAIN = '#60a5fa', CALM = '#94a3b8';
// (a light wind has a pale colour: red is for one that really stops you, from 25 km/h on)
const colours = new Map();
const paler = (colour, kmh) => {
  const k = Math.round(Math.max(0, Math.min(1, (Math.abs(kmh) - 4) / 21)) * 6), key = colour + k;
  if (!colours.has(key)) colours.set(key, `#${[1, 3, 5].map((i) => Math.round(parseInt(colour.slice(i, i + 2), 16) * (0.42 + (0.58 * k) / 6) + parseInt(CALM.slice(i, i + 2), 16) * (0.58 - (0.58 * k) / 6)).toString(16).padStart(2, '0')).join('')}`);
  return colours.get(key);
};
const colourOf = (w) => (w.name === 'calm' ? CALM : w.name === 'face' ? paler(FACE, w.against) : w.name === 'back' ? paler(BACK, w.against) : paler(SIDE, w.across));
const hm = (at) => {
  const d = new Date(at * 1000);
  return `${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`;
};
const dayKey = (at) => {
  const d = new Date(at * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dayDate = (key) => new Date(`${key}T12:00:00`);
const dayName = (key, long) => dayDate(key).toLocaleDateString('fr-FR', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric' });
const arrow = (deg, colour, size = 18, title = '') => `<svg class="wx-arrow" width="${size}" height="${size}" viewBox="0 0 24 24" style="transform:rotate(${Math.round(deg)}deg);color:${colour}"${title ? ` aria-label="${title}"` : ' aria-hidden="true"'}><path d="M12 2.5 18.5 11h-4.2v10h-4.6V11H5.5z" fill="currentColor"/></svg>`;
// (from the north: it goes down on the map)
const goesTo = (o) => (Math.atan2(o.east, o.north) * 180) / Math.PI;
const place = (m) => `km ${fmtNum(m / 1000, 0)}`;
const had = new Map(); // the forecasts of the last hour

async function forecast(route) {
  const places = placesOf(route), key = places.map((p) => `${p.lat},${p.lon}`).join(';'), old = had.get(key);
  if (old && Date.now() - old.at < 36e5) return old.sky;
  const got = await api.weather.along(places.map((p) => [p.lat, p.lon]));
  const sky = new Sky(places, got);
  had.set(key, { at: Date.now(), sky });
  if (had.size > 12) had.delete(had.keys().next().value);
  return sky;
}

/**
 * box: the element it goes in. o: { date: 'yyyy-mm-dd' or null, folded, inside (a session at home) }
 * -> { route(doc, route): another route, close() }
 */
export function weatherBox(box, o = {}) {
  let doc = null, route = null, sky = null, pieces = null, marks = [], day = null, start = 0, ride = null, back = null, turned = false, map = null, asked = 0, open = !o.folded, spot = null, others = null, all = false, asPlanned = 0, effort = 1;
  const S = state.settings, rider = () => {
    const P = S.profile;
    return { ftp: P.ftp || 200, kg: P.weightKg || 75, bikeKg: P.bikeKg, cda: (CDA_PRESETS[S.sim.position] || CDA_PRESETS.hoods).cda, crr: S.sim.crr, effort };
  };
  box.classList.add('wx');
  const $ = (q) => box.querySelector(q);
  const said = (html, retry) => {
    dropMap();
    box.innerHTML = `<div class="wx-wait">${icon('wind', 20)}<span>${html}</span>${retry ? '<button class="btn sm" data-retry>Réessayer</button>' : ''}</div>`;
    if (retry) $('[data-retry]').onclick = () => load();
  };
  function dropMap() {
    if (map) map.destroy();
    map = null;
  }
  const byDay = () => {
    const out = new Map();
    for (const m of marks) if (m && m.at * 1000 > Date.now() - 36e5) (out.get(dayKey(m.at)) || out.set(dayKey(m.at), []).get(dayKey(m.at))).push(m);
    return out;
  };
  // (nobody wants to be told to leave at three in the morning)
  const fair = (m) => m.night < 0.12 && new Date(m.at * 1000).getHours() >= 6 && m.at * 1000 > Date.now() - 18e5;
  const best = (list) => list.filter(fair).sort((a, b) => b.mark - a.mark)[0] || list.slice().sort((a, b) => b.mark - a.mark)[0];

  async function load() {
    const n = ++asked;
    if (!open) return folded();
    said('Prévisions météo en route…');
    try {
      const got = await forecast(route);
      if (n !== asked || !box.isConnected) return;
      sky = got;
      pieces = piecesOf(route);
      effort = asPlanned > 600 ? effortFor(route, { ...rider(), effort: 1 }, asPlanned, pieces) : 1;
      marks = departures(route, sky, rider(), pieces);
      others = null;
      const days = byDay();
      if (!days.size) return said('Les prévisions ne vont pas assez loin pour ce parcours.');
      day = o.date && days.has(o.date) ? o.date : [...days.keys()][0];
      start = best(days.get(day)).at;
      turned = false;
      back = null;
      compute();
      paint();
    } catch (e) {
      if (n !== asked || !box.isConnected) return;
      console.warn('weather', e);
      said(`Prévisions météo indisponibles : ${esc(String(e.message || e).slice(0, 140))}`, true);
    }
  }
  function folded() {
    dropMap();
    box.innerHTML = `<button class="btn wx-open" type="button">${icon('wind', 16)} Et dehors ? Météo et vent sur ce parcours</button>`;
    $('.wx-open').onclick = () => {
      open = true;
      load();
    };
  }
  const now = () => (turned && back ? back : { route, pieces, sky });
  function compute() {
    const q = now();
    ride = rideIn(q.route, q.sky, start, rider(), q.pieces);
    const quick = marks.find((m) => m && m.at === start);
    if (quick && !turned) quick.mark = ride.mark; // (the two never differ on the screen)
    spot = null;
    // the other way round, when it ends where it starts
    others = null;
    if (route.closed) {
      if (!back) {
        const r = new Route({ ...doc, points: doc.points.slice().reverse() }), L = route.length;
        back = { route: r, pieces: piecesOf(r), sky: Object.assign(Object.create(Sky.prototype), sky, { places: sky.places.map((p) => ({ ...p, s: L - p.s })).reverse(), points: sky.points.slice().reverse() }) };
      }
      const p = turned ? { route, pieces, sky } : back;
      others = rideIn(p.route, p.sky, start, rider(), p.pieces);
    }
  }

  // ---- the words
  function verdict() {
    const r = ride, long = stretches(r.rows).filter((q) => q.name === 'face').sort((a, b) => b.to - b.from - (a.to - a.from)).slice(0, 2).sort((a, b) => a.from - b.from), pc = (v) => Math.round(v * 100);
    const face = pc(r.part.face), lots = face >= 45 ? 'Beaucoup de vent de face' : face >= 25 ? 'Du vent de face par moments' : face >= 8 ? 'Peu de vent de face' : 'Presque pas de vent de face';
    const wind = r.blow < 7 ? 'Presque pas de vent.' : `${lots} : ${face} % du temps${long.length && face >= 8 ? `, surtout du ${long.map((q) => `${place(q.from)} au ${place(q.to)}`).join(' et du ')}` : ''}.`;
    const rain = r.mm < 0.15 && r.prob < 30 ? 'Temps sec.' : r.mm < 0.15 ? `Une averse est possible (${Math.round(r.prob)} % vers le ${place(r.probAt)}).` : `Pluie pendant environ ${fmtDuration(Math.max(300, r.wet))} (${fmtNum(r.mm, 1)} mm).`;
    return `${wind} ${rain}${r.ice > 300 ? ' <b>Attention au verglas.</b>' : ''}`;
  }
  const ring = (m, name) => `<div class="wx-ring l${level(m)}" style="--p:${m}"><b>${m}</b><small>${name}</small></div>`;
  function hours() {
    const list = byDay().get(day) || [], first = sky.places[0], wide = new Map(list.map((m) => [m.at, m]));
    let html = '';
    for (const at of sky.hours.filter((h) => dayKey(h) === day && h <= sky.to)) {
      const m = wide.get(at), q = sky.at(first.s, at), past = at * 1000 < Date.now() - 36e5, kind = skyKind(q.code, q.cloud);
      html += `<button type="button" class="wx-h${at === start ? ' on' : ''}${past ? ' past' : ''}" data-at="${at}"${m ? '' : ' disabled'} title="Départ à ${hm(at)}${m ? ` : ${m.mark} sur 100` : ''}. ${SKY_NAMES[kind]}, vent ${comesFrom(q)}, ${Math.round(q.wind)} km/h, rafales ${Math.round(q.gust || 0)} km/h">
        <span class="wx-hh">${new Date(at * 1000).getHours()} h</span>${icon(`w-${kind}`, 20)}<span>${q.temp == null ? '–' : Math.round(q.temp)}°</span>
        <span class="wx-rain"><i style="height:${Math.min(100, Math.round(q.rain * 40))}%"></i><em>${q.rain >= 0.1 ? `${fmtNum(q.rain, 1)}` : (q.prob || 0) >= 20 ? `${Math.round(q.prob)}%` : ''}</em></span>
        ${arrow(goesTo(q), '#cbd5e1', 18)}<span>${Math.round(q.wind)}</span><b class="wx-cell l${m ? level(m.mark) : 0}">${m ? m.mark : '–'}</b></button>`;
    }
    return html;
  }
  function tiles() {
    const r = ride, pc = (v) => `${Math.round(v * 100)} %`, late = r.sec - r.calm;
    const tile = (name, big, small) => `<div><small>${name}</small><b>${big}</b><span>${small}</span></div>`;
    return [
      tile('Vent', `${Math.round(r.blow)} km/h ${comesFrom(meanWind())}`, `face ${pc(r.part.face)} · dos ${pc(r.part.back)} · côté ${pc(r.part.left + r.part.right)}${r.part.calm > 0.02 ? ` · nul ${pc(r.part.calm)}` : ''}`),
      tile('Ce que le vent change', Math.abs(late) < 60 ? 'Presque rien' : `${fmtDuration(Math.abs(late))} ${late > 0 ? 'perdues' : 'gagnées'}`, 'au même effort, contre un jour sans vent'),
      tile('Rafales', `jusqu’à ${Math.round(r.gust)} km/h`, `${Math.round(r.gusts)} km/h en moyenne, les plus fortes au ${place(r.gustAt)}`),
      tile('Pluie', r.mm < 0.15 ? 'Sec' : `${fmtNum(r.mm, 1)} mm`, r.prob >= 5 ? `risque au plus haut : ${Math.round(r.prob)} % au ${place(r.probAt)}` : 'aucun risque annoncé'),
      tile('Température', `${Math.round(r.low)} à ${Math.round(r.high)} °C`, `ressenti ${Math.round(r.feel)} °C en moyenne, ${Math.round(r.feels)} au plus froid`),
      tile('Lumière', r.night < 0.02 ? 'De jour' : `${pc(r.night)} de nuit`, r.night < 0.02 ? 'du départ à l’arrivée' : 'prévoyez l’éclairage'),
    ].join('');
  }
  function meanWind() {
    let east = 0, north = 0;
    for (const q of ride.rows) (east += q.o.east * q.sec), (north += q.o.north * q.sec);
    return { east, north };
  }
  function table() {
    const L = now().route.length, step = L > 150000 ? 10000 : L > 60000 ? 5000 : L > 20000 ? 2000 : 1000, out = [];
    for (let s = 0; s < L; s += step) {
      const q = ride.rows[Math.min(ride.rows.length - 1, Math.floor(s / ride.rows[0].len))], turn = goesTo(q.o) - (Math.atan2(q.east, q.north) * 180) / Math.PI;
      out.push(`<tr><td>${fmtNum(s / 1000, 0)}</td><td><b class="wx-cell l${level(q.mark)}">${Math.round(q.mark)}</b></td><td>${hm(q.at)}${q.dark ? ' <small>nuit</small>' : ''}</td><td>${Math.round(q.o.temp)} °C</td><td>${q.o.rain >= 0.1 ? `${fmtNum(q.o.rain, 1)} mm/h` : (q.o.prob || 0) >= 20 ? `sec, risque ${Math.round(q.o.prob)} %` : 'sec'}</td><td class="wx-w">${arrow(turn, colourOf(q.w), 18)} <span>${Math.round(q.o.wind)} km/h ${WIND_NAMES[q.w.name]}</span></td></tr>`);
    }
    return `<table class="wx-table"><thead><tr><th>km</th><th>Note</th><th>Passage</th><th>Temp.</th><th>Pluie</th><th>Vent pour vous</th></tr></thead><tbody>${out.join('')}</tbody></table>`;
  }
  function grid() {
    const days = byDay();
    let html = `<div class="wx-grid"><span></span>${Array.from({ length: 24 }, (_, i) => `<small>${i}</small>`).join('')}`;
    for (const [key, list] of days) {
      const at = new Map(list.map((m) => [new Date(m.at * 1000).getHours(), m]));
      html += `<span${key === o.date ? ' class="plan"' : ''}>${dayName(key)}</span>${Array.from({ length: 24 }, (_, i) => (at.has(i) ? `<button type="button" class="wx-cell l${level(at.get(i).mark)}${at.get(i).at === start ? ' on' : ''}" data-at="${at.get(i).at}" title="${dayName(key, true)}, ${i} h">${at.get(i).mark}</button>` : '<i></i>')).join('')}`;
    }
    return html + '</div>';
  }

  // ---- the page
  function paint() {
    const days = byDay(), r = ride, top = best(days.get(day)), far = Math.round((dayDate(day) - Date.now()) / 864e5), late = o.date && !days.has(o.date);
    const everyBest = [...days.values()].flat().filter(fair).sort((a, b) => b.mark - a.mark), one = everyBest[0];
    const scroll = $('.wx-hours') ? $('.wx-hours').scrollLeft : null, tabs = $('.wx-days') ? $('.wx-days').scrollLeft : 0, was = all, opened = $('.wx-more') ? $('.wx-more').open : false;
    dropMap();
    box.innerHTML = `
      <h4>${icon('wind', 16)} Météo et vent <small>${o.inside ? 'si vous rouliez ce parcours dehors' : 'au moment où vous passez à chaque endroit'}</small></h4>
      ${late ? `<div class="notice">${icon('info', 18)}<span>Le ${dayName(o.date, true)} est trop loin pour une prévision : revenez à partir du ${new Date(dayDate(o.date) - 14 * 864e5).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}. En attendant, voici les prochains jours.</span></div>` : ''}
      <div class="wx-days">${[...days].map(([key, list]) => { const b = best(list); return `<button type="button" data-day="${key}" class="${key === day ? 'on' : ''}${key === o.date ? ' plan' : ''}"><span>${dayName(key)}</span><b class="wx-cell l${level(b.mark)}">${b.mark}</b></button>`; }).join('')}</div>
      <div class="wx-head">${ring(r.mark, 'sortie')}${ring(r.windMark, 'vent')}
        <div class="wx-say"><b>${markName(r.mark)}</b><span>${verdict()}</span>
        <small>Départ ${dayName(day, true)} à ${hm(start)}, arrivée vers ${hm(r.end)}${r.stops ? `, avec ${r.stops} arrêt${r.stops > 1 ? 's' : ''} de 10 min` : ''}.${far > 4 ? ' À cette distance, la prévision peut encore beaucoup changer.' : ''}</small></div></div>
      <div class="wx-tips">${top.at !== start ? `<button type="button" class="wx-tip" data-at="${top.at}">${icon('clock', 14)} Meilleur départ ce jour-là : <b>${hm(top.at)}</b> <b class="wx-cell l${level(top.mark)}">${top.mark}</b></button>` : `<span class="wx-tip ok">${icon('check', 14)} C’est le meilleur départ de la journée</span>`}
        ${one && dayKey(one.at) !== day && one.mark >= top.mark + 4 ? `<button type="button" class="wx-tip" data-at="${one.at}">${icon('star', 14)} Encore mieux : <b>${dayName(dayKey(one.at))} à ${hm(one.at)}</b> <b class="wx-cell l${level(one.mark)}">${one.mark}</b></button>` : ''}
        ${others ? (Math.abs(others.mark - r.mark) < 3 ? `<span class="wx-tip">${icon('swap', 14)} La boucle se vaut dans les deux sens</span>` : `<button type="button" class="wx-tip" data-turn>${icon('swap', 14)} ${turned ? 'Dans le sens du fichier' : 'Boucle dans l’autre sens'} : <b class="wx-cell l${level(others.mark)}">${others.mark}</b> ${others.mark > r.mark ? 'c’est mieux' : 'c’est moins bien'}</button>`) : ''}</div>
      <div class="wx-legend"><span>Touchez une heure pour partir à ce moment-là. En bas : la note de toute la sortie.</span></div>
      <div class="wx-hours">${hours()}</div>
      <div class="wx-map"><canvas id="wxMap"></canvas><div class="wx-key"><span style="--k:${FACE}">de face</span><span style="--k:${SIDE}">de côté</span><span style="--k:${BACK}">dans le dos</span><span style="--k:${CALM}">presque nul</span><small>pâle : vent léger</small></div><div class="wx-zoom"><button type="button" class="ctrl sm" data-z="0.7" title="Plus près">+</button><button type="button" class="ctrl sm" data-z="-0.7" title="Plus loin">−</button></div></div>
      <canvas id="wxProf" class="wx-prof"></canvas>
      <div class="wx-tiles">${tiles()}</div>
      <div class="small">${icon('check', 14)} À emporter : ${clothes(r).join(', ')}.</div>
      <details class="wx-more"${opened ? ' open' : ''}><summary>Le détail au fil des kilomètres</summary>${table()}</details>
      <details class="wx-all"${was ? ' open' : ''}><summary>Toutes les notes, jour par jour et heure par heure</summary>${was ? grid() : ''}</details>
      <div class="muted small">Prévisions <a href="#" data-meteo>Open-Meteo.com</a> (CC BY 4.0), en ${sky.places.length} points du parcours arrondis au kilomètre. Notes et temps calculés par CycloSim pour votre forme, à l’allure prévue. Au-delà de trois jours, à prendre avec prudence.</div>`;
    box.querySelectorAll('[data-day]').forEach((b) => (b.onclick = () => {
      day = b.dataset.day;
      start = best(byDay().get(day)).at;
      compute();
      paint();
    }));
    const hook = (root) => root.querySelectorAll('[data-at]').forEach((b) => (b.onclick = () => {
      start = +b.dataset.at;
      day = dayKey(start);
      compute();
      paint();
    }));
    hook(box);
    if ($('[data-turn]')) $('[data-turn]').onclick = () => {
      turned = !turned;
      compute();
      paint();
    };
    $('.wx-all').ontoggle = (e) => {
      all = e.target.open;
      if (!all || e.target.querySelector('.wx-grid')) return;
      e.target.insertAdjacentHTML('beforeend', grid());
      hook(e.target.querySelector('.wx-grid'));
    };
    $('[data-meteo]').onclick = (e) => {
      e.preventDefault();
      api.shell.open('https://open-meteo.com/');
    };
    const H = $('.wx-hours'), on = H.querySelector('.on');
    H.scrollLeft = scroll ?? 0;
    if (on && (on.offsetLeft < H.scrollLeft || on.offsetLeft + on.offsetWidth > H.scrollLeft + H.clientWidth)) H.scrollLeft = on.offsetLeft - H.clientWidth / 3;
    const D = $('.wx-days'), t = D.querySelector('.on');
    D.scrollLeft = tabs;
    if (t.offsetLeft < D.scrollLeft || t.offsetLeft + t.offsetWidth > D.scrollLeft + D.clientWidth) D.scrollLeft = t.offsetLeft - D.clientWidth / 3;
    drawMap();
    drawRoad();
    new ResizeObserver(() => box.isConnected && ride === r && drawRoad()).observe($('#wxProf'));
  }

  // ---- the map: the road in the colour of the wind, and the wind itself on it
  function drawMap() {
    const cv = $('#wxMap'), R = now().route, step = Math.max(1, Math.round(R.length / 1500 / ride.rows[0].len)), a = {}, line = [];
    for (let i = 0; i < ride.rows.length; i += step) {
      R.sample(ride.rows[i].s, a);
      line.push({ p: world(...R.latLon(a.x, a.z)), r: ride.rows[i], i });
    }
    R.sample(R.length, a);
    line.push({ p: world(...R.latLon(a.x, a.z)), r: ride.rows[ride.rows.length - 1], i: ride.rows.length - 1 });
    const over = (x, m) => {
      const at = line.map((q) => [m.x(q.p[0]), m.y(q.p[1])]);
      x.lineCap = x.lineJoin = 'round';
      x.strokeStyle = 'rgba(8,12,26,.85)';
      x.lineWidth = 8;
      x.beginPath();
      at.forEach((q, i) => (i ? x.lineTo(...q) : x.moveTo(...q)));
      x.stroke();
      x.lineWidth = 4.5;
      for (let i = 0; i < at.length - 1; ) {
        const c = colourOf(line[i].r.w);
        x.strokeStyle = c;
        x.beginPath();
        x.moveTo(...at[i]);
        do x.lineTo(...at[++i]);
        while (i < at.length - 1 && colourOf(line[i].r.w) === c);
        x.stroke();
      }
      // the rain: drops beside the road
      const put = [], free = (px, py, d) => put.every((q) => Math.hypot(q[0] - px, q[1] - py) > d) && px > 14 && py > 14 && px < m.w - 14 && py < m.h - 14;
      at.forEach(([px, py], i) => {
        const q = line[i].r;
        if (!free(px, py, 58) || [at[0], at[at.length - 1]].some((e) => Math.hypot(e[0] - px, e[1] - py) < 34)) return;
        put.push([px, py]);
        wind(x, px, py, q);
        if (q.o.rain >= 0.1) drop(x, px + 20, py - 16);
      });
      const mark = (q, c, text) => {
        x.fillStyle = c;
        x.strokeStyle = '#fff';
        x.lineWidth = 2;
        x.beginPath();
        x.arc(q[0], q[1], 6.5, 0, 7);
        x.fill();
        x.stroke();
        if (!text) return;
        x.font = '700 12px "Segoe UI", sans-serif';
        const w = x.measureText(text).width + 14, lx = Math.min(m.w - w - 4, q[0] + 11);
        x.fillStyle = 'rgba(10,14,26,.92)';
        x.fillRect(lx, q[1] - 11, w, 22);
        x.fillStyle = '#fff';
        x.textBaseline = 'middle';
        x.fillText(text, lx + 7, q[1] + 0.5);
        x.textBaseline = 'alphabetic';
      };
      mark(at[at.length - 1], '#ef4444');
      mark(at[0], '#22c55e', now().route.closed ? '' : hm(start));
      if (spot != null) {
        const k = line.findIndex((q) => q.i >= spot), q = ride.rows[spot];
        mark(at[k < 0 ? at.length - 1 : k], '#ff6a2b', `${place(q.s)} · ${hm(q.at)}`);
      }
    };
    map = new SlippyMap(cv, { over, base: 'plan' });
    const us = line.map((q) => q.p[0]), vs = line.map((q) => q.p[1]);
    map.fit([Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)], 36);
    let from = null;
    cv.onpointerdown = (e) => {
      from = [e.clientX, e.clientY];
      cv.setPointerCapture(e.pointerId);
    };
    cv.onpointermove = (e) => {
      if (from) {
        map.pan(e.clientX - from[0], e.clientY - from[1]);
        from = [e.clientX, e.clientY];
        return;
      }
      const b = cv.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top;
      let near = null, d = 26;
      for (const q of line) {
        const k = Math.hypot(map.x(q.p[0]) - px, map.y(q.p[1]) - py);
        if (k < d) (d = k), (near = q);
      }
      if (near) showHoverTip(cv, e, tip(near.r));
      else hideProfileHover();
      look(near ? near.i : null);
    };
    cv.onpointerup = cv.onpointercancel = () => (from = null);
    cv.onpointerleave = () => {
      hideProfileHover();
      look(null);
    };
    cv.onwheel = (e) => {
      if (!e.ctrlKey) return; // (the wheel alone moves the window)
      e.preventDefault();
      const b = cv.getBoundingClientRect();
      map.zoom(e.deltaY < 0 ? 0.5 : -0.5, e.clientX - b.left, e.clientY - b.top);
    };
    box.querySelectorAll('[data-z]').forEach((b) => (b.onclick = () => map.zoom(+b.dataset.z)));
  }
  // an arrow the way the wind goes, longer when it is stronger
  function wind(x, px, py, q) {
    const l = 15 + Math.min(20, q.o.wind * 0.55), a = Math.atan2(-q.o.north, q.o.east);
    x.save();
    x.translate(px, py);
    x.rotate(a);
    x.beginPath();
    x.moveTo(-l, -2.6);
    x.lineTo(l * 0.25, -2.6);
    x.lineTo(l * 0.25, -8.5);
    x.lineTo(l, 0);
    x.lineTo(l * 0.25, 8.5);
    x.lineTo(l * 0.25, 2.6);
    x.lineTo(-l, 2.6);
    x.closePath();
    x.fillStyle = colourOf(q.w);
    x.strokeStyle = '#0a0e1a';
    x.lineWidth = 2.5;
    x.stroke();
    x.fill();
    x.restore();
  }
  function drop(x, px, py) {
    x.beginPath();
    x.moveTo(px, py - 8);
    x.bezierCurveTo(px + 8, py + 2, px + 5, py + 7, px, py + 7);
    x.bezierCurveTo(px - 5, py + 7, px - 8, py + 2, px, py - 8);
    x.fillStyle = RAIN;
    x.strokeStyle = '#0a0e1a';
    x.lineWidth = 2;
    x.stroke();
    x.fill();
  }

  // ---- along the road: what the wind does to the rider, over the relief
  const tip = (q) => `<b>${fmtNum(q.s / 1000, 1)} km</b> · ${hm(q.at)}${q.dark ? ', nuit' : ''}<br>Vent <b style="color:${colourOf(q.w)}">${WIND_NAMES[q.w.name]}</b>, ${Math.round(q.o.wind)} km/h ${comesFrom(q.o)}, rafales ${Math.round(q.o.gust || 0)}<br>${q.o.rain >= 0.1 ? `Pluie ${fmtNum(q.o.rain, 1)} mm/h` : 'Sec'}, ${Math.round(q.o.temp)} °C · note ${Math.round(q.mark)}`;
  function drawRoad() {
    const cv = $('#wxProf');
    if (!cv || !cv.clientWidth) return;
    const { w: W, h: H, dpr } = fitCanvas(cv), x = cv.getContext('2d'), rows = ride.rows, L = now().route.length, foot = 20 * dpr, mid = (H - foot) * 0.54, X = (s) => (s / L) * W;
    x.clearRect(0, 0, W, H);
    x.fillStyle = '#0e1526';
    x.fillRect(0, 0, W, H);
    const lo = Math.min(...rows.map((q) => q.alt)), hi = Math.max(...rows.map((q) => q.alt), lo + 60);
    x.fillStyle = '#1f2a47';
    x.beginPath();
    x.moveTo(0, H - foot);
    for (const q of rows) x.lineTo(X(q.s + q.len / 2), H - foot - ((q.alt - lo) / (hi - lo)) * (H - foot) * 0.8);
    x.lineTo(W, H - foot);
    x.fill();
    const top = Math.max(18, ...rows.map((q) => Math.abs(q.w.against))), K = (mid - 24 * dpr) / top, wide = Math.max(dpr, W / rows.length + 0.6);
    for (const q of rows) {
      if (q.dark) {
        x.fillStyle = 'rgba(99,102,241,.14)';
        x.fillRect(X(q.s), 0, wide, H - foot);
      }
      if (q.o.rain >= 0.1) {
        x.fillStyle = RAIN;
        x.globalAlpha = 0.55;
        x.fillRect(X(q.s), 0, wide, Math.min(26, 4 + q.o.rain * 8) * dpr);
        x.globalAlpha = 1;
      }
      const h = -q.w.against * K;
      x.fillStyle = paler(q.w.against > 0 ? FACE : BACK, q.w.against);
      x.globalAlpha = q.w.name === 'face' || q.w.name === 'back' ? 0.95 : 0.45;
      x.fillRect(X(q.s), h > 0 ? mid - h : mid, wide, Math.abs(h));
      x.globalAlpha = 1;
    }
    x.fillStyle = '#e8ecf5';
    x.fillRect(0, mid - dpr / 2, W, dpr);
    x.font = `600 ${11.5 * dpr}px "Segoe UI", sans-serif`;
    x.fillText('Le vent vous pousse', 8 * dpr, mid - 6 * dpr);
    x.fillText('Le vent vous freine', 8 * dpr, mid + 15 * dpr);
    x.fillStyle = '#8f9bb8';
    let edge = 0;
    const n = Math.max(3, Math.min(9, Math.floor(W / dpr / 110)));
    for (let i = 0; i <= n; i++) {
      const s = (L * i) / n, q = rows[Math.min(rows.length - 1, Math.floor(s / rows[0].len))];
      if (i === 0 || i === n) x.textAlign = i ? 'end' : 'start';
      else x.textAlign = 'center';
      const said = `${fmtNum(s / 1000, L < 20000 ? 1 : 0)} km · ${hm(i === n ? ride.end : q.at)}`, long = x.measureText(said).width;
      if (i && i < n && (X(s) - long / 2 < edge || X(s) + long / 2 > W - long - 18 * dpr)) continue;
      edge = (i ? X(s) + long / 2 : long) + 14 * dpr;
      x.fillText(said, i ? (i === n ? W - 6 * dpr : X(s)) : 6 * dpr, H - 6 * dpr);
    }
    x.textAlign = 'start';
    if (spot != null) {
      x.fillStyle = '#ff6a2b';
      x.fillRect(X(rows[spot].s) - dpr, 0, 2 * dpr, H - foot);
    }
    cv.onpointermove = (e) => {
      const b = cv.getBoundingClientRect(), i = Math.max(0, Math.min(rows.length - 1, Math.floor(((e.clientX - b.left) / b.width) * rows.length)));
      showHoverTip(cv, e, tip(rows[i]));
      look(i);
    };
    cv.onpointerleave = () => {
      hideProfileHover();
      look(null);
    };
  }
  function look(i) {
    if (i === spot) return;
    spot = i;
    drawRoad();
    if (map) map.draw();
  }

  return {
    route(d, r, sec = 0) {
      asPlanned = sec;
      doc = d;
      route = r;
      load();
    },
    close() {
      asked++;
      dropMap();
      hideProfileHover();
    },
  };
}
