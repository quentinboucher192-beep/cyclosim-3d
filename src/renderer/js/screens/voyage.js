// « Le grand voyage »: its band in « Ma carte », its window, and the real road to ride next.
import { api } from '../api.js';
import { state } from '../state.js';
import { VOYAGES } from '../route/voyages.js';
import { DEPARTMENTS } from '../route/departments.js';
import { SlippyMap } from '../gpxmap/slippy.js';
import { movedBy, nextRoad, riddenSince, voyageOf, weekly, whereAmI } from '../stats/voyage.js';
import { loadRideMetas } from '../stats/records.js';
import { boxOf, drawHeights, drawVoyage, pane, voyageCard } from '../ui/voyageart.js';
import { fitCanvas } from '../ui/charts.js';
import { confirmDialog, esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtNum } from '../ui/format.js';
import { openPhone } from '../ui/phonebox.js';
import { saveRouteFromPoints } from './routes.js';
import { openSetup } from './setup.js';

const long = dateFormat({ day: 'numeric', month: 'long', year: 'numeric' }), day = (d) => long(d).replace(/^1 /, '1er '), DEP = new Map(DEPARTMENTS.map((d) => [d[0], d[1]]));
const sentOf = () => (state.settings.ftpPlan && state.settings.ftpPlan.sent) || [], going = () => state.settings.voyage && state.settings.voyage.id && VOYAGES.some((v) => v.id === state.settings.voyage.id) ? state.settings.voyage : null;
const past = () => (state.settings.voyage && state.settings.voyage.done) || [];
const kms = (v) => `${fmtNum(v, v < 10 ? 1 : 0)} km`, now = () => new Date();
const placeOf = (w) => `${esc(w.town)}${DEP.get(w.dep) ? ` <small class="muted">${esc(DEP.get(w.dep))}</small>` : ''}`;

export async function voyageBand(el) {
  const go = going(), rides = await loadRideMetas();
  if (!el.isConnected) return;
  if (!go) el.innerHTML = `<div class="grow"><b>Le grand voyage</b><span class="muted small">Traversez la France pour de vrai : chaque kilomètre roulé, ici ou dehors, vous avance sur la carte.</span></div><button class="btn primary" id="voGo">${icon('map')} Choisir un voyage</button>`;
  else {
    const V = voyageOf(VOYAGES.find((v) => v.id === go.id)), w = whereAmI(go, V, rides, sentOf(), now());
    el.innerHTML = `<div class="grow"><b>${esc(V.name)}</b><span class="muted small">${w.done ? `Vous êtes au bout : ${kms(V.km)} !` : `Vous êtes à ${esc(w.town)}${w.next ? ` · ${esc(w.next.name)} dans ${kms(w.next.left)}` : ''}`}</span></div>
      <div class="vo-bar" title="${kms(w.km)} sur ${kms(V.km)}"><i style="width:${(w.share * 100).toFixed(1)}%"></i></div><b class="vo-part">${fmtNum(w.km)} <small class="muted">/ ${kms(V.km)}</small></b><button class="btn primary" id="voGo">${icon('map')} Voir le voyage</button>`;
  }
  el.querySelector('#voGo').onclick = () => openVoyage(() => el.isConnected && voyageBand(el));
}

export async function openVoyage(onChange = () => {}) {
  const rides = await loadRideMetas();
  if (going()) inside(rides, onChange);
  else choose(rides, onChange);
}

function choose(rides, onChange) {
  const Y = now().getFullYear(), first = rides.filter((m) => !m.sim).reduce((a, m) => (!a || m.createdAt < a ? m.createdAt : a), null), midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const starts = [['now', 'À partir de maintenant', midnight.toISOString()], ['year', `Depuis le 1er janvier ${Y}`, new Date(Y, 0, 1).toISOString()], ...(first && new Date(first).getFullYear() < Y ? [['all', 'Depuis votre première sortie', new Date(new Date(first).setHours(0, 0, 0, 0)).toISOString()]] : [])];
  const had = (s) => (s[0] === 'now' ? 0 : riddenSince(rides, sentOf(), s[2])), week = weekly(rides, sentOf(), now());
  let pick = 'alpes', from = 'now';
  const m = modal({
    title: 'Le grand voyage', wide: true,
    content: `<p class="muted">De vraies routes, de vraies communes. Vos sorties sur home trainer et celles du dehors (Strava ou envoyées au plan) vous font avancer ; pas celles du simulateur.</p>
      <div class="vo-list"></div>
      <h3>Compter vos kilomètres</h3><div class="seg vo-from">${starts.map((s) => `<button data-f="${s[0]}">${s[1]}${had(s) ? ` · ${kms(had(s))}` : ''}</button>`).join('')}</div>
      <div class="row between wrap gap" style="margin-top:16px"><span class="muted small" id="voSay"></span><button class="btn primary" id="voStart">${icon('flag')} Partir</button></div>`,
  });
  const $ = (q) => m.body.querySelector(q), box = $('.vo-list');
  box.innerHTML = VOYAGES.map((v) => `<button class="vo-card" data-id="${v.id}"><canvas></canvas><b>${esc(v.name)}</b><span class="muted small">${esc(v.text)}</span><small>${fmtNum(v.km)} km · ${fmtNum(v.up)} m de montée${past().some((p) => p.id === v.id) ? ' · déjà fait ✓' : ''}</small></button>`).join('');
  const draw = () => {
    const s = starts.find((q) => q[0] === from), V = voyageOf(VOYAGES.find((v) => v.id === pick)), left = V.km - had(s);
    box.querySelectorAll('.vo-card').forEach((b) => b.classList.toggle('on', b.dataset.id === pick));
    m.body.querySelectorAll('.vo-from button').forEach((b) => b.classList.toggle('on', b.dataset.f === from));
    $('#voSay').textContent = left <= 0 ? 'Vos kilomètres vous y mènent déjà jusqu’au bout.' : week > 1 ? `Au rythme de vos six dernières semaines (${kms(week)} par semaine) : environ ${Math.max(1, Math.round(left / week))} semaine${Math.round(left / week) > 1 ? 's' : ''}.` : '';
  };
  box.querySelectorAll('.vo-card').forEach((b) => {
    const { w, h, dpr } = fitCanvas(b.querySelector('canvas')), V = voyageOf(VOYAGES.find((v) => v.id === b.dataset.id)), c = b.querySelector('canvas').getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    drawVoyage(c, pane([0, 0, w, h], [0.4855, 0.3339, 0.5272, 0.3745], 6 * dpr), V, null, { width: 2.4 * dpr, names: false });
    b.onclick = () => ((pick = b.dataset.id), draw());
  });
  m.body.querySelectorAll('.vo-from button').forEach((b) => (b.onclick = () => ((from = b.dataset.f), draw())));
  $('#voStart').onclick = async () => {
    const s = starts.find((q) => q[0] === from);
    state.settings.voyage = { id: pick, from: s[2], base: s[0] === 'now' ? riddenSince(rides, sentOf(), s[2]) : 0, done: past() };
    await state.save();
    onChange();
    m.close();
    inside(rides, onChange);
  };
  draw();
}

function inside(rides, onChange) {
  const go = going(), V = voyageOf(VOYAGES.find((v) => v.id === go.id)), w = whereAmI(go, V, rides, sentOf(), now()), S = state.settings, left = V.km - w.km;
  let map = null, closed = false, far = 20;
  const m = modal({
    title: V.name, wide: true, onClose: () => {
      closed = true;
      if (map) map.destroy();
    },
    content: `<div class="vo-in"><div class="vo-map"><canvas id="voCv" tabindex="0" aria-label="Carte du voyage"></canvas><div class="seg my-base">${[['none', 'Sombre'], ['plan', 'Plan'], ['photo', 'Satellite']].map(([v, n]) => `<button data-v="${v}">${n}</button>`).join('')}</div>
        <div class="my-zoom"><button class="icon-btn" data-z="1" title="Zoomer">+</button><button class="icon-btn" data-z="-1" title="Dézoomer">−</button><button class="icon-btn" id="voMe" title="Où je suis">${icon('pin', 15)}</button><button class="icon-btn" id="voAll" title="Tout le voyage">${icon('map', 15)}</button></div><div class="my-ign">© IGN</div></div>
      <aside class="vo-side"><div class="my-big"><b>${fmtNum(w.km)}<small> / ${kms(V.km)}</small></b><span>${w.done ? `Arrivé${w.at ? ` le ${day(new Date(w.at))}` : ''} !` : `depuis le ${day(new Date(go.from))}`}</span></div>
        ${w.done ? `<p>${fmtNum(w.towns)} communes, ${fmtNum(V.up)} m de montée : le voyage est fait. Bravo !</p>` : `<div class="vo-at"><span class="muted small">Vous êtes à</span><b>${placeOf(w)}</b></div>
        ${w.next ? `<div class="vo-at"><span class="muted small">Prochaine étape, dans ${kms(w.next.left)}</span><b>${esc(w.next.name)}${w.next.alt ? ` <small class="muted">${fmtNum(w.next.alt)} m</small>` : ''}</b></div>` : ''}
        ${w.arrival ? `<p class="muted small">À votre rythme (${kms(w.pace)} par semaine), l’arrivée serait vers le ${day(w.arrival)}.</p>` : ''}`}
        <ol class="vo-steps">${V.places.map((p) => `<li class="${p.km <= w.km + 0.05 ? 'on' : ''}"><span>${esc(p.name)}${p.alt ? ` <small class="muted">${fmtNum(p.alt)} m</small>` : ''}</span><small class="muted">${kms(p.km)}</small></li>`).join('')}</ol></aside></div>
      <canvas class="vo-prof" id="voPr"></canvas>
      ${w.done ? '' : `<div class="vo-next"><div class="grow"><b>Rouler la suite pour de vrai</b><span class="muted small">Le logiciel retrouve la vraie route à partir de ${esc(w.town)}, avec son relief, et l’ajoute à vos parcours.</span></div><div class="seg" id="voFar">${[10, 20, 30, 40].filter((k) => k < left + 8).map((k) => `<button data-k="${k}">${k} km</button>`).join('') || `<button data-k="${Math.ceil(left)}">${Math.ceil(left)} km</button>`}</div><button class="btn primary" id="voRide">${icon('play')} Préparer la route</button></div>`}
      <div class="row between wrap gap" style="margin-top:14px"><button class="btn ghost" id="voStop">${w.done ? `${icon('flag')} Repartir pour un autre voyage` : 'Abandonner ce voyage'}</button><div class="row gap wrap"><button class="btn" id="voImage">${icon('download')} Image à partager</button><button class="btn" id="voPhone">${icon('phone')} Sur mon téléphone</button></div></div>`,
  });
  const $ = (q) => m.body.querySelector(q), base = () => (S.myMap === 'plan' || S.myMap === 'photo' ? S.myMap : 'none');
  map = new SlippyMap($('#voCv'), { over: (c, k) => drawVoyage(c, k, V, w, { light: k.base !== 'none', land: k.base === 'none' }), base: base() });
  const all = () => map.fit(boxOf(V), 46);
  all();
  const bases = () => m.body.querySelectorAll('.my-base button').forEach((b) => b.classList.toggle('on', b.dataset.v === base()));
  bases();
  m.body.querySelectorAll('.my-base button').forEach((b) => (b.onclick = () => {
    S.myMap = b.dataset.v;
    void state.save();
    map.setBase(base());
    bases();
  }));
  m.body.querySelectorAll('[data-z]').forEach((b) => (b.onclick = () => map.zoom(+b.dataset.z)));
  $('#voAll').onclick = all;
  $('#voMe').onclick = () => map.go(w.pos[0], w.pos[1], 11);
  const cv = $('#voCv'), at = (e) => [e.clientX - cv.getBoundingClientRect().left, e.clientY - cv.getBoundingClientRect().top];
  let drag = null;
  cv.onpointerdown = (e) => {
    drag = at(e);
    cv.setPointerCapture(e.pointerId);
  };
  cv.onpointermove = (e) => {
    if (!drag) return;
    const p = at(e);
    map.pan(p[0] - drag[0], p[1] - drag[1]);
    drag = p;
  };
  cv.onpointerup = cv.onpointercancel = () => (drag = null);
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    map.zoom(e.deltaY < 0 ? 0.5 : -0.5, ...at(e));
  }, { passive: false });
  const pr = $('#voPr'), size = fitCanvas(pr), pc = pr.getContext('2d');
  pc.setTransform(1, 0, 0, 1, 0, 0);
  drawHeights(pc, 0, 0, size.w, size.h, V, w);
  const on = $('.vo-steps li:not(.on)');
  if (on) on.parentElement.scrollTop = Math.max(0, on.offsetTop - on.parentElement.offsetTop - 60);

  const picture = async () => {
    const c = document.createElement('canvas');
    c.width = 1080;
    c.height = 1350;
    voyageCard(c.getContext('2d'), V, w, { when: day(now()), name: S.profile.name === 'Cycliste' ? '' : (S.profile.name || '').trim() });
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.93));
    return api.photos.story(`Grand voyage ${V.name}`, new Uint8Array(await blob.arrayBuffer()));
  };
  const press = (q, then) => ($(q).onclick = () => picture().then(then, (e) => toast(esc(e.message), 'error', 8000)));
  press('#voImage', (f) => toast('Image enregistrée ✓', 'ok', 8000, { label: 'Ouvrir le dossier', run: () => api.shell.reveal(f) }));
  press('#voPhone', (f) => openPhone(f));
  $('#voStop').onclick = async () => {
    if (!w.done && !(await confirmDialog(`Abandonner « ${esc(V.name)} » après ${kms(w.km)} ? Vos sorties ne changent pas.`, { ok: 'Abandonner', danger: true }))) return;
    S.voyage = { id: null, done: w.done ? [...past(), { id: V.id, from: go.from, at: w.at && new Date(w.at).toISOString() }] : past() };
    await state.save();
    onChange();
    m.close();
    choose(rides, onChange);
  };
  if (w.done) return;
  const far0 = m.body.querySelectorAll('#voFar button');
  if (![...far0].some((b) => +b.dataset.k === far)) far = +far0[far0.length - 1].dataset.k;
  const mark = () => far0.forEach((b) => b.classList.toggle('on', +b.dataset.k === far));
  far0.forEach((b) => (b.onclick = () => ((far = +b.dataset.k), mark())));
  mark();
  $('#voRide').onclick = async (e) => {
    const b = e.currentTarget, was = b.innerHTML;
    b.disabled = true;
    b.textContent = 'Je cherche la route…';
    try {
      const mark = `${V.id}-${w.i}-${far}`, had = (await api.routes.list()).find((r) => r.voyage === mark);
      let id = had && had.id;
      if (!id) {
        const r = await nextRoad(V, w.i, far, { ask: (pts) => api.roads.loop(pts), heights: (pts) => api.roads.altitudes(pts.map((p) => [p[0], p[1]])) });
        if (closed) return;
        const { doc } = await saveRouteFromPoints(r.name, r.pts, 'gpx');
        id = doc.id;
        await api.routes.patchMeta(id, { voyage: mark });
      }
      m.close();
      await openSetup(id);
    } catch (err) {
      console.warn('voyage', err);
      if (closed) return;
      toast('La route n’a pas pu être cherchée : vérifiez la connexion Internet, puis réessayez.', 'error', 8000);
      b.disabled = false;
      b.innerHTML = was;
    }
  };
}

// At the end of a ride
export async function voyageSays(meta) {
  const go = going();
  if (!go || meta.sim) return;
  const V = voyageOf(VOYAGES.find((v) => v.id === go.id)), got = movedBy(go, V, [...(await loadRideMetas()).filter((m) => m.id !== meta.id), meta], sentOf(), meta.id, now());
  if (!got) return;
  if (got.done) return void toast(`${esc(V.name)} : vous êtes au bout des ${kms(V.km)} ! À voir dans « Ma carte ».`, 'ok', 20000);
  toast(`Grand voyage : + ${kms(got.km)}${got.places.length ? `, ${got.places.length > 1 ? 'étapes passées' : 'étape passée'} : ${got.places.slice(0, 3).map(esc).join(', ')}` : ''}. Vous êtes à ${esc(got.town)}${got.next ? `, ${esc(got.next.name)} est à ${kms(got.next.left)}` : ''}.`, 'ok', 14000);
}
