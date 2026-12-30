// What is drawn, in plain words: the materials of the landscape by the names that
// the application gives them (customProgramCacheKey, or name), for the report.
// A name that is not here stays as it is.
//
// [name, family, words]: the first that fits wins
const TABLE = [
  [/^land\d/, 'terres lointaines', 'terres lointaines'],
  [/^land shade/, 'ombres du paysage', 'ombres du paysage, gardées d’une image à l’autre'],
  [/^sun on the ground/, 'ombres du paysage', 'soleil et ombres sur le sol'],
  [/^picture around/, 'image', 'couleurs autour de chaque point de l’image'],
  [/^ground copy/, 'sol', 'carte du sol reprise de la précédente'],
  [/^ground/, 'sol', 'sol et photos aériennes'],
  [/^(?:blade|grass)/, 'herbe', 'herbe'],
  [/^tuft/, 'herbe', 'touffes d’herbe'],
  [/^leaves/, 'herbe', 'feuilles mortes au sol'],
  [/^picture temporal/, 'image', 'image assemblée avec les précédentes'],
  [/^picture/, 'image', 'finitions de l’image (lumière, ombre des coins, netteté)'],
  [/^packer/, 'image', 'compression des photos par la carte'],
  [/^film/, 'film', 'assemblage du film'],
  [/^sky/, 'ciel', 'ciel'],
  [/^(?:river|lake|torrent)/, 'eau', 'rivières, lacs et torrents'],
  [/^tree[- ]mesh.*depth/, 'arbres', 'ombres des arbres proches'],
  [/^tree[- ]mesh/, 'arbres', 'arbres proches en 3D'],
  [/^tree[- ]picture.*depth/, 'arbres', 'ombres des arbres lointains'],
  [/^tree/, 'arbres', 'arbres lointains'],
  [/^boulder/, 'rochers', 'rochers'],
  [/^(?:rock|cliff)/, 'falaises', 'falaises'],
  [/^(?:wall|front)/, 'maisons', 'murs et façades'],
  [/^roof/, 'maisons', 'toits'],
  [/^shop/, 'maisons', 'vitrines'],
  [/^(?:street|pavement)/, 'rues', 'rues et trottoirs'],
  [/^road/, 'route', 'route'],
  [/^fused/, 'cycliste', 'cycliste et vélo'],
  [/^bike3d-blur/, 'cycliste', 'rayons des roues en mouvement'],
  [/^bike3d/, 'cycliste', 'vélo'],
  [/^body3d-shadow/, 'cycliste', 'ombres du cycliste'],
  [/^body3d-fabric/, 'cycliste', 'vêtements du cycliste'],
  [/^body3d-skin/, 'cycliste', 'peau et cheveux du cycliste'],
  [/^body3d-gear/, 'cycliste', 'casque et équipement du cycliste'],
  [/^body3d-lens/, 'cycliste', 'verres des lunettes du cycliste'],
  [/^body3d/, 'cycliste', 'cycliste'],
  [/^bird/, 'oiseaux', 'oiseaux'],
];
const find = (name) => TABLE.find(([like]) => like.test(name));

// « ground3wm|cloudsvL » -> « sol et photos aériennes (ground3wm|cloudsvL) »
export function plainMaterial(name) {
  const x = find(String(name || ''));
  return x ? `${x[2]} (${name})` : name;
}

// (not the one of its class: that is the whole text of a function)
export const keyOf = (m) => {
  const own = m && Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey') ? m.customProgramCacheKey() : '';
  return own && !/^onBeforeCompile|[({]/.test(own) ? own : (m && m.name) || '';
};

// The kind of thing that a material is for, or ''…
export const familyOf = (material) => (find(keyOf(material)) || ['', ''])[1];

// …and that an object is, by the group that holds it, when its material says
// nothing. places: [group, family]
export function kindOf(object, material, places) {
  for (let o = object; o; o = o.parent) {
    const p = places.find(([g]) => g === o);
    if (p) return p[1];
  }
  return material && material.type === 'ShaderMaterial' ? 'eau, ciel et effets' : 'autre';
}
