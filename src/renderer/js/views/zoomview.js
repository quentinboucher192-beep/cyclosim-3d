// The view of a route in its sheet, when one wants to look closer: wheel, buttons or drag
// put a map that zooms in its place. Some parts of the track can be shown out on it.
import { SlippyMap, world } from '../gpxmap/slippy.js';
import { esc } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum } from '../ui/format.js';
import { drawSign } from '../ui/signmark.js';

const PAD = 34, CREDIT = { plan: '© IGN', ign: '© IGN', s2: '© EOX, Copernicus' };

/**
 * host: the frame of the view; canvas: the profile of the whole route, beside it
 * fixed: the map is there from the start, and stays; onSign(i): a sign is clicked
 * -> { signs([{ d, kind }], i): the lights and the stops, one put forward; look(d): goes there; show({ name, color, list: [[from, to] m] } | null), destroy() }
 */
export function zoomView(host, { route, canvas, fixed = false, onSign = null }) {
  const n = Math.max(2, Math.min(9000, Math.ceil(route.length / 12) + 1)), step = route.length / (n - 1), U = new Float64Array(n), V = new Float64Array(n), q = {};
  for (let i = 0; i < n; i++) {
    route.sample(Math.min(route.length, i * step), q);
    [U[i], V[i]] = world(...route.latLon(q.x, q.z));
  }
  const box = (a, b) => {
    const out = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = a; i <= b; i++) {
      out[0] = Math.min(out[0], U[i]);
      out[1] = Math.min(out[1], V[i]);
      out[2] = Math.max(out[2], U[i]);
      out[3] = Math.max(out[3], V[i]);
    }
    return out;
  };
  const near = (d) => Math.max(0, Math.min(n - 1, Math.round(d / step)));

  const el = document.createElement('div');
  el.className = 'zv';
  el.innerHTML = `<canvas class="zv-map" tabindex="0" aria-label="Carte du parcours : molette pour zoomer, glisser pour bouger" hidden></canvas>
    <div class="zv-tools"><button class="icon-btn" data-z="1" title="Zoomer">+</button><button class="icon-btn" data-z="-1" title="Dézoomer">−</button><button class="icon-btn" data-all title="Tout le parcours" hidden>${icon('expand', 14)}</button><button class="icon-btn" data-base title="Voir le plan des routes" hidden>${icon('map', 14)}</button></div>
    <div class="zv-parts" role="status" hidden></div><span class="rv-credit" hidden></span>`;
  host.append(el);
  const $ = (s) => el.querySelector(s), cv = $('.zv-map'), bar = $('.zv-parts');
  let map = null, parts = null, at = -1, dot = null, marks = [], chosen = -1;

  const line = (ctx, M, a, b) => {
    let px = Infinity, py = Infinity;
    ctx.beginPath();
    for (let i = a; i <= b; i++) {
      const x = M.x(U[i]), y = M.y(V[i]);
      if (i > a && i < b && Math.abs(x - px) + Math.abs(y - py) < 1.5) continue;
      if (i > a) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      (px = x), (py = y);
    }
    // (a very short part is still a dot)
    if (Math.abs(M.x(U[a]) - px) + Math.abs(M.y(V[a]) - py) < 0.5) ctx.lineTo(px + 0.5, py);
    ctx.stroke();
  };
  const disc = (ctx, x, y, r, color) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  };
  const over = (ctx, M) => {
    ctx.lineJoin = ctx.lineCap = 'round';
    const pen = (w, color) => ((ctx.lineWidth = w), (ctx.strokeStyle = color));
    pen(parts ? 5 : 8, '#0a0f1fd9');
    line(ctx, M, 0, n - 1);
    pen(parts ? 2.5 : 4.5, parts ? '#c3cde4' : '#ff7433');
    line(ctx, M, 0, n - 1);
    if (parts) {
      const some = parts.list.map(([a, b]) => [near(a), Math.max(near(b), near(a) + (near(a) < n - 1 ? 1 : 0))]);
      for (const [w, color] of [[12, '#0a0f1f'], [10, '#fff'], [6.5, parts.color]]) {
        pen(w, color);
        some.forEach(([a, b]) => line(ctx, M, a, b));
      }
      if (at >= 0) {
        pen(16, '#0a0f1f');
        line(ctx, M, ...some[at]);
        pen(13, '#fff');
        line(ctx, M, ...some[at]);
        pen(7, parts.color);
        line(ctx, M, ...some[at]);
      }
    }
    disc(ctx, M.x(U[n - 1]), M.y(V[n - 1]), 5.5, '#111827');
    disc(ctx, M.x(U[0]), M.y(V[0]), 5.5, '#22c55e');
    if (marks.length && M.z > 9.5) {
      const r = Math.max(3.5, Math.min(11, (M.z - 9) * 1.7)), put = (q, on) => {
        const i = near(q.d), x = M.x(U[i]), y = M.y(V[i]);
        if (x > -20 && y > -20 && x < M.w + 20 && y < M.h + 20) drawSign(ctx, x, y, on ? Math.max(9, r * 1.2) : r, q.kind, on);
      };
      marks.forEach((q, i) => i !== chosen && put(q, false));
      if (marks[chosen]) put(marks[chosen], true);
    }
    if (dot != null) disc(ctx, M.x(U[near(dot)]), M.y(V[near(dot)]), 6, '#ff7433');
  };
  const whole = () => map.fit(box(0, n - 1), PAD);
  const open = () => {
    if (map) return;
    cv.hidden = false;
    for (const s of ['[data-all]', '[data-base]', '.rv-credit']) $(s).hidden = false;
    map = new SlippyMap(cv, { over, base: 'photo', onView: (s) => ($('.rv-credit').textContent = CREDIT[s]) });
    whole();
    el.classList.add('on');
  };
  const shut = () => {
    if (fixed && el.isConnected) return whole();
    if (map) map.destroy();
    map = null;
    cv.hidden = true;
    for (const s of ['[data-all]', '[data-base]', '.rv-credit']) $(s).hidden = true;
    el.classList.remove('on');
  };
  const say = () => {
    bar.hidden = !parts;
    if (!parts) return;
    const k = parts.list.length, far = parts.list.reduce((a, [s, e]) => a + e - s, 0), one = at >= 0 && parts.list[at];
    const km = (d) => fmtNum(d / 1000, 1);
    bar.innerHTML = `<i style="background:${parts.color}"></i><span><b>${esc(parts.name)}</b> ${one ? `km ${km(one[0])} à ${km(one[1])} · ${fmtKm(one[1] - one[0])}` : `${k > 1 ? `${k} endroits` : '1 endroit'} · ${fmtKm(far)}`}</span>
      <button class="icon-btn" data-go="-1" title="Endroit précédent">${icon('chevron', 14)}</button><small>${at + 1 || '–'} / ${k}</small><button class="icon-btn" data-go="1" title="Endroit suivant">${icon('chevron', 14)}</button>`;
    bar.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => {
      at = at < 0 ? (b.dataset.go > 0 ? 0 : k - 1) : (at + +b.dataset.go + k) % k;
      open();
      const [a, e] = parts.list[at];
      map.fit(box(near(a), Math.max(near(e), near(a))), 70);
      if (map.z > 16) map.zoom(16 - map.z);
      say();
    }));
  };

  // ---- the hand
  const place = (e) => {
    const r = host.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const wheel = (e) => {
    if (!map && e.deltaY > 0) return; // (the sheet scrolls)
    e.preventDefault();
    open();
    map.zoom(-Math.sign(e.deltaY) * 0.5, ...place(e));
  };
  let drag = null;
  const down = (e) => {
    if (e.button || e.target.closest('button, .zv-parts')) return;
    drag = { x: e.clientX, y: e.clientY, far: 0 };
  };
  const move = (e) => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.far += Math.hypot(dx, dy);
      if (drag.far > 4) {
        open();
        map.pan(dx, dy);
      }
      Object.assign(drag, { x: e.clientX, y: e.clientY });
      return;
    }
    if (!map || !host.contains(e.target)) return;
    // the place of the mouse on the track, shown on the profile
    const [x, y] = place(e);
    let best = 16 ** 2, i = -1;
    for (let k = 0; k < n; k++) {
      const d = (map.x(U[k]) - x) ** 2 + (map.y(V[k]) - y) ** 2;
      if (d < best) (best = d), (i = k);
    }
    tellProfile(i < 0 ? null : i * step);
    if ((dot == null) !== (i < 0) || (i >= 0 && dot !== i * step)) {
      dot = i < 0 ? null : i * step;
      map.draw();
    }
  };
  let told = false;
  const tellProfile = (d) => {
    if (d == null && !told) return;
    told = d != null;
    const r = canvas.getBoundingClientRect();
    canvas.dispatchEvent(told ? new MouseEvent('mousemove', { clientX: r.left + (d / route.length) * r.width, clientY: r.top + r.height * 0.45 }) : new MouseEvent('mouseleave'));
  };
  const signAt = (e) => {
    const [x, y] = place(e);
    let best = 15, k = -1;
    marks.forEach((q, i) => {
      const j = near(q.d), far = Math.hypot(map.x(U[j]) - x, map.y(V[j]) - y);
      if (far < best) (best = far), (k = i);
    });
    return k;
  };
  const up = (e) => {
    if (drag && drag.far <= 4 && map && onSign && e.type === 'pointerup') {
      const k = signAt(e);
      if (k >= 0) onSign(k);
    }
    drag = null;
  };
  const out = () => {
    if (map && dot != null) {
      dot = null;
      map.draw();
    }
    tellProfile(null);
  };
  // (the still view underneath must not answer as well)
  const mine = (e) => map && e.stopPropagation();
  const along = (e) => {
    if (!map || !e.isTrusted) return;
    const r = canvas.getBoundingClientRect();
    dot = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * route.length;
    map.draw();
  };
  const away = () => {
    if (!map || dot == null) return;
    dot = null;
    map.draw();
  };
  host.addEventListener('wheel', wheel, { passive: false });
  host.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  host.addEventListener('pointerleave', out);
  el.addEventListener('pointermove', mine);
  canvas.addEventListener('pointermove', along);
  canvas.addEventListener('pointerleave', away);
  cv.onkeydown = (e) => {
    const go = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
    if (go) map.pan(...go);
    else if (e.key === '+' || e.key === '-') map.zoom(e.key === '+' ? 0.5 : -0.5);
    else return;
    e.preventDefault();
  };
  el.querySelectorAll('[data-z]').forEach((b) => (b.onclick = () => {
    open();
    map.zoom(+b.dataset.z);
  }));
  $('[data-all]').onclick = () => {
    at = -1;
    say();
    if (parts) whole();
    else shut();
  };
  $('[data-base]').onclick = (e) => {
    const plan = map.base === 'photo', b = e.currentTarget;
    map.setBase(plan ? 'plan' : 'photo');
    b.title = plan ? 'Voir les photos' : 'Voir le plan des routes';
    b.innerHTML = icon(plan ? 'satellite' : 'map', 14);
  };

  if (fixed) open();
  return {
    signs(list, i = -1) {
      marks = list;
      chosen = i;
      if (map) map.draw();
    },
    look(d) {
      open();
      const i = near(d);
      map.u = U[i];
      map.v = V[i];
      if (map.z < 16) map.zoom(16 - map.z);
      else map.draw();
    },
    show(some) {
      const had = !!parts;
      parts = some && some.list.length ? some : null;
      at = -1;
      say();
      if (parts) {
        open();
        whole();
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } else if (had && map) map.draw();
    },
    destroy() {
      fixed = false;
      shut();
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      canvas.removeEventListener('pointermove', along);
      canvas.removeEventListener('pointerleave', away);
      el.remove();
    },
  };
}
