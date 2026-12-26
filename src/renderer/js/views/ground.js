// The ground of a view that has no picture (yet): a dark topographic chart.
// The heights are those of the track, carried on around it with soft hills
// that belong to the route (always the same for the same one).

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

// smooth noise, -1..1
function noise(seed) {
  const at = (i, j) => {
    let h = Math.imul(i ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul(j + seed, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    return ((h ^ (h >>> 13)) >>> 0) / 2147483648 - 1;
  };
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
}

/**
 * ctx, already scaled to css pixels; w, h: the size to fill; pts: [{ x, y, e }]
 * the track on it with its altitudes; seed: any text that belongs to the route
 */
export function paintGround(ctx, w, h, pts, seed) {
  const step = Math.max(5, Math.sqrt((w * h) / 2600)), nx = Math.ceil(w / step) + 1, ny = Math.ceil(h / step) + 1;
  const n1 = noise(hash(seed)), n2 = noise(hash(seed) ^ 0x5bd1e995);
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) {
    lo = Math.min(lo, p.e);
    hi = Math.max(hi, p.e);
  }
  if (!(hi >= lo)) lo = hi = 0;
  const span = Math.max(80, hi - lo), H = new Float32Array(nx * ny);
  let min = Infinity, max = -Infinity;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = i * step, y = j * step;
      let s = 0, sw = 0, near = 1e9;
      for (const p of pts) {
        const r2 = (p.x - x) ** 2 + (p.y - y) ** 2, k = 1 / (r2 + 500) ** 1.5;
        s += p.e * k;
        sw += k;
        near = Math.min(near, r2);
      }
      const far = Math.min(1, Math.sqrt(near) / 90);
      const e = (sw ? s / sw : lo) + span * (0.1 + 0.42 * far) * (n1(x / 88 + 7, y / 88) + 0.45 * n2(x / 37, y / 37 + 3));
      H[j * nx + i] = e;
      min = Math.min(min, e);
      max = Math.max(max, e);
    }
  }
  // soft light from the north-west
  const small = document.createElement('canvas');
  small.width = nx;
  small.height = ny;
  const sctx = small.getContext('2d'), img = sctx.createImageData(nx, ny), rise = (max - min) / 26;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = H[j * nx + Math.max(0, i - 1)] - H[j * nx + Math.min(nx - 1, i + 1)], b = H[Math.max(0, j - 1) * nx + i] - H[Math.min(ny - 1, j + 1) * nx + i];
      const light = Math.max(-1, Math.min(1, -(a + b) / 2 / rise / 3)), up = (H[j * nx + i] - min) / (max - min || 1), o = (j * nx + i) * 4;
      const l = 0.36 + 0.3 * up + 0.3 * light;
      img.data[o] = 10 + 22 * l;
      img.data[o + 1] = 17 + 34 * l;
      img.data[o + 2] = 34 + 60 * l;
      img.data[o + 3] = 255;
    }
  }
  sctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // (a grid point is the middle of its pixel)
  ctx.drawImage(small, -step / 2, -step / 2, nx * step, ny * step);
  // contour lines: every fifth one is stronger
  const every = [5, 10, 20, 25, 50, 100, 200, 500, 1000].find((v) => (max - min) / v <= 17) || 2000;
  const thin = new Path2D(), thick = new Path2D();
  for (let l = Math.ceil(min / every); l * every < max; l++) {
    const v = l * every + 1e-3, path = l % 5 ? thin : thick;
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = H[j * nx + i], b = H[j * nx + i + 1], c = H[(j + 1) * nx + i + 1], d = H[(j + 1) * nx + i];
        const k = (a > v ? 1 : 0) | (b > v ? 2 : 0) | (c > v ? 4 : 0) | (d > v ? 8 : 0);
        if (!k || k === 15) continue;
        const X = i * step, Y = j * step, t = (p, q) => ((v - p) / (q - p)) * step;
        const T = [X + t(a, b), Y], R = [X + step, Y + t(b, c)], B = [X + t(d, c), Y + step], L = [X, Y + t(a, d)];
        const seg = (p, q) => {
          path.moveTo(p[0], p[1]);
          path.lineTo(q[0], q[1]);
        };
        if (k === 1 || k === 14) seg(L, T);
        else if (k === 2 || k === 13) seg(T, R);
        else if (k === 4 || k === 11) seg(R, B);
        else if (k === 8 || k === 7) seg(B, L);
        else if (k === 3 || k === 12) seg(L, R);
        else if (k === 6 || k === 9) seg(T, B);
        else if (k === 5) {
          seg(L, T);
          seg(R, B);
        } else {
          seg(T, R);
          seg(B, L);
        }
      }
    }
  }
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(133,170,240,0.17)';
  ctx.lineWidth = 0.8;
  ctx.stroke(thin);
  ctx.strokeStyle = 'rgba(133,170,240,0.32)';
  ctx.lineWidth = 1.1;
  ctx.stroke(thick);
}
