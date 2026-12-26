export const VARIANTS = [
  { name: 'as it is again', subs: [] },
  { name: 'r270: all layers, normals, first step', subs: [['if (w < max(0.02, 0.07 * gTop)) return;', 'if (w < 0.02) return;'], ['w > max(0.08, 0.2 * gTop)', 'w > 0.08'], ['max(smoothstep(70.0, 160.0, vViewDist), smoothstep(0.06, 0.14, min(length(wdx), length(wdy))))', 'smoothstep(70.0, 160.0, vViewDist)'], ['if (w < 0.6 * gTop) {', 'if (false) {'], ['float thin1 = 1.0 - smoothstep(0.018, 0.03, min(length(wdx), length(wdy)))', 'float thin1 = 1.0']] },
  { name: 'first step everywhere', subs: [['float thin1 = 1.0 - smoothstep(0.018, 0.03, min(length(wdx), length(wdy)))', 'float thin1 = 1.0']] },
  { name: 'weak layers read finely', subs: [['if (w < 0.6 * gTop) {', 'if (false) {']] },
  { name: 'weak layers: below 0.8', subs: [['if (w < 0.6 * gTop) {', 'if (w < 0.8 * gTop) {']] },
];
