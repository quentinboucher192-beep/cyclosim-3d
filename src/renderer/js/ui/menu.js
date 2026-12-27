// Small menu of actions, under a button or at the mouse (right click).
import { esc } from './dom.js';
import { icon } from './icons.js';

let shut = null;

export function closeMenu() {
  if (shut) shut();
}

/**
 * @param {Element} anchor the button it opens under; it gets the focus back
 * @param {Array<{label:string, icon:string, run:Function, danger?:boolean, off?:string}|null>} items
 *   null draws a line; off: why the action is not possible (shown as a tooltip)
 * @param {{x:number, y:number}} [at] position of the mouse instead of the button
 */
export function openMenu(anchor, items, at = null) {
  closeMenu();
  const el = document.createElement('div');
  el.className = 'menu';
  el.setAttribute('role', 'menu');
  el.innerHTML = items
    .map((it, i) => (it ? `<button role="menuitem" tabindex="-1" data-i="${i}" class="${it.danger ? 'danger' : ''}"${it.off ? ` disabled title="${esc(it.off)}"` : ''}>${icon(it.icon, 16)}<span>${esc(it.label)}</span></button>` : '<hr>'))
    .join('');
  document.body.append(el);

  // right edges aligned under a button, kept inside the window
  const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  const x = at ? at.x : r.right - w, low = at ? at.y : r.bottom + 6;
  const y = low + h > innerHeight - 8 ? (at ? at.y : r.top - 6) - h : low;
  el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x))}px`;
  el.style.top = `${Math.max(8, y)}px`;
  anchor.setAttribute('aria-expanded', 'true');

  const gone = new AbortController();
  shut = () => {
    shut = null;
    gone.abort();
    el.remove();
    anchor.removeAttribute('aria-expanded');
  };
  const btns = [...el.querySelectorAll('button:not(:disabled)')];
  const step = (d) => btns[(btns.indexOf(document.activeElement) + d + btns.length) % btns.length].focus();
  const on = (t, ev, fn, capture = true) => t.addEventListener(ev, fn, { capture, signal: gone.signal });
  on(document, 'pointerdown', (e) => el.contains(e.target) || closeMenu());
  on(document, 'scroll', closeMenu);
  on(window, 'resize', closeMenu);
  on(window, 'blur', closeMenu, false);
  on(document, 'keydown', (e) => {
    if (e.key === 'ArrowDown') step(1);
    else if (e.key === 'ArrowUp') step(-1);
    else if (e.key === 'Home') btns[0].focus();
    else if (e.key === 'End') btns[btns.length - 1].focus();
    else if (e.key === 'Escape' || e.key === 'Tab') {
      closeMenu();
      anchor.focus();
    } else if (e.key === 'Enter' || e.key === ' ') return; // the button answers
    e.preventDefault();
    e.stopPropagation();
  });
  el.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    closeMenu();
    anchor.focus();
    items[+b.dataset.i].run();
  };
  el.oncontextmenu = (e) => e.preventDefault();
  if (btns.length) btns[0].focus({ preventScroll: true });
}
