// The materials of the fronts of the houses: every wall (walls.js), and the
// shops at their foot (shops.js), with the same rooms behind their panes and the
// same street mirrored in them (rooms.js).
import { GLASS_HEAD, WINDOW_GLASS, glassUniforms } from './rooms.js';
import { shopMaterial } from './shops.js';
import { makeWallMaterial, rowTex } from './walls.js';

export function makeFacadeMaterials(withCloudShadow) {
  const row = rowTex();
  return [makeWallMaterial(withCloudShadow, { pars: GLASS_HEAD, glass: WINDOW_GLASS, uniforms: glassUniforms(row) }), shopMaterial(row)];
}
