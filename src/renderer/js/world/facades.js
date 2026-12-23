// The fronts of the buildings: one material for all the walls, with their
// windows, their doors and their shutters (walls.js), one for the shops at
// their foot (shops.js); behind the panes of both, the rooms, and on them the
// houses across the street (rooms.js).
import { makeWallMaterial, rowTex } from './walls.js';
import { GLASS_HEAD, WINDOW_GLASS, glassUniforms } from './rooms.js';
import { shopMaterial } from './shops.js';

export const SHOP_BAY = 3.2; // how wide a shop is, about (m)

export function makeFacadeMaterials(withCloudShadow) {
  const row = rowTex();
  return [makeWallMaterial(withCloudShadow, { pars: GLASS_HEAD, glass: WINDOW_GLASS, uniforms: glassUniforms(row) }), shopMaterial(row)];
}
