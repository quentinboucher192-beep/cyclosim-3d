// The ride for the other screens (ui/screens.js, src/main/ecran.js): the drawing of the
// route once, then the figures four times a second, and only while a screen shows them.
// No place on Earth goes out: the route is a drawing, from 0 to 1000.
import { api } from '../api.js';
import { zoneColor } from '../workout/workout.js';
import { fmtNum } from '../ui/format.js';
import { screensNow, wantsView } from '../ui/screens.js';

const EVERY = 250, POINTS = 420, ROWS = 8, VIEW = [960, 540], VIEW_EVERY = 1000;
const gap = (m) => `${m > 0 ? '+' : '−'}${Math.abs(m) < 1000 ? `${Math.round(Math.abs(m))} m` : `${fmtNum(Math.abs(m) / 1000, 1)} km`}`;

export function onAir({ name, path, session, together, kg, ftp }) {
  const span = () => (path.legs ? [path.legs[path.now].start, path.legs[path.now].to] : [path.start, path.end]);
  const share = (v, a, b) => (b > a ? Math.max(0, Math.min(1, (v - a) / (b - a))) : 0);
  const loc = {};
  // where a distance is, on the map (u) and on the profile (p)
  const place = (s) => {
    const [a, b] = span(), d = path.locate(Math.max(0, s), loc).d;
    const p = path.legs ? share(d, a, b) : path.infinite ? (s % path.cycleLength) / path.cycleLength : s / path.total;
    return { u: Math.round(share(d, a, b) * 1e4) / 1e4, p: Math.round(Math.max(0, Math.min(1, p)) * 1e4) / 1e4 };
  };
  function plan() {
    const r = path.route, [a, b] = span(), n = Math.max(2, Math.min(POINTS, Math.round((b - a) / r.ds) + 1)), xs = [], zs = [], o = {};
    for (let i = 0; i < n; i++) {
      r.sample(a + ((b - a) * i) / (n - 1), o);
      xs.push(o.x);
      zs.push(o.z);
    }
    const x0 = Math.min(...xs), z0 = Math.min(...zs), k = 1000 / Math.max(1, Math.max(...xs) - x0, Math.max(...zs) - z0), f = path.legs ? path.legProfile(240) : path.profile(240);
    return { name, track: xs.flatMap((x, i) => [Math.round((x - x0) * k), Math.round((zs[i] - z0) * k)]), alt: Array.from(f.e, (e) => Math.round(e)), grade: Array.from(f.g, (g) => Math.round(g * 10) / 10) };
  }
  // (a legs ride: another part of the route)
  let view = 0, last = 0, busy = false, over = false, sheet = null, spent = 0, sent = 0;
  const live = (run) => {
    const w = Math.round(session.power3s), me = place(session.s), k = session.workout && !session.workout.done ? session.workout : null, c = k && k.current;
    const { rows, from, chase } = together ? together.everybody : { rows: [], from: 0 }, at = rows.findIndex((r) => r.mine), many = rows.length > 1;
    const first = Math.max(0, Math.min(at - (ROWS >> 1), rows.length - ROWS)), ranked = many && !chase;
    return {
      ...me, w, c: zoneColor(w, ftp || 200), wkg: Math.round((w / (kg || 70)) * 10) / 10, v: Math.round(session.speed * 36) / 10, hr: session.hr ? Math.round(session.hr) : null, g: Math.round(path.gradeAt(session.s) * 10) / 10,
      s: Math.round(session.s), left: path.infinite || path.legs ? null : Math.max(0, Math.round(path.total - session.s)), t: Math.floor(session.elapsed), run, pause: !!session.paused, view,
      ...(ranked ? { place: at + 1, all: rows.length, rank: rows.slice(first, first + ROWS).map((r, i) => ({ k: first + i + 1, me: !!r.mine, name: r.mine ? r.name || 'Vous' : r.name, c: r.shirt, gap: r.state === 3 ? 'arrivée' : r.state === 2 ? 'pause' : r.mine || r.state !== 1 ? '' : gap(r.s - rows[at].s) })) } : {}),
      others: many ? rows.filter((r) => !r.mine && r.state !== 3 && r.s >= from).slice(0, 40).map((r) => ({ c: r.shirt, ...place(r.s - from) })) : [],
      step: c ? { name: c.label, w: session.target ?? c.target ?? null, left: k.toPlace() ? null : Math.round(k.stepRemaining), metres: k.toPlace() ? Math.round(k.metresLeft || 0) : null, next: k.next ? k.next.label : '' } : null,
    };
  };
  let run = false;
  const timer = setInterval(() => {
    if (over || !screensNow().shown) return;
    const t = performance.now();
    api.ecran.live(live(run));
    spent += performance.now() - t;
    sent++;
  }, EVERY);
  const again = () => api.ecran.plan(plan());
  session.addEventListener('leg', again);
  again();
  const onAirNow = {
    go: () => (run = true),
    // just after the picture was drawn: a small one now and then, when it is asked for
    look(canvas, t) {
      if (busy || over || t - last < VIEW_EVERY || !wantsView()) return;
      last = t;
      sheet ||= Object.assign(document.createElement('canvas'), { width: VIEW[0], height: VIEW[1] });
      const W = canvas.width, H = canvas.height, k = Math.max(VIEW[0] / W, VIEW[1] / H);
      if (!W || !H) return;
      const t0 = performance.now();
      sheet.getContext('2d').drawImage(canvas, (VIEW[0] - W * k) / 2, (VIEW[1] - H * k) / 2, W * k, H * k);
      busy = true;
      sheet.toBlob(async (b) => {
        if (b && !over) {
          api.ecran.view(new Uint8Array(await b.arrayBuffer()));
          view++;
        }
        busy = false;
      }, 'image/jpeg', 0.72);
      onAirNow.cost = performance.now() - t0;
    },
    // (measured by the tests) ms for each sending
    get each() {
      return sent ? { mean: spent / sent, sent } : null;
    },
    // before the others are left
    end() {
      if (over) return;
      over = true;
      clearInterval(timer);
      const { rows, chase } = together ? together.everybody : { rows: [] }, W = session.samples.power, t = session.elapsed;
      api.ecran.end({ s: Math.round(session.s), t: Math.round(t), w: W.length ? Math.round(W.reduce((a, w) => a + (w || 0), 0) / W.length) : 0, v: t > 0 ? Math.round((session.s / t) * 36) / 10 : 0, up: Math.round(session.ascent || 0), ...(rows.length > 1 && !chase ? { place: rows.findIndex((r) => r.mine) + 1, all: rows.length } : {}) });
    },
    // (not wanted, or never started: the screens are given back at once)
    destroy() {
      clearInterval(timer);
      session.removeEventListener('leg', again);
      if (!over) api.ecran.plan(null);
      over = true;
      if (window.__cycloOnAir === onAirNow) delete window.__cycloOnAir;
    },
  };
  window.__cycloOnAir = onAirNow; // inspected by the automated tests
  return onAirNow;
}
