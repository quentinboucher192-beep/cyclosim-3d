// « Les routes du parcours »: the ring of the kinds of road and the one of the quality to
// expect, in the sheet of a route; a small ring on its card. Counted once with the map of
// the IGN (route/surface.js), then kept with the route.
import { api } from '../api.js';
import { GRADES, judge, KINDS, known, pieces, shares, SURFACE, UNKNOWN, whereIs } from '../route/surface.js';
import { Route } from '../route/route.js';
import { esc } from '../ui/dom.js';
import { fmtKm, fmtNum } from '../ui/format.js';
import { icon } from '../ui/icons.js';

const low = (s) => s.slice(0, 1).toLowerCase() + s.slice(1);
const WHY = { offline: 'Il faut Internet une première fois pour lire la carte de l’IGN.', busy: 'Le service de l’IGN est très demandé. Réessayez dans un moment.' };

// A ring of parts, [{ share, color, name }]; r, thick: of a square of 100
function ring(parts, thick, gap) {
  const r = 50 - thick / 2, around = 2 * Math.PI * r, some = parts.filter((p) => p.m > 0), sum = some.reduce((a, p) => a + p.m, 0);
  let at = 0;
  return some.map((p) => {
    const part = (around * p.m) / sum, cut = some.length > 1 ? Math.min(gap, part * 0.6) : 0, out = `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${p.color}" stroke-width="${thick}" stroke-dasharray="${(part - cut).toFixed(2)} ${(around - part + cut).toFixed(2)}" stroke-dashoffset="${(-at - cut / 2).toFixed(2)}" data-k="${p.id}"/>`;
    at += part;
    return out;
  }).join('');
}
const partsOf = (s, list, m) => {
  const all = [...list.map((k, i) => ({ ...k, m: m[i] })), { ...UNKNOWN, m: s.none }], pc = shares(all.map((p) => p.m));
  return all.map((p, i) => ({ ...p, pc: pc[i] })).filter((p) => p.m > 0);
};
const pct = (p) => (p.pc ? `${p.pc} %` : '< 1 %');
const top = (parts) => parts.reduce((a, b) => (b.m > a.m ? b : a));

/** The small ring of a card, or nothing */
export function roadBadge(r) {
  if (!known(r.surface, r) || r.surface.none > r.surface.len / 2) return '';
  const parts = partsOf(r.surface, KINDS, r.surface.kinds), t = top(parts);
  return `<span class="badge dim road-mini" title="${esc(parts.map((p) => `${p.name} ${pct(p)}`).join(' · '))}"><svg viewBox="0 0 100 100" aria-hidden="true">${ring(parts, 30, 5)}</svg>${t.pc} % ${esc(low(t.name))}</span>`;
}

function figure(title, parts) {
  const t = top(parts);
  return `<figure class="road-fig"><figcaption>${title}</figcaption><div class="road-ring"><svg viewBox="0 0 100 100" role="img" aria-label="${esc(parts.map((p) => `${p.name} ${pct(p)}`).join(', '))}">${ring(parts, 17, 1.3)}</svg><div class="road-mid"><b>${pct(t)}</b><span>${esc(t.name)}</span></div></div>
    <ul>${parts.map((p) => `<li data-k="${p.id}" role="button" tabindex="0" aria-pressed="false" title="${esc(p.about)}. Cliquez pour voir où"><i style="background:${p.color}"></i><span>${esc(p.name)}</span><small>${fmtKm(p.m)}</small><b>${pct(p)}</b></li>`).join('')}</ul></figure>`;
}
// pick(part | null): one was chosen, or is no longer
function wire(fig, parts, pick) {
  const mid = fig.querySelector('.road-mid'), t = top(parts), all = fig.querySelectorAll('[data-k]'), of = (x) => parts.find((p) => p.id === x.dataset.k);
  let on = null;
  const say = (p) => {
    mid.innerHTML = `<b>${pct(p)}</b><span>${esc(p.name)}</span>`;
    all.forEach((x) => x.classList.toggle('dim', (p !== t || on) && x.dataset.k !== p.id));
  };
  const put = (p) => {
    on = p;
    all.forEach((x) => x.tagName === 'LI' && (x.classList.toggle('on', !!p && x.dataset.k === p.id), x.setAttribute('aria-pressed', !!p && x.dataset.k === p.id)));
    say(p || t);
  };
  all.forEach((x) => {
    x.onpointerenter = () => say(of(x));
    x.onclick = () => {
      put(on === of(x) ? null : of(x));
      pick(on);
    };
    x.onkeydown = (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), x.onclick());
  });
  fig.onpointerleave = () => say(on || t);
  return { clear: () => put(null) };
}

// Asks the map, piece after piece, and keeps the answer with the route
async function count(route, id, step, live) {
  const list = pieces(route), rows = [];
  if (!list.some(Boolean)) return { v: SURFACE, len: Math.round(route.length), kinds: KINDS.map(() => 0), grades: GRADES.map(() => 0), none: Math.round(route.length), width: null, runs: [-1, 1] };
  for (const [i, line] of list.entries()) {
    if (!live()) return null;
    if (line) for (const r of await api.roads.under(`fiche-${id}`, line)) rows.push(r);
    step((i + 1) / list.length);
  }
  return judge(route, rows);
}

/** In the sheet of a route. show: where one of them is, on the map of the sheet. -> { destroy } */
export function roadBox(el, meta, route, done = () => {}, show = () => {}) {
  let gone = false, ask = 0;
  const head = `<h4>${icon('map', 16)} Les routes de ce parcours</h4>`;
  const draw = () => {
    const s = meta.surface, whole = s.len;
    if (s.none > whole * 0.95) {
      el.innerHTML = `${head}<p class="muted small">La carte de l’IGN, qui couvre la France, n’a pas de route sous ce tracé.</p>`;
      return;
    }
    const kinds = partsOf(s, KINDS, s.kinds), grades = partsOf(s, GRADES, s.grades), soft = s.grades[3], hard = s.grades[0] + s.grades[1] + s.grades[2], [paved, bare] = shares([hard, soft]);
    el.innerHTML = `${head.replace('</h4>', ' <small class="muted road-hint">Cliquez sur un type ou une qualité pour voir où c’est sur la carte</small></h4>')}<div class="road-figs">${figure('Type de route', kinds)}${figure('Qualité à attendre', grades)}</div><p class="small road-where" role="status"></p>
      <p class="muted small">${soft ? `Revêtement : ${paved ? `<b>${paved} %</b>` : 'moins de 1 %'} revêtu, ${bare ? `<b>${bare} %</b>` : 'moins de 1 %'} en chemin.` : 'Tout est revêtu.'}${s.width ? ` Largeur moyenne : ${fmtNum(s.width, 1)} m.` : ''} Qualité estimée avec la classe et la largeur de chaque route (carte IGN) : l’état réel du bitume, trous ou gravillons, n’y est pas.</p>`;
    const figs = el.querySelectorAll('.road-fig');
    const what = [['kinds', KINDS], ['grades', GRADES]], hands = [kinds, grades].map((parts, i) => wire(figs[i], parts, async (p) => {
      const me = ++ask, where = el.querySelector('.road-where');
      hands[1 - i].clear();
      if (!p) return void show(null);
      if (!s.runs) {
        // (counted by an older version, that did not keep where each road is)
        where.textContent = 'Recherche des endroits sur la carte de l’IGN…';
        try {
          await places();
        } catch {
          if (!gone && me === ask) where.textContent = 'La carte de l’IGN n’a pas répondu : cliquez encore dans un moment.';
          return;
        }
        if (gone || me !== ask) return;
        where.textContent = '';
      }
      show({ name: p.name, color: p.color, list: whereIs(meta.surface, what[i][0], p.id === UNKNOWN.id ? -1 : what[i][1].findIndex((k) => k.id === p.id)) });
    }));
    if (!s.runs) places().catch((e) => console.info('roads', e.message));
  };
  // where each road is, once, with the same figures
  let search = null;
  const places = () => (search ||= count(route, meta.id, () => {}, () => !gone).then(async (s) => {
    if (!s) return;
    meta.surface.runs = s.runs;
    await api.routes.patchMeta(meta.id, { surface: { ...meta.surface } });
  }).catch((e) => {
    search = null;
    throw e;
  }));
  const run = async () => {
    el.innerHTML = `${head}<div class="row gap center"><div class="progress grow"><div class="bar"></div></div><span class="small muted">Lecture de la carte…</span></div>`;
    try {
      const s = await count(route, meta.id, (p) => !gone && el.querySelector('.bar') && (el.querySelector('.bar').style.width = `${Math.round(100 * p)}%`), () => !gone);
      if (!s) return;
      meta.surface = s;
      await api.routes.patchMeta(meta.id, { surface: s });
      done();
      if (!gone) draw();
    } catch (e) {
      if (gone) return;
      el.innerHTML = `${head}<div class="row wrap gap center"><p class="muted small grow">${Object.entries(WHY).find(([k]) => e.message.includes(k))?.[1] || 'La carte de l’IGN n’a pas répondu.'}</p><button class="btn sm">Réessayer</button></div>`;
      el.querySelector('button').onclick = run;
    }
  };
  if (known(meta.surface, route)) draw();
  else void run();
  return { destroy: () => ((gone = true), void api.roads.stopSquares(`fiche-${meta.id}`)) };
}

// The routes of the library not counted yet, quietly, one after the other, while their
// tab is on the screen. The climbs of « Cols » wait for their sheet to be opened.
let busy = false;
export async function countRoads(list, live, show) {
  if (busy) return;
  busy = true;
  try {
    for (const m of list) {
      if (m.source === 'classic' || m.source === 'demo' || known(m.surface, m)) continue;
      await new Promise((r) => setTimeout(r, 1500));
      if (!live()) return;
      const doc = await api.routes.get(m.id);
      if (!doc) continue;
      let route;
      try {
        route = new Route(doc);
      } catch {
        continue;
      }
      const s = await count(route, m.id, () => {}, live);
      if (!s) return;
      m.surface = s;
      await api.routes.patchMeta(m.id, { surface: s });
      if (live()) show(m);
    }
  } catch (e) {
    console.info('roads', e.message); // (without the map: another time)
  } finally {
    busy = false;
  }
}
