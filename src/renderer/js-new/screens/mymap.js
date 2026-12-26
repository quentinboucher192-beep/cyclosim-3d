// « Ma carte »: the communes, départements and roads of all my rides.
import { api } from '../api.js';
import { state } from '../state.js';
import { DEPARTMENTS } from '../route/departments.js';
import { SlippyMap, latLonOf } from '../gpxmap/slippy.js';
import { explored, linesOf } from '../stats/trace.js';
import { loadEveryRide } from '../stats/everyride.js';
import { depShapes, drawFrance, inside, joined, townShape } from '../ui/franceart.js';
import { TownLayer, drawTown, holds, outline } from '../ui/townlayer.js';
import { esc, soon, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtKm, fmtNum } from '../ui/format.js';
import { openPhone } from '../ui/phonebox.js';
import { openRideDetails } from './ridedetail.js';
import { voyageBand } from './voyage.js';

const day = dateFormat({ day: 'numeric', month: 'long', year: 'numeric' }), HEAD = '<header class="page-head"><div><h1>Ma carte</h1><p class="muted">Chaque commune que vous traversez à vélo se colorie.</p></div></header>';
const DEP = new Map(DEPARTMENTS.map((d) => [d[0], d]));
const shapes = new Map(); // code -> { polys, rings, box }
let visit = 0, map = null, paper = null;
export function dispose() {
  visit++;
  if (map) map.destroy();
  if (paper) paper.stop();
  map = paper = null;
}

export async function render(root) {
  dispose();
  const mine = visit;
  const metas = await soon(loadEveryRide, root, () => mine === visit, { page: `${HEAD}<div class="spinner"></div><p class="muted center-text" id="upg"></p>`, say: (i, n) => `Lecture des anciennes sorties… ${i} / ${n}` });
  if (mine !== visit) return;
  const book = await api.towns.all();
  if (mine === visit) draw(root, metas, book, mine);
}

// (the same rides as at the last visit: nothing to count again)
let known = { of: '', by: new Map() };
function seen(metas, book, year) {
  const of = metas.map((m) => `${m.id} ${(m.trace || '').length} ${(book.rides[m.id] || []).length} ${m.createdAt}`).join() + Object.keys(book.towns).length;
  if (known.of !== of) known = { of, by: new Map() };
  if (!known.by.has(year)) known.by.set(year, explored(metas, book, year));
  return known.by.get(year);
}

function draw(root, metas, book, mine) {
  const S = state.settings, good = metas.filter((m) => m.trace && !m.sim), years = [...new Set(good.map((m) => new Date(m.createdAt).getFullYear()))].sort((a, b) => b - a);
  if (!good.length) {
    root.innerHTML = `${HEAD}<section class="card pad vo-band" id="voBand"></section><div class="card pad empty">${icon('map', 34)}<p>Votre carte se remplira dès votre première sortie sur un parcours de France.</p><p class="muted small">Les sorties faites avec le simulateur ne comptent pas.</p></div>`;
    void voyageBand(root.querySelector('#voBand'));
    return;
  }
  root.innerHTML = `${HEAD.replace('</header>', `<div class="toolbar"><select class="input" id="myYear" aria-label="Période"><option value="0">Depuis toujours</option>${years.map((y) => `<option>${y}</option>`).join('')}</select><button class="btn" id="myImage">${icon('download')} Enregistrer l’image</button><button class="btn" id="myPhone">${icon('phone')} Sur mon téléphone</button></div></header>`)}
    <section class="card pad vo-band" id="voBand"></section>
    <div class="my-work" id="myWork" hidden></div>
    <div class="my">
      <div class="my-map"><canvas id="myCv" tabindex="0" aria-label="Carte des communes traversées"></canvas>
        <div class="seg my-base" id="myBase">${[['none', 'Sombre'], ['plan', 'Plan'], ['photo', 'Satellite']].map(([v, n]) => `<button data-v="${v}">${n}</button>`).join('')}</div>
        <div class="my-zoom"><button class="icon-btn" data-z="1" title="Zoomer">+</button><button class="icon-btn" data-z="-1" title="Dézoomer">−</button><button class="icon-btn" id="myAll" title="Toute la France">${icon('expand', 16)}</button><button class="icon-btn" id="myFit" title="Mes communes">${icon('target', 16)}</button></div>
        <div class="my-tip" id="myTip" hidden></div><div class="my-ign">© IGN</div></div>
      <aside class="my-side" id="mySide"></aside>
    </div>`;
  void voyageBand(root.querySelector('#voBand'));
  const $ = (q) => root.querySelector(q), cv = $('#myCv'), tip = $('#myTip');
  let year = 0, x = null, towns = [], picked = null, over = null;
  const base = () => (S.myMap === 'plan' || S.myMap === 'photo' ? S.myMap : 'none');

  function gather() {
    x = seen(metas, book, year);
    towns = x.towns.map((t) => {
      if (!shapes.has(t.code)) shapes.set(t.code, outline(t.polys));
      return { ...t, ...shapes.get(t.code) };
    });
    paper.set({ towns, lines: x.lines, deps: x.deps });
    over = over && towns.find((t) => t.code === over.code) || null;
    if (picked && picked.code) picked = towns.find((t) => t.code === picked.code) || null;
    side();
    if (map) map.draw();
  }
  const LIT = { fill: 'rgba(255,190,140,.8)', stroke: '#ffe0c8', width: 1.4 };
  function layer(c, m) {
    paper.show(c, m);
    const w = m.view();
    c.lineJoin = 'round';
    for (const t of new Set([picked, over])) if (t && t.rings && inside(t.box, w)) drawTown(c, m, t, LIT);
  }
  // how many of the rides are here, and why the others are not
  function counted() {
    const all = metas.filter((m) => !year || new Date(m.createdAt).getFullYear() === year), n = all.filter((m) => m.trace && !m.sim).length, sim = all.filter((m) => m.sim).length, blind = all.length - n - sim, out = [];
    if (sim) out.push(`${sim} faite${sim > 1 ? 's' : ''} avec le simulateur`);
    if (blind) out.push(`${blind} sans tracé GPS`);
    return `${fmtNum(n)} sortie${n > 1 ? 's' : ''} sur ${fmtNum(all.length)} ${n > 1 ? 'sont' : 'est'} sur cette carte, celles de l’Historique et de Mon plan réunies${out.length ? `. Il manque ${out.join(' et ')}` : ''}. Seules les communes de France se colorient.`;
  }
  function side() {
    const mineAll = metas.filter((m) => !year || new Date(m.createdAt).getFullYear() === year), real = mineAll.filter((m) => !m.sim), ridden = { m: real.reduce((s, m) => s + (m.distance || 0), 0), n: real.length, sim: mineAll.length - real.length };
    const n = towns.length, metro = [...x.deps.keys()].filter((d) => d.length === 2).length;
    const lately = [...towns].sort((a, b) => new Date(b.first) - new Date(a.first)).slice(0, 6), often = [...towns].sort((a, b) => b.rides.length - a.rides.length)[0];
    const list = [...x.deps].map(([code, k]) => ({ code, k, name: (DEP.get(code) || [])[1] || code, many: (DEP.get(code) || [])[2] || k })).sort((a, b) => b.k - a.k);
    $('#mySide').innerHTML = `<div class="my-big"><b>${fmtNum(n)}</b><span>${n > 1 ? 'communes traversées' : 'commune traversée'}</span></div>
      <div class="my-two"><div class="my-all" id="myKm" title="Toutes les sorties de l’Historique et de Mon plan, même sans tracé GPS${ridden.sim ? '. Celles du simulateur ne comptent pas' : ''}"><b>${fmtKm(ridden.m, 0)}</b><span>roulés au total${year ? ` en ${year}` : ''}, en ${fmtNum(ridden.n)} sortie${ridden.n > 1 ? 's' : ''}</span></div><div><b>${metro}<small> / 96</small></b><span>départements</span></div><div><b>${fmtKm(x.road, 0)}</b><span>de routes différentes</span></div></div>
      ${picked ? `<div class="my-one"><button class="icon-btn" id="myNo" title="Fermer">${icon('x', 14)}</button><h3>${esc(picked.name)}</h3><p class="muted small">${esc((DEP.get(picked.dep) || [])[1] || picked.dep)} · ${fmtNum(picked.people)} habitants<br>Première fois le ${day(new Date(picked.first))}</p>${picked.rides.slice(-5).reverse().map((m) => `<button class="my-ride" data-ride="${esc(m.id)}"><span>${esc(m.name)}</span><small>${day(new Date(m.createdAt))} · ${fmtKm(m.distance, 1)}</small></button>`).join('')}${picked.rides.length > 5 ? `<p class="muted small">et ${picked.rides.length - 5} de plus</p>` : ''}</div>` : `<p class="muted small my-hint">Cliquez sur une commune pour revoir les sorties qui y passent.${often && often.rides.length > 1 ? ` La plus fréquentée : <b>${esc(often.name)}</b>, ${often.rides.length} sorties.` : ''}</p>`}
      ${list.length ? `<h3>Vos départements</h3>${list.map((d) => `<button class="my-dep" data-dep="${esc(d.code)}"><span>${esc(d.name)}</span><b>${d.k} <small>/ ${fmtNum(d.many)}</small></b><i><u style="width:${Math.max(1.5, (100 * d.k) / d.many).toFixed(1)}%"></u></i></button>`).join('')}` : ''}
      ${lately.length ? `<h3>Dernières découvertes</h3>${lately.map((t) => `<button class="my-ride" data-town="${esc(t.code)}"><span>${esc(t.name)}</span><small>${day(new Date(t.first))}</small></button>`).join('')}` : ''}
      <p class="muted tiny" id="myCount">${counted()}</p>`;
  }
  $('#mySide').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'myNo') pick(null);
    else if (b.dataset.ride) void openRideDetails(b.dataset.ride, () => mine === visit && render(root));
    else if (b.dataset.town) pick(towns.find((t) => t.code === b.dataset.town), true);
    else if (b.dataset.dep) {
      const d = depShapes().find((q) => q.code === b.dataset.dep), its = towns.filter((t) => t.dep === b.dataset.dep);
      map.fit(d ? d.box : joined(its), 30);
    }
  };
  function pick(t, go = false) {
    picked = t;
    side();
    if (t && go) {
      const [la, lo] = latLonOf((t.box[0] + t.box[2]) / 2, (t.box[1] + t.box[3]) / 2);
      map.go(la, lo, Math.max(map.z, 10.5));
    } else map.draw();
  }

  paper = new TownLayer(() => map && map.draw());
  map = new SlippyMap(cv, { over: layer, base: base() });
  const bases = () => root.querySelectorAll('#myBase button').forEach((b) => b.classList.toggle('on', b.dataset.v === base()));
  $('#myBase').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    S.myMap = b.dataset.v;
    void state.save();
    map.setBase(base());
    bases();
  };
  bases();
  const mineBox = () => {
    const b = joined(towns), least = 0.0012, u = (b[0] + b[2]) / 2, v = (b[1] + b[3]) / 2, a = Math.max(least, b[2] - b[0]) / 2, h = Math.max(least, b[3] - b[1]) / 2;
    return [u - a, v - h, u + a, v + h];
  };
  const fit = () => (towns.length ? map.fit(mineBox(), 40) : map.fit(joined(depShapes()), 20));
  $('#myFit').onclick = fit;
  $('#myAll').onclick = () => map.fit(joined(depShapes()), 20);
  root.querySelectorAll('.my-zoom [data-z]').forEach((b) => (b.onclick = () => map.zoom(+b.dataset.z)));
  const hit = (px, py) => {
    const [u, v] = map.at(px, py);
    return towns.find((t) => holds(t, u, v)) || null;
  };
  let drag = null, tipWide = 0;
  const at = (e) => {
    const r = cv.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  cv.onpointerdown = (e) => {
    drag = { at: at(e), far: 0 };
    cv.setPointerCapture(e.pointerId);
  };
  cv.onpointermove = (e) => {
    const p = at(e);
    if (drag) {
      drag.far += Math.hypot(p[0] - drag.at[0], p[1] - drag.at[1]);
      if (drag.far > 4) map.pan(p[0] - drag.at[0], p[1] - drag.at[1]);
      drag.at = p;
      tip.hidden = true;
      return;
    }
    const t = hit(...p), other = t !== over;
    if (other) (over = t), map.draw();
    cv.style.cursor = t ? 'pointer' : 'grab';
    tip.hidden = !t;
    if (!t) return;
    if (other || !tipWide) {
      tip.innerHTML = `<b>${esc(t.name)}</b><span>${t.rides.length} sortie${t.rides.length > 1 ? 's' : ''}</span>`;
      tipWide = tip.offsetWidth;
    }
    tip.style.left = `${Math.min(p[0] + 14, map.w - tipWide - 8)}px`;
    tip.style.top = `${Math.max(8, p[1] - 44)}px`;
  };
  cv.onpointerup = (e) => {
    const d = drag;
    drag = null;
    if (d && d.far <= 4) pick(hit(...at(e)));
  };
  cv.onpointercancel = () => (drag = null);
  cv.onpointerleave = () => {
    tip.hidden = true;
    if (over) (over = null), map.draw();
  };
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    map.zoom(-e.deltaY / 300, ...at(e));
  }, { passive: false });
  $('#myYear').onchange = (e) => {
    year = +e.target.value;
    gather();
    fit();
  };
  const save = async () => {
    const c = document.createElement('canvas');
    c.width = 1080;
    c.height = 1350;
    drawFrance(c.getContext('2d'), { towns: towns.map((t) => ({ ...t, ...townShape(t.polys) })), deps: x.deps, road: x.road, when: year ? `Année ${year}` : `Au ${day(new Date())}`, name: ((n) => (n === 'Cycliste' ? '' : n))((S.profile.name || '').trim()) });
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.93));
    return api.photos.story(`Ma carte ${year || ''}`.trim(), new Uint8Array(await blob.arrayBuffer()));
  };
  const press = (q, then) => ($(q).onclick = () => save().then(then, (e) => toast(e.message, 'error', 8000)));
  press('#myImage', (f) => toast('Image enregistrée ✓', 'ok', 8000, { label: 'Ouvrir le dossier', run: () => api.shell.reveal(f) }));
  press('#myPhone', (f) => openPhone(f));
  gather();
  fit();

  // the rides whose communes are not known yet, the last ones first
  let later = 0;
  async function learn() {
    clearTimeout(later);
    const part = new Set(book.part || []), todo = good.filter((m) => !book.rides[m.id] || part.has(m.id)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)), box = $('#myWork');
    let had = towns.length > 0, drawn = 0, lost = 0, row = 0, why = '';
    for (const [i, m] of todo.entries()) {
      if (mine !== visit) return;
      box.hidden = false;
      box.innerHTML = `<div class="spinner sm"></div><span>Recherche des communes de vos sorties… ${i + 1} / ${todo.length}</span><i><u style="width:${((100 * i) / todo.length).toFixed(1)}%"></u></i>`;
      try {
        const r = await api.towns.ride(m.id, linesOf(m.trace));
        book.rides[m.id] = r.codes;
        Object.assign(book.towns, r.towns); // (the new ones, with their outline)
        if (r.codes.some((c) => !book.towns[c])) Object.assign(book.towns, (await api.towns.all()).towns);
        if (mine !== visit) return;
        book.part = (book.part || []).filter((id) => id !== m.id);
        if (r.lost) (book.part.push(m.id), lost++, row++, (why = r.lost));
        else row = 0;
        if (row > 2) return missing(todo.length - i + lost - 1, why, false); // (the service is down)
      } catch (e) {
        console.warn('communes', e.message || e);
        if (mine !== visit) return;
        return missing(todo.length - i, e.message || String(e), true);
      }
      if (performance.now() - drawn > 1500 || i === todo.length - 1) {
        gather();
        if (!had && towns.length) (had = true), fit();
        drawn = performance.now();
      }
      if (i === todo.length - 1) (box.hidden = true), fit();
    }
    if (lost) missing(lost, why, false);
  }
  // Some communes are still unknown: which side is silent, and it is tried again by itself
  function missing(n, why, all) {
    const box = $('#myWork'), rides = `${n} sortie${n > 1 ? 's' : ''}`, off = navigator.onLine === false || /ERR_(INTERNET|NAME_NOT|NETWORK_CH|ADDRESS_UN)/.test(why), code = (/HTTP \d+/.exec(why) || /ERR_\w+/.exec(why) || [/timeout|abort/i.test(why) ? 'trop long à répondre' : ''])[0];
    box.hidden = false;
    box.innerHTML = `<span title="${esc(why)}">${off ? `Pas de connexion pour l’instant : les communes de ${rides} seront cherchées dès son retour.` : `Le service de cartes de l’IGN ne répond pas bien en ce moment${code ? ` (${esc(code)})` : ''} : il manque des communes pour ${rides}. Votre connexion n’est pas en cause, un nouvel essai se fera tout seul.`}</span><button class="btn sm">Réessayer</button>`;
    box.querySelector('button').onclick = () => void learn();
    clearTimeout(later);
    later = setTimeout(() => mine === visit && void learn(), all ? 30000 : 90000);
  }
  void learn();
}
