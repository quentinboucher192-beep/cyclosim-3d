// The curves of the passages over the segments: reading them in the rides, and
// showing them in the cards of the "Segments" screen (those of the best passage
// under the tiles, those of a line of the table when it is opened).
import { api } from '../api.js';
import { dateFormat, fmtTime } from '../ui/format.js';
import { icon } from '../ui/icons.js';
import { Curves, QUANTITIES } from '../ui/curves.js';
import { passageCurves } from '../stats/passage.js';
import { getRun, isOutside } from '../stats/outside.js';
import { withPower } from '../stats/roadpower.js';

const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
const BEST = { wkg: 'Votre meilleur passage en W/kg', kmh: 'Votre passage le plus rapide', w: 'Votre passage le plus puissant' };
const RECORD = { wkg: 'Votre record en W/kg', kmh: 'Votre record', w: 'Votre record de puissance' };

export const keyOf = (s, e) => [s.id, s.length, e.ride, e.t0, e.sec].join('|');

// The passages, read in their rides: one ride after the other, and only when
// some curves need it. Of a ride, only its passages over the segments are kept.
export class Passages {
  constructor(segs = () => []) {
    this.segs = segs; // () => the summaries of the segments
    this.kept = new Map();
    this.asked = [];
    this.busy = this.closed = false;
  }

  // from a ride that is already there
  take(doc) {
    for (const s of this.segs()) for (const e of s.efforts || []) if (e.ride === doc.id) this.kept.set(keyOf(s, e), passageCurves(withPower(doc, e, s), e, s));
  }

  // first: before all the others (it has just been clicked)
  get(s, e, first = false) {
    const key = keyOf(s, e);
    if (this.kept.has(key)) return Promise.resolve(this.kept.get(key));
    return new Promise((done) => {
      this.asked[first ? 'unshift' : 'push']({ key, s, e, done });
      this.read();
    });
  }

  async read() {
    if (this.busy) return;
    this.busy = true;
    while (this.asked.length && !this.closed) {
      const { key, s, e, done } = this.asked.shift();
      if (!this.kept.has(key)) {
        try {
          const doc = await (isOutside(e.ride) ? getRun(e.ride) : api.rides.get(e.ride));
          if (doc) this.take(doc);
          if (doc && !this.kept.has(key)) this.kept.set(key, passageCurves(withPower(doc, e, s), e, s));
        } catch (err) {
          console.warn('passage', e.ride, err);
        }
        if (!this.kept.has(key)) this.kept.set(key, null);
        await new Promise((ok) => setTimeout(ok)); // the page stays usable
      }
      done(this.kept.get(key));
    }
    this.busy = false;
  }

  close() {
    this.closed = true;
    this.asked = [];
    this.kept.clear();
  }
}

// A passage again in 3D, and its film: two buttons, with words (the record) or
// without (the lines of the tables). wireAgain: go(film) is what they do.
export const againHtml = (words) => (words
  ? `<span class="crv-again"><button class="btn sm" data-again="see" title="Revoir ce passage en 3D">${icon('play', 13)} Revoir</button><button class="btn sm" data-again="film" title="Faire une vidéo MP4 de ce passage">${icon('film', 13)}<span><i>Exporter en </i>MP4</span></button></span>`
  : `<button class="icon-btn" data-again="see" title="Revoir ce passage en 3D" aria-label="Revoir ce passage en 3D">${icon('play', 15)}</button><button class="icon-btn" data-again="film" title="Exporter ce passage en MP4" aria-label="Exporter ce passage en MP4">${icon('film', 15)}</button>`);
export function wireAgain(box, go) {
  box.querySelectorAll('[data-again]').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation(); // (the line does not open)
    go(b.dataset.again === 'film');
  }));
}
export const passageOf = (s, e) => ({ id: s.id, name: s.name, t0: e.t0, sec: e.sec });

// The place that the curves of a passage will take, before they are read.
export const roomFor = (e) => (2 + !!e.hr + !!e.cad) * 78 + 26 + 46;
export const missing = '<p class="muted small crv-none">Les mesures de ce passage n’ont pas pu être lues dans la sortie.</p>';

/**
 * The curves of one passage in a box, with those of another one behind (the
 * record) when it is given. Returns { dispose }.
 * o: { title, names, best, passages, first, again: see wireAgain }
 */
export function showPassage(box, s, e, { title, names, best = null, passages, first = false, again = null }) {
  let curves = null, gone = false;
  box.style.minHeight = roomFor(e) + 'px';
  passages.get(s, e, first).then((data) => {
    if (gone) return;
    if (!data || !QUANTITIES.some((q) => data.q[q.id])) {
      box.style.minHeight = '';
      box.innerHTML = missing;
      return;
    }
    curves = new Curves(box, { kind: 'segment', data, title, names });
    if (again) {
      box.querySelector('.crv-title').insertAdjacentHTML('afterend', againHtml(true));
      wireAgain(box, again);
    }
    box.style.minHeight = '';
    if (best) passages.get(s, best, first).then((ghost) => !gone && ghost && curves.setGhost(ghost));
  });
  return {
    dispose() {
      gone = true;
      if (curves) curves.dispose();
    },
  };
}

export const guess = (e) => (e.est ? ' <span class="badge sg-est" title="Sans capteur de puissance : watts calculés à chaque seconde avec votre vitesse, la pente et votre poids. Le vent et l’abri d’autres cyclistes ne sont pas connus : fiable en montée, approximatif sur le plat.">watts estimés</span>' : '');
const facts = (e) => `<span class="muted">${fmtTime(e.sec)} · ${day(e.date)}</span>${guess(e)}`;

export class CardCurves {
  // again(s, e, film): a passage in 3D, or its film
  constructor(segs, again) {
    this.again = again;
    this.passages = new Passages(segs);
    this.cards = new Map(); // id of the segment -> what its card shows
    this.io = new IntersectionObserver((list) => {
      for (const x of list) if (x.isIntersecting) this.show(x.target);
    }, { root: document.querySelector('#main'), rootMargin: '200px 0px' });
  }

  // The card has just been written, or written again. list: its passages, the
  // best one first; by: the ranking. What is still right is kept as it is drawn.
  attach(card, s, list, by) {
    const slot = card.querySelector('.sg-curves');
    if (!slot) return this.forget(s.id);
    let c = this.cards.get(s.id);
    if (list[0][by] == null) by = 'kmh'; // (no weight is known)
    const key = by + keyOf(s, list[0]);
    if (c && c.key === key) slot.replaceWith(c.box);
    else {
      const open = c && c.open && c.open.key;
      this.forget(s.id);
      c = { key, box: slot, view: null, open: null, wanted: open };
      this.cards.set(s.id, c);
      slot.style.minHeight = roomFor(list[0]) + 'px';
      this.io.observe(slot);
    }
    Object.assign(c, { s, list, by });
    for (const tr of card.querySelectorAll('tr[data-k]')) {
      tr.onclick = (e) => {
        // (the link goes to the ride; a text being selected is not a click)
        if (e.target.closest('a') || !window.getSelection().isCollapsed) return;
        this.toggle(c, tr);
      };
      wireAgain(tr, (film) => this.again(s, list[tr.dataset.k], film));
    }
    // the line that was open, if it is still in the table
    const again = c.open ? c.open.key : c.wanted, was = c.open;
    c.wanted = null;
    if (!again) return;
    const tr = [...card.querySelectorAll('tr[data-k]')].find((x) => keyOf(s, list[x.dataset.k]) === again);
    if (!tr) return this.shut(c);
    if (!was) return this.toggle(c, tr);
    was.tr = tr;
    tr.after(was.row);
    mark(tr, true);
  }

  show(box) {
    this.io.unobserve(box);
    const c = [...this.cards.values()].find((x) => x.box === box);
    if (c && !c.view) c.view = showPassage(box, c.s, c.list[0], { title: `<b>${BEST[c.by]}</b> ${facts(c.list[0])}`, passages: this.passages, again: c.list[0].outside ? null : (film) => this.again(c.s, c.list[0], film) });
  }

  toggle(c, tr) {
    const e = c.list[tr.dataset.k], key = keyOf(c.s, e), same = c.open && c.open.key === key;
    this.shut(c);
    if (same) return;
    const row = document.createElement('tr'), best = c.list[0];
    row.className = 'sg-opened';
    row.innerHTML = `<td colspan="${tr.children.length}"><div></div></td>`;
    tr.after(row);
    mark(tr, true);
    const view = showPassage(row.querySelector('div'), c.s, e, {
      title: e === best ? `<b>${RECORD[c.by]}</b> ${facts(e)}` : `<b>Passage du ${day(e.date)}</b> <span class="muted">${fmtTime(e.sec)}</span>${guess(e)}`,
      names: ['Ce passage', `${RECORD[c.by]} (${fmtTime(best.sec)}, ${day(best.date)})`],
      best: e === best ? null : best,
      passages: this.passages,
      first: true,
    });
    c.open = { key, tr, row, view };
  }

  shut(c) {
    if (!c.open) return;
    c.open.view.dispose();
    c.open.row.remove();
    mark(c.open.tr, false);
    c.open = null;
  }

  forget(id) {
    const c = this.cards.get(id);
    if (!c) return;
    this.shut(c);
    this.io.unobserve(c.box);
    if (c.view) c.view.dispose();
    this.cards.delete(id);
  }

  dispose() {
    this.io.disconnect();
    for (const id of [...this.cards.keys()]) this.forget(id);
    this.passages.close();
  }
}

function mark(tr, on) {
  tr.classList.toggle('open', on);
  const b = tr.querySelector('.crv-chev');
  if (b) b.setAttribute('aria-expanded', on);
}
