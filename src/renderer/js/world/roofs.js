// The roofs of the houses, whatever their outline. A house is cut into wings
// (rectangles, or nearly), each under slopes of its own that start from the same
// eaves: two slopes and a ridge, four of them (a hipped roof), or two with
// their ends cut at half height; the roof of a wing runs into that of the house.
// The walls rise up to it: top() tells how high, all along a wall.
import * as THREE from 'three';
import { PLAIN } from './houselook.js';

// ------------------------------------------------------------- outlines ---
export function polyArea(pts) {
  let s = 0;
  const m = pts.length / 2;
  for (let i = 0, j = m - 1; i < m; j = i++) s += pts[j * 2] * pts[i * 2 + 1] - pts[i * 2] * pts[j * 2 + 1];
  return s / 2;
}

// Minimum-area oriented rectangle around the outline:
// { cx, cz, ux, uz (long axis), A (half length), B (half width) }
export function orientedBox(pts) {
  const m = pts.length / 2;
  let best = null;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    let ux = pts[j * 2] - pts[i * 2], uz = pts[j * 2 + 1] - pts[i * 2 + 1];
    const l = Math.hypot(ux, uz);
    if (l < 0.5) continue;
    ux /= l;
    uz /= l;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let k = 0; k < m; k++) {
      const x = pts[k * 2], z = pts[k * 2 + 1];
      const a = x * ux + z * uz, b = -x * uz + z * ux;
      a0 = Math.min(a0, a);
      a1 = Math.max(a1, a);
      b0 = Math.min(b0, b);
      b1 = Math.max(b1, b);
    }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  if (!best) return null;
  let { ux, uz, a0, a1, b0, b1 } = best;
  // long axis first
  if (b1 - b0 > a1 - a0) {
    [ux, uz] = [-uz, ux];
    [a0, a1, b0, b1] = [b0, b1, -a1, -a0];
  }
  const ac = (a0 + a1) / 2, bc = (b0 + b1) / 2;
  return { area: best.area, ux, uz, cx: ac * ux - bc * uz, cz: ac * uz + bc * ux, A: (a1 - a0) / 2, B: (b1 - b0) / 2 };
}

// The outline [x0, z0, x1, z1...] without the points less than `tol` metres
// off the line between their neighbours.
export function plainOutline(pts, tol) {
  let q = [];
  for (let k = 0; k < pts.length; k += 2) q.push([pts[k], pts[k + 1]]);
  for (let pass = 0; pass < 3 && q.length > 4; pass++) {
    const m = q.length, keep = [];
    for (let k = 0; k < m; k++) {
      const p = keep.length ? keep[keep.length - 1] : q[(k + m - 1) % m], c = q[k], n = q[(k + 1) % m];
      const dx = n[0] - p[0], dz = n[1] - p[1], l = Math.hypot(dx, dz);
      const off = l > 0.01 ? Math.abs((c[0] - p[0]) * dz - (c[1] - p[1]) * dx) / l : 0;
      if (off < tol && m - k + keep.length > 4) continue;
      keep.push(c);
    }
    if (keep.length === m) break;
    q = keep;
  }
  return new Float64Array(q.flat());
}

// The outline with as few of its points as keep it within `tol` metres.
export function fewPoints(pts, tol) {
  const n = pts.length / 2;
  if (n < 5) return pts;
  const away = (i) => {
    let at = 0, best = -1;
    for (let k = 0; k < n; k++) {
      const d = Math.hypot(pts[k * 2] - pts[i * 2], pts[k * 2 + 1] - pts[i * 2 + 1]);
      if (d > best) {
        best = d;
        at = k;
      }
    }
    return at;
  };
  const p = away(0), q = away(p), keep = new Set([p, q]);
  const go = (a, b) => {
    const ax = pts[a * 2], az = pts[a * 2 + 1], dx = pts[b * 2] - ax, dz = pts[b * 2 + 1] - az, l = Math.hypot(dx, dz) || 1e-6;
    let most = tol, at = -1;
    for (let k = (a + 1) % n; k !== b; k = (k + 1) % n) {
      const off = Math.abs((pts[k * 2] - ax) * dz - (pts[k * 2 + 1] - az) * dx) / l;
      if (off > most) {
        most = off;
        at = k;
      }
    }
    if (at < 0) return;
    keep.add(at);
    go(a, at);
    go(at, b);
  };
  go(p, q);
  go(q, p);
  return new Float64Array([...keep].sort((a, b) => a - b).flatMap((k) => [pts[k * 2], pts[k * 2 + 1]]));
}

// ---------------------------------------------------------------- wings ---
// A wing: its corners { x, z, c }, turning the same way as the outline; c: the
// cut that its side from this corner to the next lies on (0: a true side).
const flat = (q) => q.flatMap((p) => [p.x, p.z]);

function clean(q) {
  let r = q;
  for (let pass = 0; pass < 3; pass++) {
    const n = r.length, keep = [];
    for (let k = 0; k < n; k++) {
      const p = keep.length ? keep[keep.length - 1] : r[(k + n - 1) % n], c = r[k], m = r[(k + 1) % n], dx = m.x - p.x, dz = m.z - p.z, l = Math.hypot(dx, dz);
      if (n - k + keep.length > 4 || keep.length > 3) {
        if (Math.hypot(m.x - c.x, m.z - c.z) < 0.06) continue; // (its side is a point)
        if (p.c === c.c && l > 0.01 && Math.abs((c.x - p.x) * dz - (c.z - p.z) * dx) / l < 0.03) continue;
      }
      keep.push(c);
    }
    if (keep.length === n) break;
    r = keep;
  }
  return r;
}

const fits = (q) => {
  const f = flat(q), box = orientedBox(f), area = Math.abs(polyArea(f));
  return { q, box, area, fill: box ? area / Math.max(box.area, 1e-6) : 0 };
};

// The best place to cut a wing in two: a line that goes on from one of the
// sides of a corner turned inwards.
function bestCut(q, id) {
  const n = q.length;
  let best = null;
  for (let k = 0; k < n; k++) {
    const p = q[(k + n - 1) % n], c = q[k], m = q[(k + 1) % n], ax = c.x - p.x, az = c.z - p.z, bx = m.x - c.x, bz = m.z - c.z, la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    if (la < 1e-3 || lb < 1e-3 || ax * bz - az * bx > -0.25 * la * lb) continue;
    for (const [dx, dz] of [[ax / la, az / la], [-bx / lb, -bz / lb]]) {
      let t = Infinity, at = -1;
      for (let i = 0; i < n; i++) {
        if (i === k || i === (k + n - 1) % n) continue;
        const a = q[i], b = q[(i + 1) % n], ex = b.x - a.x, ez = b.z - a.z, det = dx * ez - dz * ex;
        if (Math.abs(det) < 1e-9) continue;
        const wx = a.x - c.x, wz = a.z - c.z, u = (wx * ez - wz * ex) / det, v = (wx * dz - wz * dx) / det;
        if (u > 0.05 && u < t && v >= 0 && v <= 1) {
          t = u;
          at = i;
        }
      }
      if (at < 0) continue;
      const h = { x: c.x + dx * t, z: c.z + dz * t, c: q[at].c }, one = [], two = [h];
      for (let i = k; ; i = (i + 1) % n) {
        one.push(q[i]);
        if (i === at) break;
      }
      one.push({ x: h.x, z: h.z, c: id });
      for (let i = (at + 1) % n; i !== k; i = (i + 1) % n) two.push(q[i]);
      two.push({ x: c.x, z: c.z, c: id });
      const a = clean(one), b = clean(two);
      if (a.length < 3 || b.length < 3) continue;
      const f = fits(a), g = fits(b);
      if (!f.box || !g.box) continue;
      const all = f.area + g.area, thin = (w) => (w.box.B < 0.9 ? 0.3 : w.box.B < 1.3 ? 0.08 : 0) + (w.area < 5 ? 0.2 : 0);
      const score = (f.area * f.fill + g.area * g.fill) / all + (0.04 * Math.max(f.area, g.area)) / all - thin(f) - thin(g);
      if (!best || score > best.score) best = { score, one: f, two: g };
    }
  }
  return best;
}

function wingsOf(outline, most) {
  const q = [];
  for (let k = 0; k < outline.length; k += 2) q.push({ x: outline[k], z: outline[k + 1], c: 0 });
  const wings = [fits(clean(q))];
  for (let id = 1; id < 7 && wings.length < most; id++) {
    let w = null;
    for (const a of wings) if (!a.done && a.box && a.fill < 0.88 && a.area > 14 && (!w || a.box.area - a.area > w.box.area - w.area)) w = a;
    if (!w) break;
    const cut = bestCut(w.q, id);
    if (cut && cut.score > w.fill + 0.07) wings.splice(wings.indexOf(w), 1, cut.one, cut.two);
    else w.done = true;
  }
  return wings;
}

// ---------------------------------------------------------------- roofs ---
const dot = (w, x, z) => x * w.ux + z * w.uz;
// (a slope: its height at x, z is c - s * how far out, along (dx, dz))
const slope = (dx, dz, s, c) => ({ dx, dz, s, c });
const high = (p, x, z) => p.c - p.s * (x * p.dx + z * p.dz);
export const roofAt = (w, x, z) => {
  let y = Infinity;
  for (const p of w.planes) y = Math.min(y, high(p, x, z));
  return y;
};

/** The roof over an outline. eave: the height of its eaves; rise: of its ridge
 * above them; form: 'gable', 'hip', 'half' (cut at half height), 'apse' (a hip
 * at its eastern end), 'lean' (one slope, down along `down`) or 'spire'; axis:
 * the way its ridge goes, or null; over: how far it goes beyond the walls;
 * taken(x, z): is there another house there? Null if this outline cannot have one. */
export function planRoof(pts, { eave, rise, form = 'gable', axis = null, over = 0.42, most = 5, least = 0.6, wide = 24, down = null, taken = null }) {
  const outline = fewPoints(pts, form === 'spire' ? 0.8 : form === 'apse' ? 1 : 0.3);
  if (outline.length < 6) return null;
  if (form === 'lean') {
    const q = [];
    for (let k = 0; k < outline.length; k += 2) q.push({ x: outline[k], z: outline[k + 1], c: 0 });
    const w = fits(q);
    if (!w.box) return null;
    let lo = -Infinity, hi = Infinity;
    for (const p of q) {
      const d = p.x * down[0] + p.z * down[1];
      lo = Math.max(lo, d);
      hi = Math.min(hi, d);
    }
    const s = rise / Math.max(lo - hi, 0.5);
    Object.assign(w, { ux: -down[1], uz: down[0], planes: [slope(down[0], down[1], s, eave + s * lo)], ridge: eave + rise, slope: s });
    return finish([w], { eave, over, lean: true });
  }
  const wings = axis || form === 'spire' ? [fits(clean(flatToCorners(outline)))] : wingsOf(outline, most);
  let main = null;
  for (const w of wings) {
    if (!w.box || w.fill < least || w.box.B > wide) return null;
    if (!main || w.area > main.area) main = w;
  }
  // ---- which wings touch, and along what
  const near = [];
  for (let i = 0; i < wings.length; i++) for (let j = i + 1; j < wings.length; j++) for (const [a, ka] of sides(wings[i])) for (const [b, kb] of sides(wings[j])) {
    if (!a.c || a.c !== b.c) continue;
    const dx = ka.x - a.x, dz = ka.z - a.z, l = Math.hypot(dx, dz);
    if (l < 0.3) continue;
    const t = [b, kb].map((p) => ((p.x - a.x) * dx + (p.z - a.z) * dz) / (l * l)), lo = Math.max(0, Math.min(...t)), hi = Math.min(1, Math.max(...t));
    if ((hi - lo) * l < 0.3) continue;
    near.push({ i, j, x0: a.x + dx * lo, z0: a.z + dz * lo, x1: a.x + dx * hi, z1: a.z + dz * hi, l: (hi - lo) * l, tx: dx / l, tz: dz / l, id: a.c });
  }
  // ---- the way each ridge goes: that of the house first, then those of its wings
  const turnTo = (w, ux, uz) => {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const p of w.q) {
      const a = p.x * ux + p.z * uz, b = -p.x * uz + p.z * ux;
      a0 = Math.min(a0, a);
      a1 = Math.max(a1, a);
      b0 = Math.min(b0, b);
      b1 = Math.max(b1, b);
    }
    Object.assign(w, { ux, uz, a0, a1, b0, b1, A: (a1 - a0) / 2, B: (b1 - b0) / 2 });
  };
  if (axis) turnTo(main, axis[0], axis[1]);
  else {
    let { ux, uz } = main.box;
    if (main.box.A < main.box.B * 1.2) {
      let best = 0;
      for (const n of near) if ((wings[n.i] === main || wings[n.j] === main) && n.l > best) {
        best = n.l;
        [ux, uz] = Math.abs(n.tx * ux + n.tz * uz) > 0.7 ? [ux, uz] : [-uz, ux];
      }
    }
    turnTo(main, ux, uz);
  }
  const S = Math.min(1.35, rise / main.B), todo = [main];
  for (let k = 0; k < todo.length; k++) for (const n of near) {
    const p = todo[k], w = wings[n.i] === p ? wings[n.j] : wings[n.j] === p ? wings[n.i] : null;
    if (!w || w.ux !== undefined) continue;
    const { ux, uz } = w.box, along = Math.abs(p.ux * n.tx + p.uz * n.tz) > 0.7, cross = Math.abs(ux * n.tx + uz * n.tz) > 0.7;
    // (across the cut: as wide as its box is that way)
    const width = cross ? w.box.A : w.box.B, deep = cross ? w.box.B : w.box.A;
    if (along && width > p.B * 1.3 + 0.3 && deep * 2 < 3.4) {
      // a shallow one, all along the house: one slope that goes on from its roof
      const s = 0.42 * S;
      let far = -Infinity;
      const nx = n.tz, nz = -n.tx, side = Math.sign((w.box.cx - n.x0) * nx + (w.box.cz - n.z0) * nz) || 1;
      for (const q of w.q) far = Math.max(far, (q.x * nx + q.z * nz) * side);
      turnTo(w, n.tx, n.tz);
      w.lean = slope(nx * side, nz * side, s, eave + s * far);
    } else if (along && (width <= p.B * 1.3 + 0.3 || deep > width)) cross ? turnTo(w, -uz, ux) : turnTo(w, ux, uz);
    else turnTo(w, ux, uz);
    todo.push(w);
  }
  for (const w of wings) if (w.ux === undefined) turnTo(w, w.box.ux, w.box.uz);
  // ---- their slopes
  for (const w of wings) {
    w.slope = S;
    // (not higher than the house it leans on)
    if (w !== main) w.slope = Math.min(S, Math.max(0.12, (S * main.B - 0.04) / w.B));
    w.ridge = eave + w.slope * w.B;
    w.free = [true, true]; // (are its ends in the open?)
    if (w.lean) {
      w.planes = [w.lean];
      w.ridge = eave + w.lean.s * w.B * 2;
      w.slope = w.lean.s;
    }
  }
  for (const n of near) for (const w of [wings[n.i], wings[n.j]]) {
    if (Math.abs(w.ux * n.tx + w.uz * n.tz) > 0.7) continue;
    const a = dot(w, (n.x0 + n.x1) / 2, (n.z0 + n.z1) / 2);
    w.free[a > (w.a0 + w.a1) / 2 ? 1 : 0] = false;
  }
  for (const w of wings) {
    if (w.planes) continue;
    const vx = -w.uz, vz = w.ux;
    w.planes = [slope(vx, vz, w.slope, eave + w.slope * w.b1), slope(-vx, -vz, w.slope, eave - w.slope * w.b0)];
    if (form === 'gable') continue;
    const k = form === 'hip' ? 1.12 : form === 'half' ? 1.3 : 1, s = form === 'half' ? Math.max(0.9, w.slope * k) : w.slope * k, up = form === 'half' ? 0.52 * (w.ridge - eave) : 0;
    // (its ridge must keep some length)
    if (form !== 'spire' && (w.ridge - eave - up) / s > w.A * 0.98) continue;
    const mid = (w.b0 + w.b1) / 2, end = (e) => {
      if (!w.free[e] || (form === 'apse' && (w !== main || w.ux > 0 !== e > 0))) return;
      const a = e ? w.a1 : w.a0, d = e ? 1 : -1;
      if (taken && taken((a + 0.8 * d) * w.ux + mid * vx, (a + 0.8 * d) * w.uz + mid * vz)) return;
      w.planes.push(slope(w.ux * d, w.uz * d, s, eave + up + s * a * d));
      w.hips = up ? 0.5 : 1;
    };
    end(1);
    end(0);
  }
  // ---- how far each one goes into its neighbours
  const inner = [];
  for (const n of near) for (const [a, b] of [[wings[n.i], wings[n.j]], [wings[n.j], wings[n.i]]]) {
    const across = (w) => Math.abs(w.ux * n.tx + w.uz * n.tz) < 0.7;
    if ((across(a) || a.lean) && !across(b) && !b.lean) {
      const go = a.lean ? (a.ridge - eave) / Math.max(b.slope - a.slope, 0.05) : (a.ridge - eave) / b.slope;
      (a.into ||= new Map()).set(n.id, Math.min(go + 0.25, b.B));
    } else if (across(a) && !a.lean) {
      // its gable stands above the other roof: the wall between them
      if (a.ridge > b.ridge + 0.1 || (across(b) && a.B > b.B + 0.1)) inner.push({ of: a, by: b, ...n });
      if (a.ridge <= b.ridge) (a.stop ||= new Set()).add(n.id);
    }
  }
  return finish(wings, { eave, over, inner, main });
}
const flatToCorners = (o) => Array.from({ length: o.length / 2 }, (_, k) => ({ x: o[k * 2], z: o[k * 2 + 1], c: 0 }));
function* sides(w) {
  for (let k = 0; k < w.q.length; k++) yield [w.q[k], w.q[(k + 1) % w.q.length]];
}

function finish(wings, { eave, over, inner = [], main = wings[0], lean = false }) {
  const vx = -main.uz, vz = main.ux, cx = main.box.cx, cz = main.box.cz, mid = main.b0 === undefined ? 0 : (main.b0 + main.b1) / 2 - (cx * vx + cz * vz);
  const plan = {
    wings, eave, over, inner, main, lean, ridge: main.ridge, slope: main.slope, hips: main.hips || 0,
    // (the main roof, seen from the middle of its ridge)
    cx: cx + vx * mid, cz: cz + vz * mid, ux: main.ux, uz: main.uz, vx, vz, pts: flat(main.q),
  };
  plan.across = (x, z) => (x - plan.cx) * vx + (z - plan.cz) * vz;
  plan.along = (x, z) => (x - plan.cx) * main.ux + (z - plan.cz) * main.uz;
  plan.at = (x, z) => roofAt(main, x, z);
  plan.top = (ax, az, bx, bz) => profile(wings, eave, ax, az, bx, bz);
  return plan;
}

// The top of a wall from a to b: [how far along it (0 to 1), height] one after
// the other (twice the same place: a step). With .wing: whose roof it carries.
function profile(wings, eave, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1e-6, on = [], T = [0, 1];
  for (const w of wings) {
    let t0 = 0, t1 = 1;
    if (w.a0 !== undefined && wings.length > 1) {
      for (const [ux, uz, lo, hi, e] of [[w.ux, w.uz, w.a0, w.a1, 0.12], [-w.uz, w.ux, w.b0, w.b1, 0.6]]) {
        const p = ax * ux + az * uz, d = dx * ux + dz * uz;
        if (Math.abs(d) < 1e-6) {
          if (p < lo - e || p > hi + e) t1 = -1;
          continue;
        }
        const a = (lo - e - p) / d, b = (hi + e - p) / d;
        t0 = Math.max(t0, Math.min(a, b));
        t1 = Math.min(t1, Math.max(a, b));
      }
    }
    if ((t1 - t0) * len < 0.05) continue;
    on.push({ w, t0, t1, f: w.planes.map((p) => [high(p, ax, az), high(p, bx, bz) - high(p, ax, az)]) });
    T.push(t0, t1);
  }
  const lines = on.flatMap((o) => o.f);
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const d = lines[i][1] - lines[j][1];
    if (Math.abs(d) > 1e-6) {
      const t = (lines[j][0] - lines[i][0]) / d;
      if (t > 0 && t < 1) T.push(t);
    }
  }
  T.sort((a, b) => a - b);
  const out = [];
  let wing = null, most = 0;
  const put = (t, y) => {
    const n = out.length;
    if (n && Math.abs(out[n - 1][0] - t) * len < 0.01 && Math.abs(out[n - 1][1] - y) < 0.02) return;
    // (on the line of the two before it: they are one)
    if (n > 1) {
      const p = out[n - 2], q = out[n - 1];
      if (t - p[0] > 1e-6 && Math.abs(p[1] + ((y - p[1]) * (q[0] - p[0])) / (t - p[0]) - q[1]) < 0.004) out.pop();
    }
    out.push([t, y]);
  };
  for (let k = 0; k + 1 < T.length; k++) {
    const a = T[k], b = T[k + 1];
    if ((b - a) * len < 0.01) continue;
    const m = (a + b) / 2;
    let y = -Infinity, l = null, of = null;
    for (const o of on) {
      if (m < o.t0 || m > o.t1) continue;
      let h = Infinity, g = null;
      for (const f of o.f) {
        const v = f[0] + f[1] * m;
        if (v < h) {
          h = v;
          g = f;
        }
      }
      if (h > y) {
        y = h;
        l = g;
        of = o.w;
      }
    }
    if (of && (b - a) * len > most) {
      most = (b - a) * len;
      wing = of;
    }
    put(a, l ? l[0] + l[1] * a : eave);
    put(b, l ? l[0] + l[1] * b : eave);
  }
  if (out.length < 2) return Object.assign([[0, eave], [1, eave]], { wing });
  out[0][0] = 0;
  out[out.length - 1][0] = 1;
  return Object.assign(out, { wing });
}

/** The wall of a gable above the roof of a lower wing: strips { x0, z0, x1, z1,
 * lo0, lo1, hi0, hi1 }, and the way it faces. */
export function innerWalls(plan) {
  const out = [];
  for (const { of, by, x0, z0, x1, z1 } of plan.inner) {
    const a = profile([of], plan.eave, x0, z0, x1, z1), b = profile([by], plan.eave, x0, z0, x1, z1), T = [...new Set([...a, ...b].map((p) => p[0]))].sort((p, q) => p - q);
    const at = (f, t) => {
      for (let k = 0; k + 1 < f.length; k++) if (t <= f[k + 1][0] + 1e-9 && f[k + 1][0] > f[k][0]) return f[k][1] + ((f[k + 1][1] - f[k][1]) * (t - f[k][0])) / (f[k + 1][0] - f[k][0]);
      return f[f.length - 1][1];
    };
    const l = Math.hypot(x1 - x0, z1 - z0), nx = (z1 - z0) / l, nz = -(x1 - x0) / l, s = Math.sign((by.box.cx - x0) * nx + (by.box.cz - z0) * nz) || 1, strips = [];
    for (let k = 0; k + 1 < T.length; k++) {
      const p = T[k], q = T[k + 1], lo0 = at(b, p) - 0.3, lo1 = at(b, q) - 0.3, hi0 = at(a, p), hi1 = at(a, q);
      if (hi0 - lo0 < 0.32 && hi1 - lo1 < 0.32) continue;
      strips.push({ t0: p * l, t1: q * l, x0: x0 + (x1 - x0) * p, z0: z0 + (z1 - z0) * p, x1: x0 + (x1 - x0) * q, z1: z0 + (z1 - z0) * q, lo0: Math.min(lo0, hi0), lo1: Math.min(lo1, hi1), hi0, hi1 });
    }
    if (strips.length) out.push({ n: [nx * s, 0, nz * s], l, strips });
  }
  return out;
}

// -------------------------------------------------------------- geometry ---
// What lies on the inner side of a line (f >= 0), the sides keeping their mark.
function clip(poly, f, mark) {
  const out = [], n = poly.length, v = poly.map((p) => f(p.x, p.z));
  for (let k = 0; k < n; k++) {
    const p = poly[k], q = poly[(k + 1) % n], a = v[k], b = v[(k + 1) % n];
    if (a >= 0) out.push(p);
    if (a >= 0 !== b >= 0) {
      const t = a / (a - b);
      out.push({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t, m: a >= 0 ? mark : p.m });
    }
  }
  return out;
}

const EAVE = 1, GABLE = 2, HIDDEN = 3; // (marks of the sides; below 0: the line where two slopes meet)
const THICK = 0.13;

// a wing with its overhang: each side moved out by its own width
function overhang(w, over) {
  const m = w.q.length, side = [];
  for (const [p, n] of sides(w)) {
    const dx = n.x - p.x, dz = n.z - p.z, l = Math.hypot(dx, dz) || 1e-6, nx = dz / l, nz = -dx / l;
    let best = w.planes[0], y = Infinity;
    for (const s of w.planes) {
      const h = high(s, (p.x + n.x) / 2 + nx * 0.05, (p.z + n.z) / 2 + nz * 0.05);
      if (h < y) {
        y = h;
        best = s;
      }
    }
    const eave = nx * best.dx + nz * best.dz > 0.7, into = p.c && w.into && w.into.get(p.c), stop = p.c && w.stop && w.stop.has(p.c);
    side.push({ nx, nz, l, p, n, tx: dx / l, tz: dz / l, mark: into || stop || (p.c && eave) ? HIDDEN : eave ? EAVE : GABLE, o: into || (stop ? 0.03 : eave ? over : over * 0.6), true: !p.c, eave, plane: best });
  }
  const out = side.map((f, k) => {
    const e = side[(k + m - 1) % m], p = f.p, det = e.nx * f.nz - e.nz * f.nx;
    let dx, dz;
    if (Math.abs(det) < 0.2) {
      dx = ((e.nx + f.nx) / 2) * f.o;
      dz = ((e.nz + f.nz) / 2) * f.o;
    } else {
      dx = (e.o * f.nz - f.o * e.nz) / det;
      dz = (f.o * e.nx - e.o * f.nx) / det;
    }
    const l = Math.hypot(dx, dz), most = Math.max(e.o, f.o) * 1.9, k1 = l > most ? most / l : 1;
    return { x: p.x + dx * k1, z: p.z + dz * k1, m: f.mark };
  });
  return { out, side };
}

/** The roof itself. bld: where it goes (Builder in buildings.js); look: its
 * tiles; soffit: the colour under the eaves; gutter: its colour, or null;
 * near: with what is only seen from near (from below, the rows of tiles where
 * two slopes meet, the gutters); foot: down to where the pipe goes;
 * at: a random number for the place of the pipe; num: that of the house. */
export function buildRoof(bld, plan, look, { soffit, gutter = null, near = true, foot = 0, at = 0.2, num = 0, edge, tint, box }) {
  const tiles = [look.id, num, look.moss, 0], plain = [PLAIN, num, 0, 0], row = [PLAIN, num, 0, look.clay ? 1 : 0];
  let pipe = null;
  for (const w of plan.wings) {
    const { out, side } = overhang(w, plan.over);
    w.planes.forEach((pl, i) => {
      let poly = out;
      w.planes.forEach((q, j) => {
        if (j !== i && poly.length > 2) poly = clip(poly, (x, z) => high(q, x, z) - high(pl, x, z), -1 - j);
      });
      if (poly.length < 3) return;
      let tris;
      try {
        tris = THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p.x, p.z)), []);
      } catch {
        return;
      }
      const nl = Math.hypot(1, pl.s), nrm = [(pl.dx * pl.s) / nl, 1 / nl, (pl.dz * pl.s) / nl], dn = nrm.map((v) => -v), Y = poly.map((p) => high(pl, p.x, p.z));
      const uv = poly.map((p, k) => [p.x * pl.dz - p.z * pl.dx, ((w.ridge - Y[k]) / pl.s) * nl]), P = (k, h) => [poly[k].x, Y[k] - h, poly[k].z];
      for (const [a, b, c] of tris) {
        bld.cur[0] = tiles;
        bld.tri(P(a, 0), P(b, 0), P(c, 0), nrm, uv[a], uv[b], uv[c], tint);
        if (!near) continue;
        bld.cur[0] = plain;
        bld.tri(P(a, THICK), P(b, THICK), P(c, THICK), dn, uv[a], uv[b], uv[c], soffit);
      }
      // ---- its edges
      for (let k = 0; k < poly.length; k++) {
        const j = (k + 1) % poly.length, p = poly[k], n = poly[j], dx = n.x - p.x, dz = n.z - p.z, l = Math.hypot(dx, dz);
        if (l < 0.05 || p.m === HIDDEN) continue;
        if (p.m < 0) {
          // where two slopes meet, once: a row of round tiles, or a folded sheet
          if (!near || i > -1 - p.m || l < 0.3) continue;
          bld.near(true);
          bld.cur[0] = row;
          const r = look.clay ? 0.15 : 0.12, up = look.clay ? 0.075 : 0.035, tx = dx / l, tz = dz / l, len = Math.hypot(l, Y[j] - Y[k]);
          const R = (q, y, e, o, h) => {
            const x = q.x + tx * 0.04 * e - tz * o, z = q.z + tz * 0.04 * e + tx * o;
            return [x, h === null ? roofAt(w, x, z) + 0.012 : y + h, z];
          };
          for (const q of [-1, 1]) {
            bld.quad(R(p, Y[k], -1, q * r, null), R(n, Y[j], 1, q * r, null), R(n, Y[j], 1, q * r * 0.45, up * 0.8), R(p, Y[k], -1, q * r * 0.45, up * 0.8), [-tz * q * 0.75, 0.66, tx * q * 0.75], [0, 0], [len, 0], [len, 0.1], [0, 0.1], edge);
            bld.quad(R(p, Y[k], -1, q * r * 0.45, up * 0.8), R(n, Y[j], 1, q * r * 0.45, up * 0.8), R(n, Y[j], 1, 0, up), R(p, Y[k], -1, 0, up), [-tz * q * 0.3, 0.95, tx * q * 0.3], [0, 0], [len, 0], [len, 0.1], [0, 0.1], edge);
          }
          bld.near(false);
          continue;
        }
        // a board under the eaves with its gutter, the edge of the tiles on the gables
        const nx = dz / l, nz = -dx / l, end = p.m === GABLE;
        bld.cur[0] = end ? row : plain;
        bld.quad([p.x, Y[k] - THICK, p.z], [n.x, Y[j] - THICK, n.z], [n.x, Y[j], n.z], [p.x, Y[k], p.z], [nx, 0, nz], [0, 0.1], [l, 0.1], [l, 0], [0, 0], end ? edge : soffit);
        bld.cur[0] = plain;
        if (gutter && !end && l > 1 && Math.abs(Y[k] - Y[j]) < 0.5) {
          const H = (q, y, o, h) => [q.x + nx * o, y + h, q.z + nz * o], g = [0.4, 0.9];
          const face = (a, b, c, e, fn) => bld.quad(a, b, c, e, fn, g, g, g, g, gutter);
          bld.near(true);
          face(H(p, Y[k], 0.13, -0.16), H(n, Y[j], 0.13, -0.16), H(n, Y[j], 0.13, -0.03), H(p, Y[k], 0.13, -0.03), [nx, 0, nz]);
          face(H(p, Y[k], 0, -0.16), H(n, Y[j], 0, -0.16), H(n, Y[j], 0.13, -0.16), H(p, Y[k], 0.13, -0.16), [0, -1, 0]);
          face(H(p, Y[k], 0, -0.16), H(p, Y[k], 0.13, -0.16), H(p, Y[k], 0.13, -0.03), H(p, Y[k], 0, -0.03), [-dx / l, 0, -dz / l]);
          face(H(n, Y[j], 0, -0.16), H(n, Y[j], 0.13, -0.16), H(n, Y[j], 0.13, -0.03), H(n, Y[j], 0, -0.03), [dx / l, 0, dz / l]);
          bld.near(false);
        }
      }
    });
    for (const f of side) if (f.eave && f.true && f.l > 2) for (const s of [0, 1]) if (gutter && w === plan.main && f.plane === w.planes[s] && (!pipe || !pipe[s] || f.l > pipe[s].l)) (pipe ||= [])[s] = f;
  }
  // ---- a pipe from each gutter of the house down to the ground
  if (pipe) for (const f of pipe) {
    if (!f) continue;
    const a = (at = (at * 7.13) % 1) < 0.5 ? 0.3 : f.l - 0.3, P = (t, b, y) => [f.p.x + f.tx * t + f.nx * b, y, f.p.z + f.tz * t + f.nz * b], q = P(a, f.o, 0), y = roofAt(plan.main, q[0], q[2]);
    bld.cur[0] = plain;
    bld.near(true);
    box(bld, P, f.tx, f.tz, f.nx, f.nz, a - 0.045, a + 0.045, 0.06, 0.15, foot - 0.2, y - 0.3, gutter);
    // the elbow back to the gutter
    box(bld, P, f.tx, f.tz, f.nx, f.nz, a - 0.04, a + 0.04, 0.06, f.o + 0.06, y - 0.3, y - 0.15, gutter);
    bld.near(false);
  }
}
