// The portions of the ride on its screen: the discreet strip on the left, their
// place on the profile, and the big banner in the middle, which they share with
// the rider's own segments.
import { portionsOnPath } from '../route/portions.js';
import { KIND_LABEL, catLabel } from '../route/sections.js';
import { esc } from '../ui/dom.js';
import { fmtKm, fmtNum } from '../ui/format.js';
import { BannerDesk, PortionWatch, segmentAhead } from './portionwatch.js';

const MARK = { climb: '▲', descent: '▼', up: '◢', down: '◣', rolling: '∿', flat: '▬', none: '●' };
export const kindMark = (kind, text = MARK[kind]) => `<span class="sec-k k-${kind}">${text}</span>`;

// (« 0,25 km », as in the banner, not « 0,3 km »)
const kmOf = (q) => `${fmtNum(q.length / 1000, q.length < 995 ? 2 : 1)} km`;
const dist = (m) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : fmtKm(m, 1));
const km = (m) => fmtNum(m / 1000, m < 10000 ? 2 : 1);
const sloping = (q) => q.avg != null && q.kind !== 'rolling' && Math.abs(q.avg) >= 0.3;

/**
 * @param {{ root: HTMLElement, path, routeDoc, session, segments: () => object|null }} opts
 *   segments: the watch of the rider's own segments, once it is ready
 */
export function portionHud({ root, path, routeDoc, session, segments = () => null }) {
  const $ = (s) => root.querySelector(s);
  const list = portionsOnPath(path, routeDoc);
  const watch = new PortionWatch(list, path.cycleLength, path.total);
  // the same portions on every lap of the profile
  const bands = [];
  for (let k = 0; list.length && k * path.cycleLength < path.displayLength - 1; k++) {
    for (const q of list) bands.push({ start: q.start + k * path.cycleLength, end: q.end + k * path.cycleLength, name: q.name, kind: q.kind });
  }

  // ---- the banner ----
  const big = $('#segAnn');
  const top = (q) => {
    const cat = catLabel(q.cat);
    return `Portion ${q.i + 1} / ${list.length} · ${KIND_LABEL[q.kind]}${cat ? ` · <b class="sa-cat">${cat}</b>` : ''}`;
  };
  const facts = (q) => {
    const f = [`<span><b>${km(q.length)}</b> km</span>`];
    if (sloping(q)) f.unshift(`<span><b>${fmtNum(q.avg, 1)}</b> %</span>`);
    if (q.gain >= 5 && q.kind !== 'descent' && q.kind !== 'down') f.push(`<span>D+ <b>${fmtNum(q.gain)}</b> m</span>`);
    if (q.loss >= 5 && q.kind !== 'climb' && q.kind !== 'up') f.push(`<span>D− <b>${fmtNum(q.loss)}</b> m</span>`);
    return f.join('');
  };
  const long = (q) => (!q || q.name.length <= 30 ? '' : q.name.length <= 55 ? ' long' : ' long longer');
  const line = (q) => `<div class="sb-join">${kindMark(q.kind)}<b>${esc(q.name)}</b><span>${sloping(q) ? `${fmtNum(q.avg, 1)} % · ` : ''}${km(q.length)} km</span></div>`;
  let timer = 0;
  const desk = new BannerDesk(({ segment, portions }, seconds) => {
    const [first, ...others] = segment ? [null, ...portions] : portions;
    const kind = segment ? segment.kind : first.kind;
    big.innerHTML = (segment ? segment.html : `<div class="sa-top">${kindMark(kind)} ${top(first)}</div><div class="sb-name${long(first)}">${esc(first.name)}</div><div class="sb-facts">${facts(first)}</div>`) + others.map(line).join('');
    big.className = `seg-ann show k-${kind}${others.length || long(first) ? ' tall' : ''}`;
    clearTimeout(timer);
    timer = setTimeout(() => big.classList.remove('show'), seconds * 1000);
  }, {
    watch,
    segmentAhead: (s) => segmentAhead(segments(), s),
  });
  const now = () => performance.now() / 1000;
  let before = session.s;
  const onTick = () => {
    desk.step(now(), before, session.s);
    before = session.s;
  };
  // « C’est parti ! » and « Tour 2 » are in the same place: the banner follows
  const onLap = () => desk.hold(now() + 2.7);
  session.addEventListener('tick', onTick);
  session.addEventListener('lap', onLap);
  // test hook: the banner of the portion being ridden
  window.__cycloAnnounce = () => {
    const { cur } = watch.at(session.s);
    if (cur) desk._put(now(), session.s, null, [{ portion: cur, at: session.s }], 8);
  };

  // ---- the strip ----
  const box = $('#hSec');
  box.innerHTML = '<span class="sec-ico" id="hSecIco"></span><div class="sec-txt"><div class="sec-line"><b id="hSecName"></b><small id="hSecNo"></small></div><span id="hSecNext"></span></div>';
  const els = { ico: $('#hSecIco'), name: $('#hSecName'), no: $('#hSecNo'), next: $('#hSecNext') };
  // the card grows with a long name or a segment: the tiles below it make room
  const card = $('.hud-route'), tiles = $('.hud-col.left');
  const room = new ResizeObserver(() => {
    tiles.style.top = '';
    const y = card.offsetTop + card.offsetHeight + 10;
    if (y > tiles.offsetTop) tiles.style.top = `${y}px`;
  });
  room.observe(card);
  let shown = null, said = null;
  const words = (q) => (q.typed ? esc(q.name) : `${KIND_LABEL[q.kind].toLowerCase()}${q.kind === 'climb' || q.kind === 'descent' ? ` de ${kmOf(q)} à ${fmtNum(Math.abs(q.avg), 1)} %` : ''}`);

  return {
    list,
    watch,
    bands,
    hold: (ms) => desk.hold(now() + ms / 1000),
    // the banner of a segment that begins or ends
    segment: (kind, html, ms) => desk.segment(now(), session.s, { kind, html, seconds: ms / 1000 }),
    update() {
      const { cur, left, next, to } = watch.at(session.s), q = cur || next;
      box.hidden = !q;
      if (!q) return;
      const key = `${q.i}${cur ? '' : '-'}`;
      if (key !== shown) {
        shown = key;
        box.classList.toggle('ahead', !cur);
        els.ico.innerHTML = kindMark(q.kind);
        els.name.textContent = q.name;
        els.no.textContent = `${q.i + 1} / ${list.length}`;
      }
      let html;
      if (!cur) html = `<em>dans ${dist(to)}</em> · ${kmOf(q)}${sloping(q) ? ` à ${fmtNum(q.avg, 1)} %` : ''}`;
      else if (!next) html = `<em>encore ${dist(left)}</em> · ${path.total - session.s - left < 50 ? 'arrivée' : 'dernière portion'}`;
      else if (Math.abs(to - left) < 50) html = `<em>encore ${dist(left)}</em> · puis ${words(next)}`;
      else html = `<em>encore ${dist(left)}</em> · ${next.typed ? esc(next.name) : KIND_LABEL[next.kind].toLowerCase()} dans&nbsp;${dist(to).replace(' ', '&nbsp;')}`; // (« dans 910 m » stays on one line)
      if (html !== said) els.next.innerHTML = said = html;
    },
    destroy() {
      clearTimeout(timer);
      room.disconnect();
      session.removeEventListener('tick', onTick);
      session.removeEventListener('lap', onLap);
      delete window.__cycloAnnounce;
    },
  };
}
