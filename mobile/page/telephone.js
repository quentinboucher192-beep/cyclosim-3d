// Before the application: what its pages expect of a mouse, given by a finger.
document.documentElement.classList.add('phone');
window.__telephone = { how: async () => 'save', tab() {}, retour: () => false, recu() {} };
// A graph that follows the mouse follows the finger; what it wrote stays for a moment.
let on = null, timer = 0;
const mouse = (kind, el, t, bubbles = true) => el.dispatchEvent(new MouseEvent(kind, { bubbles, clientX: t.clientX, clientY: t.clientY, view: window }));
document.addEventListener('touchstart', (e) => {
  const c = e.touches.length === 1 && e.target.closest('canvas, svg');
  clearTimeout(timer);
  if (on && on !== c) mouse('mouseleave', on, e.touches[0], false);
  on = c && getComputedStyle(c).touchAction !== 'none' && c.closest('.card, .modal, #main') ? c : null;
  if (on) mouse('mousemove', e.target, e.touches[0]);
}, { passive: true });
document.addEventListener('touchmove', (e) => on && mouse('mousemove', on, e.touches[0]), { passive: true });
document.addEventListener('touchend', (e) => {
  if (!on) return;
  const c = on, t = e.changedTouches[0];
  timer = setTimeout(() => (mouse('mouseleave', c, t, false), (on = null)), 2500);
}, { passive: true });
