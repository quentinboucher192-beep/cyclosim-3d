// Access to the main process (Electron). When the UI runs in a plain browser
// (development / automated tests) a localStorage-based fallback is used.
import { browserPerf } from './perf/fallback.js';
import { timedApi } from './perf/calls.js';

function memCollection(kind) {
  const key = 'cyclo:' + kind;
  const load = () => JSON.parse(localStorage.getItem(key) || '{}');
  const store = (o) => localStorage.setItem(key, JSON.stringify(o));
  return {
    list: async () => Object.values(load()).map((x) => x.meta).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
    get: async (id) => (load()[id] || {}).doc || null,
    save: async (doc, meta) => {
      const o = load();
      o[doc.id] = { doc, meta: meta || { id: doc.id, name: doc.name, createdAt: doc.createdAt } };
      store(o);
      return true;
    },
    saveMeta: async (meta) => {
      const o = load();
      if (!o[meta.id]) throw new Error('Élément introuvable');
      o[meta.id].meta = meta;
      store(o);
      return true;
    },
    // (some fields only; null: taken out)
    patchMeta: async (id, patch) => {
      const o = load();
      if (!o[id]) throw new Error('Élément introuvable');
      const meta = Object.assign(o[id].meta, patch);
      for (const k in patch) if (patch[k] === null) delete meta[k];
      store(o);
      return true;
    },
    remove: async (id) => {
      const o = load();
      delete o[id];
      store(o);
      return true;
    },
  };
}

function download(name, data, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function pickFiles(accept, binary) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.multiple = true;
    inp.accept = accept;
    inp.onchange = async () => {
      const out = [];
      for (const f of inp.files) out.push(binary ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : { name: f.name, text: await f.text() });
      resolve(out);
    };
    inp.click();
  });
}

// Browser build: imported music stays in memory for the session only.
const browserMusic = new Map();
function mockMusic() {
  return {
    import: () =>
      new Promise((resolve) => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.multiple = true;
        inp.accept = 'audio/*';
        inp.onchange = async () => {
          const tracks = [];
          for (const f of inp.files) {
            const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
            const ext = (f.name.split('.').pop() || 'mp3').toLowerCase();
            browserMusic.set(id + '.' + ext, new Uint8Array(await f.arrayBuffer()));
            tracks.push({ id: 'file:' + id, kind: 'file', file: id + '.' + ext, name: f.name.replace(/\.[^.]+$/, ''), on: true });
          }
          resolve({ tracks, errors: [] });
        };
        inp.click();
      }),
    read: async (file) => {
      const b = browserMusic.get(file);
      if (!b) throw new Error('Fichier introuvable (navigateur : réimportez le morceau)');
      return b;
    },
    remove: async (file) => browserMusic.delete(file),
  };
}

const browserVideo = new Map();
let browserVideoId = 1;

// Browser build: no updater. localStorage 'cyclo:mockUpdate' = '1' simulates a
// release (check -> download -> ready) so the UI can be exercised.
function mockUpdates() {
  const listeners = new Set();
  const mock = () => localStorage.getItem('cyclo:mockUpdate') === '1';
  let st = { supported: false, status: 'dev', current: 'web', version: null, notes: '', percent: 0, error: null, checkedAt: null };
  const emit = (patch) => {
    st = { ...st, ...patch };
    for (const cb of listeners) cb({ ...st });
  };
  if (mock()) st = { ...st, supported: true, status: 'idle', current: '1.2.0' };
  return {
    state: async () => ({ ...st }),
    check: async () => {
      if (!mock()) return { ...st };
      emit({ status: 'checking' });
      await new Promise((r) => setTimeout(r, 300));
      emit({ status: 'available', version: '1.2.1', notes: 'Corrections et améliorations.', checkedAt: Date.now() });
      for (let p = 0; p <= 100; p += 25) {
        await new Promise((r) => setTimeout(r, 150));
        emit({ status: 'downloading', percent: p });
      }
      emit({ status: 'ready', percent: 100 });
      return { ...st };
    },
    download: async () => ({ ...st }),
    install: async () => {
      window.__updateInstalled = true;
      return mock();
    },
    onStatus: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

// Map tiles in the browser (development / tests): kept in memory. The sources
// can be redirected with localStorage 'cyclo:tileUrls' = {"dem": "...", "ign": "...", "s2": "..."}.
function browserTiles() {
  const cache = new Map();
  const listeners = new Set();
  const jobs = new Map();
  const urls = () => ({
    dem: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
    ign: 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/jpeg',
    s2: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg',
    vec: '', // buildings: main process only (tests serve them)
    ...JSON.parse(localStorage.getItem('cyclo:tileUrls') || '{}'),
  });
  const key = (t) => `${t.s}/${t.z}/${t.x}/${t.y}`;
  const url = (t) => urls()[t.s].replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y);
  window.__tileRequests = 0;
  return {
    estimate: async (list) => {
      const res = { total: list.length, cached: 0, missing: 0, bytes: 0, sources: {} };
      for (const t of list) {
        const r = (res.sources[t.s] = res.sources[t.s] || { total: 0, missing: 0, bytes: 0, avg: t.s === 'dem' ? 130000 : 25000, reachable: true });
        r.total++;
        if (cache.has(key(t))) res.cached++;
        else {
          res.missing++;
          r.missing++;
        }
      }
      for (const [s, r] of Object.entries(res.sources)) {
        const miss = list.filter((x) => x.s === s && !cache.has(key(x)));
        if (!miss.length) continue;
        if (!urls()[s]) {
          r.reachable = false;
          r.bytes = 0;
          continue;
        }
        const byZ = {};
        for (const t of miss) (byZ[t.z] = byZ[t.z] || []).push(t);
        r.bytes = 0;
        for (const zt of Object.values(byZ)) {
          let avg = r.avg;
          try {
            const h = await fetch(url(zt[zt.length >> 1]), { method: 'HEAD' });
            const n = +h.headers.get('content-length');
            r.reachable = h.ok;
            if (h.ok && n > 0) avg = n;
          } catch {
            r.reachable = false;
          }
          r.bytes += Math.round(avg * zt.length * 1.08);
        }
        res.bytes += r.bytes;
      }
      return res;
    },
    download: async (jobId, list) => {
      const job = { canceled: false };
      jobs.set(jobId, job);
      const st = { jobId, total: list.length, done: 0, bytes: 0, failed: 0, failedBy: {}, skipped: 0, answers: 0, none: 0 };
      let next = 0;
      const worker = async () => {
        while (!job.canceled && next < list.length) {
          const t = list[next++];
          if (cache.has(key(t))) st.skipped++;
          else {
            try {
              window.__tileRequests++;
              if (!urls()[t.s]) throw new Error('no source');
              const r = await fetch(url(t));
              st.answers++;
              if (r.status === 404) st.none++;
              if (!r.ok) throw new Error('HTTP ' + r.status);
              const b = new Uint8Array(await r.arrayBuffer());
              cache.set(key(t), b);
              st.bytes += b.length;
            } catch {
              st.failed++;
              st.failedBy[t.s] = (st.failedBy[t.s] || 0) + 1;
            }
          }
          st.done++;
          listeners.forEach((cb) => cb({ ...st }));
          if (window.__tileDelay) await new Promise((res) => setTimeout(res, window.__tileDelay));
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      st.canceled = job.canceled;
      jobs.delete(jobId);
      listeners.forEach((cb) => cb({ ...st }));
      return st;
    },
    cancel: async (jobId) => {
      const j = jobs.get(jobId);
      if (j) j.canceled = true;
      return !!j;
    },
    read: async (list) => list.map((t) => cache.get(key(t)) || null),
    has: async (list) => list.map((t) => cache.has(key(t))),
    cacheInfo: async () => {
      let bytes = 0;
      for (const b of cache.values()) bytes += b.length;
      return { bytes, files: cache.size };
    },
    clearCache: async () => {
      cache.clear();
      return { bytes: 0, files: 0 };
    },
    inventory: async () => ({ custom: '', folders: {} }),
    remove: async () => ({ files: 0, bytes: 0, left: 0 }),
    onProgress: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

// Views from above in the browser: kept in memory.
function browserViews() {
  const all = new Map();
  return {
    list: async () => Object.fromEntries([...all].map(([id, v]) => [id, v.info])),
    read: async (id) => (all.has(id) ? all.get(id).bytes : null),
    save: async (id, info, bytes) => !!all.set(id, { info, bytes }),
  };
}

const fallback = {
  isElectron: false,
  app: {
    info: async () => ({ version: 'web', platform: 'web', dataDir: '(navigateur)' }),
    openDataDir: async () => {},
    setSoftwareRendering: async () => location.reload(),
    restart: async () => location.reload(),
    softwareAnswer: async () => {},
    toggleFullscreen: async () => {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    },
  },
  settings: {
    get: async () => JSON.parse(localStorage.getItem('cyclo:settings') || '{}'),
    set: async (s) => localStorage.setItem('cyclo:settings', JSON.stringify(s)),
  },
  updates: mockUpdates(),
  music: mockMusic(),
  tiles: browserTiles(),
  views: browserViews(),
  programs: { list: async (quality, from, count) => (window.__programs ? window.__programs(quality, from, count) : { total: 0, programs: [] }) }, // (tests)
  routes: memCollection('routes'),
  folders: {
    get: async () => {
      try {
        return JSON.parse(localStorage.getItem('cyclo:folders'));
      } catch {
        return null; // damaged
      }
    },
    set: async (tree) => {
      localStorage.setItem('cyclo:folders', JSON.stringify(tree));
      return true;
    },
  },
  rides: { ...memCollection('rides'), saveFit: async () => null },
  workouts: memCollection('workouts'),
  segments: memCollection('segments'),
  tracks: memCollection('tracks'),
  signs: async () => [],
  roads: { road: async () => [], under: async () => { throw new Error('offline'); }, loop: async () => [], altitudes: async (p) => p.map(() => null), find: async () => [], squares: async () => { throw new Error('Disponible dans l’application seulement.'); }, stopSquares: async () => {}, onSquares: () => () => {} },
  voice: { status: async () => ({ works: false, ready: false, bytes: 0 }), download: async () => {}, start: async () => {}, stop: async () => {}, sound: () => {}, windowsPage: async () => {}, onHeard: () => () => {}, onProgress: () => () => {} },
  journal: { start: async () => {}, again: async () => {}, add: async () => {}, end: async () => {}, read: async () => null },
  phone: { start: async () => { throw new Error('Disponible dans l’application seulement.'); }, stop: async () => {}, share: async () => {}, say: () => {}, answer: () => {}, onAsk: () => () => {}, onChange: () => () => {} },
  ecran: { state: async () => null, look: async () => {}, plan: () => {}, live: () => {}, end: () => {}, view: () => {}, onChange: () => () => {}, onNews: () => () => {}, onLimit: () => () => {} }, // (only in the application)
  places: { list: async () => [], image: async () => null, find: async () => ({ list: [], bytes: 0 }), download: async () => [], drop: async () => {}, move: async () => false, stop: async () => {}, onProgress: () => () => {} },
  weather: { along: async () => { throw new Error('Disponible dans l’application seulement.'); } },
  towns: { along: async () => [], at: async () => [], ride: async () => ({ codes: [], fresh: [], all: 0 }), all: async () => ({ towns: {}, rides: {} }), names: async () => [] },
  photos: { save: async () => null, add: async () => null, story: async () => null, view: async () => null, read: async () => [], open: async () => {} },
  installs: { state: async () => ({ ready: false, said: null }), say: async () => ({ ready: false, said: null }) },
  cloud: { state: async () => ({ joined: false }), look: async () => { throw new Error('Disponible dans l’application seulement.'); }, join: async () => { throw new Error('Disponible dans l’application seulement.'); }, call: async () => { throw new Error('Vous n’êtes dans aucun groupe.'); }, leave: async () => ({ joined: false }), memo: async () => ({}), setMemo: async () => {} },
  files: {
    open: async (opts = {}) => pickFiles((opts.filters || []).flatMap((f) => f.extensions.map((e) => '.' + e)).join(','), opts.binary),
    save: async (opts, data) => {
      download(opts.defaultName || 'fichier', data);
      return opts.defaultName;
    },
  },
  video: {
    choose: async (name) => name || 'video.mp4',
    room: async () => ({ memory: null, disk: null }),
    open: async (p) => {
      const id = browserVideoId++;
      browserVideo.set(id, { name: p, parts: [] });
      return id;
    },
    write: async (id, pos, bytes) => {
      browserVideo.get(id).parts.push({ pos, bytes: new Uint8Array(bytes) });
      return true;
    },
    close: async (id, abort) => {
      const v = browserVideo.get(id);
      browserVideo.delete(id);
      if (abort || !v) return null;
      const size = v.parts.reduce((m, p) => Math.max(m, p.pos + p.bytes.length), 0);
      const all = new Uint8Array(size);
      for (const p of v.parts) all.set(p.bytes, p.pos);
      window.__lastVideo = all; // used by automated tests
      download(v.name, all, 'video/mp4');
      return v.name;
    },
  },
  backup: { conf: async () => ({ auto: false, dir: '', last: 0, files: [] }), set: async () => ({}), make: async () => null, choose: async () => null, restore: async () => null, folder: async () => null, weekly: async () => null, onProgress: () => () => {} },
  shell: { open: async (url) => window.open(url, '_blank'), reveal: async () => {} },
  power: { keepAwake: async () => {}, first: async () => {} },
  perf: browserPerf(),
  bt: { onDevices: () => () => {}, select: () => {} },
  // In the browser (development / tests) Strava is not available; a fake
  // account can be enabled with localStorage 'cyclo:mockStrava' = '1'.
  strava: {
    status: async () =>
      localStorage.getItem('cyclo:mockStrava') ? { configured: true, connected: true, athlete: { id: 1, firstname: 'Compte', lastname: 'Test' } } : { configured: false, connected: false, athlete: null },
    setCredentials: async () => ({ configured: false, connected: false }),
    connect: async () => {
      throw new Error('La connexion Strava est disponible dans l’application installée.');
    },
    disconnect: async () => ({ configured: false, connected: false }),
    upload: async (p) => {
      if (!localStorage.getItem('cyclo:mockStrava')) throw new Error('Disponible dans l’application installée.');
      window.__lastStravaUpload = { name: p.name, description: p.description, bytes: p.fit.length };
      await new Promise((r) => setTimeout(r, 400));
      return { activityId: '123', url: 'https://www.strava.com/activities/123' };
    },
    routes: async () => [],
    routeGpx: async () => '',
    // fake activities: 5 per page, one without power meter, one indoor without GPS
    activities: async ({ page = 1 } = {}) => {
      if (!localStorage.getItem('cyclo:mockStrava')) throw new Error('Disponible dans l’application installée.');
      const items = [];
      for (let k = 0; k < 5 && page <= 2; k++) {
        const i = (page - 1) * 5 + k;
        const start = new Date(Date.UTC(2026, 10, 30 - i * 3, 8)).toISOString();
        items.push({ id: String(1000 + i), name: i === 2 ? 'Home trainer ERG' : `Sortie Strava ${i + 1}`, sportType: i === 2 ? 'VirtualRide' : 'Ride', start, startLocal: start, distance: 30000 + i * 1000, movingTime: 3600, elapsedTime: 3700, elevation: 300 + i * 10, avgWatts: 200 + i * 5, weightedWatts: 215 + i * 5, maxWatts: 700, powerMeter: i !== 3, hasWatts: true, trainer: i === 2, gps: i !== 2, hasHr: true, kj: 720 });
      }
      await new Promise((r) => setTimeout(r, 150));
      return { items, more: page < 2, rate: { left15: 100 - page, leftDay: 990 } };
    },
    activityStreams: async (id) => {
      const i = +id - 1000;
      const n = 1800, time = [], latlng = [], altitude = [], distance = [], velocity_smooth = [], watts = [], heartrate = [], cadence = [];
      let d = 0;
      for (let k = 0; k < n; k++) {
        const v = 8 + Math.sin(k / 120) * 2;
        d += v;
        time.push(k);
        latlng.push([45.2 + d / 111320, 5.7 + Math.sin(d / 2500) * 0.01 + i * 0.02]);
        altitude.push(300 + 80 * Math.sin(d / 3000));
        distance.push(d);
        velocity_smooth.push(v);
        watts.push(Math.round(200 + i * 5 + 60 * Math.sin(k / 50)));
        heartrate.push(145);
        cadence.push(88);
      }
      await new Promise((r) => setTimeout(r, 120));
      const out = { time, distance, altitude, velocity_smooth, watts, heartrate, cadence };
      if (i !== 2) out.latlng = latlng;
      return { streams: out, rate: { left15: 90 - i, leftDay: 980 } };
    },
  },
};

export const api = timedApi(window.cyclo || fallback);
// (the road that leads to a segment is kept in a route of its own, made by the app: it is
// not one of the rider's routes. `runFor`: the segment it is for)
// (the page of the loading film has no routes: src/main/film-preload.js)
if (api.routes) {
  api.routes.all = api.routes.list;
  api.routes.list = async () => (await api.routes.all()).filter((r) => !r.runFor);
}
export { download };
