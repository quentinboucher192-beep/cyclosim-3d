// "Segments" screen: the portions of road the rider defined on their GPX, and
// their best passages over all the rides: raw W/kg, average speed, average
// power.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { esc, toast, confirmDialog, promptDialog } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum, fmtTime, fmtKg, dateFormat } from '../ui/format.js';
import { drawProfile, fitCanvas, gradeColor } from '../ui/charts.js';
import { attachProfileHover, miniToProfile } from '../ui/profilehover.js';
import { loadRideMetas } from '../stats/records.js';
import { RANKS, rankEfforts } from '../stats/segments.js';
import { favourSegment, listSegments, renameSegment, removeSegment, refreshRelief, updateEfforts, withRides, leaveOut } from '../stats/segmentlib.js';
import { outsideRuns, searchStrava } from '../stats/outside.js';
import { FEW, KINDS, SORTS, arrange, factsOf } from '../stats/segmentview.js';
import { state } from '../state.js';
import { openSegmentEditor } from './segmentedit.js';
import { rideSegment } from './segmentride.js';
import { openRideDetails } from './ridedetail.js';
import { MOST } from '../stats/compare.js';
import { againHtml, CardCurves, guess, passageOf } from './segmentcurves.js';
import * as group from '../cloud/group.js';
import { openShareSegments, podium } from './clansegs.js';

const TOP = 5; // passages shown before "all of them"
let rank = 'wkg';
const opened = new Set(); // cards that show all their passages
const offShown = new Set(); // cards that show the passages left out
const unfolded = new Map(); // id of a segment -> its card is open, or it is a line
const folds = new Map(); // group -> folded by hand, or opened
let want = { text: '', kind: 'all', route: '' }; // what is looked for, as long as the app is open
const ticked = new Map(); // id of a segment -> its passages to compare (idOf)
const idOf = (e) => e.ride + '|' + e.t0;
let turn = 0; // the scan of the rides stops when the screen changes
let onResize = null;
let curves = null; // of the passages shown in the cards
let clan = null; // { link, segs: what my clan shares, by key }, or null without a clan

const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
const dash = '<span class="muted">—</span>';
const about = (e) => (e.est ? '≈ ' : ''); // (watts that nobody measured)
const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;

export function dispose() {
  turn++;
  if (onResize) window.removeEventListener('resize', onResize);
  onResize = null;
  if (curves) curves.dispose();
  curves = null;
}

export async function render(root) {
  dispose();
  const me = turn;
  const live = () => me === turn;
  root.innerHTML = `
    <header class="page-head">
      <div><h1>Segments</h1><p class="muted">Vos portions de route, choisies sur vos GPX, et vos meilleurs passages, toutes sorties confondues.</p></div>
      <div class="actions"><button class="btn" id="sgMap">${icon('map')} Créer sur la carte</button><button class="btn primary" id="sgNew">${icon('plus')} Nouveau segment</button></div>
    </header>
    <div class="toolbar" id="sgBar" hidden>
      <div class="sg-find" id="sgFind" hidden>
        <label class="sg-search">${icon('search', 16)}<input class="input" id="sgText" type="search" placeholder="Chercher un segment ou un parcours" aria-label="Chercher un segment ou un parcours" autocomplete="off" spellcheck="false"></label>
        <div class="seg" id="sgKinds"></div>
        <select class="input" id="sgRoute" aria-label="Parcours"></select>
      </div>
      <span id="sgOrder" hidden><label class="muted">Trier par <select class="input" id="sgSort">${SORTS.map((o) => `<option value="${o.id}">${o.label}</option>`).join('')}</select></label>
        <label class="check"><input type="checkbox" id="sgBy"> Grouper par parcours</label><button class="btn ghost sm" id="sgFold"></button></span>
      <span class="sg-rk"><span class="muted" id="sgRankName">Classer par</span>
      <div class="seg" id="sgRank">${RANKS.map((r) => `<button data-v="${r.id}" class="${r.id === rank ? 'on' : ''}">${r.label}</button>`).join('')}</div></span>
      <span class="muted small" id="sgState" role="status"></span>
    </div>
    <div class="notice" id="sgStrava" hidden></div>
    <div class="sg-list" id="sgList"><div class="spinner"></div></div>
    <p class="muted small" id="sgNote" hidden>W/kg bruts : la puissance moyenne réelle du passage divisée par votre poids ce jour-là, sans puissance normalisée. La vitesse est celle du segment entier. Un passage compte s’il va du début à la fin, dans le sens du parcours, les pauses étant exclues. « ≈ » : sortie sans capteur de puissance, watts calculés à chaque seconde avec la vitesse, la pente et votre poids ; le vent et l’abri d’autres cyclistes ne sont pas connus, donc fiable en montée et approximatif sur le plat.</p>`;
  const $ = (q) => root.querySelector(q), view = (state.settings.segView ||= { sort: 'last', grouped: true });
  const few = () => segs.length <= FEW, isOpen = (s) => unfolded.get(s.id) ?? few();
  let shown = null; // the groups on the screen
  const box = root.querySelector('#sgList'), stateEl = root.querySelector('#sgState');
  const say = (t) => live() && (stateEl.textContent = t);

  let segs = [], routes = [], rides = new Map();
  // a passage again in 3D, or its film: the way back is here, where it was. (A
  // ride may have been corrected there, the relief of a route downloaded.)
  const lines = (curves = new CardCurves(() => segs, (s, e, film) => app.openReplay(e.ride, { passage: passageOf(s, e), film, back })));
  const gather = async (metas) => {
    const out = await outsideRuns(metas).catch((e) => (console.warn('rides made outside', e), []));
    rides = new Map([...metas, ...out].map((m) => [m.id, m]));
  };
  const back = async () => {
    const [all, metas] = await Promise.all([api.routes.list(), loadRideMetas()]);
    if (!live()) return;
    routes = all;
    await gather(metas);
    follow();
  };
  // The passages ticked in a card, ridden together. The slowest is the one that is
  // followed: the others are in front of the camera, not behind it.
  const compare = (s, list, film) => {
    const [main, ...others] = list.slice().sort((a, b) => b.sec - a.sec);
    app.openReplay(main.ride, { passage: passageOf(s, main), others: others.map((e) => ({ ...passageOf(s, e), ride: e.ride })), film, back });
  };
  const ticks = (card, s, list) => {
    const bar = card.querySelector('.sg-cmp'), boxes = [...card.querySelectorAll('.sg-tick input')];
    if (!bar) return void ticked.delete(s.id);
    // (some may have gone since: a ride deleted or corrected)
    const ids = new Set(list.map(idOf)), on = new Set([...(ticked.get(s.id) || [])].filter((id) => ids.has(id)));
    ticked.set(s.id, on);
    const show = () => {
      for (const b of boxes) b.checked = on.has(b.value);
      bar.hidden = !on.size;
      bar.innerHTML = `<b>${plural(on.size, 'passage coché', 'passages cochés')}</b>${on.size > 1
        ? `<button class="btn primary sm" data-go="see">${icon('play', 13)} Comparer en 3D</button><button class="btn sm" data-go="film">${icon('film', 13)} Comparer en MP4</button>`
        : '<span class="muted small">Cochez-en un autre pour les comparer.</span>'}<button class="btn ghost sm" data-go="none">Tout décocher</button>`;
      bar.querySelectorAll('button').forEach((b) => (b.onclick = () => {
        if (b.dataset.go !== 'none') return compare(s, list.filter((e) => on.has(idOf(e))), b.dataset.go === 'film');
        on.clear();
        show();
      }));
    };
    card.querySelectorAll('.sg-tick').forEach((td) => (td.onclick = (e) => {
      const box = td.querySelector('input');
      e.stopPropagation(); // (the line does not open)
      if (!box) return;
      if (e.target !== box) box.checked = !box.checked;
      if (box.checked && on.size >= MOST) {
        box.checked = false;
        return toast(`${MOST} passages au maximum : décochez-en un pour choisir celui-ci.`, 'info');
      }
      if (box.checked) on.add(box.value);
      else on.delete(box.value);
      show();
    }));
    show();
  };
  const reload = (meta) => {
    // a segment was created or its limits were changed
    const i = segs.findIndex((s) => s.id === meta.id);
    if (i >= 0) segs[i] = meta;
    else segs.unshift(meta);
    const card = reveal(meta);
    if (card) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    scan();
  };

  root.querySelector('#sgMap').onclick = () => {
    app.segment = { draw: true };
    app.navigate('gpxmap');
  };
  root.querySelector('#sgNew').onclick = () => openSegmentEditor({ onSaved: reload });

  const paint = () => {
    if (!live()) return;
    root.querySelector('#sgBar').hidden = !segs.length;
    root.querySelector('#sgNote').hidden = !segs.length;
    if (!segs.length) {
      box.innerHTML = `<div class="empty">Aucun segment pour l’instant.<br>Choisissez un de vos GPX, marquez le début et la fin d’une montée ou d’une portion de route : vos meilleurs passages s’afficheront ici, même ceux de vos sorties déjà faites.
        <div style="margin-top:14px"><button class="btn primary" id="sgFirst">${icon('plus')} Créer mon premier segment</button></div></div>`;
      box.querySelector('#sgFirst').onclick = () => openSegmentEditor({ onSaved: reload });
      return;
    }
    const facts = segs.map((s) => factsOf(s, rides, rank));
    if (want.route && !segs.some((s) => s.routeId === want.route)) want.route = '';
    shown = few() ? { groups: [{ key: 'all', name: '', list: facts, folded: false }], shown: facts.length } : arrange(facts, { ...want, ...view, folds });
    tools();
    box.innerHTML = shown.groups.map((g) => `<section class="sg-group" data-g="${esc(g.key)}">${g.name ? `<button class="sg-gh" aria-expanded="${!g.folded}">${icon(g.key === 'fav' ? 'starFill' : 'chevron', 15)}<b>${esc(g.name)}</b><span class="muted">${plural(g.list.length, 'segment')}</span></button>` : ''}
      <div class="sg-items">${g.folded ? '' : g.list.map((f) => itemHtml(f, !g.key.startsWith('r:'))).join('')}</div></section>`).join('')
      || '<div class="empty">Aucun segment ne correspond.<div style="margin-top:14px"><button class="btn" id="sgAll">Tout afficher</button></div></div>';
    const by = new Map(segs.map((s) => [s.id, s]));
    box.querySelectorAll('[data-id]').forEach((el) => wire(el, by.get(el.dataset.id)));
    box.querySelectorAll('.sg-gh').forEach((b, i) => (b.onclick = () => {
      const key = b.parentElement.dataset.g;
      folds.set(key, b.getAttribute('aria-expanded') === 'true');
      paint();
      box.querySelectorAll('.sg-gh')[i].focus({ preventScroll: true });
    }));
    if ($('#sgAll')) $('#sgAll').onclick = () => look({ text: '', kind: 'all', route: '' });
    requestAnimationFrame(drawAll);
  };
  const itemHtml = (f, route) => (isOpen(f.s) ? cardHtml(f.s, rides, routes, true) : lineHtml(f, route));
  const look = (o) => {
    Object.assign(want, o);
    if (o.text !== undefined) $('#sgText').value = o.text;
    folds.clear(); // (another list: folded or not as it suits it)
    paint();
  };
  // the tools above the list follow it
  const tools = () => {
    $('#sgFind').hidden = $('#sgOrder').hidden = few();
    $('#sgRankName').textContent = few() ? 'Classer par' : 'Record en';
    if (few()) return;
    $('#sgKinds').innerHTML = KINDS.filter((k) => k.id === 'all' || k.id === want.kind || segs.some((s) => k.has(factsOf(s, rides, rank)))).map((k) => `<button data-k="${k.id}" class="${k.id === want.kind ? 'on' : ''}" aria-pressed="${k.id === want.kind}">${k.label} <small>(${shown.counts[k.id]})</small></button>`).join('');
    $('#sgKinds').querySelectorAll('button').forEach((b) => (b.onclick = () => look({ kind: b.dataset.k })));
    const names = [...new Map(segs.map((s) => [s.routeId, s.routeName || 'Parcours sans nom']))].sort((a, b) => a[1].localeCompare(b[1], 'fr', { numeric: true }));
    $('#sgRoute').hidden = names.length < 2;
    $('#sgRoute').innerHTML = `<option value="">Tous les parcours</option>` + names.map(([id, n]) => `<option value="${esc(id)}"${id === want.route ? ' selected' : ''}>${esc(n)}</option>`).join('');
    const some = shown.groups.filter((g) => g.name), all = some.some((g) => !g.folded);
    $('#sgFold').hidden = some.length < 2;
    $('#sgFold').textContent = all ? 'Tout replier' : 'Tout déplier';
    $('#sgFold').onclick = () => {
      for (const g of some) folds.set(g.key, all);
      paint();
    };
  };
  let typing = 0;
  $('#sgText').value = want.text;
  $('#sgText').oninput = (e) => {
    clearTimeout(typing);
    typing = setTimeout(() => live() && look({ text: e.target.value }), 120);
  };
  $('#sgRoute').onchange = (e) => look({ route: e.target.value });
  $('#sgSort').value = view.sort;
  $('#sgSort').onchange = (e) => {
    view.sort = e.target.value;
    state.save();
    paint();
  };
  $('#sgBy').checked = view.grouped;
  $('#sgBy').onchange = (e) => {
    view.grouped = e.target.checked;
    state.save();
    paint();
  };
  // a segment asked for from elsewhere: whatever is looked for, its card is there, open
  const reveal = (s) => {
    unfolded.set(s.id, true);
    paint();
    const seen = () => box.querySelector(`[data-id="${s.id}"]`);
    if (!seen()) {
      folds.set(s.fav ? 'fav' : 'r:' + s.routeId, false);
      paint();
    }
    if (!seen()) {
      look({ text: '', kind: 'all', route: '' });
      folds.set(s.fav ? 'fav' : 'r:' + s.routeId, false);
      paint();
    }
    return seen();
  };
  // one card again, without touching the others; its map and its profile, that
  // do not change with the passages, stay as they are drawn
  const repaint = (s) => {
    const old = box.querySelector(`[data-id="${s.id}"]`);
    if (!old) return; // (in a folded group, or not looked for)
    const tmp = document.createElement('div');
    tmp.innerHTML = itemHtml(factsOf(s, rides, rank), !old.closest('[data-g^="r:"]'));
    const card = tmp.firstElementChild, same = old._prof === s.prof && old.className === card.className && !!old.querySelector('.sg-map');
    if (same) for (const c of ['.sg-map', '.sg-prof']) card.querySelector(c).replaceWith(old.querySelector(c));
    old.replaceWith(card);
    wire(card, s, same);
    if (!same) requestAnimationFrame(drawAll);
  };
  // (all the sizes, then all the drawings: a layout for all the cards instead of
  // two for each)
  const drawAll = () => {
    const todo = [...box.querySelectorAll('[data-id]')].flatMap((c) => c._draw());
    todo.forEach((t) => (t.size = measure(t.canvas)));
    todo.forEach((t) => t.draw());
  };

  const turnOver = (s, open) => {
    unfolded.set(s.id, open);
    if (!open) lines.forget(s.id);
    repaint(s);
    const el = box.querySelector(`[data-id="${s.id}"]`);
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    el.querySelector('.sg-turn').focus({ preventScroll: true });
  };
  const wire = (card, s, drawn = false) => {
    const prof = miniToProfile(s.prof, s.length), row = card.classList.contains('sg-line');
    card._prof = s.prof;
    card._draw = () => (row ? drawLine(card, prof) : drawCard(card, s, prof));
    const star = card.querySelector('.sg-star'), go = card.querySelector('.ride'), turnIt = card.querySelector('.sg-turn');
    if (star) star.onclick = async (e) => {
      e.stopPropagation();
      await favourSegment(s, !s.fav);
      paint();
    };
    if (row) {
      card.onclick = () => turnOver(s, true);
      go.onclick = (e) => {
        e.stopPropagation();
        rideSegment(s);
      };
      return;
    }
    if (turnIt) turnIt.onclick = () => turnOver(s, false);
    // (a click on the name opened it: a click there closes it too)
    if (turnIt) card.querySelector('.sg-head').onclick = (e) => !e.target.closest('button, a, .sg-prof') && window.getSelection().isCollapsed && turnOver(s, false);
    if (!drawn) attachProfileHover(card.querySelector('.sg-prof'), () => ({ prof, offset: s.start }));
    const on = (sel, fn) => {
      const el = card.querySelector(sel);
      if (el) el.onclick = fn;
    };
    on('.ride', () => rideSegment(s));
    on('.limits', () => {
      if (routes.some((r) => r.id === s.routeId)) return void openSegmentEditor({ old: s, onSaved: reload });
      app.segment = { change: s.id };
      app.navigate('gpxmap');
    });
    on('.sg-share', () => openShareSegments({ only: s.id, onDone: askClan }).catch((e) => toast(e.message, 'error', 8000)));
    on('.sg-clan', async () => {
      const r = clan.segs.get(s.cloud.id), had = routes.find((x) => x.cloud && x.cloud.id === r.id);
      await (await import('./friendroute.js')).openShared(r, { link: clan.link, local: had, me: clan.link.me, onChange: askClan });
    });
    on('.rename', async () => {
      const name = ((await promptDialog('Nom du segment', s.name)) || '').trim();
      if (!name || name === s.name) return;
      await renameSegment(s, name);
      if (s.cloud && s.cloud.mine) await group.call('PATCH', `routes/${s.cloud.id}`, { name: name.slice(0, 80) }).catch((e) => toast(`Dans le clan, il garde son ancien nom : ${e.message}`, 'warn', 7000));
      repaint(s);
    });
    on('.del', async () => {
      if (!(await confirmDialog(`Supprimer le segment « ${s.name} » ? Vos sorties ne changent pas.${group.sharedOf(s).length ? ' Il est partagé : il disparaît aussi du clan, avec son classement.' : ''}`, { ok: 'Supprimer', danger: true }))) return;
      await removeSegment(s.id);
      void group.unshare(group.sharedOf(s));
      segs = segs.filter((x) => x !== s);
      opened.delete(s.id);
      unfolded.delete(s.id);
      lines.forget(s.id);
      paint();
      toast('Segment supprimé', 'ok');
    });
    on('.more', () => {
      if (opened.has(s.id)) opened.delete(s.id);
      else opened.add(s.id);
      repaint(s);
    });
    on('.sg-offs', () => {
      if (offShown.has(s.id)) offShown.delete(s.id);
      else offShown.add(s.id);
      repaint(s);
    });
    // an estimated passage left out, or put back
    const keep = async (e, out) => {
      await leaveOut(s, e, out);
      if (!live()) return;
      repaint(s);
      if (out) toast('Passage ignoré : il ne compte plus dans vos records.', 'ok', 7000, { label: 'Annuler', run: () => keep(e, false) });
    };
    const gone = withRides(s, rides, true);
    card.querySelectorAll('[data-out]').forEach((b) => (b.onclick = (ev) => {
      ev.stopPropagation(); // (the line does not open)
      void keep(list[b.dataset.out], true);
    }));
    card.querySelectorAll('[data-in]').forEach((b) => (b.onclick = () => keep(gone[b.dataset.in], false)));
    card.querySelectorAll('[data-strava]').forEach((a) => (a.onclick = (ev) => {
      ev.preventDefault();
      api.shell.open('https://www.strava.com/activities/' + a.dataset.strava);
    }));
    card.querySelectorAll('[data-ride]').forEach((a) => (a.onclick = (e) => {
      e.preventDefault();
      const t0 = +a.dataset.t0, sec = +a.dataset.sec;
      openRideDetails(a.dataset.ride, null, { portion: { t0, sec, name: s.name, watts: Math.round(+a.dataset.w) } });
    }));
    const list = rankEfforts(withRides(s, rides), rank);
    const own = list.find((e) => !e.outside);
    on('.film', () => app.openReplay(own.ride, { passage: passageOf(s, own), film: true, back }));
    lines.attach(card, s, list, rank);
    ticks(card, s, list);
  };

  root.querySelectorAll('#sgRank button').forEach((b) => (b.onclick = () => {
    rank = b.dataset.v;
    root.querySelectorAll('#sgRank button').forEach((x) => x.classList.toggle('on', x === b));
    paint();
  }));
  onResize = drawAll;
  window.addEventListener('resize', onResize);

  // the rides that were not read yet, one after the other
  let running = false, again = false;
  const scan = async () => {
    if (running) return void (again = true);
    running = true;
    do {
      again = false;
      const changed = await updateEfforts(segs, [...rides.values()], (i, n) => say(`Recherche de vos passages… sortie ${i} / ${n}`), () => !live(), true);
      if (!live()) return;
      if (!few() && changed.size > FEW) paint(); // (the order and the numbers may change)
      else for (const s of segs) if (changed.has(s)) repaint(s);
    } while (again);
    running = false;
    counted();
  };
  const counted = () => {
    const out = [...rides.values()].filter((r) => r.outside).length;
    say(`${plural(segs.length, 'segment')} · ${plural(rides.size, 'sortie analysée', 'sorties analysées')}${out ? `, dont ${out} hors du logiciel` : ''}`);
  };

  // (rides of an older version are read again once: the segments are shown meanwhile)
  let early = false;
  const all = loadRideMetas((i, n) => {
    if (!early && segs.length) paint();
    early = segs.length > 0;
    say(`Lecture des anciennes sorties… ${i} / ${n}`);
  });
  [segs, routes] = await Promise.all([listSegments(), api.routes.list()]);
  const metas = await all;
  await gather(metas);
  if (!live()) return;
  if (!few() && $('#sgText')) requestAnimationFrame(() => live() && !app.segment && $('#sgText').focus({ preventScroll: true }));
  paint();
  // (asked for from the sheet of a ride: the card of a segment, or a new one)
  const { id, routeId } = app.segment || {}, seg = id && segs.find((s) => s.id === id), asked = seg && reveal(seg);
  app.segment = null;
  if (asked) asked.scrollIntoView();
  if (routeId !== undefined) openSegmentEditor({ routeId, onSaved: reload });
  // What the clan has on them, once the page is there
  async function askClan() {
    try {
      const link = await group.where();
      if (!link.joined) return;
      const c = (await group.renew()).clan, { segs: list } = await group.sharedRoutes();
      if (!live()) return;
      clan = c ? { link: await group.where(), segs: new Map(list.filter((r) => r.clan === c.id).map((r) => [r.id, r])) } : null;
      // (only what ties them to the clan: their passages may be being read meanwhile)
      const now = new Map((await listSegments()).map((s) => [s.id, s]));
      if (!live()) return;
      segs = segs.filter((s) => now.has(s.id));
      for (const s of segs) {
        const { cloud, name } = now.get(s.id);
        Object.assign(s, { cloud, name });
      }
      paint();
    } catch (e) {
      console.warn('group', e.message);
    }
  }
  void askClan();
  // The page is there: what is new since the last visit comes in its place.
  if (segs.length) follow();
  // The rides of the Strava account made outside: those that went over a segment
  // are read second by second, once, and their passages join the others.
  async function lookOutside() {
    const note = $('#sgStrava'), metas = [...rides.values()].filter((r) => !r.outside);
    note.hidden = true;
    let got;
    try {
      got = await searchStrava(segs, metas, { say, stop: () => !live() });
    } catch (e) {
      console.warn('strava', e);
      return say('Strava ne répond pas : vos sorties dehors seront cherchées la prochaine fois.');
    }
    if (!live()) return;
    if (got.found) {
      await gather(metas);
      if (live()) await scan();
    }
    if (!live()) return;
    if (got.state === 'later') say('Strava limite la lecture : la suite de vos sorties viendra à votre prochaine visite.');
    else counted();
    if (got.state !== 'off' && got.state !== 'scope') return;
    note.innerHTML = `${icon('strava', 18)}<div>${got.state === 'off' ? 'Connectez Strava : vos sorties roulées dehors sur ces segments apparaîtront ici, même sans capteur de puissance.' : 'Pour trouver vos sorties roulées dehors, CycloSim doit pouvoir lire vos activités Strava.'}</div><button class="btn sm" id="sgLink">${got.state === 'off' ? 'Se connecter' : 'Autoriser'}</button>`;
    note.hidden = false;
    $('#sgLink').onclick = async () => {
      try {
        if (!(await api.strava.status()).configured) return app.navigate('settings');
        await api.strava.connect();
        if (live()) await lookOutside();
      } catch (e) {
        toast(esc(e.message), 'error', 7000);
      }
    };
  }
  async function follow() {
    try {
      const moved = await refreshRelief(segs, routes);
      if (!live()) return;
      moved.forEach(repaint);
      await scan();
      if (live()) await lookOutside();
    } catch (e) {
      console.warn('passages of the segments', e);
    }
  }
}

// ------------------------------------------------------------------- card --

// One segment in one line: what helps to find it, and its record.
function lineHtml({ s, n, best, last }, route) {
  const fresh = best && n > 1 && Date.now() - new Date(best.date) < 7 * 864e5;
  const value = !best ? 'Jamais roulé' : rank === 'wkg' ? `${about(best)}<b>${fmtNum(best.wkg, 2)}</b> W/kg` : rank === 'kmh' ? `<b>${fmtNum(best.kmh, 1)}</b> km/h` : `${about(best)}<b>${fmtNum(best.w)}</b> W`;
  return `
    <div class="sg-line" data-id="${esc(s.id)}">
      ${starHtml(s)}
      <canvas class="sg-mini"></canvas>
      <button class="sg-turn sg-name" aria-expanded="false" title="${esc(s.name)}"><b>${esc(s.name)}</b><small>${route ? esc(s.routeName || '') + ' · ' : ''}km ${fmtNum(s.start / 1000, 1)} à ${fmtNum(s.end / 1000, 1)}</small></button>
      <span class="num">${fmtKm(s.length, s.length < 10000 ? 2 : 1)}</span>
      <span class="num"><i class="swatch" style="background:${gradeColor(s.avg)}"></i>${fmtNum(s.avg, 1)} %</span>
      <span class="sg-rec${best ? '' : ' muted'}">${value}${fresh ? ' <em>récent</em>' : ''}<small>${best ? `${fmtTime(best.sec)} · ${day(best.date)}` : ''}</small></span>
      <span class="num sg-many">${n ? plural(n, 'passage') : ''}<small>${last ? 'dernier ' + day(last) : ''}</small></span>
      <button class="icon-btn ride" title="Rouler ce segment">${icon('play', 15)}</button>
      ${icon('chevron', 16)}
    </div>`;
}
const starHtml = (s) => `<button class="icon-btn sg-star${s.fav ? ' on' : ''}" aria-pressed="${!!s.fav}" title="${s.fav ? 'Retirer des favoris' : 'Mettre en favori'}">${icon(s.fav ? 'starFill' : 'star', 16)}</button>`;

function drawLine(line, prof) {
  const canvas = line.querySelector('.sg-mini');
  return [{ canvas, draw() {
    const { w, h } = fitCanvas(canvas, this.size), ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    drawProfile(ctx, 0, 0, w, h, prof, null, { labels: false, background: '#0e1526', minRange: 30 });
  } }];
}

function cardHtml(s, rides, routes, folds = false) {
  const list = rankEfforts(withRides(s, rides), rank);
  const best = (k) => rankEfforts(list, k).find((e) => e[k] != null);
  const kg = best('wkg'), v = best('kmh'), w = best('w');
  const has = routes.some((r) => r.id === s.routeId);
  const all = opened.has(s.id);
  const shown = all ? list : list.slice(0, TOP);
  const outs = new Set(list.map((e) => e.ride)).size;
  const th = (k, t, tip = '') => `<th class="num${rank === k ? ' on' : ''}"${tip ? ` title="${tip}"` : ''}>${t}</th>`;
  const own = list.filter((e) => !e.outside), off = withRides(s, rides, true);
  const some = own.length > 1, mean = '<span class="sg-long"> moy.</span>'; // (two passages can be compared)
  return `
    <section class="card sg-card" data-id="${esc(s.id)}">
      <div class="sg-head">
        <canvas class="sg-map"></canvas>
        <div class="sg-id${folds ? ' can' : ''}">
          ${folds ? `<span class="sg-act">${starHtml(s)}<button class="btn sm sg-turn" aria-expanded="true">${icon('chevron', 14)} Replier</button></span>` : ''}
          <h3 title="${esc(s.name)}">${esc(s.name)}</h3>
          <div class="muted small sg-from">${icon('map', 13)} ${esc(s.routeName)} · km ${fmtNum(s.start / 1000, 1)} à ${fmtNum(s.end / 1000, 1)}</div>
          <div class="stats-row"><span>${fmtKm(s.length, s.length < 10000 ? 2 : 1)}</span><span>${icon('mountain', 14)} ${fmtNum(s.gain)} m D+</span>
            <span><i class="swatch" style="background:${gradeColor(s.avg)}"></i>${fmtNum(s.avg, 1)} % en moyenne</span><span>max ${fmtNum(s.max, 1)} %</span></div>
        </div>
        <canvas class="sg-prof"></canvas>
      </div>
      ${list.length ? `
      <div class="sg-best">
        <div><label>Meilleurs W/kg</label><b>${kg ? about(kg) + fmtNum(kg.wkg, 2) : '—'}<small>W/kg</small></b><span>${kg ? `${fmtNum(kg.w)} W à ${fmtKg(kg.kg)} · ${day(kg.date)}${guess(kg)}` : 'Poids inconnu'}</span></div>
        <div><label>Meilleure vitesse moyenne</label><b>${fmtNum(v.kmh, 1)}<small>km/h</small></b><span>${fmtTime(v.sec)} · ${day(v.date)}</span></div>
        <div><label>Meilleure puissance moyenne</label><b>${about(w)}${fmtNum(w.w)}<small>W</small></b><span>${w.wkg ? fmtNum(w.wkg, 2) + ' W/kg · ' : ''}${day(w.date)}${guess(w)}</span></div>
      </div>
      <div class="sg-curves"></div>
      <table class="rec-table sg-table">
        <thead><tr>${some ? '<th class="sg-tick" title="Cochez plusieurs passages pour les comparer en 3D"></th>' : ''}<th>#</th>${th('wkg', 'W/kg', 'Puissance moyenne réelle ÷ votre poids ce jour-là')}${th('kmh', 'Vitesse' + mean, 'Vitesse moyenne du passage')}${th('w', 'Puissance' + mean, 'Puissance moyenne du passage')}<th class="num">Temps</th><th class="num">FC moy.</th><th>Date</th><th>Sortie</th><th></th></tr></thead>
        <tbody>${shown.map((e, i) => `<tr data-k="${i}">${some ? `<td class="sg-tick">${e.outside ? '' : `<input type="checkbox" value="${esc(idOf(e))}" title="Comparer ce passage avec d’autres" aria-label="Comparer le passage du ${day(e.date)}, ${fmtTime(e.sec)}">`}</td>` : ''}
          <td>${i === 0 ? `<span class="badge" title="Votre meilleur passage">${icon('trophy', 12)}</span>` : i + 1}</td>
          <td class="num${rank === 'wkg' ? ' on' : ''}">${e.wkg ? about(e) + fmtNum(e.wkg, 2) : dash}</td>
          <td class="num${rank === 'kmh' ? ' on' : ''}">${fmtNum(e.kmh, 1)} km/h</td>
          <td class="num${rank === 'w' ? ' on' : ''}">${about(e)}${fmtNum(e.w)} W</td>
          <td class="num">${fmtTime(e.sec)}</td>
          <td class="num">${e.hr ? `${e.hr} bpm` : dash}</td>
          <td>${day(e.date)}</td>
          <td>${e.outside ? `${guess(e)} ${e.activity ? `<a href="#" data-strava="${esc(e.activity)}" title="Voir la sortie sur Strava">${esc(e.name)}</a>` : esc(e.name)}` : `<a href="#" data-ride="${esc(e.ride)}" data-t0="${e.t0}" data-sec="${e.sec}" data-w="${e.w}" title="Voir ce passage dans la sortie">${esc(e.name)}</a>`}</td>
          <td>${e.outside ? (e.est ? `<button class="btn ghost sm" data-out="${i}" title="Ne plus compter ce passage dans vos records">Ignorer</button>` : '') : againHtml(false)}<button class="icon-btn crv-chev" aria-expanded="false" title="Voir les courbes de ce passage">${icon('chevron', 15)}</button></td>
        </tr>`).join('')}</tbody>
      </table>${some ? '<div class="sg-cmp" hidden></div>' : ''}` : `<p class="muted sg-none">Aucun passage complet dans vos sorties pour l’instant. Roulez ce segment du début à la fin et il apparaîtra ici.</p>`}
      ${off.length ? `<div class="sg-left"><button class="btn ghost sm sg-offs" aria-expanded="${offShown.has(s.id)}">${plural(off.length, 'passage ignoré', 'passages ignorés')} · ${offShown.has(s.id) ? 'masquer' : 'afficher'}</button>
        ${offShown.has(s.id) ? off.map((e, i) => `<div><span>${day(e.date)} · ${fmtTime(e.sec)} · ${about(e)}${fmtNum(e.w)} W · ${esc(e.name)}</span><button class="btn sm" data-in="${i}">Rétablir</button></div>`).join('') : ''}</div>` : ''}
      ${clanHtml(s)}
      <div class="sg-foot">
        <button class="btn primary sm ride"${has ? '' : ' title="Son GPX sera ajouté à vos parcours"'}>${icon('play', 13)} Rouler ce segment</button>
        ${own.length ? `<button class="btn sm film" title="Faire une vidéo MP4 de votre meilleur passage (${fmtTime(own[0].sec)}, ${day(own[0].date)}). Pour un autre passage : le même bouton, au bout de sa ligne.">${icon('film', 13)} Exporter le record en MP4</button>` : ''}
        ${list.length > TOP ? `<button class="btn sm more">${all ? 'Réduire' : `Voir les ${list.length} passages`}</button>` : ''}
        <span class="muted small grow">${list.length ? `${plural(list.length, 'passage')} dans ${plural(outs, 'sortie')} · ${some ? 'cochez-en plusieurs pour les comparer' : own.length ? 'refaites ce segment pour comparer deux passages' : 'roulés dehors'}` : ''}</span>
        ${clan && !(s.cloud && clan.segs.has(s.cloud.id)) ? `<button class="icon-btn sg-share" title="Partager avec le clan">${icon('users', 16)}</button>` : ''}
        <button class="icon-btn limits" title="${has ? 'Changer le début et la fin' : 'Changer le tracé sur la carte'}">${icon('target', 16)}</button>
        <button class="icon-btn rename" title="Renommer">${icon('edit', 16)}</button>
        <button class="icon-btn del" title="Supprimer">${icon('trash', 16)}</button>
      </div>
    </section>`;
}

// The first ones of the clan, when it has this segment
function clanHtml(s) {
  const r = clan && s.cloud && clan.segs.get(s.cloud.id);
  if (!r) return '';
  return `<button class="sg-clan" title="Voir le classement du clan">${icon('trophy', 15)}<b>Clan</b><ol class="cs-top">${podium(r, clan.link.me) || '<li class="none">Personne n’a encore de temps ici</li>'}</ol>${icon('chevron', 14)}</button>`;
}

const measure = (canvas) => [canvas.clientWidth, canvas.clientHeight];

// The two drawings of a card, to do once their sizes are known.
function drawCard(card, s, prof) {
  const drawing = (sel, paint) => {
    const canvas = card.querySelector(sel);
    return {
      canvas,
      draw() {
        const { w, h, dpr } = fitCanvas(canvas, this.size);
        paint(canvas.getContext('2d'), w, h, dpr);
      },
    };
  };
  return [
    drawing('.sg-prof', (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      drawProfile(ctx, 0, 0, w, h, prof, null, { labels: true, labelSize: Math.round(h / 7), background: '#0e1526', minRange: 30 });
    }),
    drawing('.sg-map', (ctx, w, h, dpr) => {
      ctx.fillStyle = '#0e1526';
      ctx.fillRect(0, 0, w, h);
      drawPath(ctx, w, h, s.path || [], dpr);
    }),
  ];
}

// The line of the segment, north up: start in green, finish in orange.
export function drawPath(ctx, w, h, path, dpr = 1) {
  if (path.length < 2) return;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of path) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const pad = 12 * dpr;
  const k = Math.min((w - 2 * pad) / Math.max(1, x1 - x0), (h - 2 * pad) / Math.max(1, y1 - y0));
  const X = (x) => w / 2 + (x - (x0 + x1) / 2) * k, Y = (y) => h / 2 - (y - (y0 + y1) / 2) * k;
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.lineWidth = 2.5 * dpr;
  ctx.strokeStyle = '#e8ecf5';
  ctx.beginPath();
  path.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
  ctx.stroke();
  const dot = ([x, y], color) => {
    ctx.beginPath();
    ctx.arc(X(x), Y(y), 4 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = '#0e1526';
    ctx.stroke();
  };
  dot(path[path.length - 1], '#ff6a2b');
  dot(path[0], '#22c55e');
}
