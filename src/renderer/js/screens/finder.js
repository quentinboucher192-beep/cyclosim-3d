// « Quoi de neuf ? » after an update, and the quick search (Ctrl+K): functions, screens, routes, rides.
import { api } from '../api.js';
import { planRides } from '../stats/everyride.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { FAMILIES, FEATURES, match, since } from '../ui/features.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtDate, fmtKm } from '../ui/format.js';
import { openPhone } from '../ui/phonebox.js';

let trip = 0;
/** Goes to a function: its screen, then its place, framed for a moment, or its window */
export async function goTo(q) {
  const mine = ++trip;
  if (q.run === 'phone') return void openPhone();
  if (!q.tab) return;
  await app.navigate(q.tab);
  const want = q.press || q.at;
  if (!want) return;
  for (let i = 0; i < 80 && mine === trip; i++) {
    const el = document.querySelector(`#main ${want}`);
    if (el && !el.hidden && el.getClientRects().length) {
      if (q.press) return void el.click();
      // (a checkbox: its line)
      const box = el.matches('input') ? el.closest('label') || el : el;
      box.scrollIntoView({ block: 'center' });
      box.classList.add('here');
      setTimeout(() => box.classList.remove('here'), 2600);
      return;
    }
    await new Promise((ok) => setTimeout(ok, 100));
  }
}

const card = (q) => `<div class="nw-card"><div class="nw-top">${icon(q.icon, 18)}<b>${esc(q.name)}</b></div><p class="muted small">${esc(q.text)}</p>${q.tab || q.run ? `<button class="btn sm" data-f="${FEATURES.indexOf(q)}">Essayer</button>` : ''}</div>`;
export function openNews(list = FEATURES) {
  const m = modal({
    title: list.length === FEATURES.length ? 'Tout ce que fait CycloSim 3D' : 'Quoi de neuf ?', wide: true,
    content: `<div class="nw"><p class="muted">${list.length === FEATURES.length ? '' : `${list.length > 1 ? `${list.length} nouveautés` : 'Une nouveauté'} depuis votre dernière visite. `}Pour retrouver une fonction, un parcours ou une sortie à tout moment : la loupe en haut à gauche, ou <span class="keys"><kbd>Ctrl</kbd> + <kbd>K</kbd></span>.</p>
      ${Object.entries(FAMILIES).map(([k, n]) => [n, list.filter((q) => q.f === k)]).filter(([, l]) => l.length).map(([n, l]) => `<h3>${n}</h3><div class="nw-list">${l.map(card).join('')}</div>`).join('')}</div>`,
  });
  m.body.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => {
    m.close();
    void goTo(FEATURES[+b.dataset.f]);
  }));
}

// Once per version. A new rider discovers the application by using it.
export async function offerNews() {
  const S = state.settings, was = S.newsSeen || '1.11.0', list = since(was, app.version);
  if (S.newsSeen === app.version) return;
  S.newsSeen = app.version;
  await state.save();
  if (!list.length) return;
  if (list.length < 3 || document.querySelector('.modal-back')) toast(list.length > 1 ? `${list.length} nouveautés dans cette version.` : `Nouveau : ${list[0].name}.`, 'info', 20000, { label: 'Voir', run: () => openNews(list) });
  else openNews(list);
}

let open = null;
export async function openFinder(tabs) {
  if (open) return void open.body.querySelector('input').focus();
  const m = (open = modal({
    title: 'Rechercher', onClose: () => (open = null),
    content: '<div class="fd"><input class="input" type="search" id="fdQ" placeholder="Une fonction, un parcours, une sortie…" autocomplete="off" aria-label="Rechercher" role="combobox" aria-expanded="true" aria-controls="fdList"><div id="fdList" role="listbox"></div><div class="row between wrap gap"><span class="muted small">Flèches puis Entrée pour ouvrir</span><button class="btn sm" id="fdAll">Tout ce que fait le logiciel</button></div></div>',
  }));
  const input = m.body.querySelector('#fdQ'), box = m.body.querySelector('#fdList');
  const funcs = [...tabs.map((t) => ({ name: t.label, more: 'onglet', icon: t.icon, kind: 'Onglet', go: () => app.navigate(t.id) })),
    ...FEATURES.filter((f) => f.tab || f.run).map((f) => ({ name: f.name, more: `${f.words || ''} ${f.text}`, icon: f.icon, kind: FAMILIES[f.f], go: () => goTo(f) }))];
  let routes = [], rides = [], list = [], sel = 0;
  const draw = () => {
    const t = input.value;
    // (a function named like its tab is there once)
    list = t.trim() ? [...match(funcs, t, 6).filter((q, i, l) => l.findIndex((x) => x.name === q.name) === i), ...match(routes, t, 5), ...match(rides, t, 5)] : funcs.slice(0, tabs.length);
    sel = 0;
    box.innerHTML = list.length ? list.map((q, i) => `<button class="fd-row" role="option" data-i="${i}">${icon(q.icon, 16)}<span>${esc(q.name)}</span><small class="muted">${esc(q.kind)}</small></button>`).join('') : '<p class="muted center-text">Rien de ce nom.</p>';
    show();
  };
  const show = () => box.querySelectorAll('.fd-row').forEach((b, i) => {
    b.classList.toggle('on', i === sel);
    b.setAttribute('aria-selected', i === sel);
    if (i === sel) b.scrollIntoView({ block: 'nearest' });
  });
  const go = (q) => {
    if (!q) return;
    m.close();
    void q.go();
  };
  input.oninput = draw;
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sel = Math.max(0, Math.min(list.length - 1, sel + (e.key === 'ArrowDown' ? 1 : -1)));
      show();
    } else if (e.key === 'Enter') go(list[sel]);
  };
  box.onclick = (e) => {
    const b = e.target.closest('.fd-row');
    if (b) go(list[+b.dataset.i]);
  };
  m.body.querySelector('#fdAll').onclick = () => {
    m.close();
    openNews();
  };
  draw();
  input.focus();
  const [r, mine] = await Promise.all([api.routes.list(), api.rides.list()]), h = [...mine, ...(await planRides(mine).catch(() => []))].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  if (open !== m) return;
  routes = r.map((q) => ({ name: q.name, more: 'parcours', icon: 'map', kind: `Parcours · ${fmtKm(q.distance)}`, go: async () => (await import('./setup.js')).openSetup(q.id) }));
  rides = h.map((q) => ({ name: q.name, more: `sortie ${q.routeName || ''} ${fmtDate(q.createdAt)} ${(q.note && q.note.text) || ''}`, icon: 'clock', kind: fmtDate(q.createdAt), go: async () => (await import('./ridedetail.js')).openRideDetails(q.id) }));
  // (the climbs that are not in the library yet)
  const { COLS, nameOf } = await import('../route/cols.js'), own = new Set(r.map((q) => q.classic));
  routes = [...routes, ...COLS.filter((c) => !own.has(c.id)).map((c) => ({ name: nameOf(c), more: `col ${c.massif}`, icon: 'mountain', kind: `Col · ${fmtKm(c.km * 1000)} à ${String(c.avg).replace('.', ',')} %`, go: async () => (await import('./setup.js')).openSetup(await (await import('./routes.js')).climbRoute(c.id)) }))];
  if (input.value.trim()) draw();
}
