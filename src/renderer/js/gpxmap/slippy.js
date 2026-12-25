// A map to move and zoom, drawn on a canvas. Tiles come from the disk, or from the
// network the first time (src/main/tiles.js). What lies on it is drawn by over().
import { api } from '../api.js';
import { mercator } from '../world/geodata.js';
import { ignCovers } from '../views/france.js';

const TILE = 256, KEEP = 420;
export const world = (lat, lon) => {
  const m = mercator(lat, lon, 0);
  return [m.x, m.y];
};
export const latLonOf = (u, v) => [(Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * 180) / Math.PI, u * 360 - 180];
const MOST = { plan: 18, ign: 19, s2: 14 };

export class SlippyMap {
  constructor(canvas, { over, base = 'plan', onView = null }) {
    Object.assign(this, { canvas, over, base, onView, u: 0.5, v: 0.35, z: 6, had: new Map(), queue: [], busy: 0, bytes: 0, closed: false });
    this.ctx = canvas.getContext('2d');
    this.size = new ResizeObserver(() => {
      this.measure();
      this.draw();
    });
    this.size.observe(canvas);
    this.off = api.tiles.onProgress((st) => {
      if (!String(st.jobId).startsWith('carte-')) return;
      if (st.done === st.total) this.bytes += st.bytes;
    });
  }

  // (asking the page for it at each point drawn made it lay everything out again)
  measure() {
    this.wide = this.canvas.clientWidth;
    this.high = this.canvas.clientHeight;
  }

  get w() {
    if (!this.wide) this.measure();
    return this.wide;
  }

  get h() {
    if (!this.high) this.measure();
    return this.high;
  }

  get scale() {
    return TILE * 2 ** this.z;
  }

  x(u) {
    return (u - this.u) * this.scale + this.w / 2;
  }

  y(v) {
    return (v - this.v) * this.scale + this.h / 2;
  }

  // position of the screen -> [u, v]
  at(x, y) {
    return [this.u + (x - this.w / 2) / this.scale, this.v + (y - this.h / 2) / this.scale];
  }

  // the piece of the world on the screen
  view(m = 0) {
    const a = this.at(-m, -m), b = this.at(this.w + m, this.h + m);
    return [a[0], a[1], b[0], b[1]];
  }

  pan(dx, dy) {
    this.u -= dx / this.scale;
    this.v = Math.max(0, Math.min(1, this.v - dy / this.scale));
    this.draw();
  }

  zoom(dz, x = this.w / 2, y = this.h / 2) {
    const p = this.at(x, y);
    this.z = Math.max(3, Math.min(19, this.z + dz));
    this.u = p[0] - (x - this.w / 2) / this.scale;
    this.v = p[1] - (y - this.h / 2) / this.scale;
    this.draw();
  }

  go(lat, lon, z = this.z) {
    [this.u, this.v] = world(lat, lon);
    this.z = z;
    this.draw();
  }

  // box in world units, whole on the screen
  fit(box, pad = 50) {
    if (!box || !(box[2] >= box[0])) return;
    this.measure();
    this.u = (box[0] + box[2]) / 2;
    this.v = (box[1] + box[3]) / 2;
    const s = Math.min((this.w - 2 * pad) / Math.max(1e-7, box[2] - box[0]), (this.h - 2 * pad) / Math.max(1e-7, box[3] - box[1]));
    this.z = Math.max(3, Math.min(16.5, Math.log2(Math.max(1, s) / TILE)));
    this.draw();
  }

  setBase(b) {
    this.base = b;
    this.draw();
  }

  // the IGN where it has something, the satellite elsewhere
  source() {
    const [lat, lon] = latLonOf(this.u, this.v);
    return this.z < 7 || ignCovers(lat, lon) ? (this.base === 'photo' ? 'ign' : 'plan') : 's2';
  }

  draw() {
    if (this.frame || this.closed) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.closed && this.w && this.h) this._draw();
    });
  }

  _draw() {
    const { canvas, ctx } = this, dpr = window.devicePixelRatio || 1, w = this.w, h = this.h;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1a2136';
    ctx.fillRect(0, 0, w, h);
    if (this.base === 'none') return this.over(ctx, this); // (what lies on it only)
    const s = this.source(), z = Math.max(2, Math.min(MOST[s], Math.round(this.z))), n = 2 ** z, S = this.scale / n, b = this.view(), want = [];
    for (let y = Math.max(0, Math.floor(b[1] * n)); y <= Math.min(n - 1, Math.floor(b[3] * n)); y++) {
      for (let x = Math.floor(b[0] * n); x <= Math.floor(b[2] * n); x++) {
        const t = { s, z, x: ((x % n) + n) % n, y }, px = this.x(x / n), py = this.y(y / n), pic = this._have(t);
        if (pic) ctx.drawImage(pic, px, py, S + 0.6, S + 0.6);
        else {
          // a wider tile that is here already, meanwhile
          for (let k = 1; k <= 5 && z - k >= 0; k++) {
            const q = 2 ** k, up = this.had.get(`${s}/${z - k}/${Math.floor(t.x / q)}/${Math.floor(y / q)}`);
            if (!up || !up.pic) continue;
            const c = up.pic.width / q;
            ctx.drawImage(up.pic, (t.x % q) * c, (y % q) * c, c, c, px, py, S + 0.6, S + 0.6);
            break;
          }
          if (!this.had.has(`${s}/${z}/${t.x}/${y}`)) want.push([Math.hypot(px + S / 2 - w / 2, py + S / 2 - h / 2), t]);
        }
      }
    }
    // (only what is on the screen now, the middle first)
    this.queue = want.sort((p, q) => p[0] - q[0]).map((q) => q[1]);
    clearTimeout(this.later);
    if (this.queue.length) this.later = setTimeout(() => this._load(), 90);
    if (this.base === 'photo' || s === 's2') {
      ctx.fillStyle = 'rgba(8,12,26,.12)';
      ctx.fillRect(0, 0, w, h);
    }
    this.over(ctx, this);
    if (this.onView) this.onView(s);
  }

  _have(t) {
    const k = `${t.s}/${t.z}/${t.x}/${t.y}`, had = this.had.get(k);
    if (!had || !had.pic) return null;
    this.had.delete(k); // (the last one used goes last)
    this.had.set(k, had);
    return had.pic;
  }

  async _load() {
    while (this.busy < 3 && this.queue.length && !this.closed) {
      const list = this.queue.splice(0, 6), key = (t) => `${t.s}/${t.z}/${t.x}/${t.y}`;
      list.forEach((t) => this.had.set(key(t), { pic: null }));
      this.busy++;
      this._get(list).then((pics) => {
        list.forEach((t, i) => {
          if (this.closed) return pics[i] && pics[i].close();
          if (pics[i]) this.had.set(key(t), { pic: pics[i] });
          else setTimeout(() => this.had.get(key(t)) && !this.had.get(key(t)).pic && this.had.delete(key(t)) && this.draw(), 8000); // (asked again later)
        });
      }).catch(() => {}).finally(() => {
        this.busy--;
        for (const [k, v] of this.had) {
          if (this.had.size <= KEEP) break;
          if (v.pic) v.pic.close();
          this.had.delete(k);
        }
        this.draw();
        void this._load();
      });
    }
  }

  async _get(list) {
    let got = await api.tiles.read(list);
    const miss = list.filter((_, i) => !got[i]);
    if (miss.length) {
      await api.tiles.download(`carte-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, miss);
      got = await api.tiles.read(list);
    }
    return Promise.all(got.map((b) => (b ? createImageBitmap(new Blob([b])).catch(() => null) : null)));
  }

  destroy() {
    this.closed = true;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.later);
    this.size.disconnect();
    if (this.off) this.off();
    for (const v of this.had.values()) if (v.pic) v.pic.close();
    this.had.clear();
  }
}
