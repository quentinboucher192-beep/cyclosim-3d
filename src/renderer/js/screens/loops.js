// « Générer une boucle »: a start, a distance, some climbing, a day and an hour -> three
// loops on real roads for a ride outside, with the wind; the one that pleases goes to the
// library. (« Inventer un parcours » is another thing: something to ride at home.)
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtDuration, fmtNum } from '../ui/format.js';
import { fillProfile, fitCanvas } from '../ui/charts.js';
import { SlippyMap, latLonOf, world } from '../gpxmap/slippy.js';
import { CDA_PRESETS } from '../ride/session.js';
import { CLIMBS, climbRange } from '../route/loopjudge.js';
import { LEAST, MOST, LoopMaker } from '../route/loops.js';
import { nameOf } from '../route/invent.js';
import { saveRouteFromPoints } from './routes.js';
import { openSetup } from './setup.js';

const COLORS = ['#ff6a2b', '#2563eb', '#16a34a'];
const two = (n) => String(n).padStart(2, '0'), dayKey = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const hm = (at) => ((d) => `${d.getHours()} h ${two(d.getMinutes())}`)(new Date(at * 1000));
const longDay = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' });
const pc = (v) => `${Math.round(v * 100)}\u00a0%`;

// The wind of a loop, in words
export function windNote(q) {
  const w = q.wind;
  if (!w) return 'Vent non pris en compte.';
  if (w.kmh < 7) return `Presque pas de vent (${fmtNum(w.kmh)} km/h).`;
  const side = (h) => (h.face >= h.back ? `${pc(h.face)} de face` : `${pc(h.back)} dans le dos`), calm = (h) => h.face < 0.15 && h.back < 0.15;
  return `Vent ${w.from}, ${fmtNum(w.kmh)} km/h. Aller : ${calm(w.go) ? 'surtout de côté' : side(w.go)}. Retour : ${calm(w.home) ? 'surtout de côté' : side(w.home)}.`;
}
// What a loop does not give of what was asked, or ''
export function missing(q, wish) {
  const [lo, , hi] = climbRange(wish), out = [];
  if (!q.judged.km) out.push(`${fmtNum(Math.abs(q.km - wish.km))} km de ${q.km > wish.km ? 'plus' : 'moins'} que demandé`);
  if (!q.judged.climb) out.push(q.up < lo ? `${fmtNum(lo - q.up)} m de montée en dessous de la demande` : `${fmtNum(q.up - hi)} m de montée au-dessus de la demande`);
  if (!q.judged.twice) out.push(`${pc(q.twice)} du trajet fait deux fois`);
  return out.join(', ');
}
// One sentence for the three together
export function verdict(list, wish) {
  const good = list.filter((q) => q.judged.ok).length, n = list.length, [lo, , hi] = climbRange(wish), ups = list.map((q) => q.up), span = (a, b, u) => (a === b ? `${a} ${u}` : `${a} à ${b} ${u}`);
  const head = good === n ? (n > 1 ? `${n} boucles qui répondent à votre demande.` : 'Une seule boucle répond à votre demande ici.') : '';
  if (good === n) return head;
  const nearest = `${n > 1 ? 'Les plus proches' : 'La plus proche'} : ${span(Math.min(...ups), Math.max(...ups), 'm')}.`, far = !good && list.every((q) => !q.judged.near && !q.judged.climb);
  if (far && list.every((q) => q.up < lo)) return `Impossible ici : aucune boucle de ${wish.km} km trouvée avec au moins ${fmtNum(lo)} m de montée. ${nearest}`;
  if (far && list.every((q) => q.up > hi)) return `Impossible ici : aucune boucle de ${wish.km} km trouvée avec ${fmtNum(hi)} m de montée au plus. ${nearest}`;
  if (!good) return `Aucune boucle ne répond tout à fait à votre demande ici. ${n > 1 ? `Voici les ${n} plus proches` : 'Voici la plus proche'}.`;
  return `${good} boucle${good > 1 ? 's répondent' : ' répond'} à votre demande. ${n - good > 1 ? `Les ${n - good} autres sont les plus proches` : 'L’autre est la plus proche'} de ce qui est possible ici.`;
}

// Whether they go against the wind first
export function windward(list) {
  const n = list.length, k = list.filter((q) => q.wind && q.wind.order > 0.15).length;
  if (k === n) return n > 1 ? 'Elles partent plutôt contre le vent, pour l’avoir dans le dos au retour.' : 'Elle part plutôt contre le vent, pour l’avoir dans le dos au retour.';
  if (!k) return 'Du côté du vent, les routes ne répondent pas à la demande : le retour se fera plutôt contre le vent.';
  return `${k > 1 ? 'Deux' : 'Une'} sur ${n > 2 ? 'trois' : 'deux'} ${k > 1 ? 'partent' : 'part'} plutôt contre le vent, pour l’avoir dans le dos au retour. Ailleurs, la distance et la montée conviennent mieux.`;
}

/** into: the folder of the library where they go; onKept(): the library has changed */
export async function openLoops({ into = null, onKept = () => {} } = {}) {
  const S = state.settings, memo = (S.loops = { km: 80, climb: 'rolling', metres: 1000, time: '09:00', best: false, place: null, ...S.loops }), tomorrow = dayKey(new Date(Date.now() + 864e5));
  const maker = new LoopMaker();
  let list = [], wish = null, sel = 0, busy = false, kept = 0, place = memo.place, open = true, said = null;
  const m = modal({ title: 'Générer une boucle', wide: true, onClose: () => {
    open = false;
    window.removeEventListener('resize', refit);
    maker.close();
    map.destroy();
    state.save();
    if (kept) onKept();
  }, content: `
    <div class="lp">
      <div class="lp-form">
        <p class="muted small">Pour rouler dehors, en France : trois boucles sur de vraies routes goudronnées, selon le vent du jour.</p>
        <label>Départ<input class="input" id="lpPlace" type="search" placeholder="Une ville, une adresse… ou un clic sur la carte" autocomplete="off"></label>
        <div class="gm-places" id="lpPlaces"></div>
        <button class="btn" type="button" id="lpAim">${icon('pin', 16)} Choisir un point sur la carte</button>
        <select class="input" id="lpMine" aria-label="Partir du départ d’un de mes parcours"><option value="">… ou le départ d’un de mes parcours</option></select>
        <label><span>Distance <b id="lpKmT"></b></span><input type="range" id="lpKm" min="${LEAST}" max="${MOST}" step="5"></label>
        <div><span class="lp-lab">Montée</span><div class="seg" id="lpClimb">${CLIMBS.map((c) => `<button type="button" data-v="${c.id}">${c.name}</button>`).join('')}<button type="button" data-v="metres">D+ choisi</button></div></div>
        <label class="lp-metres" id="lpMetresL"><span>D+ souhaité (m)</span><input class="input" type="number" id="lpMetres" min="0" max="8000" step="50"></label>
        <p class="muted small" id="lpClimbT"></p>
        <div class="lp-when"><label>Jour<input class="input" type="date" id="lpDay" min="${dayKey(new Date())}" value="${tomorrow}"></label><label id="lpTimeL">Heure de départ<input class="input" type="time" id="lpTime" step="900"></label></div>
        <div><span class="lp-lab">Départ et vent</span><div class="seg" id="lpBest"><button type="button" data-v="">À mon heure</button><button type="button" data-v="1">${icon('wind', 14)} Meilleur vent du jour</button></div></div>
        <p class="muted small" id="lpBestT">L’application essaie toutes les heures de la journée. Pour chaque boucle, elle garde celle où le vent gêne le moins à l’aller et pousse le plus au retour, en évitant la pluie et la nuit.</p>
        <div class="row gap wrap"><button class="btn primary" id="lpGo">${icon('repeat', 16)} <span>Générer trois boucles</span></button><button class="btn" id="lpMore" hidden>${icon('shuffle', 16)} D’autres propositions</button></div>
        <div class="lp-bar" id="lpBar" hidden><i></i></div>
        <div id="lpSay" class="lp-say" role="status"></div>
      </div>
      <div class="lp-right">
        <div class="iv-map lp-map"><canvas id="lpMap" tabindex="0" aria-label="Carte des boucles proposées"></canvas><div class="iv-zoom"><button class="icon-btn" data-z="1" title="Zoomer">+</button><button class="icon-btn" data-z="-1" title="Dézoomer">−</button></div><div class="lp-wind" id="lpWind" hidden></div><div class="lp-aim" id="lpAimBar" hidden><b id="lpAimT"></b><button class="btn" type="button" data-aim="0">Annuler</button><button class="btn primary" type="button" data-aim="1">Partir d’ici</button></div><span class="gm-credit">© IGN – Plan IGN, BD TOPO</span></div>
        <div class="lp-list" id="lpList" hidden></div>
      </div>
    </div>` });
  m.el.classList.add('lp-modal');
  const $ = (q) => m.body.querySelector(q);

  // ---- the map ----
  const canvas = $('#lpMap'), trace = (ctx, M, q) => {
    ctx.beginPath();
    q.uv.forEach(([u, v], i) => (i ? ctx.lineTo(M.x(u), M.y(v)) : ctx.moveTo(M.x(u), M.y(v))));
    ctx.stroke();
  };
  // (small arrows on the line: the way round)
  const arrows = (ctx, M, q) => {
    let far = 60, [px, py] = [M.x(q.uv[0][0]), M.y(q.uv[0][1])];
    ctx.fillStyle = '#fff';
    for (const [u, v] of q.uv) {
      const x = M.x(u), y = M.y(v), d = Math.hypot(x - px, y - py);
      if (d < 5) continue;
      if ((far -= d) < 0) {
        far = 110;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.atan2(y - py, x - px));
        ctx.beginPath();
        ctx.moveTo(5, 0);
        ctx.lineTo(-4, -4.5);
        ctx.lineTo(-4, 4.5);
        ctx.fill();
        ctx.restore();
      }
      (px = x), (py = y);
    }
  };
  const map = new SlippyMap(canvas, { over: (ctx, M) => {
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const i of [...list.keys()].filter((k) => k !== sel).concat(list[sel] ? sel : [])) {
      const on = i === sel;
      ctx.globalAlpha = on ? 1 : 0.75;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = on ? 10 : 6;
      trace(ctx, M, list[i]);
      ctx.strokeStyle = COLORS[i];
      ctx.lineWidth = on ? 6 : 3.5;
      trace(ctx, M, list[i]);
      if (on) arrows(ctx, M, list[i]);
    }
    ctx.globalAlpha = 1;
    if (!place) return;
    const [u, v] = world(place.lat, place.lon);
    ctx.beginPath();
    ctx.arc(M.x(u), M.y(v), 9, 0, 7);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  } });
  // ---- the start chosen on the map, which takes the whole window meanwhile ----
  let aim = null;
  const aiming = (on) => {
    aim = on ? { was: place, at: null } : null;
    m.el.classList.toggle('lp-aiming', on);
    $('#lpAimBar').hidden = !on;
    if (on) ($('#lpAimT').textContent = 'Cliquez sur la carte à l’endroit du départ.'), ($('[data-aim="1"]').disabled = true);
  };
  const fit = () => {
    const all = list.flatMap((q) => q.uv);
    if (all.length) map.fit(all.reduce((b, [u, v]) => [Math.min(b[0], u), Math.min(b[1], v), Math.max(b[2], u), Math.max(b[3], v)], [1, 1, 0, 0]), 34);
    else if (place) map.go(place.lat, place.lon, 11);
    else map.go(46.6, 2.5, 5.4);
  };
  const refit = () => list.length && fit();
  window.addEventListener('resize', refit);
  let drag = null;
  canvas.onpointerdown = (e) => {
    drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, far: 0 };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    // (a finger is never quite still)
    const still = drag.far <= 4;
    drag.far = Math.max(still ? 0 : 9, e.pointerType === 'mouse' ? Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) : Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) / 3);
    if (drag.far <= 4) return;
    Object.assign(drag, { x: e.clientX, y: e.clientY });
    map.pan(dx, dy);
  };
  canvas.onpointercancel = () => (drag = null);
  canvas.onpointerup = (e) => {
    const still = drag && drag.far <= 4;
    drag = null;
    if (!still) return;
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    // on a loop: that one; elsewhere: the start is there
    let near = -1, d2 = 100;
    list.forEach((q, i) => q.uv.forEach(([u, v]) => {
      const d = (map.x(u) - x) ** 2 + (map.y(v) - y) ** 2;
      if (d < d2 || (d === d2 && i === sel)) (d2 = d), (near = i);
    }));
    if (near >= 0 && !aim) return pick(near);
    if (busy) return;
    const [lat, lon] = latLonOf(...map.at(x, y));
    if (aim) {
      aim.at = place = { name: 'Point choisi sur la carte', lat, lon };
      $('#lpAimT').textContent = 'Départ ici ? Cliquez ailleurs pour le déplacer.';
      $('[data-aim="1"]').disabled = false;
      return map.draw();
    }
    spot({ name: 'Point choisi sur la carte', lat, lon });
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    map.zoom(-Math.sign(e.deltaY) * 0.5, e.clientX - r.left, e.clientY - r.top);
  };
  // (with the name of its town, when it is known)
  const spot = (p) => {
    from(p, false);
    void api.towns.at([[p.lat, p.lon]]).then(([c] = []) => {
      if (!open || place !== p || !c || !c[0]) return;
      p.name = `Point choisi sur la carte (${c[0]})`;
      if ($('#lpPlace').value === 'Point choisi sur la carte') $('#lpPlace').value = p.name;
    }).catch(() => {});
  };
  $('#lpAim').onclick = () => !busy && aiming(true);
  m.body.querySelectorAll('[data-aim]').forEach((b) => (b.onclick = () => {
    const { was, at } = aim;
    aiming(false);
    place = was;
    if (b.dataset.aim === '1' && at) spot(at);
    map.draw();
  }));
  m.body.querySelectorAll('[data-z]').forEach((b) => (b.onclick = () => map.zoom(+b.dataset.z)));

  // ---- what is asked for (only the words change: nothing is made again under a click) ----
  const climb = () => (memo.climb === 'metres' ? memo.metres : memo.climb);
  const say = (html, bad = false) => {
    $('#lpSay').innerHTML = html;
    $('#lpSay').classList.toggle('error', bad);
  };
  const words = () => {
    $('#lpKmT').textContent = `${memo.km} km`;
    const [lo, , hi] = climbRange({ km: memo.km, climb: climb() }), n = (v) => fmtNum(Math.round(v / 10) * 10);
    $('#lpClimbT').textContent = memo.climb === 'easy' ? `Jusqu’à ${n(hi)} m de montée pour ${memo.km} km.` : `De ${n(lo)} à ${n(hi)} m de montée pour ${memo.km} km.`;
    $('#lpMetresL').hidden = memo.climb !== 'metres';
    m.body.querySelectorAll('#lpClimb button').forEach((b) => {
      b.classList.toggle('on', b.dataset.v === memo.climb);
      b.setAttribute('aria-pressed', b.dataset.v === memo.climb);
    });
    $('#lpTimeL').hidden = memo.best;
    $('#lpBestT').hidden = !memo.best;
    $('#lpAim').disabled = busy;
    m.body.querySelectorAll('#lpBest button').forEach((b) => {
      b.classList.toggle('on', !!b.dataset.v === !!memo.best);
      b.setAttribute('aria-pressed', !!b.dataset.v === !!memo.best);
    });
    $('#lpGo').lastElementChild.textContent = busy ? 'Arrêter' : 'Générer trois boucles';
    $('#lpGo').classList.toggle('primary', !busy);
    $('#lpMore').hidden = busy || !list.length;
    $('#lpBar').hidden = !busy;
  };
  const from = (p, go = true) => {
    place = memo.place = p;
    $('#lpPlaces').innerHTML = '';
    $('#lpPlace').value = p.name;
    if (list.length) {
      list = [];
      draw();
    }
    words();
    if (go) map.go(p.lat, p.lon, 11);
    else map.draw();
  };
  $('#lpKm').value = memo.km;
  $('#lpMetres').value = memo.metres;
  $('#lpTime').value = memo.time;
  $('#lpKm').oninput = (e) => {
    memo.km = +e.target.value;
    words();
  };
  $('#lpMetres').oninput = (e) => {
    memo.metres = Math.max(0, Math.min(8000, Math.round(+e.target.value || 0)));
    words();
  };
  $('#lpTime').oninput = (e) => e.target.value && (memo.time = e.target.value);
  m.body.querySelectorAll('#lpClimb button').forEach((b) => (b.onclick = () => {
    memo.climb = b.dataset.v;
    words();
  }));
  m.body.querySelectorAll('#lpBest button').forEach((b) => (b.onclick = () => {
    memo.best = !!b.dataset.v;
    words();
  }));
  let typing = 0;
  $('#lpPlace').oninput = (e) => {
    clearTimeout(typing);
    const text = e.target.value.trim();
    $('#lpPlaces').innerHTML = '';
    if (text.length < 3) return;
    typing = setTimeout(async () => {
      const got = await api.roads.find(text).catch(() => null);
      if (!open || $('#lpPlace').value.trim() !== text) return;
      if (!got) return say('La recherche ne répond pas : vérifiez la connexion Internet, ou cliquez sur la carte.', true);
      if (!got.length) return say('Aucun lieu de ce nom en France. Vous pouvez aussi cliquer sur la carte.', true);
      say('');
      $('#lpPlaces').innerHTML = got.slice(0, 4).map((p, i) => `<button type="button" data-i="${i}">${icon('pin', 14)} ${esc(p.name)}</button>`).join('');
      $('#lpPlaces').onclick = (ev) => {
        const p = got[ev.target.closest('button')?.dataset.i];
        if (p) from({ name: p.name, lat: p.lat, lon: p.lon });
      };
    }, 450);
  };
  $('#lpMine').onchange = async (e) => {
    const id = e.target.value, doc = id && (await api.routes.get(id).catch(() => null));
    if (doc && open) from({ name: `Départ de « ${doc.name} »`, lat: doc.points[0][0], lon: doc.points[0][1] });
  };

  // ---- the loops ----
  function pictures(el, q, i) {
    const p = el.querySelector('.lp-prof'), { w, h } = fitCanvas(p), n = q.E.length, lo = Math.min(...q.E), hi = Math.max(...q.E, lo + 120);
    fillProfile(p.getContext('2d'), 0, n - 1, (k) => (k / (n - 1)) * w, (k) => 2 + (1 - (q.E[k] - lo + 8) / (hi - lo + 8)) * (h - 2), (k) => q.G[k], h);
    const c = el.querySelector('.lp-mini'), z = fitCanvas(c), ctx = c.getContext('2d'), b = q.uv.reduce((o, [u, v]) => [Math.min(o[0], u), Math.min(o[1], v), Math.max(o[2], u), Math.max(o[3], v)], [1, 1, 0, 0]), s = Math.min(z.w / (b[2] - b[0]), z.h / (b[3] - b[1])) * 0.84;
    ctx.strokeStyle = COLORS[i];
    ctx.lineWidth = 2.4 * z.dpr;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const at = ([u, v]) => [z.w / 2 + (u - (b[0] + b[2]) / 2) * s, z.h / 2 + (v - (b[1] + b[3]) / 2) * s];
    q.uv.forEach((o, k) => (k ? ctx.lineTo(...at(o)) : ctx.moveTo(...at(o))));
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(...at(q.uv[0]), 3.4 * z.dpr, 0, 7);
    ctx.fill();
  }
  const pick = (i) => {
    sel = i;
    m.body.querySelectorAll('.lp-one').forEach((el, k) => el.classList.toggle('on', k === i));
    map.draw();
  };
  function draw() {
    const box = $('#lpList');
    box.hidden = !list.length;
    box.innerHTML = list.map((q, i) => {
      const out = missing(q, wish);
      return `<div class="lp-one${i === sel ? ' on' : ''}" data-i="${i}" style="--c:${COLORS[i]}">
        <div class="iv-top"><i></i><b title="${esc(q.name)}">${esc(q.name)}</b></div>
        <div class="lp-pics"><canvas class="lp-mini" aria-hidden="true"></canvas><canvas class="lp-prof" aria-hidden="true"></canvas></div>
        <div class="lp-facts"><b>${fmtNum(q.km, 1)} km</b><b>${fmtNum(q.up)} m D+</b><b title="À votre allure d’endurance, d’après votre profil. Retour vers ${hm(q.end)}${q.stops ? `, ${q.stops} arrêt${q.stops > 1 ? 's' : ''} de 10 min compris` : ''}.">≈ ${fmtDuration(q.sec)}</b><span>max ${fmtNum(q.steep, 0)} %</span></div>
        ${q.start ? `<p class="lp-note lp-start">${icon('clock', 14)} <span>Meilleur départ : <b>${hm(q.start)}</b>, retour vers ${hm(q.end)}</span></p>` : ''}
        <p class="lp-note">${icon('wind', 14)} <span>${esc(windNote(q))}</span></p>
        ${out ? `<p class="lp-note warn">${icon('info', 14)} <span>${esc(out)}</span></p>` : ''}
        <div class="lp-act">${q.id ? `<span class="iv-kept">${icon('check', 14)} Dans vos parcours</span><button class="btn sm primary" type="button" data-open>Ouvrir</button>` : `<button class="btn sm primary" type="button" data-keep>${icon('plus', 14)} Ajouter à mes parcours</button>`}</div></div>`;
    }).join('');
    box.querySelectorAll('.lp-one').forEach((el, i) => {
      el.onclick = () => pick(i);
      const k = el.querySelector('[data-keep]'), go = el.querySelector('[data-open]');
      if (k) k.onclick = () => keep(list[i], k);
      if (go) go.onclick = () => {
        m.close();
        openSetup(list[i].id);
      };
      pictures(el, list[i], i);
    });
    const w = list[sel] && list[sel].wind, W = $('#lpWind');
    W.hidden = !w || w.kmh < 7;
    if (!W.hidden) W.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" style="transform:rotate(${Math.round((Math.atan2(w.east, w.north) * 180) / Math.PI)}deg)" aria-hidden="true"><path d="M12 2l6 9h-4v11h-4V11H6z" fill="currentColor"/></svg><span>Vent ${esc(w.from)}<br><b>${fmtNum(w.kmh)} km/h</b></span>`;
    map.draw();
  }
  async function keep(q, b) {
    b.disabled = true;
    try {
      const { doc } = await saveRouteFromPoints(q.name, q.pts, 'gpx', { folder: into });
      q.id = doc.id;
      kept++;
      if (open) draw();
    } catch (e) {
      b.disabled = false;
      toast(e.message, 'error', 6000);
    }
  }
  const shown = (got) => {
    const on = list[sel];
    list = got.map((q) => Object.assign(q, { name: q.name || `Boucle de ${Math.round(q.km)} km`, uv: q.uv || q.pts.filter((_, k) => k % 3 === 0 || k === q.pts.length - 1).map((p) => world(p[0], p[1])) }));
    sel = on && picked ? Math.max(0, list.indexOf(on)) : 0;
    draw();
    fit();
  };
  // Their names, by the towns they go through: one request for the three
  async function names(all) {
    const N = 14, pts = all.flatMap((q) => Array.from({ length: N }, (_, i) => q.pts[Math.round(((q.pts.length - 1) * i) / N)])), got = await api.towns.at(pts.map((p) => [p[0], p[1]])).catch(() => []);
    if (!open || !got.length) return;
    all.forEach((q, k) => {
      const t = got.slice(k * N, k * N + N).map((c, i) => [i, c ? c[0] : '', c ? c[1] : 0]).filter((c) => c[1]);
      if (q.id || !t.length) return;
      // (not the start, the same for the three)
      q.name = nameOf(q.km * 1000, [[0, '', 0], ...t.filter((c) => c[1] !== t[0][1]), [N, '', 0]]);
      const el = m.body.querySelector(`.lp-one[data-i="${list.indexOf(q)}"] .iv-top b`);
      if (el) el.textContent = el.title = q.name;
    });
  }
  let picked = false;
  $('#lpList').addEventListener('click', () => (picked = true));
  async function go(others) {
    if (busy) {
      busy = false;
      said = null;
      maker.stop();
      words();
      return say('Recherche arrêtée.');
    }
    if (!place) return say('Choisissez un départ : une ville, un de vos parcours, ou un clic sur la carte.', true);
    const day = $('#lpDay').value || tomorrow, when = (t) => new Date(`${day}T${t}`).getTime() / 1000, soon = Math.max(when('06:00'), Date.now() / 1000), best = memo.best ? [soon, when('20:00')] : null;
    if (best && best[0] > best[1] - 3600) return say('La journée est trop avancée : choisissez un autre jour.', true);
    const at = best ? Math.max(soon, when('10:00')) : when(memo.time || '09:00');
    if (!(at * 1000 > Date.now() - 36e5)) return say('Ce départ est déjà passé : choisissez une heure à venir.', true);
    const P = S.profile, mine = (said = {});
    const again = others && !!wish && wish.km === memo.km && wish.start[0] === place.lat && wish.start[1] === place.lon;
    wish = { start: [place.lat, place.lon], km: memo.km, climb: climb(), at, best };
    busy = true;
    picked = false;
    list = [];
    sel = 0;
    state.save();
    draw();
    words();
    map.go(place.lat, place.lon, Math.max(7, 13.2 - Math.log2(memo.km / 8)));
    const step = (p, t) => {
      if (said !== mine) return;
      $('#lpBar').firstElementChild.style.width = `${Math.round(p * 100)}%`;
      if ($('#lpSay').textContent !== t) say(esc(t));
    };
    try {
      const got = await maker.make(wish, { ftp: P.ftp || 200, kg: P.weightKg || 75, bikeKg: P.bikeKg, cda: (CDA_PRESETS[S.sim.position] || CDA_PRESETS.hoods).cda, crr: S.sim.crr, effort: 1 }, { again, step, found: (l) => said === mine && shown(l) });
      if (!got || said !== mine) return;
      busy = false;
      shown(got.list);
      const w = got.sky === 'ok' ? (got.wind.kmh < 8 ? 'Presque pas de vent ce jour-là : il n’a pas guidé la recherche.' : best ? `Le ${longDay(at * 1000)}, chaque boucle a sa meilleure heure de départ, écrite dans sa fiche. ${windward(got.list)}` : `Départ ${longDay(at * 1000)} à ${hm(at)}. ${windward(got.list)}`)
        : got.sky === 'late' && best ? 'Le vent n’est pas encore prévu pour ce jour (15 jours au plus) : la meilleure heure ne peut pas être choisie.' : got.sky === 'late' ? 'Le vent n’est pas encore prévu pour ce jour (15 jours au plus) : il n’a pas été pris en compte.' : `Prévision indisponible (${esc(got.why.replace(/\.$/, ''))}) : le vent n’a pas été pris en compte.`;
      say(`<p><b>${esc(verdict(got.list, wish))}</b></p><p>${w}</p>${got.closed ? '<p>Les routes de col fermées l’hiver ont été évitées.</p>' : ''}<p class="muted">Avant de partir, regardez le tracé : les travaux et l’état de la chaussée ne sont pas connus.</p>`);
      void names(got.list);
    } catch (e) {
      if (said !== mine) return;
      say(esc(String(e.message || e)), true);
    } finally {
      if (said === mine) {
        busy = false;
        if (open) words();
      }
    }
  }
  $('#lpGo').onclick = () => go(false);
  $('#lpMore').onclick = () => go(true);

  if (place) $('#lpPlace').value = place.name;
  words();
  fit();
  const mine = (await api.routes.list()).filter((r) => r.source !== 'demo').sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  if (!open) return;
  $('#lpMine').insertAdjacentHTML('beforeend', mine.slice(0, 300).map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join(''));
  $('#lpMine').hidden = !mine.length;
  if (!place) {
    // where the last route that was added begins, if there is one
    const last = mine.find((r) => r.source === 'gpx'), doc = last && (await api.routes.get(last.id).catch(() => null));
    if (doc && !place && open) from({ name: `Départ de « ${doc.name} »`, lat: doc.points[0][0], lon: doc.points[0][1] });
  }
}
