// The recordings when the page runs in a plain browser (development, tests):
// in localStorage, the last ones, without the figures of the computer.
const KEY = 'cyclo:perf';
const KEEP = 20;
const DAYS = 'cyclo:perf:ecrans', FORTNIGHT = 14;

export function browserPerf() {
  const load = () => JSON.parse(localStorage.getItem(KEY) || '{"docs":{},"notes":{"gels":[],"erreurs":[]}}');
  const store = (o) => {
    for (;;) {
      try {
        localStorage.setItem(KEY, JSON.stringify(o));
        return;
      } catch (e) {
        // (full: the oldest one goes)
        const old = Object.keys(o.docs).sort()[0];
        if (!old) throw e;
        delete o.docs[old];
      }
    }
  };
  const running = new Map();
  const put = (id, end) => {
    const d = running.get(id), o = load();
    o.docs[id] = { ...d, meta: { ...d.meta, interrompue: !end } };
    for (const k of Object.keys(o.docs).sort().slice(0, -KEEP)) delete o.docs[k];
    store(o);
  };
  const append = async (id, p, end = false) => {
    const d = running.get(id);
    if (!d) return false;
    d.lignes.push(...p.lignes);
    d.ralentis.push(...p.ralentis);
    d.releves.push(...(p.releves || []));
    d.meta.bilan = p.bilan;
    d.meta.image = p.image;
    put(id, end);
    return true;
  };
  const read = (text) => {
    try {
      return JSON.parse(text);
    } catch {
      return null; // (damaged: left out)
    }
  };
  const days = () => read(localStorage.getItem(DAYS)) || {};
  return {
    hello: async () => (running.clear(), { version: 'web', hz: 0, depart: null }),
    start: async (id, meta) => {
      running.set(id, { meta: { ...meta, version: 'web', ecran: screenOf(), batterie: false }, lignes: [], ralentis: [], releves: [] });
      return { hz: 0 };
    },
    append,
    finish: async (id, p) => {
      const ok = await append(id, p, true);
      running.delete(id);
      return ok;
    },
    list: async () => Object.values(load().docs).map((d) => d.meta).filter((m) => m.bilan && !running.has(m.id)).sort((a, b) => b.debut.localeCompare(a.debut)),
    get: async (id) => load().docs[id] || null,
    remove: async (id) => {
      running.delete(id);
      const o = load();
      delete o.docs[id];
      store(o);
      return true;
    },
    pulse: async () => null,
    machine: async () => ({
      version: 'web', electron: '', chrome: (/Chrome\/([\d.]+)/.exec(navigator.userAgent) || [])[1] || '', systeme: navigator.platform, plateforme: 'web',
      processeur: { modele: '', coeurs: navigator.hardwareConcurrency || 0, mhz: 0 }, memoire_go: navigator.deviceMemory || 0,
      cartes: [], webgl: '', composition: '', ecran: screenOf(), ecrans: 1, batterie: false, limite: 100, thermique: '',
    }),
    note: async (pack) => {
      const o = load();
      o.notes.gels = o.notes.gels.concat(pack.gels || []).slice(-100);
      o.notes.erreurs = o.notes.erreurs.concat(pack.erreurs || []).slice(-100);
      store(o);
      return true;
    },
    journal: async () => load().notes,
    clearJournal: async () => {
      const o = load();
      o.notes = { gels: [], erreurs: [] };
      store(o);
      return true;
    },
    screen: async () => true,
    look: async () => null,
    day: async (key) => days()[key] || null,
    saveDay: async (key, text) => {
      const o = { ...days(), [key]: text };
      for (const k of Object.keys(o).sort().slice(0, -FORTNIGHT)) delete o[k];
      localStorage.setItem(DAYS, JSON.stringify(o));
      return true;
    },
    days: async () => Object.values(days()).map(read),
    clearDays: async () => (localStorage.removeItem(DAYS), true),
    words: async () => [],
    programs: async () => null,
    code: async () => null,
    onShown: () => () => {},
  };
}

const screenOf = () => ({ largeur: Math.round(screen.width * devicePixelRatio), hauteur: Math.round(screen.height * devicePixelRatio), echelle: devicePixelRatio, hz: 0 });
