// Two fingers on a map (gpxmap/slippy.js): they open and close it. Its screens never see them.
export function fingers(map, canvas) {
  if (!window.__telephone) return;
  canvas.style.touchAction = 'none';
  const at = new Map();
  let two = false;
  const place = () => {
    const [a, b] = [...at.values()], r = canvas.getBoundingClientRect();
    return { x: (a[0] + b[0]) / 2 - r.left, y: (a[1] + b[1]) / 2 - r.top, d: Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])) };
  };
  let last = null;
  const on = (kind, f) => canvas.addEventListener(kind, (e) => e.pointerType === 'touch' && e.isTrusted && f(e), true);
  on('pointerdown', (e) => {
    at.set(e.pointerId, [e.clientX, e.clientY]);
    if (at.size === 1) {
      two = false;
      // (what is under the finger is looked for first, as under a mouse)
      return canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: e.clientX, clientY: e.clientY, pointerType: 'touch' }));
    }
    e.stopImmediatePropagation();
    if (at.size === 2) {
      two = true;
      last = place();
      canvas.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }));
    }
  });
  on('pointermove', (e) => {
    if (!at.has(e.pointerId)) return;
    at.set(e.pointerId, [e.clientX, e.clientY]);
    if (!two) return;
    e.stopImmediatePropagation();
    if (at.size !== 2) return;
    const p = place();
    map.pan(p.x - last.x, p.y - last.y);
    map.zoom(Math.log2(p.d / last.d), p.x, p.y);
    last = p;
  });
  const up = (e) => {
    at.delete(e.pointerId);
    if (two) e.stopImmediatePropagation();
    if (!at.size) setTimeout(() => (two = false));
  };
  on('pointerup', up);
  on('pointercancel', up);
}
