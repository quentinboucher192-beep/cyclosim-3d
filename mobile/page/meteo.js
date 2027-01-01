// « Météo »: the weather box of the application, for any route of the phone.
import { api } from 'src:api.js';
import { state } from 'src:state.js';
import { Route } from 'src:route/route.js';
import { esc, toast } from 'src:ui/dom.js';
import { icon } from 'src:ui/icons.js';
import { fmtKm, fmtNum } from 'src:ui/format.js';
import { weatherBox } from 'src:screens/weatherbox.js';
import { hoverProfile } from './profil.js';

let box = null, turn = 0;
export function dispose() {
  turn++;
  if (box) box.close();
  box = null;
}
const plain = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export async function render(root, asked = null) {
  dispose();
  const mine = turn, list = (await api.routes.list()).sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || (a.source === 'classic' ? 1 : 0) - (b.source === 'classic' ? 1 : 0) || String(b.createdAt).localeCompare(String(a.createdAt)));
  if (mine !== turn) return;
  const id = asked || state.settings.phoneMeteo, on = list.find((r) => r.id === id) || list[0];
  root.innerHTML = `<div class="page-head"><h1>Météo</h1></div>
    <div class="mt-pick"><button class="btn mt-open" type="button" aria-expanded="false">${icon('route', 18)}<span><b>${on ? esc(on.name) : 'Aucun parcours'}</b><small>${on ? `${fmtKm(on.distance)} · ${fmtNum(on.ascent)} m D+` : 'Importez un GPX'}</small></span>${icon('chevron', 16)}</button>
      <button class="btn mt-add" type="button" aria-label="Importer un GPX">${icon('upload', 18)}</button></div>
    <div class="mt-list card" hidden><input class="input" type="search" placeholder="Chercher un parcours…" aria-label="Chercher un parcours"><div></div></div>
    ${on ? '<div class="mt-prof card"><canvas></canvas></div><div class="mt-box"></div>' : '<div class="empty">Importez un fichier GPX : la météo s’affiche pour tout le parcours, heure par heure.</div>'}`;
  const $ = (s) => root.querySelector(s), sheet = $('.mt-list'), field = sheet.querySelector('input'), names = sheet.querySelector('div');
  const paint = () => {
    const q = plain(field.value), see = list.filter((r) => plain(r.name).includes(q)).slice(0, 60);
    names.innerHTML = see.map((r) => `<button type="button" data-id="${esc(r.id)}"${r === on ? ' class="on"' : ''}><b>${r.fav ? '★ ' : ''}${esc(r.name)}</b><small>${fmtKm(r.distance)} · ${fmtNum(r.ascent)} m D+</small></button>`).join('') || '<p class="muted small">Aucun parcours de ce nom.</p>';
    names.querySelectorAll('button').forEach((b) => (b.onclick = () => choose(root, b.dataset.id)));
  };
  $('.mt-open').onclick = (e) => {
    sheet.hidden = !sheet.hidden;
    e.currentTarget.setAttribute('aria-expanded', String(!sheet.hidden));
    if (!sheet.hidden) paint();
  };
  field.oninput = paint;
  $('.mt-add').onclick = () => window.__telephone.gpx();
  if (!on) return;
  const doc = await api.routes.get(on.id);
  if (mine !== turn) return;
  if (!doc) return toast('Parcours introuvable', 'error');
  const route = new Route(doc);
  hoverProfile($('.mt-prof canvas'), route);
  box = weatherBox($('.mt-box'), { use: (got) => choose(root, got.id) });
  box.route(doc, route);
}

async function choose(root, id) {
  state.settings.phoneMeteo = id;
  void state.save();
  await render(root, id);
}
