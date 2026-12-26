// « Carte GPX »: every route and every segment on one map, with filters; the gradient
// where the mouse is; and a GPX to draw, or to change.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { Route } from '../route/route.js';
import { toGpx } from '../route/gpx.js';
import { trackOf } from '../views/manager.js';
import { listSegments } from '../stats/segmentlib.js';
import { climbCategory, catLabel } from '../route/sections.js';
import { confirmDialog, esc, promptDialog, toast } from '../ui/dom.js';
import { fillProfile, fitCanvas, gradeColor } from '../ui/charts.js';
import { fmtKm, fmtNum } from '../ui/format.js';
import { icon } from '../ui/icons.js';
import { SlippyMap, latLonOf, world } from '../gpxmap/slippy.js';
import { Drawing, metres } from '../gpxmap/drawing.js';
import { COLS, catName, colOf, nameOf } from '../route/cols.js';
import { climbRoute, saveRouteFromPoints } from './routes.js';
import { openSetup } from './setup.js';
import { openLoops } from './loops.js';

const COLORS = ['#e11d48', '#2563eb', '#9333ea', '#ea580c', '#0891b2', '#be185d', '#4f46e5', '#b45309'], SEG = '#a21caf';
const KINDS = [
  ['gpx', 'Mes GPX', (r) => r.source === 'gpx' || r.source === 'reverse'], ['strava', 'Strava', (r) => r.source === 'strava'], ['friend', 'Amis', (r) => r.source === 'friend'],
  ['classic', 'Cols', (r) => r.source === 'classic'], ['demo', 'Démos', (r) => r.source === 'demo'],
];
const SEGS = [['climb', 'Montées', (s) => s.avg >= 2.5], ['descent', 'Descentes', (s) => s.avg <= -2.5], ['flat', 'Plats', (s) => Math.abs(s.avg) < 2.5]];
const LENGTHS = [['', 'Toutes les longueurs', 0, 1e9], ['a', 'Moins de 30 km', 0, 3e4], ['b', '30 à 60 km', 3e4, 6e4], ['c', '60 à 100 km', 6e4, 1e5], ['d', 'Plus de 100 km', 1e5, 1e9]];
const plain = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const signed = (g) => `${g > 0.04 ? '+' : ''}${fmtNum(g, 1)} %`;

let draft = null; // (a drawing that is not saved stays when another tab is opened)
let place = null; // where the map was
let live = null;
export function dispose() {
  if (live) live.destroy();
  live = null;
}

// A line every ~15 m with its gradient, for the drawing and the profile
function lineOf(route) {
  const n = Math.max(2, Math.min(6000, Math.round(route.length / 15) + 1)), L = { n, length: route.length, u: new Float64Array(n), v: new Float64Array(n), d: new Float64Array(n), e: new Float32Array(n), g: new Float32Array(n), route }, p = {}, box = [1, 1, 0, 0];
  for (let i = 0; i < n; i++) {
    const d = (route.length * i) / (n - 1);
    route.sample(d, p);
    const [u, v] = world(...route.latLon(p.x, p.z));
    L.u[i] = u;
    L.v[i] = v;
    L.d[i] = d;
    L.e[i] = route.elevationAt(d);
    L.g[i] = route.meanGrade(Math.max(0, d - 25), Math.min(route.length, d + 25));
    box[0] = Math.min(box[0], u);
    box[1] = Math.min(box[1], v);
    box[2] = Math.max(box[2], u);
    box[3] = Math.max(box[3], v);
  }
  L.box = box;
  return L;
}
const meets = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

export async function render(root) {
  dispose();
  const [routes, segs] = await Promise.all([api.routes.list(), listSegments()]);
  const memo = { off: [], hidden: [], base: 'plan', ways: 'road', ...(state.settings.gpxMap || {}) };
  const save = () => {
    hidden = new Set(memo.hidden);
    state.settings.gpxMap = { ...memo, hidden: memo.hidden.filter((id) => byId.has(id)) };
    void state.save();
  };
  // (the climbs of the application that are not in the library yet: they enter it when ridden)
  const mine = new Set(routes.map((r) => r.classic).filter(Boolean));
  const all = [
    ...routes.map((r) => ({ id: r.id, meta: r, name: r.name, length: r.distance, kind: (KINDS.find((k) => k[2](r)) || KINDS[0])[0], track: trackOf(r) })),
    ...COLS.filter((c) => !mine.has(c.id)).sort((a, b) => b.score - a.score).map((c) => ({ id: `col:${c.id}`, col: c, meta: c.meta, name: nameOf(c), length: c.meta.distance, kind: 'classic', track: trackOf({ id: `col:${c.id}`, trk: c.meta.trk }) })),
    ...segs.map((s) => ({ id: s.id, meta: s, seg: true, name: s.name, length: s.length, kind: (SEGS.find((k) => k[2](s)) || SEGS[2])[0], track: null })),
  ];
  all.filter((q) => !q.seg).forEach((q, i) => (q.color = COLORS[i % COLORS.length]));
  for (const q of all) {
    q.key = plain(q.name);
    q.climb = q.col || (q.kind === 'classic' && colOf(q.meta.classic)) || null;
  }
  const byId = new Map(all.map((q) => [q.id, q]));
  let hidden = new Set(memo.hidden); // (asked for each of them at each picture)
  const has = (k) => all.some((q) => q.kind === k);
  root.innerHTML = `
    <div class="gm">
      <aside class="gm-side">
        <div class="gm-find"><input class="input" id="gmFind" type="search" placeholder="Un GPX, un segment, une ville…" aria-label="Chercher"></div>
        <div class="gm-places" id="gmPlaces"></div>
        <div class="gm-chips" id="gmChips">${[...KINDS, ...SEGS].filter((k) => has(k[0])).map((k) => `<button class="gm-chip" data-k="${k[0]}" aria-pressed="true">${SEGS.includes(k) ? icon('flag', 13) : ''}${k[1]} <small>${all.filter((q) => q.kind === k[0]).length}</small></button>`).join('')}</div>
        <div class="gm-row"><select class="input" id="gmLen" aria-label="Longueur des GPX">${LENGTHS.map((l) => `<option value="${l[0]}">${l[1]}</option>`).join('')}</select></div><div class="gm-row"><button class="btn sm" id="gmAll">Tout afficher</button><button class="btn sm" id="gmNone">Tout masquer</button></div>
        <div class="gm-list" id="gmList"></div>
      </aside>
      <section class="gm-main">
        <div class="gm-map"><canvas id="gmMap" tabindex="0"></canvas>
          <div class="gm-tools" id="gmTools"></div>
          <div class="gm-zoom"><button class="ctrl" id="gmIn" title="Zoomer" aria-label="Zoomer">+</button><button class="ctrl" id="gmOut" title="Dézoomer" aria-label="Dézoomer">−</button><button class="ctrl" id="gmFit" title="Tout voir" aria-label="Tout voir">${icon('expand', 16)}</button></div>
          <div class="gm-base"><button data-b="plan">Plan</button><button data-b="photo">Photo</button></div>
          <div class="gm-tip" id="gmTip" hidden></div><div class="gm-credit" id="gmCredit"></div>
        </div>
        <div class="gm-foot" id="gmFoot" hidden><div class="gm-facts" id="gmFacts"></div><canvas id="gmProf"></canvas></div>
      </section>
    </div>`;
  const $ = (s) => root.querySelector(s), canvas = $('#gmMap');
  let sel = null, line = null, cursor = null, hover = null, drag = null, dead = false, find = '', length = '', editLine = null, editFacts = null, hold = -1, warned = 0;

  const passes = (q) => {
    const L = LENGTHS.find((l) => l[0] === length);
    return !memo.off.includes(q.kind) && (q.seg || (q.length >= L[2] && q.length < L[3])) && (!find || q.key.includes(find));
  };
  const shown = (q) => q === sel || (!hidden.has(q.id) && passes(q));

  // ------------------------------------------------------------ the map ---
  const stroke = (ctx, m, T, width, color, from = 0, to = T.n - 1) => {
    ctx.beginPath();
    let px = 1e9, py = 1e9;
    for (let i = from; i <= to; i++) {
      const x = m.x(T.u[i]), y = m.y(T.v[i]);
      if (i > from && i < to && Math.abs(x - px) + Math.abs(y - py) < 1.5) continue;
      if (i === from) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      px = x;
      py = y;
    }
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  // the track in the colours of its gradients
  const steep = (ctx, m, T, width) => {
    stroke(ctx, m, T, width + 4, 'rgba(255,255,255,.95)');
    let i = 0;
    while (i < T.n - 1) {
      const x0 = m.x(T.u[i]), y0 = m.y(T.v[i]);
      let k = i + 1, sum = T.g[i];
      while (k < T.n - 1 && Math.hypot(m.x(T.u[k]) - x0, m.y(T.v[k]) - y0) < 5) sum += T.g[k++];
      stroke(ctx, m, T, width, gradeColor(sum / (k - i)), i, k);
      i = k;
    }
  };
  const small = (m, q) => q.kind === 'classic' && Math.max(q.track.box[2] - q.track.box[0], q.track.box[3] - q.track.box[1]) * m.scale < 14;
  const dot = (ctx, x, y, r, fill, ring = '#fff') => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = ring;
    ctx.stroke();
  };
  const over = (ctx, m) => {
    const view = m.view(20), dots = new Map();
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const seg of [false, true]) {
      for (const q of all) {
        if (!!q.seg !== seg || !q.track || q === sel || !shown(q) || !meets(q.track.box, view)) continue;
        const on = q === hover;
        ctx.globalAlpha = draft ? 0.35 : 1;
        // (from far away a climb is a dot: hundreds of them stay light)
        if (small(m, q)) {
          if (!dots.has(q.color)) dots.set(q.color, []);
          dots.get(q.color).push([m.x((q.track.box[0] + q.track.box[2]) / 2), m.y((q.track.box[1] + q.track.box[3]) / 2), on]);
          ctx.globalAlpha = 1;
          continue;
        }
        stroke(ctx, m, q.track, on ? 8 : seg ? 7 : 5.5, 'rgba(255,255,255,.9)');
        stroke(ctx, m, q.track, on ? 5 : seg ? 4 : 3, q.color || SEG);
        ctx.globalAlpha = 1;
      }
    }
    // (all the dots of a colour at once)
    if (dots.size) {
      ctx.globalAlpha = draft ? 0.35 : 1;
      const rounds = (list, r, color) => {
        ctx.beginPath();
        for (const [x, y, on] of list) {
          ctx.moveTo(x + r + (on ? 2.5 : 0), y);
          ctx.arc(x, y, r + (on ? 2.5 : 0), 0, 7);
        }
        ctx.fillStyle = color;
        ctx.fill();
      };
      rounds([...dots.values()].flat(), 5, 'rgba(255,255,255,.9)');
      for (const [color, list] of dots) rounds(list, 3.5, color);
      ctx.globalAlpha = 1;
    }
    if (line && !draft) {
      steep(ctx, m, line, 5);
      dot(ctx, m.x(line.u[0]), m.y(line.v[0]), 6, '#16a34a');
      dot(ctx, m.x(line.u[line.n - 1]), m.y(line.v[line.n - 1]), 6, '#111827');
    }
    if (draft) {
      if (editLine) steep(ctx, m, editLine, 5);
      draft.anchors.forEach((a, i) => {
        const p = drag && drag.anchor === i && drag.at ? drag.at : world(a[0], a[1]), x = m.x(p[0]), y = m.y(p[1]), end = i === 0 || i === draft.anchors.length - 1;
        if (x < -20 || y < -20 || x > m.w + 20 || y > m.h + 20) return;
        dot(ctx, x, y, i === hold ? 8 : end ? 7 : 5, i === 0 ? '#16a34a' : i === hold ? '#f97316' : end ? '#111827' : '#fff', i === 0 || end || i === hold ? '#fff' : '#111827');
      });
      if (drag && drag.at) {
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#111827';
        ctx.beginPath();
        for (const i of [drag.anchor - 1, drag.anchor + 1]) {
          const a = draft.anchors[i];
          if (!a) continue;
          const p = world(a[0], a[1]);
          ctx.moveTo(m.x(drag.at[0]), m.y(drag.at[1]));
          ctx.lineTo(m.x(p[0]), m.y(p[1]));
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    const T = draft ? editLine : line;
    if (T && cursor != null) dot(ctx, m.x(T.u[cursor]), m.y(T.v[cursor]), 7, gradeColor(T.g[cursor]), '#111827');
  };
  const map = new SlippyMap(canvas, {
    over, base: memo.base,
    onView: (s) => {
      $('#gmCredit').textContent = s === 's2' ? 'Sentinel-2 cloudless © EOX (Copernicus 2016)' : `© IGN – ${s === 'ign' ? 'BD ORTHO®' : 'Plan IGN'}`;
      place = { u: map.u, v: map.v, z: map.z };
    },
  });
  const boxOfAll = (list) => list.filter((q) => q.track).reduce((b, q) => [Math.min(b[0], q.track.box[0]), Math.min(b[1], q.track.box[1]), Math.max(b[2], q.track.box[2]), Math.max(b[3], q.track.box[3])], [1, 1, 0, 0]);
  const fitAll = () => {
    if (draft && editLine) return map.fit(editLine.box);
    if (line) return map.fit(line.box);
    const see = all.filter(shown), own = see.filter((q) => ['gpx', 'strava', 'friend'].includes(q.kind)), home = see.filter((q) => !q.climb || q.climb.massif !== 'La Réunion'), b = boxOfAll(own.length ? own : home.length ? home : see);
    if (b[2] >= b[0]) map.fit(b);
    else map.go(46.6, 2.5, 6);
  };

  // nearest position of a track to the mouse -> { i, px } (px: how far)
  const near = (T, x, y, most = 12) => {
    let best = null, d2 = most * most;
    const a = map.at(x - most, y - most), b = map.at(x + most, y + most);
    if (!meets(T.box, [...a, ...b])) return null;
    for (let i = 0; i < T.n - 1; i++) {
      const x0 = map.x(T.u[i]) - x, y0 = map.y(T.v[i]) - y, dx = map.x(T.u[i + 1]) - x - x0, dy = map.y(T.v[i + 1]) - y - y0, l = dx * dx + dy * dy;
      const t = l ? Math.max(0, Math.min(1, -(x0 * dx + y0 * dy) / l)) : 0, q = (x0 + t * dx) ** 2 + (y0 + t * dy) ** 2;
      if (q < d2) {
        d2 = q;
        best = { i: t > 0.5 ? i + 1 : i, px: Math.sqrt(q) };
      }
    }
    return best;
  };

  // ------------------------------------------------- the profile below ---
  const prof = $('#gmProf');
  const here = () => (draft ? editLine : line);
  const drawProf = () => {
    const T = here();
    $('#gmFoot').hidden = !T;
    if (!T) return;
    const { w, h, dpr } = fitCanvas(prof), ctx = prof.getContext('2d');
    let lo = Infinity, hi = -Infinity;
    for (const e of T.e) {
      lo = Math.min(lo, e);
      hi = Math.max(hi, e);
    }
    const top = 8 * dpr, tall = h - top, Y = (i) => top + (1 - (T.e[i] - lo + 4) / Math.max(24, hi - lo + 8)) * tall, X = (i) => (i / (T.n - 1)) * w;
    ctx.clearRect(0, 0, w, h);
    fillProfile(ctx, 0, T.n - 1, X, Y, (i) => T.g[i], h);
    if (cursor == null) return;
    const x = X(cursor);
    ctx.fillStyle = '#fff';
    ctx.fillRect(x - dpr, 0, 2 * dpr, h);
    ctx.beginPath();
    ctx.arc(x, Y(cursor), 4 * dpr, 0, 7);
    ctx.fill();
  };
  const on = (T) => segs.filter((s) => sel && !sel.seg && !draft && s.routeId === sel.id && T.d[cursor] >= s.start && T.d[cursor] <= s.end);
  const facts = () => {
    const T = here();
    if (!T) return;
    const R = T.route, mean = ((T.e[T.n - 1] - T.e[0]) / T.length) * 100;
    let html = `<b>${fmtKm(T.length)}</b><span>D+ ${fmtNum(R.stats.ascent)} m</span>${sel && sel.seg && !draft ? `<span>moyenne ${signed(mean)}</span>` : ''}<span>max ${fmtNum(R.steepest(0, T.length), 1)} %</span>`;
    if (cursor != null) {
      const d = T.d[cursor], g = T.g[cursor];
      html = `<b class="gm-live" style="color:${gradeColor(g)}">${signed(g)}</b><span>km ${fmtNum(d / 1000, 2)}</span><span>${fmtNum(T.e[cursor])} m</span>`;
      const seg = sel && sel.seg && !draft ? { name: sel.name, end: T.length, start: 0 } : on(T)[0];
      if (seg) {
        const left = seg.end - d, up = left > 20 ? R.meanGrade(d, Math.min(T.length, seg.end)) : null;
        html += `${sel.seg ? '' : `<span>${icon('flag', 13)} ${esc(seg.name)}</span>`}<span>reste ${left < 1000 ? `${fmtNum(left)} m` : fmtKm(left)}${up != null ? ` à ${signed(up)}` : ''}</span>`;
      }
    }
    $('#gmFacts').innerHTML = html;
  };
  const point = (i) => {
    if (i === cursor) return;
    cursor = i;
    facts();
    drawProf();
    map.draw();
  };
  prof.onpointermove = (e) => {
    const T = here(), r = prof.getBoundingClientRect();
    if (T) point(Math.max(0, Math.min(T.n - 1, Math.round(((e.clientX - r.left) / r.width) * (T.n - 1)))));
  };
  prof.onpointerleave = () => point(null);
  const profSize = new ResizeObserver(() => drawProf());
  profSize.observe(prof);

  // ------------------------------------------------------------ the list ---
  const row = (q) => {
    const off = hidden.has(q.id), cat = q.seg && q.meta.avg > 0 ? climbCategory(q.length, q.meta.avg) : null;
    return `<div class="gm-item${q === sel ? ' on' : ''}${off ? ' off' : ''}" data-id="${esc(q.id)}"><button class="gm-eye" title="${off ? 'Afficher' : 'Masquer'}" aria-label="${off ? 'Afficher' : 'Masquer'} ${esc(q.name)}">${icon('eye', 16)}</button><button class="gm-name"><i style="background:${q.color || SEG}"></i><span>${esc(q.name)}</span><small>${fmtKm(q.length)} · ${q.seg ? signed(q.meta.avg) + (cat ? ` · ${catLabel(cat)}` : '') : q.climb ? `${fmtNum(q.climb.avg, 1)} % · ${catName(q.climb.cat)}` : `D+ ${fmtNum(q.meta.ascent)} m`}</small></button></div>`;
  };
  const list = () => {
    const see = all.filter(passes), r = see.filter((q) => !q.seg && q.kind !== 'classic'), c = see.filter((q) => q.kind === 'classic').sort((x, y) => (y.climb?.score || 0) - (x.climb?.score || 0)), s = see.filter((q) => q.seg);
    $('#gmList').innerHTML = `${r.length ? `<h4>GPX (${r.length})</h4>${r.map(row).join('')}` : ''}${s.length ? `<h4>Segments (${s.length})</h4>${s.map(row).join('')}` : ''}${c.length ? `<h4>Cols (${c.length})</h4>${c.map(row).join('')}` : ''}${see.length ? '' : '<p class="muted small">Rien ne correspond à ces filtres.</p>'}`;
    root.querySelectorAll('.gm-chip').forEach((b) => b.setAttribute('aria-pressed', String(!memo.off.includes(b.dataset.k))));
  };
  $('#gmList').onclick = (e) => {
    const it = e.target.closest('.gm-item'), q = it && byId.get(it.dataset.id);
    if (!q) return;
    if (e.target.closest('.gm-eye')) {
      memo.hidden = memo.hidden.includes(q.id) ? memo.hidden.filter((id) => id !== q.id) : [...memo.hidden, q.id];
      save();
      if (q === sel) return void choose(null);
      list();
      map.draw();
    } else void choose(q, true);
  };
  $('#gmChips').onclick = (e) => {
    const b = e.target.closest('.gm-chip');
    if (!b) return;
    memo.off = memo.off.includes(b.dataset.k) ? memo.off.filter((k) => k !== b.dataset.k) : [...memo.off, b.dataset.k];
    save();
    list();
    map.draw();
  };
  $('#gmAll').onclick = () => {
    const ids = new Set(all.filter(passes).map((q) => q.id));
    memo.hidden = memo.hidden.filter((id) => !ids.has(id));
    save();
    list();
    map.draw();
  };
  $('#gmNone').onclick = () => {
    memo.hidden = [...new Set([...memo.hidden, ...all.filter(passes).map((q) => q.id)])];
    save();
    if (sel) void choose(null);
    list();
    map.draw();
  };
  $('#gmLen').onchange = (e) => {
    length = e.target.value;
    list();
    map.draw();
  };
  let typing = 0;
  $('#gmFind').oninput = (e) => {
    find = plain(e.target.value.trim());
    list();
    map.draw();
    clearTimeout(typing);
    $('#gmPlaces').innerHTML = '';
    const text = e.target.value.trim();
    if (text.length < 3) return;
    typing = setTimeout(async () => {
      const got = await api.roads.find(text).catch(() => []);
      if (dead || $('#gmFind').value.trim() !== text) return;
      $('#gmPlaces').innerHTML = got.slice(0, 4).map((p, i) => `<button data-i="${i}">${icon('target', 14)} ${esc(p.name)}</button>`).join('');
      $('#gmPlaces').onclick = (ev) => {
        const p = got[ev.target.closest('button')?.dataset.i];
        if (!p) return;
        map.go(p.lat, p.lon, p.town ? 13 : 15.5);
        $('#gmPlaces').innerHTML = '';
        $('#gmFind').value = find = '';
        list();
      };
    }, 500);
  };

  // --------------------------------------------------------- one of them ---
  const docs = new Map();
  const docOf = async (q) => {
    if (!docs.has(q.id)) docs.set(q.id, q.col ? { id: q.id, name: q.name, points: q.col.points() } : await (q.seg ? api.segments : api.routes).get(q.id));
    return docs.get(q.id);
  };
  let turn = 0;
  async function choose(q, fit = false) {
    const mine = ++turn;
    sel = q;
    line = null;
    cursor = null;
    try {
      const doc = q && (await docOf(q));
      if (dead || mine !== turn) return;
      line = doc ? lineOf(new Route(doc)) : null;
    } catch (e) {
      if (mine !== turn) return;
      sel = null;
      toast(`Trace illisible : ${e.message}`, 'warn');
    }
    if (line && fit && !draft) map.fit(line.box);
    root.querySelectorAll('.gm-item.on').forEach((el) => el.classList.remove('on'));
    if (q) [...$('#gmList').querySelectorAll('.gm-item')].find((el) => el.dataset.id === q.id)?.classList.add('on');
    tools();
    facts();
    drawProf();
    map.draw();
  }

  // ------------------------------------------------------- the drawing ---
  const WAYS = [['road', 'Suivre les routes'], ['path', 'Routes et chemins'], ['line', 'Ligne droite']];
  const begin = (doc = null) => {
    draft = new Drawing({
      heights: (pts) => api.roads.altitudes(pts.map((p) => [p[0], p[1]])),
    });
    if (doc) draft.open(doc);
    hold = -1;
    listen();
  };
  const listen = () => {
    // (of this visit: the choice of the ways too)
    draft.find = async (a, b) => (memo.ways === 'line' ? null : api.roads.road(a.slice(0, 2), b.slice(0, 2), memo.ways === 'path'));
    draft.changed = () => {
      if (dead) return;
      changed();
    };
    changed();
  };
  const changed = () => {
    const pts = draft.points;
    cursor = null;
    editLine = null;
    if (pts.length > 1) {
      try {
        editLine = lineOf(new Route({ points: pts }));
      } catch {
        /* two points at the same place */
      }
    }
    editFacts = pts.some((p) => p[2] == null) && pts.length > 1 && !draft.waiting;
    if (draft.straight > warned && memo.ways !== 'line' && !draft.waiting) toast('Pas de route à cet endroit : ligne droite. Les routes sont connues en France seulement.', 'warn', 6000);
    warned = draft.straight;
    if (hold >= draft.anchors.length) hold = -1;
    tools();
    facts();
    drawProf();
    map.draw();
  };
  const stop = () => {
    draft = null;
    editLine = null;
    hold = -1;
    warned = 0;
    cursor = null;
    tools();
    facts();
    drawProf();
    map.draw();
  };
  const run = (p) => p.catch((e) => toast(e.message, 'error'));
  function tools() {
    const T = $('#gmTools');
    if (draft) {
      const n = draft.anchors.length, two = n > 1;
      T.innerHTML = `
        <div class="gm-edit"><b>${draft.from ? `Modifier « ${esc(draft.from.name)} »` : 'Nouveau GPX'}</b>
        <span class="muted small">${draft.waiting ? 'Calcul du tracé…' : !n ? 'Cliquez sur la carte pour poser le départ.' : !two ? 'Cliquez plus loin : le tracé suit la route.' : 'Cliquez pour prolonger, tirez un point ou la trace pour la déplacer, clic droit sur un point pour l’enlever.'}</span>
        ${editFacts ? '<span class="small gm-warn">Altitude manquante par endroits : les pentes y seront à zéro ou approchées.</span>' : ''}
        <div class="row gap wrap"><select class="input" id="geWays" aria-label="Tracé">${WAYS.map((w) => `<option value="${w[0]}"${w[0] === memo.ways ? ' selected' : ''}>${w[1]}</option>`).join('')}</select>
          <button class="btn sm" id="geUndo"${draft.past.length ? '' : ' disabled'}>${icon('undo', 14)} Annuler</button>
          ${hold >= 0 ? `<button class="btn sm" id="geDel">${icon('trash', 14)} Enlever le point</button>` : ''}
          <button class="btn sm" id="geLoop"${two ? '' : ' disabled'} title="Revenir au départ par les routes">Boucler</button><button class="btn sm" id="geBack"${two ? '' : ' disabled'} title="Revenir par le même chemin">Aller-retour</button><button class="btn sm" id="geRev"${two ? '' : ' disabled'}>${icon('swap', 14)} Inverser</button></div>
        <div class="row gap"><button class="btn primary sm" id="geSave"${two && !draft.waiting ? '' : ' disabled'}>${icon('check', 14)} Enregistrer</button><button class="btn sm" id="geQuit">Abandonner</button></div></div>`;
      const act = (id, fn) => $(id) && ($(id).onclick = fn);
      $('#geWays').onchange = (e) => {
        memo.ways = e.target.value;
        save();
      };
      act('#geUndo', () => run(draft.undo()));
      act('#geDel', () => {
        const i = hold;
        hold = -1;
        run(draft.remove(i));
      });
      act('#geLoop', () => run(draft.close()));
      act('#geBack', () => run(draft.close(true)));
      act('#geRev', () => run(draft.reverse()));
      act('#geSave', keep);
      act('#geQuit', async () => {
        if (!draft.past.length || (await confirmDialog('Abandonner ce tracé ? Il n’est pas enregistré.', { ok: 'Abandonner', danger: true }))) stop();
      });
      return;
    }
    T.innerHTML = `<div class="row gap wrap"><button class="btn primary sm" id="gtNew">${icon('plus', 14)} Créer un GPX</button><button class="btn sm" id="gtLoop">${icon('repeat', 14)} Générer une boucle</button>${!sel ? '' : sel.seg ? '' : `
      <button class="btn sm" id="gtEdit">${icon('edit', 14)} Modifier</button><button class="btn sm" id="gtRide">${icon('play', 14)} Rouler</button><button class="btn sm" id="gtLook">${icon('eye', 14)} Aperçu 3D</button><button class="btn sm" id="gtOut">${icon('download', 14)} Exporter</button>`}${sel ? `<button class="btn sm" id="gtNone" aria-label="Fermer ${esc(sel.name)}">${icon('x', 14)} ${esc(sel.name.length > 34 ? sel.name.slice(0, 33) + '…' : sel.name)}</button>` : ''}</div>`;
    const act = (id, fn) => $(id) && ($(id).onclick = fn);
    act('#gtNew', () => begin());
    act('#gtLoop', () => openLoops({ onKept: () => !dead && render(root) }));
    act('#gtNone', () => void choose(null));
    if (!sel || sel.seg) return;
    const q = sel;
    act('#gtEdit', async () => begin(await docOf(q)));
    const real = async () => (q.col ? climbRoute(q.col.id) : q.id);
    act('#gtRide', () => run(real().then(openSetup)));
    act('#gtLook', () => run(real().then((id) => app.openPreview(id))));
    act('#gtOut', async () => {
      try {
        const doc = await docOf(q), safe = q.name.replace(/[\\/:*?"<>|]/g, '').slice(0, 80) || 'parcours';
        if (await api.files.save({ title: 'Exporter le parcours', defaultName: `${safe}.gpx`, filters: [{ name: 'Trace GPX', extensions: ['gpx'] }] }, toGpx(q.name, doc.points))) toast('Parcours exporté en GPX', 'ok');
      } catch (e) {
        toast('Échec de l’export : ' + (e.message || e), 'error');
      }
    });
  }
  async function keep() {
    const mine = draft, name = await promptDialog('Nom du GPX', mine.name || 'Mon parcours');
    if (!name || !name.trim() || mine !== draft) return;
    try {
      const { doc } = await saveRouteFromPoints(name.trim(), mine.points, 'gpx');
      draft = null;
      toast(`« ${name.trim()} » est dans vos parcours.${mine.from ? ' L’original n’a pas changé.' : ''}`, 'ok', 6000);
      if (!dead) await render(root).then(() => live && live.choose(doc.id));
    } catch (e) {
      toast(`Pas enregistré : ${e.message}`, 'error', 7000);
    }
  }

  // ----------------------------------------------------------- the mouse ---
  const xy = (e) => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const anchorAt = (x, y) => {
    if (!draft) return -1;
    let best = -1, d = 12;
    draft.anchors.forEach((a, i) => {
      const p = world(a[0], a[1]), q = Math.hypot(map.x(p[0]) - x, map.y(p[1]) - y);
      if (q < d) {
        d = q;
        best = i;
      }
    });
    return best;
  };
  // where the track of the drawing was taken -> [leg, position in it]
  const legAt = (x, y) => {
    let best = null, d = 10;
    draft.legs.forEach((l, i) => {
      for (let k = 1; k < l.length - 1; k++) {
        const p = world(l[k][0], l[k][1]), q = Math.hypot(map.x(p[0]) - x, map.y(p[1]) - y);
        if (q < d) {
          d = q;
          best = [i, k];
        }
      }
    });
    return best;
  };
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const [x, y] = xy(e), a = anchorAt(x, y);
    canvas.setPointerCapture(e.pointerId);
    drag = { x, y, x0: x, y0: y, anchor: a, leg: a < 0 && draft && !draft.waiting ? legAt(x, y) : null, moved: false };
    canvas.focus({ preventScroll: true });
  };
  canvas.onpointermove = (e) => {
    const [x, y] = xy(e);
    if (drag) {
      if (!drag.moved && Math.hypot(x - drag.x0, y - drag.y0) < 5) return;
      if (!drag.moved && drag.leg) {
        // (a point is born where the track was taken)
        const [i, k] = drag.leg;
        drag.leg = null;
        drag.anchor = i + 1;
        run(draft.split(i, k));
      }
      drag.moved = true;
      if (drag.anchor >= 0) {
        drag.at = map.at(x, y);
        map.draw();
      } else map.pan(x - drag.x, y - drag.y);
      drag.x = x;
      drag.y = y;
      return;
    }
    const T = here(), n = T && near(T, x, y, 14), tip = $('#gmTip');
    if (T) point(n ? n.i : null);
    let over = null, at = null;
    if (!n && !draft) {
      let best = 10;
      for (const q of all) {
        if (!q.track || q === sel || !shown(q)) continue;
        const k = near(q.track, x, y, best);
        if (k) [over, best, at] = [q, k.px, k.i];
      }
    }
    if (over !== hover) {
      hover = over;
      map.draw();
    }
    canvas.style.cursor = draft ? (anchorAt(x, y) >= 0 || n ? 'grab' : 'crosshair') : over ? 'pointer' : '';
    tip.hidden = !over && !n;
    if (n) tip.innerHTML = `<b style="color:${gradeColor(T.g[n.i])}">${signed(T.g[n.i])}</b> km ${fmtNum(T.d[n.i] / 1000, 2)}`;
    else if (over) {
      const g = over.seg ? over.line && over.line.g[at] : null;
      tip.innerHTML = `${g != null ? `<b style="color:${gradeColor(g)}">${signed(g)}</b> ` : ''}${esc(over.name)} · ${fmtKm(over.length)}${over.seg ? ` · moy. ${signed(over.meta.avg)}` : ''}`;
    }
    if (!tip.hidden) tip.style.transform = `translate(${Math.min(x + 14, map.w - tip.offsetWidth - 8)}px, ${Math.max(4, y - 34)}px)`;
  };
  canvas.onpointerup = (e) => {
    const g = drag, [x, y] = xy(e);
    drag = null;
    if (!g) return;
    if (draft) {
      if (g.moved && g.anchor >= 0) run(draft.move(g.anchor, ...latLonOf(...map.at(x, y))));
      else if (!g.moved && g.anchor >= 0) {
        // (a click on the start of a line ends it as a loop)
        hold = hold === g.anchor ? -1 : g.anchor;
        tools();
        map.draw();
      } else if (!g.moved && g.leg) run(draft.split(...g.leg));
      else if (!g.moved) run(draft.add(...latLonOf(...map.at(x, y))));
      return;
    }
    if (!g.moved && hover) void choose(hover, small(map, hover));
  };
  canvas.onpointercancel = () => (drag = null);
  canvas.onpointerleave = () => {
    if (drag) return;
    $('#gmTip').hidden = true;
    hover = null;
    point(null);
    map.draw();
  };
  canvas.oncontextmenu = (e) => {
    e.preventDefault();
    const i = anchorAt(...xy(e));
    if (i >= 0) {
      hold = -1;
      run(draft.remove(i));
    }
  };
  canvas.ondblclick = (e) => !draft && map.zoom(1, ...xy(e));
  const wheel = (e) => {
    e.preventDefault();
    map.zoom(Math.max(-1, Math.min(1, -e.deltaY / 240)), ...xy(e));
  };
  canvas.addEventListener('wheel', wheel, { passive: false });
  const key = (e) => {
    if (!draft || document.querySelector('.modal-back') || /INPUT|SELECT/.test(e.target.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') run(draft.undo());
    else if ((e.key === 'Delete' || e.key === 'Backspace') && hold >= 0) {
      const i = hold;
      hold = -1;
      run(draft.remove(i));
    } else return;
    e.preventDefault();
  };
  window.addEventListener('keydown', key);
  $('#gmIn').onclick = () => map.zoom(1);
  $('#gmOut').onclick = () => map.zoom(-1);
  $('#gmFit').onclick = fitAll;
  const base = (b) => {
    memo.base = b;
    root.querySelectorAll('.gm-base button').forEach((q) => q.setAttribute('aria-pressed', String(q.dataset.b === b)));
    map.setBase(b);
  };
  root.querySelectorAll('.gm-base button').forEach((q) => (q.onclick = () => {
    base(q.dataset.b);
    save();
  }));
  root.classList.add('gm-on');
  live = {
    map,
    choose: (id) => choose(all.find((q) => q.id === id), true),
    destroy() {
      dead = true;
      root.classList.remove('gm-on');
      clearTimeout(typing);
      window.removeEventListener('keydown', key);
      profSize.disconnect();
      map.destroy();
    },
  };
  base(memo.base);
  list();
  tools();
  // (the positions of the segments are not in their summaries)
  void (async () => {
    for (const q of all.filter((a) => a.seg)) {
      const doc = await docOf(q).catch(() => null);
      if (dead) return;
      try {
        if (doc) q.track = q.line = lineOf(new Route(doc));
      } catch {
        /* too short */
      }
    }
    map.draw();
  })();
  if (place) Object.assign(map, place);
  else fitAll();
  if (draft) listen();
  map.draw();
}
export const _test = { get live() { return live; }, get draft() { return draft; }, metres };
