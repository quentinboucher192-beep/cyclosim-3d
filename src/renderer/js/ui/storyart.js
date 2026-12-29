// A story: 1080 × 1920, a picture that fills it, a title and the figures of the
// ride. The top and the bottom stay empty: the phone writes its own things there.
import { fmtNum, fmtTime } from './format.js';
import { durLabel } from '../stats/power.js';

export const STORY = [1080, 1920];
const FONT = '"Segoe UI", Inter, sans-serif', TOP = 270, FOOT = 1580, SIDE = 70;

// What can be shown of a ride: [id, label, value, unit]
export function storyFigures(doc) {
  const s = doc.summary, kg = (doc.profile && doc.profile.weightKg) || 75, out = [];
  const add = (id, label, ok, value, unit) => ok && out.push({ id, label, value, unit });
  add('distance', 'Distance', s.distance > 0, fmtNum(s.distance / 1000, 1), 'km');
  add('ascent', 'Dénivelé', s.ascent > 0, fmtNum(s.ascent), 'm');
  add('time', 'Temps', s.duration > 0, fmtTime(s.duration), '');
  add('power', 'Puissance moy.', s.avgPower > 0, fmtNum(s.avgPower), 'W');
  add('wkg', 'W/kg moyens', s.avgPower > 0, fmtNum(s.avgPower / kg, 2), '');
  add('speed', 'Vitesse moy.', s.avgSpeed > 0, fmtNum(s.avgSpeed * 3.6, 1), 'km/h');
  add('max', 'Puissance max', s.maxPower > 0, fmtNum(s.maxPower), 'W');
  add('np', 'Puissance NP', s.np > 0, fmtNum(s.np), 'W');
  add('hr', 'Cœur moyen', s.avgHr > 0, fmtNum(s.avgHr), 'bpm');
  return out;
}

// The text in two lines at most, smaller when it is long
function lines(ctx, text, width, size) {
  for (let px = size; ; px -= 4) {
    ctx.font = `800 ${px}px ${FONT}`;
    const out = [''];
    for (const word of text.split(/\s+/)) {
      const more = out[out.length - 1] ? `${out[out.length - 1]} ${word}` : word;
      if (ctx.measureText(more).width <= width || !out[out.length - 1]) out[out.length - 1] = more;
      else out.push(word);
    }
    if ((out.length <= 2 && out.every((l) => ctx.measureText(l).width <= width)) || px <= 40) return { px, out: out.slice(0, 2) };
  }
}

/**
 * The best efforts of a ride, with what was ridden during each.
 * power: { curve, at } of stats/power.js; list: the durations (s); beaten: those that are records
 */
export function bestParts(doc, { curve, at }, list, beaten = []) {
  const S = doc.samples, kg = (doc.profile && doc.profile.weightKg) || 75;
  const mean = (V, i, d) => {
    let sum = 0, n = 0;
    for (let j = i; j < i + d && V && j < V.length; j++) if (V[j] > 0 || (V === S.speed && V[j] === 0)) (sum += V[j]), n++;
    return n ? sum / n : 0;
  };
  return list.filter((d) => curve[d] != null).map((d) => ({
    d, i: at[d], from: S.t[at[d]] || 0, watts: curve[d], wkg: curve[d] / kg, speed: mean(S.speed, at[d], d), hr: Math.round(mean(S.hr, at[d], d)), record: beaten.includes(d),
  }));
}

function cover(ctx, img, x, y, w, h) {
  const iw = img.width, ih = img.height, k = Math.max(w / iw, h / ih);
  ctx.drawImage(img, (iw - w / k) / 2, (ih - h / k) / 2, w / k, h / k, x, y, w, h);
}

/**
 * @param {{ title: string, sub: string, figures: object[], image?: CanvasImageSource,
 *   live?: { power, kg, speed, grade }, records?: object[], trace?: number[], pose?: boolean }} d
 *   image: none over the pictures of a film; live: what the rider does now
 *   records: best efforts (bestParts) in place of the figures; trace: the watts of the ride;
 *   pose: the picture comes from the 3D, upright, the rider in its lower half
 */
export function drawStory(ctx, W, H, d) {
  ctx.save();
  ctx.scale(W / STORY[0], H / STORY[1]);
  const [w, h] = STORY, img = d.image, parts = d.records && d.records.slice(0, RECORDS), top = parts ? FOOT - 160 - parts.length * ROW[parts.length] : 0;
  // (over the records, the picture of the 3D goes up: the rider is above the figures, not behind)
  const up = parts && d.pose ? Math.min(420, 1400 - top) : 0;
  if (up) {
    ctx.fillStyle = '#0a0e1a';
    ctx.fillRect(0, 0, w, h);
  }
  if (img && img.width > img.height) {
    // a wide picture stays whole, over itself out of focus
    const [mid, room] = parts ? [(500 + top) / 2, top - 540] : [800, 620], ph = Math.min(room, (940 * img.height) / img.width), pw = (ph * img.width) / img.height, x = (w - pw) / 2, y = mid - ph / 2;
    ctx.filter = 'blur(38px) brightness(0.55)';
    cover(ctx, img, -80, -80, w + 160, h + 160);
    ctx.filter = 'none';
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, 28);
    ctx.clip();
    ctx.drawImage(img, x, y, pw, ph);
    ctx.restore();
  } else if (img) cover(ctx, img, 0, -up, w, h);
  const shade = (y0, y1, a, b) => {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, `rgba(8,12,24,${a})`);
    g.addColorStop(1, `rgba(8,12,24,${b})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, Math.min(y0, y1), w, Math.abs(y1 - y0));
  };
  shade(0, 640, 0.72, 0);
  if (parts) {
    shade(top - (up ? 150 : 260), top + 60, 0, 0.7);
    if (up) {
      shade(top + 60, h - up, 0.7, 1);
      shade(h - up, h, 1, 1);
    } else shade(top + 60, h, 0.7, 0.88);
  } else {
    shade(1080, 1420, 0, 0.78);
    shade(1420, h, 0.78, 0.86);
  }
  ctx.textBaseline = 'alphabetic';
  // (readable over a light rock as over the sky)
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = (14 * W) / STORY[0];
  // ---- title ----
  const t = lines(ctx, d.title || ' ', w - 2 * SIDE - 34, 84);
  let y = TOP;
  const tall = t.out.length * t.px * 1.14 + (d.sub ? 52 : 0);
  ctx.fillStyle = '#ff6a2b';
  ctx.beginPath();
  ctx.roundRect(SIDE, y, 10, tall, 5);
  ctx.fill();
  ctx.fillStyle = '#fff';
  for (const l of t.out) ctx.fillText(l, SIDE + 34, (y += t.px * 1.14) - t.px * 0.24, w - 2 * SIDE - 34);
  if (d.sub) {
    ctx.font = `600 34px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.86)';
    ctx.fillText(d.sub, SIDE + 34, y + 42, w - 2 * SIDE - 34);
  }
  if (parts) {
    drawRecords(ctx, parts, d.trace, top);
    return void ctx.restore();
  }
  // ---- figures, three in a row, from the bottom up ----
  const list = d.figures.slice(0, 6), rows = Math.ceil(list.length / 3), cell = (w - 2 * SIDE) / 3;
  const under = y + (d.sub ? 52 : 0);
  y = FOOT - rows * 152;
  list.forEach((f, i) => {
    const row = Math.floor(i / 3), x = SIDE + (i % 3) * cell, base = y + row * 152 + 140;
    ctx.font = `600 30px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.fillText(f.label, x, base - 78, cell - 16);
    let px = 74;
    const wide = () => {
      ctx.font = `800 ${px}px ${FONT}`;
      const a = ctx.measureText(f.value).width;
      ctx.font = `700 ${Math.round(px * 0.46)}px ${FONT}`;
      return [a, a + (f.unit ? 10 + ctx.measureText(f.unit).width : 0)];
    };
    while (px > 40 && wide()[1] > cell - 20) px -= 2;
    const [a] = wide();
    ctx.fillStyle = 'rgba(255,255,255,0.86)';
    if (f.unit) ctx.fillText(f.unit, x + a + 10, base);
    ctx.font = `800 ${px}px ${FONT}`;
    ctx.fillStyle = '#fff';
    ctx.fillText(f.value, x, base);
  });
  if (d.live) {
    const v = d.live;
    ctx.font = `800 118px ${FONT}`;
    ctx.fillStyle = '#ff6a2b';
    const big = `${fmtNum(v.power)} W`, a = ctx.measureText(big).width;
    ctx.fillText(big, SIDE, under + 140);
    ctx.font = `700 42px ${FONT}`;
    ctx.fillStyle = '#fff';
    ctx.fillText(`${fmtNum(v.power / v.kg, 1)} W/kg`, SIDE + a + 30, under + 88);
    ctx.fillText(`${fmtNum(v.speed * 3.6, 1)} km/h · ${fmtNum(v.grade, 1)} %`, SIDE + a + 30, under + 138);
  }
  ctx.restore();
}

// ---- the records: one below the other, over the watts of the whole ride ----
export const RECORDS = 4;
const ROW = [0, 400, 236, 196, 166]; // (height of each, by how many there are)

function drawRecords(ctx, parts, trace, top) {
  const w = STORY[0] - 2 * SIDE, n = parts.length, high = ROW[n];
  const text = (s, x, y, px, bold, color, right = false) => {
    ctx.font = `${bold} ${px}px ${FONT}`;
    const long = ctx.measureText(s).width;
    ctx.fillStyle = color;
    ctx.fillText(s, right ? x - long : x, y);
    return long;
  };
  parts.forEach((p, k) => {
    const y = top + k * high, big = n === 1 ? 210 : n === 2 ? 128 : n === 3 ? 108 : 92, name = n === 1 ? 46 : 34;
    if (k) {
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(SIDE, y - 2, w, 2);
    }
    const base = y + name + 10, long = text(durLabel(p.d), SIDE, base, name, 700, '#fff');
    if (p.record) {
      const px = Math.round(name * 0.68);
      ctx.save();
      ctx.shadowColor = 'transparent';
      ctx.font = `800 ${px}px ${FONT}`;
      const wide = ctx.measureText('RECORD').width + px * 1.3, x = SIDE + long + 20;
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.roundRect(x, base - name * 0.86, wide, px * 1.55, px * 0.78);
      ctx.fill();
      ctx.fillStyle = '#1c1500';
      ctx.fillText('RECORD', x + px * 0.65, base - name * 0.86 + px * 1.13);
      ctx.restore();
    }
    const foot = base + big * 0.86, a = text(fmtNum(p.watts), SIDE, foot, big, 800, '#ff6a2b');
    text('W', SIDE + a + big * 0.1, foot, Math.round(big * 0.46), 700, 'rgba(255,255,255,0.9)');
    const more = [['Vitesse moy.', fmtNum(p.speed * 3.6, 1), 'km/h'], ['W/kg', fmtNum(p.wkg, 2), ''], ...(n === 1 && p.hr ? [['Cœur moyen', fmtNum(p.hr), 'bpm']] : [])];
    if (n === 1) {
      const cell = w / 3;
      more.forEach(([label, v, unit], i) => {
        text(label, SIDE + i * cell, foot + 54, 30, 600, 'rgba(255,255,255,0.78)');
        const b = text(v, SIDE + i * cell, foot + 122, 68, 800, '#fff');
        text(unit, SIDE + i * cell + b + 10, foot + 122, 32, 700, 'rgba(255,255,255,0.86)');
      });
    } else {
      const px = n === 4 ? 54 : 62;
      more.forEach(([label, v, unit], i) => {
        const x = SIDE + (i ? 760 : 430);
        text(label, x, base, 28, 600, 'rgba(255,255,255,0.78)');
        const b = text(v, x, foot, px, 800, '#fff');
        text(unit, x + b + 10, foot, 30, 700, 'rgba(255,255,255,0.86)');
      });
    }
  });
  // where they are in the ride
  const V = trace || [], y1 = FOOT, tall = 112, cells = Math.min(235, V.length);
  if (cells < 2) return;
  ctx.shadowColor = 'transparent';
  const bars = Array.from({ length: cells }, (_, i) => {
    const a = Math.floor((i * V.length) / cells), b = Math.max(a + 1, Math.floor(((i + 1) * V.length) / cells));
    let sum = 0;
    for (let j = a; j < b; j++) sum += +V[j] || 0;
    return { a, b, v: sum / (b - a) };
  }), max = Math.max(1, ...bars.map((b) => b.v)), step = w / cells;
  bars.forEach((b, i) => {
    const t = Math.max(3, (b.v / max) * tall), on = parts.some((p) => b.b > p.i && b.a < p.i + p.d);
    ctx.fillStyle = on ? '#ff6a2b' : 'rgba(255,255,255,0.34)';
    ctx.fillRect(SIDE + i * step, y1 - t, Math.max(1, step - 1), t);
  });
}
