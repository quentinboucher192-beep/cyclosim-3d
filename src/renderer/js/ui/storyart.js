// A story: 1080 × 1920, a picture that fills it, a title and the figures of the
// ride. The top and the bottom stay empty: the phone writes its own things there.
import { fmtNum, fmtTime } from './format.js';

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

function cover(ctx, img, x, y, w, h) {
  const iw = img.width, ih = img.height, k = Math.max(w / iw, h / ih);
  ctx.drawImage(img, (iw - w / k) / 2, (ih - h / k) / 2, w / k, h / k, x, y, w, h);
}

/**
 * @param {{ title: string, sub: string, figures: object[], image?: CanvasImageSource,
 *   live?: { power, kg, speed, grade } }} d
 *   image: none over the pictures of a film; live: what the rider does now
 */
export function drawStory(ctx, W, H, d) {
  ctx.save();
  ctx.scale(W / STORY[0], H / STORY[1]);
  const [w, h] = STORY, img = d.image;
  if (img && img.width > img.height) {
    // a wide picture stays whole, over itself out of focus
    const ph = Math.min(620, (940 * img.height) / img.width), pw = (ph * img.width) / img.height, x = (w - pw) / 2, y = 800 - ph / 2;
    ctx.filter = 'blur(38px) brightness(0.55)';
    cover(ctx, img, -80, -80, w + 160, h + 160);
    ctx.filter = 'none';
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, 28);
    ctx.clip();
    ctx.drawImage(img, x, y, pw, ph);
    ctx.restore();
  } else if (img) cover(ctx, img, 0, 0, w, h);
  const shade = (y0, y1, a, b) => {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, `rgba(8,12,24,${a})`);
    g.addColorStop(1, `rgba(8,12,24,${b})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, Math.min(y0, y1), w, Math.abs(y1 - y0));
  };
  shade(0, 640, 0.72, 0);
  shade(1080, 1420, 0, 0.78);
  shade(1420, h, 0.78, 0.86);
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
