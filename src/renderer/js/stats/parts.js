// « Mes vélos » : bikes to put together with the parts found on the road.
// They are looks only: nothing here is ever read by the physics.
// Kept in the settings (S.bikes): the one ridden, the one being built, the parts
// found, the metres left before the next part, the paint of each.
export const PARTS = {
  frame: ['Cadre', '<path d="M4 17 9 7h8l-5 10zM9 7l3 10M17 7l2 5"/>'],
  fork: ['Fourche', '<path d="M12 3v5M12 8c-3 0-4 2-4 5v7M12 8c3 0 4 2 4 5v7"/>'],
  wheels: ['Roues', '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M12 3v7M12 14v7M3 12h7M14 12h7"/>'],
  drive: ['Transmission', '<circle cx="8" cy="12" r="5"/><circle cx="19" cy="12" r="2.5"/><path d="M8 7l11 2.5M8 17l11-2.5"/>'],
  bar: ['Cintre et potence', '<path d="M12 20v-9M4 8c0-3 3-3 8-3s8 0 8 3-1 6-3 6M4 8c0 3 1 6 3 6"/>'],
  saddle: ['Selle', '<path d="M4 8c4-2 12-2 16 1-3 2-7 1-10 3-3 1-6-1-6-4zM12 12v8"/>'],
};
export const BIKES = [
  { id: 'route', name: 'Aéro', text: 'Votre vélo de toujours : cadre profilé, jantes hautes.', free: true },
  { id: 'acier', name: 'Acier', text: 'Tubes fins, cintre poli, flancs beiges : le vélo d’une autre époque.', paint: '#7a1420' },
  { id: 'chrono', name: 'Chrono', text: 'Roue arrière pleine et cadre très profilé, dessinés pour fendre l’air.', paint: '#16181d' },
  { id: 'gravel', name: 'Gravel', text: 'Gros pneus à crampons et peinture mate, prêt pour les chemins.', paint: '#5b6b4a' },
  { id: 'grimpeur', name: 'Grimpeur', text: 'Tubes minces, jantes basses, rien de trop : le vélo des grands cols.', paint: '#e8e8ea' },
];
const KEYS = Object.keys(PARTS);
export const FIRST = 4000, EVERY = 12000; // m

export function shedOf(S) {
  const b = S.bikes || {}, got = {};
  for (const k of BIKES) if (!k.free) got[k.id] = KEYS.filter((p) => ((b.got || {})[k.id] || []).includes(p));
  const has = (id) => BIKES.some((k) => k.id === id && (k.free || got[id].length === KEYS.length)), missing = BIKES.filter((k) => !has(k.id));
  return {
    on: has(b.on) ? b.on : 'route',
    build: missing.some((k) => k.id === b.build) ? b.build : missing[0] ? missing[0].id : null,
    got, has,
    left: b.left > 0 ? Math.min(EVERY, b.left) : FIRST,
    paint: b.paint || {},
  };
}

// What S.bikes becomes
const write = (S, d, more = {}) => (S.bikes = { on: d.on, build: d.build, got: d.got, left: d.left, paint: d.paint, ...more });
export const ride = (S, id) => shedOf(S).has(id) && write(S, shedOf(S), { on: id });
export const build = (S, id) => write(S, shedOf(S), { build: id });
export const paint = (S, id, c) => write(S, shedOf(S), { paint: { ...shedOf(S).paint, [id]: c } });
export const leave = (S, left) => write(S, shedOf(S), { left: Math.max(300, Math.round(left)) });

/** The part that waits further on, or null when every bike is there */
export function nextPart(S) {
  const d = shedOf(S);
  if (!d.build) return null;
  const free = KEYS.filter((p) => !d.got[d.build].includes(p));
  // (always the same one until it is found, not in the order of the list)
  const part = free[(d.got[d.build].length * 5 + d.build.length) % free.length];
  return { bike: BIKES.find((k) => k.id === d.build), part, name: PARTS[part][0] };
}

/** It is found: -> { bike, name, n, of, done } */
export function find(S) {
  const p = nextPart(S);
  if (!p) return null;
  const d = shedOf(S);
  d.got[p.bike.id] = [...d.got[p.bike.id], p.part];
  write(S, d, { left: EVERY });
  const n = d.got[p.bike.id].length;
  return { ...p, n, of: KEYS.length, done: n === KEYS.length };
}

/** What the 3D needs: which bike, which colour */
export function bikeLook(S) {
  const d = shedOf(S), k = BIKES.find((q) => q.id === d.on);
  return { model: d.on, bike: k.free ? S.profile.bike : d.paint[d.on] || k.paint };
}
