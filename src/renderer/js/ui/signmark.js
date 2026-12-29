// The small mark of a traffic light and of a stop sign, on the maps, the profiles and in the lists
const RED = '#e02020', S = Math.sin(Math.PI / 8), C = Math.cos(Math.PI / 8);
const CORNERS = [[C, -S], [C, S], [S, C], [-S, C], [-C, S], [-C, -S], [-S, -C], [S, -C]];

export const signSvg = (kind, size = 18) => (kind === 'light'
  ? `<svg class="sgm" width="${size}" height="${size}" viewBox="0 0 20 20" aria-hidden="true"><rect x="5" y="1" width="10" height="18" rx="3.2" fill="#10151f" stroke="#fff" stroke-width="1.2"/><circle cx="10" cy="5.1" r="2.3" fill="#ff3b3b"/><circle cx="10" cy="10" r="2.3" fill="#8a6a1e"/><circle cx="10" cy="14.9" r="2.3" fill="#1d6b3a"/></svg>`
  : `<svg class="sgm" width="${size}" height="${size}" viewBox="0 0 20 20" aria-hidden="true"><polygon points="${CORNERS.map(([x, y]) => `${(10 + 9 * x).toFixed(1)},${(10 + 9 * y).toFixed(1)}`).join(' ')}" fill="${RED}" stroke="#fff" stroke-width="1.3"/><text x="10" y="12.3" font-size="6.4" font-weight="900" font-family="Arial, sans-serif" text-anchor="middle" fill="#fff" letter-spacing="-.2">STOP</text></svg>`);

/** r: half its height, in pixels of the canvas */
export function drawSign(ctx, x, y, r, kind, on = false) {
  if (on) {
    ctx.beginPath();
    ctx.arc(x, y, r * 1.75, 0, 7);
    ctx.fillStyle = 'rgba(255,106,43,.45)';
    ctx.fill();
  }
  ctx.beginPath();
  if (r < 4.5) {
    // (too small for its shape)
    ctx.arc(x, y, r, 0, 7);
    ctx.fillStyle = kind === 'light' ? '#10151f' : RED;
    ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.35);
    ctx.strokeStyle = kind === 'light' ? '#ff5a5a' : '#fff';
    ctx.stroke();
    return;
  }
  ctx.lineJoin = 'round';
  if (kind === 'light') {
    ctx.roundRect(x - r * 0.58, y - r, r * 1.16, 2 * r, r * 0.36);
    ctx.fillStyle = '#10151f';
    ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.16);
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    [['#ff3b3b', -0.56], ['#8a6a1e', 0], ['#1d6b3a', 0.56]].forEach(([c, k]) => {
      ctx.beginPath();
      ctx.arc(x, y + r * k, r * 0.25, 0, 7);
      ctx.fillStyle = c;
      ctx.fill();
    });
    return;
  }
  CORNERS.forEach(([a, b], i) => ctx[i ? 'lineTo' : 'moveTo'](x + a * r, y + b * r));
  ctx.closePath();
  ctx.fillStyle = RED;
  ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.17);
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  if (r < 7) return; // (its shape and its colour say it)
  ctx.save();
  ctx.fillStyle = '#fff';
  ctx.font = `900 ${r * 0.66}px Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('STOP', x, y + r * 0.04, r * 1.55);
  ctx.restore();
}
