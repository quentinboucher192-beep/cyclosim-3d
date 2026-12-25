// The large view of a route in a window (details sheet, ride setup). It goes
// with the elevation profile next to it: the mouse on the profile moves a dot
// on the track, the mouse on the track shows the place on the profile.
import { RouteView } from './routeview.js';
import { makeViewOf, onViews, trackOfRoute, viewMeta, viewNeeds } from './manager.js';
import { viewWeight } from './library.js';
import { RidePath } from '../route/ridepath.js';
import { icon } from '../ui/icons.js';

/**
 * host: the frame; frame: its name in FRAMES; doc, route: the route;
 * canvas: where its whole profile is drawn (it says the values under the mouse
 * itself, see attachProfileHover); prof: that profile, when it is there already;
 * redraw(): draws it again when its size has changed
 * -> { range(from, to), destroy() }
 */
export function bigView(host, { doc, route, frame, canvas, redraw = null, prof = new RidePath(route, {}).profile(900) }) {
  const meta = viewMeta(doc, route);
  const view = new RouteView({ meta, track: trackOfRoute(route), frame, prof, big: true });
  const ask = document.createElement('button');
  ask.className = 'btn sm rv-ask';
  ask.hidden = true;
  ask.onclick = () => void makeViewOf(meta);
  host.append(view.el, ask);

  const state = () => {
    view.busy();
    const need = view.on && view.known && !view.pic ? viewNeeds(meta.id) : null;
    ask.hidden = !need;
    if (!need) return;
    ask.disabled = need.busy;
    ask.innerHTML = `${icon('satellite', 14)} ${need.busy ? 'Vue satellite en préparation…' : need.how === 'net' ? `Vue satellite (${viewWeight(need.bytes)})` : 'Vue satellite'}`;
  };
  view.ondraw = state;
  const off = onViews(() => state());
  const size = new ResizeObserver(() => {
    view.resize(host.clientWidth, host.clientHeight);
    view.show();
  });
  size.observe(host);
  let first = true; // (it has just been drawn)
  const profSize = new ResizeObserver(() => {
    if (!first) redraw();
    first = false;
  });
  if (redraw) profSize.observe(canvas);

  const gradeAt = (d) => prof.g[Math.max(0, Math.min(prof.g.length - 1, Math.round((d / route.length) * (prof.g.length - 1))))];
  const along = (e) => {
    const r = canvas.getBoundingClientRect(), d = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * route.length;
    view.point(d, gradeAt(d));
  };
  const leave = () => view.point(null);
  canvas.addEventListener('pointermove', along);
  canvas.addEventListener('pointerleave', leave);
  // the profile believes that the mouse is on it, at this distance
  const onProfile = (d) => {
    const r = canvas.getBoundingClientRect();
    canvas.dispatchEvent(d == null ? new MouseEvent('mouseleave') : new MouseEvent('mousemove', { clientX: r.left + (d / route.length) * r.width, clientY: r.top + r.height * 0.45 }));
  };
  host.addEventListener('pointerenter', () => view.light(true));
  host.addEventListener('pointerleave', () => {
    view.light(false);
    view.quiet = false;
    leave();
    onProfile(null);
  });
  host.addEventListener('pointermove', (e) => {
    const h = host.getBoundingClientRect(), d = view.nearest(e.clientX - h.left, e.clientY - h.top, 16);
    view.quiet = d != null;
    view.stir();
    if (d == null) leave();
    else view.point(d, gradeAt(d));
    onProfile(d);
  });
  return {
    view,
    range: (from, to) => view.setRange(from, to),
    parts: (list) => view.setParts(list),
    destroy: () => {
      onProfile(null); // (closed from the keyboard, the mouse still on the track)
      off();
      size.disconnect();
      profSize.disconnect();
      view.destroy();
    },
  };
}
