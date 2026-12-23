// Small DOM helpers: escaping, modals, toasts, confirmation.

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// French typography: no line break inside « » nor before : ; ? !
export function fr(s) {
  return String(s ?? '').replace(/« /g, '«\u00a0').replace(/ (?=[»:;?!])/g, '\u00a0');
}

export function $(sel, root = document) {
  return root.querySelector(sel);
}
export function $$(sel, root = document) {
  return Array.from(root.querySelectorAll(sel));
}

export function html(strings, ...vals) {
  return strings.reduce((a, s, i) => a + s + (i < vals.length ? vals[i] : ''), '');
}

let toastBox = null;
// action: { label, run } adds a button ("Annuler"). The toast then stays while
// the mouse or the focus is on it, a click elsewhere on it takes it away (it can
// be in the way), and a function that removes it is returned.
export function toast(msg, type = 'info', ms = 4000, action = null) {
  if (!toastBox) {
    toastBox = document.createElement('div');
    toastBox.className = 'toasts';
    toastBox.setAttribute('role', 'status');
    document.body.appendChild(toastBox);
  }
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.textContent = msg;
  toastBox.appendChild(t);
  let timer = 0;
  const leave = () => {
    clearTimeout(timer);
    t.classList.add('out');
    setTimeout(() => t.remove(), 400);
  };
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(leave, ms);
  };
  wait();
  if (!action) return undefined;
  const b = document.createElement('button');
  b.className = 'toast-act';
  b.textContent = action.label;
  b.onclick = () => {
    leave();
    action.run();
  };
  t.classList.add('has-act');
  t.append(b);
  t.onclick = leave;
  for (const ev of ['mouseenter', 'focusin']) t.addEventListener(ev, () => clearTimeout(timer));
  for (const ev of ['mouseleave', 'focusout']) t.addEventListener(ev, () => t.classList.contains('out') || wait());
  return leave;
}

// Modal dialog. Returns {el, close, body}
export function modal({ title = '', content = '', wide = false, onClose = null, closable = true } = {}) {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal ${wide ? 'wide' : ''}"><div class="modal-head"><h2>${esc(title)}</h2>${closable ? '<button class="icon-btn modal-x" title="Fermer">✕</button>' : ''}</div><div class="modal-body"></div></div>`;
  const body = back.querySelector('.modal-body');
  if (typeof content === 'string') body.innerHTML = content;
  else if (content) body.appendChild(content);
  document.body.appendChild(back);
  let closed = false;
  const close = (v) => {
    if (closed) return;
    closed = true;
    back.remove();
    document.removeEventListener('keydown', onKey, true);
    if (onClose) onClose(v);
  };
  const onKey = (e) => {
    // (a dialog under another one leaves the key to the one on top)
    if (e.key === 'Escape' && closable && [...document.querySelectorAll('.modal-back')].pop() === back) {
      e.stopImmediatePropagation();
      close();
    }
  };
  document.addEventListener('keydown', onKey, true);
  if (closable) back.querySelector('.modal-x').onclick = () => close();
  return { el: back.querySelector('.modal'), body, close };
}

export function confirmDialog(message, { ok = 'Confirmer', cancel = 'Annuler', danger = false } = {}) {
  return new Promise((resolve) => {
    const m = modal({
      title: 'Confirmation',
      content: `<p>${esc(message)}</p><div class="row end gap"><button class="btn ghost" data-v="0">${esc(cancel)}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-v="1">${esc(ok)}</button></div>`,
      onClose: (v) => resolve(!!v),
    });
    m.body.querySelectorAll('button').forEach((b) => (b.onclick = () => m.close(b.dataset.v === '1')));
  });
}

export function promptDialog(title, value = '') {
  return new Promise((resolve) => {
    const m = modal({
      title,
      content: `<input class="input" style="width:100%" value="${esc(value)}"/><div class="row end gap" style="margin-top:14px"><button class="btn ghost" data-v="0">Annuler</button><button class="btn primary" data-v="1">OK</button></div>`,
      onClose: (v) => resolve(v),
    });
    const inp = m.body.querySelector('input');
    inp.focus();
    inp.select();
    // (a handler that returns false would cancel the key: no letter could be typed)
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') m.close(inp.value);
    };
    m.body.querySelectorAll('button').forEach((b) => (b.onclick = () => m.close(b.dataset.v === '1' ? inp.value : null)));
  });
}

export async function busy(label, fn) {
  const m = modal({ title: label, content: '<div class="spinner"></div>', closable: false });
  try {
    return await fn();
  } finally {
    m.close();
  }
}
