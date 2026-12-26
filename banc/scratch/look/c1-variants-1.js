const cap = (r, when) => `  if (${when}) { float ax = dot(dx, dx), ay = dot(dy, dy); if (ax > ${(r * r).toFixed(1)} * ay) dx *= ${r.toFixed(1)} * sqrt(ay / ax); else if (ay > ${(r * r).toFixed(1)} * ax) dy *= ${r.toFixed(1)} * sqrt(ax / ay); }\n`;
const READ = '  vec4 c = textureGrad(uGC, u, dx, dy);\n', S = true;
const FN = 'void gdAdd(float l, float size, vec3 mean, float ref, float gain, vec2 like, float bump, float w, bool wall) {\n  if (w < max(0.02, 0.07 * gTop)) return;';
export const VARIANTS = [
  { name: 'as it is again', subs: [] },
  { name: 'thresholds as before', subs: [['if (w < max(0.02, 0.07 * gTop)) return;', 'if (w < 0.02) return;', S], ['w > max(0.08, 0.2 * gTop)', 'w > 0.08', S]] },
  { name: 'normals as far as before', subs: [['max(smoothstep(70.0, 160.0, vViewDist), smoothstep(0.06, 0.14, min(length(wdx), length(wdy))))', 'smoothstep(70.0, 160.0, vViewDist)', S]] },
  { name: 'no normals', subs: [['if (gdFine > 0.0 && w > max(0.08, 0.2 * gTop)) {', 'if (false) {', S]] },
  { name: 'weak layers: 2 along the sight', subs: [[READ, cap(2, 'w < 0.6 * gTop') + READ, S]] },
  { name: 'all layers: 4 along the sight', subs: [[READ, cap(4, 'true') + READ, S]] },
  { name: 'all layers: 2 along the sight', subs: [[READ, cap(2, 'true') + READ, S]] },
  { name: 'no layer at all', subs: [['if (w < max(0.02, 0.07 * gTop)) return;', 'if (true) return;', S], ['if (grain > 0.0) {', 'if (false) {', S]] },
  { name: 'no clumps', subs: [['if (ka > 0.0) {', 'if (false) {', S], ['if (kb > 0.0) {', 'if (false) {', S]] },
  { name: 'no relief toward the sun', subs: [['if (close > 0.0 && gSum > 0.0) {', 'if (false) {', S], ['if (near > 0.0) {', 'if (false) {', S]] },
  { name: 'no light', subs: [['#include <lights_fragment_begin>', 'vec3 geometryPosition = - vViewPosition, geometryNormal = normal, geometryViewDir = vec3(0.0, 0.0, 1.0), geometryClearcoatNormal = vec3(0.0); vec3 irradiance = vec3(0.5), iblIrradiance = vec3(0.0);']] },
  { name: 'no fog', subs: [['#include <fog_fragment>', '']] },
];
