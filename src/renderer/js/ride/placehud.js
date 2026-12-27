// The real picture of a place when the ride goes by it (main/places.js), at the left of
// the road: a few seconds, with its name, its author and its licence.
import { api } from '../api.js';
import { esc } from '../ui/dom.js';

const SECONDS = 11, AHEAD = 60, AGAIN = 1200, REST = 25; // s, m, s, s

/** Pure: which picture to show now. list: [{ d }] (m on the route) */
export class PlaceWatch {
  constructor(list) {
    this.list = list;
    this.told = new Map();
    this.last = -1e9;
    this.before = null;
  }
  // d: place on the route (m), t: time of the ride (s) -> its number, or -1
  step(d, t) {
    const from = this.before;
    this.before = d;
    if (from == null || Math.abs(d - from) > 400 || t - this.last < REST) return -1;
    const up = d >= from, i = this.list.findIndex((q, k) => {
      const x = up ? q.d - d : d - q.d;
      return x > -120 && x < AHEAD && !(t - this.told.get(k) < AGAIN);
    });
    if (i >= 0) this.told.set(i, (this.last = t));
    return i;
  }
}

export function placeHud({ root, routeId, path, session, onPlace = () => {} }) {
  const el = root.querySelector('#placeCard'), urls = new Map(), loc = {};
  let watch = null, over = false, timer = 0, list = [];
  // (read from the disk a little before it is needed, never on the network)
  const load = async (i) => {
    if (i < 0 || i >= list.length || urls.has(i)) return;
    urls.set(i, null);
    const b = await api.places.image(routeId, i).catch(() => null);
    if (!b || over) return;
    const img = new Image();
    img.src = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }));
    await img.decode().catch(() => {});
    urls.set(i, img);
  };
  api.places.list(routeId).then((l) => {
    if (over || !l.length) return;
    list = l;
    watch = new PlaceWatch(l);
    void load(0);
  }).catch((e) => console.warn('places', e));
  const show = (i) => {
    const q = list[i], img = urls.get(i);
    if (!img) return void load(i);
    el.innerHTML = `<div class="pl-pic"></div><b>${esc(q.title)}</b><small>Photo : ${esc(q.by)} · ${esc(q.licence)} · Wikimedia Commons</small>`;
    el.firstChild.appendChild(img);
    el.classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove('show'), SECONDS * 1000);
    onPlace(q.title);
    void load(i + 1);
  };
  let was = -10;
  const onTick = () => {
    if (!watch || session.elapsed - was < 0.5) return;
    was = session.elapsed;
    const d = path.locate(session.s, loc).d, i = watch.step(d, session.elapsed);
    const next = list.findIndex((q) => Math.abs(q.d - d) < 900 && !urls.has(list.indexOf(q)));
    if (next >= 0) void load(next);
    if (i >= 0) show(i);
  };
  session.addEventListener('tick', onTick);
  return {
    destroy() {
      over = true;
      clearTimeout(timer);
      session.removeEventListener('tick', onTick);
      for (const img of urls.values()) if (img) URL.revokeObjectURL(img.src);
    },
  };
}
