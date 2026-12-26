// « Mes vélos » : bikes to put together with the parts found on the road.
// They are looks only: nothing here is ever read by the physics.
// Kept in the settings (S.bikes): the one ridden, the one being built, the parts
// found, the metres left before the next part, the paint of each, the rewards won.
export const PARTS = {
  frame: ['Cadre', '<path d="M4 17 9 7h8l-5 10zM9 7l3 10M17 7l2 5"/>'],
  fork: ['Fourche', '<path d="M12 3v5M12 8c-3 0-4 2-4 5v7M12 8c3 0 4 2 4 5v7"/>'],
  wheels: ['Roues', '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M12 3v7M12 14v7M3 12h7M14 12h7"/>'],
  drive: ['Transmission', '<circle cx="8" cy="12" r="5"/><circle cx="19" cy="12" r="2.5"/><path d="M8 7l11 2.5M8 17l11-2.5"/>'],
  bar: ['Cintre et potence', '<path d="M12 20v-9M4 8c0-3 3-3 8-3s8 0 8 3-1 6-3 6M4 8c0 3 1 6 3 6"/>'],
  saddle: ['Selle', '<path d="M4 8c4-2 12-2 16 1-3 2-7 1-10 3-3 1-6-1-6-4zM12 12v8"/>'],
};
// The categories of the garage, and the trophy of each (stats/palmares.js)
export const CATS = { aero: 'Aéro', grimp: 'Grimpeur', endur: 'Endurance', tt: 'Chrono', gravel: 'Gravel', classic: 'Classique' };
// reward: not built with parts, it comes with the gold of the trophy of its category
export const BIKES = [
  { id: 'route', cat: 'aero', name: 'Aéro', text: 'Votre vélo de toujours : cadre profilé, jantes hautes.', free: true },
  { id: 'fleche', cat: 'aero', name: 'Flèche', text: 'Le tube de selle s’élance en arc par-dessus la roue arrière.', paint: '#c8452c' },
  { id: 'lame', cat: 'aero', name: 'Lame', text: 'Des tubes hauts et plats, un cintre ouvert en V.', paint: '#0f5c63' },
  { id: 'rafale', cat: 'aero', name: 'Rafale', text: 'Tube supérieur en pente, haubans au ras de la roue : tout pour les vents de face.', paint: '#b9c4cc' },
  { id: 'faucon', cat: 'aero', name: 'Faucon', text: 'Une ligne haute et tendue jusqu’au mât de selle, des haubans courbés.', paint: '#3a4048' },
  { id: 'cobalt', cat: 'aero', name: 'Cobalt', text: 'Une fenêtre ouverte dans le cadre, juste sous la selle.', paint: '#1c3fa8' },
  { id: 'eclair', cat: 'aero', name: 'Éclair', text: 'Un dos rond et un arrière tout fin : le vélo des sprinteurs.', paint: '#e0b400' },
  { id: 'mistral', cat: 'aero', name: 'Mistral', text: 'Petit cadre très incliné et longue tige de selle profilée.', paint: '#1f7a8c' },
  { id: 'comete', cat: 'aero', name: 'Comète', text: 'Les tubes les plus hauts de tous, faits pour les longues plaines.', paint: '#4b2e83' },
  { id: 'foudre', cat: 'aero', name: 'Foudre', text: 'Tige, haubans, fourche : rien n’est droit sur le plus rare des profilés.', paint: '#8a1538', reward: true },
  { id: 'grimpeur', cat: 'grimp', name: 'Grimpeur', text: 'Tubes minces, jantes basses, rien de trop : le vélo des grands cols.', paint: '#e8e8ea' },
  { id: 'sommet', cat: 'grimp', name: 'Sommet', text: 'Un cadre incliné, des haubans qui s’arrondissent : sobre et nerveux.', paint: '#d29a1e' },
  { id: 'plume', cat: 'grimp', name: 'Plume', text: 'Des tubes ronds, tout simples, et presque pas de poids.', paint: '#8fb3c4' },
  { id: 'equilibre', cat: 'grimp', name: 'Équilibre', text: 'Ni fin ni massif, haubans bas : à l’aise au pied comme au sommet.', paint: '#5a2a6b' },
  { id: 'edelweiss', cat: 'grimp', name: 'Edelweiss', text: 'Très incliné, léger derrière, avec des haubans en arc.', paint: '#b9c99a' },
  { id: 'isard', cat: 'grimp', name: 'Isard', text: 'Un gros tube devant, des haubans comme des fils : il saute d’un lacet à l’autre.', paint: '#7a5230' },
  { id: 'altitude', cat: 'grimp', name: 'Altitude', text: 'Tube de selle profilé et haubans creusés, pour les longs faux plats.', paint: '#2f6b4f' },
  { id: 'neve', cat: 'grimp', name: 'Névé', text: 'Le tube supérieur et les haubans ne font qu’une ligne, jusqu’à la roue.', paint: '#bcd4dc' },
  { id: 'galibier', cat: 'grimp', name: 'Galibier', text: 'Droit et haut, large devant, léger derrière, pour les cols sans fin.', paint: '#30343c' },
  { id: 'aigle', cat: 'grimp', name: 'Aigle', text: 'Un mât qui monte d’un trait jusqu’à la selle : le plus rare des grimpeurs.', paint: '#a8662a', reward: true },
  { id: 'horizon', cat: 'endur', name: 'Horizon', text: 'Le tube supérieur file vers la roue sans toucher au tube de selle : douceur garantie.', paint: '#2f6f95' },
  { id: 'pave', cat: 'endur', name: 'Pavé', text: 'Soufflet sous la potence, gros pneus, haubans très bas : fait pour ce qui secoue.', paint: '#8c8a7c' },
  { id: 'randonneur', cat: 'endur', name: 'Randonneur', text: 'Tubes ronds, garde-boue polis et sacoches de cuir pour les longues journées.', paint: '#1d4a38' },
  { id: 'quatresaisons', cat: 'endur', name: 'Quatre-saisons', text: 'De longs garde-boue clairs : le vélo qui sort quand les autres restent au chaud.', paint: '#c2a814' },
  { id: 'littoral', cat: 'endur', name: 'Littoral', text: 'Lignes tendues, jantes hautes, rien ne dépasse : pour filer le long de la mer.', paint: '#35a39a' },
  { id: 'vallee', cat: 'endur', name: 'Vallée', text: 'Un tube supérieur qui se creuse, des haubans ronds : il efface les bosses.', paint: '#5f7f35' },
  { id: 'grandlarge', cat: 'endur', name: 'Grand large', text: 'Un tout petit cadre sous une très longue tige qui plie : le confort avant tout.', paint: '#173a68' },
  { id: 'brevet', cat: 'endur', name: 'Brevet', text: 'Droit, léger, une sacoche devant, une derrière : prêt pour deux cents bornes.', paint: '#ddd0b4' },
  { id: 'crepuscule', cat: 'endur', name: 'Crépuscule', text: 'Deux phares, un feu, un grand sac : il roule quand le soleil est couché.', paint: '#3a2c52' },
  { id: 'infini', cat: 'endur', name: 'Infini', text: 'Une seule ligne, du guidon à la roue, sans début ni fin : le plus rare des grands rouleurs.', paint: '#b08d57', reward: true },
  { id: 'chrono', cat: 'tt', name: 'Chrono', text: 'Roue arrière pleine et cadre très profilé, dessinés pour fendre l’air.', paint: '#16181d' },
  { id: 'prologue', cat: 'tt', name: 'Prologue', text: 'Long, droit et mince : l’arrière du cadre épouse la roue pleine.', paint: '#a3161c' },
  { id: 'triathlon', cat: 'tt', name: 'Triathlon', text: 'Un coffre dans le cadre, un autre dessus, à boire devant et derrière : paré pour la journée.', paint: '#e07a1f' },
  { id: 'piste', cat: 'tt', name: 'Piste', text: 'Une seule vitesse, pas de freins, un cadre qui plonge vers l’avant : le vélo des vélodromes.', paint: '#d8b21a' },
  { id: 'soufflerie', cat: 'tt', name: 'Soufflerie', text: 'Un avant massif et une bosse qui file vers la roue : dessiné par le vent.', paint: '#23507a' },
  { id: 'aiguille', cat: 'tt', name: 'Aiguille', text: 'Des tubes fins comme des lames, un mât jusqu’à la selle, deux roues très hautes.', paint: '#c9ced4' },
  { id: 'contrevent', cat: 'tt', name: 'Contre-vent', text: 'Une boîte prolonge la potence au-dessus d’un petit cadre tendu.', paint: '#2c7a55' },
  { id: 'poursuite', cat: 'tt', name: 'Poursuite', text: 'Deux roues pleines, une seule vitesse : quatre kilomètres à bloc.', paint: '#e6e3da' },
  { id: 'fusee', cat: 'tt', name: 'Fusée', text: 'Un tube énorme, un cadre en coin et une longue lame sous la selle.', paint: '#6a2c86' },
  { id: 'heure', cat: 'tt', name: 'Heure', text: 'Un seul arc du guidon à la roue, une seule vitesse : le vélo d’un record.', paint: '#b8923a', reward: true },
  { id: 'gravel', cat: 'gravel', name: 'Gravel', text: 'Gros pneus à crampons et peinture mate, prêt pour les chemins.', paint: '#5b6b4a' },
  { id: 'coursegravel', cat: 'gravel', name: 'Course gravel', text: 'Un cadre en coin, léger derrière, des pneus presque lisses : le premier au bout du chemin.', paint: '#c4402f' },
  { id: 'aventure', cat: 'gravel', name: 'Aventure', text: 'Sacoches devant, derrière, au milieu et sur la fourche : parti pour un mois.', paint: '#3f5a6b' },
  { id: 'monstre', cat: 'gravel', name: 'Monstre', text: 'Fourche à ressorts et pneus énormes : il passe là où les autres descendent de vélo.', paint: '#d9541e' },
  { id: 'terrerouge', cat: 'gravel', name: 'Terre rouge', text: 'Un amortisseur sous la potence, un tube supérieur qui plie : il flotte sur les pierres.', paint: '#9c3d22' },
  { id: 'causse', cat: 'gravel', name: 'Causse', text: 'Un tube de selle qui se courbe autour de la roue, un avant profond : pour les grands plateaux.', paint: '#b7a27a' },
  { id: 'foret', cat: 'gravel', name: 'Forêt', text: 'Garde-boue courts, deux phares et des sacoches : pour les chemins mouillés sous les arbres.', paint: '#43386b' },
  { id: 'pisteblanche', cat: 'gravel', name: 'Piste blanche', text: 'Tubes profilés et jantes hautes : les chemins blancs à la vitesse de la route.', paint: '#e4e0d4' },
  { id: 'poussiere', cat: 'gravel', name: 'Poussière', text: 'Trois bidons, des flancs beiges et un arrière souple : loin de tout, longtemps.', paint: '#6f7f8c' },
  { id: 'boue', cat: 'gravel', name: 'Boue', text: 'Haut, droit, rien dans le triangle : on le porte sur l’épaule et on repart.', paint: '#1f6f8a', reward: true },
  { id: 'acier', cat: 'classic', name: 'Acier', text: 'Tubes fins, cintre poli, flancs beiges : le vélo d’une autre époque.', paint: '#7a1420' },
  { id: 'annees70', cat: 'classic', name: 'Années 70', text: 'Manettes sur le cadre, sangles aux pédales, câbles au vent : l’époque des grands duels.', paint: '#d08a17' },
  { id: 'annees90', cat: 'classic', name: 'Années 90', text: 'Acier fin sans raccords et premières vitesses au guidon : on ne lâche plus le cintre.', paint: '#1597a5' },
  { id: 'titane', cat: 'classic', name: 'Titane', text: 'Métal nu, brossé, sans peinture : il ne rouille pas et ne se démode pas.', paint: '#a39c92' },
  { id: 'dolcevita', cat: 'classic', name: 'Dolce vita', text: 'Haubans courbés et chrome partout : on le regarde autant qu’on le roule.', paint: '#1f3f94' },
  { id: 'annees50', cat: 'classic', name: 'Années 50', text: 'Deux gourdes au guidon, une pompe sous le tube, un boyau sous la selle.', paint: '#8fae9b' },
  { id: 'pionnier', cat: 'classic', name: 'Pionnier', text: 'Une seule vitesse, pas de frein, des jantes en bois : comme aux premiers Tours.', paint: '#191817' },
  { id: 'porteur', cat: 'classic', name: 'Porteur', text: 'Garde-boue, porte-bagages et sacoche de toile : le grand air avec le pique-nique.', paint: '#7d9fc4' },
  { id: 'pignonfixe', cat: 'classic', name: 'Pignon fixe', text: 'Ni frein ni dérailleur : un cadre, deux roues, et les jambes qui tournent toujours.', paint: '#e2475d' },
  { id: 'carbone99', cat: 'classic', name: 'Carbone 99', text: 'Gros tubes de carbone collés dans des raccords polis : le futur, vu de la fin du siècle.', paint: '#17181b', reward: true },
];
const KEYS = Object.keys(PARTS), TEN = 10; // (bikes in a category that is all there)
export const FIRST = 4000, EVERY = 12000; // m

export function shedOf(S) {
  const b = S.bikes || {}, got = {}, won = BIKES.filter((k) => k.reward && (b.won || []).includes(k.id)).map((k) => k.id);
  for (const k of BIKES) if (!k.free && !k.reward) got[k.id] = KEYS.filter((p) => ((b.got || {})[k.id] || []).includes(p));
  const has = (id) => BIKES.some((k) => k.id === id && (k.free || (k.reward ? won.includes(id) : got[id].length === KEYS.length))), missing = BIKES.filter((k) => !k.reward && !has(k.id));
  return {
    on: has(b.on) ? b.on : 'route',
    build: missing.some((k) => k.id === b.build) ? b.build : missing[0] ? missing[0].id : null,
    got, has, won,
    left: b.left > 0 ? Math.min(EVERY, b.left) : FIRST,
    paint: b.paint || {},
  };
}

// What S.bikes becomes
const write = (S, d, more = {}) => (S.bikes = { on: d.on, build: d.build, got: d.got, left: d.left, paint: d.paint, won: d.won, ...more });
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

/** The rewards that the trophies give (ids): the ones that are new. Once won, they stay */
export function award(S, ids) {
  const d = shedOf(S), more = BIKES.filter((k) => k.reward && ids.includes(k.id) && !d.won.includes(k.id));
  if (more.length) write(S, d, { won: [...d.won, ...more.map((k) => k.id)] });
  return more;
}

export const wonText = (k) => `Vélo « ${k.name} » gagné ! Il vous attend dans Profil, « Mes vélos ».`;

/** What the trophies count: bikes that are there, parts found, categories begun, categories complete */
export function garageOf(S) {
  const d = shedOf(S), mine = BIKES.filter((k) => d.has(k.id)), cats = Object.keys(CATS).map((c) => BIKES.filter((k) => k.cat === c)).filter((l) => l.length);
  return {
    bikes: mine.length,
    parts: Object.values(d.got).reduce((n, l) => n + l.length, 0),
    begun: cats.filter((l) => l.some((k) => !k.free && d.has(k.id))).length,
    full: cats.filter((l) => l.length >= TEN && l.every((k) => d.has(k.id))).length,
  };
}

/** What the 3D needs: which bike, which colour */
export function bikeLook(S) {
  const d = shedOf(S), k = BIKES.find((q) => q.id === d.on);
  return { model: d.on, bike: k.free ? S.profile.bike : d.paint[d.on] || k.paint };
}
