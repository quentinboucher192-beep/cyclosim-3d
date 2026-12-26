// « Inventer un parcours »: loops made up by the real roads (route/invent.js), shown
// together on a map; the ones that please go to the library.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum } from '../ui/format.js';
import { fillProfile, fitCanvas } from '../ui/charts.js';
import { SlippyMap, latLonOf, world } from '../gpxmap/slippy.js';
import { HILLS, SIDES, invent, nameOf } from '../route/invent.js';
import { townLine } from '../ride/townhud.js';
import { saveRouteFromPoints } from './routes.js';
import { openSetup } from './setup.js';

const COLORS = ['#ff6a2b', '#2563eb', '#16a34a', '#c026d3', '#ca8a04', '#0891b2'];
// places to be carried to: [name, lat, lon, how hilly it likes to be]
const SURPRISES = [
  ['Annecy', 45.8992, 6.1294, 'hilly'], ['Colmar', 48.0777, 7.358, 'rolling'], ['Gérardmer', 48.0733, 6.8785, 'hilly'], ['Embrun', 44.564, 6.495, 'hilly'], ['Vaison-la-Romaine', 44.2414, 5.0736, 'rolling'], ['Carcassonne', 43.213, 2.351, 'rolling'],
  ['Rocamadour', 44.799, 1.618, 'rolling'], ['Sarlat-la-Canéda', 44.889, 1.216, 'rolling'], ['Saint-Malo', 48.6493, -2.007, 'flat'], ['Honfleur', 49.419, 0.233, 'rolling'], ['Étretat', 49.707, 0.205, 'rolling'], ['Crozon', 48.246, -4.489, 'rolling'],
  ['Biarritz', 43.48, -1.556, 'rolling'], ['Saint-Jean-Pied-de-Port', 43.163, -1.237, 'hilly'], ['Argelès-Gazost', 43.003, -0.098, 'hilly'], ['Foix', 42.965, 1.607, 'hilly'], ['Collioure', 42.525, 3.083, 'hilly'], ['Millau', 44.098, 3.078, 'hilly'],
  ['Florac', 44.324, 3.593, 'hilly'], ['Le Puy-en-Velay', 45.043, 3.885, 'rolling'], ['Murat', 45.11, 2.868, 'hilly'], ['Vézelay', 47.466, 3.748, 'rolling'], ['Beaune', 47.024, 4.839, 'rolling'], ['Arbois', 46.903, 5.774, 'rolling'],
  ['Saint-Claude', 46.387, 5.863, 'hilly'], ['Chamonix', 45.9237, 6.8694, 'hilly'], ['Bourg-Saint-Maurice', 45.618, 6.769, 'hilly'], ['Barcelonnette', 44.387, 6.653, 'hilly'], ['Castellane', 43.847, 6.513, 'hilly'], ['Menton', 43.776, 7.5, 'hilly'],
  ['Grasse', 43.658, 6.924, 'hilly'], ['Cassis', 43.214, 5.538, 'hilly'], ['Corte', 42.306, 9.15, 'hilly'], ['Chinon', 47.167, 0.243, 'flat'], ['Amboise', 47.413, 0.982, 'flat'], ['La Rochelle', 46.16, -1.151, 'flat'],
  ['Épernay', 49.043, 3.959, 'rolling'], ['Saverne', 48.741, 7.362, 'rolling'], ['Villard-de-Lans', 45.071, 5.551, 'hilly'], ['Die', 44.753, 5.37, 'hilly'], ['Gordes', 43.911, 5.2, 'rolling'], ['Monthermé', 49.885, 4.731, 'rolling'],
];

/** into: the folder of the library where they go; onKept(): the library has changed */
export async function openInvent({ into = null, onKept = () => {} } = {}) {
  const S = state.settings, memo = (S.invent = { km: 40, hills: 'rolling', side: '', place: null, ...S.invent });
  const m = modal({ title: 'Inventer un parcours', wide: true, onClose: () => { run++; map.destroy(); if (kept) onKept(); }, content: `
    <div class="iv">
      <div class="iv-form">
        <label class="iv-place">Départ<input class="input" id="ivPlace" type="search" placeholder="Une ville, une adresse… ou un clic sur la carte" autocomplete="off"></label>
        <div class="gm-places" id="ivPlaces"></div>
        <label><span>Distance <b id="ivKmT"></b></span><input type="range" id="ivKm" min="10" max="200" step="5"></label>
        <div class="row gap wrap"><div class="seg" id="ivHills">${HILLS.map((h) => `<button data-v="${h.id}">${h.name}</button>`).join('')}</div><select class="input" id="ivSide" aria-label="Direction">${SIDES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>
        <div class="row gap wrap"><button class="btn primary" id="ivGo">${icon('target', 16)} Inventer des boucles</button><button class="btn" id="ivLuck">${icon('shuffle', 16)} Surprenez-moi</button></div>
        <p class="muted small" id="ivSay" role="status">De vraies routes, en France. Rien n’est ajouté à vos parcours sans votre accord.</p>
        <div class="iv-list" id="ivList"></div>
      </div>
      <div class="iv-map"><canvas id="ivMap" tabindex="0" aria-label="Carte des parcours proposés"></canvas><div class="iv-zoom"><button class="icon-btn" data-z="1" title="Zoomer">+</button><button class="icon-btn" data-z="-1" title="Dézoomer">−</button></div><span class="gm-credit">© IGN – Plan IGN</span></div>
    </div>` });
  const $ = (q) => m.body.querySelector(q);
  let run = 0, list = [], sel = 0, busy = false, kept = 0, place = memo.place;

  // ---- the map ----
  const canvas = $('#ivMap'), trace = (ctx, M, q) => {
    ctx.beginPath();
    q.uv.forEach(([u, v], i) => (i ? ctx.lineTo(M.x(u), M.y(v)) : ctx.moveTo(M.x(u), M.y(v))));
    ctx.stroke();
  };
  const map = new SlippyMap(canvas, { over: (ctx, M) => {
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const i of [...list.keys()].filter((k) => k !== sel).concat(list[sel] ? sel : [])) {
      const on = i === sel;
      ctx.globalAlpha = on ? 1 : 0.5;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = on ? 9 : 5;
      trace(ctx, M, list[i]);
      ctx.strokeStyle = list[i].color;
      ctx.lineWidth = on ? 5 : 3;
      trace(ctx, M, list[i]);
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
  const fit = () => {
    const all = list.flatMap((q) => q.uv);
    if (all.length) map.fit(all.reduce((b, [u, v]) => [Math.min(b[0], u), Math.min(b[1], v), Math.max(b[2], u), Math.max(b[3], v)], [1, 1, 0, 0]), 40);
    else if (place) map.go(place.lat, place.lon, 11);
    else map.go(46.6, 2.5, 5.4);
  };
  let drag = null;
  canvas.onpointerdown = (e) => {
    drag = { x: e.clientX, y: e.clientY, far: 0 };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.far += Math.hypot(dx, dy);
    Object.assign(drag, { x: e.clientX, y: e.clientY });
    if (drag.far > 4) map.pan(dx, dy);
  };
  canvas.onpointercancel = () => (drag = null);
  canvas.onpointerup = (e) => {
    const still = drag && drag.far <= 4;
    drag = null;
    if (!still) return;
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    // on a loop: that one; elsewhere: the start is there
    let best = -1, d2 = 100;
    list.forEach((q, i) => q.uv.forEach(([u, v]) => {
      const d = (map.x(u) - x) ** 2 + (map.y(v) - y) ** 2;
      if (d < d2 || (d === d2 && i === sel)) (d2 = d), (best = i);
    }));
    if (best >= 0) return pick(best);
    const [lat, lon] = latLonOf(...map.at(x, y));
    from({ name: 'Point choisi sur la carte', lat, lon }, false);
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    map.zoom(-Math.sign(e.deltaY) * 0.5, e.clientX - r.left, e.clientY - r.top);
  };
  m.body.querySelectorAll('[data-z]').forEach((b) => (b.onclick = () => map.zoom(+b.dataset.z)));

  // ---- what is asked for ----
  const say = (t, bad = false) => {
    $('#ivSay').textContent = t;
    $('#ivSay').classList.toggle('error', bad);
  };
  const show = () => {
    $('#ivPlace').value = place ? place.name : '';
    $('#ivKm').value = memo.km;
    $('#ivKmT').textContent = `${memo.km} km`;
    $('#ivSide').value = memo.side;
    m.body.querySelectorAll('#ivHills button').forEach((b) => b.classList.toggle('on', b.dataset.v === memo.hills));
  };
  const from = (p, go = true) => {
    place = memo.place = p;
    $('#ivPlaces').innerHTML = '';
    show();
    if (go) map.go(p.lat, p.lon, 11);
    else map.draw();
  };
  $('#ivKm').oninput = (e) => {
    memo.km = +e.target.value;
    $('#ivKmT').textContent = `${memo.km} km`;
  };
  $('#ivSide').onchange = (e) => (memo.side = e.target.value);
  m.body.querySelectorAll('#ivHills button').forEach((b) => (b.onclick = () => {
    memo.hills = b.dataset.v;
    show();
  }));
  let typing = 0;
  $('#ivPlace').oninput = (e) => {
    clearTimeout(typing);
    const text = e.target.value.trim();
    $('#ivPlaces').innerHTML = '';
    if (text.length < 3) return;
    typing = setTimeout(async () => {
      const got = await api.roads.find(text).catch(() => null);
      if (!$('#ivPlace') || $('#ivPlace').value.trim() !== text) return;
      if (!got) return say('La recherche ne répond pas : vérifiez Internet, ou touchez la carte.', true);
      $('#ivPlaces').innerHTML = got.slice(0, 4).map((p, i) => `<button data-i="${i}">${icon('target', 14)} ${esc(p.name)}</button>`).join('');
      $('#ivPlaces').onclick = (ev) => {
        const p = got[ev.target.closest('button')?.dataset.i];
        if (p) from({ name: p.name, lat: p.lat, lon: p.lon });
      };
    }, 450);
  };

  // ---- the loops ----
  const small = (c, q) => {
    const { w, h } = fitCanvas(c), ctx = c.getContext('2d'), R = q.route, n = 160, E = [], G = [];
    for (let i = 0; i < n; i++) {
      const d = (R.length * i) / (n - 1), k = R.length / n / 2;
      E.push(R.elevationAt(d));
      G.push(R.meanGrade(Math.max(0, d - k), Math.min(R.length, d + k)));
    }
    const lo = Math.min(...E), hi = Math.max(...E, lo + 120);
    ctx.clearRect(0, 0, w, h);
    fillProfile(ctx, 0, n - 1, (i) => (i / (n - 1)) * w, (i) => 2 + (1 - (E[i] - lo + 8) / (hi - lo + 8)) * (h - 2), (i) => G[i], h);
  };
  const pick = (i) => {
    sel = i;
    m.body.querySelectorAll('.iv-one').forEach((el, k) => el.classList.toggle('on', k === i));
    map.draw();
  };
  const draw = () => {
    const box = $('#ivList');
    box.innerHTML = list.map((q, i) => `<div class="iv-one${i === sel ? ' on' : ''}" data-i="${i}" style="--c:${q.color}"><div class="iv-top"><i></i><b>${esc(q.name)}</b></div><canvas></canvas><div class="iv-facts"><span>${fmtKm(q.length, 1)}</span><span>${fmtNum(q.ascent)} m D+</span><span>max ${fmtNum(q.route.steepest(0, q.route.length), 0)} %</span>${q.id ? `<span class="iv-kept">${icon('check', 14)} Ajouté</span><button class="btn sm primary" data-ride>${icon('play', 13)} Rouler</button>` : `<button class="btn sm" data-keep>${icon('plus', 13)} Garder</button>`}</div></div>`).join('');
    box.querySelectorAll('.iv-one').forEach((el, i) => {
      el.onclick = () => pick(i);
      const k = el.querySelector('[data-keep]'), go = el.querySelector('[data-ride]');
      if (k) k.onclick = () => keep(i, k);
      if (go) go.onclick = () => {
        m.close();
        openSetup(list[i].id);
      };
      small(el.querySelector('canvas'), list[i]);
    });
    map.draw();
  };
  async function keep(i, b) {
    const q = list[i];
    b.disabled = true;
    try {
      const { doc } = await saveRouteFromPoints(q.name, q.pts, 'gpx', { folder: into });
      q.id = doc.id;
      kept++;
      toast(`« ${q.name} » est dans vos parcours.`, 'ok', 5000);
      if ($('#ivList')) draw();
    } catch (e) {
      b.disabled = false;
      toast(e.message, 'error', 6000);
    }
  }
  async function go() {
    if (!place) return say('Choisissez un point de départ : une ville, ou un clic sur la carte.', true);
    if (busy) return;
    const mine = ++run, start = place;
    busy = true;
    state.save();
    list = [];
    sel = 0;
    draw();
    map.go(start.lat, start.lon, Math.max(7, 13.2 - Math.log2(memo.km / 8)));
    $('#ivGo').disabled = $('#ivLuck').disabled = true;
    say('Je cherche des routes…');
    try {
      const got = await invent({ start: [start.lat, start.lon], km: memo.km, hills: memo.hills, side: memo.side }, {
        ask: api.roads.loop, heights: (pts) => api.roads.altitudes(pts.map((p) => [p[0], p[1]])),
        stopped: () => mine !== run,
        step: (a, b) => mine === run && say(`Je compare des boucles… ${a} sur ${b}`),
        found: (all) => {
          if (mine !== run) return;
          const on = list[sel];
          for (const q of all) {
            if (q.uv) continue;
            q.color = COLORS.find((c) => !all.some((o) => o.color === c)) || COLORS[0];
            q.uv = q.pts.filter((_, k) => k % 3 === 0 || k === q.pts.length - 1).map((p) => world(p[0], p[1]));
            q.name = `Boucle de ${Math.round(q.length / 1000)} km`;
            api.towns.along(townLine(q.route)).then((t) => {
              if (mine !== run || q.id || !t.length) return;
              q.name = nameOf(q.length, t);
              const el = m.body.querySelectorAll('.iv-one b')[list.indexOf(q)];
              if (el) el.textContent = q.name;
            }).catch(() => {});
          }
          list = all.slice();
          sel = on && picked ? Math.max(0, list.indexOf(on)) : 0;
          draw();
          fit();
        },
      });
      if (mine !== run) return;
      say(got.length ? 'La première répond le mieux à votre demande. Pour rouler dehors, vérifiez les petits chemins sur la carte.' : 'Pas de boucle à cet endroit avec cette distance : essayez un autre départ, une autre direction ou une autre distance.', !got.length);
    } catch (e) {
      if (mine === run) say(/HTTP|fetch|abort|net::/i.test(e.message) ? 'Le service des routes de l’IGN ne répond pas. Vérifiez Internet, puis réessayez.' : e.message, true);
    } finally {
      if (mine === run) {
        busy = false;
        $('#ivGo').disabled = $('#ivLuck').disabled = false;
      }
    }
  }
  let picked = false;
  $('#ivList').addEventListener('click', () => (picked = true));
  $('#ivGo').onclick = () => {
    picked = false;
    go();
  };
  $('#ivLuck').onclick = () => {
    const others = SURPRISES.filter((p) => !place || p[0] !== place.name), [name, lat, lon, hills] = others[Math.floor(Math.random() * others.length)];
    memo.hills = hills;
    memo.side = '';
    picked = false;
    from({ name, lat, lon });
    go();
  };
  show();
  if (!place) {
    // where the last route that was added begins, if there is one
    const mine = (await api.routes.list()).filter((r) => r.source === 'gpx').sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0], doc = mine && (await api.routes.get(mine.id));
    if (doc && !place && $('#ivPlace')) from({ name: `Départ de « ${doc.name} »`, lat: doc.points[0][0], lon: doc.points[0][1] });
  }
  fit();
}
