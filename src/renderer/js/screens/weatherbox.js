// The weather of a ride on its route, in the windows of the plan: a mark, the hours of the
// day to choose the departure, the wind drawn along the road and what it costs.
import { api } from '../api.js';
import { state } from '../state.js';
import { Route } from '../route/route.js';
import { CDA_PRESETS } from '../ride/session.js';
import { Sky, along, effortFor, proposals, WIND_NAMES, SKY_NAMES, clothes, comesFrom, departures, level, markName, placesOf, rideIn, seenName, sight, skyKind, stretches, toRider } from '../stats/wind.js';
import { paceRoute, piecesOf } from '../stats/pacing.js';
import { SlippyMap, world } from '../gpxmap/slippy.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fitCanvas } from '../ui/charts.js';
import { fmtDuration, fmtNum } from '../ui/format.js';
import { hideProfileHover, showHoverTip } from '../ui/profilehover.js';
import { CARE, headed, keepReverse, saveReverseGpx } from './reverse.js';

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
const metres = (m) => (m == null ? '–' : m < 1000 ? `${Math.round(m / 50) * 50 || 50} m` : `${fmtNum(m / 1000, m < 9500 ? 1 : 0)} km`);
const SEEN = (m) => (m == null ? '#64748b' : m < 1000 ? '#f87171' : m < 4000 ? '#fb923c' : m < 10000 ? '#facc15' : '#34d399');
const place = (m) => `km ${fmtNum(m / 1000, 0)}`;
const had = new Map(); // the forecasts of the last hour
const keyOf = (places) => places.map((p) => `${p.lat},${p.lon}`).join(';');

async function forecast(route) {
  const places = placesOf(route), key = keyOf(places), old = had.get(key);
  if (old && Date.now() - old.at < 36e5) return old.sky;
  const got = await api.weather.along(places.map((p) => [p.lat, p.lon]));
  const sky = new Sky(places, got);
  had.set(key, { at: Date.now(), sky });
  if (had.size > 12) had.delete(had.keys().next().value);
  return sky;
}

/**
 * box: the element it goes in. o: { date: 'yyyy-mm-dd' or null, folded, inside (a session at home),
 *   use(id): takes that route of the library in place of this one }
 * -> { route(doc, route): another route, close() }
 */
export function weatherBox(box, o = {}) {
  let doc = null, route = null, sky = null, pieces = null, marks = [], day = null, start = 0, ride = null, aside = null, turned = false, offers = [], weekend = false, head = 0, running = 0, twice = false, still = {}, map = null, asked = 0, open = !o.folded, spot = null, all = false, effort = 1, kmh = 0, own = 0, later = 0, stay = 0;
  const S = state.settings, rider = () => {
    const P = S.profile;
    return { ftp: P.ftp || 200, kg: P.weightKg || 75, bikeKg: P.bikeKg, cda: (CDA_PRESETS[S.sim.position] || CDA_PRESETS.hoods).cda, crr: S.sim.crr, effort, ...(kmh ? { sec: (route.length / kmh) * 3.6 } : {}) };
  };
  box.classList.add('wx');
  const $ = (q) => box.querySelector(q);
  const said = (html, retry) => {
    dropMap();
    box.innerHTML = `<div class="wx-wait">${icon('wind', 20)}<span>${html}</span>${retry ? '<button class="btn sm" data-retry>Réessayer</button>' : ''}</div>`;
    if (retry) $('[data-retry]').onclick = () => load();
  };
  function dropMap() {
    halt();
    still = {};
    if (map) map.destroy();
    map = null;
  }
  const byDay = () => {
    const out = new Map();
    for (const m of marks) if (m && m.at * 1000 > Date.now() - 36e5) (out.get(dayKey(m.at)) || out.set(dayKey(m.at), []).get(dayKey(m.at))).push(m);
    return out;
  };
  // (nobody wants to be told to leave at three in the morning)
  // (a long day in winter begins before the sun: from four o'clock on, and the night has its cost)
  const fair = (m) => {
    const h = new Date(m.at * 1000).getHours();
    return m.at * 1000 > Date.now() - 18e5 && (m.sec > 5 * 3600 ? h >= 4 && h <= 12 : h >= 6 && m.night < 0.12);
  };
  // (the wind in the back first: rankOf in stats/wind.js)
  const best = (list) => list.filter(fair).sort((a, b) => b.rank - a.rank)[0] || list.slice().sort((a, b) => b.rank - a.rank)[0];
  const isWeekend = (at) => [0, 6].includes(new Date(at * 1000).getDay());
  function offer() {
    offers = proposals(marks, (m) => fair(m) && (!weekend || isWeekend(m.at))).map((m) => ({ at: m.at, r: rideIn(route, sky, m.at, rider(), pieces) }));
  }

  async function load() {
    const n = ++asked;
    if (!open) return folded();
    said('Prévisions météo en route…');
    try {
      const got = await forecast(route);
      if (n !== asked || !box.isConnected) return;
      sky = got;
      pieces = piecesOf(route);
      reckon();
      aside = null;
      turned = false;
      const days = byDay();
      if (!days.size) return said('Les prévisions ne vont pas assez loin pour ce parcours.');
      day = o.date && days.has(o.date) ? o.date : [...days.keys()][0];
      start = best(days.get(day)).at;
      // (the same road, just turned round: at the same hour)
      if (stay && marks.some((m) => m && m.at === stay)) (start = stay), (day = dayKey(stay));
      stay = 0;
      offer();
      compute();
      paint();
    } catch (e) {
      if (n !== asked || !box.isConnected) return;
      console.warn('weather', e);
      said(`Prévisions météo indisponibles : ${esc(String(e.message || e).slice(0, 140))}`, true);
    }
  }
  // The mean speed: the one chosen here, else 25 km/h, or less when the climbs do not allow it
  function pace() {
    kmh = 0;
    effort = 1;
    const able = (route.length / paceRoute(route, { ...rider(), pieces }).sec) * 3.6;
    const v = own || Math.max(8, Math.min(S.weatherKmh || 25, Math.round(able)));
    effort = effortFor(route, rider(), (route.length / v) * 3.6, pieces);
    kmh = v;
  }
  function faster(by) {
    own = Math.max(8, Math.min(45, kmh + by));
    S.weatherKmh = own;
    state.save();
    kmh = own;
    $('.wx-kmh b').textContent = own;
    halt();
    clearTimeout(later);
    later = setTimeout(() => {
      if (!box.isConnected || !sky) return;
      reckon();
      if (aside) aside.marks = null;
      if (!byDay().has(day)) day = [...byDay().keys()][0];
      if (!marks.some((m) => m && m.at === start)) start = best(byDay().get(day)).at;
      offer();
      compute();
      paint();
    }, 350);
  }
  function folded() {
    dropMap();
    box.innerHTML = `<button class="btn wx-open" type="button">${icon('wind', 16)} Et dehors ? Météo et vent sur ce parcours</button>`;
    $('.wx-open').onclick = () => {
      open = true;
      load();
    };
  }
  // ---- the two ways of the road. All that is worked out for the one on show is in `doc`,
  // `route`, `pieces`, `sky`, `marks`, `kmh`, `effort`; the same for the other one waits in `aside`.
  const hold = () => ({ doc, route, pieces, sky, marks, kmh, effort }), put = (w) => ({ doc, route, pieces, sky, marks, kmh, effort } = w);
  // (does something with the other way in place of the one on show)
  function there(f) {
    const here = hold();
    put(aside);
    try {
      return f();
    } finally {
      aside = hold();
      put(here);
    }
  }
  function reckon() {
    pace();
    marks = departures(route, sky, rider(), pieces);
  }
  function behind() {
    if (!aside) {
      const d = { ...doc, points: doc.points.slice().reverse() }, r = new Route(d), L = route.length;
      aside = { doc: d, route: r, pieces: piecesOf(r), marks: null, kmh, effort, sky: Object.assign(Object.create(Sky.prototype), sky, { places: sky.places.map((p) => ({ ...p, s: L - p.s })).reverse(), points: sky.points.slice().reverse() }) };
      had.set(keyOf(placesOf(r)), { at: Date.now(), sky: aside.sky }); // (the same places: nothing to ask again)
    }
    if (!aside.marks) there(reckon);
  }
  function turn(at) {
    behind();
    const w = hold();
    put(aside);
    aside = w;
    turned = !turned;
    if (at || !marks.some((m) => m && m.at === start)) start = at || best(byDay().get(day) || [...byDay().values()][0]).at;
    day = dayKey(start);
    offer();
    compute();
    paint();
  }
  function compute() {
    ride = rideIn(route, sky, start, rider(), pieces);
    const quick = marks.find((m) => m && m.at === start);
    if (quick) quick.mark = ride.mark; // (the two never differ on the screen)
    spot = null;
    head = 0;
  }
  // The other way at the same hour, and its best departure
  const across = () => there(() => {
    const m = marks.find((x) => x && x.at === start), q = m ? rideIn(route, sky, start, rider(), pieces) : null;
    if (m) m.mark = q.mark;
    const [top] = proposals(marks, (x) => fair(x) && (!weekend || isWeekend(x.at)), 1);
    return { q, top: top && { at: top.at, mark: rideIn(route, sky, top.at, rider(), pieces).mark } };
  });
  // (the first time, once the page is there: it takes a moment)
  function compare() {
    const n = asked, r = ride;
    setTimeout(() => {
      if (n !== asked || ride !== r || !box.isConnected || !$('.wx-ways')) return;
      behind();
      $('.wx-ways').innerHTML = ways(across());
      hookWays();
    }, 40);
  }

  // ---- the words
  function verdict() {
    const r = ride, long = stretches(r.rows).filter((q) => q.name === 'face').sort((a, b) => b.to - b.from - (a.to - a.from)).slice(0, 2).sort((a, b) => a.from - b.from), pc = (v) => Math.round(v * 100);
    const face = pc(r.part.face), lots = face >= 45 ? 'Beaucoup de vent de face' : face >= 25 ? 'Du vent de face par moments' : face >= 8 ? 'Peu de vent de face' : 'Presque pas de vent de face';
    const wind = r.blow < 7 ? 'Presque pas de vent.' : `${lots} : ${face} % du temps${long.length && face >= 8 ? `, surtout du ${long.map((q) => `${place(q.from)} au ${place(q.to)}`).join(' et du ')}` : ''}.`;
    const rain = r.mm < 0.15 && r.prob < 30 ? 'Temps sec.' : r.mm < 0.15 ? `Une averse est possible (${Math.round(r.prob)} % vers le ${place(r.probAt)}).` : `Pluie pendant environ ${fmtDuration(Math.max(300, r.wet))} (${fmtNum(r.mm, 1)} mm).`;
    const fog = r.foggy > 300 ? ` Brouillard pendant environ ${fmtDuration(r.foggy)}, ${metres(r.far)} de visibilité au pire vers le ${place(r.farAt)}.` : r.far < 4000 ? ` Un peu de brume vers le ${place(r.farAt)}.` : '';
    return `${wind} ${rain}${fog}${r.ice > 300 ? ' <b>Attention au verglas.</b>' : ''}`;
  }
  // The two ways side by side. two: { q: the other one at the same hour, top: its best departure }, or null: on its way
  function ways(two) {
    const won = (r) => ((d) => (Math.abs(d) < 60 ? 'le vent ne change presque rien' : `le vent fait ${d > 0 ? 'gagner' : 'perdre'} ${fmtDuration(Math.abs(d))}`))(r.calm - r.sec), to = headed(route), from = aside && headed(aside.route);
    const side = (back) => {
      const mine = back === turned, r = mine ? ride : two && two.q, way = mine ? to : from;
      return `<button type="button" class="wx-way${mine ? ' on' : ''}" aria-pressed="${mine}"${mine ? '' : ' data-turn'}>${icon(back ? 'swap' : 'route', 20)}<span><b>${back ? 'Dans l’autre sens' : 'Sens du parcours'}</b><small>${[way, r ? won(r) : two ? 'pas de prévision à cette heure' : 'calcul en cours…'].filter(Boolean).join(' · ')}</small></span><b class="wx-cell l${r ? level(r.mark) : 0}" title="Note de toute la sortie à ${hm(start)}">${r ? r.mark : '…'}</b></button>`;
    };
    const top = two && two.top ? `<button type="button" class="wx-tip" data-best="${two.top.at}">${icon('swap', 14)} Meilleur départ ${turned ? 'dans le sens du parcours' : 'dans l’autre sens'} : <b>${dayName(dayKey(two.top.at))} à ${hm(two.top.at)}</b> <b class="wx-cell l${level(two.top.mark)}">${two.top.mark}</b></button>` : '';
    return `<div class="wx-two">${side(false)}${side(true)}</div>${top ? `<div class="wx-tips">${top}</div>` : ''}
      ${turned ? `<div class="wx-back"><span><b>Tout ce qui suit est dans l’autre sens.</b> Votre parcours n’a pas changé. <small>${CARE}</small></span><button type="button" class="btn sm" data-gpx>${icon('download', 14)} Fichier GPX</button><button type="button" class="btn sm primary" data-keepway>${icon('check', 14)} ${o.use ? 'Prendre ce sens' : 'Ajouter à mes parcours'}</button></div>` : ''}`;
  }
  function hookWays() {
    const on = (q, f) => $(q) && ($(q).onclick = f);
    on('[data-turn]', () => turn());
    on('[data-best]', (e) => turn(+e.currentTarget.dataset.best));
    on('[data-gpx]', () => saveReverseGpx(aside.doc));
    on('[data-keepway]', async (e) => {
      e.currentTarget.disabled = true;
      try {
        const got = await keepReverse(aside.doc, aside.route);
        toast(got.had ? `Ce sens existe déjà dans vos parcours : « ${got.name} »` : `« ${got.name} » ajouté à vos parcours`, 'ok', 6000);
        if (!o.use || !box.isConnected) return;
        stay = start;
        await o.use(got);
      } catch (err) {
        toast(err.message || String(err), 'error');
        if ($('[data-keepway]')) $('[data-keepway]').disabled = false;
      }
    });
  }
  const ring = (m, name) => `<div class="wx-ring l${level(m)}" style="--p:${m}"><b>${m}</b><small>${name}</small></div>`;
  // the departures proposed: when, how much the wind pushes, and how it turns on the way
  function offered() {
    const pc = (v) => Math.round(v * 100), strip = (r) => {
      const L = along(r, 40), c = (q) => (Math.hypot(q.push, q.across) < 5 ? CALM : q.push > Math.abs(q.across) * 0.58 ? BACK : -q.push > Math.abs(q.across) * 0.58 ? FACE : SIDE);
      return `<span class="wx-strip" aria-hidden="true">${L.map((q) => `<i style="background:${c(q)}"></i>`).join('')}</span>`;
    };
    const card = ({ at, r }, i) => {
      const key = dayKey(at), far = Math.round((dayDate(key) - Date.now()) / 864e5), won = r.calm - r.sec, kmh = Math.round(Math.abs(r.push));
      const rest = [r.mm < 0.15 ? 'sec' : `${fmtNum(r.mm, 1)} mm de pluie`, `${Math.round(r.low)} à ${Math.round(r.high)} °C`, r.night > 0.02 ? `${fmtDuration(Math.max(300, r.night * r.sec))} de nuit` : 'de jour', r.foggy > 300 ? `brouillard ${fmtDuration(r.foggy)}` : '', r.gust >= 55 ? `rafales ${Math.round(r.gust)} km/h` : '', r.ice > 300 ? 'verglas possible' : ''].filter(Boolean).join(' · ');
      return `<button type="button" class="wx-offer${at === start ? ' on' : ''}" data-at="${at}"><span class="wx-when">${i === 0 ? icon('star', 14) : ''}<b>${dayName(key)} à ${hm(at)}</b><b class="wx-cell l${level(r.mark)}" title="Note de toute la sortie">${r.mark}</b></span>
        <span class="wx-push" style="--k:${r.push > 1 ? '#6ee7b7' : r.push < -1 ? '#fca5a5' : '#cbd5e1'}">Dans le dos <b>${pc(r.part.back)} %</b> du temps, de face ${pc(r.part.face)} %</span>${strip(r)}
        <small>${kmh < 1 ? 'Le vent ne change presque rien' : `Le vent vous ${r.push > 0 ? 'pousse' : 'freine'} de ${kmh} km/h en moyenne`}${Math.abs(won) >= 60 ? ` : ${fmtDuration(Math.abs(won))} ${won > 0 ? 'gagnées' : 'perdues'}` : ''}</small><small>${rest}</small><small>Arrivée vers ${hm(r.end)}${far > 3 ? ` · dans ${far} jours, à confirmer` : ''}</small></button>`;
    };
    const none = !offers.some((q) => q.r.part.back >= 0.4 && q.r.push > 3);
    return `<div class="wx-offers-head"><b>Départs proposés</b><small>le vent dans le dos d’abord, puis la pluie, le froid et la nuit</small><span class="wx-which"><button type="button" class="chip${weekend ? '' : ' on'}" data-we="">Tous les jours</button><button type="button" class="chip${weekend ? ' on' : ''}" data-we="1">Week-ends</button></span></div>
      ${offers.length ? `${none ? `<div class="wx-none">${route.closed ? 'Sur une boucle, le vent ne peut pas pousser tout le long : ces départs le gardent plutôt pour le retour.' : 'Aucun départ avec un vrai vent dans le dos dans ces prévisions : voici les moins mauvais.'}</div>` : ''}<div class="wx-offers">${offers.map(card).join('')}</div>` : '<div class="wx-none">Aucun départ possible sur ces jours-là dans les prévisions.</div>'}`;
  }
  function hours() {
    const list = byDay().get(day) || [], first = sky.places[0], wide = new Map(list.map((m) => [m.at, m]));
    let html = '';
    for (const at of sky.hours.filter((h) => dayKey(h) === day && h <= sky.to)) {
      const m = wide.get(at), q = sky.at(first.s, at), past = at * 1000 < Date.now() - 36e5, kind = skyKind(q.code, q.cloud), see = sight(q, ride.rows[0].alt).far;
      html += `<button type="button" class="wx-h${at === start ? ' on' : ''}${past ? ' past' : ''}" data-at="${at}"${m ? '' : ' disabled'} title="Départ à ${hm(at)}${m ? ` : ${m.mark} sur 100` : ''}. ${SKY_NAMES[kind]}, vent ${comesFrom(q)}, ${Math.round(q.wind)} km/h, rafales ${Math.round(q.gust || 0)} km/h. Visibilité ${seenName(see)}${see == null ? '' : ` : ${metres(see)}`}">
        <span class="wx-hh">${new Date(at * 1000).getHours()} h</span>${icon(`w-${kind}`, 20)}<span>${q.temp == null ? '–' : Math.round(q.temp)}°</span>
        <span class="wx-rain"><i style="height:${Math.min(100, Math.round(q.rain * 40))}%"></i><em>${q.rain >= 0.1 ? `${fmtNum(q.rain, 1)}` : (q.prob || 0) >= 20 ? `${Math.round(q.prob)}%` : ''}</em></span>
        ${arrow(goesTo(q), '#cbd5e1', 18)}<span>${Math.round(q.wind)}</span><span class="wx-far" style="--k:${SEEN(see)}">${metres(see)}</span><b class="wx-cell l${m ? level(m.mark) : 0}">${m ? m.mark : '–'}</b></button>`;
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
      tile('Visibilité', r.far === Infinity ? 'Non annoncée' : r.foggy > 300 ? `${metres(r.far)} au pire` : `au moins ${metres(r.far)}`, r.far === Infinity ? '' : r.foggy > 300 ? `brouillard pendant ${fmtDuration(r.foggy)}, au plus épais au ${place(r.farAt)}` : seenName(r.far)),
      tile('Nuages bas', r.base === Infinity ? 'Aucun' : `dès ${fmtNum(Math.round(r.base / 50) * 50, 0)} m d’altitude`, r.base === Infinity ? 'le ciel est dégagé près du sol' : r.hidden > 300 ? `la route est dedans pendant ${fmtDuration(r.hidden)}` : 'au plus bas ; hauteur estimée, la route reste dessous'),
      tile('Lumière', r.night < 0.02 ? 'De jour' : `${pc(r.night)} de nuit`, r.night < 0.02 ? 'du départ à l’arrivée' : 'prévoyez l’éclairage'),
    ].join('');
  }
  function meanWind() {
    let east = 0, north = 0;
    for (const q of ride.rows) (east += q.o.east * q.sec), (north += q.o.north * q.sec);
    return { east, north };
  }
  function table() {
    const L = route.length, step = L > 150000 ? 10000 : L > 60000 ? 5000 : L > 20000 ? 2000 : 1000, out = [];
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
    const scroll = $('.wx-hours') ? $('.wx-hours').scrollLeft : null, tabs = $('.wx-days') ? $('.wx-days').scrollLeft : 0, was = all, opened = $('.wx-more') ? $('.wx-more').open : false;
    dropMap();
    box.innerHTML = `
      <h4>${icon('wind', 16)} Météo et vent <small>${o.inside ? 'si vous rouliez ce parcours dehors' : 'au moment où vous passez à chaque endroit'}</small></h4>
      ${late ? `<div class="notice">${icon('info', 18)}<span>${o.date < [...days.keys()][0] ? `Le ${dayName(o.date, true)} est passé. Voici les prochains jours.` : `Le ${dayName(o.date, true)} est trop loin pour une prévision : revenez à partir du ${new Date(dayDate(o.date) - 14 * 864e5).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}. En attendant, voici les prochains jours.`}</span></div>` : ''}
      <div class="wx-ways">${ways(aside && aside.marks ? across() : null)}</div>
      ${offered()}
      <div class="wx-days">${[...days].map(([key, list]) => { const b = best(list); return `<button type="button" data-day="${key}" class="${key === day ? 'on' : ''}${key === o.date ? ' plan' : ''}"><span>${dayName(key)}</span><b class="wx-cell l${level(b.mark)}">${b.mark}</b></button>`; }).join('')}</div>
      <div class="wx-head">${ring(r.mark, 'sortie')}${ring(r.windMark, 'vent')}
        <div class="wx-say"><b>${markName(r.mark)}</b><span>${verdict()}</span>
        <small>Départ ${dayName(day, true)} à ${hm(start)}, arrivée vers ${hm(r.end)}${r.stops ? `, avec ${r.stops} arrêt${r.stops > 1 ? 's' : ''} de 10 min` : ''}.${far > 4 ? ' À cette distance, la prévision peut encore beaucoup changer.' : ''}</small></div></div>
      <div class="wx-tips">${top.at !== start ? `<button type="button" class="wx-tip" data-at="${top.at}">${icon('clock', 14)} Meilleur vent ce jour-là : <b>${hm(top.at)}</b> <b class="wx-cell l${level(top.mark)}">${top.mark}</b></button>` : `<span class="wx-tip ok">${icon('check', 14)} C’est le départ au meilleur vent de la journée</span>`}
      </div>
      <div class="wx-legend"><span>À quelle heure partir ? En haut, le ciel à cette heure-là. En bas, la note de <b>toute la sortie</b>, du départ à l’arrivée, si vous partez à cette heure.</span></div>
      <div class="wx-hours">${hours()}</div>
      <div class="wx-legend"><span>Départ à <b>${hm(start)}</b> : la météo que vous aurez, du départ à l’arrivée. Lecture pour la voir défiler.</span></div>
      <div class="wx-live"><button type="button" class="wx-play" title="Voir défiler la sortie">${icon('play', 20)}</button>
        <div class="wx-lv"><b class="wx-lt"></b><small class="wx-lk"></small></div>
        <div class="wx-lv wx-lw"><span class="wx-la">${arrow(0, 'currentColor', 26)}</span><span><b></b><small></small></span></div>
        <div class="wx-lv"><b class="wx-ls"></b><small class="wx-lr"></small></div>
        <div class="wx-lv"><b class="wx-lf"></b><small class="wx-lc"></small></div>
        <div class="wx-lv wx-lm"><b class="wx-cell"></b><small>note ici</small></div>
        <div class="wx-kmh" title="Votre vitesse moyenne, vent compris et sans compter les arrêts"><button type="button" data-v="-1" aria-label="Moins vite">−</button><span><b>${kmh}</b> km/h<small>de moyenne</small></span><button type="button" data-v="1" aria-label="Plus vite">+</button></div>
        <button type="button" class="chip wx-fast${twice ? ' on' : ''}" title="Défilement deux fois plus rapide">×2</button>
        <input type="range" class="wx-seek" min="0" max="1000" value="0" aria-label="Moment de la sortie"></div>
      <div class="wx-map"><canvas id="wxMap"></canvas><div class="wx-key"><span style="--k:${FACE}">de face</span><span style="--k:${SIDE}">de côté</span><span style="--k:${BACK}">dans le dos</span><span style="--k:${CALM}">presque nul</span><small>pâle : vent léger</small></div><div class="wx-zoom"><button type="button" class="ctrl sm" data-z="0.7" title="Plus près">+</button><button type="button" class="ctrl sm" data-z="-0.7" title="Plus loin">−</button></div></div>
      <canvas id="wxTime" class="wx-prof wx-time"></canvas>
      <div class="wx-legend"><span>Visibilité et nuages, aux mêmes heures. Hauteur des nuages bas estimée.</span></div>
      <canvas id="wxSee" class="wx-prof wx-see"></canvas>
      <canvas id="wxProf" class="wx-prof"></canvas>
      <div class="wx-tiles">${tiles()}</div>
      <div class="small">${icon('check', 14)} À emporter : ${clothes(r).join(', ')}.</div>
      <details class="wx-more"${opened ? ' open' : ''}><summary>Le détail au fil des kilomètres</summary>${table()}</details>
      <details class="wx-all"${was ? ' open' : ''}><summary>Toutes les notes, jour par jour et heure par heure</summary>${was ? grid() : ''}</details>
      <div class="muted small">Prévisions <a href="#" data-meteo>Open-Meteo.com</a> (CC BY 4.0), en ${sky.places.length} points du parcours arrondis au kilomètre. Notes et temps calculés par CycloSim pour la vitesse moyenne choisie. Au-delà de trois jours, à prendre avec prudence.</div>`;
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
    box.querySelectorAll('[data-we]').forEach((b) => (b.onclick = () => {
      weekend = !!b.dataset.we;
      offer();
      paint();
    }));
    hookWays();
    if (!aside || !aside.marks) compare();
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
    hookLive();
    drawMap();
    drawRoad();
    drawTime();
    drawSee();
    new ResizeObserver(() => box.isConnected && ride === r && (drawRoad(), drawTime(), drawSee())).observe($('#wxProf'));
  }

  // ---- the map: the road in the colour of the wind, and the wind itself on it
  function drawMap() {
    const cv = $('#wxMap'), R = route, step = Math.max(1, Math.round(R.length / 1500 / ride.rows[0].len)), a = {}, line = [];
    for (let i = 0; i < ride.rows.length; i += step) {
      R.sample(ride.rows[i].s, a);
      line.push({ p: world(...R.latLon(a.x, a.z)), r: ride.rows[i], i });
    }
    R.sample(R.length, a);
    line.push({ p: world(...R.latLon(a.x, a.z)), r: ride.rows[ride.rows.length - 1], i: ride.rows.length - 1 });
    // While the ride plays, each arrow shows the wind of that very moment at its place, and turns
    // with the hours; at rest, the wind there will be when one passes
    const veer = new Map(), breeze = (q, i) => {
      const going = head > 0 || running, o = going ? sky.at(q.s, ride.start + head) : q.o, was = veer.get(i), e = was ? was[0] + (o.east - was[0]) * 0.22 : o.east, n = was ? was[1] + (o.north - was[1]) * 0.22 : o.north;
      const rested = Math.hypot(o.east - e, o.north - n) < 0.15, v = { ...o, east: rested ? o.east : e, north: rested ? o.north : n };
      v.wind = Math.hypot(v.east, v.north);
      veer.set(i, [v.east, v.north]);
      return { still: rested, q: { o: v, w: toRider(v, q.east, q.north) } };
    };
    const over = (x, m) => {
      let calm = true;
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
        const b = breeze(q, line[i].i);
        calm = calm && b.still;
        wind(x, px, py, b.q);
        if (b.q.o.rain >= 0.1) drop(x, px + 20, py - 16);
      });
      if (!calm) m.draw(); // (until they have finished turning)
      if (head > 0 || running) {
        const words = `Le vent partout à ${hm(ride.start + head)}`;
        x.font = '700 12.5px "Segoe UI", sans-serif';
        x.fillStyle = 'rgba(10,14,26,.88)';
        x.beginPath();
        x.roundRect(10, 10, x.measureText(words).width + 20, 26, 8);
        x.fill();
        x.fillStyle = '#fff';
        x.fillText(words, 20, 27.5);
      }
      const mark = (q, c, text, size = 6.5) => {
        x.fillStyle = c;
        x.strokeStyle = '#fff';
        x.lineWidth = 2;
        x.beginPath();
        x.arc(q[0], q[1], size, 0, 7);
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
      mark(at[0], '#22c55e', route.closed ? '' : hm(start));
      if (spot != null) {
        // (between two points of the road too: it glides)
        const q = ride.rows[spot], t = moment(), b = {};
        R.sample(q.s + q.len * Math.max(0, Math.min(1, (ride.start + t - q.at) / q.sec)), b);
        const w = world(...R.latLon(b.x, b.z));
        mark([m.x(w[0]), m.y(w[1])], '#ff6a2b', `${place(q.s)} · ${hm(ride.start + t)}`, 9);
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
  const tip = (q) => `<b>${fmtNum(q.s / 1000, 1)} km</b> · ${hm(q.at)}${q.dark ? ', nuit' : ''}<br>Vent <b style="color:${colourOf(q.w)}">${WIND_NAMES[q.w.name]}</b>, ${Math.round(q.o.wind)} km/h ${comesFrom(q.o)}, rafales ${Math.round(q.o.gust || 0)}<br>${q.o.rain >= 0.1 ? `Pluie ${fmtNum(q.o.rain, 1)} mm/h` : 'Sec'}, ${Math.round(q.o.temp)} °C · note ${Math.round(q.mark)}<br>Visibilité <b style="color:${SEEN(q.see.far)}">${metres(q.see.far)}</b>, ${q.see.inside ? 'dans les nuages' : seenName(q.see.far)}`;
  function drawRoad() {
    const cv = $('#wxProf');
    if (!cv || !cv.clientWidth) return;
    const { w: W, h: H, dpr } = fitCanvas(cv), x = cv.getContext('2d'), rows = ride.rows, L = route.length, foot = 20 * dpr, mid = (H - foot) * 0.54, X = (s) => (s / L) * W;
    const cursor = () => {
      if (spot == null) return;
      x.fillStyle = '#ff6a2b';
      x.fillRect(X(rows[spot].s) - dpr, 0, 2 * dpr, H - foot);
    };
    if (same(cv, x)) return cursor();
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
    keep(cv);
    cursor();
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
  // ---- from the departure to the arrival: the mark at each moment, the wind as it comes to the
  // rider (an arrow that goes up pushes), and the mark of each hour
  function drawTime() {
    const cv = $('#wxTime');
    if (!cv || !cv.clientWidth) return;
    const { w: W, h: H, dpr } = fitCanvas(cv), x = cv.getContext('2d'), r = ride, T = r.end - r.start, P = along(r), left = 62 * dpr, right = 12 * dpr, top = 12 * dpr, foot = 78 * dpr, base = H - foot;
    const X = (t) => left + (t / T) * (W - left - right), Y = (m) => base - (m / 100) * (base - top), C = { 5: '#34d399', 4: '#a3e635', 3: '#facc15', 2: '#fb923c', 1: '#f87171' }, font = (px, b = 600) => (x.font = `${b} ${px * dpr}px "Segoe UI", sans-serif`);
    const cursor = () => {
      if (spot == null) return;
      x.fillStyle = '#ff6a2b';
      x.fillRect(X(moment()) - dpr, 0, 2 * dpr, base);
    };
    if (same(cv, x)) return cursor();
    x.clearRect(0, 0, W, H);
    x.fillStyle = '#0e1526';
    x.fillRect(0, 0, W, H);
    r.rows.forEach((q, i) => {
      const a = Math.round(X(q.at - r.start)), next = r.rows[i + 1], wide = Math.round(X((next ? next.at : r.end) - r.start)) - a; // (the stops belong to what is before)
      if (q.dark) (x.fillStyle = 'rgba(99,102,241,.16)'), x.fillRect(a, 0, wide, base);
      if (q.o.rain >= 0.1) (x.fillStyle = 'rgba(96,165,250,.6)'), x.fillRect(a, 0, wide, Math.min(26, 4 + q.o.rain * 8) * dpr);
    });
    font(11);
    x.textAlign = 'end';
    x.textBaseline = 'middle';
    for (const m of [0, 25, 50, 75, 100]) {
      x.fillStyle = '#ffffff12';
      x.fillRect(left, Y(m), W - left - right, dpr);
      x.fillStyle = '#8f9bb8';
      if (m % 50 === 0) x.fillText(m, left - 7 * dpr, Y(m));
    }
    for (let i = 0; i < P.length - 1; i++) {
      x.fillStyle = C[level((P[i].mark + P[i + 1].mark) / 2)];
      x.globalAlpha = 0.22;
      const a = Math.round(X(P[i].t)), b = Math.round(X(P[i + 1].t)); // (whole points: no thin lines between)
      x.beginPath();
      x.moveTo(a, base);
      x.lineTo(a, Y(P[i].mark));
      x.lineTo(b, Y(P[i + 1].mark));
      x.lineTo(b, base);
      x.fill();
      x.globalAlpha = 1;
      x.strokeStyle = x.fillStyle;
      x.lineWidth = 3 * dpr;
      x.lineCap = 'round';
      x.beginPath();
      x.moveTo(X(P[i].t), Y(P[i].mark));
      x.lineTo(X(P[i + 1].t), Y(P[i + 1].mark));
      x.stroke();
    }
    // the mark of the whole ride
    x.strokeStyle = '#ffffffb0';
    x.lineWidth = 1.4 * dpr;
    x.setLineDash([6 * dpr, 5 * dpr]);
    x.beginPath();
    x.moveTo(left, Y(r.mark));
    x.lineTo(W - right, Y(r.mark));
    x.stroke();
    x.setLineDash([]);
    font(11.5, 700);
    const said = `toute la sortie : ${r.mark}`, long = x.measureText(said).width, low = r.mark > 22 ? Y(r.mark) + 14 * dpr : Y(r.mark) - 14 * dpr;
    x.textAlign = 'start';
    x.fillStyle = 'rgba(10,14,26,.82)';
    x.fillRect(left + 6 * dpr, low - 9 * dpr, long + 12 * dpr, 18 * dpr);
    x.fillStyle = '#fff';
    x.fillText(said, left + 12 * dpr, low);
    // hour by hour (a short ride: each quarter or half)
    const step = T > 3 * 3600 ? 3600 : T > 5400 ? 1800 : 900, n = Math.max(1, Math.round(T / step)), room = (W - left - right) / n / dpr;
    x.textAlign = 'center';
    for (let i = 0; i < n; i++) {
      const a = i * step, b = i === n - 1 ? T : (i + 1) * step, q = P.filter((p) => p.t >= a && p.t <= b), sum = (k) => q.reduce((s, p) => s + p[k], 0) / q.length, mid = (X(a) + X(b)) / 2, m = Math.round(sum('mark')), push = sum('push'), across = sum('across');
      if (i) (x.fillStyle = '#ffffff10'), x.fillRect(X(a), top, dpr, base - top);
      const strong = Math.hypot(push, across), c = strong < 5 ? CALM : push > strong * 0.5 ? BACK : -push > strong * 0.5 ? FACE : SIDE;
      x.save();
      x.translate(mid, base + 15 * dpr);
      x.rotate(Math.atan2(across, push)); // (across over 0: it comes from the left, and goes to the right)
      x.fillStyle = c;
      const l = (6 + Math.min(4, strong / 5)) * dpr;
      x.beginPath();
      x.moveTo(0, -l);
      x.lineTo(l * 0.72, 0);
      x.lineTo(l * 0.26, 0);
      x.lineTo(l * 0.26, l);
      x.lineTo(-l * 0.26, l);
      x.lineTo(-l * 0.26, 0);
      x.lineTo(-l * 0.72, 0);
      x.fill();
      x.restore();
      if (room < 26 && i % 2) continue;
      x.fillStyle = C[level(m)];
      x.beginPath();
      x.roundRect(mid - 15 * dpr, base + 29 * dpr, 30 * dpr, 18 * dpr, 5 * dpr);
      x.fill();
      x.fillStyle = '#0b1020';
      font(12, 700);
      x.fillText(m, mid, base + 38.5 * dpr);
      font(11);
      x.fillStyle = '#8f9bb8';
      if (room >= 46 || i % 2 === 0) x.fillText(hm(r.start + a), Math.max(X(a), left + 18 * dpr), base + 62 * dpr);
    }
    keep(cv);
    cursor();
    cv.onclick = (e) => seek((((e.clientX - cv.getBoundingClientRect().left) * dpr - left) / (W - left - right)) * T);
    cv.onpointermove = (e) => {
      const b = cv.getBoundingClientRect(), t = Math.max(0, Math.min(T, (((e.clientX - b.left) * dpr - left) / (W - left - right)) * T)), q = P[Math.round((t / T) * (P.length - 1))], row = r.rows[q.row];
      showHoverTip(cv, e, `<b>${hm(r.start + q.t)}</b> · ${place(row.s)} · note <b>${Math.round(q.mark)}</b><br>${tip(row).split('<br>').slice(1).join('<br>').replace(/ · note \d+/, '')}`);
      look(q.row);
    };
    cv.onpointerleave = () => {
      hideProfileHover();
      look(null);
    };
  }
  // The same hours: the clouds over the road (high, middle, and the low ones at their height), and
  // how far one sees
  function drawSee() {
    const cv = $('#wxSee');
    if (!cv || !cv.clientWidth) return;
    const { w: W, h: H, dpr } = fitCanvas(cv), x = cv.getContext('2d'), r = ride, rows = r.rows, T = r.end - r.start, left = 62 * dpr, right = 12 * dpr, X = (t) => left + (t / T) * (W - left - right);
    const band = 17 * dpr, g0 = 8 * dpr + 2 * band + 6 * dpr, ground = H - 112 * dpr, v0 = ground + 12 * dpr, v1 = H - 22 * dpr, font = (px, b = 600) => (x.font = `${b} ${px * dpr}px "Segoe UI", sans-serif`);
    const hi = Math.max(...rows.map((q) => q.alt)), feet = rows.filter((q) => q.o.base != null).map((q) => q.o.base), roof = Math.min(4000, Math.max(1000, hi + 500, (feet.length ? Math.max(...feet) : 0) + 350)), Y = (m) => ground - (Math.max(0, Math.min(roof, m)) / roof) * (ground - g0);
    // (100 m to 40 km: each step is ten times further)
    const V = (m) => v1 - (Math.log(Math.max(100, Math.min(40000, m)) / 100) / Math.log(400)) * (v1 - v0);
    const cursor = () => spot != null && ((x.fillStyle = '#ff6a2b'), x.fillRect(X(moment()) - dpr, 0, 2 * dpr, v1));
    if (same(cv, x)) return cursor();
    x.clearRect(0, 0, W, H);
    x.fillStyle = '#0e1526';
    x.fillRect(0, 0, W, H);
    const sky = x.createLinearGradient(0, 0, 0, ground);
    sky.addColorStop(0, '#16294d');
    sky.addColorStop(1, '#2b4a78');
    x.fillStyle = sky;
    x.fillRect(left, 0, W - left - right, ground);
    const n = Math.min(rows.length, Math.round((W - left - right) / (3 * dpr))), at = (i) => rows[Math.min(rows.length - 1, Math.floor(((i + 0.5) / n) * rows.length))];
    const each = (f) => { for (let i = 0; i < n; i++) { const q = at(i), a = Math.round(X(q.at - r.start)), b = Math.round(i === n - 1 ? W - right : X(at(i + 1).at - r.start)); f(q, a, b - a); } };
    each((q, a, w) => {
      if (q.dark) (x.fillStyle = 'rgba(6,10,28,.62)'), x.fillRect(a, 0, w, ground);
      for (const [k, y] of [['high', 6 * dpr], ['mid', 8 * dpr + band]]) if (q.o[k] != null) (x.fillStyle = `rgba(226,232,240,${((q.o[k] / 100) * 0.85).toFixed(2)})`), x.fillRect(a, y, w, band - 3 * dpr);
      if (q.o.base == null) return;
      const y = Y(q.o.base), top = Math.max(g0, y - 60 * dpr), c = x.createLinearGradient(0, y, 0, top), k = (q.o.low / 100) * 0.95;
      c.addColorStop(0, `rgba(203,213,225,${k.toFixed(2)})`);
      c.addColorStop(1, 'rgba(203,213,225,.06)');
      x.fillStyle = c;
      x.fillRect(a, top, w, y - top);
    });
    // the road under them
    x.beginPath();
    x.moveTo(left, ground);
    each((q, a, w) => (x.lineTo(a, Y(q.alt)), x.lineTo(a + w, Y(q.alt))));
    x.lineTo(W - right, ground);
    x.fillStyle = '#334155';
    x.fill();
    each((q, a, w) => q.see.inside && ((x.fillStyle = '#f87171'), x.fillRect(a, Y(q.alt) - 2 * dpr, w, 3 * dpr)));
    // how far one sees
    x.fillStyle = '#0a1020';
    x.fillRect(left, v0, W - left - right, v1 - v0);
    each((q, a, w) => {
      if (q.see.far == null) return;
      x.fillStyle = SEEN(q.see.far);
      x.globalAlpha = 0.35;
      x.fillRect(a, V(q.see.far), w, v1 - V(q.see.far));
      x.globalAlpha = 1;
      x.fillRect(a, V(q.see.far) - 1.5 * dpr, w, 3 * dpr);
    });
    font(10.5);
    x.textBaseline = 'middle';
    x.textAlign = 'end';
    x.fillStyle = '#a9b4cc';
    x.fillText('hauts', left - 7 * dpr, 6 * dpr + band / 2);
    x.fillText('moyens', left - 7 * dpr, 7 * dpr + band * 1.5);
    const mark = roof > 2200 ? 1000 : 500;
    for (let m = mark; m < roof - mark * 0.3; m += mark) (x.fillStyle = '#ffffff18'), x.fillRect(left, Y(m), W - left - right, dpr), (x.fillStyle = '#a9b4cc'), x.fillText(`${fmtNum(m, 0)} m`, left - 7 * dpr, Y(m));
    for (const m of [1000, 10000]) (x.fillStyle = '#ffffff20'), x.fillRect(left, V(m), W - left - right, dpr), (x.fillStyle = '#a9b4cc'), x.fillText(`${m / 1000} km`, left - 7 * dpr, V(m));
    x.textAlign = 'start';
    font(11, 700);
    x.fillStyle = '#e8ecf5';
    x.fillText('Nuages bas, à leur hauteur au-dessus de la route', left + 8 * dpr, g0 + 9 * dpr);
    if (rows.some((q) => q.see.far != null)) x.fillText('Visibilité', left + 8 * dpr, v1 - 10 * dpr);
    else x.fillText('Visibilité non annoncée pour ces jours', left + 10 * dpr, (v0 + v1) / 2);
    font(11);
    x.fillStyle = '#8f9bb8';
    x.textAlign = 'center';
    const step = (T > 3 * 3600 ? 3600 : T > 5400 ? 1800 : 900) * Math.max(1, Math.ceil(46 / (((W - left - right) / dpr / T) * (T > 3 * 3600 ? 3600 : T > 5400 ? 1800 : 900))));
    for (let t = 0; t <= T - step * 0.3; t += step) x.fillText(hm(r.start + t), Math.max(left + 18 * dpr, X(t)), H - 9 * dpr);
    keep(cv);
    cursor();
    cv.onclick = (e) => seek((((e.clientX - cv.getBoundingClientRect().left) * dpr - left) / (W - left - right)) * T);
    cv.onpointermove = (e) => {
      const b = cv.getBoundingClientRect(), t = r.start + (((e.clientX - b.left) * dpr - left) / (W - left - right)) * T;
      let i = 0;
      while (i < rows.length - 1 && rows[i + 1].at <= t) i++;
      const q = rows[i], o = q.o, pc = (v) => (v == null ? '–' : `${Math.round(v)} %`);
      showHoverTip(cv, e, `<b>${hm(q.at)}</b> · ${place(q.s)}, ${Math.round(q.alt)} m d’altitude<br>Visibilité <b style="color:${SEEN(q.see.far)}">${metres(q.see.far)}</b>, ${q.see.inside ? 'dans les nuages' : seenName(q.see.far)}<br>Nuages bas ${pc(o.low)}${o.base == null ? '' : `, dès ${fmtNum(Math.round(o.base / 50) * 50, 0)} m (estimé)`}, moyens ${pc(o.mid)}, hauts ${pc(o.high)}`);
      look(i);
    };
    cv.onpointerleave = () => {
      hideProfileHover();
      look(null);
    };
  }
  // (what does not move is drawn once: the ride plays without work for the processor)
  const same = (cv, x) => {
    const k = still[cv.id];
    if (!k || k.cv !== cv || k.ride !== ride || k.pic.width !== cv.width || k.pic.height !== cv.height) return false;
    x.drawImage(k.pic, 0, 0);
    return true;
  };
  function keep(cv) {
    const pic = document.createElement('canvas');
    pic.width = cv.width;
    pic.height = cv.height;
    pic.getContext('2d').drawImage(cv, 0, 0);
    still[cv.id] = { cv, ride, pic };
  }
  // where the ride is after t seconds: the last piece begun
  const rowAt = (t) => {
    const rows = ride.rows, at = ride.start + t;
    let a = 0, b = rows.length - 1;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      if (rows[m].at <= at) a = m;
      else b = m - 1;
    }
    return a;
  };
  const moment = () => (spot === rowAt(head) ? head : ride.rows[spot].at - ride.start); // (the line slides, also during a stop)
  function show(i) {
    spot = i;
    live();
    drawRoad();
    drawTime();
    drawSee();
    if (map) map.draw();
  }
  function look(i) {
    if (running) return;
    if (i == null && head > 0) i = rowAt(head); // (back to where it was stopped)
    if (i !== spot) show(i);
  }
  function seek(t) {
    head = Math.max(0, Math.min(ride.end - ride.start, t));
    show(rowAt(head));
  }

  // ---- the ride played from the departure: the conditions go by, on the map and on the charts
  function halt() {
    if (running) cancelAnimationFrame(running);
    running = 0;
    const b = $('.wx-play');
    if (b && ride) (b.innerHTML = icon(head >= ride.end - ride.start ? 'repeat' : 'play', 20)), (b.title = 'Voir défiler la sortie');
  }
  function play() {
    const T = ride.end - ride.start, r = ride;
    if (head >= T) head = 0;
    hideProfileHover();
    let last = performance.now();
    const step = (at) => {
      if (!box.isConnected || ride !== r) return void (running = 0);
      running = requestAnimationFrame(step);
      const gone = at - last;
      if (gone < 32) return; // (thirty pictures a second are enough)
      last = at;
      seek(head + ((Math.min(gone, 200) / 1000) * T) / (twice ? 20 : 40));
      if (head >= T) halt();
    };
    running = requestAnimationFrame(step);
    const b = $('.wx-play');
    b.innerHTML = icon('pause', 20);
    b.title = 'Pause';
  }
  // what one has at that moment
  function live() {
    if (!$('.wx-live')) return;
    const i = spot ?? rowAt(head), q = ride.rows[i], o = q.o, t = i === rowAt(head) ? head : q.at - ride.start, rest = t > q.at - ride.start + q.sec + 20 && i < ride.rows.length - 1, put = (s, v) => {
      const e = $(s);
      if (e.textContent !== v) e.textContent = v;
    }, kind = skyKind(o.code, o.cloud), sky_ = $('.wx-ls'), m = $('.wx-lm .wx-cell'), far = $('.wx-lf');
    put('.wx-lt', hm(ride.start + t));
    put('.wx-lk', `${fmtNum(q.s / 1000, 0)} km${rest ? ' · arrêt' : ` · à ${Math.round(q.v * 3.6)} km/h`}${q.dark ? ' · nuit' : ''}`);
    $('.wx-lw').style.color = colourOf(q.w);
    $('.wx-lw .wx-arrow').style.transform = `rotate(${Math.round((Math.atan2(q.w.across, -q.w.against) * 180) / Math.PI)}deg)`;
    put('.wx-lw b', WIND_NAMES[q.w.name]);
    put('.wx-lw small', `${Math.round(o.wind)} km/h, rafales ${Math.round(o.gust || 0)}`);
    if (sky_.dataset.k !== kind) (sky_.innerHTML = `${icon(`w-${kind}`, 18)} <span></span>`), (sky_.dataset.k = kind);
    put('.wx-ls span', o.temp == null ? '–' : `${Math.round(o.temp)} °C`);
    put('.wx-lr', o.rain >= 0.1 ? `pluie ${fmtNum(o.rain, 1)} mm/h` : 'sec');
    far.style.color = SEEN(q.see.far);
    put('.wx-lf', metres(q.see.far));
    put('.wx-lc', q.see.inside ? 'dans les nuages' : q.see.far == null ? 'visibilité ?' : q.see.far < 4000 ? seenName(q.see.far) : `visibilité ${seenName(q.see.far)}`);
    m.className = `wx-cell l${level(q.mark)}`;
    put('.wx-lm .wx-cell', String(Math.round(q.mark)));
    $('.wx-seek').value = Math.round((t / (ride.end - ride.start)) * 1000);
  }
  function hookLive() {
    $('.wx-play').onclick = () => (running ? halt() : play());
    box.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => faster(+b.dataset.v)));
    $('.wx-fast').onclick = (e) => {
      twice = !twice;
      e.target.classList.toggle('on', twice);
    };
    $('.wx-seek').oninput = (e) => seek((+e.target.value / 1000) * (ride.end - ride.start));
    live();
  }

  return {
    route(d, r) {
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
