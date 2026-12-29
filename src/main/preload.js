// Bridge between the (sandboxed) UI and the main process.
const { contextBridge, ipcRenderer } = require('electron');

// What went wrong is read by the rider: without the name of the call, nor the
// usual words in English (the code stays: it is looked at, see screens/replay.js).
const SAID = { ENOSPC: 'plus de place sur le disque', EACCES: 'accès refusé', EPERM: 'accès refusé', EBUSY: 'fichier utilisé par un autre programme', ENOENT: 'fichier introuvable' };
const said = (e) => {
  const s = String((e && e.message) || e).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, ''), code = (/^(E[A-Z]+): /.exec(s) || [])[1];
  if (SAID[code]) return `${SAID[code]} (${code})`;
  return /^fetch failed|net::ERR_/.test(s) ? 'Pas de réponse d’internet : vérifiez votre connexion.' : s;
};
const invoke = (ch, ...args) => ipcRenderer.invoke(ch, ...args).catch((e) => Promise.reject(new Error(said(e))));
const listen = (ch, cb) => {
  const h = (_e, m) => cb(m);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};
const collection = (kind) => ({
  list: () => invoke(kind + ':list'),
  get: (id) => invoke(kind + ':get', id),
  save: (doc, meta) => invoke(kind + ':save', doc, meta),
  saveMeta: (meta) => invoke(kind + ':saveMeta', meta),
  patchMeta: (id, patch) => invoke(kind + ':patchMeta', id, patch),
  remove: (id) => invoke(kind + ':remove', id),
});

contextBridge.exposeInMainWorld('cyclo', {
  isElectron: true,
  app: {
    info: () => invoke('app:info'),
    tell: (o) => invoke('app:tell', o),
    openSecond: (line) => invoke('app:openSecond', line),
    secondWants: () => invoke('app:secondWants'),
    forgetSecond: () => invoke('app:forgetSecond'),
    openDataDir: () => invoke('app:openDataDir'),
    restart: () => invoke('app:restart'),
    setSoftwareRendering: (on) => invoke('app:softwareRendering', !!on),
    softwareAnswer: (seen) => invoke('app:softwareAnswer', !!seen),
    toggleFullscreen: () => invoke('win:fullscreen'),
  },
  settings: { get: () => invoke('settings:get'), set: (s) => invoke('settings:set', s) },
  updates: {
    state: () => invoke('update:state'),
    check: () => invoke('update:check'),
    download: () => invoke('update:download'),
    install: () => invoke('update:install'),
    onStatus: (cb) => {
      const h = (_e, st) => cb(st);
      ipcRenderer.on('update:status', h);
      return () => ipcRenderer.removeListener('update:status', h);
    },
  },
  music: {
    import: () => invoke('music:import'),
    read: (file) => invoke('music:read', file),
    remove: (file) => invoke('music:remove', file),
  },
  tiles: {
    estimate: (list) => invoke('tiles:estimate', list),
    download: (jobId, list) => invoke('tiles:download', jobId, list),
    cancel: (jobId) => invoke('tiles:cancel', jobId),
    read: (list) => invoke('tiles:read', list),
    has: (list) => invoke('tiles:has', list),
    cacheInfo: () => invoke('tiles:cacheInfo'),
    clearCache: () => invoke('tiles:clearCache'),
    inventory: () => invoke('tiles:inventory'),
    remove: (what) => invoke('tiles:remove', what),
    onProgress: (cb) => {
      const h = (_e, st) => cb(st);
      ipcRenderer.on('tiles:progress', h);
      return () => ipcRenderer.removeListener('tiles:progress', h);
    },
  },
  programs: { list: (...a) => invoke('programs:list', ...a) },
  views: {
    list: () => invoke('views:list'),
    read: (id) => invoke('views:read', id),
    save: (id, info, bytes) => invoke('views:save', id, info, bytes),
  },
  routes: collection('routes'),
  folders: { get: () => invoke('folders:get'), set: (tree) => invoke('folders:set', tree) },
  rides: { ...collection('rides'), saveFit: (id, bytes) => invoke('rides:saveFit', id, bytes) },
  workouts: collection('workouts'),
  segments: collection('segments'),
  tracks: collection('tracks'),
  outside: collection('outside'),
  signs: (boxes) => invoke('signs:within', boxes),
  roads: { road: (a, b, ways) => invoke('roads:road', a, b, ways), loop: (pts, quick) => invoke('roads:loop', pts, quick), altitudes: (pts) => invoke('roads:altitudes', pts), find: (text) => invoke('roads:find', text), squares: (id, keys) => invoke('roads:squares', id, keys), under: (id, line) => invoke('roads:under', id, line), stopSquares: (id) => invoke('roads:stopSquares', id), onSquares: (cb) => listen('roads:progress', cb) },
  voice: {
    status: () => invoke('voice:status'),
    download: () => invoke('voice:download'),
    start: (phrases, others) => invoke('voice:start', phrases, others),
    stop: () => invoke('voice:stop'),
    sound: (b) => ipcRenderer.send('voice:sound', b),
    windowsPage: (id) => invoke('voice:windowsPage', id),
    onHeard: (cb) => listen('voice:heard', cb),
    onProgress: (cb) => listen('voice:progress', cb),
  },
  journal: { start: (head) => invoke('journal:start', head), again: () => invoke('journal:again'), add: (part) => invoke('journal:add', part), end: () => invoke('journal:end'), read: () => invoke('journal:read') },
  phone: {
    start: (fresh) => invoke('phone:start', fresh),
    stop: () => invoke('phone:stop'),
    share: (file) => invoke('phone:share', file),
    say: (ride) => ipcRenderer.send('phone:say', ride),
    answer: (n, text) => ipcRenderer.send('phone:answer', n, text),
    onAsk: (cb) => listen('phone:ask', cb),
    onChange: (cb) => listen('phone:change', cb),
  },
  ecran: {
    state: () => invoke('ecran:state'),
    show: (id, o) => invoke('ecran:show', id, o),
    hide: () => invoke('ecran:hide'),
    game: (id, o) => invoke('ecran:game', id, o),
    home: () => invoke('ecran:home'),
    stop: () => invoke('ecran:stop'),
    panel: () => invoke('ecran:panel'),
    look: (on) => invoke('ecran:look', on),
    web: (on, fresh) => invoke('ecran:web', on, fresh),
    cast: (id, on, way) => invoke('ecran:cast', id, on, way),
    plan: (p) => ipcRenderer.send('ecran:plan', p),
    live: (l) => ipcRenderer.send('ecran:live', l),
    end: (s) => ipcRenderer.send('ecran:end', s),
    view: (b) => ipcRenderer.send('ecran:view', b),
    onChange: (cb) => listen('ecran:change', cb),
    onNews: (cb) => listen('ecran:news', cb),
    onLimit: (cb) => listen('ecran:limit', cb),
  },
  places: {
    list: (id) => invoke('places:list', id),
    image: (id, n) => invoke('places:image', id, n),
    find: (id, line, step) => invoke('places:find', id, line, step),
    download: (id, list) => invoke('places:download', id, list),
    drop: (id) => invoke('places:drop', id),
    move: (id, at) => invoke('places:move', id, at),
    stop: () => invoke('places:stop'),
    onProgress: (cb) => listen('places:progress', cb),
  },
  film: (name) => invoke('film:read', name),
  loadFilm: {
    open: (o) => invoke('loadFilm:open', o),
    ...Object.fromEntries(['ahead', 'close', 'say', 'aside'].map((k) => [k, (v) => ipcRenderer.send('loadFilm:' + k, v)])),
    onNews: (cb) => listen('loadFilm:news', cb),
  },
  weather: { along: (pts) => invoke('weather:along', pts) },
  towns: { along: (pts) => invoke('towns:along', pts), at: (pts) => invoke('towns:at', pts), ride: (id, lines) => invoke('towns:ride', id, lines), all: () => invoke('towns:all'), names: () => invoke('towns:names') },
  photos: { save: (title, list) => invoke('photos:save', title, list), add: (dir, title, b) => invoke('photos:add', dir, title, b), story: (title, b) => invoke('photos:story', title, b), view: (title, b) => invoke('photos:view', title, b), read: (dir) => invoke('photos:read', dir), open: (dir) => invoke('photos:open', dir) },
  installs: {
    state: () => invoke('installs:state'),
    say: (yes) => invoke('installs:say', yes),
  },
  cloud: {
    state: () => invoke('cloud:state'),
    look: (text) => invoke('cloud:look', text),
    join: (o) => invoke('cloud:join', o),
    call: (method, way, body) => invoke('cloud:call', method, way, body),
    leave: () => invoke('cloud:leave'),
    memo: () => invoke('cloud:memo'),
    setMemo: (v) => invoke('cloud:setMemo', v),
  },
  watch: { find: () => invoke('watch:find'), put: (root, name, bytes) => invoke('watch:put', root, name, bytes), keep: (name, text) => invoke('watch:keep', name, text) },
  files: {
    open: (opts) => invoke('files:open', opts),
    save: (opts, data) => invoke('files:save', opts, data),
  },
  video: {
    choose: (name) => invoke('video:choose', name),
    room: (p) => invoke('video:room', p),
    open: (p) => invoke('video:open', p),
    write: (id, pos, bytes) => invoke('video:write', id, pos, bytes),
    close: (id, abort) => invoke('video:close', id, abort),
  },
  backup: {
    conf: () => invoke('backup:conf'),
    set: (q) => invoke('backup:set', q),
    folder: () => invoke('backup:folder'),
    make: () => invoke('backup:make'),
    choose: () => invoke('backup:choose'),
    restore: (file, opts) => invoke('backup:restore', file, opts),
    weekly: () => invoke('backup:weekly'),
    onProgress: (cb) => listen('backup:progress', cb),
  },
  shell: {
    open: (url) => invoke('shell:open', url),
    reveal: (p) => invoke('shell:reveal', p),
  },
  power: { keepAwake: (on) => invoke('power:keepAwake', on), first: (on) => invoke('power:first', on) },
  perf: {
    ...Object.fromEntries(['hello', 'start', 'append', 'finish', 'list', 'get', 'remove', 'pulse', 'machine', 'note', 'journal', 'clearJournal', 'words', 'code', 'screen', 'look', 'day', 'saveDay', 'days', 'clearDays', 'programs'].map((k) => [k, (...a) => invoke('perf:' + k, ...a)])),
    onShown: (cb) => {
      const h = (_e, on) => cb(on);
      ipcRenderer.on('perf:shown', h);
      return () => ipcRenderer.removeListener('perf:shown', h);
    },
  },
  bt: {
    onDevices: (cb) => {
      const h = (_e, list) => cb(list);
      ipcRenderer.on('bt:devices', h);
      return () => ipcRenderer.removeListener('bt:devices', h);
    },
    select: (id) => ipcRenderer.send('bt:select', id),
  },
  strava: {
    status: () => invoke('strava:status'),
    setCredentials: (c) => invoke('strava:setCredentials', c),
    connect: () => invoke('strava:connect'),
    disconnect: () => invoke('strava:disconnect'),
    upload: (p) => invoke('strava:upload', p),
    routes: () => invoke('strava:routes'),
    routeGpx: (id) => invoke('strava:routeGpx', id),
    activities: (o) => invoke('strava:activities', o),
    outside: () => invoke('strava:outside'),
    activityStreams: (id) => invoke('strava:activityStreams', id),
  },
});
