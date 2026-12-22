// Procedurally generated demo routes (fictional places) so the app can be
// tried without importing a GPX file.

const LAT0 = 45.2;
const LON0 = 5.9;
const KZ = 6371008.8 * (Math.PI / 180);
const KX = KZ * Math.cos(LAT0 * (Math.PI / 180));

function toLatLon(x, z) {
  return [LAT0 - z / KZ, LON0 + x / KX];
}

// Turtle-style path builder
function turtle() {
  const pts = [[0, 0]];
  let x = 0, z = 0, h = -Math.PI / 2; // heading north
  const step = 5;
  return {
    straight(len, wiggle = 0, seed = 0) {
      const n = Math.round(len / step);
      for (let i = 0; i < n; i++) {
        h += wiggle * Math.sin((i + seed) * 0.05) * 0.02;
        x += Math.cos(h) * step;
        z += Math.sin(h) * step;
        pts.push([x, z]);
      }
    },
    turn(deg, radius) {
      const ang = (deg * Math.PI) / 180;
      const arc = Math.abs(ang) * radius;
      const n = Math.max(2, Math.round(arc / (step * 0.6)));
      for (let i = 0; i < n; i++) {
        h += ang / n;
        x += Math.cos(h) * (arc / n);
        z += Math.sin(h) * (arc / n);
        pts.push([x, z]);
      }
    },
    pts,
  };
}

function withElevation(pts, eleAt) {
  let s = 0;
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (i) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const [lat, lon] = toLatLon(pts[i][0], pts[i][1]);
    out.push([+lat.toFixed(7), +lon.toFixed(7), +eleAt(s, i).toFixed(1)]);
  }
  return out;
}

export function demoClimb() {
  const t = turtle();
  t.straight(1200, 1, 3);
  t.turn(35, 120);
  t.straight(900, 1, 40);
  // hairpins up the mountain side
  for (let k = 0; k < 7; k++) {
    const dir = k % 2 === 0 ? 1 : -1;
    t.turn(dir * 150, 14);
    t.straight(380 + (k % 3) * 70, 0.6, k * 11);
  }
  t.turn(-50, 80);
  t.straight(1500, 1.5, 7);
  t.turn(70, 150);
  t.straight(900, 1, 2);
  // gradient profile (%), by distance
  const grade = (s) => {
    if (s < 1200) return 2 + (s / 1200) * 2;
    if (s < 2400) return 5.5 + Math.sin(s / 160) * 1.5;
    if (s < 6500) return 8 + Math.sin(s / 230) * 2.5;
    if (s < 8200) return 6.5 + Math.sin(s / 300) * 2;
    return -1 + Math.sin(s / 200);
  };
  let e = 620, last = 0;
  const pts = withElevation(t.pts, (s) => {
    e += (grade(s) / 100) * (s - last);
    last = s;
    return e;
  });
  return { name: 'Col des Brumes (démo)', points: pts, demo: true };
}

export function demoLoop() {
  const pts = [];
  const R0 = 2600;
  const N = 3400;
  for (let i = 0; i <= N; i++) {
    const p = (i / N) * Math.PI * 2;
    const r = R0 * (1 + 0.22 * Math.sin(3 * p) + 0.08 * Math.sin(7 * p + 1));
    pts.push([Math.cos(p) * r, Math.sin(p) * r]);
  }
  const out = withElevation(pts, (s, i) => {
    const p = (i / N) * Math.PI * 2;
    return 310 + 45 * Math.sin(2 * p) + 20 * Math.sin(5 * p + 0.5) + 8 * Math.sin(17 * p) + 3 * Math.sin(29 * p + 2);
  });
  return { name: 'Boucle des Vallons (démo)', points: out, demo: true };
}

export function demoFlat() {
  const t = turtle();
  t.straight(3000, 2, 1);
  t.turn(-60, 200);
  t.straight(4000, 2, 17);
  t.turn(80, 300);
  t.straight(3000, 2, 33);
  const pts = withElevation(t.pts, (s) => 40 + Math.sin(s / 900) * 6 + Math.sin(s / 260) * 1.5);
  return { name: 'Plaine du Littoral (démo)', points: pts, demo: true };
}

export const DEMO_ROUTES = [demoClimb, demoLoop, demoFlat];
