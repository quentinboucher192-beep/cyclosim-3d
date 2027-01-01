// « Carte GPX »: every route and every segment on one map, with filters; the gradient
// where the mouse is; and a GPX or a segment to draw, or to change.
import { signsOf } from '../route/signs.js';
import { drawSign, signSvg } from '../ui/signmark.js';
import { signsAround } from '../gpxmap/around.js';
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { Route } from '../route/route.js';
import { toGpx } from '../route/gpx.js';
import { trackOf } from '../views/manager.js';
import { DRAWN, listSegments, saveSegment } from '../stats/segmentlib.js';
import { SEGMENT_MIN, segmentFacts } from '../stats/segments.js';
import { climbCategory, catLabel } from '../route/sections.js';
import { confirmDialog, esc, promptDialog, toast } from '../ui/dom.js';
import { fillProfile, fitCanvas, gradeColor } from '../ui/charts.js';
import { fmtKm, fmtNum } from '../ui/format.js';
import { icon } from '../ui/icons.js';
import { SlippyMap, latLonOf, world } from '../gpxmap/slippy.js';
import { Drawing, metres } from '../gpxmap/drawing.js';
import { COLS, catName, catOf, colOf, nameOf } from '../route/cols.js';
import { climbRoute, saveRouteFromPoints } from './routes.js';
import { openSetup } from './setup.js';
import { openSegmentEditor } from './segmentedit.js';
import { rideSegment } from './segmentride.js';
import { openLoops } from './loops.js';
import { climbFacts, climbFault } from '../route/mycols.js';
import { deleteCol, keepCol, renameCol } from './mycol.js';
import { replaceTrack } from './retrack.js';
import { openReliefDownload } from './reliefui.js';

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
  const has = (k) => all.some((q) => q.kind === k), own = (q) => !!(q && q.climb && q.climb.mine);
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
  let signs = []; // the traffic lights and the stops of the route that is chosen
  let around = null, aroundTurn = 0; // those of the track being drawn { on, near } (gpxmap/around.js)
  let sel = null, line = null, cursor = null, hover = null, drag = null, dead = false, find = '', length = '', editLine = null, editFacts = null, hold = -1, warned = 0;
  let cut = null; // a segment being marked on the track that is chosen: { a, b, two }, positions in `line`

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
  // (whatever end was put first: a segment goes the way of its GPX)
  const ends = () => (cut.a <= cut.b ? [cut.a, cut.b] : [cut.b, cut.a]);
  const over = (ctx, m) => {
    const view = m.view(20), dots = new Map();
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const seg of [false, true]) {
      for (const q of all) {
        if (!!q.seg !== seg || !q.track || q === sel || !shown(q) || !meets(q.track.box, view)) continue;
        const on = q === hover;
        ctx.globalAlpha = draft || cut ? 0.35 : 1;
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
      ctx.globalAlpha = draft || cut ? 0.35 : 1;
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
    if (line && cut) {
      stroke(ctx, m, line, 7, 'rgba(255,255,255,.9)');
      stroke(ctx, m, line, 3.5, '#64748b');
      if (cut.b != null) {
        const [i, k] = ends(), part = { n: k - i + 1, u: line.u.subarray(i, k + 1), v: line.v.subarray(i, k + 1), g: line.g.subarray(i, k + 1) };
        if (part.n > 1) steep(ctx, m, part, 6);
        dot(ctx, m.x(line.u[k]), m.y(line.v[k]), 8, '#111827');
        dot(ctx, m.x(line.u[i]), m.y(line.v[i]), 8, '#16a34a');
      } else if (cut.a != null) dot(ctx, m.x(line.u[cut.a]), m.y(line.v[cut.a]), 8, '#16a34a');
    } else if (line && !draft) {
      steep(ctx, m, line, 5);
      dot(ctx, m.x(line.u[0]), m.y(line.v[0]), 6, '#16a34a');
      dot(ctx, m.x(line.u[line.n - 1]), m.y(line.v[line.n - 1]), 6, '#111827');
      // its traffic lights and its stops, from near enough
      if (m.z > 10.5) for (const q of signs) {
        const [u, v] = q.at, x = m.x(u), y = m.y(v);
        if (x > -20 && y > -20 && x < m.w + 20 && y < m.h + 20) drawSign(ctx, x, y, Math.min(11, 3.5 + (m.z - 10.5) * 1.7), q.kind);
      }
    }
    if (draft) {
      const show = (list, r) => {
        for (const q of list) {
          const x = m.x(q.at[0]), y = m.y(q.at[1]);
          if (x > -20 && y > -20 && x < m.w + 20 && y < m.h + 20) drawSign(ctx, x, y, r, q.kind);
        }
      };
      const seen = around && memo.around !== false && m.z > 10.5;
      // (those beside the track smaller and paler; dots from far)
      if (seen) {
        ctx.globalAlpha = 0.8;
        show(around.near, m.z < 13 ? 2.2 : Math.min(8, 4.6 + (m.z - 13) * 1.2));
        ctx.globalAlpha = 1;
      }
      if (editLine) steep(ctx, m, editLine, 5);
      if (seen) show(around.on, Math.min(12, 5 + (m.z - 10.5) * 1.7));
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
  const near = (T, x, y, most = 12, from = 0) => {
    let best = null, d2 = most * most;
    const a = map.at(x - most, y - most), b = map.at(x + most, y + most);
    if (!meets(T.box, [...a, ...b])) return null;
    for (let i = from; i < T.n - 1; i++) {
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
    if (cut && cut.a != null) {
      const [i, k] = cut.b == null ? [cut.a, cut.a] : ends();
      ctx.fillStyle = 'rgba(8, 12, 24, .72)';
      if (cut.b != null) {
        ctx.fillRect(0, 0, X(i), h);
        ctx.fillRect(X(k), 0, w - X(k), h);
      }
      for (const [at, color] of [[i, '#22c55e'], [k, '#fff']]) {
        ctx.fillStyle = color;
        ctx.fillRect(X(at) - dpr, 0, 2 * dpr, h);
      }
    }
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
    let html = `<b>${fmtKm(T.length)}</b><span>D+ ${fmtNum(R.stats.ascent)} m</span>${(sel && sel.seg && !draft) || (draft && draft.seg) ? `<span>moyenne ${signed(mean)}</span>` : ''}<span>max ${fmtNum(R.steepest(0, T.length), 1)} %</span>`;
    if (cut && cut.b != null && cursor == null) {
      const [i, k] = ends(), f = segmentFacts(R, T.d[i], T.d[k]), cat = f.avg > 0 ? climbCategory(f.length, f.avg) : null;
      html = `<b>${fmtKm(f.length, 2)}</b><span>D+ ${fmtNum(f.gain)} m</span><span>moyenne ${signed(f.avg)}</span><span>max ${fmtNum(f.max, 1)} %</span>${cat ? `<span>${catLabel(cat)}</span>` : ''}`;
    }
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
  prof.onclick = () => cut && cursor != null && mark(cursor);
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
    cut = null;
    line = null;
    cursor = null;
    try {
      const doc = q && (await docOf(q));
      if (dead || mine !== turn) return;
      const road = doc ? new Route(doc) : null;
      line = road ? lineOf(road) : null;
      signs = [];
      if (road && !q.seg) void signsOf(road).then((some) => {
        if (sel !== q || dead) return;
        signs = some.map((x) => ({ kind: x.kind, at: world(...((p) => road.latLon(p.x, p.z))(road.sample(x.d, {}))) }));
        map.draw();
      });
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
  const begin = (doc = null, seg = null, col = null) => {
    cut = null;
    draft = new Drawing({
      heights: (pts) => api.roads.altitudes(pts.map((p) => [p[0], p[1]])),
    });
    if (doc) draft.open(doc);
    draft.seg = seg; // (a segment, not a GPX; `old`: the one that is changed)
    draft.col = col; // (a climb, the same way)
    draft.into = null; // (the route of the library whose track is changed in place)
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
  // the lights and the stops of the track and within 1 km of it, once it is still
  const lookAround = () => {
    const mine = ++aroundTurn, pts = draft.points, said = () => $('#geSigns') && ($('#geSigns').innerHTML = signsText());
    if (memo.around === false || !pts.length) return void (around = null);
    if (draft.waiting) return;
    void signsAround(pts, editLine && editLine.route).then((got) => {
      if (dead || !draft || mine !== aroundTurn) return;
      around = got;
      said();
      map.draw();
    });
  };
  const signsText = () => {
    if (memo.around === false || !around) return '';
    const n = (list, kind) => list.filter((q) => q.kind === kind).length, say = (list) => `${signSvg('light', 14)} ${n(list, 'light')} ${signSvg('stop', 14)} ${n(list, 'stop')}`;
    return `<span>sur votre tracé ${say(around.on)}</span><span>autour ${say(around.near)}</span>`;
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
    lookAround();
    tools();
    facts();
    drawProf();
    map.draw();
  };
  const stop = () => {
    draft = null;
    editLine = null;
    around = null;
    aroundTurn++;
    hold = -1;
    warned = 0;
    cursor = null;
    tools();
    facts();
    drawProf();
    map.draw();
  };
  // An end of the segment put on the track that is chosen: the first click is the start
  function mark(i) {
    if (cut.a == null || cut.b != null) Object.assign(cut, { a: i, b: null });
    else if (i !== cut.a) cut.b = i;
    cursor = null;
    remark();
  }
  const remark = () => {
    tools();
    facts();
    drawProf();
    map.draw();
  };
  const markBegin = () => {
    cut = { a: null, b: null };
    remark();
  };
  const grips = (x, y) => {
    if (!cut || cut.b == null) return null;
    const far = ['a', 'b'].map((k) => [k, Math.hypot(map.x(line.u[cut[k]]) - x, map.y(line.v[cut[k]]) - y)]).sort((p, q) => p[1] - q[1])[0];
    return far[1] < 14 ? far[0] : null;
  };
  // (a road ridden both ways: the end is looked for after the start first)
  const spot = (x, y) => {
    const n = near(line, x, y, 22);
    if (!n || cut.a == null || cut.b != null || n.i > cut.a) return n;
    return near(line, x, y, Math.min(22, n.px + 6), cut.a + 2) || n;
  };
  const run = (p) => p.catch((e) => toast(e.message, 'error'));
  function tools() {
    const T = $('#gmTools');
    if (cut) {
      const two = cut.b != null, long = two ? Math.abs(line.d[cut.b] - line.d[cut.a]) : 0;
      T.innerHTML = `
        <div class="gm-edit"><b>Nouveau segment sur « ${esc(sel.name)} »</b>
        <span class="muted small">${cut.a == null ? 'Cliquez le départ du segment, sur la trace ou sur le profil en bas.' : !two ? 'Cliquez maintenant l’arrivée.' : 'Tirez le départ ou l’arrivée pour les déplacer. Le segment compte dans le sens du GPX.'}</span>
        ${two && long < SEGMENT_MIN ? `<span class="small gm-warn">Trop court : ${fmtNum(SEGMENT_MIN)} m au moins.</span>` : ''}
        <div class="row gap wrap"><button class="btn primary sm" id="gcSave"${two && long >= SEGMENT_MIN ? '' : ' disabled'}>${icon('check', 14)} Enregistrer</button>
          <button class="btn sm" id="gcFine"${two && long >= SEGMENT_MIN ? '' : ' disabled'} title="Ajuster le départ et l’arrivée à 10 m près">${icon('target', 14)} Régler finement</button><button class="btn sm" id="gcRoad" title="Tracer le segment sur les routes, sans GPX">Ailleurs sur la carte</button><button class="btn sm" id="gcQuit">Abandonner</button></div></div>`;
      $('#gcSave').onclick = keepCut;
      $('#gcFine').onclick = () => run(fine());
      $('#gcRoad').onclick = () => begin(null, {});
      $('#gcQuit').onclick = () => {
        cut = null;
        remark();
      };
      return;
    }
    if (draft) {
      const n = draft.anchors.length, two = n > 1, seg = draft.seg, col = draft.col, F = col && editLine && !draft.waiting ? climbFacts(editLine.route) : null, fault = F && (editFacts ? 'L’altitude manque : un col ne peut pas être créé ici.' : climbFault(editLine.route));
      T.innerHTML = `
        <div class="gm-edit"><b>${draft.from ? `Modifier « ${esc(draft.from.name)} »` : seg ? 'Nouveau segment' : col ? 'Nouveau col' : 'Nouveau GPX'}</b>
        <span class="muted small">${draft.waiting ? 'Calcul du tracé…' : col ? (!n ? 'Cliquez le pied du col sur la carte.' : !two ? 'Cliquez maintenant le sommet : le col suit la route.' : 'Tirez un point ou la route pour les déplacer. Le col va du point vert au point noir.') : !n ? `Cliquez sur la carte pour poser le départ${seg ? ' du segment' : ''}.` : !two ? (seg ? 'Cliquez l’arrivée : le segment suit la route.' : 'Cliquez plus loin : le tracé suit la route.') : seg ? 'Tirez un point ou la trace pour les déplacer, cliquez plus loin pour prolonger. Le segment va du point vert au point noir.' : 'Cliquez pour prolonger, tirez un point ou la trace pour la déplacer, clic droit sur un point pour l’enlever.'}</span>
        ${F && F.avg > 0 ? `<div class="stats-row gm-col"><span class="badge cat c${catOf(F.score)}">${catName(catOf(F.score))}</span><span>${fmtNum(F.avg, 1)} % de moyenne</span><span>${fmtNum(F.score)} points</span><span>n° ${1 + COLS.filter((c) => c.score > F.score && c !== (col.old || 0)).length} en difficulté</span></div>` : ''}${fault ? `<span class="small gm-warn">${fault}</span>` : ''}
        ${editFacts && !col ? '<span class="small gm-warn">Altitude manquante par endroits : les pentes y seront à zéro ou approchées.</span>' : ''}
        <div class="row gap wrap"><select class="input" id="geWays" aria-label="Tracé">${WAYS.map((w) => `<option value="${w[0]}"${w[0] === memo.ways ? ' selected' : ''}>${w[1]}</option>`).join('')}</select>
          <button class="btn sm" id="geUndo"${draft.past.length ? '' : ' disabled'}>${icon('undo', 14)} Annuler</button>
          ${hold >= 0 ? `<button class="btn sm" id="geDel">${icon('trash', 14)} Enlever le point</button>` : ''}
          ${seg || col ? '' : `<button class="btn sm" id="geLoop"${two ? '' : ' disabled'} title="Revenir au départ par les routes">Boucler</button><button class="btn sm" id="geBack"${two ? '' : ' disabled'} title="Revenir par le même chemin">Aller-retour</button>`}<button class="btn sm" id="geRev"${two ? '' : ' disabled'}>${icon('swap', 14)} Inverser</button></div>
        <div class="row wrap gm-around"><label class="check small" title="Les plus grands sont sur votre tracé, dans votre sens de marche ; les petits, sur les routes voisines"><input type="checkbox" id="geAround"${memo.around !== false ? ' checked' : ''}> Feux et stops à 1 km autour</label><span class="small muted" id="geSigns">${signsText()}</span></div>
        <div class="row gap"><button class="btn primary sm" id="geSave"${two && !draft.waiting && (!seg || (editLine && editLine.length >= SEGMENT_MIN)) && (!col || (F && !fault)) ? '' : ' disabled'}>${icon('check', 14)} ${draft.into ? 'Remplacer le tracé' : 'Enregistrer'}</button>${draft.into ? `<button class="btn sm" id="geCopy"${two && !draft.waiting ? '' : ' disabled'}>Enregistrer une copie</button>` : ''}<button class="btn sm" id="geQuit">Abandonner</button></div></div>`;
      const act = (id, fn) => $(id) && ($(id).onclick = fn);
      $('#geWays').onchange = (e) => {
        memo.ways = e.target.value;
        save();
      };
      $('#geAround').onchange = (e) => {
        memo.around = e.target.checked;
        save();
        lookAround();
        $('#geSigns').innerHTML = signsText();
        map.draw();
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
      act('#geSave', () => keep());
      act('#geCopy', () => keep(true));
      act('#geQuit', async () => {
        if (!draft.past.length || (await confirmDialog('Abandonner ce tracé ? Il n’est pas enregistré.', { ok: 'Abandonner', danger: true }))) stop();
      });
      return;
    }
    T.innerHTML = `<div class="row gap wrap"><button class="btn primary sm" id="gtNew">${icon('plus', 14)} Créer un GPX</button><button class="btn sm" id="gtSeg" title="${sel && !sel.seg ? `Sur « ${esc(sel.name)} »` : 'Le départ puis l’arrivée, sur les routes'}">${icon('flag', 14)} Créer un segment</button><button class="btn sm" id="gtCol" title="Le pied puis le sommet : votre col rejoint les autres">${icon('mountain', 14)} Créer un col</button><button class="btn sm" id="gtLoop">${icon('repeat', 14)} Générer une boucle</button>${!sel ? '' : sel.seg ? `
      <button class="btn sm" id="gsRide">${icon('play', 14)} Rouler</button><button class="btn sm" id="gsSee">${icon('trophy', 14)} Mes passages</button><button class="btn sm" id="gsEdit">${icon('edit', 14)} Modifier</button>` : `
      <button class="btn sm" id="gtEdit">${icon('edit', 14)} Modifier</button><button class="btn sm" id="gtRide">${icon('play', 14)} Rouler</button><button class="btn sm" id="gtLook">${icon('eye', 14)} Aperçu 3D</button><button class="btn sm" id="gtOut">${icon('download', 14)} Exporter</button>${own(sel) ? `<button class="btn sm" id="gtName">Renommer</button><button class="btn sm" id="gtDel">${icon('trash', 14)} Supprimer</button>` : ''}`}${sel ? `<button class="btn sm" id="gtNone" aria-label="Fermer ${esc(sel.name)}">${icon('x', 14)} ${esc(sel.name.length > 34 ? sel.name.slice(0, 33) + '…' : sel.name)}</button>` : ''}</div>`;
    const act = (id, fn) => $(id) && ($(id).onclick = fn);
    act('#gtNew', () => begin());
    act('#gtLoop', () => openLoops({ onKept: () => !dead && render(root) }));
    act('#gtNone', () => void choose(null));
    act('#gtCol', () => begin(null, null, {}));
    act('#gtSeg', () => (line && !sel.seg ? markBegin() : begin(null, {})));
    if (!sel) return;
    const q = sel;
    if (q.seg) {
      act('#gsRide', () => void rideSegment(q.meta));
      act('#gsSee', () => passages(q.id));
      act('#gsEdit', () => run(redraw(q)));
      return;
    }
    act('#gtEdit', () => run(change(q)));
    act('#gtName', () => run(renameCol(q.climb.id).then((ok) => ok && shownCol(q.climb.id))));
    act('#gtDel', () => run(deleteCol(q.climb.id).then((ok) => ok && !dead && render(root))));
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
  // The segment is kept: it stays shown, and its passages are looked for in its tab
  const kept = async (meta, old = null) => {
    if (dead) return;
    await render(root);
    if (live) live.choose(meta.id);
    toast(old ? `Segment « ${meta.name} » modifié.` : `Segment « ${meta.name} » créé.`, 'ok', 9000, { label: 'Voir mes passages', run: () => passages(meta.id) });
  };
  const passages = (id) => {
    app.segment = { id };
    app.navigate('segments');
  };
  const slope = (f) => `${f.avg >= 2.5 ? 'Montée' : f.avg <= -2.5 ? 'Descente' : 'Segment'} de ${fmtKm(f.length, 1)} à ${fmtNum(f.avg, 1)} %`;
  const asked = async (first) => ((await promptDialog('Nom du segment', first)) || '').trim().slice(0, 90);
  async function keepSeg() {
    const mine = draft, L = editLine, old = mine.seg.old || null;
    const name = old ? old.name : await asked(slope(segmentFacts(L.route, 0, L.length)));
    if (!name || mine !== draft || L !== editLine) return;
    try {
      const meta = await saveSegment({ name, route: L.route, routeDoc: { id: DRAWN, name: 'Tracé sur la carte' }, start: 0, end: L.length, old });
      draft = null;
      await kept(meta, old);
    } catch (e) {
      toast(`Pas enregistré : ${e.message}`, 'error', 7000);
    }
  }
  // (a climb of the application enters the library: the segment belongs to its GPX)
  const owner = async () => api.routes.get(sel.col ? await climbRoute(sel.col.id) : sel.id);
  async function keepCut() {
    const mine = cut, L = line, [i, k] = ends(), name = await asked(`${sel.name.replace(/\s*\([^)]*\)\s*$/, '')} · km ${fmtNum(L.d[i] / 1000, 1)} à ${fmtNum(L.d[k] / 1000, 1)}`);
    if (!name || mine !== cut || L !== line) return;
    try {
      await kept(await saveSegment({ name, route: L.route, routeDoc: await owner(), start: L.d[i], end: L.d[k] }));
    } catch (e) {
      toast(`Pas enregistré : ${e.message}`, 'error', 7000);
    }
  }
  async function fine() {
    const [i, k] = ends(), start = line.d[i], end = line.d[k];
    await openSegmentEditor({ routeId: (await owner()).id, start, end, onSaved: (meta) => run(kept(meta)) });
  }
  // the way of a segment: on its GPX, or by the roads when it has none
  const redraw = async (q) => {
    if (routes.some((r) => r.id === q.meta.routeId)) return openSegmentEditor({ old: q.meta, onSaved: (meta) => run(kept(meta, q.meta)) });
    begin({ ...(await docOf(q)), name: q.name }, { old: q.meta });
  };
  // A route of the rider is changed in place, or copied; those of the application are copied
  const change = async (q) => {
    begin({ ...(await docOf(q)), name: q.name }, null, own(q) ? { old: q.climb } : null);
    if (q.col || q.climb || q.meta.source === 'demo') return;
    draft.into = { id: q.id, name: q.name };
    tools();
  };
  // (a climb of the library is there by its route)
  async function shownCol(id) {
    if (dead) return;
    const had = (await api.routes.list()).find((r) => r.classic === id);
    await render(root);
    if (live) live.choose(had ? had.id : `col:${id}`);
  }
  async function saveCol() {
    const mine = draft, L = editLine, old = mine.col.old || null;
    try {
      const id = await keepCol(mine.points, old);
      if (!id || mine !== draft || L !== editLine) return;
      draft = null;
      toast(old ? `« ${colOf(id).name} » modifié.` : `« ${colOf(id).name} » a rejoint vos cols : n° ${colOf(id).rank} sur ${COLS.length} en difficulté.`, 'ok', 9000);
      await shownCol(id);
    } catch (e) {
      toast(`Pas enregistré : ${e.message}`, 'error', 7000);
    }
  }
  // The route itself is changed: its rides keep the line that was ridden
  async function keepInto() {
    const mine = draft, { id, name } = mine.into, L = editLine, meta = byId.get(id).meta;
    if (!mine.past.length) return void stop();
    const n = (await api.rides.list()).filter((r) => r.routeId === id).length;
    const say = [n ? `${n > 1 ? `Vos ${n} sorties faites dessus restent` : 'Votre sortie faite dessus reste'} dans l’Historique, avec la trace roulée.` : '', meta.cloud ? 'Ce parcours est partagé avec votre clan : la version du clan ne change pas, et la vôtre n’y sera plus reliée.' : '', 'Le tracé d’origine est gardé : la fiche du parcours permet d’y revenir.'].filter(Boolean).join(' ');
    if (!(await confirmDialog(`Remplacer le tracé de « ${name} » ? ${say}`, { ok: 'Remplacer le tracé' })) || mine !== draft || L !== editLine) return;
    try {
      const got = await replaceTrack(id, mine.points), [stay, of] = got.segments;
      draft = null;
      const more = [of && stay < of ? `${of - stay} segment${of - stay > 1 ? 's' : ''} dont la route a changé garde${of - stay > 1 ? 'nt' : ''} son ancien tracé et tous vos passages.`.replace('gardent son ancien', 'gardent leur ancien') : '', got.lost ? `${got.lost} portion${got.lost > 1 ? 's' : ''} n’existe${got.lost > 1 ? 'nt' : ''} plus sur ce tracé.` : ''].filter(Boolean).join(' ');
      toast(`Tracé de « ${name} » modifié. ${more}`.trim(), 'ok', more ? 10000 : 5000);
      if (!dead) await render(root).then(() => live && live.choose(id));
      // (it goes where no tile was downloaded: only those are asked for)
      if (got.missing) void openReliefDownload(id);
    } catch (e) {
      toast(`Pas enregistré : ${e.message}`, 'error', 7000);
    }
  }
  async function keep(copy = false) {
    if (draft.seg) return keepSeg();
    if (draft.col) return saveCol();
    if (draft.into && copy !== true) return keepInto();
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
    drag = { x, y, x0: x, y0: y, anchor: a, grip: grips(x, y), leg: a < 0 && draft && !draft.waiting ? legAt(x, y) : null, moved: false };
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
      } else if (drag.grip && cut) {
        const n = near(line, x, y, 60), other = cut[drag.grip === 'a' ? 'b' : 'a'];
        if (n && n.i !== other && n.i !== cut[drag.grip]) {
          cut[drag.grip] = n.i;
          cursor = null;
          facts();
          drawProf();
          map.draw();
        }
      } else map.pan(x - drag.x, y - drag.y);
      drag.x = x;
      drag.y = y;
      return;
    }
    const T = here(), n = T && near(T, x, y, 14), tip = $('#gmTip');
    if (T) point(n ? n.i : null);
    let over = null, at = null;
    if (!n && !draft && !cut) {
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
    canvas.style.cursor = cut ? (grips(x, y) ? 'grab' : n ? 'pointer' : 'crosshair') : draft ? (anchorAt(x, y) >= 0 || n ? 'grab' : 'crosshair') : over ? 'pointer' : '';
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
    if (cut) {
      const n = !g.moved && !g.grip && spot(x, y);
      if (g.moved && g.grip) remark();
      else if (n) mark(n.i);
      else if (!g.moved && !g.grip) toast('Cliquez sur la trace du GPX. Pour un segment sans GPX : « Ailleurs sur la carte ».', 'warn', 4500);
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
  canvas.ondblclick = (e) => !draft && !cut && map.zoom(1, ...xy(e));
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
  // (asked for from the tab Segments: a new one, or another way for one that has no GPX)
  const want = app.segment;
  if (want && want.edit) {
    app.segment = null;
    const q = byId.get(want.edit);
    if (q && (!draft || !draft.past.length)) void choose(q, true).then(() => !dead && run(change(q)));
    else if (q) toast('Un autre tracé est en cours : enregistrez-le ou abandonnez-le d’abord.', 'warn', 6000);
  } else if (want && want.col) {
    app.segment = null;
    if (!draft) begin(null, null, {});
  } else if (want && (want.draw || want.change)) {
    app.segment = null;
    const q = byId.get(want.change);
    if (q) void choose(q, true).then(() => !dead && run(redraw(q)));
    else if (!draft) begin(null, {});
  }
}
export const _test = { get live() { return live; }, get draft() { return draft; }, metres };
