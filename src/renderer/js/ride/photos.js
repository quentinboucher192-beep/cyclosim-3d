// Pictures of the ride: one now and then, one at the top of the climbs and at the
// end of the segments. They stay in memory, and go to the « Images » folder of the
// computer when the ride is saved (main/strava.js sends them when it can).
import { fmtNum } from '../ui/format.js';

const FIRST = 40, EVERY = 300, GAP = 60, MOST = 24; // seconds of the ride; pictures

// The name of the folder of a ride: « 2026-12-24 15h20 Alpe d'Huez »
export function photoTitle(doc) {
  const d = new Date(doc.createdAt || doc.startedAt || Date.now()), two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}h${two(d.getMinutes())} ${doc.routeName || doc.name || 'Sortie'}`;
}

export class RidePhotos {
  constructor(title) {
    this.title = title;
    this.all = []; // [{ t, blob }]
    this.next = FIRST;
    this.last = -GAP;
  }
  // (a place worth a picture)
  soon(t) {
    if (t - this.last >= GAP) this.next = Math.min(this.next, t);
  }
  // Just after the picture was drawn: the canvas still holds it
  look(canvas, t, d) {
    if (t < this.next) return;
    this.next = t + EVERY;
    this.last = t;
    const w = canvas.width, h = canvas.height, c = document.createElement('canvas');
    if (!w || !h) return;
    c.width = w;
    c.height = h;
    const x = c.getContext('2d');
    x.drawImage(canvas, 0, 0);
    this._words(x, w, h, d);
    c.toBlob((blob) => {
      if (!blob) return;
      this.all.push({ t, blob });
      if (this.all.length > MOST) this._thin();
    }, 'image/jpeg', 0.9);
  }
  // (a long ride: the one that is the closest to the one before goes)
  _thin() {
    this.all.sort((a, b) => a.t - b.t);
    let k = 1;
    for (let i = 2; i < this.all.length - 1; i++) if (this.all[i].t - this.all[i - 1].t < this.all[k].t - this.all[k - 1].t) k = i;
    this.all.splice(k, 1);
  }
  _words(x, w, h, d) {
    const k = h / 1080, pad = 34 * k, g = x.createLinearGradient(0, h - 190 * k, 0, h);
    g.addColorStop(0, 'rgba(8,12,24,0)');
    g.addColorStop(1, 'rgba(8,12,24,0.8)');
    x.fillStyle = g;
    x.fillRect(0, h - 190 * k, w, 190 * k);
    x.fillStyle = '#fff';
    x.textBaseline = 'alphabetic';
    x.font = `800 ${54 * k}px "Segoe UI", sans-serif`;
    x.fillText([`${fmtNum(d.power)} W`, `${fmtNum(d.power / d.kg, 1)} W/kg`, `${fmtNum(d.speed * 3.6, 1)} km/h`, `${fmtNum(d.grade, 1)} %`].join('   '), pad, h - pad);
    x.font = `600 ${28 * k}px "Segoe UI", sans-serif`;
    x.fillText(`${this.title} · km ${fmtNum(d.s / 1000, 1)}`, pad, h - pad - 62 * k, w - 2 * pad);
  }
  async bytes() {
    return Promise.all(this.all.sort((a, b) => a.t - b.t).map(async (p) => new Uint8Array(await p.blob.arrayBuffer())));
  }
}
