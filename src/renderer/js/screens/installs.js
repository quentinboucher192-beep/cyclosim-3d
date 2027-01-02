// « Installations », on the page of whoever manages the server: the computers that have
// the application and agreed to be counted, on a map, by place and by version.
import * as group from '../cloud/group.js';
import { SlippyMap, world } from '../gpxmap/slippy.js';
import { esc } from '../ui/dom.js';
import { dateFormat, fmtNum } from '../ui/format.js';
import { icon } from '../ui/icons.js';

const DAY = 864e5, FRANCE = [...world(51.2, -5.2), ...world(42.2, 8.4)];
const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' }), hour = dateFormat({ hour: '2-digit', minute: '2-digit' });
const lands = new Intl.DisplayNames(['fr'], { type: 'region' });
const land = (c) => {
  try {
    return lands.of(c) || c;
  } catch {
    return c;
  }
};
const pcs = (n) => `${fmtNum(n)} PC`;
const newer = (a, b) => b.split('.').map(Number).reduce((r, v, i) => r || v - a.split('.')[i], 0);
export const placeOf = (x) => [x.town, x.region !== x.town && x.region, x.country && x.country !== 'FR' && land(x.country)].filter(Boolean).join(', ') || (x.country ? land(x.country) : 'Lieu inconnu');
const when = (t, now = Date.now()) => (new Date(t).toDateString() === new Date(now).toDateString() ? `aujourd’hui à ${hour(t)}` : `le ${day(t)}`);

// Computers of one place together; then places that would touch on the screen
export function places(list) {
  const by = new Map();
  for (const x of list) {
    const k = `${x.country}|${x.region}|${x.town}|${x.lat}|${x.lon}`;
    if (!by.has(k)) by.set(k, { name: placeOf(x), at: x.lat == null ? null : world(x.lat, x.lon), pcs: [] });
    by.get(k).pcs.push(x);
  }
  return [...by.values()].sort((a, b) => b.pcs.length - a.pcs.length || a.name.localeCompare(b.name));
}
const size = (n) => 9 + Math.min(17, 5 * Math.log2(n));
export function heaps(all, scale) {
  const out = [];
  for (const p of all) {
    if (!p.at) continue;
    const near = out.find((h) => Math.hypot(h.at[0] - p.at[0], h.at[1] - p.at[1]) * scale < size(h.n) + size(p.pcs.length));
    if (near) (near.n += p.pcs.length), near.all.push(p);
    else out.push({ at: p.at, n: p.pcs.length, all: [p] });
  }
  return out;
}

export async function installsCard(box) {
  const { total, installs: list } = await group.call('GET', 'installs');
  if (!box.isConnected) return;
  const now = Date.now(), all = places(list), last = list.map((x) => x.version).sort(newer)[0], versions = new Map();
  for (const x of list) versions.set(x.version, (versions.get(x.version) || 0) + 1);
  const recent = list.filter((x) => now - x.seen < 7 * DAY).length, fresh = list.filter((x) => now - x.created < 7 * DAY).length, lost = all.filter((p) => !p.at).reduce((s, p) => s + p.pcs.length, 0);
  box.innerHTML = `<h3>${icon('pin', 18)} Installations</h3>
    ${total ? `<div class="in-sums"><div><b>${fmtNum(total)}</b><span>PC comptés</span></div><div><b>${fmtNum(recent)}</b><span>ouverts depuis 7 jours</span></div><div><b>${fmtNum(fresh)}</b><span>nouveaux depuis 7 jours</span></div><div><b>${fmtNum(versions.get(last))}</b><span>en version ${esc(last)}</span></div></div>` : '<p>Aucun PC compté pour l’instant. Ils apparaîtront ici dès que quelqu’un aura répondu « Oui » à la question du logiciel.</p>'}
    <div class="in-row"><div class="my-map in-map"><canvas tabindex="0" aria-label="Carte des installations"></canvas>
      <div class="my-zoom"><button class="icon-btn" data-z="1" title="Agrandir">+</button><button class="icon-btn" data-z="-1" title="Réduire">−</button><button class="icon-btn" data-fit title="Tout voir">${icon('expand', 15)}</button></div><div class="my-tip" hidden></div><div class="my-ign">© IGN</div></div>
      <div class="in-side">${all.length ? `<h4>Où</h4>${all.slice(0, 200).map((p, i) => `<button class="my-ride" data-at="${i}"${p.at ? '' : ' disabled'}><span>${esc(p.name)}</span><small>${pcs(p.pcs.length)} · ${when(Math.max(...p.pcs.map((x) => x.seen)))}</small></button>`).join('')}
      <h4>Versions</h4>${[...versions].sort((a, b) => newer(a[0], b[0])).map(([v, n]) => `<div class="in-ver"><span>${esc(v)}</span><i><u style="width:${(100 * n) / list.length}%"></u></i><b>${fmtNum(n)}</b></div>`).join('')}` : ''}</div></div>
    <p class="muted small">Seulement les PC dont l’utilisateur a accepté d’être compté. Le lieu vient de la connexion : il peut se tromper de plusieurs dizaines de kilomètres.${lost ? ` ${pcs(lost)} sans lieu connu.` : ''}${total > list.length ? ` Détail des ${fmtNum(list.length)} derniers ouverts.` : ''}</p>`;
  const cv = box.querySelector('canvas'), tip = box.querySelector('.my-tip');
  let shown = [], over = null;
  const map = new SlippyMap(cv, { over: (c, m) => {
    shown = heaps(all, m.scale);
    for (const h of shown) {
      const x = m.x(h.at[0]), y = m.y(h.at[1]), r = size(h.n), on = over && over.at === h.at;
      c.beginPath();
      c.arc(x, y, r, 0, 7);
      c.fillStyle = on ? '#ff8a55' : '#ff6a2b';
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = '#fff';
      c.stroke();
      if (h.n > 1) {
        c.fillStyle = '#1a0d05';
        c.font = '700 12px system-ui, sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(fmtNum(h.n), x, y + 0.5);
      }
    }
  } });
  // (the page is rebuilt without a word: the map stops with its canvas)
  const gone = new ResizeObserver(() => cv.isConnected || (gone.disconnect(), map.destroy()));
  gone.observe(cv);
  const fit = () => {
    const at = all.filter((p) => p.at).map((p) => p.at);
    if (!at.length) return map.fit(FRANCE, 10);
    const b = [Math.min(...at.map((p) => p[0])), Math.min(...at.map((p) => p[1])), Math.max(...at.map((p) => p[0])), Math.max(...at.map((p) => p[1]))], u = (b[0] + b[2]) / 2, v = (b[1] + b[3]) / 2, least = 0.004;
    map.fit([Math.min(b[0], u - least), Math.min(b[1], v - least), Math.max(b[2], u + least), Math.max(b[3], v + least)], 50);
  };
  fit();
  box.querySelectorAll('[data-z]').forEach((b) => (b.onclick = () => map.zoom(+b.dataset.z)));
  box.querySelector('[data-fit]').onclick = fit;
  box.querySelectorAll('[data-at]').forEach((b) => (b.onclick = () => {
    const p = all[+b.dataset.at];
    [map.u, map.v] = p.at;
    map.z = Math.max(map.z, 8.5);
    over = p;
    map.draw();
  }));
  const at = (e) => {
    const r = cv.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  let drag = null;
  cv.onpointerdown = (e) => {
    drag = at(e);
    cv.setPointerCapture(e.pointerId);
  };
  cv.onpointerup = cv.onpointercancel = () => (drag = null);
  cv.onpointerleave = () => (tip.hidden = true);
  cv.onpointermove = (e) => {
    const p = at(e);
    if (drag) {
      map.pan(p[0] - drag[0], p[1] - drag[1]);
      drag = p;
      return void (tip.hidden = true);
    }
    const h = shown.find((q) => Math.hypot(map.x(q.at[0]) - p[0], map.y(q.at[1]) - p[1]) < size(q.n) + 3) || null;
    if ((h && h.at) !== (over && over.at)) (over = h), map.draw();
    tip.hidden = !h;
    if (!h) return;
    const one = h.n === 1 && h.all[0].pcs[0], names = h.all.map((q) => q.name);
    tip.innerHTML = `<b>${esc(names.slice(0, 3).join(' · '))}${names.length > 3 ? ` et ${names.length - 3} autres lieux` : ''}</b><span>${one ? `Version ${esc(one.version)}, ouvert ${when(one.seen)}` : pcs(h.n)}</span>`;
    tip.style.left = `${Math.max(8, Math.min(p[0] + 14, map.w - tip.offsetWidth - 8))}px`;
    tip.style.top = `${Math.max(8, p[1] - 50)}px`;
  };
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    map.zoom(-e.deltaY / 300, ...at(e));
  }, { passive: false });
}
